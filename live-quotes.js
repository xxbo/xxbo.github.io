'use strict';
// Browser quote overlay. Published history, news and calendar are never rewritten here.
const LiveQuotes=(()=>{
 const codes=['sh000001','sz399006','sh000688'];
 const providers=['腾讯财经','新浪财经','东方财富'];
 const number=v=>typeof v!=='boolean'&&v!==null&&v!==undefined&&String(v).trim()!==''&&Number.isFinite(Number(v))?Number(v):null;
 function clock(value){const m=String(value||'').match(/^(\d{4})[-/]?(\d{2})[-/]?(\d{2})[ T]?(\d{2}):?(\d{2}):?(\d{2})$/);if(!m)return null;const iso=`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+08:00`;return Number.isFinite(Date.parse(iso))?iso:null;}
 function target(now=Date.now()){
  const d=new Date(now+8*3600000),minute=d.getUTCHours()*60+d.getUTCMinutes();
  if([0,6].includes(d.getUTCDay())||minute<575)return null;
  let end=Math.min(minute,900);if(minute>690&&minute<780)end=690;
  return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),Math.floor(end/60),end%60)-8*3600000-(minute>=900?10000:5*60000);
 }
 function fresh(row,now=Date.now()){const expected=target(now);return expected===null||Date.parse(row.quote_at)>=expected;}
 function valid(row,previous,now=Date.now()){
  const stamp=Date.parse(row?.quote_at);
  return !!row&&codes.includes(row.id)&&Number.isFinite(row.price)&&row.price>0&&Number.isFinite(row.change)&&Number.isFinite(row.change_pct)&&Math.abs(row.change_pct)<=100&&Number.isFinite(stamp)&&stamp<=now+2*60000&&now-stamp<=10*86400000&&(!previous?.quote_at||stamp>=Date.parse(previous.quote_at));
 }
 function parse(provider,code,payload){
  let row={id:code,source:providers[provider],source_url:provider===0?'https://gu.qq.com/'+code:provider===1?'https://finance.sina.com.cn/':'https://quote.eastmoney.com/'+code+'.html',quote_timezone:'Asia/Shanghai'};
  if(provider===0){const f=String(payload||'').split('~');if(f.length<34||f[2]!==code.slice(2))throw Error('腾讯指数字段或代码不匹配');Object.assign(row,{price:number(f[3]),change:number(f[31]),change_pct:number(f[32]),quote_at:clock(f[30]),quote_time:f[30]});}
  else if(provider===1){const f=String(payload||'').split(',');if(f.length<32)throw Error('新浪指数字段不足');const price=number(f[3]),previous=number(f[2]);Object.assign(row,{price,change:price!==null&&previous!==null?price-previous:null,change_pct:previous?((price-previous)/previous*100):null,quote_at:clock(f[30]+' '+f[31]),quote_time:f[30]+' '+f[31]});}
  else {const d=payload?.data;if(!d||d.f57!==code.slice(2)||!Number.isInteger(d.f59)||d.f59<0||d.f59>6)throw Error('东方财富指数代码或精度不匹配');const scaled=k=>number(d[k])===null?null:number(d[k])/10**d.f59,stamp=number(d.f86);Object.assign(row,{price:scaled('f43'),change:scaled('f169'),change_pct:number(d.f170)===null?null:number(d.f170)/100,quote_at:stamp!==null?new Date(stamp*1000).toISOString():null,quote_time:stamp!==null?new Date(stamp*1000).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}):''});}
  return row;
 }
 function loadScript(url,read,globals=[]){
  return new Promise((resolve,reject)=>{
   const script=document.createElement('script');let finished=false;
   const clean=()=>{clearTimeout(timer);script.remove();for(const key of globals){try{delete window[key];}catch{}}};
   const finish=(error)=>{if(finished)return;finished=true;let value;try{if(!error)value=read();}catch(e){error=e;}clean();error?reject(error):resolve(value);};
   const timer=setTimeout(()=>finish(Error('请求超时')),5000);
   script.async=true;script.charset='gb18030';script.src=url;
   script.onload=()=>finish();script.onerror=()=>finish(Error('网络或浏览器阻止了来源请求'));
   document.head.appendChild(script);
  });
 }
 let serial=0;
 async function browserTransport(provider,ids){
  if(!document?.createElement)throw Error('当前环境不支持行情直连');
  const suffix=Date.now();
  if(provider<2){const prefix=provider===0?'v_':'hq_str_',globals=ids.map(id=>prefix+id);const url=provider===0?'https://qt.gtimg.cn/q='+ids.join(',')+'&_='+suffix:'https://hq.sinajs.cn/list='+ids.join(',')+'&_='+suffix;return loadScript(url,()=>Object.fromEntries(ids.map(id=>[id,window[prefix+id]])),globals);}
  const rows=await Promise.all(ids.map(async id=>{
   const callback='__guanchaoQuote'+Date.now()+'_'+(++serial);let payload;
   window[callback]=data=>{payload=data;};
   const secid=(id.startsWith('sh')?'1.':'0.')+id.slice(2);
   const url='https://push2.eastmoney.com/api/qt/stock/get?secid='+secid+'&fields=f43,f57,f58,f59,f60,f86,f169,f170&cb='+callback+'&_='+suffix;
   try{return [id,await loadScript(url,()=>{if(!payload)throw Error('东方财富未返回回调数据');return payload;},[callback])];}catch(error){return [id,{error:error.message}];}
  }));return Object.fromEntries(rows);
 }
 async function refresh(previous,now=Date.now(),transport=browserTransport){
  const old=Object.fromEntries(previous.filter(r=>codes.includes(r.id)).map(r=>[r.id,r]));const selected={},attempts=Object.fromEntries(codes.map(c=>[c,[]]));
  for(let provider=0;provider<providers.length;provider++){
   const pending=codes.filter(c=>!selected[c]||!fresh(selected[c],now));if(!pending.length)break;
   const started=Date.now();let data,error;
   try{data=await transport(provider,pending);}catch(e){error=e.message;}
   for(const id of pending){
    try{if(error)throw Error(error);if(data?.[id]?.error)throw Error(data[id].error);const row=parse(provider,id,data?.[id]);if(!valid(row,old[id],now))throw Error('报价无效、时间回退或超出可核验范围');const current=fresh(row,now);attempts[id].push({source:providers[provider],status:'ok',quote_at:row.quote_at,duration_ms:Date.now()-started,fresh:current});if(!selected[id]||Date.parse(row.quote_at)>Date.parse(selected[id].quote_at))selected[id]={...row,provider};}
    catch(e){attempts[id].push({source:providers[provider],status:'error',error:e.message,duration_ms:Date.now()-started});}
   }
  }
  return {at:new Date(now).toISOString(),rows:Object.values(selected),attempts,freshCount:Object.values(selected).filter(r=>fresh(r,now)).length};
 }
 function apply(data,report){
  const patches=new Map(report.rows.map(r=>[r.id,r]));const next={...data,markets:data.markets.map(old=>{const r=patches.get(old.id);if(!r)return old;const {provider,...quote}=r;return {...old,...quote,status:'ok',quote_status:'ok',fetched_at:report.at,live_quote:true,quote_source_fresh:fresh(r,Date.parse(report.at))};}),sources:[...(data.sources||[])]};
  for(const r of report.rows){
   const key='quote:'+r.id,index=next.sources.findIndex(s=>s.id===key),old=index>=0?next.sources[index]:{},issues=fresh(r,Date.parse(report.at))?[]:['已检查主备来源，源端报价仍较早；可能休市或延迟'];
   const source={...old,id:key,status:'ok',runtime:true,mode:r.provider?'backup':'primary',selected_source:r.source,primary_source:providers[0],backup_sources:providers.slice(1),last_success:report.at,checked_at:report.at,last_changed:data.markets.some(m=>m.id===r.id&&(m.price!==r.price||m.quote_at!==r.quote_at))?report.at:old.last_changed,count:1,error:null,quality:{status:issues.length?'warning':'ok',issues},attempts:report.attempts[r.id],health_history:[...(old.health_history||[]).slice(-11),{at:report.at,status:'ok',mode:r.provider?'backup':'primary',source:r.source,failed_attempts:report.attempts[r.id].filter(a=>a.status==='error').length}],coverage_note:'本浏览器直连 A 股指数报价；新闻、经济日历及完整日线采用后台快照。'};
   if(index>=0)next.sources[index]=source;else next.sources.push(source);
  }
  return next;
 }
 function active(now=Date.now()){const d=new Date(now+8*3600000),minute=d.getUTCHours()*60+d.getUTCMinutes();return ![0,6].includes(d.getUTCDay())&&minute>=565&&minute<=935;}
 function normalizeSymbol(raw){
  const s=String(raw||'').trim();if(!s)return null;
  const lower=s.toLowerCase();
  if(/^(sh|sz|bj)\d{6}$/.test(lower))return lower;
  if(/^hk\d{5}$/.test(lower))return lower;
  if(/^us[a-z][a-z0-9.]{0,9}$/i.test(s))return 'us'+s.slice(2).toUpperCase();
  if(/^\d{6}\.(ss|sh)$/i.test(s))return 'sh'+s.slice(0,6);
  if(/^\d{6}\.sz$/i.test(s))return 'sz'+s.slice(0,6);
  if(/^\d{1,5}\.hk$/i.test(s))return 'hk'+s.split('.')[0].padStart(5,'0');
  if(/^\d{6}$/.test(s))return /^[569]/.test(s)?'sh'+s:/^[48]/.test(s)?'bj'+s:'sz'+s;
  if(/^\d{5}$/.test(s))return 'hk'+s;
  if(/^[a-z][a-z0-9.]{0,7}$/i.test(s))return 'us'+s.toUpperCase();
  return null;
 }
 function parseCustom(code,payload){
  const f=String(payload||'').split('~');
  if(f.length<34||!f[1])throw Error('未识别该证券代码或暂无行情');
  const price=number(f[3]),change=number(f[31]),change_pct=number(f[32]);
  if(price===null||price<=0)throw Error('该代码当前无有效成交价');
  const isHK=code.startsWith('hk'),isUS=code.startsWith('us');
  const region=isHK?'港股':isUS?'美股':'A股';
  const unit=isHK?'港元':isUS?'美元':'元';
  const rawTime=String(f[30]||'').trim();
  let quote_at=clock(rawTime);
  if(!quote_at&&isUS&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(rawTime)){
   const guess=rawTime.replace(' ','T')+'-05:00';if(Number.isFinite(Date.parse(guess)))quote_at=new Date(Date.parse(guess)).toISOString();
  }
  return {
   id:code,symbol:f[2]||code.slice(2),name:String(f[1]).trim(),region,unit,precision:price<10?3:2,
   price,change,change_pct,quote_time:rawTime,quote_at,quote_timezone:isUS?'America/New_York':'Asia/Shanghai',
   source:'腾讯财经直连',source_url:'https://gu.qq.com/'+code,custom:true,status:'ok',quote_status:'ok'
  };
 }
 async function fetchCustom(rawCodes,transport=browserTransport){
  const normalized=[...new Set((rawCodes||[]).map(normalizeSymbol).filter(Boolean))].slice(0,20);
  if(!normalized.length)return [];
  const data=await transport(0,normalized);
  const rows=[];
  for(const code of normalized){
   try{rows.push(parseCustom(code,data?.[code]));}catch{}
  }
  return rows;
 }
 function parseWire(payload,now=Date.now()){
  const list=payload?.data?.fastNewsList;
  if(!Array.isArray(list))throw Error('实时快讯列表格式无效');
  const cleanTxt=v=>String(v||'').replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim();
  const fetched=new Date(now).toISOString(),rows=[];
  for(const item of list){
   const code=String(item?.code||'').trim(),title=cleanTxt(item?.title),summary=cleanTxt(item?.summary).slice(0,180);
   const showTime=String(item?.showTime||'').trim();
   if(!code||!title||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(showTime))continue;
   const published_at=showTime.replace(' ','T')+'+08:00',stamp=Date.parse(published_at);
   if(!Number.isFinite(stamp)||stamp>now+10*60000||now-stamp>7*86400000)continue;
   rows.push({
    id:'em:'+code,title,summary,url:'https://finance.eastmoney.com/a/'+code+'.html',
    source:'东方财富快讯',category:'金融',published_at,fetched_at:fetched,
    kind:'flash',selection:'实时电报直连',source_type:'wire',content_type:summary?'excerpt':'title',live_wire:true
   });
  }
  return rows;
 }
 async function fetchWire(now=Date.now(),fetcher=typeof fetch==='function'?fetch:null){
  if(!fetcher)return [];
  const controller=typeof AbortController!=='undefined'?new AbortController():null;
  const timer=controller?setTimeout(()=>controller.abort(),6000):null;
  try{
   const url='https://np-listapi.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&pageSize=30&sortEnd=&req_trace='+now;
   const res=await fetcher(url,controller?{signal:controller.signal}:{});
   if(!res?.ok)throw Error('HTTP '+res?.status);
   return parseWire(await res.json(),now);
  }finally{if(timer)clearTimeout(timer);}
 }
 function formatAmount(yuan){
  if(typeof yuan!=='number'||!Number.isFinite(yuan))return '—';
  const abs=Math.abs(yuan),sign=yuan<0?'-':'';
  if(abs>=1e12)return sign+(abs/1e12).toFixed(2)+' 万亿';
  if(abs>=1e10)return sign+Math.round(abs/1e8).toLocaleString('en-US')+' 亿';
  return sign+(abs/1e8).toFixed(1)+' 亿';
 }
 function parseTurnoverDays(payload,code){
  const rawDays=payload?.data?.[code]?.data;
  if(!Array.isArray(rawDays))throw Error(code+' 缺少多日分时量能');
  const out={};
  for(const entry of rawDays){
   const d=String(entry?.date||'');if(!/^\d{8}$/.test(d))continue;
   const day=`${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6,8)}`,pts=new Map();
   for(const item of entry.data||[]){
    const f=String(item).trim().split(/\s+/);if(f.length<4||!/^\d{4}$/.test(f[0]))continue;
    const hh=+f[0].slice(0,2),mm=+f[0].slice(2),mins=hh*60+mm;
    if(!((mins>=570&&mins<=690)||(mins>=780&&mins<=900)))continue;
    const amt=number(f[3]);if(amt!==null&&amt>0)pts.set(`${String(hh).padStart(2,'0')}:${String(mm).padStart(2,'0')}`,amt);
   }
   if(pts.size)out[day]=[...pts.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([time,amount])=>({time,amount}));
  }
  return out;
 }
 function atOrBefore(pts,clockStr){
  let picked=null;
  for(const p of pts){if(p.time<=clockStr)picked=p.amount;else break;}
  return picked!==null?picked:pts[0].amount;
 }
 function parseTurnover(shPayload,szPayload,sourceName='腾讯财经直连',now=Date.now()){
  const shDays=parseTurnoverDays(shPayload,'sh000001'),szDays=parseTurnoverDays(szPayload,'sz399001');
  const commonDates=Object.keys(shDays).filter(d=>szDays[d]).sort().reverse();
  for(let i=0;i<commonDates.length-1;i++){
   const todayDate=commonDates[i],prevDate=commonDates[i+1];
   const shT=shDays[todayDate],szT=szDays[todayDate],shP=shDays[prevDate],szP=szDays[prevDate];
   if(shP.at(-1).time<'14:55'||szP.at(-1).time<'14:55')continue;
   const commonClock=shT.at(-1).time<szT.at(-1).time?shT.at(-1).time:szT.at(-1).time;
   const shNow=atOrBefore(shT,commonClock),szNow=atOrBefore(szT,commonClock);
   const shPrevSame=atOrBefore(shP,commonClock),szPrevSame=atOrBefore(szP,commonClock);
   const shPrevFull=shP.at(-1).amount,szPrevFull=szP.at(-1).amount;
   const total=shNow+szNow,prevSame=shPrevSame+szPrevSame,prevTotal=shPrevFull+szPrevFull;
   if(total<1e9||prevSame<1e9||prevTotal<1e10)continue;
   const quote_at=`${todayDate}T${commonClock}:00+08:00`,stamp=Date.parse(quote_at);
   if(!Number.isFinite(stamp)||stamp>now+3*60000||now-stamp>12*86400000)continue;
   return {
    id:'cn_turnover',date:todayDate,previous_date:prevDate,time:commonClock,closed:commonClock>='15:00',
    total,sh_total:shNow,sz_total:szNow,previous_same_time:prevSame,previous_total:prevTotal,
    delta:total-prevSame,delta_pct:(total/prevSame-1)*100,quote_at,source:sourceName,
    fetched_at:new Date(now).toISOString(),status:'ok',live_turnover:true
   };
  }
  throw Error('未找到可对齐的两市成交额');
 }
 async function browserTurnoverTransport(alt=false){
  if(!document?.createElement)throw Error('当前环境不支持量能直连');
  const host=alt?'https://proxy.finance.qq.com/ifzqgtimg':'https://web.ifzq.gtimg.cn';
  const fetchOne=code=>{
   const key='__gcTurn'+Date.now()+'_'+(++serial);
   return loadScript(`${host}/appstock/app/day/query?code=${code}&_var=${key}&_=${Date.now()}`,()=>window[key],[key]);
  };
  const [sh,sz]=await Promise.all([fetchOne('sh000001'),fetchOne('sz399001')]);
  return {sh,sz};
 }
 async function refreshTurnover(previous,now=Date.now(),transport=browserTurnoverTransport){
  const names=['腾讯财经直连','腾讯财经备用通道'];
  for(const alt of [false,true]){
   try{
    const {sh,sz}=await transport(alt);
    const row=parseTurnover(sh,sz,names[alt?1:0],now);
    if(previous?.quote_at&&Date.parse(row.quote_at)<Date.parse(previous.quote_at))throw Error('拒绝成交额时刻回退');
    return row;
   }catch{}
  }
  return null;
 }
 return {codes,providers,parse,valid,fresh,target,refresh,apply,active,normalizeSymbol,parseCustom,fetchCustom,parseWire,fetchWire,formatAmount,parseTurnover,refreshTurnover};
})();
if(typeof module!=='undefined')module.exports=LiveQuotes;

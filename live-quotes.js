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
 function loadScript(url,read,globals=[],charset='gb18030'){
  return new Promise((resolve,reject)=>{
   const script=document.createElement('script');let finished=false;
   const clean=()=>{clearTimeout(timer);script.remove();for(const key of globals){try{delete window[key];}catch{}}};
   const finish=(error)=>{if(finished)return;finished=true;let value;try{if(!error)value=read();}catch(e){error=e;}clean();error?reject(error):resolve(value);};
   const timer=setTimeout(()=>finish(Error('请求超时')),5000);
   script.async=true;script.charset=charset;script.src=url;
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
  const iopvRaw=f.length>78?number(f[78]):null,iopv=iopvRaw!==null&&iopvRaw>0?iopvRaw:null;
  const premRaw=f.length>77?number(f[77]):null;
  const iopv_premium_pct=iopv!==null?Number(((price/iopv-1)*100).toFixed(2)):premRaw!==null?Number(premRaw.toFixed(2)):null;
  return {
   id:code,symbol:f[2]||code.slice(2),name:String(f[1]).trim(),region,unit,precision:price<10?3:2,
   price,change,change_pct,iopv,iopv_premium_pct,quote_time:rawTime,quote_at,quote_timezone:isUS?'America/New_York':'Asia/Shanghai',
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
 function cleanText(v){return String(v||'').replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim();}
 function isChineseTitle(t){const s=String(t||''),han=(s.match(/[\p{Script=Han}]/gu)||[]).length,lat=(s.match(/[A-Za-z]/g)||[]).length;return han>=2&&han>=lat*0.2;}
 function classifyTitle(t,fallback='金融'){
  const s=String(t||'');
  if(/AI|人工智能|大模型|OpenAI|Gemini|芯片|半导体|苹果|英伟达|NVIDIA|算力|机器人|开源|软件|华为|小米|模型/i.test(s))return '科技';
  if(/俄|乌克兰|伊朗|中东|战争|以色列|欧盟|北约|联合国|外交|选举|大选|关税|停火|总统|首相/.test(s))return '全球';
  if(/国务院|证监会|发改委|财政部|人大|工信部|国常会/.test(s))return '政治';
  if(/股|债|汇|利率|降息|加息|美联储|央行|通胀|CPI|GDP|PMI|财报|黄金|原油|基金|银行|IPO|市值|营收/.test(s))return '金融';
  return fallback;
 }
 function parseWire(payload,now=Date.now()){
  const list=payload?.data?.fastNewsList;
  if(!Array.isArray(list))throw Error('实时快讯列表格式无效');
  const fetched=new Date(now).toISOString(),rows=[];
  for(const item of list){
   const code=String(item?.code||'').trim(),title=cleanText(item?.title),summary=cleanText(item?.summary).slice(0,180);
   const showTime=String(item?.showTime||'').trim();
   if(!code||!title||!isChineseTitle(title)||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(showTime))continue;
   const published_at=showTime.replace(' ','T')+'+08:00',stamp=Date.parse(published_at);
   if(!Number.isFinite(stamp)||stamp>now+10*60000||now-stamp>7*86400000)continue;
   rows.push({
    id:'em:'+code,title,summary,url:'https://finance.eastmoney.com/a/'+code+'.html',
    source:'东方财富快讯',category:classifyTitle(title,'金融'),published_at,fetched_at:fetched,
    kind:'flash',selection:'实时电报直连',source_type:'wire',content_type:summary?'excerpt':'title',live_wire:true
   });
  }
  return rows;
 }
 function parseWscnHeadlines(payload,now=Date.now()){
  const items=payload?.data?.items;
  if(!Array.isArray(items))throw Error('华尔街见闻实时要闻格式无效');
  const fetched=new Date(now).toISOString(),rows=[];
  for(const entry of items){
   const r=entry?.resource;if(!r||r.is_priced)continue;
   const id=String(r.id||'').trim(),title=cleanText(r.title),summary=cleanText(r.content_short).slice(0,220);
   const uri=String(r.uri||'').trim(),epoch=number(r.display_time);
   if(!id||!title||!isChineseTitle(title)||/见闻历|早鸟|最后优惠|限时优惠|免费领取|报名通道|会员专享/.test(title)||!uri.startsWith('https://wallstreetcn.com/')||epoch===null)continue;
   const ms=epoch*1000;if(ms>now+10*60000||now-ms>7*86400000)continue;
   const rawImg=String(r.image?.uri||'').replace(/^http:\/\//i,'https://');
   const images=rawImg.startsWith('https://')?[{url:rawImg}]:[];
   rows.push({
    id:'wsc-live:'+id,title,summary,url:uri,source:'华尔街见闻',category:classifyTitle(title,'金融'),
    published_at:new Date(ms).toISOString(),fetched_at:fetched,kind:'headline',selection:'实时要闻直连',
    source_type:'media',content_type:summary?'excerpt':'title',images,live_wire:true
   });
  }
  return rows;
 }
 function parseSinaHeadlines(payload,defaultCategory='金融',now=Date.now()){
  const list=payload?.result?.data;
  if(!Array.isArray(list))throw Error('新浪滚动要闻格式无效');
  const fetched=new Date(now).toISOString(),rows=[];
  for(const item of list){
   const docid=String(item?.docid||item?.oid||'').replace(/[^a-zA-Z0-9:_-]/g,'');
   const title=cleanText(item?.title),summary=cleanText(item?.intro).slice(0,220);
   const source=cleanText(item?.media_name)||'新浪资讯';
   const url=String(item?.url||item?.wapurl||'').trim().replace(/^http:\/\//i,'https://');
   const epoch=number(item?.ctime);
   if(!docid||!title||!isChineseTitle(title)||!url.startsWith('https://')||epoch===null)continue;
   const ms=epoch*1000;if(ms>now+10*60000||now-ms>7*86400000)continue;
   const rawImg=String(item?.images?.[0]?.u||'').trim().replace(/^http:\/\//i,'https://');
   const images=rawImg.startsWith('https://')?[{url:rawImg}]:[];
   rows.push({
    id:'sina:'+docid,title,summary,url,source,category:classifyTitle(title,defaultCategory),
    published_at:new Date(ms).toISOString(),fetched_at:fetched,kind:'headline',selection:'实时要闻直连',
    source_type:'media',content_type:summary?'excerpt':'title',images,live_wire:true
   });
  }
  return rows;
 }
 async function fetchJsonWithTimeout(url,fetcher){
  const controller=typeof AbortController!=='undefined'?new AbortController():null;
  const timer=controller?setTimeout(()=>controller.abort(),6000):null;
  try{
   const res=await fetcher(url,controller?{signal:controller.signal}:{});
   if(!res?.ok)throw Error('HTTP '+res?.status);
   return await res.json();
  }finally{if(timer)clearTimeout(timer);}
 }
 async function fetchWire(now=Date.now(),fetcher=typeof fetch==='function'?fetch:null){
  if(!fetcher)return [];
  const url='https://np-listapi.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&pageSize=30&sortEnd=&req_trace='+now;
  return parseWire(await fetchJsonWithTimeout(url,fetcher),now);
 }
 async function fetchSinaRoll(lid,category,num=12,now=Date.now()){
  if(typeof document==='undefined'||typeof document.createElement!=='function')return [];
  const cb='__gcSinaRoll'+Date.now()+'_'+(++serial);let payload;
  window[cb]=d=>{payload=d;};
  const url=`https://feed.mix.sina.com.cn/api/roll/get?pageid=153&lid=${lid}&k=&num=${num}&page=1&callback=${cb}&_=${now}`;
  const data=await loadScript(url,()=>{if(!payload)throw Error('新浪未返回数据');return payload;},[cb],'utf-8');
  return parseSinaHeadlines(data,category,now);
 }
 async function fetchLiveNews(now=Date.now(),fetcher=typeof fetch==='function'?fetch:null){
  const tasks=[
   fetcher?fetchWire(now,fetcher):Promise.resolve([]),
   fetcher?fetchJsonWithTimeout('https://api-one-wscn.awtmt.com/apiv1/content/information-flow?channel=global&accept=article&limit=18',fetcher).then(p=>parseWscnHeadlines(p,now)):Promise.resolve([]),
   fetchSinaRoll(2511,'全球',10,now),
   fetchSinaRoll(2515,'科技',10,now),
   fetchSinaRoll(2516,'金融',12,now)
  ];
  const settled=await Promise.allSettled(tasks);
  const all=settled.flatMap(s=>s.status==='fulfilled'?s.value:[]);
  all.sort((a,b)=>Date.parse(b.published_at)-Date.parse(a.published_at));
  const seenTitle=new Set(),seenUrl=new Set(),deduped=[];
  for(const row of all){
   const key=row.title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
   if(seenTitle.has(key)||seenUrl.has(row.url))continue;
   seenTitle.add(key);seenUrl.add(row.url);deduped.push(row);
  }
  return deduped;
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
 const coreEtfMeta=[
  {id:'sh588200',code:'588200',name:'科创芯片ETF',cross_border:false},
  {id:'sz159915',code:'159915',name:'创业板ETF',cross_border:false},
  {id:'sz159740',code:'159740',name:'恒生科技ETF',cross_border:true,underlying:'恒生科技'},
  {id:'sh518880',code:'518880',name:'黄金ETF',cross_border:false},
  {id:'sh515180',code:'515180',name:'红利ETF',cross_border:false},
  {id:'sz159632',code:'159632',name:'纳斯达克ETF',cross_border:true,underlying:'纳斯达克'}
 ];
 function applyLiveEtfQuotes(previousList,quoteMap,now=Date.now()){
  if(!Array.isArray(previousList)||previousList.length!==coreEtfMeta.length)return null;
  const prevById=new Map(previousList.map(r=>[r.id,r]));
  const updated=[];
  for(const meta of coreEtfMeta){
   const old=prevById.get(meta.id);
   if(!old||!Array.isArray(old.recent_closes)||old.recent_closes.length<20)return null;
   const raw=quoteMap?.[meta.id];
   if(!raw)return null;
   let parsed;try{parsed=parseCustom(meta.id,raw);}catch{return null;}
   const qDate=/^\d{8}/.test(parsed.quote_time||'')?`${parsed.quote_time.slice(0,4)}-${parsed.quote_time.slice(4,6)}-${parsed.quote_time.slice(6,8)}`:old.asof;
   const series=old.recent_closes.map(x=>({...x}));
   if(qDate&&series.at(-1)?.date===qDate)series[series.length-1]={date:qDate,close:parsed.price};
   else if(qDate&&series.at(-1)&&qDate>series.at(-1).date)series.push({date:qDate,close:parsed.price});
   if(series.length<21)return null;
   const closes=series.map(x=>x.close);
   const ma20=closes.slice(-20).reduce((s,v)=>s+v,0)/20;
   const base20=closes.at(-21);
   if(!base20||base20<=0||!ma20||ma20<=0)return null;
   const ret20=(parsed.price/base20-1)*100,bias20=(parsed.price/ma20-1)*100;
   const iopv=parsed.iopv??old.iopv??null;
   const iopvPrem=iopv?Number(((parsed.price/iopv-1)*100).toFixed(2)):(parsed.iopv_premium_pct??old.iopv_premium_pct??null);
   updated.push({
    ...old,...meta,
    price:Number(parsed.price.toFixed(4)),
    change:Number((parsed.change??0).toFixed(4)),
    change_pct:Number((parsed.change_pct??0).toFixed(2)),
    return_20d_pct:Number(ret20.toFixed(2)),
    ma20:Number(ma20.toFixed(4)),
    above_ma20:parsed.price>=ma20,
    ma20_bias_pct:Number(bias20.toFixed(2)),
    iopv,iopv_premium_pct:iopvPrem,
    asof:qDate||old.asof,
    quote_time:parsed.quote_time||old.quote_time,
    recent_closes:series.slice(-22),
    source:'腾讯财经直连',
    fetched_at:new Date(now).toISOString(),
    status:'ok',live_etf:true
   });
  }
  updated.sort((a,b)=>b.return_20d_pct-a.return_20d_pct||a.code.localeCompare(b.code));
  updated.forEach((r,i)=>{r.rank=i+1;});
  return updated;
 }
 async function refreshEtfMomentum(previousList,now=Date.now(),transport=browserTransport){
  if(!Array.isArray(previousList)||previousList.length!==coreEtfMeta.length)return null;
  try{
   const rawMap=await transport(0,coreEtfMeta.map(m=>m.id));
   return applyLiveEtfQuotes(previousList,rawMap,now);
  }catch{return null;}
 }
 function parseSouthboundPayload(payload,now=Date.now()){
  const d=payload?.data,sh=d?.sh2hk,sz=d?.sz2hk;
  const shWan=number(sh?.netBuyAmt),szWan=number(sz?.netBuyAmt);
  if(shWan===null||szWan===null)throw Error('港股通净买额无效');
  const turnWan=(number(sh?.buySellAmt)||0)+(number(sz?.buySellAmt)||0);
  if(turnWan<=0&&shWan+szWan===0)throw Error('港股通尚未开盘');
  const totalYuan=(shWan+szWan)*1e4;
  const dateStr=String(sh?.date2||sz?.date2||'').slice(0,10)||new Date(now+8*3600000).toISOString().slice(0,10);
  return {
   id:'hk_southbound',date:dateStr,
   net_inflow_yuan:Math.round(totalYuan),net_inflow_yi:Number((totalYuan/1e8).toFixed(2)),
   sh_net_inflow_yuan:Math.round(shWan*1e4),sz_net_inflow_yuan:Math.round(szWan*1e4),
   turnover_yuan:Math.round(turnWan*1e4),realtime:true,
   source:'东方财富沪深港通直连',fetched_at:new Date(now).toISOString(),status:'ok',live_southbound:true
  };
 }
 async function refreshSouthbound(previous,now=Date.now()){
  if(typeof document==='undefined'||typeof document.createElement!=='function')return null;
  const cb='__gcKamt'+Date.now()+'_'+(++serial);let payload;
  window[cb]=d=>{payload=d;};
  const url=`https://push2.eastmoney.com/api/qt/kamt/get?cb=${cb}&fields1=f1,f2,f3,f4&fields2=f51,f52,f53,f54,f56,f62,f63,f65,f66&_=${now}`;
  try{
   const res=await loadScript(url,()=>{if(!payload)throw Error('未返回港股通数据');return payload;},[cb],'utf-8');
   const row=parseSouthboundPayload(res,now);
   if(previous?.date&&row.date<previous.date)return null;
   return row;
  }catch{return null;}
 }
 return {codes,providers,parse,valid,fresh,target,refresh,apply,active,normalizeSymbol,parseCustom,fetchCustom,parseWire,parseWscnHeadlines,parseSinaHeadlines,fetchWire,fetchLiveNews,formatAmount,parseTurnover,refreshTurnover,coreEtfMeta,applyLiveEtfQuotes,refreshEtfMomentum,parseSouthboundPayload,refreshSouthbound};
})();
if(typeof module!=='undefined')module.exports=LiveQuotes;

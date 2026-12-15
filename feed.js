'use strict';
// One event per story. Source timestamps stay separate from calendar plans and quotes.
const HomeFeed=(()=>{
 const time=v=>Number.isFinite(Date.parse(v||''))?Date.parse(v):0;
 const title=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
 function url(value){try{const u=new URL(value);u.hash='';for(const k of [...u.searchParams.keys()])if(/^(utm_|spm|from$|source$|fbclid$)/i.test(k))u.searchParams.delete(k);return u.href;}catch{return '';}}
 const chinese=n=>{const t=String(n.title||''),han=(t.match(/[\p{Script=Han}]/gu)||[]).length,latin=(t.match(/[A-Za-z]/g)||[]).length;return han>=2&&han>=latin*.2;};
 const hasValue=v=>v!==null&&v!==undefined&&String(v).trim()!=='';
 function stories(data,now=Date.now()){
  const news=new Map((data.news||[]).filter(n=>!n.leisure&&chinese(n)).map(n=>[n.id,n])),pool=[],linked=new Set();
  const recent=n=>n?.title&&chinese(n)&&time(n.published_at)>now-7*86400000&&time(n.published_at)<=now+5*60000;
  for(const event of data.events||[]){
   if(event.active===false)continue;
   const reports=(event.articles||[]).map(n=>news.get(n.id)||n).filter(n=>!n.leisure&&recent(n));
   const articles=reports.filter(n=>n.kind==='headline'||n.featured).sort((a,b)=>time(b.published_at)-time(a.published_at));
   if(!articles.length)continue;
   const article=articles[0],groups=new Set(reports.map(n=>title(n.title))),multiple=groups.size>1||(event.changes||[]).some(c=>c.type==='content_updated');
   const sourceCount=new Set(reports.map(n=>n.source).filter(Boolean)).size;
   const ageHours=Math.max(0,(now-time(article.published_at))/3600000);
   const resonance=sourceCount>=3&&ageHours<=18?sourceCount:0;
   reports.forEach(n=>linked.add(n.id));
   pool.push({key:'story:'+event.id,type:multiple?'event':'news',article,event,at:article.published_at,resonance});
  }
  for(const n of news.values())if(!linked.has(n.id)&&recent(n)&&(n.kind==='headline'||n.featured))pool.push({key:'news:'+n.id,type:'news',article:n,at:n.published_at,resonance:0});
  pool.sort((a,b)=>time(b.at)-time(a.at)||a.key.localeCompare(b.key));
  const ids=new Set(),titles=new Set(),urls=new Set();
  return pool.filter(item=>{const n=item.article,t=title(n.title),u=url(n.url);if(ids.has(n.id)||titles.has(t)||(u&&urls.has(u)))return false;ids.add(n.id);titles.add(t);if(u)urls.add(u);return true;});
 }
 function wires(data,now=Date.now(),excludeTitles=new Set(),excludeUrls=new Set()){
  const seenT=new Set(excludeTitles),seenU=new Set(excludeUrls),rows=[];
  const raw=[...(data.news||[])].filter(n=>n?.kind==='flash'&&n.title&&chinese(n)&&time(n.published_at)>now-36*3600000&&time(n.published_at)<=now+5*60000).sort((a,b)=>time(b.published_at)-time(a.published_at));
  for(const n of raw){
   const t=title(n.title),u=url(n.url);
   if(seenT.has(t)||(u&&seenU.has(u)))continue;
   seenT.add(t);if(u)seenU.add(u);rows.push(n);
   if(rows.length>=36)break;
  }
  const bundles=[];
  for(let i=0;i<rows.length;i+=4){
   const chunk=rows.slice(i,i+4);
   bundles.push({key:'wire:'+chunk[0].id,type:'wire',articles:chunk,at:chunk[0].published_at});
  }
  return bundles;
 }
 function calendar(data,now=Date.now()){
  const important=/CPI|PPI|GDP|PMI|PCE|非农|失业|就业|利率|议息|消费|零售|工业增加|央行|通胀|国内生产|国民经济|采购经理/i;
  const rows=(data.calendar||[]).filter(e=>e.title&&important.test(e.title));
  const score=e=>(['中国','美国'].includes(e.country)?4:0)+(e.forecast!==null&&e.forecast!==undefined?2:0)+(e.record_type==='indicator'?1:0);
  const released=rows.filter(e=>hasValue(e.actual)&&time(e.scheduled_at||e.date)>now-7*86400000&&time(e.scheduled_at||e.date)<=now).sort((a,b)=>(['中国','美国'].includes(b.country)?1:0)-(['中国','美国'].includes(a.country)?1:0)||time(b.scheduled_at||b.date)-time(a.scheduled_at||a.date)||score(b)-score(a));
  const future=rows.filter(e=>!hasValue(e.actual)&&(e.scheduled_at?time(e.scheduled_at)>=now:(e.end_date||e.source_date||e.date)>=new Date(now).toLocaleDateString('sv-SE',{timeZone:e.source_timezone||'America/New_York'}))).sort((a,b)=>time(a.scheduled_at||a.date)-time(b.scheduled_at||b.date)||score(b)-score(a));
  return {released:released.slice(0,2),future:future.slice(0,1)};
 }
 function orderForWaterfall(list){
  const resonant=list.filter(i=>i.resonance>=3).sort((a,b)=>b.resonance-a.resonance||time(b.at)-time(a.at)).slice(0,3);
  const resonantKeys=new Set(resonant.map(i=>i.key));
  const rest=list.filter(i=>!resonantKeys.has(i.key));
  // Gentle anti-clustering: avoid 3+ consecutive cards from the exact same outlet when peers are close in time.
  const balanced=[];
  while(rest.length){
   const last1=balanced.at(-1)?.article?.source,last2=balanced.at(-2)?.article?.source;
   let pickIdx=0;
   if(last1&&last1===last2){
    const alt=rest.findIndex((x,idx)=>idx<8&&x.article?.source!==last1&&time(rest[0].at)-time(x.at)<3*3600000);
    if(alt>0)pickIdx=alt;
   }
   balanced.push(rest.splice(pickIdx,1)[0]);
  }
  return [...resonant,...balanced];
 }
 function compose(data,{now=Date.now(),watch=[],customQuotes=[]}={}){
  const rawStories=stories(data,now),news=orderForWaterfall(rawStories),cal=calendar(data,now),markets=data.markets||[];
  const storyTitles=new Set(news.map(i=>title(i.article.title))),storyUrls=new Set(news.map(i=>url(i.article.url)).filter(Boolean));
  const wireBundles=wires(data,now,storyTitles,storyUrls);
  const seen=new Set([...storyTitles,...storyUrls]),leisure=[];
  const pool=(data.news||[]).filter(n=>n.leisure&&chinese(n)&&time(n.published_at)>now-30*86400000&&time(n.published_at)<=now+5*60000).sort((a,b)=>time(b.published_at)-time(a.published_at)),sources=[...new Set(pool.map(n=>n.source))];
  while(pool.length){for(const source of sources){const index=pool.findIndex(n=>n.source===source);if(index<0)continue;const n=pool.splice(index,1)[0],u=url(n.url),t=title(n.title);if(seen.has(u)||seen.has(t))continue;seen.add(u);seen.add(t);leisure.push({key:'leisure:'+n.id,type:'leisure',article:n,at:n.published_at});}}
  const technical=watch.map(id=>markets.find(m=>m.id===id)).filter(m=>m&&m.asset_class!=='rates'&&m.history?.length>=35).slice(0,2);
  const watchedPool=[...watch.map(id=>markets.find(m=>m.id===id)).filter(Boolean),...(customQuotes||[])];
  const seenMover=new Set();
  const movers=watchedPool.filter(m=>{if(!m||seenMover.has(m.id)||m.asset_class==='rates'||!Number.isFinite(m.change_pct)||Math.abs(m.change_pct)<2.2)return false;seenMover.add(m.id);return true;}).sort((a,b)=>Math.abs(b.change_pct)-Math.abs(a.change_pct)).slice(0,4);
  const items=[{key:'market:overview',type:'market',region:'selected'}];
  const etfRows=Array.isArray(data.etf_momentum)&&data.etf_momentum.length===6?[...data.etf_momentum].sort((a,b)=>(b.return_20d_pct??-999)-(a.return_20d_pct??-999)):[];
  const etfCard=etfRows.length?{key:'market:etf-momentum',type:'etf_momentum',rows:etfRows}:null;
  const inserts=[...cal.released.map(row=>({key:'calendar:'+row.id,type:'calendar',row})),...cal.future.map(row=>({key:'calendar:'+row.id,type:'calendar',row}))];
  const wireQueue=[...wireBundles];
  news.slice(0,96).forEach((item,i)=>{
   items.push(item);
   if(i===0&&etfCard)items.push(etfCard);
   if(i===1&&wireQueue.length)items.push(wireQueue.shift());
   else if(i>1&&(i-1)%5===0&&wireQueue.length)items.push(wireQueue.shift());
   if(i===2&&movers.length)items.push({key:'market:movers',type:'mover',rows:movers});
   if(i>=4&&(i-4)%6===0&&leisure.length)items.push(leisure.shift());
   if(i===1&&inserts[0])items.push(inserts[0]);
   if(i===3&&technical[0])items.push({key:'technical:'+technical[0].id,type:'technical',market:technical[0]});
   if(i===6&&inserts[1])items.push(inserts[1]);
   if(i===8)items.push({key:'market:world',type:'market',region:'world'});
   if(i===10&&inserts[2])items.push(inserts[2]);
   if(i===13&&technical[1])items.push({key:'technical:'+technical[1].id,type:'technical',market:technical[1]});
  });
  if(etfCard&&!items.some(x=>x.key===etfCard.key))items.push(etfCard);
  for(const item of [...inserts,...technical.map(m=>({key:'technical:'+m.id,type:'technical',market:m}))])if(!items.some(x=>x.key===item.key))items.push(item);
  if(!news.length&&wireQueue.length)items.push(...wireQueue.splice(0,3));
  for(const w of wireQueue)items.push({...w,wireOverflow:news.length>0});
  const hasPrimaryContent=news.length>0||wireBundles.length>0;
  leisure.forEach((l,idx)=>items.push({...l,leisureOverflow:hasPrimaryContent||idx>=6}));
  return items;
 }
 function select(items,filter,category='all'){
  if(filter==='all')return items.filter(i=>!i.leisureOverflow&&!i.wireOverflow);
  const selected=items.filter(i=>filter==='market'?['market','etf_momentum','technical','mover'].includes(i.type):i.type===filter);
  return filter==='leisure'&&category!=='all'?selected.filter(i=>category==='other'?!['电竞','游戏','影视','音乐','动漫'].includes(i.article?.category):i.article?.category===category):selected;
 }
 return {stories,wires,calendar,compose,select,title,url,chinese};
})();
if(typeof module!=='undefined')module.exports=HomeFeed;

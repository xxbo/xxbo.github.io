'use strict';
const $ = s => document.querySelector(s);
const safeLoad = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const state = { data: {markets:[],news:[],calendar:[],sources:[]}, view:'overview', category:'全部', tier:'headline', limit:12,
  followedTopics:safeLoad('current:followedTopics',Topics.definitions.map(t=>t.id)), visitBaseline:safeLoad('current:briefVisit',null), visitRecorded:false, saved:safeLoad('current:saved',{}), read:safeLoad('current:read',{}), watch:safeLoad('current:watch',['sz399006','sh000688','hkHSTECH']), customWatch:safeLoad('current:customWatch',[]), customQuotes:[], pendingWireItems:[] };
state.followedTopics=Array.isArray(state.followedTopics)?state.followedTopics.filter(id=>Topics.byId(id)):Topics.definitions.map(t=>t.id);
state.customWatch=Array.isArray(state.customWatch)?[...new Set(state.customWatch.map(c=>typeof LiveQuotes!=='undefined'?LiveQuotes.normalizeSymbol(c):String(c||'').trim()).filter(Boolean))].slice(0,20):[];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl = u => { try { const p = new URL(u); return p.protocol === 'https:' ? p.href : '#'; } catch { return '#'; } };
const persist = (key, val) => { try {localStorage.setItem('current:'+key,JSON.stringify(val));} catch {toast('浏览器未允许保存，当前会话仍可使用');} };
const num = n => typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}) : '—';
const signed = n => typeof n === 'number' && Number.isFinite(n) ? (n>0?'+':'')+n.toFixed(2)+'%' : '—';
const direction = n => n>0?'up':n<0?'down':'';
const fmt = d => {const v=new Date(d);return d&&!isNaN(v)?v.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'时间未提供';};
function relative(d){const date=new Date(d);if(!d||isNaN(date))return '时间未提供';const mins=(Date.now()-date.getTime())/60000;if(mins<0)return fmt(d);if(mins<60)return Math.max(1,Math.floor(mins))+' 分钟前';if(mins<1440)return Math.floor(mins/60)+' 小时前';return fmt(d);}
function quoteTime(s){if(/^\d{14}$/.test(s||''))return `${s.slice(4,6)}-${s.slice(6,8)} ${s.slice(8,10)}:${s.slice(10,12)}`;return s||'时间未提供';}
let toastTimer;
function toast(text){$('#toast').textContent=text;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),2400);}
function articleRoute(n){return '#/news/'+encodeURIComponent(n.category)+'/article/'+encodeURIComponent(n.id);}
function sparkline(points, change){const p=(points||[]).filter(p=>Number.isFinite(p.close)).slice(-30);if(p.length<2)return '<div class="history-note">历史走势暂不可用</div>';const vals=p.map(x=>x.close),min=Math.min(...vals),max=Math.max(...vals),span=max-min||1;const xy=vals.map((v,i)=>`${(i/(vals.length-1)*160).toFixed(2)},${(25-(v-min)/span*21).toFixed(2)}`).join(' ');const color=vals.at(-1)>=vals[0]?'var(--red)':'var(--green)';return `<svg viewBox="0 0 160 28" preserveAspectRatio="none" role="img" aria-label="最近${p.length}个日线收盘价走势"><polygon points="0,28 ${xy} 160,28" fill="${color}" opacity=".07"/><polyline points="${xy}" fill="none" stroke="${color}" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`;}
function renderMarkets(){renderMarketScope();const markets=homeMarketRows();$('#markets').innerHTML=markets.length?markets.map(m=>`<a class="market" href="#/markets/${encodeURIComponent(m.id)}"><div class="market-name">${esc(m.name)}<small>${esc(m.region)}</small></div><div class="price">${marketPrice(m)}</div><div class="change ${marketTone(m)}"><span>${marketDelta(m)}</span><small>${esc(marketUnit(m))}</small></div>${globalSparkline(m)}<span class="quote-time">${esc(m.source||'来源待恢复')} · ${esc(marketQuoteLabel(m))}</span>${quoteHealthMarkup(m)}</a>`).join(''):'<div class="empty">这个范围暂时没有数据。<a href="#/global">查看全球市场与来源状态 →</a></div>';}
function renderWatch(){
 const markets=state.data.markets||[],customMap=new Map((state.customQuotes||[]).map(q=>[q.id,q]));
 const builtinRows=(state.watch||[]).map(id=>{const m=markets.find(m=>m.id===id);return m?`<a class="watch-row" href="#/markets/${encodeURIComponent(m.id)}"><div>${esc(m.name)}<small>${esc(m.id.toUpperCase())}</small></div><div class="watch-value"><strong>${marketPrice(m)}</strong><span class="${marketTone(m)}">${marketDelta(m)}</span></div></a>`:'';}).filter(Boolean);
 const customRows=(state.customWatch||[]).map(code=>{const q=customMap.get(code);return q?`<div class="watch-row watch-row-custom"><a class="watch-custom-link" href="${safeUrl(q.source_url)}" target="_blank" rel="noopener noreferrer"><div>${esc(q.name)} <span class="watch-ext">↗</span><small>${esc(q.region)} · ${esc(q.symbol||code.toUpperCase())}</small></div><div class="watch-value"><strong>${GlobalMarkets.number(q,q.price)}</strong><span class="${direction(q.change_pct)}">${signed(q.change_pct)}</span></div></a><button type="button" class="watch-custom-remove" data-remove-custom="${esc(code)}" aria-label="移除自选 ${esc(q.name)}" title="移除自选">×</button></div>`:`<div class="watch-row watch-row-custom"><div class="watch-custom-link"><div>${esc(code.toUpperCase())}<small>自选代码 · 直连获取中</small></div><div class="watch-value"><strong>—</strong><span>—</span></div></div><button type="button" class="watch-custom-remove" data-remove-custom="${esc(code)}" aria-label="移除自选 ${esc(code)}" title="移除自选">×</button></div>`;});
 const allRows=[...builtinRows,...customRows];
 $('#watch-list').innerHTML=allRows.length?allRows.join(''):'<div class="empty">输入代码添加个股/ETF，或点击「编辑指数」选择宏观标的</div>';
 $('#watch-options').innerHTML=markets.map(m=>`<label><input type="checkbox" value="${esc(m.id)}" ${state.watch.includes(m.id)?'checked':''}> ${esc(m.name)}</label>`).join('');
}
function filteredNews(){let pool=state.view==='saved'?Object.values(state.saved):(state.data.news||[]).filter(n=>typeof HomeFeed==='undefined'||HomeFeed.chinese(n));if(state.view!=='saved')pool=readingSortNews(pool);const seen=new Set();return pool.filter(n=>{if(state.view==='overview'&&state.homePickedIds?.includes(n.id))return false;const query=$('#search').value.trim().toLowerCase();return (state.view==='saved'||state.tier==='all'||n.kind===state.tier)&&(state.category==='全部'||n.category===state.category)&&(!query||(n.title+' '+n.source).toLowerCase().includes(query))&&(!$('#unread').checked||!state.read[n.id])&&acceptEvent(n);});function acceptEvent(n){const key=state.view!=='saved'&&$('#group-events').checked?(n.event_id||n.id):n.id;if(seen.has(key))return false;seen.add(key);return true;}}
function renderNews(){const items=filteredNews();const sortHost=$('#news-sort');if(sortHost){sortHost.hidden=state.view==='saved';sortHost.value=readingStore().sort;}$('#news-total').textContent=items.length+' 条线索';$('#saved-count').textContent=Object.keys(state.saved).length;if(typeof syncSavedBadges==='function')syncSavedBadges();$('#news-title').innerHTML=state.view==='saved'?'我的收藏':state.view==='overview'?'继续浏览':'值得关注';$('#news-list').innerHTML=items.length?items.slice(0,state.view==='overview'?3:state.limit).map((n,i)=>`<article class="news-item ${state.read[n.id]?'read':''}"><div class="news-number">${String(i+1).padStart(2,'0')}</div><div><div class="news-meta"><span class="tag ${esc(n.category)}">${esc(n.category)}</span><span>·</span><span>${esc(n.source)}</span><span>·</span>${n.selection?`<span class="selection-label">${esc(n.selection)}</span><span>·</span>`:''}<time title="${esc(fmt(n.published_at))}">${esc(relative(n.published_at))}</time></div><a class="news-title" data-open="${esc(n.id)}" href="${articleRoute(n)}">${esc(n.title)}</a>${n.summary?`<p class="news-excerpt">${esc(n.summary)}</p>`:''}${newsContext(n)}${readingNewsReason(n)}<div class="news-bottom"><span>浮窗阅读 →</span><button data-read="${esc(n.id)}">${state.read[n.id]?'已读 ✓':'标记已读'}</button></div></div><button class="bookmark ${state.saved[n.id]?'saved':''}" data-save="${esc(n.id)}" aria-label="${state.saved[n.id]?'取消收藏':'收藏'}：${esc(n.title)}" aria-pressed="${!!state.saved[n.id]}">${state.saved[n.id]?'◆':'◇'}</button></article>`).join(''):`<div class="empty"><p>${state.view==='saved'?'还没有收藏的新闻。点击新闻右侧的 ◇，留待稍后阅读。':'暂无符合条件的新闻。可以切换分类或清除筛选。'}</p>${!(state.data.news||[]).length?'<a href="https://finance.eastmoney.com/" target="_blank" rel="noopener noreferrer">先到东方财富查看资讯 ↗</a>':''}</div>`;$('#load-more').hidden=items.length<=(state.view==='overview'?3:state.limit);$('#load-more').textContent=state.view==='overview'?'去新闻雷达继续阅读 →':'查看更多新闻 ↓';}
function renderCalendar(){renderCalendarSidebar();}
function renderStatus(){renderDataHealth();renderLiveQuoteStatus();}
function syncSavedCount(){const el=$('#saved-count');if(el)el.textContent=Object.keys(state.saved).length;if(typeof syncSavedBadges==='function')syncSavedBadges();}
function render(){syncSavedCount();renderStatus();if(state.view==='overview'){renderHomeOverview();}else{renderHeadlines();renderMarkets();renderWatch();renderNews();renderCalendar();renderHomeOverview();}if(typeof renderRoute==='function')renderRoute(false);}
function mergeRuntimeMarkets(nextData,prevData){
 let result=nextData;
 if(prevData?.markets?.length&&nextData?.markets?.length){
  const prevMap=new Map(prevData.markets.map(m=>[m.id,m]));
  result={...result,markets:nextData.markets.map(m=>{const old=prevMap.get(m.id);if(!old)return m;let merged=m;if(old.live_quote&&(!m.quote_at||Date.parse(old.quote_at)>=Date.parse(m.quote_at)))merged={...merged,price:old.price,change:old.change,change_pct:old.change_pct,quote_time:old.quote_time,quote_at:old.quote_at,source:old.source,fetched_at:old.fetched_at,live_quote:true};if(old.intraday?.runtime)merged={...merged,intraday:old.intraday};return merged;})};
 }
 if(prevData?.turnover?.quote_at&&(!nextData?.turnover?.quote_at||Date.parse(prevData.turnover.quote_at)>=Date.parse(nextData.turnover.quote_at))){
  result={...result,turnover:prevData.turnover};
 }
 if(prevData?.southbound?.live_southbound&&(!nextData?.southbound?.date||prevData.southbound.date>=nextData.southbound.date)){
  result={...result,southbound:prevData.southbound};
 }
 if(Array.isArray(prevData?.etf_momentum)&&prevData.etf_momentum.some(x=>x?.live_etf)&&Array.isArray(nextData?.etf_momentum)){
  const prevStamp=prevData.etf_momentum[0]?.quote_time||'',nextStamp=nextData.etf_momentum[0]?.quote_time||'';
  if(prevStamp>=nextStamp)result={...result,etf_momentum:prevData.etf_momentum};
 }
 if(prevData?.news?.some(n=>n?.live_wire)&&Array.isArray(nextData?.news)){
  const seenIds=new Set(nextData.news.map(n=>n.id)),seenTitles=new Set(nextData.news.map(n=>typeof HomeFeed!=='undefined'?HomeFeed.title(n.title):n.title));
  const kept=prevData.news.filter(n=>n?.live_wire&&!seenIds.has(n.id)&&!seenTitles.has(typeof HomeFeed!=='undefined'?HomeFeed.title(n.title):n.title));
  if(kept.length)result={...result,news:[...kept,...nextData.news]};
 }
 return result;
}
async function hydrateFullSnapshot(stamp){
 try{
  const res=await fetch('./data/dashboard.json?t='+stamp,{cache:'no-store'});
  if(!res.ok)return false;
  const full=await res.json();
  if(!Array.isArray(full.news)||!Array.isArray(full.markets))return false;
  state.data=mergeRuntimeMarkets(full,state.data);
  if(!state.visitRecorded){persist('briefVisit',deskSnapshot());state.visitRecorded=true;}
  renderStatus();
  const rail=document.getElementById('feed-side-rail');if(rail&&typeof feedSideRailMarkup==='function')rail.outerHTML=feedSideRailMarkup();
  if(typeof hydrateActiveReader==='function')hydrateActiveReader();
  if(typeof renderRoute==='function'&&(location.hash&&location.hash!=='#/overview'&&location.hash!=='#/'))renderRoute(false);
  else if(typeof refreshSplitReader==='function')refreshSplitReader();
  return true;
 }catch{return false;}
 finally{state.hydrationTask=null;}
}
async function load(forceFull=false){
 const button=$('#refresh');button.disabled=true;
 const stamp=Date.now(),onHome=!location.hash||location.hash==='#/overview'||location.hash==='#/';
 try{
  if(liveQuoteTask)await liveQuoteTask;
  let res=null;
  if(!forceFull&&!state.loaded&&onHome){
   try{const coreRes=await fetch('./data/dashboard-core.json?t='+stamp,{cache:'no-store'});if(coreRes.ok)res=coreRes;}catch{}
  }
  if(!res)res=await fetch('./data/dashboard.json?t='+stamp,{cache:'no-store'});
  if(!res.ok)throw new Error('HTTP '+res.status);
  const data=await res.json();
  if(!Array.isArray(data.news)||!Array.isArray(data.markets))throw new Error('数据格式错误');
  state.data=mergeRuntimeMarkets(data,state.data);state.loaded=true;
  applyLayout();render();
  if(data.core_only){state.hydrationTask=hydrateFullSnapshot(stamp);}
  else if(!state.visitRecorded){persist('briefVisit',deskSnapshot());state.visitRecorded=true;}
  await Promise.allSettled([refreshAQuotes(),refreshTurnover(),refreshMarketPulse(),refreshMinuteCharts(),refreshCustomWatch(),refreshLiveWire(true,forceFull)]);
  return true;
 }catch(e){$('#data-notice').textContent='暂时无法读取快照，请稍后刷新。'+e.message;if(state.view!=='overview')renderNews();if(state.loaded)await Promise.allSettled([refreshAQuotes(),refreshTurnover(),refreshMarketPulse(),refreshCustomWatch(),refreshLiveWire(true,true)]);return false;}
 finally{button.disabled=false;}
}
function setView(view){state.view=view;state.limit=12;document.body.classList.toggle('home-reading',view==='overview');document.body.classList.toggle('feed-home',view==='overview');document.querySelectorAll('.daily-only').forEach(e=>e.hidden=view!=='overview');const labels={overview:'今日动态',news:'新闻雷达',watch:'我的自选',saved:'收藏夹'};document.querySelectorAll('.nav').forEach(b=>{b.classList.toggle('active',b.dataset.view===view);b.setAttribute('aria-current',b.dataset.view===view?'page':'false');});$('#view-label').textContent=labels[view];$('#page-title').textContent=labels[view];$('#market-section').hidden=view==='news'||view==='saved';$('#headlines-section').hidden=view!=='overview';document.querySelector('.news-tiers').hidden=view==='saved';document.body.classList.toggle('watch-mode',view==='watch');syncNavigation(view);syncSavedCount();if(view==='overview'){renderHomeOverview();}else{renderMarkets();renderWatch();renderNews();renderCalendar();}window.scrollTo({top:0,behavior:'smooth'});}
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.view==='news'?'#/news/全部':'#/'+b.dataset.view)));
document.querySelectorAll('[data-category]').forEach(b=>b.addEventListener('click',()=>navigate('#/news/'+encodeURIComponent(b.dataset.category))));
document.querySelectorAll('[data-tier]').forEach(b=>b.addEventListener('click',()=>{state.tier=b.dataset.tier;state.limit=12;document.querySelectorAll('[data-tier]').forEach(x=>{x.classList.toggle('selected',x===b);x.setAttribute('aria-pressed',String(x===b));});renderNews();}));
$('#news-sort').addEventListener('change',e=>{readingStore().sort=e.target.value==='time'?'time':'personal';readingSave();readingUpdated();});
$('#search').addEventListener('input',()=>{state.limit=12;renderNews();});$('#unread').addEventListener('change',renderNews);$('#group-events').addEventListener('change',()=>{state.limit=12;renderNews();});$('#load-more').addEventListener('click',()=>{if(state.view==='overview'){navigate('#/news/全部');return;}state.limit+=12;renderNews();});
$('#news-list').addEventListener('click',e=>{const save=e.target.closest('[data-save]'),read=e.target.closest('[data-read]'),open=e.target.closest('[data-open]');const n=[...(state.data.news||[]),...Object.values(state.saved)].find(n=>n.id===(save?.dataset.save||read?.dataset.read||open?.dataset.open));if(!n)return;if(save){if(state.saved[n.id])delete state.saved[n.id];else state.saved[n.id]=n;persist('saved',state.saved);readingUpdated();renderNews();}if(read||open){if(read&&state.read[n.id])delete state.read[n.id];else state.read[n.id]=true;persist('read',state.read);if(read)renderNews();else{const article=open.closest('article');article?.classList.add('read');const rb=article?.querySelector('[data-read]');if(rb)rb.textContent='已读 ✓';}}});
$('#edit-watch').addEventListener('click',()=>{$('#watch-editor').hidden=!$('#watch-editor').hidden;});$('#save-watch').addEventListener('click',()=>{state.watch=[...document.querySelectorAll('#watch-options input:checked')].map(i=>i.value);persist('watch',state.watch);renderWatch();$('#watch-editor').hidden=true;renderHomeOverview();toast('自选已保存到当前浏览器');});
$('#custom-watch-form')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const input=$('#custom-watch-input'),raw=String(input?.value||'').trim();
 if(!raw){toast('请输入股票或 ETF 代码，如 600519、00700、NVDA');return;}
 const builtin=(state.data.markets||[]).find(m=>m.id.toLowerCase()===raw.toLowerCase()||String(m.symbol||'').toLowerCase()===raw.toLowerCase()||m.name===raw);
 if(builtin){
  if(!state.watch.includes(builtin.id)){state.watch=[...state.watch,builtin.id];persist('watch',state.watch);renderWatch();renderHomeOverview();}
  if(input)input.value='';toast('已加入观察列表：'+builtin.name);return;
 }
 const code=typeof LiveQuotes!=='undefined'?LiveQuotes.normalizeSymbol(raw):null;
 if(!code){toast('代码格式暂不支持，试试 600519 / 00700 / NVDA / 510300');return;}
 if(state.customWatch.includes(code)){if(input)input.value='';toast('该代码已在自选列表中');return;}
 if(state.customWatch.length>=20){toast('自定义代码最多保存 20 个');return;}
 const rows=await LiveQuotes.fetchCustom([code]).catch(()=>[]);
 if(!rows.length){toast('未查询到该代码的有效行情，请核对代码');return;}
 state.customWatch=[...state.customWatch,code];persist('customWatch',state.customWatch);
 state.customQuotes=[...(state.customQuotes||[]).filter(q=>q.id!==code),rows[0]];
 if(input)input.value='';renderWatch();renderHomeOverview();
 toast(`已添加自选：${rows[0].name} (${rows[0].symbol})`);
});
$('#watch-list')?.addEventListener('click',e=>{
 const rm=e.target.closest?.('[data-remove-custom]');if(!rm)return;
 const code=rm.dataset.removeCustom;
 state.customWatch=(state.customWatch||[]).filter(c=>c!==code);
 state.customQuotes=(state.customQuotes||[]).filter(q=>q.id!==code);
 persist('customWatch',state.customWatch);renderWatch();renderHomeOverview();toast('已移除自定义标的');
});
$('#source-button').addEventListener('click',()=>navigate('#/health'));$('#close-sources').addEventListener('click',()=>$('#sources-dialog').close());$('#sources-dialog').addEventListener('click',e=>{if(e.target===$('#sources-dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});$('#refresh').addEventListener('click',async()=>{const ok=await load(true);const report=state.liveQuotesReport,newsStamp=state.liveNewsAt?`实时资讯 ${fmt(state.liveNewsAt)}`:`资讯快照 ${fmt(state.data.generated_at)}`;toast(report?.rows.length?`A股 ${report.freshCount}/3 项已核验 · ${newsStamp}`:ok?`已同步 · ${newsStamp}`:'读取失败，保留当前数据');});
function renderLiveQuoteStatus(){
 const feedClock=$('#feed-quote-clock');if(feedClock)feedClock.textContent=feedRegion!=='A股'?'分时截至时间见各图 · '+feedRegion:state.liveQuotesBusy?'A股直连更新中':state.liveQuotesReport?`A股直连 ${state.liveQuotesReport.freshCount}/3 · ${fmt(state.liveQuotesReport.at)}`:'快照 '+fmt(state.data.generated_at);
 const el=$('#market-live-status');if(!el)return;
 if(state.liveQuotesBusy){el.textContent='正在直连 A 股行情…';return;}
 const report=state.liveQuotesReport,newsNote=state.liveNewsAt?`实时资讯直连 ${fmt(state.liveNewsAt)} · 全量快照 ${fmt(state.data.generated_at)}`:`资讯与日线快照 ${fmt(state.data.generated_at)}`;
 el.textContent=report?`A股直连 ${report.freshCount}/3 · 检查 ${fmt(report.at)}${report.rows.length?'':' · 沿用快照'} · ${newsNote}`:`行情快照 ${fmt(state.data.generated_at)}`;
 if(report?.rows.length||state.liveNewsAt)$('#updated-at').textContent=(report?.rows.length?'A股直连 '+fmt(report.at)+' · ':'')+newsNote+' · 北京时间';
}
let liveQuoteTask,turnoverTask,marketPulseTask,customQuoteTask,liveWireTask;
async function refreshTurnover(){
 if(typeof LiveQuotes==='undefined'||typeof LiveQuotes.refreshTurnover!=='function'||typeof document.createElement!=='function')return null;
 if(turnoverTask)return turnoverTask;
 turnoverTask=(async()=>{
  try{
   const row=await LiveQuotes.refreshTurnover(state.data?.turnover);
   if(!row)return null;
   state.data={...state.data,turnover:row};
   if(typeof patchTurnoverBar==='function')patchTurnoverBar();
   return row;
  }catch{return null;}
  finally{turnoverTask=null;}
 })();return turnoverTask;
}
async function refreshMarketPulse(){
 if(typeof LiveQuotes==='undefined'||typeof document.createElement!=='function')return null;
 if(marketPulseTask)return marketPulseTask;
 marketPulseTask=(async()=>{
  try{
   const [sb,etfs]=await Promise.all([
    typeof LiveQuotes.refreshSouthbound==='function'?LiveQuotes.refreshSouthbound(state.data?.southbound):null,
    typeof LiveQuotes.refreshEtfMomentum==='function'?LiveQuotes.refreshEtfMomentum(state.data?.etf_momentum):null
   ]);
   if(!sb&&!etfs)return null;
   state.data={...state.data,...(sb?{southbound:sb}:{}),...(etfs?{etf_momentum:etfs}:{})};
   if(typeof patchMarketPulse==='function')patchMarketPulse();
   return {sb,etfs};
  }catch{return null;}
  finally{marketPulseTask=null;}
 })();return marketPulseTask;
}
async function refreshAQuotes(){
 if(typeof LiveQuotes==='undefined'||typeof document.createElement!=='function')return null;
 if(liveQuoteTask)return liveQuoteTask;
 state.liveQuotesBusy=true;renderLiveQuoteStatus();
 liveQuoteTask=(async()=>{
  try{
   const data=state.data,report=await LiveQuotes.refresh(data.markets);
   if(state.data!==data)return null;
   state.liveQuotesReport=report;state.data=LiveQuotes.apply(data,report);
   renderMarkets();renderStatus();
   const route=location.hash||'#/overview';
   if((!route||route==='#/overview')&&typeof refreshSplitReader==='function')refreshSplitReader();
   if(route==='#/overview'){renderHomeOverview();if($('#watch-editor').hidden)renderWatch();}
   if(/^#\/(global|markets|health)(\/|$)/.test(route))renderRoute(false);
   return report;
  }catch(error){state.liveQuotesReport={at:new Date().toISOString(),rows:[],freshCount:0};return null;}
  finally{state.liveQuotesBusy=false;liveQuoteTask=null;renderLiveQuoteStatus();}
 })();return liveQuoteTask;
}
async function refreshCustomWatch(){
 if(typeof LiveQuotes==='undefined'||typeof document.createElement!=='function')return [];
 if(!state.customWatch?.length){state.customQuotes=[];return [];}
 if(customQuoteTask)return customQuoteTask;
 customQuoteTask=(async()=>{
  try{
   const prevMovers=(state.customQuotes||[]).filter(q=>Math.abs(q.change_pct)>=2.2).map(q=>q.id).join(',');
   const rows=await LiveQuotes.fetchCustom(state.customWatch);
   state.customQuotes=rows;
   if($('#watch-editor')?.hidden)renderWatch();
   const rail=document.getElementById('feed-side-rail');if(rail&&typeof feedSideRailMarkup==='function')rail.outerHTML=feedSideRailMarkup();
   const nextMovers=rows.filter(q=>Math.abs(q.change_pct)>=2.2).map(q=>q.id).join(',');
   if(prevMovers!==nextMovers&&(!location.hash||location.hash==='#/'||location.hash==='#/overview')&&typeof renderHomeFeed==='function'&&(typeof window==='undefined'||(window.scrollY||0)<160))renderHomeFeed();
   return rows;
  }catch{return state.customQuotes||[];}
  finally{customQuoteTask=null;}
 })();return customQuoteTask;
}
function unseenWireRows(rows){
 const existing=state.data?.news||[],pending=state.pendingWireItems||[];
 const ids=new Set([...existing.map(n=>n.id),...pending.map(n=>n.id)]);
 const titles=new Set([...existing,...pending].map(n=>typeof HomeFeed!=='undefined'?HomeFeed.title(n.title):n.title));
 return (rows||[]).filter(n=>{const t=typeof HomeFeed!=='undefined'?HomeFeed.title(n.title):n.title;if(!n?.id||ids.has(n.id)||titles.has(t))return false;ids.add(n.id);titles.add(t);return true;});
}
async function refreshLiveWire(immediate=false,forceMerge=false){
 if(typeof LiveQuotes==='undefined'||typeof window==='undefined'||typeof window.IntersectionObserver!=='function')return [];
 if(liveWireTask)return liveWireTask;
 liveWireTask=(async()=>{
  try{
   const rows=await (typeof LiveQuotes.fetchLiveNews==='function'?LiveQuotes.fetchLiveNews():LiveQuotes.fetchWire());
   if(rows.length){state.liveNewsAt=new Date().toISOString();renderLiveQuoteStatus();}
   const freshRows=unseenWireRows(rows);
   if(!freshRows.length){
    if(rows.length&&(!location.hash||location.hash==='#/'||location.hash==='#/overview')&&typeof renderHomeFeed==='function'&&(window.scrollY||0)<120)renderHomeFeed();
    return [];
   }
   const atTop=(window.scrollY||0)<160,snapshotStale=Date.now()-(Date.parse(state.data?.generated_at||'')||0)>45*60000;
   const onHome=!location.hash||location.hash==='#/'||location.hash==='#/overview';
   if(forceMerge||(immediate&&(atTop||snapshotStale))){
    state.data={...state.data,news:[...freshRows,...(state.data.news||[])]};
    if(onHome&&typeof renderHomeFeed==='function')renderHomeFeed();
    else if(state.view!=='overview')renderNews();
   }else{
    state.pendingWireItems=[...freshRows,...(state.pendingWireItems||[])].slice(0,40);
    if(typeof syncPendingWirePill==='function')syncPendingWirePill();
   }
   return freshRows;
  }catch{return [];}
  finally{liveWireTask=null;}
 })();return liveWireTask;
}
setInterval(()=>{if(state.loaded&&!document.hidden&&!$('#refresh').disabled){if(LiveQuotes.active()){refreshAQuotes();refreshTurnover();refreshMarketPulse();}if(state.customWatch?.length)refreshCustomWatch();}},60000);
setInterval(()=>{if(state.loaded&&!document.hidden&&!$('#refresh').disabled)refreshLiveWire(false);},120000);

function clock(){const now=new Date();$('#date').textContent=now.toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'long',day:'numeric',weekday:'long'});$('#clock').textContent=now.toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false})+' CST';}clock();setInterval(clock,60000);load();

function renderHeadlines(){renderDailyHeadlines();}

'use strict';
let feedFilter='all',feedLimit=18,feedRegion='A股',feedLeisureCategory='all',feedPulseVisible=false,feedScrollObserver=null,feedPulseObserver=null;
const feedSymbols={
 market:'<path d="M3 17l5-6 4 3 8-10"/><path d="M15 4h5v5"/>',
 wire:'<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
 leisure:'<path d="M6 8h12l3 10-4 2-3-4h-4l-3 4-4-2z"/><path d="M6 12h4m-2-2v4m7-2h.01m3 2h.01"/>',
 news:'<path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
 event:'<path d="M8 5h12M8 12h12M8 19h12"/><circle cx="3" cy="5" r="1"/><circle cx="3" cy="12" r="1"/><circle cx="3" cy="19" r="1"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 2v6m10-6v6M3 11h18m-14 5h3m4 0h3"/>',
 technical:'<path d="M4 19V9m5 10V4m6 15v-7m5 7V7"/>',
 bookmark:'<path d="M6 3h12v18l-6-4-6 4z"/>',
 arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',
 globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" rx="4" ry="9" cy="12"/><path d="M3 12h18"/>'
};
function feedIcon(type){return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${feedSymbols[type]||feedSymbols.news}</svg>`;}
function feedMeta(type,label,time,extra=''){
 return `<div class="feed-card-meta"><div class="feed-meta-lead"><span class="feed-type feed-type--${type}">${esc(label)}</span>${extra?`<span class="feed-meta-sep" aria-hidden="true">·</span><span class="feed-meta-extra">${extra}</span>`:''}</div>${time?`<time datetime="${esc(time)}">${esc(fmt(time))}</time>`:''}</div>`;
}
function feedWireTime(d){
 const v=new Date(d);if(!d||isNaN(v))return '--:--';
 const older=Date.now()-v.getTime()>18*3600000;
 return older?v.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):v.toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false});
}
function formatTurnoverYuan(yuan){
 if(typeof LiveQuotes!=='undefined'&&typeof LiveQuotes.formatAmount==='function')return LiveQuotes.formatAmount(yuan);
 if(typeof yuan!=='number'||!Number.isFinite(yuan))return '—';
 const abs=Math.abs(yuan),sign=yuan<0?'-':'';
 return abs>=1e12?sign+(abs/1e12).toFixed(2)+' 万亿':abs>=1e10?sign+Math.round(abs/1e8).toLocaleString('en-US')+' 亿':sign+(abs/1e8).toFixed(1)+' 亿';
}
function feedTurnoverMarkup(){
 const t=state.data?.turnover;
 if(!t||!Number.isFinite(t.total)||t.total<=0)return '';
 const delta=Number(t.delta)||0,pct=Number(t.delta_pct)||0;
 const tone=delta>0?'up':delta<0?'down':'';
 const action=delta>0?'放量 +'+formatTurnoverYuan(delta):delta<0?'缩量 '+formatTurnoverYuan(Math.abs(delta)):'持平';
 const pctTxt=Number.isFinite(pct)?` (${pct>0?'+':''}${pct.toFixed(2)}%)`:'';
 const basisLabel=t.closed?'较昨日全天':'较昨日同刻';
 const dayLabel=(t.date||'').slice(5),prevDayLabel=(t.previous_date||'').slice(5);
 const sessionNote=t.closed?`${dayLabel} 全天收盘`:`${dayLabel} ${t.time||''} 盘中累计`;
 const splitNote=Number.isFinite(t.sh_total)&&Number.isFinite(t.sz_total)?`沪 ${formatTurnoverYuan(t.sh_total)} · 深 ${formatTurnoverYuan(t.sz_total)}`:'';
 const refNote=t.closed?`昨日 (${prevDayLabel}) 全天 ${formatTurnoverYuan(t.previous_total)}`:`昨日同刻 ${formatTurnoverYuan(t.previous_same_time)} · 昨日全天 ${formatTurnoverYuan(t.previous_total)}`;
 const ratio=Number.isFinite(t.previous_total)&&t.previous_total>0?Math.min(100,Math.max(2,t.total/t.previous_total*100)):0;
 return `<div class="feed-turnover" id="feed-turnover" aria-label="沪深两市成交额与昨日对比"><div class="feed-turnover-row"><div class="feed-turnover-main"><div class="feed-turnover-head"><strong>沪深两市成交额</strong><span>${esc(sessionNote)}${splitNote?' · '+esc(splitNote):''}${t.status==='cached'?' · 沿用缓存':''}</span></div><b class="feed-turnover-total">${esc(formatTurnoverYuan(t.total))}</b></div><div class="feed-turnover-compare"><span class="feed-turnover-delta ${tone}">${esc(basisLabel)} ${esc(action+pctTxt)}</span><small>${esc(refNote)}</small></div></div>${ratio?`<div class="feed-turnover-meter" title="占昨日全天成交额 ${(t.total/t.previous_total*100).toFixed(1)}%"><span class="${tone}" style="width:${ratio.toFixed(1)}%"></span></div>`:''}</div>`;
}
function feedMarketPulseMarkup(){
 const b=state.data?.market_breadth,sb=state.data?.southbound,mg=state.data?.margin;
 if(!b&&!sb&&!mg)return '';
 let breadthHtml='';
 if(b&&Number.isFinite(b.up_count)&&Number.isFinite(b.down_count)){
  const flat=Number(b.flat_count)||0,tot=Math.max(1,(b.up_count||0)+(b.down_count||0)+flat);
  const upW=(b.up_count/tot*100).toFixed(1),flatW=(flat/tot*100).toFixed(1),downW=(b.down_count/tot*100).toFixed(1);
  const med=Number.isFinite(b.median_change_pct)?b.median_change_pct:null;
  const medTone=med>0?'up':med<0?'down':'';
  const medTxt=med!==null?`${med>0?'+':''}${med.toFixed(2)}%`:b.pre_open?'盘前待撮合':'—';
  const preNote=b.pre_open&&b.date?`<small>· ${esc(b.date.slice(5))} 收盘</small>`:'';
  breadthHtml=`<div class="feed-pulse-breadth"><div class="feed-pulse-line"><span class="feed-pulse-item">涨跌 <b class="up">${b.up_count.toLocaleString('en-US')}</b><i class="feed-pulse-slash">/</i><b class="down">${b.down_count.toLocaleString('en-US')}</b>${flat?`<small>（平 ${flat}）</small>`:''}${preNote}</span><span class="feed-pulse-item">涨跌停 <b class="up">${Number(b.limit_up_count)||0}</b><i class="feed-pulse-slash">/</i><b class="down">${Number(b.limit_down_count)||0}</b></span><span class="feed-pulse-item">全市场中位数 <b class="${medTone}">${esc(medTxt)}</b></span></div><div class="feed-breadth-bar" aria-hidden="true"><span class="up" style="width:${upW}%"></span><span class="flat" style="width:${flatW}%"></span><span class="down" style="width:${downW}%"></span></div></div>`;
 }
 const flowParts=[];
 if(sb&&Number.isFinite(sb.net_inflow_yuan)){
  const yi=Number.isFinite(sb.net_inflow_yi)?sb.net_inflow_yi:sb.net_inflow_yuan/1e8;
  const sbTone=yi>0?'up':yi<0?'down':'';
  const sbSign=yi>0?'+':'';
  const sbDate=(sb.date||'').slice(5);
  flowParts.push(`<span class="feed-pulse-item">南向净流入 <b class="${sbTone}">${sbSign}${yi.toFixed(2)} 亿</b>${sbDate?`<small>${esc(sbDate)}${sb.realtime===false?' 结算':''}</small>`:''}</span>`);
 }
 if(mg&&Number.isFinite(mg.total_yuan)){
  const dYuan=Number(mg.delta_yuan)||0,mgTone=dYuan>0?'up':dYuan<0?'down':'';
  const dSign=dYuan>0?'+':'';
  const dTxt=dSign+formatTurnoverYuan(dYuan);
  const mgDate=(mg.date||'').slice(5);
  flowParts.push(`<span class="feed-pulse-item">两融余额 <b>${esc(formatTurnoverYuan(mg.total_yuan))}</b><small>（较前日 <em class="${mgTone}">${esc(dTxt)}</em>${mgDate?' · '+esc(mgDate):''}）</small></span>`);
 }
 const flowHtml=flowParts.length?`<div class="feed-pulse-flows">${flowParts.join('')}</div>`:'';
 return `<div class="feed-market-pulse" id="feed-market-pulse" aria-label="盘面广度与跨市场资金">${breadthHtml}${flowHtml}</div>`;
}
function feedEtfMomentumCard(item){
 const rows=Array.isArray(item.rows)?item.rows:[];
 if(!rows.length)return '';
 const asof=rows[0]?.asof||'';
 return `<article class="feed-card feed-etf-card" data-feed-key="${esc(item.key)}" data-feed-type="etf_momentum">${feedMeta('market','核心 ETF 20 日动量排序','','按 20 日涨跌幅降序 · MA20 趋势与跨境 IOPV 折溢价')}<div class="feed-etf-table" role="table" aria-label="核心 ETF 20 日动量排序"><div class="feed-etf-head" role="row"><span>排名 / 标的</span><span>最新价 / 今日</span><span>20 日涨跌</span><span>MA20 位置</span><span>IOPV 折溢价</span></div>${rows.map((r,idx)=>{
  const rank=r.rank||(idx+1);
  const dayTone=direction(r.change_pct),retTone=direction(r.return_20d_pct);
  const prem=Number.isFinite(r.iopv_premium_pct)?r.iopv_premium_pct:null;
  const premHigh=r.cross_border&&prem!==null&&Math.abs(prem)>=3;
  const premLabel=prem===null?'—':`${prem>0?'溢价 +':prem<0?'折价 ':''}${prem.toFixed(2)}%`;
  const premClass=premHigh?(prem>0?'is-warn':'is-discount'):r.cross_border?'is-cross':'';
  const priceDigits=r.price<2?3:r.price<10?3:2;
  const priceStr=Number.isFinite(r.price)?r.price.toFixed(priceDigits):'—';
  const maStr=Number.isFinite(r.ma20)?r.ma20.toFixed(priceDigits):'—';
  return `<a class="feed-etf-row" role="row" href="https://gu.qq.com/${esc(r.id)}" target="_blank" rel="noopener noreferrer"><div class="feed-etf-name" role="cell"><span class="feed-etf-rank">#${rank}</span><div><strong>${esc(r.name)}${r.cross_border?'<em class="feed-etf-cross">跨境</em>':''}</strong><small>${esc(r.code)}</small></div></div><div class="feed-etf-num" role="cell"><b>${esc(priceStr)}</b><span class="${dayTone}">${signed(r.change_pct)}</span></div><div class="feed-etf-ret ${retTone}" role="cell">${signed(r.return_20d_pct)}</div><div class="feed-etf-ma" role="cell"><span class="feed-ma-tag ${r.above_ma20?'above':'below'}">${r.above_ma20?'站上 MA20':'跌破 MA20'}</span><small>MA20 ${esc(maStr)}</small></div><div class="feed-etf-iopv ${premClass}" role="cell"><b>${esc(premLabel)}</b>${Number.isFinite(r.iopv)?`<small>IOPV ${r.iopv.toFixed(3)}</small>`:''}</div></a>`;
 }).join('')}</div><div class="feed-card-foot"><span>固定观察池（588200 / 159915 / 159740 / 518880 / 515180 / 159632）${asof?' · 截至 '+esc(asof):''}</span><a href="#/watch">管理我的自选 ${feedIcon('arrow')}</a></div></article>`;
}
function feedMarketsCard(item){
 const world=item.region==='world',all=state.data.markets||[];
 const worldOrder=['usSPX','volVIX','fxUSDCNH','goldUS','cryptoBTC','rateUS10Y','jpN225','deDAX','fxUSDCNY'];
 const ids=world?worldOrder.filter(id=>all.some(m=>m.id===id)).slice(0,6):feedRegion==='A股'?['sh000001','sz399006','sh000688']:feedRegion==='港股'?['hkHSI','hkHSTECH']:['usSPX','usIXIC','usDJI'];
 const rows=ids.map(id=>all.find(m=>m.id===id)).filter(Boolean).map(m=>world?m:Intraday.latest(m));
 const tabs=world?'':`<div class="feed-region-tabs" role="group" aria-label="大盘地区">${['A股','港股','美股'].map(r=>`<button data-feed-region="${r}" class="${feedRegion===r?'selected':''}" aria-pressed="${feedRegion===r}">${r}</button>`).join('')}</div>`;
 return `<article class="feed-card feed-market-card" data-feed-key="${item.key}" data-feed-type="market">${feedMeta('market',world?'全球跨资产与风险观察':'大盘概况')}<div class="feed-market-heading"><div><h2>${world?'全球主要资产与风向标':feedRegion==='A股'?'A 股核心指数':feedRegion+'核心指数'}</h2>${world?'':'<div class="feed-minute-heading">一分钟真实分时 <span>开盘期间每 60 秒自动核验</span></div>'}</div>${tabs}</div><div class="feed-quotes">${rows.map(m=>`<a class="feed-quote" href="#/markets/${encodeURIComponent(m.id)}"><div class="feed-quote-head"><div class="feed-quote-name"><b>${esc(m.name)}</b><span>${esc(marketQuoteLabel(m))}</span></div><div class="feed-quote-numbers"><strong>${marketPrice(m)}</strong><span class="feed-quote-change ${marketTone(m)}">${marketDelta(m)}</span></div></div><div class="feed-quote-chart">${world?globalSparkline(m):Intraday.chart(m)}</div></a>`).join('')||'<p class="feed-empty">报价暂不可用。</p>'}</div>${world?'':feedTurnoverMarkup()+feedMarketPulseMarkup()}<div class="feed-card-foot"><span class="feed-quote-status" id="${world?'feed-world-clock':'feed-quote-clock'}">${world?'各市场采用各自最近有效报价':feedRegion!=='A股'?'分时截至时间见各图 · '+feedRegion:state.liveQuotesBusy?'A股直连更新中…':state.liveQuotesReport?`A股直连 ${state.liveQuotesReport.freshCount}/3 · ${fmt(state.liveQuotesReport.at)}`:'快照 '+fmt(state.data.generated_at)}</span><a href="#/global">完整行情 ${feedIcon('arrow')}</a></div></article>`;
}
function feedWireCard(item){
 const rows=item.articles||[];if(!rows.length)return '';
 const sources=[...new Set(rows.map(n=>n.source).filter(Boolean))].slice(0,2).join(' / ');
 return `<article class="feed-card feed-wire-card" data-feed-key="${esc(item.key)}" data-feed-type="wire">${feedMeta('wire','⚡ 即时电报',item.at,esc((sources?sources+' · ':'')+rows.length+' 条快讯'))}<div class="feed-wire-list">${rows.map(n=>`<a class="feed-wire-row ${state.read[n.id]?'read':''}" href="${articleRoute(n)}"><time datetime="${esc(n.published_at)}">${esc(feedWireTime(n.published_at))}</time><span class="feed-wire-title">${esc(n.title)}</span></a>`).join('')}</div></article>`;
}
function feedMoverCard(item){
 const rows=item.rows||[];if(!rows.length)return '';
 return `<article class="feed-card feed-mover-card" data-feed-key="${esc(item.key)}" data-feed-type="mover">${feedMeta('market','📈 自选显著波动','','涨跌幅 ≥ 2.2% · 触发异动提醒')}<div class="feed-mover-grid">${rows.map(m=>{const custom=!!m.custom,href=custom?safeUrl(m.source_url):'#/markets/'+encodeURIComponent(m.id);return `<a class="feed-mover-item" href="${href}" ${custom?'target="_blank" rel="noopener noreferrer"':''}><div class="feed-mover-meta"><strong>${esc(m.name)}${custom?' ↗':''}</strong><small>${esc(m.region)} · ${esc(m.symbol||m.id.toUpperCase())}</small></div><div class="feed-mover-val"><b>${custom?GlobalMarkets.number(m,m.price):marketPrice(m)}</b><span class="${custom?direction(m.change_pct):marketTone(m)}">${custom?signed(m.change_pct):marketDelta(m)}</span></div></a>`;}).join('')}</div></article>`;
}
function feedStoryCard(item){
 const n=item.article,event=item.type==='event'?item.event:null,health=Brief.articleHealth(state.data,n),summary=String(n.summary||'').trim();
 const kindLabel=n.leisure?'换换脑子 · '+n.category:event?'事件跟进':n.kind==='flash'?'即时快讯':n.category||'新闻';
 const resonanceHtml=item.resonance>=3?` · <strong class="feed-resonance">多源共振 (${item.resonance} 家媒体)</strong>`:'';
 const sourceExtra=esc(n.source||'来源未提供')+(event?` · ${event.articles.length} 篇报道 / ${new Set(event.articles.map(a=>a.source).filter(Boolean)).size} 个来源`:'')+resonanceHtml;
 const trail=event?(event.articles||[]).filter(a=>a?.title&&HomeFeed.title(a.title)!==HomeFeed.title(n.title)).sort((a,b)=>String(b.published_at||'').localeCompare(String(a.published_at||''))).filter((a,idx,arr)=>arr.findIndex(x=>HomeFeed.title(x.title)===HomeFeed.title(a.title))===idx).slice(0,2):[];
 const trailHtml=trail.length?`<ul class="feed-event-trail">${trail.map(a=>`<li><span>${esc(a.source||'跟进')}</span><b>${esc(a.title)}</b></li>`).join('')}</ul>`:'';
 return `<article class="feed-card feed-story-card ${state.read[n.id]?'read':''}" data-feed-key="${esc(item.key)}" data-feed-type="${item.type}">${feedMeta(n.leisure?'leisure':event?'event':'news',kindLabel,n.published_at,sourceExtra)}<a class="feed-story-open feed-story-with-media" href="${event?eventRoute(event):articleRoute(n)}">${newsImage(n)}<div class="feed-story-copy"><h2>${esc(n.title)}</h2>${summary?`<p>${esc(summary.slice(0,220))}</p>`:''}${trailHtml}</div></a><div class="feed-card-foot"><div class="feed-source"><span>${event?(event.changes?.some(c=>c.type==='content_updated')?'来源内容曾有修订 · 点击核对事件时间线':'多来源聚合事件 · 点击查看时间线'):'点击在右侧展开阅读'}</span>${health.level!=='ok'?`<span class="feed-health-note">· ${esc(health.label)}</span>`:''}</div><button class="feed-save ${state.saved[n.id]?'saved':''}" data-feed-save="${esc(n.id)}" aria-label="${state.saved[n.id]?'取消收藏':'收藏'}：${esc(n.title)}" aria-pressed="${!!state.saved[n.id]}">${feedIcon('bookmark')}</button></div></article>`;
}
function feedCalendarCard(item){
 const e=item.row,actual=Calendar.released(e);
 return `<article class="feed-card feed-calendar-card" data-feed-key="${esc(item.key)}" data-feed-type="calendar">${feedMeta('calendar',actual?'经济数据 · 已公布':'经济日历 · 待公布','',esc(e.country)+' · '+esc(Calendar.scheduleLabel(e)))}<a href="#/calendar/${encodeURIComponent(eventId(e))}" class="feed-story-open"><h2>${esc(e.title)}</h2></a>${actual?`<div class="feed-release-values">${[['actual','公布值'],['forecast','预期'],['previous','前值']].map(([key,label])=>`<div><span>${label}</span><b class="${key==='actual'?'feed-actual':''}">${esc(Calendar.formatValue(e,key))}</b></div>`).join('')}</div>${Calendar.surprise(e)?`<p class="feed-surprise">${esc(Calendar.surprise(e).text)}</p>`:''}`:''}<div class="feed-card-foot"><span>${esc(e.source)}${e.data_state==='cached'?' · 沿用旧数据':''}</span><a href="#/calendar/${encodeURIComponent(eventId(e))}">${actual?'数据详情':'查看日程'} ${feedIcon('arrow')}</a></div></article>`;
}
function feedTechnicalCard(item){
 const m=item.market,t=Technical.analyze(m.history),context=MarketContext.analyze(t);
 if(!context.available)return '';
 const c=t.current,bias=(c.close/c.ma20-1)*100;
 return `<article class="feed-card feed-technical-card" data-feed-key="${esc(item.key)}" data-feed-type="technical">${feedMeta('technical','技术结构观察','',esc(context.stage))}<a class="feed-story-open" href="#/markets/${encodeURIComponent(m.id)}/technical"><h2>${esc(m.name)} <span class="feed-stage">${esc(context.stage)}</span></h2><p>${context.delta?`最近五个完整日线区间 ${signed(context.delta.return)}，`:''}收盘位于 MA20 ${bias>=0?'上方':'下方'} ${Math.abs(bias).toFixed(2)}%。${esc(Brief.technicalWatch(t).conflict)}</p></a><div class="feed-card-foot"><span>完整日线截至 ${esc(t.asof)}${m.history_status==='stale'?' · 沿用旧日线':''}</span><a href="#/markets/${encodeURIComponent(m.id)}/technical">分析依据 ${feedIcon('arrow')}</a></div></article>`;
}
function feedMiniPulseMarkup(){
 const all=state.data.markets||[],t=state.data?.turnover;
 const picks=[['sh000001','上证'],['usIXIC','纳指']].map(([id,short])=>{const m=all.find(x=>x.id===id);return m&&Number.isFinite(m.change_pct)?{m:Intraday.latest(m),short}:null;}).filter(Boolean);
 const turnChip=t&&Number.isFinite(t.total)&&t.total>0?`<a href="#/global" title="${esc(t.closed?'较昨日全天':'较昨日同刻')} ${t.delta_pct>0?'+':''}${Number(t.delta_pct||0).toFixed(2)}%"><span>两市</span><b>${esc(formatTurnoverYuan(t.total))}</b>${Number.isFinite(t.delta_pct)?`<em class="${t.delta>0?'up':t.delta<0?'down':''}">${t.delta_pct>0?'+':''}${t.delta_pct.toFixed(1)}%</em>`:''}</a>`:'';
 if(!picks.length&&!turnChip)return '';
 const showNow=feedPulseVisible||(feedFilter!=='all'&&feedFilter!=='market');
 return `<div class="feed-mini-pulse ${showNow?'is-visible':''}" id="feed-mini-pulse" aria-label="核心行情速览">${picks.map(({m,short})=>`<a href="#/markets/${encodeURIComponent(m.id)}"><span>${short}</span><b class="${marketTone(m)}">${marketDelta(m)}</b></a>`).join('')}${turnChip}</div>`;
}
function syncPendingWirePill(){
 const btn=document.getElementById('feed-new-pill');if(!btn)return;
 const count=state.pendingWireItems?.length||0;
 btn.hidden=!count;
 if(count)btn.textContent=`↑ 刚更新 ${count} 条实时资讯`;
}
function feedSideRailMarkup(){
 const markets=state.data.markets||[];
 const watched=(state.watch||[]).map(id=>markets.find(m=>m.id===id)).filter(Boolean);
 const customQuotes=state.customQuotes||[];
 const watchHtml=[
  ...watched.map(m=>{const live=Intraday.latest(m);return `<a class="rail-quote" href="#/markets/${encodeURIComponent(m.id)}"><div class="rail-quote-meta"><strong>${esc(m.name)}</strong><small>${esc(m.region)}</small></div><div class="rail-quote-val"><b>${marketPrice(live)}</b><span class="${marketTone(live)}">${marketDelta(live)}</span></div></a>`;}),
  ...customQuotes.map(q=>`<a class="rail-quote" href="${safeUrl(q.source_url)}" target="_blank" rel="noopener noreferrer"><div class="rail-quote-meta"><strong>${esc(q.name)} ↗</strong><small>${esc(q.region)} · ${esc(q.symbol)}</small></div><div class="rail-quote-val"><b>${GlobalMarkets.number(q,q.price)}</b><span class="${direction(q.change_pct)}">${signed(q.change_pct)}</span></div></a>`)
 ];
 const calAll=state.data.calendar||[];
 const calReleased=typeof Calendar!=='undefined'?calAll.filter(Calendar.released).sort((a,b)=>b.date.localeCompare(a.date)||(b.time||'').localeCompare(a.time||'')).slice(0,2):[];
 const calUpcoming=typeof Calendar!=='undefined'?Calendar.future(calAll).slice(0,3):[];
 const changes=typeof Brief!=='undefined'?Brief.changes(state.data,state.visitBaseline):{newEvents:[],updatedEvents:[]};
 const changeTotal=(changes.newEvents?.length||0)+(changes.updatedEvents?.length||0);
 const activeQuestions=typeof researchStore==='function'?researchStore().filter(q=>!q.archived).length:0;
 const savedTotal=Object.keys(state.saved||{}).length;
 return `<aside class="feed-side-rail" id="feed-side-rail" aria-label="工作台速览">
  <section class="rail-section">
   <div class="rail-heading"><h3>自选观察</h3><a href="#/watch">管理 →</a></div>
   <div class="rail-list">${watchHtml.length?watchHtml.join(''):'<p class="rail-empty">尚未添加自选标的。<a href="#/watch">立即选择 →</a></p>'}</div>
  </section>
  <section class="rail-section">
   <div class="rail-heading"><h3>经济日程</h3><a href="#/calendar">完整日历 →</a></div>
   <div class="rail-list">${calReleased.length||calUpcoming.length?[
    ...calReleased.map(e=>`<a class="rail-cal" href="#/calendar/${encodeURIComponent(typeof eventId==='function'?eventId(e):e.id||e.title)}"><div class="rail-cal-top"><span>${esc(e.country)} · 已公布</span><b class="rail-cal-actual">${esc(Calendar.formatValue(e,'actual'))}</b></div><p>${esc(e.title)}</p></a>`),
    ...calUpcoming.map(e=>`<a class="rail-cal" href="#/calendar/${encodeURIComponent(typeof eventId==='function'?eventId(e):e.id||e.title)}"><div class="rail-cal-top"><span>${esc(e.country)} · 待公布</span><time>${esc(e.date.slice(5))} ${esc(e.time||'待定')}</time></div><p>${esc(e.title)}</p></a>`)
   ].join(''):'<p class="rail-empty">当前窗口暂无日程记录。</p>'}</div>
  </section>
  <section class="rail-section">
   <div class="rail-heading"><h3>工作台状态</h3><a href="#/review">复盘 →</a></div>
   <div class="rail-stats">
    <a href="#/changes"><b>${changeTotal}</b><span>近期变化</span></a>
    <a href="#/research"><b>${activeQuestions}</b><span>研究问题</span></a>
    <a href="#/saved"><b data-saved-badge>${savedTotal}</b><span>我的收藏</span></a>
   </div>
  </section>
 </aside>`;
}
function setupFeedObservers(){
 if(typeof window==='undefined'||typeof window.IntersectionObserver!=='function')return;
 if(feedScrollObserver){feedScrollObserver.disconnect();feedScrollObserver=null;}
 if(feedPulseObserver){feedPulseObserver.disconnect();feedPulseObserver=null;}
 const moreBtn=document.querySelector('#home-feed [data-feed-more]');
 if(moreBtn){
  feedScrollObserver=new window.IntersectionObserver(entries=>{
   if(entries.some(en=>en.isIntersecting)){feedScrollObserver?.disconnect();feedLimit+=14;renderHomeFeed();}
  },{rootMargin:'320px 0px'});
  feedScrollObserver.observe(moreBtn);
 }
 const marketCard=document.querySelector('#home-feed .feed-market-card[data-feed-key="market:overview"]');
 if(marketCard){
  feedPulseObserver=new window.IntersectionObserver(entries=>{
   for(const en of entries){
    feedPulseVisible=!en.isIntersecting&&en.boundingClientRect.top<80;
    document.getElementById('feed-mini-pulse')?.classList.toggle('is-visible',feedPulseVisible);
   }
  },{threshold:0.05});
  feedPulseObserver.observe(marketCard);
 }
}
function renderFeedItem(item){
 if(item.type==='market')return feedMarketsCard(item);
 if(item.type==='etf_momentum')return feedEtfMomentumCard(item);
 if(item.type==='wire')return feedWireCard(item);
 if(item.type==='mover')return feedMoverCard(item);
 if(item.type==='calendar')return feedCalendarCard(item);
 if(item.type==='technical')return feedTechnicalCard(item);
 return feedStoryCard(item);
}
function renderHomeFeed(){
 const el=$('#home-feed');if(!el)return;
 if(!state.loaded){el.innerHTML='<div class="feed-skeleton" aria-label="正在读取动态"></div>';return;}
 const all=HomeFeed.compose(state.data,{watch:state.watch,customQuotes:state.customQuotes}),items=HomeFeed.select(all,feedFilter,feedLeisureCategory),visible=items.slice(0,feedLimit);
 state.homePickedIds=[...new Set(all.flatMap(i=>i.event?.articles.map(a=>a.id)||i.articles?.map(a=>a.id)||(i.article?[i.article.id]:[])))];
 state.homeChangeEventIds=[];
 const fresh=Brief.freshness(state.data.generated_at),nonAgg=(state.data.sources||[]).filter(s=>!s.aggregate&&s.id!=='markets');
 const coreIssues=nonAgg.filter(s=>!s.id.startsWith('leisure:')&&(s.status!=='ok'||s.quality?.issues?.length)).length;
 const leisureCached=nonAgg.filter(s=>s.id.startsWith('leisure:')&&s.status!=='ok').length;
 const liveSynced=state.liveNewsAt&&(Date.now()-Date.parse(state.liveNewsAt))<45*60000;
 const healthLevel=coreIssues?'warn':fresh.level!=='ok'&&liveSynced?'ok':fresh.level;
 const healthLabel=coreIssues?coreIssues+' 项核心来源提醒':fresh.level!=='ok'?(liveSynced?`实时资讯已直连 · 快照 ${fmt(state.data.generated_at)}`:'快照 '+fmt(state.data.generated_at)):leisureCached?`数据源正常 · ${leisureCached} 慢更专栏沿用旧稿`:'数据源正常';
 const leisureFilters=feedFilter==='leisure'?`<div class="feed-leisure-topics" role="group" aria-label="休闲文章主题">${[['all','全部'],['电竞','电竞'],['游戏','游戏'],['影视','电影'],['音乐','音乐'],['动漫','动漫'],['other','其他']].map(([key,label])=>`<button data-leisure-category="${key}" aria-pressed="${feedLeisureCategory===key}">${label}<span>${HomeFeed.select(all,'leisure',key).length}</span></button>`).join('')}</div>`:'';
 const pendingCount=state.pendingWireItems?.length||0;
 const endStamp=state.liveNewsAt?`实时资讯直连 ${fmt(state.liveNewsAt)} · 全量快照 ${fmt(state.data.generated_at)}`:`资讯快照 ${fmt(state.data.generated_at)}`;
 el.innerHTML=`<div class="feed-workspace"><div class="feed-main"><div class="feed-toolbar"><div class="feed-filter-tabs" role="group" aria-label="信息流筛选">${[['all','综合'],['wire','快讯'],['market','市场'],['news','新闻'],['event','事件'],['calendar','日历'],['leisure','换换脑子']].map(([key,label])=>`<button class="${feedFilter===key?'selected':''}" data-feed-filter="${key}" aria-pressed="${feedFilter===key}">${label}</button>`).join('')}</div><div class="feed-toolbar-right"><button type="button" id="feed-new-pill" class="feed-new-pill" data-apply-live-wire ${pendingCount?'':'hidden'}>↑ 刚更新 ${pendingCount} 条实时资讯</button>${feedMiniPulseMarkup()}<a class="feed-health ${healthLevel}" href="#/health">${esc(healthLabel)} →</a></div></div>${leisureFilters}${feedFilter==='leisure'?'<a class="feed-game-entry" href="/rail-city/"><span>⌘</span><div><strong>轨道都市</strong><small>修建铁路 · 经营公司 · 看城市生长</small></div><b>试玩 Demo →</b></a>':''}<div class="feed-stream" id="feed-stream" aria-label="近期动态">${visible.map(renderFeedItem).join('')||'<div class="feed-empty">当前没有这类动态。</div>'}</div>${items.length>visible.length?`<button class="feed-more" data-feed-more>继续浏览更多动态 ${feedIcon('arrow')}</button>`:`<div class="feed-end">${items.length?'已展示全部当前动态':'暂无内容'}<span>${esc(endStamp)} · 北京时间</span></div>`}</div>${feedSideRailMarkup()}</div>`;
 if(typeof splitMarkSelection==='function')splitMarkSelection();
 setupFeedObservers();
}
document.addEventListener('click',e=>{
 if(e.target.closest('[data-apply-live-wire]')){if(state.pendingWireItems?.length){state.data={...state.data,news:[...state.pendingWireItems,...(state.data.news||[])]};state.pendingWireItems=[];}feedLimit=Math.max(feedLimit,18);renderHomeFeed();document.getElementById('home-feed')?.scrollIntoView?.({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});return;}
 const leisureCategory=e.target.closest('[data-leisure-category]');if(leisureCategory){feedLeisureCategory=leisureCategory.dataset.leisureCategory;feedLimit=18;renderHomeFeed();return;}
 const filter=e.target.closest('[data-feed-filter]');if(filter){feedFilter=filter.dataset.feedFilter;feedLimit=18;renderHomeFeed();document.getElementById('home-feed')?.scrollIntoView?.({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});return;}
 const region=e.target.closest('[data-feed-region]');if(region){feedRegion=region.dataset.feedRegion;renderHomeFeed();refreshMinuteCharts();return;}
 if(e.target.closest('[data-feed-more]')){feedLimit+=14;renderHomeFeed();return;}
 const save=e.target.closest('[data-feed-save]');if(save){const id=save.dataset.feedSave,n=newsById(id);if(!n)return;if(state.saved[id])delete state.saved[id];else state.saved[id]=n;persist('saved',state.saved);save.setAttribute('aria-pressed',String(!!state.saved[id]));save.setAttribute('aria-label',(state.saved[id]?'取消收藏：':'收藏：')+n.title);save.classList.toggle('saved',!!state.saved[id]);$('#saved-count').textContent=Object.keys(state.saved).length;if(typeof syncSavedBadges==='function')syncSavedBadges();readingUpdated();}
});
function syncFeedState(){
 document.querySelectorAll('#home-feed [data-feed-save]').forEach(button=>{const id=button.dataset.feedSave;button.classList.toggle('saved',!!state.saved[id]);button.setAttribute('aria-pressed',String(!!state.saved[id]));button.setAttribute('aria-label',(state.saved[id]?'取消收藏：':'收藏：')+(newsById(id)?.title||''));});
 document.querySelectorAll('#home-feed .feed-wire-row').forEach(a=>{try{const id=decodeURIComponent(a.getAttribute('href').split('/article/')[1]);a.classList.toggle('read',!!state.read[id]);}catch{}});
 if(typeof syncSavedBadges==='function')syncSavedBadges();
}
let minuteTask=null;
function minuteIds(){return feedRegion==='港股'?['hkHSI','hkHSTECH']:feedRegion==='美股'?['usSPX','usIXIC','usDJI']:['sh000001','sz399006','sh000688'];}
function patchTurnoverBar(){
 const html=feedTurnoverMarkup(),existing=document.getElementById('feed-turnover');
 if(existing&&html)existing.outerHTML=html;
 else if(!existing&&html){
  const quotes=document.querySelector('#home-feed .feed-market-card[data-feed-key="market:overview"] .feed-quotes');
  quotes?.insertAdjacentHTML?.('afterend',html);
 }
 const pulse=document.getElementById('feed-mini-pulse');
 if(pulse)pulse.outerHTML=feedMiniPulseMarkup();
}
function patchMarketPulse(){
 const html=feedMarketPulseMarkup(),existing=document.getElementById('feed-market-pulse');
 if(existing&&html)existing.outerHTML=html;
 else if(!existing&&html){
  const anchor=document.getElementById('feed-turnover')||document.querySelector('#home-feed .feed-market-card[data-feed-key="market:overview"] .feed-quotes');
  anchor?.insertAdjacentHTML?.('afterend',html);
 }
 const etfRows=state.data?.etf_momentum;
 const etfEl=document.querySelector('#home-feed .feed-etf-card[data-feed-key="market:etf-momentum"]');
 if(etfEl&&Array.isArray(etfRows)&&etfRows.length===6){
  etfEl.outerHTML=feedEtfMomentumCard({key:'market:etf-momentum',type:'etf_momentum',rows:etfRows});
 }
}
function patchMinuteCharts(){
 const card=document.querySelector('#home-feed .feed-market-card[data-feed-key="market:overview"]');
 if(card){card.outerHTML=feedMarketsCard({key:'market:overview',region:'selected'});if(typeof splitMarkSelection==='function')splitMarkSelection();setupFeedObservers();}
 const pulse=document.getElementById('feed-mini-pulse');
 if(pulse)pulse.outerHTML=feedMiniPulseMarkup();
 const rail=document.getElementById('feed-side-rail');
 if(rail)rail.outerHTML=feedSideRailMarkup();
}
async function refreshMinuteCharts(){
 if(!state.loaded||typeof document.createElement!=='function')return;
 if(minuteTask){await minuteTask;if(!minuteIds().every(id=>state.minuteLastIds?.includes(id)))return refreshMinuteCharts();return;}
 const generation=state.data.generated_at,ids=minuteIds();
 minuteTask=(async()=>{try{const result=await Intraday.refresh(state.data.markets,ids);if(state.data.generated_at!==generation)return;for(const item of result){const m=state.data.markets.find(m=>m.id===item.id);if(m&&item.row)m.intraday=item.row;else if(m?.intraday)m.intraday={...m.intraday,status:'cached'};}state.minuteLastIds=ids;patchMinuteCharts();}catch{}finally{minuteTask=null;}})();return minuteTask;
}
setInterval(()=>{if(state.loaded&&!document.hidden&&Intraday.active(minuteIds()))refreshMinuteCharts();},60000);

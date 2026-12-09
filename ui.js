'use strict';
let layoutPreferences;
function layoutSettings(){
 if(!layoutPreferences){
  const saved=safeLoad('current:layout',{});
  layoutPreferences={
   theme:['clear','paper','blue','night'].includes(saved?.theme)?saved.theme:'clear',
   density:saved?.density==='compact'?'compact':'comfortable',
   readerFont:[16,17,18,19,20,21,22].includes(saved?.readerFont)?saved.readerFont:18,
   sidebarCollapsed:!!saved?.sidebarCollapsed
  };
 }
 return layoutPreferences;
}
function syncSavedBadges(){
 if(typeof state==='undefined'||!state?.saved)return;
 const count=String(Object.keys(state.saved).length);
 document.querySelectorAll('[data-saved-badge]').forEach(el=>{el.textContent=count;});
}
function applyLayout(){
 const s=layoutSettings();
 document.documentElement.setAttribute('data-theme',s.theme);
 document.querySelectorAll('[data-theme-choice]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.themeChoice===s.theme)));
 const themeLabel=document.getElementById('theme-label');
 if(themeLabel)themeLabel.textContent={clear:'清晰白',paper:'暖纸',blue:'冷蓝',night:'极夜'}[s.theme];
 document.body.classList.toggle('density-compact',s.density==='compact');
 document.body.classList.toggle('sidebar-collapsed',!!s.sidebarCollapsed);
 const sideToggle=document.getElementById('sidebar-toggle');
 if(sideToggle)sideToggle.setAttribute('aria-pressed',String(!!s.sidebarCollapsed));
 document.querySelectorAll('[data-density]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.density===s.density)));
 const dialog=$('#reader-dialog');
 dialog?.style?.setProperty('--reader-font',s.readerFont+'px');
 syncSavedBadges();
}
function toggleSidebar(){
 layoutSettings().sidebarCollapsed=!layoutSettings().sidebarCollapsed;
 persist('layout',layoutPreferences);
 applyLayout();
}
function syncNavigation(root){
 const primary={global:'global',markets:'global',events:'events',topics:'topics',news:'news',overview:'overview',research:'research'}[root]||null;
 document.querySelectorAll('.nav').forEach(b=>{
  b.classList.toggle('active',b.dataset.view===primary);
  b.setAttribute('aria-current',b.dataset.view===primary?'page':'false');
 });
 document.querySelectorAll('.side-link[data-route]').forEach(link=>{
  const isCurrent=link.dataset.route===root;
  link.classList.toggle('active',isCurrent);
  if(isCurrent)link.setAttribute('aria-current','page');
  else link.removeAttribute('aria-current');
 });
 syncSavedBadges();
 const menu=$('#workspace-menu');
 if(menu)menu.open=false;
}
document.addEventListener('click',e=>{
 if(e.target.closest?.('#sidebar-toggle')){toggleSidebar();return;}
 const jump=e.target.closest('[data-scroll-section]');
 if(jump){
  const target=document.getElementById(jump.dataset.scrollSection);
  if(target){
   target.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});
   target.focus({preventScroll:true});
  }
 }
 const density=e.target.closest('[data-density]');
 if(density){
  layoutSettings().density=density.dataset.density==='compact'?'compact':'comfortable';
  persist('layout',layoutPreferences);
  applyLayout();
 }
 const menu=$('#workspace-menu');
 if(menu?.open&&!e.target.closest('#workspace-menu'))menu.open=false;
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){
  const menu=$('#workspace-menu');
  if(menu?.open){menu.open=false;menu.querySelector('summary')?.focus();}
 }
 if(e.key==='['&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!['INPUT','TEXTAREA','SELECT'].includes(e.target?.tagName)&&!e.target?.isContentEditable){
  e.preventDefault();toggleSidebar();
 }
});
document.addEventListener('click',e=>{
 const choice=e.target.closest('[data-theme-choice]');
 if(choice&&['clear','paper','blue','night'].includes(choice.dataset.themeChoice)){
  layoutSettings().theme=choice.dataset.themeChoice;
  persist('layout',layoutPreferences);
  applyLayout();
  const currentPicker=$('#theme-picker');
  if(currentPicker)currentPicker.open=false;
 }
 const picker=$('#theme-picker');
 if(picker?.open&&!e.target.closest('#theme-picker'))picker.open=false;
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){
  const picker=$('#theme-picker');
  if(picker?.open){picker.open=false;picker.querySelector('summary')?.focus();}
 }
});
document.addEventListener('DOMContentLoaded',applyLayout);
document.addEventListener('click',e=>{
 if(e.target.closest('#theme-picker>summary')){const other=$('#workspace-menu');if(other)other.open=false;}
 if(e.target.closest('#workspace-menu>summary')){const other=$('#theme-picker');if(other)other.open=false;}
});

/* Interactive SVG Crosshair & Multi-Chart Sync */
const chartSpecs=new Map();
let chartSeq=0;
function registerInteractiveChart(spec){
 const id='gc-chart-'+(++chartSeq);
 while(chartSpecs.size>40)chartSpecs.delete(chartSpecs.keys().next().value);
 chartSpecs.set(id,spec);
 return id;
}
function applyChartCursor(el,idx){
 const s=chartSpecs.get(el.dataset?.chartId);if(!s)return;
 const pt=idx!==null&&idx>=0&&idx<s.points.length?s.points[idx]:null;
 const line=el.querySelector?.('[data-chart-crosshair]'),dot=el.querySelector?.('[data-chart-dot]'),readout=el.querySelector?.('[data-chart-readout]');
 if(line){if(pt){line.setAttribute('x1',pt.x);line.setAttribute('x2',pt.x);line.setAttribute('opacity','0.85');}else line.setAttribute('opacity','0');}
 if(dot){if(pt&&Number.isFinite(pt.y)){dot.setAttribute('cx',pt.x);dot.setAttribute('cy',pt.y);dot.setAttribute('opacity','1');}else dot.setAttribute('opacity','0');}
 if(readout){readout.textContent=pt?pt.text:s.defaultText;readout.classList.toggle('is-active',!!pt);}
}
function chartTargets(host,spec){
 if(!spec.syncGroup)return [host];
 const scope=host.closest?.('#reader-content,#detail-page,main')||document;
 return [...(scope.querySelectorAll?.(`[data-chart-sync="${spec.syncGroup}"]`)||[host])];
}
document.addEventListener('pointermove',e=>{
 const host=e.target?.closest?.('[data-chart-id]');if(!host)return;
 const spec=chartSpecs.get(host.dataset.chartId),svg=host.querySelector?.('svg');
 if(!spec||!svg||spec.points.length<2)return;
 const rect=svg.getBoundingClientRect();if(!rect.width)return;
 const svgX=(e.clientX-rect.left)/rect.width*spec.viewW;
 const ratio=Math.max(0,Math.min(1,(svgX-spec.left)/(spec.plotW||1)));
 const idx=Math.round(ratio*(spec.points.length-1));
 for(const el of chartTargets(host,spec))applyChartCursor(el,idx);
});
document.addEventListener('pointerout',e=>{
 const host=e.target?.closest?.('[data-chart-id]');if(!host)return;
 if(e.relatedTarget&&host.contains?.(e.relatedTarget))return;
 const spec=chartSpecs.get(host.dataset.chartId);if(!spec)return;
 for(const el of chartTargets(host,spec))applyChartCursor(el,null);
});

/* Global Quick Jump & Command Palette (Cmd+K / Ctrl+K / /) */
const CommandPalette=(()=>{
 let activeIdx=0,currentItems=[],triggerFocus=null;
 const escapeHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const basePages=[
  {id:'page:overview',group:'视图导航',title:'今日概览',sub:'首页综合动态与市场分时',keywords:'home overview 首页 概览 动态',route:'#/overview'},
  {id:'page:global',group:'视图导航',title:'全球市场',sub:'25 项股指、VIX、离岸汇率、黄金、BTC 与美债收益率',keywords:'global markets 全球 市场 行情 外汇 期货 美债 vix btc',route:'#/global'},
  {id:'page:news',group:'视图导航',title:'新闻雷达',sub:'分类资讯、快讯与偏好排序',keywords:'news 新闻 资讯 快讯 雷达',route:'#/news/全部'},
  {id:'page:events',group:'视图导航',title:'事件追踪',sub:'多来源聚合事件时间线与修订记录',keywords:'events 事件 追踪 档案',route:'#/events'},
  {id:'page:research',group:'视图导航',title:'研究桌',sub:'个人研究问题、证据篮与备份恢复',keywords:'research 研究 证据 课题',route:'#/research'},
  {id:'page:research-new',group:'快捷操作',title:'＋ 新建研究问题',sub:'记录判断、验证条件与复核计划',keywords:'new research 新建 研究 问题',route:'#/research/new'},
  {id:'page:topics',group:'视图导航',title:'关注主线',sub:'AI 算力、半导体、双创、港股科技、宏观政策',keywords:'topics 主线 主题 概念',route:'#/topics'},
  {id:'page:calendar',group:'视图导航',title:'经济日历',sub:'官方发布日程与宏观指标公布值',keywords:'calendar 日历 宏观 CPI 非农 FOMC 统计局',route:'#/calendar'},
  {id:'page:changes',group:'视图导航',title:'变化清单',sub:'对照上次访问、上一存档日或七天前的变化',keywords:'changes 变化 对比 新增',route:'#/changes'},
  {id:'page:review',group:'视图导航',title:'存档与复盘',sub:'最近 45 天每日快照与个人复盘日志',keywords:'review archive 存档 复盘 历史',route:'#/review'},
  {id:'page:watch',group:'视图导航',title:'我的自选',sub:'管理自选指数与任意个股 / ETF 代码',keywords:'watch 自选 观察 个股 etf 代码',route:'#/watch'},
  {id:'page:saved',group:'视图导航',title:'我的收藏',sub:'本机收藏留存的报道',keywords:'saved bookmark 收藏 稍后读',route:'#/saved'},
  {id:'page:preferences',group:'视图导航',title:'阅读偏好与本机备份',sub:'推荐权重、全量数据导出与导入恢复',keywords:'preferences backup export import 偏好 设置 备份 导出 导入',route:'#/preferences'},
  {id:'page:health',group:'视图导航',title:'数据来源与健康',sub:'主备源状态、校验提醒与采集审计',keywords:'health status 数据健康 来源 状态',route:'#/health'},
  {id:'page:api',group:'视图导航',title:'AI 数据接口',sub:'供大模型、智能体与脚本查询最新行情、两市成交额与财经新闻',keywords:'ai api llms openapi mcp gpt dify coze 接口 智能体 大模型',route:'#/api'},
  {id:'ui:sidebar',group:'界面设置',title:'收起 / 展开左侧导航栏',sub:'切换紧凑图标栏以专注阅读信息流（快捷键 [）',keywords:'sidebar collapse 侧边栏 折叠 收起 展开',action:()=>toggleSidebar()},
  {id:'theme:clear',group:'界面设置',title:'切换主题：清晰白',sub:'清爽浅底 · 高对比阅读',keywords:'theme light clear 主题 清晰白 浅色 日间',action:()=>setThemeChoice('clear')},
  {id:'theme:paper',group:'界面设置',title:'切换主题：暖纸',sub:'柔和纸感 · 长文友好',keywords:'theme paper 主题 暖纸 护眼',action:()=>setThemeChoice('paper')},
  {id:'theme:blue',group:'界面设置',title:'切换主题：冷蓝',sub:'冷静蓝灰 · 盘面聚焦',keywords:'theme blue 主题 冷蓝',action:()=>setThemeChoice('blue')},
  {id:'theme:night',group:'界面设置',title:'切换主题：极夜',sub:'深邃暗色 · 夜间低眩光',keywords:'theme dark night 主题 极夜 暗色 夜间 深色',action:()=>setThemeChoice('night')}
 ];
 function setThemeChoice(theme){layoutSettings().theme=theme;persist('layout',layoutPreferences);applyLayout();}
 function search(rawQuery,appState){
  const q=String(rawQuery||'').trim().toLowerCase(),st=appState||(typeof state!=='undefined'?state:{data:{}});
  const markets=(st.data?.markets||[]).flatMap(m=>{
   const priceTxt=typeof marketPrice==='function'?marketPrice(m):(m.price??'');
   const deltaTxt=typeof marketDelta==='function'?marketDelta(m):'';
   const kw=[m.id,m.name,m.symbol,m.region,m.asset_class].filter(Boolean).join(' ').toLowerCase();
   const items=[{id:'m:'+m.id,group:'全球市场',title:m.name,sub:`${m.region} · ${priceTxt} ${deltaTxt}`.trim(),keywords:kw,route:'#/markets/'+encodeURIComponent(m.id)}];
   if(m.asset_class!=='rates'&&q&&(q.includes('技术')||q.includes('tech')||q.includes('ma')||q.includes('rsi')||q.includes('macd'))){
    items.push({id:'mt:'+m.id,group:'技术分析',title:m.name+' · 技术分析',sub:`${m.region} · 均线 / MACD / RSI / 相对强弱`,keywords:kw+' 技术 technical ma rsi macd boll',route:'#/markets/'+encodeURIComponent(m.id)+'/technical'});
   }
   return items;
  });
  const custom=(st.customQuotes||[]).map(c=>({
   id:'c:'+c.id,group:'自选代码',title:c.name,sub:`${c.region} · ${c.symbol} · ${c.price} (${typeof signed==='function'?signed(c.change_pct):''})`,keywords:[c.id,c.name,c.symbol,c.region].filter(Boolean).join(' ').toLowerCase(),route:'#/watch'
  }));
  const topics=(typeof Topics!=='undefined'?Topics.definitions:[]).map(t=>({
   id:'topic:'+t.id,group:'关注主线',title:'主线：'+t.name,sub:(t.keywords||[]).slice(0,5).join(' · '),keywords:[t.id,t.name,...(t.keywords||[])].join(' ').toLowerCase(),route:'#/topics/'+encodeURIComponent(t.id)
  }));
  if(!q){
   const watched=(st.watch||[]).map(id=>markets.find(x=>x.id==='m:'+id)).filter(Boolean);
   return [...watched,...custom.slice(0,3),...basePages.slice(0,10),...topics.slice(0,3)].slice(0,16);
  }
  const tokens=q.split(/\s+/).filter(Boolean);
  const matchScore=item=>{
   const hay=(item.title+' '+item.sub+' '+(item.keywords||'')).toLowerCase();
   if(!tokens.every(tok=>hay.includes(tok)))return 0;
   let s=10;
   if(item.title.toLowerCase()===q)s+=50;
   else if(item.title.toLowerCase().startsWith(q))s+=30;
   else if(item.title.toLowerCase().includes(q))s+=18;
   if(item.group==='全球市场')s+=6;
   return s;
  };
  const matched=[...markets,...custom,...topics,...basePages].map(item=>({item,s:matchScore(item)})).filter(x=>x.s>0).sort((a,b)=>b.s-a.s).map(x=>x.item);
  const events=(st.data?.events||[]).filter(e=>e?.title&&tokens.every(tok=>e.title.toLowerCase().includes(tok))).slice(0,5).map(e=>({
   id:'ev:'+e.id,group:'事件档案',title:e.title,sub:`${e.articles?.length||1} 篇报道 · 事件时间线`,route:'#/events/'+encodeURIComponent(e.id)
  }));
  const news=(st.data?.news||[]).filter(n=>n?.title&&tokens.every(tok=>(n.title+' '+(n.source||'')).toLowerCase().includes(tok))).slice(0,6).map(n=>({
   id:'nw:'+n.id,group:'资讯报道',title:n.title,sub:`${n.category||'资讯'} · ${n.source||''}`,route:'#/news/'+encodeURIComponent(n.category||'全部')+'/article/'+encodeURIComponent(n.id)
  }));
  return [...matched.slice(0,12),...events,...news].slice(0,20);
 }
 function renderList(){
  const host=document.getElementById('command-results'),input=document.getElementById('command-input');
  if(!host||!input)return;
  currentItems=search(input.value);
  if(activeIdx>=currentItems.length)activeIdx=0;
  if(!currentItems.length){host.innerHTML='<div class="command-empty">没有找到匹配的市场、页面或资讯</div>';return;}
  host.innerHTML=currentItems.map((item,i)=>`<button type="button" class="command-item ${i===activeIdx?'is-active':''}" role="option" aria-selected="${i===activeIdx}" data-cmd-index="${i}"><div class="command-item-main"><span class="command-group">${escapeHtml(item.group)}</span><strong>${escapeHtml(item.title)}</strong></div><small>${escapeHtml(item.sub||'')}</small></button>`).join('');
  host.querySelector('.command-item.is-active')?.scrollIntoView?.({block:'nearest'});
 }
 function execute(idx){
  const item=currentItems[idx];if(!item)return;
  close();
  if(typeof item.action==='function'){item.action();return;}
  if(item.route&&typeof navigate==='function')navigate(item.route);
 }
 function open(){
  const dialog=document.getElementById('command-dialog'),input=document.getElementById('command-input');
  if(!dialog||!input)return;
  if(!dialog.open){triggerFocus=document.activeElement;dialog.showModal();}
  input.value='';activeIdx=0;renderList();input.focus();
 }
 function close(){
  const dialog=document.getElementById('command-dialog');
  if(dialog?.open)dialog.close();
 }
 document.addEventListener('click',e=>{
  if(e.target.closest?.('#cmd-trigger')){open();return;}
  if(e.target.closest?.('#command-close')){close();return;}
  const opt=e.target.closest?.('[data-cmd-index]');
  if(opt){execute(Number(opt.dataset.cmdIndex));return;}
  const dialog=document.getElementById('command-dialog');
  if(dialog?.open&&e.target===dialog){
   const r=dialog.getBoundingClientRect();
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();
  }
 });
 document.addEventListener('input',e=>{if(e.target?.id==='command-input'){activeIdx=0;renderList();}});
 document.addEventListener('keydown',e=>{
  const dialog=document.getElementById('command-dialog');
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();dialog?.open?close():open();return;}
  if(e.key==='/'&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!dialog?.open&&!['INPUT','TEXTAREA','SELECT'].includes(e.target?.tagName)&&!e.target?.isContentEditable){
   e.preventDefault();open();return;
  }
  if(!dialog?.open)return;
  if(e.key==='ArrowDown'){e.preventDefault();if(currentItems.length){activeIdx=(activeIdx+1)%currentItems.length;renderList();}}
  else if(e.key==='ArrowUp'){e.preventDefault();if(currentItems.length){activeIdx=(activeIdx-1+currentItems.length)%currentItems.length;renderList();}}
  else if(e.key==='Enter'&&currentItems.length){e.preventDefault();execute(activeIdx);}
 });
 document.addEventListener('DOMContentLoaded',()=>{
  const dialog=document.getElementById('command-dialog');
  dialog?.addEventListener?.('close',()=>{if(triggerFocus?.focus)triggerFocus.focus({preventScroll:true});triggerFocus=null;});
 });
 return {search,open,close};
})();
if(typeof module!=='undefined')module.exports={CommandPalette,registerInteractiveChart};

// Cross-file initialization and route rendering without a browser; layout is not verified here.
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),data=JSON.parse(fs.readFileSync(path.join(root,'data/dashboard.json'),'utf8'));
const scripts=[...fs.readFileSync(path.join(root,'index.html'),'utf8').matchAll(/<script src="([^?]+)\?/g)].map(m=>m[1]);
async function check(snapshot){
 const nodes={},events={},listeners={},storage=new Map();let fetchCount=0;
 function element(id){return nodes[id]??={innerHTML:'',textContent:'',value:'',checked:false,hidden:false,open:false,isConnected:true,classList:{toggle(){},add(){},remove(){}},addEventListener(t,f){events[id+':'+t]=f},setAttribute(){},querySelector(){return null},focus(){},show(){this.open=true;this.mode='nonmodal'},removeAttribute(){},showModal(){this.open=true;this.mode='modal'},close(){this.open=false}};}
 element('#group-events').checked=true;
 const context={console,Date,URL,setTimeout:()=>0,clearTimeout(){},setInterval(){},fetch:async()=>{fetchCount++;return {ok:true,json:async()=>snapshot}},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},document:{documentElement:{setAttribute(){}},querySelector:element,querySelectorAll:()=>[],getElementById:element,addEventListener(t,f){(listeners[t]??=[]).push(f)},body:{classList:{toggle(){},add(){},remove(){}}}},window:{scrollTo(){},addEventListener(){},matchMedia:()=>({matches:false})},location:{hash:'#/overview'}};
 vm.createContext(context);
 for(const f of scripts)vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),context,{filename:f});
 await new Promise(resolve=>setImmediate(resolve));
 assert(!element('#data-notice').textContent.includes('暂时无法读取快照'));
 assert(element('#home-feed').innerHTML.includes('feed-stream'));
 assert(element('#home-feed').innerHTML.includes('大盘概况'));
 const feedKeys=vm.runInContext('HomeFeed.compose(state.data,{watch:state.watch}).map(i=>i.key)',context);
 assert.equal(feedKeys.length,new Set(feedKeys).size,'one feed card per item');
 assert(storage.has('current:briefVisit'));
 if(snapshot.markets?.some(m=>m.asset_class==='rates')){const rate=snapshot.markets.find(m=>m.asset_class==='rates');context.location.hash='#/markets/'+rate.id;vm.runInContext('renderRoute(false)',context);assert(element('#detail-page').innerHTML.includes('OFFICIAL DAILY OBSERVATIONS'));assert(element('#detail-page').innerHTML.includes('基点')||element('#detail-page').innerHTML.includes('bp'));assert(!element('#detail-page').innerHTML.includes('ATR(14)'));}

 for(const route of ['#/global','#/research','#/research/new','#/changes','#/review']){context.location.hash=route;vm.runInContext('renderRoute(false)',context);assert(!element('#detail-page').innerHTML.includes('没有找到这个页面'),route);assert(element('#detail-page').innerHTML.length>100,route);}
 vm.runInContext("researchItems=[{id:'test-question',title:'Test research',topic:'growth',keywords:[],evidence:[],versions:[],reviews:[],created_at:new Date().toISOString()}]",context);context.location.hash='#/research/test-question';vm.runInContext('renderRoute(false)',context);assert(element('#detail-page').innerHTML.includes('Test research'));assert(element('#detail-page').innerHTML.includes('data-research-review'));vm.runInContext('researchItems=[]',context);context.location.hash='#/overview';vm.runInContext('renderRoute(false)',context);
 assert(element('#home-feed').innerHTML.includes('信息流筛选'));
 for(const [route,expected] of [['#/preferences','YOUR READING PREFERENCES'],['#/events','EVENT TRACKER'],['#/health','DATA RELIABILITY'],['#/api','/api/v1/brief.json'],['#/topics/chips','近期变化与报道'],['#/calendar','来源覆盖与状态']]){
  context.location.hash=route;vm.runInContext('renderRoute(false)',context);assert(element('#detail-page').innerHTML.includes(expected),route);
 }
 if(snapshot.markets?.length){
  vm.runInContext("location.hash='#/markets/'+encodeURIComponent(state.data.markets[0].id)+'/technical';renderRoute(false)",context);
  assert(element('#detail-page').innerHTML.includes('READ THE CONTEXT'));
  assert(element('#detail-page').innerHTML.includes('相对强弱'));
  assert(element('#detail-page').innerHTML.includes('近期信息背景与待验证节点'));
  vm.runInContext("contextCompareChoices[state.data.markets[0].id]='usIXIC';contextComparePeriod=60;renderRoute(false)",context);
  assert(element('#detail-page').innerHTML.includes('跨市场观察'));
 }
 if(snapshot.calendar?.length){vm.runInContext("location.hash='#/calendar/'+encodeURIComponent(eventId(state.data.calendar[0]));renderRoute(false)",context);assert(element('#detail-page').innerHTML.includes(snapshot.calendar[0].record_type==='indicator'?'查看数据来源':'查看官方安排'));}
 if(snapshot.events?.length){
  vm.runInContext("location.hash='#/events/'+encodeURIComponent(state.data.events[0].id);renderRoute(false)",context);assert(element('#detail-page').innerHTML.includes('报道时间线'));assert(storage.has('current:eventSeen'));
  vm.runInContext('openEventReader(state.data.events[0])',context);assert(element('#reader-content').innerHTML.includes('接下来观察什么'));assert(element('#reader-dialog').open);
  const follow={dataset:{followEvent:snapshot.events[0].id}};
  for(const handler of listeners.click||[])handler({button:0,target:{closest:s=>s==='[data-follow-event]'?follow:null}});
  assert.equal(Object.keys(JSON.parse(storage.get('current:eventFollows'))).length,1);
  assert(vm.runInContext('!EventTrack.unread(state.data.events[0],eventSeen)',context));
  vm.runInContext('globalThis.originalSnapshot=state.data;state.data={...state.data,events:[],news:[]};eventSyncedData=null',context);
  assert(vm.runInContext('!!newsById(Object.values(eventStorage())[0].articles[0].id)',context));
  vm.runInContext('openEventReader(Object.values(eventStorage())[0])',context);
  assert(element('#reader-content').innerHTML.includes('已超出当前快照'));
  vm.runInContext('state.data=originalSnapshot;eventSyncedData=null',context);
  for(const handler of listeners.click||[])handler({button:0,target:{closest:s=>s==='[data-follow-event]'?follow:null}});
  assert.equal(Object.keys(JSON.parse(storage.get('current:eventFollows'))).length,0);
 }

 assert.equal(vm.runInContext('newsImage({})',context),'');
 const publisherBody=vm.runInContext('readerBody({reader_text:"公开文章正文",reader_kind:"publisher"})',context);assert(publisherBody.includes('来源正文'));assert(!publisherBody.includes('内容由媒体 RSS 提供'));assert(vm.runInContext('readerBody({reader_text:"简介",reader_scope:"excerpt"})',context).includes('RSS 来源摘要'));
 const positioned=vm.runInContext('readerBody({reader_text:"First\\n\\nSecond",images:[{url:"https://example.com/middle.jpg",after_paragraph:1}]})',context);assert(positioned.indexOf('First')<positioned.indexOf('middle.jpg'));assert(positioned.indexOf('middle.jpg')<positioned.indexOf('Second'));
 context.mediaArticle={source:'Example',images:[{url:'https://example.com/a.jpg',alt:'<script>bad</script>',caption:'<b>Caption</b>'},{url:'javascript:bad()'},{url:'https://example.com/a.jpg'}]};
 assert.equal(vm.runInContext('newsImages(mediaArticle).length',context),1);
 context.fullMedia={reader_text:Array.from({length:121},(_,i)=>'Paragraph '+i).join('\n\n'),images:Array.from({length:120},(_,i)=>({url:'https://example.com/'+i+'.jpg',after_paragraph:i+1}))};
 assert.equal(vm.runInContext('newsImages(fullMedia).length',context),120);
 const fullHTML=vm.runInContext('readerBody(fullMedia)',context);assert.equal((fullHTML.match(/data-news-image/g)||[]).length,120);assert(fullHTML.includes('Paragraph 120'));assert(fullHTML.indexOf('119.jpg')>fullHTML.indexOf('Paragraph 119'));

 const mediaHTML=vm.runInContext('newsImage(mediaArticle,"detail")',context);
 assert(mediaHTML.includes('referrerpolicy="no-referrer"'));assert(!mediaHTML.includes('<script>'));assert(!mediaHTML.includes('<b>Caption</b>'));assert(mediaHTML.includes('&lt;b&gt;Caption'));
 if(snapshot.news?.length){
  context.location.hash='#/overview';vm.runInContext('readerDialog.close();closeSplitReader();renderRoute(false);openReader(state.data.news[0])',context);
  assert.equal(element('#reader-dialog').mode,'nonmodal','home details must leave the feed interactive');
  assert.equal(context.location.hash,'#/overview');assert(vm.runInContext('splitState.active',context));
  const market=snapshot.markets?.find(m=>m.asset_class!=='rates');
  if(market){context.panelMarket=market.id;vm.runInContext("openSplitRoute('#/markets/'+panelMarket+'/technical')",context);assert(element('#reader-content').innerHTML.includes('相对强弱'));vm.runInContext("handleDetailClick({target:{closest:s=>s==='[data-tech-overlay]'?{dataset:{techOverlay:'boll'}}:null}})",context);assert(element('#reader-content').innerHTML.includes('布林带叠加'));assert.equal(context.location.hash,'#/overview');}
  if(snapshot.calendar?.length){context.panelCalendar=snapshot.calendar[0].id;vm.runInContext("openSplitRoute('#/calendar/'+encodeURIComponent(panelCalendar))",context);assert(element('#reader-content').innerHTML.includes('经济日历'));vm.runInContext('readerBack()',context);assert(vm.runInContext('readerCurrent.type==="route"||readerCurrent.type==="article"',context));}
  assert.equal(vm.runInContext('splitRouteSupported("#/global")',context),false,'top-level boards must navigate full page rather than cramming into split panel');
  assert.equal(vm.runInContext('splitRouteSupported("#/changes")',context),false);
  assert.equal(vm.runInContext('splitRouteSupported("#/markets/sh000001/technical")',context),true);
  if(market){assert(element('#reader-content').innerHTML.includes('data-chart-sync'));assert(element('#reader-content').innerHTML.includes('data-chart-readout'));}
  const cmdHits=vm.runInContext('CommandPalette.search("全球")',context);
  assert(cmdHits.some(x=>x.route==='#/global'));
  const themeHits=vm.runInContext('CommandPalette.search("极夜")',context);
  assert(themeHits.some(x=>x.id==='theme:night'));
  vm.runInContext('closeSplitReader();readerDialog.close()',context);assert(!vm.runInContext('splitState.active',context));
 }

 if(snapshot.news?.length){
  vm.runInContext('readingProfile=Reading.clean({});openReader(state.data.news[0])',context);assert(element('#reader-content').innerHTML.includes('reader-title'));assert(element('#reader-content').innerHTML.includes('少看这类'));
  if(snapshot.news.length>1){vm.runInContext('readerQueue=state.data.news.slice(0,3).map(n=>n.id);openReader(state.data.news[0],{keepQueue:true});readerMove(1)',context);assert.equal(vm.runInContext('readerArticle.id',context),snapshot.news[1].id);vm.runInContext('readerBack()',context);assert.equal(vm.runInContext('readerArticle.id',context),snapshot.news[0].id);vm.runInContext('readingProfile=Reading.clean({});openReader(state.data.news[0])',context);}
  const first=JSON.parse(storage.get('current:readingProfile'));assert.equal(first.reads.length,1);assert(!JSON.stringify(first).includes(snapshot.news[0].title));
  vm.runInContext('openReader(state.data.news[0])',context);assert.equal(JSON.parse(storage.get('current:readingProfile')).reads.length,1);
  for(const handler of listeners.change||[])handler({target:{id:'reading-learning',checked:false,matches:()=>false}});
  if(snapshot.news.length>1)vm.runInContext('openReader(state.data.news[1])',context);assert.equal(JSON.parse(storage.get('current:readingProfile')).reads.length,1);
  const feedback={dataset:{readingArticle:snapshot.news[0].id,readingAction:'-1'}};
  for(const handler of listeners.click||[])handler({button:0,target:{closest:s=>s==='[data-reading-action]'?feedback:null}});
  assert.equal(Object.values(JSON.parse(storage.get('current:readingProfile')).feedback)[0].value,-1);
  vm.runInContext("location.hash='#/preferences';renderRoute(false)",context);assert(element('#detail-page').innerHTML.includes('少看这类'));assert(element('#detail-page').innerHTML.includes('data-workspace-export'));
  vm.runInContext('importWorkspaceText(JSON.stringify({format:"guanchao-workspace-v1",watch:["sh000001"],customWatch:["sh600519","usNVDA"],layout:{theme:"night",density:"compact",readerFont:19,sidebarCollapsed:true},questions:[{id:"q-imp",title:"Imported question"}]}))',context);
  assert.deepEqual(JSON.parse(storage.get('current:watch')),['sh000001']);
  assert.deepEqual(JSON.parse(storage.get('current:customWatch')),['sh600519','usNVDA']);
  assert.equal(JSON.parse(storage.get('current:layout')).sidebarCollapsed,true);
  vm.runInContext('toggleSidebar()',context);
  assert.equal(JSON.parse(storage.get('current:layout')).sidebarCollapsed,false);
  assert.equal(JSON.parse(storage.get('current:research'))[0].id,'q-imp');
  if(snapshot.news?.some(n=>n.kind==='flash'&&Date.now()-Date.parse(n.published_at)<36*3600000)){
   context.location.hash='#/overview';vm.runInContext("feedFilter='wire';renderHomeFeed();feedFilter='all';renderHomeFeed()",context);
   assert(element('#home-feed').innerHTML.includes('feed-wire-card'));
  }
  context.location.hash='#/overview';
  vm.runInContext("state.data={...state.data,news:[{id:'syn-h1',title:'合成主新闻一：半导体产业链景气跟踪',kind:'headline',source:'财联社',published_at:new Date().toISOString(),url:'https://www.cls.cn/detail/1'},{id:'syn-h2',title:'合成主新闻二：跨境资金与流动性观察',kind:'headline',source:'第一财经',published_at:new Date().toISOString(),url:'https://www.yicai.com/news/2'},{id:'syn-f1',title:'合成快讯一：主力资金午后回流',kind:'flash',source:'财联社电报',published_at:new Date().toISOString(),url:'https://www.cls.cn/telegraph#1'},...(state.data.news||[])],turnover:{id:'cn_turnover',date:'2026-12-02',previous_date:'2026-12-01',time:'10:50',closed:false,total:923600000000,sh_total:411800000000,sz_total:511800000000,previous_same_time:1060800000000,previous_total:1899600000000,delta:-137200000000,delta_pct:-12.93},market_breadth:{up_count:3335,down_count:1704,flat_count:184,limit_up_count:46,limit_down_count:16,median_change_pct:0.63},southbound:{date:'2026-12-14',net_inflow_yuan:3756000000,net_inflow_yi:37.56,realtime:true},margin:{date:'2026-12-11',total_yuan:2226760000000,delta_yuan:-9417000000},etf_momentum:[{rank:1,id:'sh588200',code:'588200',name:'科创芯片ETF',cross_border:false,price:0.903,change_pct:-1.1,return_20d_pct:10.8,ma20:0.887,above_ma20:true,iopv:0.904,iopv_premium_pct:-0.12,asof:'2026-12-14'},{rank:2,id:'sh515180',code:'515180',name:'红利ETF',cross_border:false,price:1.391,change_pct:1.61,return_20d_pct:0.58,ma20:1.363,above_ma20:true,iopv:1.392,iopv_premium_pct:-0.09},{rank:3,id:'sz159915',code:'159915',name:'创业板ETF',cross_border:false,price:2.343,change_pct:0.21,return_20d_pct:0.39,ma20:2.353,above_ma20:false,iopv:2.344,iopv_premium_pct:-0.05},{rank:4,id:'sh518880',code:'518880',name:'黄金ETF',cross_border:false,price:7.569,change_pct:1.28,return_20d_pct:-3.6,ma20:7.504,above_ma20:true,iopv:7.572,iopv_premium_pct:-0.04},{rank:5,id:'sz159632',code:'159632',name:'纳斯达克ETF',cross_border:true,price:2.299,change_pct:2.04,return_20d_pct:-4.05,ma20:2.34,above_ma20:false,iopv:1.997,iopv_premium_pct:15.11},{rank:6,id:'sz159740',code:'159740',name:'恒生科技ETF',cross_border:true,price:0.446,change_pct:2.06,return_20d_pct:-4.5,ma20:0.437,above_ma20:true,iopv:0.448,iopv_premium_pct:-0.4}]};feedFilter='all';renderHomeFeed()",context);
  assert(element('#home-feed').innerHTML.includes('feed-wire-card'));
  assert(element('#home-feed').innerHTML.includes('沪深两市成交额'));
  assert(element('#home-feed').innerHTML.includes('较昨日同刻'));
  assert(element('#home-feed').innerHTML.includes('9,236 亿'));
  assert(element('#home-feed').innerHTML.includes('1.90 万亿'));
  assert(element('#home-feed').innerHTML.includes('全市场中位数'));
  assert(element('#home-feed').innerHTML.includes('+0.63%'));
  assert(element('#home-feed').innerHTML.includes('南向净流入'));
  assert(element('#home-feed').innerHTML.includes('两融余额'));
  assert(element('#home-feed').innerHTML.includes('核心 ETF 20 日动量排序'));
  assert(element('#home-feed').innerHTML.includes('站上 MA20'));
  assert(element('#home-feed').innerHTML.includes('跌破 MA20'));
  assert(element('#home-feed').innerHTML.includes('溢价 +15.11%'));
  const clear={dataset:{readingClear:'all'}};
  for(const handler of listeners.click||[])handler({button:0,target:{closest:s=>s==='[data-reading-clear]'?clear:null}});
  const reset=JSON.parse(storage.get('current:readingProfile'));assert.equal(reset.reads.length,0);assert.equal(Object.keys(reset.feedback).length,0);assert.equal(reset.learning,false);
  assert.equal(fetchCount,1,'preference and local backup actions must not upload data or fetch analytics');
 }

}
(async()=>{await check(data);await check({generated_at:new Date().toISOString(),markets:[],news:[],calendar:[],sources:[]});console.log('Dashboard initialization, health/topics/calendar routes, reader and empty-data checks passed.');})().catch(e=>{console.error(e);process.exit(1)});

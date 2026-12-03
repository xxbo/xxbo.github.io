const assert=require('node:assert/strict'),L=require('../live-quotes.js');
const now=Date.parse('2026-10-21T07:32:00Z');
function raw(code,stamp='20261021150000',price='3713.03'){const f=Array(35).fill('');f[2]=code.slice(2);f[3]=price;f[30]=stamp;f[31]='-22.34';f[32]='-0.6';return f.join('~');}
function sina(code){const f=Array(32).fill('0');f[2]='3735.37';f[3]='3713.03';f[30]='2026-10-21';f[31]='15:00:00';return f.join(',');}
const q=L.parse(0,'sh000001',raw('sh000001'));
assert.equal(q.quote_at,'2026-10-21T15:00:00+08:00');assert(L.valid(q,null,now));assert(L.fresh(q,now));
assert(!L.valid({...q,price:0},null,now));assert(!L.valid({...q,price:null},null,now));assert(!L.valid({...q,quote_at:'2026-10-22T15:00:00+08:00'},null,now));assert(!L.valid(q,{quote_at:'2026-10-21T15:01:00+08:00'},now));
assert(!L.fresh(L.parse(0,'sh000001',raw('sh000001','20261021132200')),now));
assert(!L.fresh(L.parse(0,'sh000001',raw('sh000001','20261021145600')),now),'after close a 14:56 quote is still incomplete');
assert.equal(L.parse(2,'sh000001',{data:{f57:'000001',f59:2,f43:371303,f169:-2234,f170:-60,f86:Date.parse(q.quote_at)/1000}}).price,3713.03);
assert.throws(()=>L.parse(2,'sh000001',{data:{f57:'399006',f59:2}}));
assert(L.fresh(L.parse(0,'sh000001',raw('sh000001','20261021113000')),Date.parse('2026-10-21T04:15:00Z')),'lunch break accepts the morning close');
assert.equal(L.target(Date.parse('2026-10-24T04:15:00Z')),null,'weekends do not invent a trading session');
(async()=>{
 const calls=[];
 const report=await L.refresh([],now,async(provider,ids)=>{calls.push(provider);return Object.fromEntries(ids.map(id=>[id,provider===0?raw(id,'20261021132200'):sina(id)]));});
 assert.deepEqual(calls,[0,1]);assert.equal(report.freshCount,3);assert(report.rows.every(r=>r.source==='新浪财经'));
 const history=[{date:'2026-10-20',close:3700}],data={generated_at:'2026-10-21T05:22:00Z',markets:[{id:'sh000001',history,history_fetched_at:'yesterday'}],sources:[],news:[{id:'n'}],calendar:[{id:'c'}]};
 const applied=L.apply(data,report);assert.equal(applied.generated_at,data.generated_at);assert.equal(applied.markets[0].history,history);assert.equal(applied.news,data.news);assert.equal(applied.calendar,data.calendar);assert.equal(applied.markets[0].price,3713.03);assert.equal(applied.sources[0].mode,'backup');assert.equal(applied.sources[0].runtime,true);
 const east=await L.refresh([],now,async(provider,ids)=>{if(provider<2)throw Error('offline');return Object.fromEntries(ids.map(id=>[id,{data:{f57:id.slice(2),f59:2,f43:371303,f169:-2234,f170:-60,f86:Date.parse(q.quote_at)/1000}}]));});
 assert.equal(east.freshCount,3);assert(east.rows.every(r=>r.source==='东方财富'));
 const failed=await L.refresh(data.markets,now,async()=>{throw Error('offline')});const kept=L.apply(data,failed);assert.equal(failed.rows.length,0);assert.equal(kept.markets[0],data.markets[0]);
 const old=await L.refresh([],now,async(provider,ids)=>{if(provider>0)throw Error('offline');return Object.fromEntries(ids.map(id=>[id,raw(id,'20261021132200')]));});assert.equal(old.freshCount,0);assert.equal(old.rows.length,3);assert(L.apply(data,old).sources[0].quality.issues.length);
 assert.equal(L.normalizeSymbol('600519'),'sh600519');
 assert.equal(L.normalizeSymbol('510300'),'sh510300');
 assert.equal(L.normalizeSymbol('000858'),'sz000858');
 assert.equal(L.normalizeSymbol('700.HK'),'hk00700');
 assert.equal(L.normalizeSymbol('00700'),'hk00700');
 assert.equal(L.normalizeSymbol('nvda'),'usNVDA');
 assert.equal(L.normalizeSymbol('BRK.B'),'usBRK.B');
 assert.equal(L.normalizeSymbol('***'),null);
 const customSample=Array(35).fill('');customSample[1]='腾讯控股';customSample[2]='00700';customSample[3]='421.80';customSample[30]='2026/10/21 15:00:00';customSample[31]='12.40';customSample[32]='3.03';
 const parsedCustom=L.parseCustom('hk00700',customSample.join('~'));
 assert.equal(parsedCustom.name,'腾讯控股');assert.equal(parsedCustom.region,'港股');assert.equal(parsedCustom.price,421.8);assert.equal(parsedCustom.change_pct,3.03);assert(parsedCustom.custom);
 const wireRows=L.parseWire({data:{fastNewsList:[{code:'20261021001',title:'【测试快讯】央行开展逆回购操作',summary:'摘要内容',showTime:'2026-10-21 15:30:00'}]}},now);
 assert.equal(wireRows.length,1);assert.equal(wireRows[0].id,'em:20261021001');assert.equal(wireRows[0].kind,'flash');assert(wireRows[0].live_wire);
 assert.equal(L.formatAmount(1899564000000),'1.90 万亿');
 assert.equal(L.formatAmount(923617000000),'9,236 亿');
 assert.equal(L.formatAmount(5840000000),'58.4 亿');
 const shTurn={data:{sh000001:{data:[{date:'20261021',data:['0930 3700 10 8000000000','1030 3710 50 420000000000']},{date:'20261020',data:['0930 3690 10 7500000000','1030 3695 45 380000000000','1500 3700 120 820000000000']}]}}};
 const szTurn={data:{sz399001:{data:[{date:'20261021',data:['0930 11000 10 9000000000','1030 11020 60 530000000000']},{date:'20261020',data:['0930 10980 10 8500000000','1030 10990 55 470000000000','1500 11000 140 980000000000']}]}}};
 const parsedTurn=L.parseTurnover(shTurn,szTurn,'腾讯财经直连',now);
 assert.equal(parsedTurn.total,950000000000);assert.equal(parsedTurn.previous_same_time,850000000000);assert.equal(parsedTurn.previous_total,1800000000000);assert.equal(parsedTurn.delta,100000000000);
 const refreshedTurn=await L.refreshTurnover(null,now,async alt=>{if(!alt)throw Error('primary timeout');return {sh:shTurn,sz:szTurn};});
 assert.equal(refreshedTurn.source,'腾讯财经备用通道');
 const wscRows=L.parseWscnHeadlines({data:{items:[
  {resource:{id:3787251,title:'高盛：十年期美债收益率重回5%上方，对AI保持谨慎',content_short:'摘要内容',uri:'https://wallstreetcn.com/articles/3787251',display_time:Math.floor(now/1000)-60,is_priced:false,image:{uri:'http://wpimg-wscn.awtmt.com/a.png'}}},
  {resource:{id:99,title:'Pure English Headline Ignored',uri:'https://wallstreetcn.com/articles/99',display_time:Math.floor(now/1000)-60,is_priced:false}}
 ]}},now);
 assert.equal(wscRows.length,1);assert.equal(wscRows[0].kind,'headline');assert.equal(wscRows[0].category,'科技');assert.equal(wscRows[0].images[0].url,'https://wpimg-wscn.awtmt.com/a.png');
 const sinaRows=L.parseSinaHeadlines({result:{data:[
  {docid:'comos:123',title:'央行公开市场开展逆回购操作维护流动性充裕',intro:'财经摘要',media_name:'央视财经',url:'http://finance.sina.cn/a.html',ctime:String(Math.floor(now/1000)-120),images:[{u:'http://n.sinaimg.cn/b.jpg'}]},
  {docid:'comos:en',title:'Global English Market Wrap',media_name:'Sina',url:'https://finance.sina.cn/b.html',ctime:String(Math.floor(now/1000)-120)}
 ]}},'金融',now);
 assert.equal(sinaRows.length,1);assert.equal(sinaRows[0].kind,'headline');assert.equal(sinaRows[0].source,'央视财经');assert.equal(sinaRows[0].url,'https://finance.sina.cn/a.html');assert.equal(sinaRows[0].images[0].url,'https://n.sinaimg.cn/b.jpg');
 console.log('Live quotes passed: stale primary failover, all three sources, custom stock/ETF quotes, live headlines/wire parsers, market turnover and unchanged news/history.');
})().catch(e=>{console.error(e);process.exit(1)});

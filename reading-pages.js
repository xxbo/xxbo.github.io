'use strict';
let readingProfile,readingNewsReasons=new Map();
function readingStore(){if(!readingProfile)readingProfile=Reading.clean(safeLoad('current:readingProfile',{}));return readingProfile;}
function readingSave(){persist('readingProfile',readingProfile);}
function readingAliases(){return Object.fromEntries((state.data.events||[]).flatMap(e=>(e.aliases||[]).map(a=>[a,e.id])));}
function readingItem(n){const e=Brief.eventFor(state.data,n);return {id:n.id,key:e?.id||n.event_id||n.id,category:n.category,source:n.source||'',topics:Topics.definitions.filter(t=>Topics.match(n,t).matched).map(t=>t.id),published_at:n.published_at,last_activity:e?.last_activity,read:!!state.read[n.id]};}
function readingOptions(){eventStorage();return {aliases:readingAliases(),topicNames:Object.fromEntries(Topics.definitions.map(t=>[t.id,t.name])),saved:Object.values(state.saved).map(readingItem),followedTopics:state.followedTopics.length<Topics.definitions.length?state.followedTopics:[],followedEvents:Object.values(eventFollows).map(e=>({...readingItem(Brief.representative(state.data,e)||e.articles[0]),key:e.id})),eventSeen};}
function readingOpen(n){if(!n?.id)return;readingProfile=Reading.record(readingStore(),readingItem(n),Date.now(),readingAliases());readingSave();}
function readingFeedbackValue(n){const item=readingItem(n),aliases=readingAliases();return Object.entries(readingStore().feedback).filter(([key])=>(aliases[key]||key)===item.key).sort((a,b)=>b[1].at.localeCompare(a[1].at))[0]?.[1].value||0;}
function readingFeedbackMarkup(n){const value=readingFeedbackValue(n);return `<section class="reading-feedback" aria-label="推荐反馈"><span>这类内容对你有用吗？</span><button class="outline-button" data-reading-action="1" data-reading-article="${esc(n.id)}" aria-pressed="${value===1}">多看这类</button><button class="outline-button" data-reading-action="-1" data-reading-article="${esc(n.id)}" aria-pressed="${value===-1}">少看这类</button><button class="text-button" data-reading-action="0" data-reading-article="${esc(n.id)}">撤回反馈</button><small>按匹配主线调整；没有匹配主线时按新闻分类调整。仅影响为你挑选和个性排序。</small></section>`;}
function readingReasonText(reason){return reason;}
function renderReadingHome(){
 const host=$('#personal-reading');if(!host)return;const p=readingStore(),options=readingOptions(),publicEvents=Brief.selectEvents(state.data),publicIds=new Set(publicEvents.map(e=>e.id)),publicArticleIds=new Set(state.homeEditorialIds||publicEvents.flatMap(e=>e.articles.map(a=>a.id)));
 const articles=(state.data.news||[]).filter(n=>n.kind==='headline'&&!publicArticleIds.has(n.id)&&!publicIds.has(readingItem(n).key)),byId=new Map(articles.map(n=>[n.id,n]));
 const picked=Reading.select(articles.map(readingItem),p,options),seenCount=new Set(p.reads.map(r=>options.aliases[r.key]||r.key)).size;
 state.homeReadingIds=picked.flatMap(r=>Brief.eventFor(state.data,byId.get(r.item.id))?.articles.map(a=>a.id)||[r.item.id]);state.homePickedIds=[...publicArticleIds,...state.homeReadingIds,...(state.homeTopicIds||[])];
 host.innerHTML=`<div class="section-heading"><h2>为你挑选</h2><a href="#/preferences">阅读偏好 →</a></div><p class="home-section-caption">${seenCount?`近 90 天记录了 ${seenCount} 个事件的打开行为，点开只是弱信号；收藏、追踪与手动反馈更有分量。`:'暂无近期阅读记录。'}${p.learning?'':' 自动学习已暂停。'}公共要闻仍保留原来的选择规则。</p><div class="reading-sort" role="group" aria-label="阅读排序"><button class="outline-button" data-reading-sort="personal" aria-pressed="${p.sort==='personal'}">结合我的偏好</button><button class="outline-button" data-reading-sort="time" aria-pressed="${p.sort==='time'}">按时间看</button><a href="#/news/全部">浏览完整新闻 →</a></div><div class="reading-grid">${picked.map(r=>{const n=byId.get(r.item.id);return `<article class="reading-card"><div class="reading-reason">${esc(readingReasonText(r.reason))}</div><div class="news-meta"><span>${esc(n.category)} · ${esc(n.source)}</span><time>${esc(fmt(n.published_at))}</time></div><h3><a href="${articleRoute(n)}">${esc(n.title)}</a></h3><p>${esc((n.summary||'当前来源未提供摘要，可浮窗查看报道信息。').slice(0,170))}</p><details class="reading-card-controls"><summary>推荐依据与偏好</summary><p>${esc(readingReasonText(r.reason))}</p>${readingFeedbackMarkup(n)}</details></article>`;}).join('')||'<p class="paper empty">当前没有额外的近三天媒体报道可选。公共要闻与完整新闻列表仍可阅读。</p>'}</div><p class="brief-method-note">每个事件选一篇、同来源最多两篇；留出位置补充其他主题。近期打开行为的影响按 14 天半衰期减弱，最多保留 90 天。排序只在当前浏览器计算，不上传阅读偏好。</p>`;
}
function readingSortNews(rows){readingNewsReasons=new Map();if(readingStore().sort==='time')return [...rows].sort((a,b)=>(Date.parse(b.published_at)||0)-(Date.parse(a.published_at)||0));const lookup=new Map(rows.map(n=>[n.id,n])),ranked=Reading.ranked(rows.map(readingItem),readingStore(),readingOptions());readingNewsReasons=new Map(ranked.map(r=>[r.item.id,r.reason]));return ranked.map(r=>lookup.get(r.item.id));}
function readingNewsReason(n){if(readingStore().sort!=='personal'||state.view==='saved')return '';return `<small class="reading-inline-reason">排序依据：${esc(readingReasonText(readingNewsReasons.get(n.id)||'近期发布'))}</small>`;}

function readingUpdated(){renderReadingHome();renderTopicsHome();if(state.loaded)renderNews();}
function readingPreferenceControl(key,label){const value=readingStore().manual[key]||0;return `<label class="reading-pref-row"><span>${esc(label)}</span><select data-reading-pref="${esc(key)}" aria-label="${esc(label)}的推荐偏好">${[[-1,'少看'],[0,'自然推荐'],[1,'多看']].map(([v,l])=>`<option value="${v}" ${value===v?'selected':''}>${l}</option>`).join('')}</select></label>`;}
function preferencesPage(){
 const p=readingStore(),model=Reading.affinity(p,readingOptions()),top=[...model.learned].filter(([k,v])=>!k.startsWith('source:')&&v>.1).sort((a,b)=>b[1]-a[1]).slice(0,5),sources=[...new Set([...(state.data.news||[]).map(n=>n.source),...Object.keys(p.manual).filter(k=>k.startsWith('source:')).map(k=>k.slice(7))])].filter(Boolean).sort();
 document.title='阅读偏好 · 观潮';return detailShell([{label:'阅读偏好'}],`<article class="paper reading-preferences"><div class="eyebrow">YOUR READING PREFERENCES</div><h1>阅读偏好</h1><p>点开只计为弱信号，不代表已经读完或认同文章观点。不会记录停留时长、滚动轨迹或笔记内容；不会据此推断你的政治立场、持仓或风险偏好。</p><div class="reading-settings"><label><input type="checkbox" id="reading-learning" ${p.learning?'checked':''}> 从今后的打开行为中自动学习</label><p>关闭后不再新增打开记录；已有记录、收藏、追踪和手动偏好仍可参与排序。</p><div class="reading-sort">${[['personal','结合我的偏好'],['time','按时间看']].map(([v,l])=>`<button class="outline-button" data-reading-sort="${v}" aria-pressed="${p.sort===v}">${l}</button>`).join('')}</div></div><section><h2>目前观察到的阅读倾向</h2><p>${top.length?top.map(([key])=>esc(key.startsWith('topic:')?Topics.byId(key.slice(6))?.name||key:key.slice(9))).join('、'):'还没有足够的近期打开记录，先使用你的主动选择。'}</p><small>只反映最近的打开行为，最多 90 天、400 条；同一事件在北京时间同一天只计一次。收藏和追踪直接读取当前列表，取消后不再提供该项加权。</small></section><section><h2>手动偏好</h2><div class="reading-pref-grid"><div><h3>新闻分类</h3>${Reading.categoryKeys.map(c=>readingPreferenceControl('category:'+c,c)).join('')}</div><div><h3>关注主线</h3>${Topics.definitions.map(t=>readingPreferenceControl('topic:'+t.id,t.name)).join('')}</div></div><details><summary>按来源调整推荐</summary>${sources.map(s=>readingPreferenceControl('source:'+s,s)).join('')}</details><p>“少看”降低个性排序权重，不会屏蔽公共要闻或删除新闻；推荐中始终保留不同主题和来源的空间。</p></section><section><h2>最近的手动反馈</h2>${Object.entries(p.feedback).sort((a,b)=>b[1].at.localeCompare(a[1].at)).slice(0,20).map(([key,f])=>{const n=newsById(f.articleId);return `<div class="reading-feedback-log"><span>${n?`<a href="${articleRoute(n)}">${esc(n.title)}</a>`:'已离开当前快照的报道'}<small>${esc(fmt(f.at))} · ${f.value>0?'多看这类':'少看这类'}</small></span><button class="text-button" data-reading-undo="${esc(key)}">撤销</button></div>`;}).join('')||'<p>尚未留下手动反馈。</p>'}</section><section class="reading-data-controls"><h2>本机工作台备份与数据管理</h2><p>自选观察、收藏、个人笔记、关注主线、事件追踪、阅读偏好与研究桌均仅保存在当前浏览器，不跨设备上传。换机或清理缓存前可导出完整 JSON 备份，随时在本地恢复。</p><div class="reader-actions"><button class="solid-button" data-workspace-export>导出本机全量备份</button><button class="outline-button" data-workspace-import-trigger>导入本机备份</button><input type="file" id="workspace-import-input" accept="application/json,.json" hidden><button class="outline-button" data-reading-clear="history">清除自动学习记录</button><button class="outline-button" data-reading-clear="all">重置阅读偏好与反馈</button></div><div id="reading-reset-status" role="status"></div><details><summary>查看推荐规则</summary><p>新鲜度与本机兴趣权重共同排序；打开行为较弱，手动多看／少看、收藏和事件追踪更强。打开兴趣加权设有上限，重复打开不会无限叠加；14 天半衰期、90 天过期，反馈按 30 天半衰期减弱。首页推荐最多六篇，单来源最多两篇、事件去重，并优先用末尾两个位置补充其他分类。内容不足时可能少于六篇。</p><p>偏好影响“为你挑选”和新闻列表中的个性排序；市场报价、技术结论、经济日历与公共要闻选择不因阅读偏好改变。按时间模式仍保留首页的事件去重和来源多样性，完整新闻列表按发布时间显示。</p></details></section></article>`);
}
function exportWorkspacePayload(){
 if(typeof eventStorage==='function')eventStorage();
 return {
  format:'guanchao-workspace-v1',
  exported_at:new Date().toISOString(),
  watch:state.watch||[],
  customWatch:state.customWatch||[],
  followedTopics:state.followedTopics||[],
  saved:state.saved||{},
  read:state.read||{},
  notes:typeof notes!=='undefined'?notes:{},
  eventFollows:typeof eventFollows!=='undefined'&&eventFollows?eventFollows:{},
  eventSeen:typeof eventSeen!=='undefined'&&eventSeen?eventSeen:{},
  readingProfile:readingStore(),
  layout:typeof layoutSettings==='function'?layoutSettings():{},
  deskPreferences:typeof deskPrefs==='function'?deskPrefs():{},
  research:typeof researchStore==='function'?researchStore():[]
 };
}
function importWorkspaceText(rawText){
 const cleaned=Desk.cleanWorkspaceBackup(JSON.parse(rawText),{readingClean:r=>Reading.clean(r),topicValid:id=>!!Topics.byId(id)});
 const keys=Object.keys(cleaned);
 if(cleaned.watch){state.watch=cleaned.watch;persist('watch',state.watch);}
 if(cleaned.customWatch){state.customWatch=cleaned.customWatch;persist('customWatch',state.customWatch);if(typeof refreshCustomWatch==='function')refreshCustomWatch();}
 if(cleaned.followedTopics?.length){state.followedTopics=cleaned.followedTopics;persist('followedTopics',state.followedTopics);}
 if(cleaned.saved){state.saved={...state.saved,...cleaned.saved};persist('saved',state.saved);}
 if(cleaned.read){state.read={...state.read,...cleaned.read};persist('read',state.read);}
 if(cleaned.notes&&typeof notes!=='undefined'){Object.assign(notes,cleaned.notes);persist('notes',notes);}
 if(cleaned.eventFollows){if(typeof eventStorage==='function')eventStorage();Object.assign(eventFollows,cleaned.eventFollows);persist('eventFollows',eventFollows);}
 if(cleaned.eventSeen){if(typeof eventStorage==='function')eventStorage();Object.assign(eventSeen,cleaned.eventSeen);persist('eventSeen',eventSeen);}
 if(cleaned.readingProfile){readingProfile=cleaned.readingProfile;readingSave();}
 if(cleaned.layout&&typeof layoutSettings==='function'){Object.assign(layoutSettings(),cleaned.layout);persist('layout',layoutSettings());}
 if(cleaned.deskPreferences&&typeof deskPrefs==='function'){Object.assign(deskPrefs(),cleaned.deskPreferences);persist('deskPreferences',deskPrefs());}
 if(cleaned.research&&typeof researchStore==='function'){const merged=Desk.mergeResearch(researchStore(),cleaned.research);researchItems=merged.items;researchSave();}
 if(typeof applyLayout==='function')applyLayout();
 if(typeof syncSavedCount==='function')syncSavedCount();
 readingUpdated();if(typeof renderHomeOverview==='function')renderHomeOverview();
 if(typeof renderRoute==='function')renderRoute(false);
 const msg=`已恢复本机备份（涵盖 ${keys.length} 类本地数据），全程仅在当前浏览器处理`;
 const status=$('#reading-reset-status');if(status)status.textContent=msg;
 toast(msg);return cleaned;
}
document.addEventListener('click',e=>{
 const action=e.target.closest('[data-reading-action]');if(action){const n=newsById(action.dataset.readingArticle);if(!n)return;const item=readingItem(n),p=readingStore(),aliases=readingAliases();for(const k of Object.keys(p.feedback))if((aliases[k]||k)===item.key)delete p.feedback[k];readingProfile=Reading.feedback(p,item,Number(action.dataset.readingAction));readingSave();const inDialog=!!e.target.closest('#reader-dialog');readingUpdated();document.querySelectorAll('[data-reading-action]').forEach(b=>{if(b.dataset.readingArticle===n.id&&b.dataset.readingAction!=='0')b.setAttribute('aria-pressed',String(Number(b.dataset.readingAction)===readingFeedbackValue(n)));});toast(Number(action.dataset.readingAction)===-1?'已减少这类推荐；可在阅读偏好中撤销':'阅读反馈已更新');if(!inDialog)$('#personal-reading')?.focus({preventScroll:true});}
 const sort=e.target.closest('[data-reading-sort]');if(sort){readingStore().sort=sort.dataset.readingSort==='time'?'time':'personal';readingSave();readingUpdated();if(location.hash==='#/preferences')renderRoute(false);}
 const undo=e.target.closest('[data-reading-undo]');if(undo){delete readingStore().feedback[undo.dataset.readingUndo];readingSave();readingUpdated();renderRoute(false);}
 const clear=e.target.closest('[data-reading-clear]');if(clear){const old=readingStore();readingProfile=Reading.clean(clear.dataset.readingClear==='all'?{learning:old.learning,sort:old.sort}:{...old,reads:[]});readingSave();readingUpdated();renderRoute(false);$('#reading-reset-status').textContent=clear.dataset.readingClear==='all'?'已重置阅读偏好、反馈与自动记录。收藏和追踪仍保留。':'已清除自动学习记录。';}
 if(e.target.closest('[data-workspace-export]')){const blob=new Blob([JSON.stringify(exportWorkspacePayload(),null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='guanchao-workspace-'+Desk.day(new Date().toISOString())+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('本机全量工作台备份已导出');}
 if(e.target.closest('[data-workspace-import-trigger]'))document.getElementById('workspace-import-input')?.click();
});
document.addEventListener('change',async e=>{
 if(e.target.id==='reading-learning'){readingStore().learning=!!e.target.checked;readingSave();readingUpdated();}
 if(e.target.matches('[data-reading-pref]')){const key=e.target.dataset.readingPref,value=Number(e.target.value);if(!/^(topic|category|source):/.test(key)||![-1,0,1].includes(value))return;if(value)readingStore().manual[key]=value;else delete readingStore().manual[key];readingSave();readingUpdated();}
 if(e.target.id==='workspace-import-input'){
  const file=e.target.files?.[0];if(!file)return;
  try{if(file.size>10*1024*1024)throw new Error('备份文件超过 10 MB 上限');importWorkspaceText(await file.text());}
  catch(err){const msg='导入失败：'+(err?.message||'文件不是有效的观潮备份');const status=$('#reading-reset-status');if(status)status.textContent=msg;toast(msg);}
  finally{e.target.value='';}
 }
});

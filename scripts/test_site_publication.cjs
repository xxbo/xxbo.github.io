/* News-only artifact selection, provenance and legacy game URL compatibility. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {DASHBOARD,buildCoreSnapshot,stageDashboard,assemble}=require('./site_artifacts.cjs'),{select}=require('./select_publication.cjs');
const SHA=c=>c.repeat(40),context={repo:{owner:'xxbo',repo:'xxbo.github.io'}};
const run=(id,c,date,extra={})=>({id,head_sha:SHA(c),created_at:date,conclusion:'success',head_branch:'main',head_repository:{full_name:'xxbo/xxbo.github.io'},event:'push',...extra});
function api(runs,artifact={name:'dashboard-public',expired:false}){return {rest:{actions:{listWorkflowRuns:async args=>{assert.equal(args.workflow_id,'refresh-dashboard.yml');return{data:{workflow_runs:runs}};},listWorkflowRunArtifacts:async()=>({data:{artifacts:artifact?[artifact]:[]}})}}};}
(async()=>{
 await assert.rejects(select({github:api([]),context,wait:async()=>{}}),/No successful/);
 const valid=run(2,'b','2026-11-10'),older=run(1,'a','2026-11-09');
 const untrusted=run(9,'c','2026-11-11',{head_repository:{full_name:'someone/else'}});
 assert.deepEqual(await select({github:api([older,untrusted,valid]),context,wait:async()=>{}}),{dashboard_sha:SHA('b'),dashboard_run_id:'2'});
 // Simulate GitHub Actions listWorkflowRuns index lag right after workflow_run completion
 assert.deepEqual(await select({github:api([older]),context:{...context,eventName:'workflow_run',payload:{workflow_run:valid}},wait:async()=>{}}),{dashboard_sha:SHA('b'),dashboard_run_id:'2'});
 await assert.rejects(select({github:api([valid],null),context,wait:async()=>{}}),/missing or expired/);
 await assert.rejects(select({github:api([valid],{name:'dashboard-public',expired:true}),context,wait:async()=>{}}),/missing or expired/);
 const realFull=JSON.parse(fs.readFileSync('data/dashboard.json','utf8')),coreSnap=buildCoreSnapshot(realFull);
 assert.equal(coreSnap.core_only,true);
 assert(JSON.stringify(coreSnap).length<JSON.stringify(realFull).length*0.2,'core snapshot must be >80% smaller than full snapshot');
 assert(coreSnap.news.every(n=>!('reader_text' in n)&&(n.images?.length||0)<=1));
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'news-only-'));
 try{
  const source=path.join(temp,'source'),snapshot=path.join(temp,'snapshot'),target=path.join(temp,'site'),meta={kind:'dashboard',schemaVersion:2,source:SHA('b'),runId:'2'};
  for(const file of DASHBOARD){fs.mkdirSync(path.dirname(path.join(source,file)),{recursive:true});fs.writeFileSync(path.join(source,file),file==='data/dashboard.json'?JSON.stringify({generated_at:'2026-11-10T00:00:00Z',markets:[],news:[{id:'n1',title:'T',kind:'headline',reader_text:'long body'}],events:[],calendar:[],sources:[]}):file);}
  // Exercise the real self-contained metro page through both publication stages.
  const metro=fs.readFileSync('metro/index.html');
  const scriptTags=[...metro.toString('utf8').matchAll(/<script>([\s\S]*?)<\/script>/gi)];
  assert(scriptTags.length>0,'Metro page must include its interactive script');
  for(const [,code] of scriptTags)new vm.Script(code,{filename:'metro/index.html'});
  fs.writeFileSync(path.join(source,'metro/index.html'),metro);
  stageDashboard(source,snapshot,meta);assemble(snapshot,target,{dashboard:{sha:SHA('b'),runId:'2'}});
  assert.equal(fs.readFileSync(path.join(target,'rail/index.html'),'utf8'),'rail/index.html');
  assert.deepEqual(fs.readFileSync(path.join(target,'metro/index.html')),metro);
  const assembledCore=JSON.parse(fs.readFileSync(path.join(target,'data/dashboard-core.json'),'utf8'));
  assert.equal(assembledCore.core_only,true);assert(!('reader_text' in assembledCore.news[0]));
  for(const aiRel of ['llms.txt','llms-full.txt','openapi.json','api/v1/index.json','api/v1/brief.json','api/v1/pulse.json','api/v1/turnover.json','api/v1/markets.json','api/v1/news.json','api/v1/events.json','api/v1/calendar.json']){
   assert(fs.existsSync(path.join(target,aiRel)),`expected assembled site to contain ${aiRel}`);
  }
  assert.equal(JSON.parse(fs.readFileSync(path.join(target,'openapi.json'),'utf8')).openapi,'3.1.0');
  assert(!fs.existsSync(path.join(target,'rail/ui.js')));assert(!fs.existsSync(path.join(target,'rust')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(target,'deployment.json'))).game.repository,'xxbo/rail-city');
  assert.throws(()=>assemble(snapshot,target,{dashboard:{sha:SHA('b'),runId:'2'}}),/empty/);
  assert.throws(()=>assemble(snapshot,path.join(temp,'wrong'),{dashboard:{sha:SHA('c'),runId:'2'}}),/provenance/);
  fs.writeFileSync(path.join(snapshot,'component.json'),JSON.stringify({...meta,schemaVersion:1}));assert.throws(()=>assemble(snapshot,path.join(temp,'old'),{dashboard:{sha:SHA('b'),runId:'2'}}),/provenance/);
  fs.writeFileSync(path.join(snapshot,'component.json'),JSON.stringify(meta));fs.unlinkSync(path.join(snapshot,'rail/index.html'));fs.symlinkSync(path.join(source,'index.html'),path.join(snapshot,'rail/index.html'));
  assert.throws(()=>assemble(snapshot,path.join(temp,'unsafe'),{dashboard:{sha:SHA('b'),runId:'2'}}),/regular file/);
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
 const bridge=fs.readFileSync('rail/index.html','utf8'),script=bridge.match(/<script>([\s\S]*?)<\/script>/)[1];
 for(const old of ['https://xxbo.github.io/rail/','https://xxbo.github.io/rail/index.html?map=gba#route']){
  const url=new URL(old);let next;vm.runInNewContext(script,{URL,location:{href:old,search:url.search,hash:url.hash,replace:v=>{next=new URL(v);}}});assert.equal(next.origin,url.origin);assert.equal(next.pathname,'/rail-city/');assert.equal(next.search,url.search);assert.equal(next.hash,url.hash);
 }
 const news=fs.readFileSync('.github/workflows/refresh-dashboard.yml','utf8'),publish=fs.readFileSync('.github/workflows/publish-site.yml','utf8');
 assert(!fs.existsSync('.github/workflows/rail-game.yml'));assert(!fs.existsSync('rust'));assert.deepEqual(fs.readdirSync('rail'),['index.html']);
 assert(!news.includes('rustup')&&!news.includes('run_rail_tests'));assert(!publish.includes('game_sha')&&!publish.includes('Update rail game'));assert(publish.includes("workflows: ['Refresh dashboard']"));
 assert(publish.includes('prepare:')&&publish.includes('deploy:')&&publish.includes('needs: prepare'),'Pages upload and deploy must run in separate jobs to avoid artifact list race');
 assert(!news.includes("node-version: '20'")&&!publish.includes("node-version: '20'")&&!publish.includes('deploy-pages@v4')&&!publish.includes('upload-pages-artifact@v3'));
 assert(news.includes('ref: main')&&news.includes('dashboard.latest.json')&&!news.includes('git pull --rebase'),'refresh workflow must checkout latest main and avoid single-line dashboard.json rebase conflicts');
 console.log('News-only publication: trusted latest dashboard, required v2 provenance, dual-job Pages deploy, missing/expired artifact rejection, no game dependency and same-origin query/hash redirect passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});

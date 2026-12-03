/* News publication uses only this repository's latest trusted successful dashboard artifact. */
function trusted(run,repository){return !!run&&run.conclusion==='success'&&run.head_branch==='main'&&run.head_repository?.full_name===repository&&/^[a-f0-9]{40}$/.test(run.head_sha)&&['push','schedule','workflow_dispatch'].includes(run.event);}
async function select({github,context,wait=ms=>new Promise(r=>setTimeout(r,ms))}){
 const repo=context.repo,repository=repo.owner+'/'+repo.repo;
 const {data}=await github.rest.actions.listWorkflowRuns({...repo,workflow_id:'refresh-dashboard.yml',branch:'main',status:'success',per_page:30});
 const triggered=context.eventName==='workflow_run'&&context.payload?.workflow_run?[context.payload.workflow_run]:[];
 const seen=new Set(),candidates=[];
 for(const r of [...triggered,...(data.workflow_runs||[])]){if(r&&!seen.has(r.id)){seen.add(r.id);candidates.push(r);}}
 const news=candidates.filter(r=>trusted(r,repository)).sort((a,b)=>Date.parse(b.created_at||0)-Date.parse(a.created_at||0)||b.id-a.id)[0];
 if(!news)throw Error('No successful dashboard snapshot; run Refresh dashboard first');
 let artifact=null;
 for(let attempt=0;attempt<3;attempt++){
  const result=await github.rest.actions.listWorkflowRunArtifacts({...repo,run_id:news.id,per_page:100});
  artifact=(result.data.artifacts||[]).find(a=>a.name==='dashboard-public');
  if(artifact||attempt===2)break;
  await wait(1500);
 }
 if(!artifact||artifact.expired)throw Error('Latest dashboard artifact missing or expired; run Refresh dashboard first');
 return {dashboard_sha:news.head_sha,dashboard_run_id:String(news.id)};
}
module.exports={trusted,select};

'use strict';
const commerceSession=()=>{const token=secret,g=adminSessionGeneration;return ()=>!!token&&token===secret&&g===adminSessionGeneration};
const commerceGuard=c=>{if(!c())throw Error('Session changed; saved job can be resumed after sign-in')};
window.loadCommerce=async()=>{const c=commerceSession();let data=await api('commerce');if(!c())return;let p=data.policy,f=$('#purchase-policy');f.elements.enabled.checked=!!p.enabled;f.elements.order.value=p.order_cap_cents/100;f.elements.daily.value=p.daily_cap_cents/100;$('#source-budget').textContent=`$${(data.budget_cents/100).toFixed(2)} / $4.00 reserved for sourcing this UTC month by Atlas. ${Number.isFinite(data.verification_reserved_cents)?'Combined $'+((data.budget_cents+data.verification_reserved_cents)/100).toFixed(2)+' / $4.50. ':''}${data.token_configured?'Server token configured.':'Enter your Apify token to start or resume a job.'}`;$('#auto-source').elements.key.required=!data.token_configured;await smartHistory(c);if(!c())return;await loadVariety(c).catch(()=>{});if(!c())return;$('#purchase-log').innerHTML=data.intents.map(x=>`<article>${esc(x.order_id)} · ${usd(x.simulated_cents)} · ${esc(x.created_at)} · Simulation only</article>`).join('')||'<p>No purchase simulations recorded.</p>';};
window.clearCommerce=()=>{smartBusy=false;$('#auto-source').elements.key.readOnly=false;for(const b of [...$('#auto-source').querySelectorAll('button'),$('#smart-resume'),$('#smart-resolve')])b.disabled=false;$('#auto-source').reset();$('#purchase-policy').reset();$('#auto-status').textContent='';$('#auto-results').replaceChildren();$('#purchase-log').replaceChildren();$('#source-budget').textContent='';$('#smart-history').textContent='';resetProbe();if($('#variety-status'))$('#variety-status').textContent='';if($('#variety-report'))$('#variety-report').replaceChildren();};
let smartBusy=false;
const activeStates=['starting','running','ready','busy','start_unknown'];
async function smartHistory(c=commerceSession()){commerceGuard(c);let jobs=await api('smart/jobs');commerceGuard(c);$('#smart-history').textContent=jobs.length?jobs.slice(0,3).map(x=>`${x.kind}: ${x.state} · ${x.cursor}/${x.total} · ${x.run_id||'no run ID'}`).join(' | '):'No saved sourcing jobs.';return jobs}
function smartShow(r,prefix=''){$('#auto-status').textContent=prefix+`${r.kind}: ${r.state} · ${r.cursor||0}/${r.total||0} processed. ${r.error||''}`;$('#auto-results').innerHTML=(r.results||[]).map(x=>`<article><b>${esc(x.asin||'No ASIN')}</b> · ${esc(x.status)} ${x.bought_in_past_month?`· ${esc(x.bought_in_past_month.toLocaleString())}+ reported bought in past month`:''} ${x.enrichment?`· ${esc(x.enrichment)}`:''} ${x.images?`· ${x.images} photos · ${x.variants} variants`:''}</article>`).join('')}
async function smartPoll(r,key,prefix='',c=commerceSession()){commerceGuard(c);smartShow(r,prefix);for(let i=0;i<350&&['running','ready','busy'].includes(r.state)&&c();i++){await new Promise(done=>setTimeout(done,r.state==='running'||r.state==='busy'?2500:400));commerceGuard(c);r=await api('smart/step',{id:r.id,key});commerceGuard(c);smartShow(r,prefix)}return r}
async function enrichRanked(discovery,key,base,c){commerceGuard(c);
 const selected=discovery.results.filter(x=>['published_request_only','refreshed'].includes(x.status)),unique=[...new Set(selected.map(x=>x.asin))].slice(0,100);
 const summary=`Discovery: ${selected.filter(x=>x.status==='published_request_only').length} published, ${selected.filter(x=>x.status==='refreshed').length} refreshed. `;
 let details=new Map(),batches=Math.ceil(unique.length/10),processed=0;
 for(let i=0;i<batches&&c();i++){
  const prefix=summary+`Enrichment batch ${i+1}/${batches}. `;
  commerceGuard(c);let r=await smartPoll(await api('smart/start',{...base,kind:'enrichment',asins:unique.slice(i*10,(i+1)*10)}),key,prefix,c);
  if(!['done','empty'].includes(r.state))return;
  (r.results||[]).forEach(x=>details.set(x.asin,x));processed++;
 }
 if(!c())return;
 const result=discovery.results.map(x=>{let d=details.get(x.asin);return d?{...x,enrichment:d.status,images:d.images,variants:d.variants}:x});
 smartShow({...discovery,results:result},summary+`Enrichment: ${[...details.values()].filter(x=>x.status==='enriched').length} updated, ${processed}/${batches} batches checked. `);
}
async function smartAction(fn){if(smartBusy||!secret)return;const c=commerceSession();smartBusy=true;let f=$('#auto-source'),buttons=[...f.querySelectorAll('button'),$('#smart-resume'),$('#smart-resolve')];buttons.forEach(x=>x.disabled=true);try{await fn(f,c);if(c()){await refresh();if(c())await smartHistory(c)}}catch(e){if(c()){$('#auto-status').textContent=e.message+' — resume saved job if applicable.';await smartHistory(c).catch(()=>{})}}finally{if(c()){f.elements.key.value='';buttons.forEach(x=>x.disabled=false);smartBusy=false}}}
$('#auto-source').onsubmit=async e=>{e.preventDefault();const kind=e.submitter?.value||'discovery';await smartAction(async (f,c)=>{let d=new FormData(f),key=d.get('key'),base={key,authorized:d.get('authorized')==='on',free_only:d.get('free')==='on',category:d.get('category')};let r=await smartPoll(await api('smart/start',{...base,kind}),key,'',c);if(c()&&kind==='discovery'&&r.state==='done'&&d.get('enrich')==='on')await enrichRanked(r,key,base,c); });};
$('#smart-resume').onclick=()=>smartAction(async (f,c)=>{let r=(await smartHistory(c)).find(x=>activeStates.includes(x.state));if(!r)throw Error('No active job to resume');await smartPoll(r,f.elements.key.value,'',c)});
$('#smart-resolve').onclick=()=>smartAction(async (f,c)=>{let r=(await smartHistory(c)).find(x=>['starting','start_unknown'].includes(x.state));if(!r)throw Error('No uncertain start');if(!confirm('Have you checked Apify Runs for the matching actor and start time? Do not resolve without checking.'))return;let id=prompt('Enter matching Apify run ID, or leave blank ONLY if no matching run exists. Cancel to stop.');if(id===null)return;commerceGuard(c);let x=await api('smart/resolve',{id:r.id,run_id:id.trim(),key:f.elements.key.value,checked:true});await smartPoll(x,f.elements.key.value,'',c)});
$('#purchase-policy').onsubmit=async e=>{e.preventDefault();let d=new FormData(e.target);await act(()=>api('commerce/policy',{enabled:d.get('enabled')==='on',order_cap_cents:cents(d.get('order')),daily_cap_cents:cents(d.get('daily'))}))};
window.simulatePurchase=async(e,i)=>{e.preventDefault();let r=rows[i],d=new FormData(e.target);await act(async()=>{await api('commerce/simulate',{id:r.id,version:r.version,supplier_cents:cents(d.get('supplier')),rechecked:d.get('rechecked')==='on'});$('#purchase-result').textContent='Simulation recorded; no Amazon order or charge was made.'})};

function resetProbe(){const out=$('#probe-status');out.dataset.state='';out.textContent='Tests the connection only. No scraper run or product charges.'}
$('#auto-source').elements.key.addEventListener('input',resetProbe);
$('#smart-probe').onclick=async()=>{
  if(smartBusy||!secret)return;
  const f=$('#auto-source'),out=$('#probe-status'),key=f.elements.key.value,c=commerceSession();
  const buttons=[...new Set([...f.querySelectorAll('button'),$('#smart-resume'),$('#smart-resolve')])];
  smartBusy=true; f.elements.key.readOnly=true; buttons.forEach(x=>x.disabled=true);
  out.dataset.state='';out.textContent='Testing Apify connection…';
  try{
    const r=await api('smart/probe',{key});
    if(c()){out.dataset.state='ok';out.textContent=r.message||'Apify connection successful. No scraper run started.'}
  }catch(e){
    if(c()){out.dataset.state='error';out.textContent=e.message}
  }finally{if(c()){f.elements.key.readOnly=false;buttons.forEach(x=>x.disabled=false);smartBusy=false}}
};


async function loadVariety(c=commerceSession()){
 const status=$('#variety-status'),report=$('#variety-report');if(!status||!report)return;commerceGuard(c);
 const v=await api('smart/variety');commerceGuard(c);if(!Number.isFinite(v.featured))return;
 status.textContent=`${v.featured} / ${v.target} featured · ${v.families} product types · ${v.ranked} with recent purchase signals · ${v.excluded_from_discovery} retained for search`;
 const types=Object.entries(v.counts||{}).sort((a,b)=>b[1]-a[1]);report.innerHTML='<details><summary>Product family distribution</summary>'+types.map(([k,n])=>'<p>'+esc(k.replace('/',' · '))+' — '+esc(n)+'</p>').join('')+'</details>';
}
if($('#variety-check'))$('#variety-check').onclick=()=>loadVariety().catch(e=>{$('#variety-status').textContent=e.message});

// Read-only supplier observations. Never treats country-level data as checkout evidence.
const ACTOR='uOLbvdTPUtRZeGrqy', CAP=3, MAX_ASINS=5, FRESH=15*60000;
const now=()=>new Date().toISOString(), month=()=>now().slice(0,7), fresh=at=>Number.isFinite(Date.parse(at))&&Date.now()-Date.parse(at)>=-30000&&Date.now()-Date.parse(at)<FRESH;
const validAsin=x=>typeof x==='string'&&/^[A-Z0-9]{10}$/.test(x);
const actorMatches=x=>!!x&&(x.actId??x.actorId)===ACTOR&&(!x.actId||!x.actorId||x.actId===x.actorId);
const identifier=x=>typeof x==='string'&&/^[A-Za-z0-9]{10,64}$/.test(x);
const clean=(v,n=300)=>typeof v==='string'?v.trim().slice(0,n):'';
const price=c=>Math.floor((c*130+50)/100);
const json=x=>Response.json(x,{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const token=env=>clean(env.ATLAS_APIFY_TOKEN,512);
function asinFromURL(s){try{let u=new URL(s);if(u.protocol==='https:'&&['www.amazon.com','amazon.com'].includes(u.hostname)&&!u.username&&!u.password&&!u.port){let a=u.pathname.match(/\/dp\/([A-Z0-9]{10})(?:\/|$)/i)?.[1]?.toUpperCase();if(validAsin(a))return a}}catch{}return null}
function parsePrice(s){let m=typeof s==='string'&&s.match(/^\$\s*(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})$/);if(!m)return null;let n=Number(m[1].replaceAll(',',''))*100+Number(m[2]);return Number.isSafeInteger(n)&&n>0&&n<=10000000?n:null}
export function classify(row,asin,started){
 const at=clean(row?.crawledAt,50),base={asin,state:'unknown',observed_at:now(),title:'',cost_cents:null,delivery:'',availability:'',reason:'missing_or_unmatched'};
 if(!row)return {...base,reason:'missing_record'};
 // Apify's real ASIN result uses www.amazon.com; allow only the two exact marketplace hosts.
 if(row.asin!==asin)return {...base,reason:'asin_mismatch'};
 if(row.httpStatus!==200)return {...base,reason:'unexpected_http_status',http_status:Number.isSafeInteger(row.httpStatus)?row.httpStatus:null};
 if(!['amazon.com','www.amazon.com'].includes(row.domain))return {...base,reason:'marketplace_mismatch',observed_domain:clean(row.domain,100)};
 if(asinFromURL(row.url)!==asin||row.redirectUrl)return {...base,reason:'product_url_mismatch'};
 if(!Number.isFinite(Date.parse(at))||Date.parse(at)<Date.parse(started)-30000||Date.parse(at)>Date.now()+30000)return {...base,reason:'observation_time_unconfirmed'};
 if(!fresh(at))return {...base,observed_at:at,reason:'observation_expired'};
 if(!/^deliver(?:ing)? to colombia(?:\b|\s|$)/i.test(clean(row.deliveryLocationText)))return {...base,reason:'destination_unconfirmed'};
 let obs={...base,observed_at:at,title:clean(row.title,240),delivery:clean(row.deliveryMessage||row.deliverySummary),availability:clean(row.availabilityMessage)};
 if(/cannot be shipped|can(?:not|'t) (?:be )?(?:deliver|ship)|does not ship|not deliverable/i.test(obs.availability+' '+obs.delivery))return {...obs,state:'blocked',reason:'cannot_ship_to_colombia'};
 if(row.outOfStock===true)return {...obs,state:'blocked',reason:'out_of_stock'};
 const cents=row.currency==='USD'?parsePrice(row.price):null;
 if(row.outOfStock!==false||cents===null||!obs.title||!obs.delivery)return {...obs,reason:'incomplete_offer'};
 if(price(cents)>=20000)return {...obs,state:'blocked',reason:'price_above_market_limit',cost_cents:cents};
 return {...obs,state:'candidate',reason:'hub_quantity_and_charges_unconfirmed',cost_cents:cents};
}
function lines(order){let rows=order.custom_url?[{asin:asinFromURL(order.custom_url),qty:order.requested_qty||1}]:JSON.parse(order.items);
 if(!Array.isArray(rows)||!rows.length||rows.some(x=>!validAsin(x.asin)||!Number.isSafeInteger(x.qty)||x.qty<1||x.qty>20))return [];
 return rows.map(x=>({asin:x.asin,qty:x.qty}));
}
// Store a sanitized reason, never a token, provider response body or customer content.
function providerReason(e){return /^(provider_http_\d{3}|provider_redirect|provider_timeout|provider_network|provider_invalid_json|token_missing|unexpected_response|unexpected_run)$/.test(String(e?.message))?e.message:'provider_unexpected'}
async function provider(env,path,payload){
 if(!token(env))throw Error('token_missing');
 let r,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{
  r=await fetch('https://api.apify.com/v2/'+path,{method:payload===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token(env),...(payload===undefined?{}:{'Content-Type':'application/json'})},...(payload===undefined?{}:{body:JSON.stringify(payload)}),redirect:'manual',signal:controller.signal});
  if(r.status>=300&&r.status<400)throw Error('provider_redirect');
  if(!r.ok)throw Error('provider_http_'+r.status);
  try{return await r.json()}catch{throw Error('provider_invalid_json')}
 }catch(e){let reason=providerReason(e);throw Error(reason==='provider_unexpected'?(controller.signal.aborted?'provider_timeout':'provider_network'):reason)}finally{clearTimeout(timer)}
}
const job=(db,id)=>db.prepare('SELECT * FROM market_autoverify_jobs WHERE order_id=?').bind(id).first();
const settings=db=>db.prepare('SELECT * FROM market_autoverify_settings WHERE id=1').first();
async function saveNoRun(db,order,targets,obs,state,reason){
 let at=now();await db.prepare('INSERT OR IGNORE INTO market_autoverify_jobs(order_id,state,targets,observations,month,reason,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').bind(order.id,state,JSON.stringify(targets),JSON.stringify(obs),month(),reason,at,at).run();return job(db,order.id);
}
// Called once for each authenticated request; atomic insert reserves maximum charge before starting the Actor.
export async function startAuto(env,order){
 const db=env.MARKET_DB;
 if(order.fulfillment!=='san_andres_hub'||order.status!=='requested')return null;
 let old=await job(db,order.id);if(old)return old;
 const requested=lines(order),asins=[...new Set(requested.map(x=>x.asin))],cfg=await settings(db);
 if(!cfg?.enabled||!token(env))return saveNoRun(db,order,requested,[],'exception',!cfg?.enabled?'disabled':'token_missing');
 if(!asins.length||asins.length>MAX_ASINS)return saveNoRun(db,order,requested,[],'exception','cart_limit');
 let cached=[],missing=[];
 for(const asin of asins){let x=await db.prepare('SELECT observation,observed_at FROM market_autoverify_cache WHERE asin=?').bind(asin).first();if(x&&fresh(x.observed_at)){try{let o=JSON.parse(x.observation);if(o.asin===asin&&['candidate','blocked'].includes(o.state)&&fresh(o.observed_at)){cached.push(o);continue}}catch{}}missing.push(asin)}
 if(cached.some(x=>x.state==='blocked')||!missing.length)return saveNoRun(db,order,requested,cached,'done',null);
 let at=now(),m=month();
 let claim=await db.prepare(`INSERT OR IGNORE INTO market_autoverify_jobs(order_id,state,targets,observations,reserved_cents,month,created_at,updated_at)
 SELECT ?,'starting',?,?,?, ?,?,? WHERE EXISTS (SELECT 1 FROM market_autoverify_settings WHERE id=1 AND enabled=1 AND budget_cents >= ? + (SELECT COALESCE(SUM(reserved_cents),0) FROM market_autoverify_jobs WHERE month=?)) AND ?+COALESCE((SELECT SUM(reserved_cents) FROM market_autoverify_jobs WHERE month=?),0)+COALESCE((SELECT reserved_cents FROM market_source_budget WHERE month=?),0)<=450`).bind(order.id,JSON.stringify(requested),JSON.stringify(cached),CAP,m,at,at,CAP,m,CAP,m,m).run();
 if(claim.meta.changes!==1){old=await job(db,order.id);return old||saveNoRun(db,order,requested,cached,'exception','budget_limit')}
 try{
  const data=(await provider(env,`actors/${ACTOR}/runs?waitForFinish=0&timeout=90&maxTotalChargeUsd=0.03`,{urls:missing.map(a=>'https://www.amazon.com/dp/'+a),deliveryCountryCode:'CO'})).data;
  if(!identifier(data?.id)||!actorMatches(data))throw Error('unexpected_response');
  await db.prepare("UPDATE market_autoverify_jobs SET state='running',run_id=?,updated_at=? WHERE order_id=? AND state='starting'").bind(data.id,now(),order.id).run();
 }catch(e){
  let reason=providerReason(e);
  // Explicit client rejection is an exception. A transport/5xx or unexpected response is uncertain.
  let state=/^provider_http_(400|401|402|403|404|405|422|429)$/.test(reason)?'exception':'start_unknown';
  await db.prepare("UPDATE market_autoverify_jobs SET state=?,reason=?,updated_at=? WHERE order_id=? AND state='starting'").bind(state,reason,now(),order.id).run()
 }
 return job(db,order.id);
}
export async function pollAuto(env,id){
 const db=env.MARKET_DB;let r=await job(db,id);if(!r)return null;
 if(r.state==='starting'&&Date.now()-Date.parse(r.updated_at)>120000){await db.prepare("UPDATE market_autoverify_jobs SET state='start_unknown',reason='start_unknown',updated_at=? WHERE order_id=? AND state='starting'").bind(now(),id).run();return job(db,id)}
 if(r.state!=='running')return r;
 if(!identifier(r.run_id)||!token(env))return r;
 if(Date.now()-Date.parse(r.updated_at)>10*60000){await db.prepare("UPDATE market_autoverify_jobs SET state='exception',reason='poll_expired',updated_at=? WHERE order_id=? AND state='running'").bind(now(),id).run();return job(db,id)}
 let at=now(),next=new Date(Date.now()+8000).toISOString();
 if((await db.prepare("UPDATE market_autoverify_jobs SET next_poll_at=? WHERE order_id=? AND state='running' AND (next_poll_at IS NULL OR next_poll_at<=?)").bind(next,id,at).run()).meta.changes!==1)return r;
 try{
  let run=(await provider(env,'actor-runs/'+r.run_id)).data;
  if(run?.id!==r.run_id||!actorMatches(run))throw Error('unexpected_run');
  if(['FAILED','ABORTED','TIMED-OUT'].includes(run.status)){await db.prepare("UPDATE market_autoverify_jobs SET state='exception',reason='provider_failed',updated_at=? WHERE order_id=? AND state='running'").bind(now(),id).run()}
  else if(run.status==='SUCCEEDED'){
   if(!identifier(run.defaultDatasetId))throw Error('missing_dataset');
   let rows=await provider(env,'datasets/'+run.defaultDatasetId+'/items?clean=true&limit=10');
   if(!Array.isArray(rows))throw Error('bad_dataset');
   let cached=JSON.parse(r.observations),targets=[...new Set(JSON.parse(r.targets).map(x=>x.asin))],out=[];
   for(const asin of targets){
    let prior=cached.find(x=>x.asin===asin);if(prior&&['candidate','blocked'].includes(prior.state)&&fresh(prior.observed_at)){out.push(prior);continue}
    let matches=rows.filter(x=>x?.asin===asin),o=classify(matches.length===1?matches[0]:null,asin,r.created_at);out.push(o);
    if(['candidate','blocked'].includes(o.state))await db.prepare('INSERT INTO market_autoverify_cache(asin,observed_at,observation) VALUES(?,?,?) ON CONFLICT(asin) DO UPDATE SET observed_at=excluded.observed_at,observation=excluded.observation WHERE excluded.observed_at>=market_autoverify_cache.observed_at').bind(asin,o.observed_at,JSON.stringify(o)).run();
   }
   await db.prepare("UPDATE market_autoverify_jobs SET state='done',observations=?,reason=NULL,updated_at=? WHERE order_id=? AND state='running'").bind(JSON.stringify(out),now(),id).run();
  }
 }catch(e){await db.prepare("UPDATE market_autoverify_jobs SET reason=? WHERE order_id=? AND state='running'").bind(providerReason(e),id).run();/* Retain the run ID; never start again. */}
 return job(db,id);
}
export function describe(r,admin=false){
 if(!r)return {state:'not_checked',reason:'not_checked',estimate_cents:null};
 let observations=JSON.parse(r.observations),targets=JSON.parse(r.targets);
 const valid=observations.filter(x=>fresh(x.observed_at)),blocked=valid.some(x=>x.state==='blocked');
 let all=targets.length>0&&targets.every(t=>valid.some(x=>x.asin===t.asin&&x.state==='candidate'));
 let state=blocked?'blocked':r.state==='done'?(all?'checkout_required':observations.length&&valid.length===0?'stale':'exception'):r.state;
 let estimate=all?targets.reduce((n,t)=>n+price(valid.find(x=>x.asin===t.asin).cost_cents)*t.qty,0):null;
 return {state,reason:blocked?valid.find(x=>x.state==='blocked').reason:r.reason,estimate_cents:estimate,checked_at:r.updated_at,...(admin?{order_id:r.order_id,observations:valid,targets,reserved_cents:r.reserved_cents,run_id:r.run_id,replay_available:r.state==='done'&&identifier(r.run_id)&&observations.some(x=>x.state==='unknown'&&x.reason!=='observation_expired')}: {})};
}
export async function autoOrderStatus(env,order,poll=false,admin=false){
 if(order.fulfillment!=='san_andres_hub')return null;
 return describe(poll&&order.status==='requested'?await pollAuto(env,order.id):await job(env.MARKET_DB,order.id),admin);
}
// Recovery only reads this account's existing runs, confirms exact initial input, time window,
// Actor and charge cap, and atomically binds an unclaimed run. It cannot create a new run.
export async function recoverAuto(env,id){
 const db=env.MARKET_DB;
 if(typeof id!=='string'||!/^AT-[a-f0-9-]{36}$/.test(id))fail(400,'Invalid order ID');
 let r=await job(db,id);
 if(!r||r.state!=='start_unknown'||r.run_id)fail(409,'Only an uncertain start with no run ID can be recovered');
 let order=await db.prepare("SELECT id,status FROM market_orders WHERE id=?").bind(id).first();if(order?.status!=='requested')fail(409,'Request no longer pending');
 let started=Date.parse(r.created_at);if(!Number.isFinite(started))fail(409,'Missing creation time');
 const needed=[...new Set(JSON.parse(r.targets).map(x=>x.asin))].filter(a=>!JSON.parse(r.observations).some(x=>x.asin===a)).sort();
 if(!needed.length||needed.some(a=>!validAsin(a)))fail(409,'Invalid saved targets');
 let candidate=[],unread=false;
 try{
  let data=(await provider(env,'actors/'+ACTOR+'/runs?desc=1&limit=50')).data;
  if(!Array.isArray(data?.items))throw Error('provider_invalid_json');
  let inWindow=data.items.filter(x=>actorMatches(x)&&identifier(x.id)&&Date.parse(x.startedAt)>=started-30000&&Date.parse(x.startedAt)<=started+180000);
  // Avoid claiming a unique match if a truncated/busy window or unreadable candidate could hide another.
  if(data.items.length>=50&&Date.parse(data.items.at(-1)?.startedAt)>=started-30000)return {outcome:'ambiguous',message:'Run list window is crowded. Review Apify Runs; no new run started.'};
  if(inWindow.length>8)return {outcome:'ambiguous',message:'Multiple runs in the recovery window. Review Apify Runs; no new run started.'};
  for(let x of inWindow){
   let assigned=await db.prepare('SELECT order_id FROM market_autoverify_jobs WHERE run_id=? AND order_id<>?').bind(x.id,id).first();if(assigned)continue;
   if(!identifier(x.defaultKeyValueStoreId)){unread=true;continue}
   if(x.options?.maxTotalChargeUsd!=null&&Math.abs(Number(x.options.maxTotalChargeUsd)-0.03)>0.000001)continue;
   try{
    let input=await provider(env,'key-value-stores/'+x.defaultKeyValueStoreId+'/records/INPUT');
    if(!Array.isArray(input?.urls)||input.deliveryCountryCode!=='CO'||input.deliveryZipCode||input.deliveryLocality)continue;
    let asins=input.urls.map(asinFromURL).sort();
    if(asins.length===needed.length&&asins.every((a,i)=>a===needed[i]))candidate.push(x);
   }catch{unread=true}
  }
 }catch(e){return {outcome:'connection_error',message:'Apify connection check failed: '+providerReason(e)+'. No new run started.'}}
 if(unread||candidate.length>1)return {outcome:'ambiguous',message:'Cannot uniquely match the saved request to an existing provider run. Review Apify Runs; no retry started.'};
 if(!candidate.length)return {outcome:'not_found',message:Date.now()-started<180000?'No matching run visible yet. Wait three minutes from submission and check again.':'No matching run found in the bounded search. Check the provider account before submitting a new test request. No retry started.'};
 let picked=candidate[0];
 let claimed=await db.prepare("UPDATE market_autoverify_jobs SET state='running',run_id=?,reason=NULL,updated_at=?,next_poll_at=NULL WHERE order_id=? AND state='start_unknown' AND run_id IS NULL AND NOT EXISTS (SELECT 1 FROM market_autoverify_jobs WHERE run_id=?)").bind(picked.id,now(),id,picked.id).run();
 if(claimed.meta.changes!==1)return {outcome:'conflict',message:'Run was already linked or request changed. Refresh.'};
 let found=await pollAuto(env,id);
 return {outcome:'recovered',message:'Existing run recovered. No new scraper run started.',verification:describe(found,true)};
}
// Reprocess only a completed existing run, using its saved dataset; no Actor starts or spend reservations.
export async function replayAuto(env,id){
 const db=env.MARKET_DB;
 if(typeof id!=='string'||!/^AT-[a-f0-9-]{36}$/.test(id))fail(400,'Invalid request ID');
 let r=await job(db,id),order=await db.prepare('SELECT status FROM market_orders WHERE id=?').bind(id).first();
 if(!r||order?.status!=='requested'||r.state!=='done'||!identifier(r.run_id)||!JSON.parse(r.observations).some(o=>o.state==='unknown'&&o.reason!=='observation_expired'))fail(409,'No completed unresolved result is available to recheck');
 let valid=JSON.parse(r.observations).filter(o=>['candidate','blocked'].includes(o.state)&&fresh(o.observed_at));
 let claimed=await db.prepare("UPDATE market_autoverify_jobs SET state='running',reason=NULL,observations=?,updated_at=?,next_poll_at=NULL WHERE order_id=? AND state='done' AND run_id=? AND EXISTS (SELECT 1 FROM market_orders WHERE id=? AND status='requested')").bind(JSON.stringify(valid),now(),id,r.run_id,id).run();
 if(claimed.meta.changes!==1)fail(409,'Request changed; refresh');
 let found=await pollAuto(env,id),v=describe(found,true);
 return {message:v.state==='running'?'Existing dataset recheck queued. No new run started.':v.state==='stale'?'Existing result has expired; no stock or price claims reused. No new run started.':'Existing dataset rechecked. No new scraper run started.',verification:v};
}
export async function autoAdmin(p,m,req,env,body){
 const db=env.MARKET_DB;
 if(p==='/api/admin/autoverify'&&m==='GET'){
  let cfg=await settings(db),spent=await db.prepare('SELECT COALESCE(SUM(reserved_cents),0) cents FROM market_autoverify_jobs WHERE month=?').bind(month()).first();
  let {results}=await db.prepare("SELECT j.* FROM market_autoverify_jobs j JOIN market_orders o ON j.order_id=o.id WHERE o.status='requested' ORDER BY j.created_at DESC LIMIT 100").all();
  return json({enabled:!!cfg?.enabled,token_configured:!!token(env),budget_cents:cfg?.budget_cents||200,reserved_cents:spent.cents,run_cap_cents:CAP,orders:results.map(x=>describe(x,true))});
 }
 if(p==='/api/admin/autoverify/probe'&&m==='POST'){
  try{let u=(await provider(env,'users/me')).data;if(!identifier(u?.id))throw Error('unexpected_response');let a=(await provider(env,'actors/'+ACTOR)).data;if(a?.id!==ACTOR)throw Error('unexpected_response');return json({ok:true,message:'Apify token and ASIN Actor authenticated. No scraper run started.'})}catch(e){return json({ok:false,message:'Apify check failed: '+providerReason(e)+'. No scraper run started.'})}
 }
 if(p==='/api/admin/autoverify/recover'&&m==='POST'){let b=await body(req);return json(await recoverAuto(env,b.id))}
 if(p==='/api/admin/autoverify/replay'&&m==='POST'){let b=await body(req);return json(await replayAuto(env,b.id))}
 if(p==='/api/admin/autoverify/settings'&&m==='POST'){
  let b=await body(req);if(typeof b.enabled!=='boolean'||!Number.isSafeInteger(b.budget_cents)||b.budget_cents<CAP||b.budget_cents>300)fail(400,'Choose a budget from $0.03 to $3.00');
  if(b.enabled&&(!token(env)||b.free_only!==true))fail(400,'Set ATLAS_APIFY_TOKEN and confirm free-only settings');
  await db.prepare('UPDATE market_autoverify_settings SET enabled=?,budget_cents=? WHERE id=1').bind(b.enabled?1:0,b.budget_cents).run();return json({ok:true});
 }
 if(p==='/api/admin/autoverify/poll'&&m==='POST'){
  let {results}=await db.prepare("SELECT j.order_id FROM market_autoverify_jobs j JOIN market_orders o ON j.order_id=o.id WHERE j.state IN ('running','starting') AND o.status='requested' ORDER BY j.next_poll_at LIMIT 2").all();
  await Promise.all(results.map(r=>pollAuto(env,r.order_id)));return json({ok:true});
 }
 return null;
}

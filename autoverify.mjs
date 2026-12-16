// Read-only supplier observations. Never treats country-level data as checkout evidence.
const ACTOR='uOLbvdTPUtRZeGrqy', CAP=3, MAX_ASINS=5, FRESH=15*60000;
const now=()=>new Date().toISOString(), month=()=>now().slice(0,7), fresh=at=>Number.isFinite(Date.parse(at))&&Date.now()-Date.parse(at)>=-30000&&Date.now()-Date.parse(at)<FRESH;
const validAsin=x=>typeof x==='string'&&/^[A-Z0-9]{10}$/.test(x);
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
 if(!row||row.asin!==asin||row.httpStatus!==200||row.domain!=='amazon.com'||asinFromURL(row.url)!==asin||row.redirectUrl||!fresh(at)||Date.parse(at)<Date.parse(started)-30000)return base;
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
async function provider(env,path,payload){
 if(!token(env))throw Error('token_missing');
 let r=await fetch('https://api.apify.com/v2/'+path,{method:payload===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token(env),...(payload===undefined?{}:{'Content-Type':'application/json'})},...(payload===undefined?{}:{body:JSON.stringify(payload)}),redirect:'error',signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('provider_http_'+r.status);
 return r.json();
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
 SELECT ?,'starting',?,?,?, ?,?,? WHERE EXISTS (SELECT 1 FROM market_autoverify_settings WHERE id=1 AND enabled=1 AND budget_cents >= ? + (SELECT COALESCE(SUM(reserved_cents),0) FROM market_autoverify_jobs WHERE month=?))`).bind(order.id,JSON.stringify(requested),JSON.stringify(cached),CAP,m,at,at,CAP,m).run();
 if(claim.meta.changes!==1){old=await job(db,order.id);return old||saveNoRun(db,order,requested,cached,'exception','budget_limit')}
 try{
  const data=(await provider(env,`acts/${ACTOR}/runs?waitForFinish=0&timeout=90&maxTotalChargeUsd=0.03`,{urls:missing.map(a=>'https://www.amazon.com/dp/'+a),deliveryCountryCode:'CO'})).data;
  if(!identifier(data?.id)||data.actorId&&data.actorId!==ACTOR)throw Error('unexpected_response');
  await db.prepare("UPDATE market_autoverify_jobs SET state='running',run_id=?,updated_at=? WHERE order_id=? AND state='starting'").bind(data.id,now(),order.id).run();
 }catch{await db.prepare("UPDATE market_autoverify_jobs SET state='start_unknown',reason='start_unknown',updated_at=? WHERE order_id=? AND state='starting'").bind(now(),order.id).run()}
 return job(db,order.id);
}
export async function pollAuto(env,id){
 const db=env.MARKET_DB;let r=await job(db,id);if(!r)return null;
 if(r.state==='starting'&&Date.now()-Date.parse(r.updated_at)>120000){await db.prepare("UPDATE market_autoverify_jobs SET state='start_unknown',reason='start_unknown',updated_at=? WHERE order_id=? AND state='starting'").bind(now(),id).run();return job(db,id)}
 if(r.state!=='running')return r;
 if(!identifier(r.run_id)||!token(env))return r;
 if(Date.now()-Date.parse(r.created_at)>10*60000){await db.prepare("UPDATE market_autoverify_jobs SET state='exception',reason='poll_expired',updated_at=? WHERE order_id=? AND state='running'").bind(now(),id).run();return job(db,id)}
 let at=now(),next=new Date(Date.now()+8000).toISOString();
 if((await db.prepare("UPDATE market_autoverify_jobs SET next_poll_at=? WHERE order_id=? AND state='running' AND (next_poll_at IS NULL OR next_poll_at<=?)").bind(next,id,at).run()).meta.changes!==1)return r;
 try{
  let run=(await provider(env,'actor-runs/'+r.run_id)).data;
  if(run?.id!==r.run_id||run.actorId!==ACTOR)throw Error('unexpected_run');
  if(['FAILED','ABORTED','TIMED-OUT'].includes(run.status)){await db.prepare("UPDATE market_autoverify_jobs SET state='exception',reason='provider_failed',updated_at=? WHERE order_id=? AND state='running'").bind(now(),id).run()}
  else if(run.status==='SUCCEEDED'){
   if(!identifier(run.defaultDatasetId))throw Error('missing_dataset');
   let rows=await provider(env,'datasets/'+run.defaultDatasetId+'/items?clean=true&limit=10');
   if(!Array.isArray(rows))throw Error('bad_dataset');
   let cached=JSON.parse(r.observations),targets=[...new Set(JSON.parse(r.targets).map(x=>x.asin))],out=[];
   for(const asin of targets){
    let prior=cached.find(x=>x.asin===asin);if(prior&&fresh(prior.observed_at)){out.push(prior);continue}
    let matches=rows.filter(x=>x?.asin===asin),o=classify(matches.length===1?matches[0]:null,asin,r.created_at);out.push(o);
    if(['candidate','blocked'].includes(o.state))await db.prepare('INSERT INTO market_autoverify_cache(asin,observed_at,observation) VALUES(?,?,?) ON CONFLICT(asin) DO UPDATE SET observed_at=excluded.observed_at,observation=excluded.observation WHERE excluded.observed_at>=market_autoverify_cache.observed_at').bind(asin,o.observed_at,JSON.stringify(o)).run();
   }
   await db.prepare("UPDATE market_autoverify_jobs SET state='done',observations=?,updated_at=? WHERE order_id=? AND state='running'").bind(JSON.stringify(out),now(),id).run();
  }
 }catch{/* Keep the saved run ID. Never start a second run because a poll failed. */}
 return job(db,id);
}
export function describe(r,admin=false){
 if(!r)return {state:'not_checked',reason:'not_checked',estimate_cents:null};
 let observations=JSON.parse(r.observations),targets=JSON.parse(r.targets);
 const valid=observations.filter(x=>fresh(x.observed_at)),blocked=valid.some(x=>x.state==='blocked');
 let all=targets.length>0&&targets.every(t=>valid.some(x=>x.asin===t.asin&&x.state==='candidate'));
 let state=blocked?'blocked':r.state==='done'?(all?'checkout_required':observations.length&&valid.length===0?'stale':'exception'):r.state;
 let estimate=all?targets.reduce((n,t)=>n+price(valid.find(x=>x.asin===t.asin).cost_cents)*t.qty,0):null;
 return {state,reason:blocked?valid.find(x=>x.state==='blocked').reason:r.reason,estimate_cents:estimate,checked_at:r.updated_at,...(admin?{order_id:r.order_id,observations:valid,targets,reserved_cents:r.reserved_cents,run_id:r.run_id}: {})};
}
export async function autoOrderStatus(env,order,poll=false,admin=false){
 if(order.fulfillment!=='san_andres_hub')return null;
 return describe(poll&&order.status==='requested'?await pollAuto(env,order.id):await job(env.MARKET_DB,order.id),admin);
}
export async function autoAdmin(p,m,req,env,body){
 const db=env.MARKET_DB;
 if(p==='/api/admin/autoverify'&&m==='GET'){
  let cfg=await settings(db),spent=await db.prepare('SELECT COALESCE(SUM(reserved_cents),0) cents FROM market_autoverify_jobs WHERE month=?').bind(month()).first();
  let {results}=await db.prepare("SELECT j.* FROM market_autoverify_jobs j JOIN market_orders o ON j.order_id=o.id WHERE o.status='requested' ORDER BY j.created_at DESC LIMIT 100").all();
  return json({enabled:!!cfg?.enabled,token_configured:!!token(env),budget_cents:cfg?.budget_cents||200,reserved_cents:spent.cents,run_cap_cents:CAP,orders:results.map(x=>describe(x,true))});
 }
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

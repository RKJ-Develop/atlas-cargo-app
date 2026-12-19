import {TOP_COUNT,PER_QUERY,QUERIES_PER_BATCH,FAMILY_PLAN,familyOf,diversify,nextFamilies} from './market-variety.mjs';
import {catalogView} from './market-catalog-view.mjs';
import {customerDetails} from './customer-privacy.mjs';
import {candidate,photo,sourceTerms,visible,reserveSource} from './commerce.mjs';
const now=()=>new Date().toISOString(), bad=(status,message)=>{throw Object.assign(new Error(message),{status})}, s=(v,n=500)=>typeof v==='string'?v.trim().slice(0,n):'', asin=v=>typeof v==='string'&&/^[A-Z0-9]{10}$/.test(v), ident=v=>typeof v==='string'&&/^[A-Za-z0-9]{10,64}$/.test(v);
const j=x=>Response.json(x,{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
function imageURL(x){try{const u=new URL(x);return u.protocol==='https:'&&['m.media-amazon.com','images-na.ssl-images-amazon.com'].includes(u.hostname)&&!u.username&&!u.password&&!u.port&&u.pathname.startsWith('/images/I/')&&!u.search&&!u.hash&&u.href.length<=700?u.href:null}catch{return null}}
const list=(v,n,fn)=>Array.isArray(v)?v.slice(0,n).map(fn).filter(Boolean):[];
const pair=x=>s(x?.key,100)&&s(x?.value,500)?{key:s(x.key,100),value:s(x.value,500)}:null;
// Whitelist stable content only. Supplier costs, US availability and shipping are never persisted here.
export function normalizeDetails(r,targets){if(!r||!asin(r.asin)||!targets.includes(r.asin)||r.detailsComplete!==true||!['amazon.com','www.amazon.com'].includes(r.domain))return null;
 const features=list(r.features,20,x=>s(x,1000)),images=[...new Set(list([...(Array.isArray(r.highResolutionImages)?r.highResolutionImages.slice(0,20):[]),r.thumbnailImage],21,imageURL))].slice(0,12);
 const variants=list(r.variantDetails,500,x=>asin(x?.asin)?{asin:x.asin,name:s(x.name,200),attributes:list(x.attributes,10,pair)}:null).filter((x,i,a)=>a.findIndex(y=>y.asin===x.asin)===i);
 const description=s(r.description,6000);if(!images.length||(!features.length&&!description))return null;
 let details={asin:r.asin,brand:s(r.brand,150),description,features,images,attributes:list(r.attributes,80,pair),selected:list(r.variantAttributes,10,pair),variants};while(JSON.stringify(details).length>60000&&details.variants.length)details.variants.pop();if(JSON.stringify(details).length>60000)return null;return details;
}
async function token(env,b){let k=s(env.ATLAS_APIFY_TOKEN||b.key,512);if(!k)bad(400,'Apify token required');return k}
async function provider(key,path,body){let r;try{r=await fetch('https://api.apify.com/v2/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(18000),redirect:'manual'})}catch(e){const detail=e?.name==='TimeoutError'||e?.name==='AbortError'?'timeout':/redirect/i.test(String(e?.message))?'redirect configuration':/AbortSignal/i.test(String(e?.message))?'timeout configuration':'transport error';bad(502,`Apify connection failed (${detail}). Check Runs; do not start a duplicate job.`)};if(r.status>=300&&r.status<400)bad(502,`Apify HTTP ${r.status} redirect refused; no credentials forwarded.`);if(!r.ok)bad(502,`Apify HTTP ${r.status}. Check token permissions and Runs.`);let d;try{d=await r.json()}catch{bad(502,'Invalid Apify response')};return d}
const get=(db,id)=>db.prepare('SELECT * FROM market_catalog_jobs WHERE id=?').bind(id).first();
function status(r){return {id:r.id,kind:r.kind,category:r.category,state:r.state,run_id:r.run_id,cursor:r.cursor,total:JSON.parse(r.records).length,results:JSON.parse(r.outcomes),error:r.error,created_at:r.created_at}}
// Rank real, reported recent-purchase counts, not reviews or search position.
export {TOP_COUNT, PER_QUERY};
const purchaseCount=r=>Number.isSafeInteger(r?.bought_in_past_month)&&r.bought_in_past_month>0?r.bought_in_past_month:0;
export function rankDiscovery(rows,targets,legacyCategory=null){
 const accepted=new Map(),terms=new Map((Array.isArray(targets)?targets:[]).filter(x=>x&&typeof x.term==='string'&&Object.hasOwn(sourceTerms,x.category)).map(x=>[x.term.trim().toLowerCase(),x]));
 for(const r of rows){
  const bought=purchaseCount(r),target=terms.get(s(r?.query,200).toLowerCase()),category=terms.size?target?.category:legacyCategory;
  if(!bought||r.sponsored!==false||!Object.hasOwn(sourceTerms,category))continue;
  const c=candidate(r);if(!c||!/\bcolombia\b/i.test(c.delivery))continue;
  if(target?.family&&familyOf(c.title,category).id!==target.family)continue;
  const row={asin:c.asin,domain:r.domain,currency:r.currency,global_location:s(r.global_location,250),title:c.title,delivery:c.delivery,price:{price:r.price.price},image:c.image,sponsored:false,bought_in_past_month:bought,is_best_seller:r.is_best_seller===true,reviews_count:Number.isSafeInteger(r.reviews?.count)&&r.reviews.count>=0?r.reviews.count:0,category};
  const prior=accepted.get(c.asin);
  if(!prior||comparePopularity(row,prior)<0)accepted.set(c.asin,row);
 }
 return diversify([...accepted.values()].map(r=>({...r,purchases:r.bought_in_past_month})),Math.min(TOP_COUNT,PER_QUERY*QUERIES_PER_BATCH)).map(({purchases,family,...r})=>r);
}
function comparePopularity(a,b){return b.bought_in_past_month-a.bought_in_past_month||Number(b.is_best_seller)-Number(a.is_best_seller)||b.reviews_count-a.reviews_count||a.asin.localeCompare(b.asin)}
async function start(db,env,b){if(b.authorized!==true||b.free_only!==true)bad(400,'Confirm free plan and content/photo rights');if(!['discovery','enrichment'].includes(b.kind))bad(400,'Invalid job kind');const key=await token(env,b),isSearch=b.kind==='discovery';let category=null,targets=[],input,actor,cap;
 if(isSearch){
   const scope=b.category==='all'?'all':b.category;
   if(scope!=='all'&&!Object.hasOwn(sourceTerms,scope))bad(400,'Choose all or a curated category');
   if(b.term!==undefined)bad(400,'Variety discovery uses curated search terms only');
   category=scope==='all'?null:scope;
   const view=await catalogView(db);
   const history=(await db.prepare("SELECT targets,created_at FROM market_catalog_jobs WHERE kind='discovery' AND state NOT IN ('failed') ORDER BY created_at DESC LIMIT 250").all()).results;
   targets=nextFamilies(scope,view.rows,history);
   if(!targets.length)return {state:'empty',kind:b.kind,error:'All eligible product families were attempted in the past seven days; choose a different category or wait for the refresh window.'};
   input={searchUris:targets.map(x=>'/s?k='+encodeURIComponent(x.term)),domain:'amazon.com',deliveryCountryCode:'CO',device:'desktop',maxResultsPerQuery:PER_QUERY};
   actor='amazon-scraper~amazon-search-scraper';cap=20;
 }
 else {
  if(b.asins!==undefined&&(!Array.isArray(b.asins)||!b.asins.length||b.asins.length>10||b.asins.some(x=>!asin(x))))bad(400,'Enrichment requires up to 10 valid ASINs');
  const requested=b.asins?[...new Set(b.asins)]:[];
  let sql=`SELECT c.asin FROM market_catalog c LEFT JOIN market_enrichment e ON e.asin=c.asin WHERE ${visible} AND (e.asin IS NULL OR e.observed_at<strftime('%Y-%m-%dT%H:%M:%fZ','now','-90 days'))`;
  if(requested.length)sql+=' AND c.asin IN ('+requested.map(()=>'?').join(',')+')';
  let stmt=db.prepare(sql+' ORDER BY c.id LIMIT 10');if(requested.length)stmt=stmt.bind(...requested);
  let rows=(await stmt.all()).results;targets=rows.map(x=>x.asin);if(!targets.length)return {state:'empty',kind:b.kind};input={asins:targets,domain:'amazon.com',maxItems:1,scrapeDetails:true,maxConcurrency:3};actor='alfalfa~amazon-product-scraper';cap=3;}
 let id=crypto.randomUUID(),at=now();try{await db.prepare("INSERT INTO market_catalog_jobs(id,kind,category,targets,state,created_at,updated_at) VALUES(?,?,?,?,'starting',?,?)").bind(id,b.kind,category,JSON.stringify(targets),at,at).run()}catch{bad(409,'Another catalog job is active. Resume it instead of starting a duplicate.')}
 try{await reserveSource(db,cap)}catch(e){await db.prepare("UPDATE market_catalog_jobs SET state='failed',error=?,updated_at=? WHERE id=?").bind(e.message,now(),id).run();throw e}
 try{let r=(await provider(key,`acts/${actor}/runs?waitForFinish=0&timeout=${isSearch?360:120}&maxTotalChargeUsd=${(cap/100).toFixed(2)}`,input)).data;if(!ident(r?.id))bad(502,'Apify did not return a run ID');await db.prepare("UPDATE market_catalog_jobs SET state='running',run_id=?,updated_at=? WHERE id=?").bind(r.id,now(),id).run()}
 catch(e){await db.prepare("UPDATE market_catalog_jobs SET state='start_unknown',error=?,updated_at=? WHERE id=?").bind(s(e.message),now(),id).run()}
 return status(await get(db,id))}
async function recordPopularity(db,r){
 await db.prepare(`INSERT INTO market_popularity(asin,purchases,best_seller,reviews_count,observed_at) VALUES(?,?,?,?,?)
 ON CONFLICT(asin) DO UPDATE SET purchases=excluded.purchases,best_seller=excluded.best_seller,reviews_count=excluded.reviews_count,observed_at=excluded.observed_at`).bind(r.asin,purchaseCount(r),r.is_best_seller?1:0,r.reviews_count||0,now()).run();
}
async function applyDiscovery(db,r,category){let c=candidate(r);if(!c||!purchaseCount(r)||r.sponsored!==false||!Object.hasOwn(sourceTerms,category)||! /\bcolombia\b/i.test(c.delivery))return {asin:s(r?.asin,10),status:'screened_out'};let old=await db.prepare('SELECT * FROM market_catalog WHERE asin=?').bind(c.asin).first();if(old){if(!old.active)return {asin:c.asin,status:'disabled'};await recordPopularity(db,r);if(old.direct_verified_at)return {asin:c.asin,status:'manual_listing_unchanged'};await db.prepare('UPDATE market_catalog SET cost_cents=?,country_observed_at=?,country_delivery_text=?,updated_at=? WHERE asin=? AND active=1 AND direct_verified_at IS NULL').bind(c.cost,now(),c.delivery,now(),c.asin).run();return {asin:c.asin,status:'refreshed'}}
 const rows=(await db.prepare(`SELECT c.asin,c.name_en,c.category,p.purchases FROM market_catalog c LEFT JOIN market_popularity p ON p.asin=c.asin WHERE c.category=? AND ${visible.replaceAll('active','c.active').replaceAll('direct_verified_at','c.direct_verified_at').replaceAll('country_observed_at','c.country_observed_at')} LIMIT 5000`).bind(category).all()).results;
 const accepted=diversify([...rows,{asin:c.asin,title:c.title,category,purchases:purchaseCount(r)}],TOP_COUNT);
 if(!accepted.some(x=>x.asin===c.asin))return {asin:c.asin,status:'variety_limit'};
 try{let media=await photo(c.image),id=crypto.randomUUID(),at=now();await db.batch([db.prepare('INSERT INTO market_images(id,mime,bytes,created_at) VALUES(?,?,?,?)').bind(id,media.mime,media.bytes,at),db.prepare('INSERT INTO market_catalog(asin,name_es,name_en,category,cost_cents,image,updated_at,active,country_observed_at,country_delivery_text) VALUES(?,?,?,?,?,?,?,1,?,?)').bind(c.asin,c.title,c.title,category,c.cost,'/api/market/images/'+id,at,at,c.delivery)]);await recordPopularity(db,r);return {asin:c.asin,status:'published_request_only'}}catch{return {asin:c.asin,status:'photo_or_storage_failed'}}}
async function step(db,env,b){let r=await get(db,s(b.id,64));if(!r)bad(404,'Job not found');if(r.state==='running'){let key=await token(env,b);let run=(await provider(key,'actor-runs/'+r.run_id)).data;if(!run||run.id!==r.run_id)bad(502,'Unexpected run response');if(['FAILED','ABORTED','TIMED-OUT'].includes(run.status)){await db.prepare("UPDATE market_catalog_jobs SET state='failed',error=?,updated_at=? WHERE id=? AND state='running'").bind('Apify '+run.status,now(),r.id).run()}else if(run.status==='SUCCEEDED'){if(!ident(run.defaultDatasetId))bad(502,'Missing dataset ID');const targets=JSON.parse(r.targets);
 const limit=r.kind==='discovery'?Math.max(1,targets.length)*(targets.some(x=>x?.family)?PER_QUERY:100):10;
 const fields=r.kind==='discovery'?'&fields=asin,domain,currency,global_location,title,delivery,price,image,coupon,coupon_price,prime,is_deal,is_kindle_unlimited,query,bought_in_past_month,sponsored,is_best_seller,reviews':'';
 let rows=await provider(key,'datasets/'+run.defaultDatasetId+'/items?format=json&clean=true&limit='+limit+fields);if(!Array.isArray(rows))bad(502,'Unexpected dataset response');let saved=r.kind==='discovery'?rankDiscovery(rows,targets,r.category):rows.slice(0,10).map(x=>normalizeDetails(x,targets)||{asin:s(x?.asin,10),invalid:true});await db.prepare("UPDATE market_catalog_jobs SET state=?,dataset_id=?,records=?,updated_at=? WHERE id=? AND state='running'").bind(saved.length?'ready':'done',run.defaultDatasetId,JSON.stringify(saved),now(),r.id).run()}return status(await get(db,r.id))}
 // One record per request; a short-lived lock prevents double application. A timed-out request can be resumed.
 if(r.state==='ready'||(r.state==='busy'&&Date.now()-Date.parse(r.updated_at)>120000)){let at=now(),q=await db.prepare("UPDATE market_catalog_jobs SET state='busy',updated_at=? WHERE id=? AND state=? AND updated_at=?").bind(at,r.id,r.state,r.updated_at).run();if(q.meta.changes!==1)return status(await get(db,r.id));let rows=JSON.parse(r.records),item=rows[r.cursor],result;
 try{if(r.kind==='discovery'){result=await applyDiscovery(db,item,item?.category||r.category);if(purchaseCount(item))result.bought_in_past_month=purchaseCount(item);}else if(item?.invalid||!item)result={asin:s(item?.asin,10),status:'incomplete_or_unmatched'};else{let old=await db.prepare('SELECT active FROM market_catalog WHERE asin=?').bind(item.asin).first();if(!old?.active)result={asin:item.asin,status:'not_active'};else{await db.prepare('INSERT INTO market_enrichment(asin,details,observed_at) VALUES(?,?,?) ON CONFLICT(asin) DO UPDATE SET details=excluded.details,observed_at=excluded.observed_at').bind(item.asin,JSON.stringify(item),now()).run();result={asin:item.asin,status:'enriched',images:item.images.length,variants:item.variants.length}}}}catch{result={asin:s(item?.asin,10),status:'storage_failed'}}
 let outcomes=[...JSON.parse(r.outcomes),result],cursor=r.cursor+1;await db.prepare("UPDATE market_catalog_jobs SET state=?,cursor=?,outcomes=?,updated_at=? WHERE id=? AND state='busy' AND updated_at=?").bind(cursor>=rows.length?'done':'ready',cursor,JSON.stringify(outcomes),now(),r.id,at).run()}
 return status(await get(db,r.id))}
export async function smartRoute(p,m,req,env,body){let db=env.MARKET_DB;if(p==='/api/admin/smart/variety'&&m==='GET'){const v=await catalogView(db);return j(v.stats)}if(p==='/api/admin/smart/probe'&&m==='POST'){let b=await body(req);let data=await provider(await token(env,b),'users/me');if(!data?.data?.id)bad(502,'Unexpected Apify authentication response');return j({ok:true,message:'Apify connection and token authenticated. No scraper run started.'})}if(p==='/api/admin/smart/jobs'&&m==='GET'){let {results}=await db.prepare('SELECT * FROM market_catalog_jobs ORDER BY created_at DESC LIMIT 10').all();return j(results.map(status))}if(p==='/api/admin/smart/start'&&m==='POST')return j(await start(db,env,await body(req)));if(p==='/api/admin/smart/step'&&m==='POST')return j(await step(db,env,await body(req)));if(p==='/api/admin/smart/resolve'&&m==='POST'){let b=await body(req),r=await get(db,s(b.id,64));if(!r||!['starting','start_unknown'].includes(r.state)||Date.now()-Date.parse(r.updated_at)<120000||b.checked!==true)bad(409,'Wait two minutes, verify the provider dashboard before resolving an uncertain start');if(b.run_id){if(!ident(b.run_id))bad(400,'Invalid run ID');let run=(await provider(await token(env,b),'actor-runs/'+b.run_id)).data;let expected=r.kind==='discovery'?'434bTYc7ZZjlC3VLS':'yXsjBfM1dQOkdtlwy';if(run?.actorId!==expected||Date.parse(run.startedAt)<Date.parse(r.created_at)-5000)bad(400,'Run does not match the job');await db.prepare("UPDATE market_catalog_jobs SET state='running',run_id=?,error=NULL,updated_at=? WHERE id=?").bind(b.run_id,now(),r.id).run()}else await db.prepare("UPDATE market_catalog_jobs SET state='failed',error='Operator checked provider dashboard; no matching run',updated_at=? WHERE id=?").bind(now(),r.id).run();return j(status(await get(db,r.id)))}return null}
export async function publicDetails(db,id){let r=await db.prepare(`SELECT e.details,e.observed_at,c.image FROM market_catalog c JOIN market_enrichment e ON e.asin=c.asin WHERE ${visible} AND c.id=?`).bind(id).first();return j(customerDetails(r))}


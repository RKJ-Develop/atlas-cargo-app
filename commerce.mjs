// No real purchase endpoint, no payment credentials, no unattended charges.
export const sourceTerms={electronics:'wired computer mouse',home:'stainless steel kitchen utensils',toys:'wooden jigsaw puzzle',auto:'microfiber car cleaning cloth',tools:'manual screwdriver set',apparel:'canvas tote bag',sports:'swimming goggles'};
const no=(s,m)=>{throw Object.assign(Error(m),{status:s})};
const money=c=>Number.isSafeInteger(c)&&c>=0;
const price=c=>Math.floor((c*130+50)/100);
const valid=c=>money(c)&&c>0&&price(c)<20000;
const stamp=()=>new Date().toISOString();
const day=()=>stamp().slice(0,10);
const month=()=>day().slice(0,7);
const json=x=>Response.json(x,{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const clean=s=>typeof s==='string'?s.trim():'';
export const visible="active=1 AND (direct_verified_at IS NOT NULL OR country_observed_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-90 days'))";
export function candidate(r){
 if(!r||!['amazon.com','www.amazon.com'].includes(r.domain)||r.currency!=='USD'||!/^[A-Z0-9]{10}$/.test(r.asin||''))return null;
 if(!/\bcolombia\b/i.test(clean(r.global_location))||/\b(?:united states|usa)\b/i.test(r.global_location))return null;
 const delivery=clean(r.delivery),title=clean(r.title),m=clean(r.price?.price).match(/^\$([0-9]+(?:,[0-9]{3})*)\.([0-9]{2})$/);
 const cost=m?Number(m[1].replaceAll(',',''))*100+Number(m[2]):0;
 if(!title||title.length>300||!valid(cost)||r.coupon||r.coupon_price||r.prime||r.is_kindle_unlimited||r.is_deal)return null;
 if(!/\b(delivery|entrega|arrives?)\b/i.test(delivery)||/cannot|can.t|not ship|not deliver|unavailable|not available|no se puede|no disponible|shipping restrictions|pickup only/i.test(delivery))return null;
 // Conservative screening; neither this nor a search result establishes import legality or stock.
 if(/\b(batter(?:y|ies)|lithium|power bank|aerosol|perfume|flammable|weapon|gun|knife|knives|pesticide|medicine|supplement|food|alcohol|tobacco|vape|renewed|refurbished|used|digital download)\b/i.test(title))return null;
 let url;try{url=new URL(r.image)}catch{return null}
 if(url.protocol!=='https:'||!['m.media-amazon.com','images-na.ssl-images-amazon.com'].includes(url.hostname)||url.username||url.password||url.port||!url.pathname.startsWith('/images/I/')||url.search||url.hash)return null;
 return {asin:r.asin,title,cost,delivery:delivery.slice(0,500),image:url.href};
}
export async function photo(url){
 const r=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Image unavailable');
 const mime=(r.headers.get('content-type')||'').split(';')[0];if(!['image/jpeg','image/png','image/webp'].includes(mime))throw Error('Image format');
 const max=600000;if(Number(r.headers.get('content-length'))>max||!r.body)throw Error('Image too large');
 const reader=r.body.getReader(),chunks=[];let n=0;try{while(true){let {done,value}=await reader.read();if(done)break;n+=value.length;if(n>max)throw Error('Image too large');chunks.push(value)}}finally{await reader.cancel().catch(()=>{})}
 let bytes=new Uint8Array(n),off=0;for(let a of chunks){bytes.set(a,off);off+=a.length}let sig=mime==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:mime==='image/png'?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71:String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';if(n<20||!sig)throw Error('Invalid image');return {mime,bytes:bytes.buffer};
}
// One database guard shared with AutoVerify; provider billing and external runs
// remain independent. Leave $0.50 of a $5 free allowance outside Atlas.
export async function reserveSource(db,cents){
 const m=month();if(!Number.isSafeInteger(cents)||cents<1||cents>400)no(400,'Invalid reservation');
 await db.prepare('INSERT OR IGNORE INTO market_source_budget(month,reserved_cents) VALUES(?,0)').bind(m).run();
 const x=await db.prepare(`UPDATE market_source_budget SET reserved_cents=reserved_cents+? WHERE month=? AND reserved_cents<=? AND reserved_cents+?+COALESCE((SELECT SUM(reserved_cents) FROM market_autoverify_jobs WHERE month=?),0)<=450`).bind(cents,m,400-cents,cents,m).run();
 if(x.meta.changes!==1)no(429,'Atlas sourcing $4 or combined $4.50 monthly reservation limit reached');
}
export async function reserve(db){return reserveSource(db,10)}
export async function search(db,key,term){await reserve(db);let r;try{r=await fetch('https://api.apify.com/v2/acts/amazon-scraper~amazon-search-scraper/run-sync-get-dataset-items?maxTotalChargeUsd=0.10&timeout=120&maxItems=10',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({searchUris:['/s?k='+encodeURIComponent(term)],domain:'amazon.com',deliveryCountryCode:'CO',device:'desktop',maxResultsPerQuery:10}),redirect:'manual'})}catch{no(502,'Apify connection failed; check provider usage before retrying')}if(!r.ok)no(502,'Apify HTTP '+r.status+'; check provider usage before retrying');let rows=await r.json();if(!Array.isArray(rows))no(502,'Unexpected provider response');return rows.slice(0,10)}
export async function autoSource(db,env,b){
 if(b.free_only!==true||b.authorized!==true)no(400,'Confirm free account and commercial photo/data and cargo permissions');
 let term=sourceTerms[b.category];if(!Object.hasOwn(sourceTerms,b.category))no(400,'Select a curated category');let key=clean(env.ATLAS_APIFY_TOKEN||b.key);if(!key||key.length>512)no(400,'Apify token required');
 let rows=await search(db,key,term),out=[];
 for(let r of rows){let c=candidate(r);if(!c){out.push({asin:clean(r?.asin).slice(0,10),status:'screened_out'});continue}
  let existing=await db.prepare('SELECT * FROM market_catalog WHERE asin=?').bind(c.asin).first();if(existing){out.push({asin:c.asin,status:'already_exists'});continue}
  try{let media=await photo(c.image),id=crypto.randomUUID(),at=stamp();await db.batch([db.prepare('INSERT INTO market_images(id,mime,bytes,created_at) VALUES(?,?,?,?)').bind(id,media.mime,media.bytes,at),db.prepare('INSERT INTO market_catalog(asin,name_es,name_en,category,cost_cents,image,updated_at,active,country_observed_at,country_delivery_text) VALUES(?,?,?,?,?,?,?,1,?,?)').bind(c.asin,c.title,c.title,b.category,c.cost,'/api/market/images/'+id,at,at,c.delivery)]);out.push({asin:c.asin,title:c.title,atlas_cents:price(c.cost),status:'published_request_only'})}catch{out.push({asin:c.asin,status:'photo_or_storage_failed'})}
 }
 return {received:rows.length,published:out.filter(x=>x.status==='published_request_only').length,results:out};
}
export function checkPurchase(r,hub,policy,b){
 if(!policy.enabled)no(409,'Purchase simulation disabled');if(!r||r.fulfillment!=='san_andres_hub'||r.status!=='payment_verified'||!r.payment_ref)no(409,'Accepted quote and recorded test payment required');
 if(r.version!==b.version)no(409,'Order changed; refresh');if(!hub||hub.address!==r.hub_address||hub.postal!==r.hub_postal||!r.hub_verified_at||Date.now()-Date.parse(r.hub_verified_at)>86400000)no(409,'Hub or quote changed/expired; manual reconciliation required');
 if(b.rechecked!==true||!money(b.supplier_cents)||!b.supplier_cents)no(400,'Enter fresh simulated supplier checkout total');
 let items=JSON.parse(r.items);if(!items.length||items.some(x=>!valid(x.cost_cents)||!Number.isSafeInteger(x.qty)||x.qty<=0))no(409,'Invalid items');
 let max=items.reduce((a,x)=>a+x.qty*x.cost_cents,0)+r.shipping_cents+r.other_cents;
 if(b.supplier_cents>max||b.supplier_cents>policy.order_cap_cents)no(409,'Supplier total exceeds approved cost or order cap');return b.supplier_cents;
}
export async function commerceRoute(p,m,req,env,body){let db=env.MARKET_DB;
 if(p==='/api/admin/commerce'&&m==='GET'){let policy=await db.prepare('SELECT * FROM market_purchase_policy WHERE id=1').first(),budget=await db.prepare('SELECT reserved_cents FROM market_source_budget WHERE month=?').bind(month()).first(),verification=await db.prepare('SELECT COALESCE(SUM(reserved_cents),0) n FROM market_autoverify_jobs WHERE month=?').bind(month()).first(),{results}=await db.prepare('SELECT * FROM market_purchase_intents ORDER BY created_at DESC LIMIT 100').all();return json({policy,budget_cents:budget?.reserved_cents||0,verification_reserved_cents:verification.n,combined_limit_cents:450,intents:results,token_configured:!!env.ATLAS_APIFY_TOKEN,live_purchase:false})}
 if(p==='/api/admin/commerce/source'&&m==='POST')no(409,'Use Atlas diverse discovery in Operations; legacy automatic sourcing is disabled.');
 if(p==='/api/admin/commerce/policy'&&m==='POST'){let b=await body(req);if(typeof b.enabled!=='boolean'||!money(b.order_cap_cents)||!money(b.daily_cap_cents)||b.order_cap_cents<1||b.daily_cap_cents<b.order_cap_cents||b.daily_cap_cents>1000000)no(400,'Invalid test limits');await db.prepare('UPDATE market_purchase_policy SET enabled=?,order_cap_cents=?,daily_cap_cents=? WHERE id=1').bind(+b.enabled,b.order_cap_cents,b.daily_cap_cents).run();return json({ok:true,live_purchase:false})}
 if(p==='/api/admin/commerce/simulate'&&m==='POST'){let b=await body(req),r=await db.prepare('SELECT * FROM market_orders WHERE id=?').bind(clean(b.id)).first(),hub=await db.prepare('SELECT * FROM market_hub WHERE id=1').first(),policy=await db.prepare('SELECT * FROM market_purchase_policy WHERE id=1').first(),total=checkPurchase(r,hub,policy,b),at=stamp();let q=await db.prepare("INSERT INTO market_purchase_intents(order_id,order_version,simulated_cents,created_at,mode) SELECT ?,?,?,?,'simulation' WHERE EXISTS(SELECT 1 FROM market_orders WHERE id=? AND version=? AND status='payment_verified') AND EXISTS(SELECT 1 FROM market_purchase_policy WHERE id=1 AND enabled=1 AND order_cap_cents>=? AND daily_cap_cents>=?+COALESCE((SELECT SUM(simulated_cents) FROM market_purchase_intents WHERE substr(created_at,1,10)=?),0)) ON CONFLICT(order_id) DO NOTHING").bind(r.id,r.version,total,at,r.id,r.version,total,total,day()).run();if(q.meta.changes!==1)no(409,'Duplicate simulation, changed order or daily test limit');return json({ok:true,mode:'simulation',order_id:r.id,supplier_cents:total,placed:false})}
 return null;
}


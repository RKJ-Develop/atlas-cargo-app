const fail=(status,message)=>{throw Object.assign(Error(message),{status})},now=()=>new Date().toISOString();
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const one=(db,q,...v)=>db.prepare(q).bind(...v).first(),all=async(db,q,...v)=>(await db.prepare(q).bind(...v).all()).results,run=(db,q,...v)=>db.prepare(q).bind(...v).run();
const str=(v,n)=>{if(typeof v!=='string'||!v.trim()||v.length>n)fail(400,'Complete the required fields');return v.trim()};
export const norm=v=>String(v??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
export function gtin(v){const s=String(v??'').trim();if(!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(s)||/^0+$/.test(s))return null;let sum=0;for(let i=s.length-2,j=0;i>=0;i--,j++)sum+=Number(s[i])*(j%2===0?3:1);return (10-sum%10)%10===Number(s.at(-1))?s.padStart(14,'0'):null}
const builtin=['gdx-assets.costco.com','bfasset.costco-static.com','images.costco-static.com','images.openfoodfacts.org'];
function hosts(env){return new Set([...builtin,...String(env.ATLAS_NOW_IMAGE_HOSTS||'').split(',').map(x=>x.trim().toLowerCase()).filter(x=>/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(x))])}
export function imageURL(value,host,env){let u;try{u=new URL(str(value,1500))}catch{fail(400,'Invalid image URL')};if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||u.hostname!==host||!hosts(env).has(u.hostname))fail(400,'Use a direct HTTPS image URL on the approved host');return u.href}
const active="g.active=1 AND (g.expires_at IS NULL OR g.expires_at>datetime('now'))";
export const validPhoto=p=>`NOT EXISTS(SELECT 1 FROM atlas_now_image_provenance ip WHERE ip.photo_id=${p}.photo AND NOT EXISTS(SELECT 1 FROM atlas_now_image_grants g WHERE g.id=ip.grant_id AND ${active}))`;
export const validPhotoId=id=>`NOT EXISTS(SELECT 1 FROM atlas_now_image_provenance ip WHERE ip.photo_id=${id} AND NOT EXISTS(SELECT 1 FROM atlas_now_image_grants g WHERE g.id=ip.grant_id AND ${active}))`;
export async function checkImageEdit(db,p,bar,brand,pack){if(!p?.photo)return;const ip=await one(db,'SELECT * FROM atlas_now_image_provenance WHERE photo_id=?',p.photo);if(ip&&(ip.gtin!==gtin(bar)||ip.brand_key!==norm(brand)||ip.pack_key!==norm(pack)))fail(409,'Remove the sourced image before changing barcode, brand or pack, or upload a new authorized photo');}
async function fetchImage(url,host,env){
 const checked=imageURL(url,host,env);
 const response=await fetch(checked,{redirect:'manual',headers:{Accept:'image/jpeg,image/png,image/webp'},signal:AbortSignal.timeout(10000)});
 const mime=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase(),len=response.headers.get('content-length');
 if(!response.ok||![ 'image/jpeg','image/png','image/webp'].includes(mime)||len!==null&&Number(len)>500000||!response.body){await response.body?.cancel();fail(422,'Source did not return a supported image under 500 KB (redirects disabled)')}
 const reader=response.body.getReader(),chunks=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>500000){await reader.cancel();fail(422,'Image exceeds 500 KB')}chunks.push(value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(total);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}
 const sig=mime==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes.at(-2)===255&&bytes.at(-1)===217:mime==='image/png'?String.fromCharCode(...bytes.slice(1,4))==='PNG'&&bytes[0]===137&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10:String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';
 if(!sig||total<20)fail(422,'Invalid image signature');return {mime,bytes:bytes.buffer}
}
// Open Food Facts: public barcode lookup, with exact pack and contributor attribution.
async function openFoodRecord(p,grant,env){
 const code=String(p.barcode).trim();
 const endpoint='https://world.openfoodfacts.org/api/v2/product/'+code+'.json?fields=code,brands,quantity,images';
 const r=await fetch(endpoint,{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{'User-Agent':'AtlasNOW/0.30.1 (https://app.atlascargo.vip; commercial product image lookup)','Accept':'application/json'}});
 if(r.status===404){await r.body?.cancel();return null}
 if(!r.ok){await r.body?.cancel();fail(422,'Barcode lookup unavailable')}
 const length=Number(r.headers.get('content-length')||0);if(length>500000){await r.body?.cancel();fail(422,'Barcode response too large')}
 const reader=r.body.getReader();let total=0,value='';const dec=new TextDecoder();
 try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.length;if(total>500000){await reader.cancel();fail(422,'Barcode response too large')}value+=dec.decode(x.value,{stream:true})}}finally{reader.releaseLock()}
 const product=JSON.parse(value+dec.decode()).product;
 if(!product||gtin(product.code)!==gtin(code)||norm(product.brands)!==norm(p.brand)||norm(product.quantity)!==norm(p.pack))return null;
 const images=product.images||{},key=['front_en','front_es',...Object.keys(images).filter(k=>/^front_[a-z]{2}$/.test(k))].find(k=>images[k]?.imgid);
 if(!key)return null;const image=images[key],raw=images[String(image.imgid)],uploader=raw?.uploader;
 if(typeof uploader!=='string'||!uploader.trim()||uploader.length>100||!/^\d+$/.test(String(image.imgid))||!/^\d+$/.test(String(image.rev))||!/^\d{8,14}$/.test(String(product.code)))return null;
 const barcode=String(product.code),folder=barcode.length>8?barcode.replace(/^(...)(...)(...)(.*)$/,'$1/$2/$3/$4'):barcode;
 const url='https://images.openfoodfacts.org/images/products/'+folder+'/'+key+'.'+image.rev+'.400.jpg';
 return {url,host:grant.host,name:grant.name,credit:'Photo: '+uploader+' / Open Food Facts · CC BY-SA 3.0'};
}
async function attach(db,env,actor,id,grantId){
 const p=await one(db,'SELECT * FROM atlas_now_products WHERE id=?',id);if(!p)return {id,state:'not_found'};
 if(p.photo)return {id,state:'already_has_image'};const code=gtin(p.barcode),brand=norm(p.brand),pack=norm(p.pack);
 if(!code||!brand||!pack)return {id,state:'needs_barcode_pack'};
 const rows=await all(db,`SELECT f.*,g.host,g.credit,g.name FROM atlas_now_image_feed f JOIN atlas_now_image_grants g ON g.id=f.grant_id WHERE f.gtin=? AND f.brand_key=? AND f.pack_key=? AND ${active} AND g.id=? LIMIT 2`,code,brand,pack,grantId);
 const grant=await one(db,`SELECT * FROM atlas_now_image_grants g WHERE g.id=? AND ${active}`,grantId);
 if(!grant)return {id,state:'changed_refresh'};
 let record=rows[0];
 if(grant.host==='images.openfoodfacts.org'){try{record=await openFoodRecord(p,grant,env)}catch{return {id,state:'lookup_unavailable'}}}
 if(!record)return {id,state:'no_exact_match'};
 let image;try{image=await fetchImage(record.url,record.host,env)}catch{return {id,state:'image_unavailable'}}
 const photo=crypto.randomUUID(),version=now()+'-'+crypto.randomUUID(),ts=now();
 const predicate=`EXISTS(SELECT 1 FROM atlas_now_products p WHERE p.id=? AND p.updated_at=? AND p.photo IS NULL) AND EXISTS(SELECT 1 FROM atlas_now_image_grants g WHERE g.id=? AND ${active})`;
 const statements=[
 db.prepare('INSERT INTO atlas_now_photos(id,mime,bytes) SELECT ?,?,? WHERE '+predicate).bind(photo,image.mime,image.bytes,id,p.updated_at,grantId),
 db.prepare('INSERT INTO atlas_now_image_provenance(photo_id,grant_id,source_url,gtin,brand_key,pack_key,credit,cached_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM atlas_now_photos WHERE id=?)').bind(photo,grantId,record.url,code,brand,pack,record.credit,ts,photo),
 db.prepare('UPDATE atlas_now_products SET photo=?,updated_at=? WHERE id=? AND updated_at=? AND photo IS NULL AND EXISTS(SELECT 1 FROM atlas_now_photos WHERE id=?)').bind(photo,version,id,p.updated_at,photo),
 db.prepare("INSERT INTO atlas_now_audit(entity_id,action,actor,at,note) SELECT id,'image_sourced',?,?,? FROM atlas_now_products WHERE id=? AND updated_at=?").bind(actor.id,ts,'Exact GTIN, brand and pack matched · '+record.name,id,version)];
 const result=await db.batch(statements);return {id,state:result[2].meta.changes===1?'attached':'changed_refresh'}
}
export async function imageRoute(key,method,req,env,body,actor){
 const db=env.MARKET_DB,owner=actor.role==='owner';
 if(key==='images/status'&&method==='GET'){
  return json({owner,hosts:[...hosts(env)],grants:await all(db,`SELECT g.id,g.name,g.host,g.credit,g.expires_at,g.active,CASE WHEN ${active} THEN 1 ELSE 0 END AS usable,(SELECT COUNT(*) FROM atlas_now_image_feed f WHERE f.grant_id=g.id) AS rows FROM atlas_now_image_grants g ORDER BY g.created_at DESC LIMIT 50`),provenance:await all(db,`SELECT p.id,ip.credit,g.name AS source,CASE WHEN ${active} THEN 1 ELSE 0 END AS usable FROM atlas_now_products p JOIN atlas_now_image_provenance ip ON ip.photo_id=p.photo JOIN atlas_now_image_grants g ON g.id=ip.grant_id`)});
 }
 if(method!=='POST')return null;const b=await body(req,750000);
 if(key==='images/grant'){
  if(!owner)fail(403,'Owner access required');if(b.authorized!==true)fail(400,'Confirm written rights for retrieval, display and storage');
  const host=str(b.host,200).toLowerCase(),name=host==='images.openfoodfacts.org'?'Open Food Facts':str(b.name,100),ref=str(b.reference,500),credit=host==='images.openfoodfacts.org'?'Open Food Facts · CC BY-SA 3.0':str(b.credit,300);
  if(!hosts(env).has(host))fail(400,'Host is not enabled for image retrieval');
  const expires=b.expires_at?str(b.expires_at,10):null;if(expires&&(!/^\d{4}-\d{2}-\d{2}$/.test(expires)||!Number.isFinite(Date.parse(expires))||expires<=now().slice(0,10)))fail(400,'Enter a future expiration date');
  const id=crypto.randomUUID();await run(db,'INSERT INTO atlas_now_image_grants(id,name,host,reference,credit,expires_at,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)',id,name,host,ref,credit,expires?expires+' 00:00:00':null,actor.id,now());return json({id},201)
 }
 if(key==='images/import'){
  if(!owner)fail(403,'Owner access required');const id=str(b.grant_id,64),g=await one(db,`SELECT * FROM atlas_now_image_grants g WHERE id=? AND ${active}`,id);if(!g)fail(400,'Select an active approved source');if(g.host==='images.openfoodfacts.org')fail(400,'Open Food Facts uses direct barcode lookup, not a feed import');
  if(!Array.isArray(b.rows)||!b.rows.length||b.rows.length>100)fail(400,'Import 1–100 rows per batch');
  const map=new Map();for(const r of b.rows){const code=gtin(r.gtin??r.barcode),brand=norm(str(r.brand,100)),pack=norm(str(r.pack,100)),url=imageURL(r.image_url,g.host,env);if(!code)fail(400,'Every row needs an exact valid GTIN');
  const k=JSON.stringify([code,brand,pack]);if(map.has(k)&&map.get(k).url!==url)fail(400,'Conflicting images for same exact product');map.set(k,{code,brand,pack,url})}
  const statements=[...map.values()].map(r=>db.prepare(`INSERT INTO atlas_now_image_feed(grant_id,gtin,brand_key,pack_key,url) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM atlas_now_image_grants g WHERE g.id=? AND ${active}) ON CONFLICT(grant_id,gtin,brand_key,pack_key) DO UPDATE SET url=excluded.url`).bind(id,r.code,r.brand,r.pack,r.url,id));
  const result=await db.batch(statements);return json({imported:result.reduce((n,x)=>n+x.meta.changes,0)})
 }
 if(key==='images/find'){
  const id=str(b.grant_id,64);if(!Array.isArray(b.ids)||!b.ids.length||b.ids.length>5)fail(400,'Select 1–5 products per request');
  if(!await one(db,`SELECT * FROM atlas_now_image_grants g WHERE id=? AND ${active}`,id))fail(400,'No active image permission');
  const ids=[...new Set(b.ids.map(x=>str(x,100)))];return json({results:await Promise.all(ids.map(p=>attach(db,env,actor,p,id)))})
 }
 if(key==='images/revoke'){
  if(!owner)fail(403,'Owner access required');const id=str(b.grant_id,64);
  await db.batch([db.prepare('UPDATE atlas_now_image_grants SET active=0 WHERE id=?').bind(id),db.prepare("UPDATE atlas_now_products SET photo=NULL,published=0,updated_at=? WHERE photo IN(SELECT photo_id FROM atlas_now_image_provenance WHERE grant_id=?)").bind(now()+'-'+crypto.randomUUID(),id),db.prepare('DELETE FROM atlas_now_image_feed WHERE grant_id=?').bind(id)]);
  // Delete provenance and cached bytes together, after references have been removed.
  const rows=await all(db,'SELECT photo_id FROM atlas_now_image_provenance WHERE grant_id=?',id);
  for(let i=0;i<rows.length;i+=40){await db.batch(rows.slice(i,i+40).flatMap(r=>[db.prepare('DELETE FROM atlas_now_image_provenance WHERE photo_id=?').bind(r.photo_id),db.prepare('DELETE FROM atlas_now_photos WHERE id=?').bind(r.photo_id)]))}
  return json({ok:true})
 }
 if(key==='images/detach'){
  const id=str(b.id,100);const p=await one(db,'SELECT p.* FROM atlas_now_products p JOIN atlas_now_image_provenance ip ON ip.photo_id=p.photo WHERE p.id=?',id);if(!p)fail(404,'No sourced image to remove');
  await db.batch([db.prepare('UPDATE atlas_now_products SET photo=NULL,published=0,updated_at=? WHERE id=? AND updated_at=?').bind(now()+'-'+crypto.randomUUID(),id,p.updated_at),db.prepare('DELETE FROM atlas_now_image_provenance WHERE photo_id=? AND NOT EXISTS(SELECT 1 FROM atlas_now_products WHERE photo=?)').bind(p.photo,p.photo),db.prepare('DELETE FROM atlas_now_photos WHERE id=? AND NOT EXISTS(SELECT 1 FROM atlas_now_products WHERE photo=?)').bind(p.photo,p.photo)]);return json({ok:true})
 }
 return null
}

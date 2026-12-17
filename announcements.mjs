import {vapid,enqueuePush,processPushQueue} from './web-push.mjs';
const json=x=>Response.json(x,{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
const now=()=>new Date().toISOString();
const idOk=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const categories=['sale','discount','freight','service','general'],audiences=['all','plus','freight'],links=['none','market360','freight360','plus','calendar','help'];
const plain=(x,max)=>{if(typeof x!=='string'||!x.trim()||x.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(x))fail(400,'Enter both languages within the field limits');return x.trim()};
const eligible=(alias='a')=>`(${alias}.audience='all' OR (${alias}.audience='plus' AND c.membership_active=1) OR (${alias}.audience='freight' AND EXISTS(SELECT 1 FROM atlas_freight_requests f WHERE f.customer_id=c.id)))`;
const visible=(alias='a')=>`${alias}.state='published' AND ${alias}.published_at<=? AND ${alias}.expires_at>?`;
function fields(b){
 if(!categories.includes(b.category)||!audiences.includes(b.audience)||!links.includes(b.cta))fail(400,'Invalid category, audience or destination');
 const title_es=plain(b.title_es,80),title_en=plain(b.title_en,80),body_es=plain(b.body_es,1000),body_en=plain(b.body_en,1000);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(b.expires||''))fail(400,'Choose last valid day in Colombia');
 const d=new Date(b.expires+'T23:59:59.999-05:00');
 if(!Number.isFinite(d.getTime())||new Date(d.getTime()-5*3600000).toISOString().slice(0,10)!==b.expires||d.getTime()>Date.now()+181*86400000)fail(400,'Choose a valid expiry within 180 days');
 return {category:b.category,audience:b.audience,title_es,title_en,body_es,body_en,cta:b.cta,expires_at:d.toISOString(),push_requested:b.device_push===true?1:0};
}
const cols=['category','audience','title_es','title_en','body_es','body_en','cta','expires_at','push_requested'];
export async function announcementFeed(db,who){
 const ts=now(),{results}=await db.prepare(`SELECT a.id,a.category,a.title_es,a.title_en,a.body_es,a.body_en,a.cta,a.published_at,a.expires_at,r.read_at
 FROM atlas_announcements a JOIN atlas_customers c ON c.id=?
 LEFT JOIN atlas_announcement_reads r ON r.announcement_id=a.id AND r.customer_id=c.id
 WHERE ${visible()} AND ${eligible()} ORDER BY a.published_at DESC,a.id DESC LIMIT 20`).bind(who.id,ts,ts).all();
 return results.map(a=>({event_id:'announcement:'+a.id,kind:'announcement',entity_id:a.id,category:a.category,state:'published',title_es:a.title_es,title_en:a.title_en,body_es:a.body_es,body_en:a.body_en,cta:a.cta,occurred_at:a.published_at,expires_at:a.expires_at,read_at:a.read_at,is_current:true}));
}
export function announcementReadStatements(db,who,ids,ts){
 const valid=ids.filter(x=>x.startsWith('announcement:')).map(x=>x.slice(13)).filter(idOk);
 const out=[];
 for(let i=0;i<valid.length;i+=40){const group=valid.slice(i,i+40);out.push(db.prepare(`INSERT OR IGNORE INTO atlas_announcement_reads(announcement_id,customer_id,read_at)
 SELECT a.id,c.id,? FROM atlas_announcements a JOIN atlas_customers c ON c.id=?
 WHERE ${visible()} AND ${eligible()} AND a.id IN (${group.map(()=>'?').join(',')})`).bind(ts,who.id,ts,ts,...group))}
 return out;
}
export async function announcementAdmin(p,m,req,env,body,ctx){
 const prefix='/api/admin/announcements';if(p!==prefix&&!p.startsWith(prefix+'/'))return null;
 if(m!=='GET'&&req.headers.get('origin')!==new URL(req.url).origin)fail(403,'Invalid origin');
 const db=env.MARKET_DB;
 if(p===prefix&&m==='GET'){
  const ts=now(),[list,counts]=await Promise.all([db.prepare(`SELECT a.*,(SELECT COUNT(*) FROM atlas_announcement_reads r WHERE r.announcement_id=a.id) AS reads,(SELECT COUNT(*) FROM atlas_announcement_push j WHERE j.announcement_id=a.id) AS push_total,(SELECT COUNT(*) FROM atlas_announcement_push j WHERE j.announcement_id=a.id AND j.state IN ('pending','sending')) AS push_pending,(SELECT COUNT(*) FROM atlas_announcement_push j WHERE j.announcement_id=a.id AND j.state='accepted') AS push_accepted,(SELECT COUNT(*) FROM atlas_announcement_push j WHERE j.announcement_id=a.id AND j.state IN ('failed','unknown','skipped')) AS push_other FROM atlas_announcements a ORDER BY a.updated_at DESC,a.id DESC LIMIT 100`).all(),
    db.prepare(`SELECT COUNT(*) AS all_count,COALESCE(SUM(CASE WHEN c.membership_active=1 THEN 1 ELSE 0 END),0) AS plus_count,COALESCE(SUM(CASE WHEN EXISTS(SELECT 1 FROM atlas_freight_requests f WHERE f.customer_id=c.id) THEN 1 ELSE 0 END),0) AS freight_count FROM atlas_customers c`).first()]);
  return json({items:list.results,counts,now:ts,push_configured:!!vapid(env)});
 }
 if(m!=='POST')fail(405,'Method not allowed');
 const b=await body(req);if(!idOk(b.id)||!Number.isSafeInteger(b.revision)||b.revision<0)fail(400,'Invalid announcement reference');
 const old=await db.prepare('SELECT * FROM atlas_announcements WHERE id=?').bind(b.id).first();
 if(p===prefix+'/withdraw'){
  if(b.confirm!==true)fail(400,'Confirm withdrawal');
  if(old?.state==='withdrawn')return json({item:old});
  if(!old||old.state!=='published'||old.revision!==b.revision)fail(409,'Announcement changed; refresh');
  const ts=now(),r=await db.prepare("UPDATE atlas_announcements SET state='withdrawn',withdrawn_at=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=? AND state='published'").bind(ts,ts,b.id,b.revision).run();
  if(!r.meta.changes)fail(409,'Announcement changed; refresh');
  return json({item:await db.prepare('SELECT * FROM atlas_announcements WHERE id=?').bind(b.id).first()});
 }
 if(p!==prefix+'/save'&&p!==prefix+'/publish')fail(404,'Not found');
 const publish=p.endsWith('/publish'),f=fields(b),ts=now();
 if(publish&&f.push_requested&&!vapid(env))fail(409,'Device push is not configured. Uncheck device push or run its one-time setup.');
 if(publish&&b.confirm!==true)fail(400,'Review and confirm publication');
 // Identical retry from the same editor revision is safe, including a response lost after publish.
 const state=publish?'published':'draft';
 if(old&&old.state===state&&old.revision===b.revision+1&&cols.every(k=>old[k]===f[k]))return json({item:old});
 if(publish&&f.expires_at<=ts)fail(400,'Expiry must be in the future');
 if(old&&(old.state!=='draft'||old.revision!==b.revision)||!old&&b.revision!==0)fail(409,'Announcement changed; refresh or start a new draft');
 let stmt;
 if(old)stmt=db.prepare(`UPDATE atlas_announcements SET ${cols.map(k=>k+'=?').join(',')},state=?,published_at=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=? AND state='draft'`).bind(...cols.map(k=>f[k]),state,publish?ts:null,ts,b.id,b.revision);
 else stmt=db.prepare(`INSERT OR IGNORE INTO atlas_announcements(id,${cols.join(',')},state,created_at,updated_at,published_at) VALUES(?,${cols.map(()=>'?').join(',')},?,?,?,?)`).bind(b.id,...cols.map(k=>f[k]),state,ts,ts,publish?ts:null);
 const r=publish&&f.push_requested?(await db.batch([stmt,enqueuePush(db,b.id,b.revision+1,ts)]))[0]:await stmt.run();
 if(!r.meta.changes)fail(409,'Announcement changed; refresh');
 if(publish&&f.push_requested&&ctx?.waitUntil)ctx.waitUntil(processPushQueue(env).catch(()=>null));
 return json({item:await db.prepare('SELECT * FROM atlas_announcements WHERE id=?').bind(b.id).first()});
}

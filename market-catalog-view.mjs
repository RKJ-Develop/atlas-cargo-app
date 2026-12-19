import {visible} from './commerce.mjs';
import {diversify,TOP_COUNT,FAMILY_PLAN,familyOf} from './market-variety.mjs';
// Capped response prevents unbounded payloads; older items remain available in
// search within the 5,000 active records, and existing orders use their snapshots.
export async function catalogView(db){
 const {results}=await db.prepare(`SELECT c.*,p.purchases,p.best_seller AS is_best_seller,p.reviews_count FROM market_catalog c
 LEFT JOIN market_popularity p ON c.asin=p.asin AND p.observed_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')
 WHERE ${visible.replaceAll('active','c.active').replaceAll('direct_verified_at','c.direct_verified_at').replaceAll('country_observed_at','c.country_observed_at')} ORDER BY c.id LIMIT 5000`).all();
 // Existing 0.32/0.33 discovery results: use a bounded recent history when no new durable observation exists.
 const legacy=await db.prepare("SELECT records,created_at FROM market_catalog_jobs WHERE kind='discovery' AND state='done' AND created_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days') ORDER BY created_at DESC LIMIT 20").all();
 const observed=new Map();
 for(const j of legacy.results){try{for(const x of JSON.parse(j.records)){if(Number.isSafeInteger(x.bought_in_past_month)&&x.bought_in_past_month>0&&!observed.has(x.asin))observed.set(x.asin,x.bought_in_past_month)}}catch{}}
 for(const r of results){if(!r.purchases&&observed.has(r.asin))r.purchases=observed.get(r.asin)}
 const featured=diversify(results),ids=new Set(featured.map(x=>x.id));
 const remainder=results.filter(x=>!ids.has(x.id)).sort((a,b)=>(b.purchases||0)-(a.purchases||0)||a.id-b.id);
 const familyCounts={};for(const r of featured)familyCounts[r.family]=(familyCounts[r.family]||0)+1;
 return {featured,rows:[...featured,...remainder],ids,stats:{target:TOP_COUNT,featured:featured.length,ranked:featured.filter(x=>x.purchases>0).length,active:results.length,excluded_from_discovery:results.length-featured.length,families:Object.keys(familyCounts).length,planned_families:FAMILY_PLAN.length,counts:familyCounts}};
}

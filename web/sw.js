const CACHE='atlas-alpha-announcements-v023';
const ASSETS=["./", "./index.html", "./atlas-v7.css?v=announcements023", "./assistant-knowledge.js?v=announcements023", "./atlas-commerce.js?v=announcements023", "./manifest.webmanifest", "./assets/v7/icon-192.png", "./assets/v7/icon-512.png", "./assets/v7/logo.webp", "./assets/v7/PHOTO-CREDITS.txt", "./assets/v7/home-freight.jpg", "./assets/v7/home-market.jpg", "./assets/v7/market-discover.jpg", "./assets/v7/market-request.jpg", "./assets/v7/market-cart.jpg", "./assets/v7/market-orders.jpg", "./assets/v7/market-help.jpg", "./assets/v7/market-account.jpg", "./assets/v7/freight-types.jpg", "./assets/v7/freight-quote.jpg", "./assets/v7/freight-calendar.jpg", "./assets/v7/freight-track.jpg", "./assets/v7/freight-help.jpg", "./assets/v7/category-vehicles.jpg", "./assets/v7/category-industrial.jpg", "./assets/v7/category-commercial.jpg", "./assets/v7/category-consolidated.jpg", "./assets/v7/freight-banner.jpg", "./assets/v7/headphones.jpg", "./assets/v7/laptop.jpg", "./assets/v7/airfryer.jpg", "./assets/v7/blender.jpg"];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>(k.startsWith('atlas-alpha-')||k.startsWith('atlas-direct-'))&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(new URL(e.request.url).pathname.startsWith('/api/'))return;if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;if(e.request.mode==='navigate'){e.respondWith(fetch(e.request).catch(()=>caches.match('./index.html')));return}if(ASSETS.some(p=>new URL(p,self.location.href).href===e.request.url))e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)))});

self.addEventListener('push',event=>{
 event.waitUntil((async()=>{let d;try{d=event.data?.json()}catch{return}if(d?.kind!=='atlas-announcement'||!d.id||typeof d.title!=='string'||typeof d.body!=='string'||!(Date.parse(d.expires_at)>Date.now()))return;
 await self.registration.showNotification(d.title.slice(0,80),{body:d.body.slice(0,180),icon:'./assets/v7/icon-192.png',badge:'./assets/v7/icon-192.png',tag:'atlas-announcement-'+d.id,data:{kind:'atlas-announcement'}})
 })())
});
self.addEventListener('notificationclick',event=>{
 if(event.notification.data?.kind!=='atlas-announcement')return;
 event.notification.close();event.waitUntil((async()=>{const all=await self.clients.matchAll({type:'window',includeUncontrolled:true});const same=all.find(c=>{const u=new URL(c.url);return u.origin===self.location.origin&&['/','/index.html'].includes(u.pathname)});if(same){await same.focus();same.postMessage({kind:'atlas-open-announcements'})}else await self.clients.openWindow(new URL('./?announcements=1',self.location.href).href)})())
});

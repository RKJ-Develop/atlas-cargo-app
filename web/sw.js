const CACHE='atlas-alpha-now-v0301';
const ASSETS=["./now.css?v=0301","./now-customer.js?v=0301","./cargo-qr.js?v=030","./assets/v7/home-now.jpg","./staff.css?v=029","./atlas-guides.js?v=030","./logistics.css?v=029","./logistics-shared.js?v=029","./logistics-customer.js?v=029","./", "./index.html", "./atlas-v7.css?v=freight029", "./assistant-knowledge.js?v=freight029", "./atlas-commerce.js?v=now0301", "./freight-map.css?v=029", "./freight-map-shared.js?v=029", "./freight-quote-ui.js?v=029", "./freight-cad.js?v=029", "./freight-customer.js?v=029", "./manifest.webmanifest", "./assets/v7/icon-192.png", "./assets/v7/icon-512.png", "./assets/v7/logo.webp", "./assets/v7/atlas-orbit-024.webp", "./assets/v7/PHOTO-CREDITS.txt", "./assets/v7/home-freight.jpg", "./assets/v7/home-market.jpg", "./assets/v7/market-discover.jpg", "./assets/v7/market-request.jpg", "./assets/v7/market-cart.jpg", "./assets/v7/market-orders.jpg", "./assets/v7/market-help.jpg", "./assets/v7/market-account.jpg", "./assets/v7/freight-types.jpg", "./assets/v7/freight-quote.jpg", "./assets/v7/freight-calendar.jpg", "./assets/v7/freight-track.jpg", "./assets/v7/freight-help.jpg", "./assets/v7/category-vehicles.jpg", "./assets/v7/category-industrial.jpg", "./assets/v7/category-commercial.jpg", "./assets/v7/category-consolidated.jpg", "./assets/v7/freight-banner.jpg", "./assets/v7/headphones.jpg", "./assets/v7/laptop.jpg", "./assets/v7/airfryer.jpg", "./assets/v7/blender.jpg"];
const VIDEO='./assets/v7/atlas-orbit-024-fast.mp4';
const VIDEO_URL=new URL(VIDEO,self.location.href).href;
// The video is optional: the storefront's precache remains successful even
// if downloading the launch animation fails or is slow.
async function warmLaunchVideo(cache){
 if(self.navigator?.connection?.saveData)return;
 const controller=new AbortController(),deadline=setTimeout(()=>controller.abort(),4000);
 try{const r=await fetch(VIDEO_URL,{signal:controller.signal});if(r.status===200&&!r.headers.has('Content-Range'))await cache.put(VIDEO_URL,r)}catch{}finally{clearTimeout(deadline)}
}
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(async c=>{await c.addAll(ASSETS);await warmLaunchVideo(c)}).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>(k.startsWith('atlas-alpha-')||k.startsWith('atlas-direct-'))&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
// Media elements, especially Safari, use byte ranges. A cached full response
// must be sliced when Range is present rather than blindly returned as 200.
async function launchVideoResponse(request){
 const cache=await caches.open(CACHE),full=await cache.match(VIDEO_URL);
 if(!full){
  try{const response=await fetch(request);if(response.status===200&&!response.headers.has('Content-Range'))await cache.put(VIDEO_URL,response.clone()).catch(()=>{});return response}
  catch{return new Response(null,{status:503,statusText:'Launch video unavailable'})}
 }
 const range=request.headers.get('range');
 if(!range)return full;
 const m=/^bytes=(\d*)-(\d*)$/i.exec(range.trim());
 if(!m||(!m[1]&&!m[2]))return fetch(request);
 const data=await full.arrayBuffer(),n=data.byteLength;
 let first,last;
 if(!m[1]){const suffix=Number(m[2]);first=Math.max(0,n-suffix);last=n-1}
 else{first=Number(m[1]);last=m[2]?Math.min(Number(m[2]),n-1):n-1}
 if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first<0||first>=n||last<first)
  return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+n,'Accept-Ranges':'bytes'}});
 return new Response(data.slice(first,last+1),{status:206,headers:{'Content-Type':'video/mp4','Content-Length':String(last-first+1),'Content-Range':'bytes '+first+'-'+last+'/'+n,'Accept-Ranges':'bytes'}});
}
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(u.pathname.startsWith('/api/')||e.request.method!=='GET'||u.origin!==self.location.origin)return;
 if(e.request.mode==='navigate'){if(['/staff.html','/market-admin.html'].includes(u.pathname)){e.respondWith(fetch(e.request).catch(()=>new Response('Atlas staff workspace requires an internet connection. / El área del equipo requiere conexión a internet.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}})));return}e.respondWith(fetch(e.request).catch(()=>caches.match('./index.html')));return}
 if(u.href===VIDEO_URL){e.respondWith(launchVideoResponse(e.request));return}
 if(ASSETS.some(p=>new URL(p,self.location.href).href===u.href))e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)))
});

self.addEventListener('push',event=>{
 event.waitUntil((async()=>{let d;try{d=event.data?.json()}catch{return}if(d?.kind!=='atlas-announcement'||!d.id||typeof d.title!=='string'||typeof d.body!=='string'||!(Date.parse(d.expires_at)>Date.now()))return;
 await self.registration.showNotification(d.title.slice(0,80),{body:d.body.slice(0,180),icon:'./assets/v7/icon-192.png',badge:'./assets/v7/icon-192.png',tag:'atlas-announcement-'+d.id,data:{kind:'atlas-announcement'}})
 })())
});
self.addEventListener('notificationclick',event=>{
 if(event.notification.data?.kind!=='atlas-announcement')return;
 event.notification.close();event.waitUntil((async()=>{const all=await self.clients.matchAll({type:'window',includeUncontrolled:true});const same=all.find(c=>{const u=new URL(c.url);return u.origin===self.location.origin&&['/','/index.html'].includes(u.pathname)});if(same){await same.focus();same.postMessage({kind:'atlas-open-announcements'})}else await self.clients.openWindow(new URL('./?announcements=1',self.location.href).href)})())
});

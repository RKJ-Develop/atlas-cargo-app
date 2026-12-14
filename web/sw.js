const CACHE='atlas-alpha-v2';
const ASSETS=['./','./index.html','./atlas-v2.css','./atlas-v2.js','./manifest.webmanifest','./assets/icon-192.png','./assets/icon-512.png','./assets/atlas-original.webp',...['headphones','laptop','airfryer','blender','ocean'].map(n=>'./assets/demo/'+n+'.webp')];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('atlas-alpha-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;if(e.request.mode==='navigate'){e.respondWith(fetch(e.request).catch(()=>caches.match('./index.html')));return}if(ASSETS.some(p=>new URL(p,self.location.href).href===e.request.url))e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)))});

const C='cms-v22';
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(async c=>{for(const u of ['./','index.html','seed.json','manifest.webmanifest','icon-192.png']){try{const r=await fetch(u,{cache:'reload'});if(r.ok)await c.put(u,r)}catch(x){}}}));self.skipWaiting()});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return;
e.respondWith(fetch(r).then(x=>{if(x.ok){const y=x.clone();caches.open(C).then(c=>c.put(r,y))}return x}).catch(()=>caches.match(r,{ignoreSearch:true}).then(m=>m||caches.match('./'))))});

const C='clinic-site-v6';
const SHELL=['./','index.html','icon-192.png','icon-512.png','apple-touch-icon.png','manifest.webmanifest','jameel.woff','kasheeda.woff'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(async c=>{for(const u of SHELL){try{const r=await fetch(u,{cache:'reload'});if(r&&r.ok&&!r.redirected)await c.put(u,r.clone());if(u==='./'&&r&&r.ok)await c.put('index.html',r.clone())}catch(x){}}}));self.skipWaiting()});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C&&k!=='jam1'&&k!=='stimg1').map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
const offPage=async c=>(await c.match('./'))||(await c.match('index.html'))||(await c.match(self.registration.scope))||new Response('offline',{status:503});
self.addEventListener('fetch',e=>{
 const r=e.request;if(r.method!=='GET')return;const u=new URL(r.url);
 if(u.origin!==location.origin&&!/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname))return;
 if(/version\.json$/.test(u.pathname)||u.search.indexOf('nocache')>=0)return;
 if(r.mode==='navigate'){
  e.respondWith(caches.open(C).then(async c=>{
   const m=(await c.match('./'))||(await c.match('index.html'));
   const f=fetch(r).then(x=>{if(x&&x.ok&&!x.redirected){c.put('./',x.clone());c.put('index.html',x.clone())}return x}).catch(()=>null);
   const x=await Promise.race([f,new Promise(res=>setTimeout(()=>res(null),m?2500:15000))]);
   if(x)return x;if(m){e.waitUntil(f);return m}
   const y=await f;return y||offPage(c)}));return}
 e.respondWith(caches.open(C).then(c=>c.match(r,{ignoreSearch:true}).then(m=>{
  const f=fetch(r).then(x=>{if(x&&x.ok)c.put(r,x.clone());return x}).catch(()=>null);
  if(m){e.waitUntil(f);return m}
  return f.then(x=>x||new Response('',{status:504}))
 })))});

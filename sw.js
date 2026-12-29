/* پرانی کیش صاف کر کے خود کو ہٹا دیتا ہے؛ IndexedDB/ڈیٹا کو ہاتھ نہیں لگاتا */
self.addEventListener('install',function(){self.skipWaiting()});
self.addEventListener('activate',function(e){e.waitUntil((async function(){try{var k=await caches.keys();await Promise.all(k.map(function(n){return caches.delete(n)}))}catch(x){}try{await self.registration.unregister()}catch(x){}})())});

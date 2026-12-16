'use strict';
importScripts('./release.js');
const scope=self.registration.scope;
const prefix='yarya-damane|'+new URL(scope).pathname+'|';
const cacheName=prefix+DAMANE_RELEASE.id;
const files=DAMANE_RELEASE.files.map(file=>new URL(file,scope).href);
const known=new Set(files);
const start=new URL('index.html',scope).href;
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const alreadyStored=await caches.has(cacheName);
    const cache=await caches.open(cacheName);
    try {await cache.addAll(files.map(url=>new Request(url,{cache:'reload'})));}
    catch(error) {if(!alreadyStored) await caches.delete(cacheName);throw error;}
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(key=>key.startsWith(prefix)&&key!==cacheName).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('message',event=>{
  if(event.data==='damane-release') event.ports[0]?.postMessage(DAMANE_RELEASE.id);
});
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET' || url.origin!==self.location.origin || !url.href.startsWith(scope)) return;
  url.search='';url.hash='';
  let key=url.href;
  if(req.mode==='navigate') {
    if(key===scope) key=start;
    for(const folder of ['offline/bingo/','offline/profile/']) {
      const dir=new URL(folder,scope).href;
      if(key===dir.slice(0,-1)) {
        event.respondWith(Response.redirect(dir+new URL(req.url).search,308));return;
      }
      if(key===dir) key=dir+'index.html';
    }
  }
  if(!known.has(key)) return; // Network requests and release checks bypass the app cache.
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    return await cache.match(key) || fetch(req);
  })());
});

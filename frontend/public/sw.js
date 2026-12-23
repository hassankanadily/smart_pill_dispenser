/* App shell only. Do not store private API responses or credentials. */
const CACHE_NAME='pill-shell-dev';
const PRECACHE=[];
self.addEventListener('install',event=>event.waitUntil((async()=>{
 if(PRECACHE.length){const c=await caches.open(CACHE_NAME);await c.addAll(PRECACHE);}
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const keys=await caches.keys();await Promise.all(keys.filter(k=>k.startsWith('pill-shell-')&&k!==CACHE_NAME).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api')||url.pathname==='/health'||!PRECACHE.length)return;
 if(event.request.mode==='navigate'){
   event.respondWith(fetch(event.request).catch(async()=>await caches.match('/index.html')||Response.error()));
 }else if(PRECACHE.includes(url.pathname)){
   event.respondWith(caches.match(url.pathname).then(c=>c||fetch(event.request)));
 }
});
self.addEventListener('push',event=>{
 let msg={};try{msg=event.data?.json()||{}}catch{}
 // Keep the server's generic, privacy-preserving notification copy.
 const title=typeof msg.title==='string'?msg.title:'Smart Pill Dispenser';
 const body=typeof msg.body==='string'?msg.body:'Open the dashboard for an update.';
 event.waitUntil(self.registration.showNotification(title,{body,icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',tag:typeof msg.tag==='string'?msg.tag:'pill-update',data:{url:'/#/notifications'}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
   const target=new URL('/#/notifications',self.location.origin).href;
   const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
   const existing=windows.find(c=>new URL(c.url).origin===self.location.origin);
   if(existing){await existing.navigate(target);await existing.focus();}
   else await self.clients.openWindow(target);
 })());
});

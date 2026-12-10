'use strict';

const prefix = 'pulso-vital-shell-';
const cacheName = prefix + '118';
const shell = new URL('./index.html', self.location.href);
const audioAssets = ['./aviso-descanso.mp3', './aviso-agua.mp3', './aviso-programado.mp3'];
const pdfAssets = ['./jspdf.umd.min.js', './programme-pdf.js', './pulso-journal.js?v=118', './pulso-cloud.js?v=118'];
const assets = [shell, ...audioAssets, ...pdfAssets, './manifest.webmanifest', './pulso-192.png', './pulso-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== shell.origin) return;
  const root = new URL('./', shell);
  if ([...audioAssets, ...pdfAssets].some(asset => url.href === new URL(asset, shell).href) && !request.headers.has('Range')) {
    event.respondWith(caches.open(cacheName).then(cache => cache.match(request)).then(response => response || fetch(request)));
    return;
  }
  if (request.mode === 'navigate' && (url.pathname === root.pathname || url.pathname === shell.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName);
      try {
        const response = await fetch(request,{cache:'no-store'});
        if (response.ok && !url.searchParams.has('demo')) await cache.put(shell,response.clone());
        return response;
      } catch {
        return (await cache.match(shell)) || Response.error();
      }
    })());
  }
});


self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const root=new URL('./',shell);
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const open=windows.find(client=>client.url.startsWith(root.href));
    if(open) await open.focus();
    else await self.clients.openWindow(root.href);
  })());
});

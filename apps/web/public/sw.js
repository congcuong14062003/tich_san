const namespace = 'tichsan-offline-1';

self.addEventListener('install', event => {
  event.waitUntil(caches.open(namespace).then(cache => cache.add('/offline.html')));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('tichsan-offline-') && key !== namespace)
    .map(key => caches.delete(key)))));
});

self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate' || new URL(event.request.url).pathname.startsWith('/api/')) return;
  event.respondWith(fetch(event.request).catch(() => caches.match('/offline.html')));
});

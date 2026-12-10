const CACHE_NAME = 'flash-archives-cache-v1';

self.addEventListener('install', (event) => {
    event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) {
        return;
    }

    const responsePromise = fetch(event.request, { cache: 'no-cache' }).then((response) => {
        if (response.ok && response.status !== 206) {
            const cacheUpdate = caches.open(CACHE_NAME).then((cache) => {
                return cache.put(event.request, response.clone());
            });
            event.waitUntil(cacheUpdate.catch((error) => {
                console.warn('Unable to update the offline cache:', error);
            }));
        }
        return response;
    }).catch((error) => {
        return caches.open(CACHE_NAME).then((cache) => cache.match(event.request)).then((cachedResponse) => {
            if (cachedResponse) {
                return cachedResponse;
            }
            throw error;
        });
    });
    event.respondWith(responsePromise);
});

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
});

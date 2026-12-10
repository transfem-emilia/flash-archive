const CACHE_NAME = 'flash-archives-cache-v1';
const RUFFLE_SCRIPT = '/ruffle/ruffle.js';

async function refreshRuffleRuntime() {
    const cache = await caches.open(CACHE_NAME);
    const scriptUrl = new URL(RUFFLE_SCRIPT, self.location.origin);
    const cachedScript = await cache.match(scriptUrl);
    const response = await fetch(scriptUrl, { cache: 'no-cache' });
    if (!response.ok) {
        throw new Error(`Failed to refresh Ruffle script: ${response.status}`);
    }

    const scriptText = await response.clone().text();
    const cachedScriptText = cachedScript ? await cachedScript.text() : null;
    const scriptChanged = scriptText !== cachedScriptText;
    if (scriptChanged) {
        await cache.put(scriptUrl, response.clone());
    }

    const wasmFiles = [...new Set(scriptText.match(/ruffle_web[^"'\\\s]*\.wasm/g) || [])];
    if (wasmFiles.length === 0) {
        console.warn('No Ruffle WASM assets found; they will be cached when requested.');
        return;
    }

    await Promise.all(wasmFiles.map(async (file) => {
        const wasmUrl = new URL(`/ruffle/${file}`, self.location.origin);
        if (!scriptChanged && await cache.match(wasmUrl)) {
            return;
        }

        const wasmResponse = await fetch(wasmUrl, { cache: 'no-cache' });
        if (!wasmResponse.ok) {
            throw new Error(`Failed to refresh Ruffle asset ${file}: ${wasmResponse.status}`);
        }
        await cache.put(wasmUrl, wasmResponse);
    }));
}

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.add('/'))
            .then(() => refreshRuffleRuntime())
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('fetch', (event) => {
    const requestUrl = new URL(event.request.url);
    if (event.request.method !== 'GET' || requestUrl.origin !== self.location.origin) {
        return;
    }

    if (event.request.mode === 'navigate' && requestUrl.pathname === '/') {
        event.waitUntil(
            refreshRuffleRuntime().catch((error) => {
                console.warn('Unable to refresh the Ruffle runtime:', error);
            })
        );
    }

    const cachedResponsePromise = caches.match(event.request);
    const responsePromise = cachedResponsePromise.then((cachedResponse) => {
        return cachedResponse || fetch(event.request);
    });
    event.respondWith(responsePromise);

    const isRuffleRuntimeAsset = requestUrl.pathname.startsWith('/ruffle/')
        && /\.(js|wasm)$/i.test(requestUrl.pathname);
    const isGameFile = requestUrl.pathname.startsWith('/swfs/');
    if (isRuffleRuntimeAsset || isGameFile) {
        event.waitUntil(
            cachedResponsePromise.then((cachedResponse) => {
                if (cachedResponse) {
                    return;
                }
                return responsePromise.then((response) => {
                    if (!response.ok || response.status === 206) {
                        return;
                    }
                    return caches.open(CACHE_NAME).then((cache) => {
                        return cache.put(event.request, response.clone());
                    });
                });
            })
        );
    }
});

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
});

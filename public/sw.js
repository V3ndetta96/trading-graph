// Trading Graph service worker: makes the app installable and lets it open without a
// connection. Only the app's own files are cached; market data (Binance, Coinbase,
// Hyperliquid) always goes straight to the network and is never stored here. The daily data
// files published with the app (data/*.json: M2, exchange rates, Bitcoin mining) are read from
// the network first, and the saved copy is used only without a connection.
const CACHE = 'tg-app-v2';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
            .then(() => self.clients.claim()),
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return; // market data and other sites: untouched

    if (req.mode === 'navigate' || url.pathname.includes('/data/')) {
        // The page itself and the daily data: the newest version when online, the saved one when offline.
        event.respondWith(
            fetch(req)
                .then((res) => {
                    if (res.ok) {
                        const copy = res.clone();
                        caches.open(CACHE).then((c) => c.put(req, copy));
                    }
                    return res;
                })
                .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./') : Response.error()))),
        );
        return;
    }

    // Scripts, styles, fonts, icons: served from the cache and refreshed in the background.
    event.respondWith(
        caches.open(CACHE).then((cache) =>
            cache.match(req).then((hit) => {
                const update = fetch(req)
                    .then((res) => {
                        if (res.ok) cache.put(req, res.clone());
                        return res;
                    })
                    .catch(() => hit);
                return hit || update;
            }),
        ),
    );
});

const CACHE_NAME = "drugcalc-v1";
const STATIC_ASSETS = [
  "./",
  "./index.html",
  "./app.js",
  "./manifest.json",
  "./drugs.json"
];

// 1. Install & cache core files
self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

// 2. Clean up old caches when updated
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// 3. Serve offline or update from network
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);

  // For drugs.json: try network first (to get latest drugs), fallback to offline cache
  if (url.pathname.endsWith("drugs.json")) {
    event.respondWith(
      fetch(event.request)
        .then(networkRes => {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
          return networkRes;
        })
        .catch(() => caches.match("./drugs.json"))
    );
    return;
  }

  // For HTML/JS/Manifest: serve from cache instantly, fallback to network
  event.respondWith(
    caches.match(event.request).then(cachedRes => cachedRes || fetch(event.request))
  );
});

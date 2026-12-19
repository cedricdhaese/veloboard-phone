// Veloboard phone app service worker: works offline with the last copy, and keeps downloads small.
const VERSION = "c22ca8da1e51";
const SHELL = "vb-shell-" + VERSION, DATA = "vb-data";
const SHELL_FILES = ["./", "index.html", "app.js", "pages.js", "motion.js", "style.css", "mobile.js", "mobile.css",
  "vendor/plotly.min.js", "assets/veloboard-icon-256.png", "assets/favicon-64.png", "manifest.webmanifest", "icon-192.png", "config.json"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("vb-shell-") && k !== SHELL).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // encrypted data files: a file never changes once published (changes get a new name)
  if (/\/d\/[0-9a-f]{16}\.bin$/.test(url.pathname) && !url.search) {
    e.respondWith(caches.open(DATA).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) c.put(req, r.clone());
      return r;
    }));
    return;
  }
  if (url.origin !== location.origin) return;
  if (req.mode === "navigate" || url.pathname.endsWith("/config.json")) {
    // the page itself: newest when online, the cached one when offline
    const as = req.mode === "navigate" ? "index.html" : "config.json";
    e.respondWith(fetch(req).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(SHELL).then((c) => c.put(as, copy)); } return r; })
      .catch(async () => (await caches.match(as, { ignoreSearch: true })) || caches.match("index.html")));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
});

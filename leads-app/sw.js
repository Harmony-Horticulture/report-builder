// =====================================================================
// Harmony Leads: lets the app go on a phone's home screen and open
// quickly. Always tries the internet first so updates show right away;
// the saved copy is only used with no connection. Lead data from
// Supabase is never stored here.
// =====================================================================
const CACHE = "hh-leads-app-v7";
const SHELL = [
  "./", "index.html", "app.css", "app.js", "manifest.webmanifest",
  "../css/app.css", "../js/config.js", "../vendor/supabase.min.js",
  "../assets/logo.png", "../assets/mark-reversed.png", "../assets/icon-192.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("hh-leads-app-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req, { cache: "no-cache" })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match("index.html")))
  );
});

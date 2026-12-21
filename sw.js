// =====================================================================
// Lets the app be added to a phone's home screen and open quickly.
// Always tries the internet first, so updates show up right away; the
// saved copy is only used when there is no connection.
// Supabase (logins, reports, photos) is never stored here.
// =====================================================================
const CACHE = "hh-reports-v93";
const SHELL = [
  "./", "index.html", "css/app.css", "css/report.css",
  "js/config.js", "js/demo-clients.js", "js/store.js", "js/render.js", "js/exports.js", "js/sample-data.js", "js/geo.js", "js/app.js", "js/bottomnav.js",
  "leads.html", "css/leads.css", "js/leads.js", "lead-report.html", "css/lead-report.css", "js/lead-report.js",
  "home.html", "css/home.css", "js/home.js", "home.webmanifest",
  "portal.html", "css/portal.css", "js/portal.js",
  "dashboard.html", "css/dashboard.css", "js/dashboard.js",
  "sops.html", "css/sops.css", "js/sops.js", "js/sop-doc.js",
  "statements.html", "css/statements.css", "js/statements.js", "js/statement-match.js", "js/xlsx-lite.js",
  "photos.html", "css/photos.css", "js/photos.js", "todos.html", "css/todos.css", "js/todos.js", "js/proposal-email.js", "js/push.js", "programs.html", "css/programs.css", "js/programs.js", "js/schedule.js", "js/program-doc.js",
  "flowers.html", "css/flowers.css", "js/flowers.js", "js/picker.js", "js/flower-calc.js", "js/flower-seed.js",
  "vendor/supabase.min.js", "assets/logo.png", "assets/logo-reversed.png", "assets/mark.png", "assets/mark-reversed.png",
  "assets/icon-192.png", "manifest.webmanifest",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("hh-reports-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    // "no-cache" asks GitHub Pages whether the file changed, instead of
    // using the browser's 10-minute copy, so updates show up right away
    fetch(req, { cache: "no-cache" })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match("index.html")))
  );
});

// Phone notifications (todo-reminders sends these when someone is tagged)
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || "Harmony Horticulture", {
      body: d.body || "", icon: "assets/icon-192.png", badge: "assets/icon-192.png", tag: d.tag || undefined, data: { url: d.url || "todos.html#mine" },
    }),
    self.navigator && self.navigator.setAppBadge && d.count ? self.navigator.setAppBadge(d.count).catch(() => {}) : null,
  ]));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "todos.html#mine", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => c.url.startsWith(self.registration.scope));
    if (open) return open.navigate(url).then((c) => (c || open).focus());
    return self.clients.openWindow(url);
  }));
});

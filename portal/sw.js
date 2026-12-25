// Service worker: keeps the portal's own files on the phone so it opens quickly
// on slow connections. It NEVER stores pupils' data or anything from Supabase.
const VERSION = "df-portal-v1";
const SHELL = [
  "./", "./index.html", "./portal.css", "./config.js", "./manifest.webmanifest",
  "./vendor/preact.module.js", "./vendor/hooks.module.js", "./vendor/htm.module.js", "./vendor/supabase.js", "./vendor/papaparse.min.js",
  "./js/app.js", "./js/lib.js", "./js/ui.js",
  "./js/screens/auth.js", "./js/screens/dashboard.js", "./js/screens/students.js", "./js/screens/guardians.js",
  "./js/screens/staff.js", "./js/screens/academics.js", "./js/screens/settings.js", "./js/screens/users.js",
  "./js/screens/importcsv.js", "./js/screens/audit.js", "./js/screens/account.js",
  "../assets/img/crest.png", "../assets/img/favicon.png", "../assets/img/bg/touch.jpg",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Only our own static files. Data requests (Supabase) always go to the network.
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  // Fresh copy when online, saved copy when offline.
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request).then((hit) => hit || caches.match("./index.html")))
  );
});

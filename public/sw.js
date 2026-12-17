/* global self, caches, fetch, URL, Response */
// Minimal service worker. It stores ONLY the static app shell: the offline
// page, the web manifest, the brand icons, and the fingerprinted build files
// under /assets. It never touches /api, non-GET requests, other origins, or
// any request that carries credentials headers. Page navigations always go to
// the network; the offline page is shown only when the network fails.
// No skipWaiting: a new version installs in the background and takes over on
// the next visit (when all old tabs have closed).
const VERSION = "usam-shell-v1";
const PRECACHE = [
  "/offline.html",
  "/site.webmanifest",
  "/brand/favicon-192.png",
  "/brand/icon-512.png",
  "/brand/apple-touch-icon-180.png",
];

function isCacheable(url) {
  if (url.origin !== self.location.origin) return false;
  const p = url.pathname;
  if (p === "/api" || p.startsWith("/api/")) return false;
  return p === "/offline.html" || p === "/site.webmanifest" || p.startsWith("/brand/") || p.startsWith("/assets/");
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(PRECACHE)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;
  if (req.headers.has("authorization")) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(() => caches.match("/offline.html").then((r) => r || Response.error())),
    );
    return;
  }
  if (!isCacheable(url)) return;
  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === "basic" && !res.headers.has("set-cookie")) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});

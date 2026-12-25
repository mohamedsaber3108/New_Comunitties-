/* global self, caches, fetch, URL, Response, clients */
// Minimal service worker. It stores ONLY the static app shell: the offline
// page, the web manifest, the brand icons, and the fingerprinted build files
// under /assets. It never touches /api, non-GET requests, other origins, or
// any request that carries credentials headers. Page navigations always go to
// the network; the offline page is shown only when the network fails.
// A new version installs in the background and waits. It takes over on the
// next visit, or when the person clicks "Reload" on the update toast (the
// page then sends SKIP_WAITING). Nothing here skips waiting on its own.
// Push: shows a minimal notification (title, short text, same-site link).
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

// The page asks for the waiting worker to take over only after a click.
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

// Same-site path only: one leading "/", no "//", no backslash.
function safeHref(h) {
  return typeof h === "string" && /^\/(?![/\\])/.test(h) && h.length < 300 ? h : "/notifications";
}

self.addEventListener("push", (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = {};
  }
  const title = String(d.title || "USAM").slice(0, 80);
  const body = String(d.body || "").slice(0, 140);
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/brand/favicon-192.png",
      badge: "/brand/favicon-32.png",
      tag: typeof d.tag === "string" ? d.tag.slice(0, 60) : undefined,
      lang: d.lang === "en" ? "en" : "ar",
      dir: d.lang === "en" ? "ltr" : "rtl",
      data: { href: safeHref(d.href) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = safeHref(event.notification.data && event.notification.data.href);
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url && new URL(c.url).origin === self.location.origin && "focus" in c) {
          return c.focus().then(() => ("navigate" in c ? c.navigate(href) : undefined));
        }
      }
      return clients.openWindow(href);
    }),
  );
});

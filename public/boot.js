/* global navigator, document, localStorage, window, location, setTimeout, PerformanceObserver, Event */
// First-paint boot (loaded in <head>, before the body). It sets the page
// language, direction and theme from the saved choice, the same way the app
// does later, so the first paint already matches. On the landing page it
// marks <html> with boot-home, which shows the static hero shell that the
// build put in #root (see scripts/landing-shell.mjs). React replaces the
// shell when it starts. External file because the CSP allows no inline
// script. Any error leaves the page as it was.
(function () {
  try {
    var d = document.documentElement;
    var lang = localStorage.getItem("usam-lang") || "ar";
    if (lang !== "ar" && lang !== "en") lang = "ar";
    d.lang = lang;
    d.dir = lang === "ar" ? "rtl" : "ltr";
    var theme = localStorage.getItem("usam-theme");
    if (theme !== "light" && theme !== "dark")
      theme = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    d.setAttribute("data-theme", theme);
    var hash = location.hash;
    var home = location.pathname === "/" && (!hash || hash === "#" || hash === "#/" || hash.charAt(1) !== "/");
    if (home) d.className += (d.className ? " " : "") + "boot-home";
    // Preload the first-paint fonts of the saved language (table made by
    // vite.config.js from the real file names).
    var fm = document.querySelector('meta[name="usam-fonts"]');
    var ft = fm && fm.content ? JSON.parse(fm.content) : null;
    if (ft) {
      var fl = (ft[lang] || []).concat(lang === "en" && home ? ft.enHome || [] : []);
      for (var f = 0; f < fl.length; f++) {
        var fk = document.createElement("link");
        fk.rel = "preload";
        fk.as = "font";
        fk.type = "font/woff2";
        fk.crossOrigin = "";
        fk.href = fl[f];
        document.head.appendChild(fk);
      }
    }
  } catch {
    /* storage blocked: the app sets everything when it starts */
  }
})();

// Install prompt: keep the browser's event so Settings can offer an Install
// button (hidden where the browser never fires it). Nothing shows by itself.
(function () {
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    window.__installPrompt = e;
    window.dispatchEvent(new Event("usam:install-ready"));
  });
  window.addEventListener("appinstalled", function () {
    window.__installPrompt = null;
    window.dispatchEvent(new Event("usam:install-ready"));
  });
})();

// Installable app: register the service worker only on a secure, non-local
// origin (production), and only after the page has fully loaded, so it never
// competes with the first paint. A new worker takes over on the next visit.
(function () {
  try {
    if (!("serviceWorker" in navigator)) return;
    var h = location.hostname;
    if (location.protocol !== "https:" || h === "localhost" || h === "127.0.0.1") return;
    window.addEventListener("load", function () {
      setTimeout(function () {
        navigator.serviceWorker
          .register("/sw.js", { scope: "/" })
          .then(function (reg) {
            window.__swReg = reg;
            // A waiting worker means a new version is ready: tell the app,
            // which shows an "Update available" toast. Never reload here.
            var announce = function () {
              if (reg.waiting && navigator.serviceWorker.controller)
                window.dispatchEvent(new Event("usam:sw-update"));
            };
            announce();
            reg.addEventListener("updatefound", function () {
              var w = reg.installing;
              if (w)
                w.addEventListener("statechange", function () {
                  if (w.state === "installed") announce();
                });
            });
          })
          .catch(function () {});
      }, 2000);
    });
  } catch {
    /* no service worker support: the site works as before */
  }
})();

// Start the app one frame after the first paint (see deferAppScript in
// vite.config.js). Kept apart from the block above, so an error there never
// stops the app from loading.
(function () {
  // Longest wait for the shell's first paint before the app starts anyway.
  var FALLBACK_MS = 1500;
  start();
  function start() {
    var app = document.querySelector('meta[name="usam-app"]');
    if (!app || window.__usamAppStarted) return;
    window.__usamAppStarted = true;
    var go = function () {
      var pre = document.querySelector('meta[name="usam-app-preload"]');
      var list = pre && pre.content ? pre.content.split(" ") : [];
      for (var i = 0; i < list.length; i++) {
        var l = document.createElement("link");
        l.rel = "modulepreload";
        l.crossOrigin = "";
        l.href = list[i];
        document.head.appendChild(l);
      }
      // Page files for this address (build metadata, src/pages/routes.json).
      try {
        var rm = document.querySelector('meta[name="usam-routes"]');
        var tab = rm && rm.content ? JSON.parse(rm.content) : { f: [], r: [] };
        var rows = tab.r;
        for (var r = 0; r < rows.length; r++) {
          if (!new RegExp(rows[r][0]).test(location.pathname)) continue;
          for (var k = 0; k < rows[r][1].length; k++) {
            var pl = document.createElement("link");
            pl.rel = "modulepreload";
            pl.crossOrigin = "";
            pl.href = tab.f[rows[r][1][k]];
            document.head.appendChild(pl);
          }
          break;
        }
      } catch {
        /* no route list: the app loads the page itself */
      }
      var s = document.createElement("script");
      s.type = "module";
      s.crossOrigin = "";
      s.src = app.content;
      document.head.appendChild(s);
    };
    // Other pages have nothing to paint before the app: start it now.
    if (document.documentElement.className.indexOf("boot-home") < 0) return go();
    // The landing: after the shell's first contentful paint. A timer is the
    // fallback where paint timing is missing.
    var done = false;
    var painted = false;
    var parsed = document.readyState !== "loading";
    if (!parsed)
      document.addEventListener("DOMContentLoaded", function () {
        parsed = true;
        if (painted) once();
      });
    var once = function () {
      if (done) return;
      done = true;
      setTimeout(go, 0);
    };
    try {
      var po = new PerformanceObserver(function (list) {
        var e = list.getEntries();
        for (var i = 0; i < e.length; i++)
          if (e[i].name === "first-contentful-paint") {
            po.disconnect();
            painted = true;
            if (parsed) once();
          }
      });
      po.observe({ type: "paint", buffered: true });
    } catch {
      /* no paint timing: use the timer below */
    }
    setTimeout(once, FALLBACK_MS);
  }
})();

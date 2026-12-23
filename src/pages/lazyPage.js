import { createElement, use } from "react";

// A page that loads its own file on first visit (a lazy chunk). The page file
// is requested by `Page.preload()` (used before the first render, so the
// first screen does not show a loading state) or on first render.
//
// After a deploy an open tab can ask for a chunk file that no longer exists.
// The first time that happens the tab reloads once (a fresh index.html points
// at the new files). If the reload does not help, the error reaches the route
// error boundary, which shows a "Reload" screen.
const RELOAD_KEY = "usam-chunk-reload";

export function isChunkLoadError(error) {
  const text = `${error?.name || ""} ${error?.message || ""}`;
  return /ChunkLoadError|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i.test(
    text,
  );
}

function reloadOnce() {
  let again = false;
  try {
    again = sessionStorage.getItem(RELOAD_KEY) === "1";
    if (!again) sessionStorage.setItem(RELOAD_KEY, "1");
  } catch {
    again = true; // cannot remember a reload: do not loop
  }
  if (again) return false;
  window.location.reload();
  return true;
}

export function lazyPage(loader, name) {
  let promise = null;
  function load() {
    if (promise) return promise;
    const p = loader().then(
      (m) => {
        try {
          sessionStorage.removeItem(RELOAD_KEY);
        } catch {
          /* storage blocked: ignore */
        }
        p.status = "fulfilled"; // React's use() reads these fields without waiting
        p.value = m[name];
        return m[name];
      },
      (error) => {
        promise = null; // the next visit tries again
        if (isChunkLoadError(error) && reloadOnce()) return new Promise(() => {}); // page is reloading
        p.status = "rejected";
        p.reason = error;
        throw error;
      },
    );
    promise = p;
    return p;
  }
  function Page(props) {
    return createElement(use(load()), props);
  }
  Page.displayName = `Lazy(${name})`;
  Page.preload = () => load().catch(() => {});
  return Page;
}

import * as pages from "./lazyPages.jsx";
import routes from "./routes.json";

// Fetch the page files for the address the visitor opened, before the first
// render, so the first screen is the page itself and not a loading state.
// (public/boot.js asks the browser for the same files in parallel with the
// app script; the list is src/pages/routes.json.) Never throws: if a file
// fails to load, the route error boundary handles it when the page renders.
export function preloadRoute(pathname) {
  const row = routes.find((r) => new RegExp(r.re).test(pathname));
  if (!row) return Promise.resolve();
  return Promise.all(row.pages.map((name) => pages[name]?.preload?.())).then(() => undefined);
}

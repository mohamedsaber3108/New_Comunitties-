import path from "node:path";

// Cache headers for the installable-app files served from dist.
// Returns true when it set the headers for this file.
export function setPwaHeaders(res, filePath) {
  const name = path.basename(filePath);
  if (name === "sw.js") {
    // The browser must re-check the worker on every visit so updates arrive.
    res.set("Cache-Control", "no-cache");
    res.set("Content-Type", "text/javascript; charset=utf-8");
    res.set("Service-Worker-Allowed", "/");
    return true;
  }
  if (name === "site.webmanifest") {
    res.set("Cache-Control", "no-cache");
    res.set("Content-Type", "application/manifest+json; charset=utf-8");
    return true;
  }
  if (name === "offline.html") {
    res.set("Cache-Control", "no-cache");
    return true;
  }
  return false;
}

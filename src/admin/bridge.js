// The admin shell lives in src/admin/, but the section screens and a few
// helpers (language, session, Tabs, the Cmd+K palette) are still defined in
// src/main.jsx. main.jsx hands them over once, before the first render, so
// these modules never import main.jsx (no import cycle with the entry file).
let deps = null;

export function setAdminDeps(next) {
  deps = next;
}

export function adminDeps() {
  if (!deps) throw new Error("admin shell used before configureAdmin()");
  return deps;
}

// A readable "a session exists" hint for the page script. The real session
// cookie is HttpOnly, so the page cannot see it. Before GET /me answers, the
// page needs to know whether to draw the member shell or the public layout,
// otherwise a signed-in member sees the public layout first and the page
// remounts (double fetch, layout flash). The hint holds no secret: it is the
// constant "1", set and cleared together with the session cookie, and the
// server never trusts it. GET /me stays the only source of truth.
import { SESSION_COOKIE, cookieOptions } from "./security.js";

export const SESSION_HINT_COOKIE = "usam_s";

export function sessionHint() {
  return (req, res, next) => {
    const set = res.cookie.bind(res);
    const clear = res.clearCookie.bind(res);
    res.cookie = (name, value, opts) => {
      set(name, value, opts);
      if (name === SESSION_COOKIE) set(SESSION_HINT_COOKIE, "1", { ...opts, httpOnly: false });
      return res;
    };
    res.clearCookie = (name, opts) => {
      clear(name, opts);
      if (name === SESSION_COOKIE) clear(SESSION_HINT_COOKIE, { ...opts, httpOnly: false });
      return res;
    };
    // Sessions that started before this change: add the hint on a page load.
    if (
      req.method === "GET" &&
      !req.path.startsWith("/api") &&
      req.cookies?.[SESSION_COOKIE] &&
      !req.cookies?.[SESSION_HINT_COOKIE]
    ) {
      set(SESSION_HINT_COOKIE, "1", cookieOptions({ httpOnly: false }));
    }
    next();
  };
}

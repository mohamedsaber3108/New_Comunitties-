// GET /api/v1/me/entitlements            the signed-in member's plan, features and limits
// GET /api/v1/admin/entitlements/shadow  admin: who a limit stopped, or would have stopped, this month
import { blockedMembers, entitlementsMode, periodKey, resolveEntitlements } from "../entitlements.js";

export function registerEntitlementRoutes(app, { auth, admin }) {
  app.get("/api/v1/me/entitlements", auth, async (req, res, next) => {
    try {
      res.set("Cache-Control", "private, no-store");
      res.json({ mode: await entitlementsMode(), ...(await resolveEntitlements(req.user.id)) });
    } catch (e) {
      next(e);
    }
  });
  app.get("/api/v1/admin/entitlements/shadow", auth, admin, async (req, res, next) => {
    try {
      res.json({ mode: await entitlementsMode(), period: periodKey(), items: await blockedMembers() });
    } catch (e) {
      next(e);
    }
  });
}

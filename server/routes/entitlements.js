// GET /api/v1/me/entitlements: the signed-in member's plan, features and limits.
import { resolveEntitlements } from "../entitlements.js";

export function registerEntitlementRoutes(app, { auth }) {
  app.get("/api/v1/me/entitlements", auth, async (req, res, next) => {
    try {
      res.set("Cache-Control", "private, no-store");
      res.json(await resolveEntitlements(req.user.id));
    } catch (e) {
      next(e);
    }
  });
}

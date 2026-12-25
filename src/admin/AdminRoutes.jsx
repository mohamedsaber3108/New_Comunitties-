/* eslint-disable react/prop-types */
// /admin/* routes. The ROUTE GUARD lives here: a person who is not staff gets
// "no access" before any section loads, and each section checks its own
// minimum role (access.js) so a moderator who types an admin URL, or an admin
// who types a super-admin URL, is sent to their default page. The server
// enforces the same rules on every API call. Old /admin?tab=x links redirect.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { Suspense, lazy } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Shield } from "lucide-react";
import { setAdminDeps, adminDeps } from "./bridge.js";
import { AdminShell } from "./AdminShell.jsx";
import { ADMIN_SECTIONS, canAccess, defaultKey, isStaffRole, legacyTabPath, pathFor } from "./access.js";

export const configureAdmin = setAdminDeps;

// Lazy chunks (React.lazy). Every existing tab screen goes through ONE lazy
// component on purpose: they share a single mounted body, so what a tab loaded
// or typed survives moving to another tab, as it did on the one-page console.
// Pages new to the shell (settings, user detail) get their own chunks.
const TabSection = lazy(() => import("./sections/TabBody.jsx"));
const PAGE = {
  settings: lazy(() => import("./sections/SettingsSection.jsx")),
  userDetail: lazy(() => import("./sections/UserDetailSection.jsx")),
  users: lazy(() => import("./users/UsersList.jsx")),
  communities: lazy(() => import("./communities/CommunitiesList.jsx")),
  communityForm: lazy(() => import("./communities/CommunityForm.jsx")),
  contentqueue: lazy(() => import("./communities/ContentQueue.jsx")),
  contentrules: lazy(() => import("./communities/ContentRules.jsx")),
  plans: lazy(() => import("./billing/PlansPage.jsx")),
  subscriptions: lazy(() => import("./billing/SubscriptionsPage.jsx")),
  payments: lazy(() => import("./billing/PaymentsPage.jsx")),
  revenue: lazy(() => import("./billing/RevenuePage.jsx")),
  gateway: lazy(() => import("./billing/GatewayPage.jsx")),
  jobs: lazy(() => import("./ops/JobsPage.jsx")),
  audit: lazy(() => import("./ops/AuditPage.jsx")),
  backups: lazy(() => import("./ops/BackupsPage.jsx")),
  logs: lazy(() => import("./ops/LogsPage.jsx")),
  eventsummary: lazy(() => import("./ops/EventsSummaryPage.jsx")),
  incidents: lazy(() => import("./ops/IncidentsPage.jsx")),
  entities: lazy(() => import("./cms/EntitiesList.jsx")),
  contentForm: lazy(() => import("./cms/ContentForm.jsx")),
  referrals: lazy(() => import("./referrals/ReferralsPage.jsx")),
  digest: lazy(() => import("./digest/DigestPage.jsx")),
  broadcasts: lazy(() => import("./broadcasts/BroadcastsList.jsx")),
  broadcastPage: lazy(() => import("./broadcasts/BroadcastPage.jsx")),
  broadcastTemplates: lazy(() => import("./broadcasts/Templates.jsx")),
};

function Fallback() {
  const { useText } = adminDeps();
  const [, L] = useText();
  return (
    <div className="auth-loading" role="status">
      {L("جارٍ التحميل…", "Loading…")}
    </div>
  );
}

// Section guard: below the minimum role, go to the role's default section.
function Page({ tabKey, detail, crumb }) {
  const { useApp, useText } = adminDeps();
  const { user } = useApp();
  const [, L] = useText();
  const navigate = useNavigate();
  if (!canAccess(user.role, tabKey)) return <Navigate to={pathFor(defaultKey(user.role))} replace />;
  const Body = detail ? PAGE[detail === true ? "userDetail" : detail] : PAGE[tabKey] || TabSection;
  return (
    <AdminShell user={user} tabKey={tabKey} extraTrail={crumb ? [crumb(L)] : undefined}>
      <Suspense fallback={<Fallback />}>
        <Body tab={tabKey} setTab={(k) => canAccess(user.role, k) && navigate(pathFor(k))} />
      </Suspense>
    </AdminShell>
  );
}

const rel = (path) => path.replace(/^\/admin\/?/, "");

export function AdminRoutes() {
  const { useApp, useText, Empty } = adminDeps();
  const { user } = useApp();
  const [, L] = useText();
  const location = useLocation();
  if (!isStaffRole(user.role))
    return <Empty icon={Shield} title={L("ليس لديك صلاحية الدخول", "You do not have access")} />;
  // Old deep links: /admin?tab=audit -> /admin/ops/audit.
  const tab = new URLSearchParams(location.search).get("tab");
  if (tab !== null && location.pathname.replace(/\/+$/, "") === "/admin") return <Navigate to={legacyTabPath(user.role, tab)} replace />;
  return (
    <Routes>
      {ADMIN_SECTIONS.map((s) =>
        s.path === "/admin" ? (
          <Route key={s.key} index element={<Page tabKey={s.key} />} />
        ) : (
          <Route key={s.key} path={rel(s.path)} element={<Page tabKey={s.key} />} />
        ),
      )}
      <Route path="users/:id" element={<Page tabKey="users" detail />} />
      <Route path="communities/new" element={<Page key="comm-new" tabKey="communities" detail="communityForm" crumb={(L) => L("مجتمع جديد", "New community")} />} />
      <Route path="communities/:id" element={<Page key="comm-edit" tabKey="communities" detail="communityForm" crumb={(L) => L("تعديل المجتمع", "Edit community")} />} />
      <Route path="growth/content/:type/new" element={<Page key="ent-new" tabKey="entities" detail="contentForm" crumb={(L) => L("جديد", "New")} />} />
      <Route path="growth/content/:type/:id" element={<Page key="ent-edit" tabKey="entities" detail="contentForm" crumb={(L) => L("تعديل", "Edit")} />} />
      <Route path="growth/broadcasts/new" element={<Page key="bc-new" tabKey="broadcasts" detail="broadcastPage" crumb={(L) => L("رسالة جديدة", "New broadcast")} />} />
      <Route path="growth/broadcasts/templates" element={<Page key="bc-tpl" tabKey="broadcasts" detail="broadcastTemplates" crumb={(L) => L("القوالب", "Templates")} />} />
      <Route path="growth/broadcasts/:id" element={<Page key="bc-one" tabKey="broadcasts" detail="broadcastPage" crumb={(L) => L("تفاصيل الرسالة", "Broadcast")} />} />
      <Route path="*" element={<Navigate to={pathFor(defaultKey(user.role))} replace />} />
    </Routes>
  );
}

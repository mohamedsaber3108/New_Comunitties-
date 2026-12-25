import "./styles/tokens.css";
import "./styles/fonts.css";
import "./styles/motion-tokens.css";
import "./motion/motion.css";
import "./landing/hero-scene.css";
import "./style.css";
import "./styles/p1-features.css";
import "./nav/nav.css";
import "./motion/page-life.css";
import "./motion/site-motion.css";
import { useLocation, useNavigate, Routes, Route, Navigate, HashRouter, BrowserRouter } from "react-router-dom";
import { useHistoryTrail } from "./components/PageHeader.jsx";
import React, { useEffect } from "react";
import { setAdminDeps } from "./admin/bridge.js";
import { useApp, useText, api } from "./core.jsx";
import { preloadRoute } from "./pages/routePreload.js";
import { SettingsRedirect, SettingsSection } from "./pages/settingsRoute.jsx";
import { createRoot } from "react-dom/client";
import { ImpersonationBanner } from "./admin/users/ImpersonationBanner.jsx";
import { AppErrorBoundary } from "./ErrorBoundary.jsx";
import { CursorLayer } from "./motion/CursorLayer.jsx";
import { RouteMeta, TierMark, PublicLayout, Home, RouteFrame, Forbidden, Protected, ToMeActivity, NotFound, PREVIEW_MODE, AppProvider } from "./core.jsx";
import { Communities, CommunityDetail, Auth, ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage, InfoPage, HelpPage, FAQPage, ContactPage, Explore, ExperienceCatalog, ResourcesPage, ResourceDetail, PricingPage, CheckoutPage, PayPage, PayReturnPage, BillingPage, Dashboard, Feed, PostDetail, Directory, MemberProfile, MeAlias, EventDetail, TicketPage, TagPage, MeActivityPage, WelcomePage, StatusPage, ServerErrorPage, Notifications, InvitePage, JoinPage, SearchPage, OrganizationNew, Opportunities, PerksPage, MessagesPage, ChallengesPage, ChallengeDetail, MentorshipPage, HubPreviewPage, AdminRoutes, ProgramDetail, RoomDetail, PartnerDetail, OrganizationDetail, MentorDetail, OfferDetail } from "./pages/lazyPages.jsx";
import { AskHost } from "./ask.jsx";

function RouteApp() {
  const location = useLocation(),
    navigate = useNavigate();
  useHistoryTrail();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [location.pathname]);
  useEffect(() => {
    function key(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        navigate("/search");
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [navigate]);
  return (
    <>
    <RouteMeta />
    <TierMark />
    <AskHost />
    <React.Suspense fallback={<div className="page-pending" aria-hidden="true" />}>
    <Routes>
      <Route
        path="/"
        element={
          <PublicLayout>
            <Home />
          </PublicLayout>
        }
      />
      <Route
        path="/communities"
        element={
          <RouteFrame bare>
            <Communities />
          </RouteFrame>
        }
      />
      <Route
        path="/communities/:slug"
        element={
          <RouteFrame bare>
            <CommunityDetail />
          </RouteFrame>
        }
      />
      <Route
        path="/explore"
        element={
          <RouteFrame bare>
            <Explore />
          </RouteFrame>
        }
      />
      <Route
        path="/programs"
        element={
          <RouteFrame bare>
            <ExperienceCatalog type="programs" />
          </RouteFrame>
        }
      />
      <Route
        path="/rooms"
        element={
          <RouteFrame bare>
            <ExperienceCatalog type="rooms" />
          </RouteFrame>
        }
      />
      <Route
        path="/partners"
        element={
          <RouteFrame bare>
            <ExperienceCatalog type="partners" />
          </RouteFrame>
        }
      />
      <Route
        path="/programs/:slug"
        element={
          <RouteFrame bare>
            <ProgramDetail />
          </RouteFrame>
        }
      />
      <Route
        path="/rooms/:slug"
        element={
          <RouteFrame bare>
            <RoomDetail />
          </RouteFrame>
        }
      />
      <Route
        path="/partners/:slug"
        element={
          <RouteFrame bare>
            <PartnerDetail />
          </RouteFrame>
        }
      />
      <Route
        path="/pricing"
        element={
          <RouteFrame bare>
            <PricingPage />
          </RouteFrame>
        }
      />
      <Route
        path="/resources"
        element={
          <RouteFrame bare>
            <ResourcesPage />
          </RouteFrame>
        }
      />
      <Route
        path="/resources/:slug"
        element={
          <RouteFrame bare>
            <ResourceDetail />
          </RouteFrame>
        }
      />
      <Route
        path="/faq"
        element={
          <PublicLayout>
            <FAQPage />
          </PublicLayout>
        }
      />
      <Route
        path="/help"
        element={
          <PublicLayout>
            <HelpPage />
          </PublicLayout>
        }
      />
      <Route
        path="/contact"
        element={
          <PublicLayout>
            <ContactPage />
          </PublicLayout>
        }
      />
      <Route
        path="/about"
        element={
          <PublicLayout>
            <InfoPage type="about" />
          </PublicLayout>
        }
      />
      <Route
        path="/how-it-works"
        element={
          <PublicLayout>
            <InfoPage type="how" />
          </PublicLayout>
        }
      />
      <Route
        path="/guidelines"
        element={
          <PublicLayout>
            <InfoPage type="guidelines" />
          </PublicLayout>
        }
      />
      <Route
        path="/privacy"
        element={
          <PublicLayout>
            <InfoPage type="privacy" />
          </PublicLayout>
        }
      />
      <Route
        path="/terms"
        element={
          <PublicLayout>
            <InfoPage type="terms" />
          </PublicLayout>
        }
      />
      <Route
        path="/refund-policy"
        element={
          <PublicLayout>
            <InfoPage type="refunds" />
          </PublicLayout>
        }
      />
      <Route
        path="/accessibility"
        element={
          <PublicLayout>
            <InfoPage type="accessibility" />
          </PublicLayout>
        }
      />
      <Route path="/login" element={<Auth />} />
      <Route path="/signup" element={<Auth mode="signup" />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route
        path="/403"
        element={
          <PublicLayout>
            <Forbidden />
          </PublicLayout>
        }
      />
      <Route
        path="/home"
        element={
          <Protected>
            <Dashboard />
          </Protected>
        }
      />
      <Route path="/dashboard" element={<Navigate to="/home" replace />} />
      <Route
        path="/feed"
        element={
          <RouteFrame>
            <Feed />
          </RouteFrame>
        }
      />
      <Route
        path="/posts/:id"
        element={
          <RouteFrame>
            <PostDetail />
          </RouteFrame>
        }
      />
      <Route
        path="/events"
        element={
          <RouteFrame>
            <Directory kind="events" />
          </RouteFrame>
        }
      />
      <Route
        path="/events/:id"
        element={
          <RouteFrame>
            <EventDetail />
          </RouteFrame>
        }
      />
      <Route
        path="/events/:id/ticket"
        element={
          <Protected>
            <TicketPage />
          </Protected>
        }
      />
      <Route
        path="/challenges"
        element={
          <RouteFrame>
            <ChallengesPage />
          </RouteFrame>
        }
      />
      <Route
        path="/challenges/:id"
        element={
          <RouteFrame>
            <ChallengeDetail />
          </RouteFrame>
        }
      />
      <Route path="/my-submissions" element={<ToMeActivity tab="submissions" />} />
      <Route path="/activity" element={<ToMeActivity tab="activity" />} />
      <Route path="/my-events" element={<ToMeActivity tab="events" />} />
      <Route
        path="/messages"
        element={
          <Protected>
            <MessagesPage />
          </Protected>
        }
      />
      <Route
        path="/messages/:id"
        element={
          <Protected>
            <MessagesPage />
          </Protected>
        }
      />
      <Route
        path="/mentorship"
        element={
          <Protected>
            <MentorshipPage />
          </Protected>
        }
      />
      <Route
        path="/perks"
        element={
          <RouteFrame bare>
            <PerksPage />
          </RouteFrame>
        }
      />
      <Route path="/offers" element={<Navigate to="/perks?tab=offers" replace />} />
      <Route
        path="/offers/:id"
        element={
          <RouteFrame>
            <OfferDetail />
          </RouteFrame>
        }
      />
      <Route
        path="/members"
        element={
          <RouteFrame>
            <Directory kind="members" />
          </RouteFrame>
        }
      />
      <Route
        path="/members/:username"
        element={
          <RouteFrame>
            <MemberProfile />
          </RouteFrame>
        }
      />
      <Route
        path="/organizations/:slug"
        element={
          <RouteFrame>
            <OrganizationDetail />
          </RouteFrame>
        }
      />
      <Route
        path="/organizations"
        element={
          <RouteFrame>
            <Directory kind="organizations" />
          </RouteFrame>
        }
      />
      <Route
        path="/mentors/:id"
        element={
          <RouteFrame>
            <MentorDetail />
          </RouteFrame>
        }
      />
      <Route
        path="/mentors"
        element={
          <RouteFrame>
            <Directory kind="mentors" />
          </RouteFrame>
        }
      />
      <Route
        path="/opportunities"
        element={
          <RouteFrame>
            <Opportunities />
          </RouteFrame>
        }
      />
      <Route path="/jobs" element={<Navigate to="/opportunities" replace />} />
      <Route
        path="/search"
        element={
          <RouteFrame>
            <SearchPage />
          </RouteFrame>
        }
      />
      <Route
        path="/tags/:tag"
        element={
          <RouteFrame>
            <TagPage />
          </RouteFrame>
        }
      />
      <Route
        path="/me"
        element={
          <Protected>
            <MeAlias />
          </Protected>
        }
      />
      <Route path="/settings" element={<Protected><SettingsRedirect /></Protected>} />
      <Route
        path="/settings/:section"
        element={
          <Protected>
            <SettingsSection />
          </Protected>
        }
      />
      <Route
        path="/welcome"
        element={
          <Protected>
            <WelcomePage />
          </Protected>
        }
      />
      <Route
        path="/status"
        element={
          <RouteFrame>
            <StatusPage />
          </RouteFrame>
        }
      />
      <Route
        path="/500"
        element={
          <PublicLayout>
            <ServerErrorPage />
          </PublicLayout>
        }
      />
      <Route
        path="/checkout/:planCode"
        element={
          <Protected>
            <CheckoutPage />
          </Protected>
        }
      />
      <Route
        path="/billing"
        element={
          <Protected>
            <BillingPage />
          </Protected>
        }
      />
      <Route
        path="/pay/return"
        element={
          <Protected>
            <PayReturnPage />
          </Protected>
        }
      />
      <Route
        path="/pay/:attemptId"
        element={
          <Protected>
            <PayPage />
          </Protected>
        }
      />
      <Route
        path="/saved"
        element={
          <Protected>
            <Feed savedOnly />
          </Protected>
        }
      />
      <Route
        path="/invite"
        element={
          <Protected>
            <InvitePage />
          </Protected>
        }
      />
      <Route path="/join" element={<JoinPage />} />
      <Route
        path="/notifications"
        element={
          <Protected>
            <Notifications />
          </Protected>
        }
      />
      <Route
        path="/organization/new"
        element={
          <Protected>
            <OrganizationNew />
          </Protected>
        }
      />
      <Route path="/participation" element={<ToMeActivity tab="groups" />} />
      <Route
        path="/me/activity"
        element={
          <Protected>
            <MeActivityPage />
          </Protected>
        }
      />
      <Route
        path="/admin/*"
        element={
          <Protected>
            <AdminRoutes />
          </Protected>
        }
      />
      <Route
        path="/admin/content-preview/:type"
        element={
          <Protected>
            <HubPreviewPage />
          </Protected>
        }
      />
      <Route
        path="*"
        element={
          <PublicLayout>
            <NotFound />
          </PublicLayout>
        }
      />
    </Routes>
    </React.Suspense>
    </>
  );
}
// The entry only needs these three for the impersonation banner.
// The admin page chunk calls configureAdmin() with the full set.
setAdminDeps({ useApp, useText, api });
const Router = PREVIEW_MODE ? HashRouter : BrowserRouter;
function mount() {
  createRoot(document.getElementById("root")).render(
    <Router>
      <AppProvider>
        <ImpersonationBanner />
        <AppErrorBoundary>
          <RouteApp />
        </AppErrorBoundary>
        <CursorLayer />
      </AppProvider>
    </Router>,
  );
}
// The page files of the opened address load first (and in parallel with this
// script, see public/boot.js), so the first screen is the page, not a spinner.
// preloadRoute never rejects. No top-level await: it would split this file.
preloadRoute(PREVIEW_MODE ? window.location.hash.replace(/^#/, "").split("?")[0] || "/" : window.location.pathname).then(mount);

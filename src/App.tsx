import { useCallback, useEffect, useState } from "react";
import { AuthView } from "./components/AuthView";
import { ClaimWorkspace } from "./components/ClaimWorkspace";
import { DemoModeView } from "./components/DemoModeView";
import {
  type DashboardSection,
  FamilyDashboard,
} from "./components/FamilyDashboard";
import { Header } from "./components/Header";
import { InfoModal } from "./components/InfoModal";
import { LandingPage } from "./components/LandingPage";
import { apiLogout, apiMe } from "./lib/api";
import type {
  AppRoute,
  AuthMode,
  InfoPageId,
  IntendedDestination,
  SessionUser,
} from "./types";

export default function App() {
  // Always open on the public landing page first (preserving both starting options).
  const [route, setRoute] = useState<AppRoute>("landing");
  const [session, setSession] = useState<SessionUser | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>("signup");
  const [destination, setDestination] = useState<IntendedDestination>("vault");
  const [activeInfo, setActiveInfo] = useState<InfoPageId | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(null);
  const [requestedDashboardSection, setRequestedDashboardSection] =
    useState<DashboardSection | null>(null);

  // Detect invitation link (?invite=<code>) and restore an active HttpOnly session on reload.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("invite");
    if (invite && invite.trim().length > 0) {
      setPendingInviteCode(invite.trim());
    }
    let cancelled = false;
    apiMe()
      .then((res) => {
        if (cancelled) return;
        setSession(res.user);
        setUnreadNotifications(res.unreadNotifications);
        if (window.location.hash === "#vault" || window.location.hash === "#claim") {
          setRoute(window.location.hash === "#claim" ? "claim" : "vault");
        }
      })
      .catch(() => {
        // Not signed in: remain on the public landing page.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (session && (route === "vault" || route === "claim")) {
      window.history.replaceState({}, "", `${window.location.pathname}${window.location.search}#${route}`);
    } else if (route === "landing" && (window.location.hash === "#vault" || window.location.hash === "#claim")) {
      window.history.replaceState({}, "", `${window.location.pathname}${window.location.search}`);
    }
  }, [session, route]);

  const navigateSection = (sectionId: string) => {
    if (sectionId === "home") {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const target = document.getElementById(sectionId);
    if (target) {
      target.scrollIntoView({ behavior: "smooth" });
    }
  };

  const handleGoHome = () => {
    setRoute("landing");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleOpenAuth = (mode: AuthMode, dest: IntendedDestination = "vault") => {
    setAuthMode(mode);
    setDestination(dest);
    setRoute("auth");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleStartJourney = (dest: IntendedDestination) => {
    if (session) {
      setRoute(dest);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    handleOpenAuth("signup", dest);
  };

  const handleAuthSuccess = (user: SessionUser, dest: IntendedDestination) => {
    setSession(user);
    setRoute(dest);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleOpenRoute = (target: "vault" | "claim") => {
    if (!session) {
      handleOpenAuth("login", target);
      return;
    }
    setRoute(target);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleOpenNotifications = () => {
    if (!session) return;
    setRequestedDashboardSection("notifications");
    setRoute("vault");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleOpenVerify = (mode: AuthMode) => {
    setAuthMode(mode);
    setDestination("vault");
    setRoute("auth");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSignOut = async () => {
    await apiLogout();
    setSession(null);
    setUnreadNotifications(0);
    setRoute("landing");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const clearPendingInvite = useCallback(() => {
    setPendingInviteCode(null);
    if (window.location.search.includes("invite=")) {
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const clearRequestedSection = useCallback(() => {
    setRequestedDashboardSection(null);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F4] text-[#1B2421]">
      <Header
        route={route}
        session={session}
        unreadNotifications={unreadNotifications}
        onGoHome={handleGoHome}
        onNavigateSection={navigateSection}
        onOpenAuth={handleOpenAuth}
        onOpenRoute={handleOpenRoute}
        onOpenNotifications={session ? handleOpenNotifications : undefined}
        onSignOut={handleSignOut}
      />

      {route === "landing" && pendingInviteCode && !session && (
        <div className="bg-[#163C2E] text-[#FAF8F4] px-6 py-3.5 text-center text-[14px] flex flex-wrap items-center justify-center gap-3">
          <span>You opened a family invitation link. Sign up or log in to review and respond.</span>
          <button
            type="button"
            onClick={() => handleOpenAuth("signup", "vault")}
            className="rounded-md bg-[#FAF8F4] px-3.5 py-1.5 text-[13px] font-medium text-[#163C2E] cursor-pointer"
          >
            Continue to Invitation
          </button>
        </div>
      )}

      {route === "landing" && (
        <LandingPage
          onStartJourney={handleStartJourney}
          onOpenInfo={setActiveInfo}
          onNavigateSection={navigateSection}
          onOpenDemo={() => {
            setRoute("demo");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      )}

      {route === "demo" && (
        <DemoModeView
          onExit={handleGoHome}
          onStartReal={() => handleOpenAuth("signup", "vault")}
        />
      )}

      {route === "auth" && (
        <AuthView
          initialMode={authMode}
          destination={destination}
          activeUser={session}
          pendingInviteCode={pendingInviteCode}
          onSuccess={handleAuthSuccess}
          onUserUpdated={setSession}
          onBack={handleGoHome}
        />
      )}

      {route === "vault" && session && (
        <FamilyDashboard
          user={session}
          requestedSection={requestedDashboardSection}
          pendingInviteCode={pendingInviteCode}
          onClearPendingInvite={clearPendingInvite}
          onClearRequestedSection={clearRequestedSection}
          onOpenClaimCases={() => handleOpenRoute("claim")}
          onOpenVerify={handleOpenVerify}
          onUserUpdated={setSession}
          onUnreadCountChange={setUnreadNotifications}
          onLogout={handleSignOut}
        />
      )}

      {route === "claim" && session && (
        <ClaimWorkspace
          user={session}
          onSwitchToVault={() => handleOpenRoute("vault")}
        />
      )}

      <InfoModal pageId={activeInfo} onClose={() => setActiveInfo(null)} />
    </div>
  );
}

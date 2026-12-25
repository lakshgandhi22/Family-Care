import { Bell, Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { AppRoute, SessionUser } from "../types";

interface HeaderProps {
  route: AppRoute;
  session: SessionUser | null;
  unreadNotifications?: number;
  onGoHome: () => void;
  onNavigateSection: (sectionId: string) => void;
  onOpenAuth: (mode: "login" | "signup", destination?: "vault" | "claim") => void;
  onOpenRoute: (target: "vault" | "claim") => void;
  onOpenNotifications?: () => void;
  onSignOut: () => void;
}

const NAV_LINKS = [
  { label: "Home", id: "home" },
  { label: "How It Works", id: "how-it-works" },
  { label: "Features", id: "features" },
  { label: "Why Choose Us", id: "why-choose-us" },
  { label: "FAQs", id: "faqs" },
];

export function Header({
  route,
  session,
  unreadNotifications = 0,
  onGoHome,
  onNavigateSection,
  onOpenAuth,
  onOpenRoute,
  onOpenNotifications,
  onSignOut,
}: HeaderProps) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const handleSectionClick = (id: string) => {
    setMobileOpen(false);
    if (route !== "landing") {
      onGoHome();
      window.setTimeout(() => {
        if (id === "home") {
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
        }
      }, 60);
    } else {
      onNavigateSection(id);
    }
  };

  return (
    <header
      className={`sticky top-0 z-40 w-full transition-colors duration-200 ${
        scrolled
          ? "bg-[#FAF8F4]/95 backdrop-blur-md border-b border-[#E0DAD0]"
          : "bg-[#FAF8F4] border-b border-[#E0DAD0]/60"
      }`}
    >
      <div className="mx-auto flex h-[68px] max-w-[1360px] items-center justify-between gap-8 px-6 lg:px-10">
        {/* Brand Wordmark */}
        <button
          type="button"
          onClick={() => {
            setMobileOpen(false);
            onGoHome();
          }}
          className="font-serif text-[22px] font-semibold tracking-[-0.01em] text-[#163C2E] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#163C2E] rounded"
        >
          Family Claim Helper
        </button>

        {/* Center Navigation Links */}
        {route === "landing" ? (
          <nav
            aria-label="Primary"
            className="hidden lg:flex items-center gap-7 text-[14px] font-medium text-[#384540]"
          >
            {NAV_LINKS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSectionClick(item.id)}
                className="editorial-link whitespace-nowrap shrink-0 hover:text-[#163C2E] transition-colors cursor-pointer py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#163C2E] rounded"
              >
                {item.label}
              </button>
            ))}
          </nav>
        ) : (
          <nav
            aria-label="Workspace"
            className="hidden md:flex items-center gap-7 text-[14px] font-medium text-[#384540]"
          >
            <button
              type="button"
              onClick={onGoHome}
              className="editorial-link whitespace-nowrap shrink-0 hover:text-[#163C2E] transition-colors cursor-pointer py-1"
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => onOpenRoute("vault")}
              className={`editorial-link whitespace-nowrap shrink-0 transition-colors cursor-pointer py-1 ${
                route === "vault" ? "text-[#163C2E] font-semibold" : "hover:text-[#163C2E]"
              }`}
            >
              Family Dashboard
            </button>
            <button
              type="button"
              onClick={() => onOpenRoute("claim")}
              className={`editorial-link whitespace-nowrap shrink-0 transition-colors cursor-pointer py-1 ${
                route === "claim" ? "text-[#163C2E] font-semibold" : "hover:text-[#163C2E]"
              }`}
            >
              Claim Cases
            </button>
          </nav>
        )}

        {/* Right Actions */}
        <div className="hidden lg:flex items-center gap-5 shrink-0">
          {session ? (
            <>
              {onOpenNotifications && (
                <button
                  type="button"
                  aria-label="Notifications"
                  onClick={onOpenNotifications}
                  className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[#E0DAD0] text-[#384540] hover:bg-[#F2EEE6] hover:text-[#163C2E] transition-colors cursor-pointer"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotifications > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#163C2E] px-1 text-[10px] font-semibold text-[#FAF8F4] tabular-nums">
                      {unreadNotifications}
                    </span>
                  )}
                </button>
              )}
              <span className="text-[13px] text-[#5B6963] max-w-[160px] truncate whitespace-nowrap shrink-0">
                {session.fullName}
              </span>
              {route === "landing" && (
                <button
                  type="button"
                  onClick={() => onOpenRoute("vault")}
                  className="rounded-lg bg-[#163C2E] px-5 py-2.5 text-[13px] font-medium text-[#FAF8F4] hover:bg-[#112F24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open Dashboard
                </button>
              )}
              <button
                type="button"
                onClick={onSignOut}
                className="text-[13px] font-medium text-[#384540] hover:text-[#163C2E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Logout
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpenAuth("login")}
                className="text-[14px] font-medium text-[#1F2A26] hover:text-[#163C2E] transition-colors whitespace-nowrap shrink-0 cursor-pointer px-2 py-2"
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth("signup", "vault")}
                className="rounded-lg bg-[#163C2E] px-5 py-2.5 text-[13px] font-medium text-[#FAF8F4] hover:bg-[#112F24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Get Started
              </button>
            </>
          )}
        </div>

        {/* Mobile Menu Button */}
        <button
          type="button"
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          onClick={() => setMobileOpen((v) => !v)}
          className="lg:hidden flex h-11 w-11 items-center justify-center rounded-lg border border-[#E0DAD0] text-[#163C2E] hover:bg-[#F2EEE6] transition-colors cursor-pointer shrink-0"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="lg:hidden border-t border-[#E0DAD0] bg-[#FAF8F4] px-6 py-5">
          <div className="flex flex-col gap-1">
            {route === "landing" ? (
              NAV_LINKS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSectionClick(item.id)}
                  className="flex min-h-[44px] items-center text-left text-[15px] font-medium text-[#1F2A26] hover:text-[#163C2E] border-b border-[#E7E1D5]/70 cursor-pointer"
                >
                  {item.label}
                </button>
              ))
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onGoHome();
                  }}
                  className="flex min-h-[44px] items-center text-left text-[15px] font-medium text-[#1F2A26] border-b border-[#E7E1D5]/70 cursor-pointer"
                >
                  Home
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenRoute("vault");
                  }}
                  className="flex min-h-[44px] items-center text-left text-[15px] font-medium text-[#1F2A26] border-b border-[#E7E1D5]/70 cursor-pointer"
                >
                  Family Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenRoute("claim");
                  }}
                  className="flex min-h-[44px] items-center text-left text-[15px] font-medium text-[#1F2A26] border-b border-[#E7E1D5]/70 cursor-pointer"
                >
                  Claim Cases
                </button>
              </>
            )}
          </div>

          <div className="mt-5 flex flex-col gap-3">
            {session ? (
              <>
                <p className="text-[13px] text-[#5B6963]">Signed in as {session.fullName}</p>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onSignOut();
                  }}
                  className="min-h-[44px] rounded-lg border border-[#163C2E] px-5 py-2.5 text-[14px] font-medium text-[#163C2E] hover:bg-[#F3F7F5] transition-colors cursor-pointer"
                >
                  Logout
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenAuth("login");
                  }}
                  className="min-h-[44px] rounded-lg border border-[#163C2E] px-5 py-2.5 text-[14px] font-medium text-[#163C2E] hover:bg-[#F3F7F5] transition-colors cursor-pointer"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenAuth("signup", "vault");
                  }}
                  className="min-h-[44px] rounded-lg bg-[#163C2E] px-5 py-2.5 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] transition-colors cursor-pointer"
                >
                  Get Started
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

import {
  ArrowRight,
  ChevronDown,
  FileSearch,
  FolderLock,
  Landmark,
  Layers,
  Lock,
  Shield,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  CLAIM_IMAGE,
  CORE_FEATURES,
  FAQS,
  FINANCIAL_CATEGORIES,
  HERO_IMAGE,
  HOW_IT_WORKS,
  PROBLEMS,
  SECURITY_IMAGE,
  SECURITY_PRACTICES,
  VAULT_IMAGE,
  WHY_PILLARS,
} from "../data/content";
import type { InfoPageId, IntendedDestination } from "../types";

interface LandingPageProps {
  onStartJourney: (destination: IntendedDestination) => void;
  onOpenInfo: (id: InfoPageId) => void;
  onNavigateSection: (id: string) => void;
  onOpenDemo?: () => void;
}

const VAULT_FEATURES = [
  "Organize all financial assets.",
  "Record nominees for individual assets.",
  "Securely store important documents.",
  "Invite trusted family members.",
  "Monitor financial preparedness.",
  "Set up emergency access procedures.",
];

const CLAIM_FEATURES = [
  "Register a deceased person's details.",
  "Upload death certificates and financial documents.",
  "Identify possible banks and insurance policies.",
  "Discover potential investments.",
  "Generate document checklists.",
  "Track individual claim progress.",
];

function EditorialImage({
  src,
  alt,
  aspectClass,
  className = "",
}: {
  src: string;
  alt: string;
  aspectClass: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-[#163C2E] to-[#0C221A] text-[#FAF8F4]/80 ${aspectClass} ${className}`}
      >
        <div className="flex flex-col items-center gap-3 px-6 text-center">
          <Shield className="h-9 w-9 text-[#C4B082]" />
          <span className="font-serif text-[20px]">Family Claim Helper</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`overflow-hidden bg-[#E7E1D5] ${aspectClass} ${className}`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition-transform duration-700 ease-out hover:scale-[1.02]"
      />
    </div>
  );
}

export function LandingPage({
  onStartJourney,
  onOpenInfo,
  onNavigateSection,
  onOpenDemo,
}: LandingPageProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    const nodes = document.querySelectorAll(".reveal-up");
    if (!("IntersectionObserver" in window)) {
      nodes.forEach((node) => node.classList.add("is-visible"));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -32px 0px" }
    );
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, []);

  return (
    <main className="w-full">
      {/* SECTION 2: HERO */}
      <section
        id="home"
        className="w-full bg-[#FAF8F4] pt-14 pb-20 lg:pt-20 lg:pb-28 border-b border-[#E0DAD0]"
      >
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-stretch">
            {/* Left Copy Column */}
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-[13px] font-medium tracking-[0.06em] text-[#163C2E]">
                Prepare Today. Protect Tomorrow.
              </p>

              <h1 className="mt-5 font-serif text-[clamp(2.5rem,4.4vw,4rem)] font-semibold leading-[1.08] tracking-[-0.015em] text-[#14201C]">
                Your family's financial future deserves to be protected.
              </h1>

              <p className="mt-6 max-w-[54ch] text-[16px] lg:text-[17px] leading-[1.68] text-[#384540]">
                One secure place to organize financial information, discover forgotten assets and guide your family through financial claims when they need support the most.
              </p>

              <div className="mt-9 flex flex-col sm:flex-row sm:items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => onStartJourney("vault")}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-[#163C2E] px-6 py-3 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#163C2E] focus-visible:ring-offset-2"
                >
                  <span>Create Your Family Vault</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onStartJourney("claim")}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-[#163C2E] bg-transparent px-6 py-3 text-[14px] font-medium text-[#163C2E] hover:bg-[#F3F7F5] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#163C2E] focus-visible:ring-offset-2"
                >
                  <span>Find Deceased Person's Assets</span>
                </button>
              </div>
              {onOpenDemo && (
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={onOpenDemo}
                    className="text-[13.5px] font-medium text-[#163C2E] underline underline-offset-4 hover:text-[#112F24] cursor-pointer"
                  >
                    Explore Interactive Demo Mode (fictional data, no sign-up required)
                  </button>
                </div>
              )}
            </div>

            {/* Right Visual Column */}
            <div className="lg:col-span-6 flex flex-col">
              <div className="relative h-full min-h-[340px] rounded-2xl overflow-hidden border border-[#E0DAD0] bg-white">
                <EditorialImage
                  src={HERO_IMAGE}
                  alt="Calm home study showing organized family financial records and estate folder in warm morning light"
                  aspectClass="h-full min-h-[340px] aspect-[4/3] lg:aspect-auto"
                />
              </div>
            </div>
          </div>

          {/* Clean Connected-Record Architecture Strip below Hero Split */}
          <div className="mt-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-t border-b border-[#E0DAD0] divide-y sm:divide-y-0 sm:divide-x divide-[#E0DAD0]">
            {[
              { icon: Landmark, title: "Bank Accounts & Deposits", note: "Savings, FDs & nominee records" },
              { icon: Shield, title: "Insurance Policies", note: "Life & health claim documentation" },
              { icon: Layers, title: "Investments & Retirement", note: "Mutual funds, Demat, EPF & NPS" },
              { icon: Users, title: "Family Access & Claims", note: "Controlled roles & step tracking" },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-start gap-3.5 py-6 sm:px-5 first:sm:pl-0 last:sm:pr-0">
                  <Icon className="h-5 w-5 text-[#163C2E] mt-0.5 shrink-0" strokeWidth={1.6} />
                  <div>
                    <p className="text-[14px] font-semibold text-[#1B2421]">{item.title}</p>
                    <p className="mt-0.5 text-[13px] text-[#5B6963]">{item.note}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECTION 3: TWO MAIN USER JOURNEYS */}
      <section id="journeys" className="w-full bg-[#F2EEE6] py-20 lg:py-28 border-b border-[#E0DAD0]">
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
          <div className="max-w-[680px]">
            <p className="text-[13px] font-medium tracking-[0.06em] text-[#5B6963]">
              Two distinct paths
            </p>
            <h2 className="mt-3 font-serif text-[clamp(2rem,3.4vw,3rem)] font-semibold leading-[1.12] text-[#14201C]">
              How would you like to get started?
            </h2>
          </div>

          <div className="mt-12 grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
            {/* CARD A: BEFORE AN EMERGENCY */}
            <article className="reveal-up flex flex-col rounded-2xl border border-[#163C2E]/20 bg-white overflow-hidden">
              <EditorialImage
                src={VAULT_IMAGE}
                alt="Organized forest-green family ledger and cream archival folders on warm limestone"
                aspectClass="aspect-[16/9]"
              />
              <div className="flex flex-1 flex-col p-8 lg:p-10">
                <p className="text-[12px] font-semibold tracking-[0.12em] uppercase text-[#163C2E]">
                  Before an emergency
                </p>
                <h3 className="mt-3 font-serif text-[30px] lg:text-[34px] font-semibold leading-[1.15] text-[#14201C]">
                  Create a Family Financial Vault
                </h3>
                <p className="mt-4 text-[15px] leading-[1.68] text-[#384540]">
                  Prepare your family's financial information today. Organize bank accounts, insurance policies, investments, nominees and important documents. Invite family members and establish controlled emergency access.
                </p>

                <ul className="mt-7 space-y-3 border-t border-[#E7E1D5] pt-6 text-[14px] text-[#283530]">
                  {VAULT_FEATURES.map((feat) => (
                    <li key={feat} className="flex items-start gap-3">
                      <span className="mt-[9px] h-1.5 w-1.5 rounded-full bg-[#163C2E] shrink-0" aria-hidden="true" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-auto pt-9">
                  <button
                    type="button"
                    onClick={() => onStartJourney("vault")}
                    className="inline-flex w-full sm:w-auto min-h-[48px] items-center justify-center gap-2 rounded-lg bg-[#163C2E] px-7 py-3 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] transition-colors cursor-pointer"
                  >
                    <FolderLock className="h-4 w-4" />
                    <span>Create My Family Vault</span>
                  </button>
                </div>
              </div>
            </article>

            {/* CARD B: AFTER A LOSS */}
            <article className="reveal-up flex flex-col rounded-2xl border border-[#163C2E] bg-[#163C2E] text-[#FAF8F4] overflow-hidden">
              <EditorialImage
                src={CLAIM_IMAGE}
                alt="Family members calmly sorting cream paper documents and a green folder across an oak table"
                aspectClass="aspect-[16/9]"
              />
              <div className="flex flex-1 flex-col p-8 lg:p-10">
                <p className="text-[12px] font-semibold tracking-[0.12em] uppercase text-[#D8C7A0]">
                  After a loss
                </p>
                <h3 className="mt-3 font-serif text-[30px] lg:text-[34px] font-semibold leading-[1.15] text-[#FAF8F4]">
                  Find and Claim a Deceased Person's Assets
                </h3>
                <p className="mt-4 text-[15px] leading-[1.68] text-[#E6ECE9]">
                  Has someone in your family passed away without organizing their financial information? Upload available documents and messages to identify possible financial institutions and receive a step-by-step claim roadmap.
                </p>

                <ul className="mt-7 space-y-3 border-t border-[#FAF8F4]/15 pt-6 text-[14px] text-[#E6ECE9]">
                  {CLAIM_FEATURES.map((feat) => (
                    <li key={feat} className="flex items-start gap-3">
                      <span className="mt-[9px] h-1.5 w-1.5 rounded-full bg-[#D8C7A0] shrink-0" aria-hidden="true" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-auto pt-9">
                  <button
                    type="button"
                    onClick={() => onStartJourney("claim")}
                    className="inline-flex w-full sm:w-auto min-h-[48px] items-center justify-center gap-2 rounded-lg bg-[#FAF8F4] px-7 py-3 text-[14px] font-medium text-[#163C2E] hover:bg-[#EFEAE0] transition-colors cursor-pointer"
                  >
                    <FileSearch className="h-4 w-4" />
                    <span>Start a Claim Case</span>
                  </button>
                </div>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* SECTION 4: THE PROBLEM WE SOLVE */}
      <section className="w-full bg-[#FAF8F4] py-20 lg:py-28 border-b border-[#E0DAD0]">
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-end">
            <div className="lg:col-span-7">
              <p className="text-[13px] font-medium tracking-[0.06em] text-[#5B6963]">
                The problem we solve
              </p>
              <h2 className="mt-3 font-serif text-[clamp(2rem,3.4vw,3rem)] font-semibold leading-[1.12] text-[#14201C]">
                Financial information should never become a mystery.
              </h2>
            </div>
            <p className="lg:col-span-5 text-[15px] leading-[1.68] text-[#384540]">
              During bereavement, families often discover that vital records live across separate drawers, inboxes, and institutions. Clear structure removes avoidable guesswork.
            </p>
          </div>

          <div className="mt-14 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 border-t border-[#E0DAD0]">
            {PROBLEMS.map((problem) => (
              <div
                key={problem.index}
                className="reveal-up flex flex-col pt-8 pb-6 md:pr-8 border-b md:border-b-0 lg:border-r last:border-r-0 border-[#E0DAD0] lg:px-7 first:lg:pl-0 last:lg:pr-0"
              >
                <span className="font-mono text-[12px] tracking-[0.08em] text-[#876F3F] tabular-nums">
                  {problem.index}
                </span>
                <h3 className="mt-4 font-serif text-[24px] font-semibold leading-[1.2] text-[#14201C]">
                  {problem.title}
                </h3>
                <p className="mt-3 text-[14.5px] leading-[1.65] text-[#384540]">
                  {problem.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 5: HOW IT WORKS */}
      <section
        id="how-it-works"
        className="w-full bg-[#112F24] text-[#FAF8F4] py-20 lg:py-28"
      >
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
          <div className="max-w-[640px]">
            <p className="text-[13px] font-medium tracking-[0.06em] text-[#D8C7A0]">
              How it works
            </p>
            <h2 className="mt-3 font-serif text-[clamp(2rem,3.4vw,3rem)] font-semibold leading-[1.12] text-[#FAF8F4]">
              A calm four-step path from records to resolution.
            </h2>
          </div>

          <div className="mt-14 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
            {HOW_IT_WORKS.map((item) => (
              <div
                key={item.step}
                className="reveal-up border-t border-[#FAF8F4]/25 pt-7"
              >
                <span className="font-mono text-[13px] tracking-[0.08em] text-[#D8C7A0] tabular-nums">
                  {item.step}
                </span>
                <h3 className="mt-3 font-serif text-[28px] font-semibold text-[#FAF8F4]">
                  {item.title}
                </h3>
                <p className="mt-3 text-[15px] leading-[1.65] text-[#D7E0DC]">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 6: CORE FEATURES */}
      <section
        id="features"
        className="w-full bg-[#FAF8F4] py-20 lg:py-28 border-b border-[#E0DAD0]"
      >
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
          <div className="max-w-[660px]">
            <p className="text-[13px] font-medium tracking-[0.06em] text-[#5B6963]">
              Core features
            </p>
            <h2 className="mt-3 font-serif text-[clamp(2rem,3.4vw,3rem)] font-semibold leading-[1.12] text-[#14201C]">
              Built for preparedness before an emergency and clarity after a loss.
            </h2>
          </div>

          <div className="mt-14 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {CORE_FEATURES.map((feature) => (
              <article
                key={feature.title}
                className={`reveal-up rounded-xl border border-[#E0DAD0] p-7 transition-colors duration-200 hover:border-[#163C2E]/40 ${
                  feature.featured
                    ? "lg:col-span-2 bg-[#F2EEE6]"
                    : "bg-white"
                }`}
              >
                <h3 className="font-serif text-[24px] font-semibold leading-[1.2] text-[#14201C]">
                  {feature.title}
                </h3>
                <p className="mt-3 text-[14.5px] leading-[1.65] text-[#384540]">
                  {feature.description}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 7: SUPPORTED FINANCIAL CATEGORIES */}
      <section className="w-full bg-[#F2EEE6] py-20 lg:py-28 border-b border-[#E0DAD0]">
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-end">
            <div className="lg:col-span-6">
              <p className="text-[13px] font-medium tracking-[0.06em] text-[#5B6963]">
                Supported financial categories
              </p>
              <h2 className="mt-3 font-serif text-[clamp(2rem,3.4vw,3rem)] font-semibold leading-[1.12] text-[#14201C]">
                Every essential account, policy, and holding in one index.
              </h2>
            </div>
            <p className="lg:col-span-6 text-[15px] leading-[1.68] text-[#384540]">
              Organize vault records or prepare category-specific claim checklists across banking, insurance, investments, retirement savings, and property obligations.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 border-t border-l border-[#D8D1C4]">
            {FINANCIAL_CATEGORIES.map((category) => (
              <div
                key={category.name}
                className="bg-[#FAF8F4] border-r border-b border-[#D8D1C4] p-7 transition-colors hover:bg-white"
              >
                <h3 className="font-serif text-[23px] font-semibold text-[#163C2E]">
                  {category.name}
                </h3>
                <p className="mt-2 text-[14px] leading-[1.6] text-[#5B6963]">
                  {category.note}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 8: SECURITY AND PRIVACY */}
      <section className="w-full bg-[#FAF8F4] py-20 lg:py-28 border-b border-[#E0DAD0]">
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-stretch">
            <div className="lg:col-span-5 flex flex-col justify-between">
              <div>
                <p className="text-[13px] font-medium tracking-[0.06em] text-[#5B6963]">
                  Security and privacy
                </p>
                <h2 className="mt-3 font-serif text-[clamp(2rem,3.4vw,3rem)] font-semibold leading-[1.12] text-[#14201C]">
                  Your family's financial information deserves protection.
                </h2>
                <p className="mt-5 text-[15px] leading-[1.68] text-[#384540]">
                  We focus on practical, transparent privacy practices without exaggerated claims or unverified certifications. Never store banking passwords, PINs, or OTPs on any platform.
                </p>
              </div>

              <div className="mt-8 rounded-2xl overflow-hidden border border-[#E0DAD0]">
                <EditorialImage
                  src={SECURITY_IMAGE}
                  alt="Forest-green linen archival keepsake box with brass clasp on warm travertine stone"
                  aspectClass="aspect-[4/3]"
                />
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-col justify-center">
              <div className="grid grid-cols-1 sm:grid-cols-2 border-t border-[#E0DAD0]">
                {SECURITY_PRACTICES.map((item) => (
                  <div
                    key={item.title}
                    className="py-7 sm:pr-8 border-b border-[#E0DAD0] flex flex-col"
                  >
                    <div className="flex items-center gap-2.5 text-[#163C2E]">
                      <Lock className="h-4 w-4 shrink-0" strokeWidth={1.7} />
                      <h3 className="font-serif text-[22px] font-semibold text-[#14201C]">
                        {item.title}
                      </h3>
                    </div>
                    <p className="mt-2.5 text-[14.5px] leading-[1.65] text-[#384540]">
                      {item.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 9: WHY FAMILY CLAIM HELPER? */}
      <section
        id="why-choose-us"
        className="w-full bg-[#F2EEE6] py-20 lg:py-28 border-b border-[#E0DAD0]"
      >
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
          <div className="max-w-[680px]">
            <p className="text-[13px] font-medium tracking-[0.06em] text-[#5B6963]">
              Why Family Claim Helper
            </p>
            <h2 className="mt-3 font-serif text-[clamp(2rem,3.4vw,3rem)] font-semibold leading-[1.12] text-[#14201C]">
              Clarity before an emergency and structured guidance afterward.
            </h2>
          </div>

          <div className="mt-14 divide-y divide-[#D6CFC2] border-t border-b border-[#D6CFC2]">
            {WHY_PILLARS.map((pillar) => (
              <div
                key={pillar.index}
                className="reveal-up grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 py-9"
              >
                <div className="lg:col-span-4 flex items-baseline gap-4">
                  <span className="font-mono text-[12px] text-[#876F3F] tabular-nums">
                    {pillar.index}
                  </span>
                  <h3 className="font-serif text-[26px] font-semibold leading-[1.2] text-[#14201C]">
                    {pillar.heading}
                  </h3>
                </div>
                <p className="lg:col-span-4 text-[15px] font-medium leading-[1.6] text-[#163C2E]">
                  {pillar.summary}
                </p>
                <p className="lg:col-span-4 text-[14.5px] leading-[1.68] text-[#384540]">
                  {pillar.detail}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 10: FAQ */}
      <section id="faqs" className="w-full bg-[#FAF8F4] py-20 lg:py-28 border-b border-[#E0DAD0]">
        <div className="mx-auto max-w-[920px] px-6 lg:px-10">
          <div className="text-center max-w-[600px] mx-auto">
            <p className="text-[13px] font-medium tracking-[0.06em] text-[#5B6963]">
              Frequently asked questions
            </p>
            <h2 className="mt-3 font-serif text-[clamp(2rem,3.4vw,3rem)] font-semibold leading-[1.12] text-[#14201C]">
              Clear answers before you begin.
            </h2>
          </div>

          <div className="mt-14 divide-y divide-[#E0DAD0] border-t border-b border-[#E0DAD0]">
            {FAQS.map((faq, index) => {
              const isOpen = openFaq === index;
              return (
                <div key={faq.question}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : index)}
                    className="flex w-full min-h-[64px] items-center justify-between gap-6 py-5 text-left cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#163C2E] rounded"
                  >
                    <span className="font-serif text-[22px] sm:text-[24px] font-semibold leading-[1.28] text-[#14201C] group-hover:text-[#163C2E] transition-colors">
                      {faq.question}
                    </span>
                    <ChevronDown
                      className={`h-5 w-5 text-[#163C2E] shrink-0 transition-transform duration-200 ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="pb-6 pr-8 text-[15px] leading-[1.72] text-[#384540]">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECTION 11: FINAL CTA */}
      <section className="w-full bg-[#163C2E] text-[#FAF8F4] py-20 lg:py-28">
        <div className="mx-auto max-w-[900px] px-6 lg:px-10 text-center">
          <h2 className="font-serif text-[clamp(2.25rem,4vw,3.5rem)] font-semibold leading-[1.1] text-[#FAF8F4]">
            Give your family clarity when it matters most.
          </h2>
          <p className="mt-5 mx-auto max-w-[56ch] text-[16px] lg:text-[17px] leading-[1.68] text-[#DCE4E0]">
            Start organizing today, or let us help you understand the next steps after a loss.
          </p>

          <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => onStartJourney("vault")}
              className="inline-flex w-full sm:w-auto min-h-[48px] items-center justify-center gap-2 rounded-lg bg-[#FAF8F4] px-7 py-3 text-[14px] font-medium text-[#163C2E] hover:bg-[#EFEAE0] transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Create a Family Financial Vault</span>
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onStartJourney("claim")}
              className="inline-flex w-full sm:w-auto min-h-[48px] items-center justify-center gap-2 rounded-lg border border-[#FAF8F4]/60 bg-transparent px-7 py-3 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#FAF8F4]/10 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Find and Claim Assets</span>
            </button>
          </div>
        </div>
      </section>

      {/* SECTION 12: FOOTER */}
      <footer className="w-full bg-[#0C221A] text-[#DCE4E0] py-14 border-t border-[#FAF8F4]/10">
        <div className="mx-auto max-w-[1280px] px-6 lg:px-10">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-10 pb-10 border-b border-[#FAF8F4]/10">
            <div className="md:col-span-4">
              <p className="font-serif text-[24px] font-semibold text-[#FAF8F4]">
                Family Claim Helper
              </p>
              <p className="mt-2 text-[14px] text-[#B4C3BC]">
                Prepare Today. Protect Tomorrow.
              </p>
              <p className="mt-4 max-w-[36ch] text-[13px] leading-[1.65] text-[#98ABA3]">
                Family Claim Helper helps families organize asset records and prepare claim checklists. It does not directly transfer claim money or provide legal advice.
              </p>
            </div>

            <div className="md:col-span-4">
              <p className="text-[12px] font-semibold tracking-[0.1em] uppercase text-[#D8C7A0]">
                Navigate
              </p>
              <ul className="mt-4 space-y-2.5 text-[14px]">
                <li>
                  <button type="button" onClick={() => onNavigateSection("home")} className="hover:text-[#FAF8F4] transition-colors cursor-pointer">
                    Home
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => onNavigateSection("how-it-works")} className="hover:text-[#FAF8F4] transition-colors cursor-pointer">
                    How It Works
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => onNavigateSection("features")} className="hover:text-[#FAF8F4] transition-colors cursor-pointer">
                    Features
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => onNavigateSection("why-choose-us")} className="hover:text-[#FAF8F4] transition-colors cursor-pointer">
                    Why Choose Us
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => onNavigateSection("faqs")} className="hover:text-[#FAF8F4] transition-colors cursor-pointer">
                    FAQs
                  </button>
                </li>
              </ul>
            </div>

            <div className="md:col-span-4">
              <p className="text-[12px] font-semibold tracking-[0.1em] uppercase text-[#D8C7A0]">
                Information & Policies
              </p>
              <ul className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-y-2.5 gap-x-6 text-[14px]">
                {(
                  [
                    ["about", "About Us"],
                    ["contact", "Contact"],
                    ["privacy", "Privacy Policy"],
                    ["terms", "Terms and Conditions"],
                    ["security", "Security"],
                    ["disclaimer", "Disclaimer"],
                    ["institutions", "Supported Institutions"],
                  ] as Array<[InfoPageId, string]>
                ).map(([id, label]) => (
                  <li key={id}>
                    <button
                      type="button"
                      onClick={() => onOpenInfo(id)}
                      className="hover:text-[#FAF8F4] transition-colors cursor-pointer text-left"
                    >
                      {label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="pt-7 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-[13px] text-[#98ABA3]">
            <p>© {new Date().getFullYear()} Family Claim Helper. All rights reserved.</p>
            <p>FamVault public portal · Informational guidance only</p>
          </div>
        </div>
      </footer>
    </main>
  );
}

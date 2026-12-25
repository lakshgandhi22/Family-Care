import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  FileText,
  Sparkles,
  Users,
} from "lucide-react";
import { useState } from "react";
import {
  DEMO_CASE,
  DEMO_CHECKLIST,
  DEMO_CLAIM_LETTER,
  DEMO_DOCUMENTS,
  DEMO_FAMILY,
  DEMO_SIMULATED_EXTRACTIONS,
  DEMO_TIMELINE,
} from "../data/demoData";

interface DemoModeViewProps {
  onExit: () => void;
  onStartReal: () => void;
}

type DemoTab = "overview" | "documents" | "scanner" | "checklist" | "timeline";

export function DemoModeView({ onExit, onStartReal }: DemoModeViewProps) {
  const [tab, setTab] = useState<DemoTab>("overview");
  const [activeDocId, setActiveDocId] = useState<string>(DEMO_DOCUMENTS[0].id);
  const [simulatedDecisions, setSimulatedDecisions] = useState<Record<string, string>>({});

  const activeDoc = DEMO_DOCUMENTS.find((d) => d.id === activeDocId) ?? DEMO_DOCUMENTS[0];

  const tabs: Array<{ id: DemoTab; label: string }> = [
    { id: "overview", label: "Demo Case Overview" },
    { id: "documents", label: "Sample Documents (3)" },
    { id: "scanner", label: "Simulated AI Scan" },
    { id: "checklist", label: "Checklist & Letter" },
    { id: "timeline", label: "Claim Timeline" },
  ];

  return (
    <main className="min-h-[calc(100vh-68px)] bg-[#FAF8F4] pb-16">
      {/* Persistent clear Demo Mode isolation banner */}
      <div className="bg-[#163C2E] text-[#FAF8F4] border-b border-[#0E281E]">
        <div className="mx-auto max-w-[1280px] px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-[#E6CE91] shrink-0" />
            <span>
              <strong>Interactive Demo Mode (Fictional Data Only):</strong> All names, documents,
              AI extractions, and timelines below are simulated examples and never mixed with real
              accounts or saved to the database.
            </span>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onStartReal}
              className="rounded-md bg-[#FAF8F4] px-3 py-1.5 text-[12px] font-semibold text-[#163C2E] cursor-pointer"
            >
              Create Real Account
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-1 rounded-md border border-[#FAF8F4]/40 px-3 py-1.5 text-[12px] text-[#FAF8F4] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Exit Demo</span>
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1280px] px-6 pt-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E0DAD0] pb-5">
          <div>
            <p className="font-mono text-[12px] text-[#5B6963]">
              {DEMO_FAMILY.caseRef} · {DEMO_FAMILY.familyName}
            </p>
            <h1 className="mt-1 font-serif text-[34px] font-semibold text-[#14201C] leading-tight">
              {DEMO_CASE.deceasedName}
            </h1>
            <p className="mt-1 text-[14px] text-[#5B6963]">
              Claimant: {DEMO_CASE.claimantName} ({DEMO_CASE.capacity}) · Status: {DEMO_CASE.status}
            </p>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-[11.5px] uppercase tracking-[0.08em] text-[#5B6963]">Demo Readiness</p>
            <p className="font-serif text-[30px] font-semibold text-[#163C2E] leading-none">
              {DEMO_CASE.completionPct}%
            </p>
          </div>
        </div>

        {/* Sub-navigation */}
        <div className="flex flex-wrap gap-2 border-b border-[#E0DAD0] pb-3">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg border px-4 py-2 text-[13px] font-medium cursor-pointer transition-colors ${
                tab === t.id
                  ? "border-[#163C2E] bg-[#163C2E] text-[#FAF8F4]"
                  : "border-[#D6CFC2] bg-white text-[#2B3732] hover:border-[#163C2E]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* OVERVIEW */}
        {tab === "overview" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
              <h2 className="font-serif text-[24px] font-semibold text-[#14201C] inline-flex items-center gap-2">
                <Users className="h-5 w-5 text-[#163C2E]" /> Fictional Family Profile
              </h2>
              <p className="text-[13.5px] text-[#5B6963]">
                Emergency contact: {DEMO_FAMILY.emergencyContact}
              </p>
              <div className="divide-y divide-[#E7E1D5] border-t border-b border-[#E7E1D5]">
                {DEMO_FAMILY.members.map((m) => (
                  <div key={m.name} className="py-3 flex items-center justify-between gap-3 text-[13.5px]">
                    <div>
                      <p className="font-semibold text-[#14201C]">{m.name}</p>
                      <p className="text-[12px] text-[#5B6963]">{m.relation}</p>
                    </div>
                    <span className="font-mono text-[11.5px] text-[#163C2E]">{m.role}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
              <h2 className="font-serif text-[24px] font-semibold text-[#14201C]">
                Deceased Case Snapshot (Masked)
              </h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-[13.5px]">
                <div>
                  <dt className="text-[11.5px] uppercase text-[#5B6963]">Case Reference</dt>
                  <dd className="font-mono text-[#14201C]">{DEMO_FAMILY.caseRef}</dd>
                </div>
                <div>
                  <dt className="text-[11.5px] uppercase text-[#5B6963]">Date of Passing</dt>
                  <dd className="font-mono text-[#14201C]">{DEMO_CASE.dateOfPassing}</dd>
                </div>
                <div>
                  <dt className="text-[11.5px] uppercase text-[#5B6963]">PAN (Demo Placeholder)</dt>
                  <dd className="font-mono text-[#14201C]">{DEMO_CASE.panMasked}</dd>
                </div>
                <div>
                  <dt className="text-[11.5px] uppercase text-[#5B6963]">Aadhaar (Demo Placeholder)</dt>
                  <dd className="font-mono text-[#14201C]">{DEMO_CASE.aadhaarMasked}</dd>
                </div>
              </dl>
              <div className="rounded-lg border border-[#C5D8CE] bg-[#EEF4F1] p-3.5 text-[13px] text-[#163C2E]">
                No real PAN, Aadhaar, account numbers, or policy numbers are used anywhere in Demo
                Mode. Explore the tabs above to preview sample documents, simulated AI findings,
                checklists, draft letters, and claim timelines.
              </div>
            </div>
          </div>
        )}

        {/* SAMPLE DOCUMENTS */}
        {tab === "documents" && (
          <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-5">
            <div className="space-y-2.5">
              {DEMO_DOCUMENTS.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setActiveDocId(d.id)}
                  className={`w-full text-left rounded-xl border p-4 cursor-pointer ${
                    activeDoc.id === d.id
                      ? "border-[#163C2E] bg-white"
                      : "border-[#E0DAD0] bg-white/75"
                  }`}
                >
                  <p className="text-[13.5px] font-semibold text-[#14201C] inline-flex items-center gap-1.5">
                    <FileText className="h-4 w-4 text-[#163C2E] shrink-0" />
                    <span className="truncate">{d.name}</span>
                  </p>
                  <p className="mt-1 text-[12px] text-[#5B6963]">{d.category} · Fictional</p>
                </button>
              ))}
            </div>
            <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-serif text-[22px] font-semibold text-[#14201C]">
                  {activeDoc.name}
                </h2>
                <span className="font-mono text-[11px] uppercase text-[#6A5328]">
                  Fictional Sample
                </span>
              </div>
              <pre className="whitespace-pre-wrap rounded-lg border border-[#E7E1D5] bg-[#FAF8F4] p-4 font-mono text-[12.5px] leading-relaxed text-[#2B3732] overflow-x-auto">
                {activeDoc.content}
              </pre>
            </div>
          </div>
        )}

        {/* SIMULATED AI EXTRACTION */}
        {tab === "scanner" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#DFCFA5] bg-[#FCF9F2] p-4 text-[13px] text-[#6A5328] flex items-start gap-2.5">
              <Sparkles className="h-4 w-4 mt-0.5 shrink-0" />
              <span>
                <strong>Simulated Demo Output — Not a Live AI Scan.</strong> In a signed-in account,
                real scanning runs through the secure server-side Gemini pipeline after user
                consent. User confirmation is always required before treating any clue as verified.
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {DEMO_SIMULATED_EXTRACTIONS.map((item) => {
                const choice = simulatedDecisions[item.id] || "Awaiting Demo Review";
                return (
                  <article
                    key={item.id}
                    className="rounded-xl border border-[#E0DAD0] bg-white p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] uppercase text-[#6A5328]">
                          Simulated · {item.confidence}%
                        </span>
                        <span className="font-mono text-[11px] text-[#163C2E]">{choice}</span>
                      </div>
                      <h3 className="font-serif text-[21px] font-semibold text-[#14201C]">
                        {item.institution}
                      </h3>
                      <p className="text-[12.5px] text-[#5B6963]">
                        {item.category} · {item.maskedRef}
                      </p>
                      <p className="text-[12.5px] text-[#384540]">Nominee: {item.nominee}</p>
                      <p className="text-[12.5px] text-[#384540]">{item.note}</p>
                      <p className="font-mono text-[11px] text-[#5B6963]">Source: {item.source}</p>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-3 border-t border-[#E7E1D5]">
                      <button
                        type="button"
                        onClick={() =>
                          setSimulatedDecisions((prev) => ({ ...prev, [item.id]: "Confirmed (Demo)" }))
                        }
                        className="rounded-md bg-[#163C2E] px-3 py-1.5 text-[12px] font-medium text-[#FAF8F4] cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSimulatedDecisions((prev) => ({ ...prev, [item.id]: "Uncertain (Demo)" }))
                        }
                        className="rounded-md border border-[#D6CFC2] px-3 py-1.5 text-[12px] cursor-pointer"
                      >
                        Uncertain
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSimulatedDecisions((prev) => ({ ...prev, [item.id]: "Rejected (Demo)" }))
                        }
                        className="rounded-md border border-[#E6C7C7] px-3 py-1.5 text-[12px] text-[#7D2929] cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {/* CHECKLIST & LETTER */}
        {tab === "checklist" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
              <h2 className="font-serif text-[23px] font-semibold text-[#14201C] inline-flex items-center gap-2">
                <ClipboardList className="h-5 w-5 text-[#163C2E]" /> Example Claim Checklist
              </h2>
              <p className="text-[12.5px] text-[#5B6963]">
                Bank Savings Account — indicative checklist. Confirm final requirements with the
                branch.
              </p>
              <ul className="divide-y divide-[#E7E1D5] border-t border-b border-[#E7E1D5]">
                {DEMO_CHECKLIST.map((item) => (
                  <li key={item.doc} className="py-3 flex items-start justify-between gap-3 text-[13px]">
                    <div>
                      <p className="font-medium text-[#14201C]">{item.doc}</p>
                      <p className="text-[11.5px] text-[#5B6963]">{item.type}</p>
                    </div>
                    <span
                      className={`font-mono text-[11px] shrink-0 ${
                        item.status === "Uploaded" ? "text-[#163C2E]" : "text-[#7D2929]"
                      }`}
                    >
                      {item.status}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-3">
              <h2 className="font-serif text-[23px] font-semibold text-[#14201C]">
                Example Draft Claim Letter
              </h2>
              <pre className="whitespace-pre-wrap rounded-lg border border-[#E7E1D5] bg-[#FAF8F4] p-4 font-sans text-[13px] leading-relaxed text-[#2B3732] overflow-x-auto">
                {DEMO_CLAIM_LETTER}
              </pre>
            </div>
          </div>
        )}

        {/* CLAIM TIMELINE */}
        {tab === "timeline" && (
          <div className="rounded-xl border border-[#E0DAD0] bg-white p-6 space-y-4">
            <h2 className="font-serif text-[24px] font-semibold text-[#14201C]">
              Example Claim Timeline (Fictional &amp; Manual)
            </h2>
            <p className="text-[13px] text-[#5B6963]">
              Demonstrates how authorized family members log submissions, acknowledgement numbers,
              additional document requests, and tasks. No live bank or insurer feeds are implied.
            </p>
            <ol className="space-y-4 border-l-2 border-[#C5D8CE] pl-5">
              {DEMO_TIMELINE.map((ev, idx) => (
                <li key={idx} className="relative space-y-1">
                  <CheckCircle2 className="absolute -left-[30px] top-0.5 h-4 w-4 text-[#163C2E] bg-white" />
                  <p className="font-mono text-[11.5px] text-[#5B6963]">
                    {ev.date} · {ev.claimCode} · {ev.actor}
                  </p>
                  <p className="text-[14.5px] font-semibold text-[#14201C]">{ev.title}</p>
                  <p className="text-[13px] text-[#384540]">{ev.details}</p>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </main>
  );
}

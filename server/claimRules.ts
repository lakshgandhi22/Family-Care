import { createId } from "./auth.ts";
import type {
  ClaimAssetSubType,
  DbClaimChecklistEntry,
  DbClaimRoadmapTask,
  DbDiscoveryCase,
  DbDiscoveryDocument,
  DbDiscoveryPossibleAsset,
} from "./db.ts";

export const LAST_CHECKED_DATE = "2026-12-25";

export interface OfficialSourceInfo {
  id: string;
  authority: string;
  title: string;
  url: string;
  lastCheckedDate: string;
  scope: string;
}

export const OFFICIAL_SOURCES: OfficialSourceInfo[] = [
  {
    id: "rbi",
    authority: "RBI",
    title: "Reserve Bank of India — Deceased Depositor Claims & Nomination Directions (2025)",
    url: "https://www.rbi.org.in",
    lastCheckedDate: LAST_CHECKED_DATE,
    scope: "Bank savings accounts, fixed deposits, nomination rules & simplified claim directions (RBI/2025-26/82 & 2025-26/95).",
  },
  {
    id: "irdai",
    authority: "IRDAI",
    title: "IRDAI — Policyholder Protection & Claim Settlement Guidelines",
    url: "https://www.irdai.gov.in",
    lastCheckedDate: LAST_CHECKED_DATE,
    scope: "Life and health insurance claim timelines (generally 30 days after complete documents; 90 days if investigated).",
  },
  {
    id: "bimabharosa",
    authority: "IRDAI Bima Bharosa",
    title: "Bima Bharosa — Insurance Grievance & Claim Tracking Portal",
    url: "https://bimabharosa.irdai.gov.in",
    lastCheckedDate: LAST_CHECKED_DATE,
    scope: "Escalating delayed or disputed life/health insurance claims.",
  },
  {
    id: "lic",
    authority: "LIC",
    title: "Life Insurance Corporation of India — Death Claim Forms & Settlement",
    url: "https://licindia.in",
    lastCheckedDate: LAST_CHECKED_DATE,
    scope: "LIC death claim requirements including Claim Form A (3783 / 3783A) and NEFT settlement.",
  },
  {
    id: "amfi",
    authority: "AMFI",
    title: "AMFI — Transmission of Mutual Fund Units (Forms T1/T2/T3 & Ready Reckoner)",
    url: "https://www.amfiindia.com/investor-corner/download-various-forms",
    lastCheckedDate: LAST_CHECKED_DATE,
    scope: "Standardized mutual fund transmission forms, affidavits, and KYC guidelines.",
  },
  {
    id: "sebi",
    authority: "SEBI",
    title: "SEBI — Transmission of Securities & Demat Shares Circulars",
    url: "https://www.sebi.gov.in",
    lastCheckedDate: LAST_CHECKED_DATE,
    scope: "Demat/share transmission guidelines for nominees and legal heirs (including simplified documentation thresholds).",
  },
  {
    id: "epfo",
    authority: "EPFO",
    title: "EPFO — Composite Claim Form in Death Cases (Form 20, 10D, 5IF)",
    url: "https://www.epfindia.gov.in",
    lastCheckedDate: LAST_CHECKED_DATE,
    scope: "PF withdrawal (Form 20), EPS pension (Form 10D), and EDLI insurance (Form 5IF).",
  },
  {
    id: "pfrda",
    authority: "PFRDA",
    title: "PFRDA — NPS Exit & Withdrawal Regulations (Death of Subscriber)",
    url: "https://www.pfrda.org.in",
    lastCheckedDate: LAST_CHECKED_DATE,
    scope: "National Pension System death exit regulatory rules.",
  },
  {
    id: "npstrust",
    authority: "NPS Trust",
    title: "NPS Trust — Subscriber & Claimant Withdrawal Information",
    url: "https://npstrust.org.in",
    lastCheckedDate: LAST_CHECKED_DATE,
    scope: "CRA operational forms and claim submission references via PoP / Nodal Office.",
  },
];

export const ALL_SUBTYPES: ClaimAssetSubType[] = [
  "Bank savings accounts",
  "Fixed deposits",
  "Life insurance",
  "Health insurance",
  "Mutual funds",
  "Shares and demat accounts",
  "EPF",
  "PPF",
  "NPS",
  "Pension accounts",
];

function getSource(id: string): { label: string; url: string | null } {
  const found = OFFICIAL_SOURCES.find((s) => s.id === id);
  if (!found) {
    return { label: "Please confirm with the institution.", url: null };
  }
  return { label: found.authority, url: found.url };
}

export function normalizeClaimSubType(
  assetCategory: string,
  institutionName = "",
  notes = ""
): ClaimAssetSubType {
  const combined = `${assetCategory} ${institutionName} ${notes}`.toLowerCase();
  if (combined.includes("fixed deposit") || /\bfd\b|\brd\b|term deposit/.test(combined)) {
    return "Fixed deposits";
  }
  if (combined.includes("health insurance") || combined.includes("mediclaim")) {
    return "Health insurance";
  }
  if (combined.includes("life insurance") || combined.includes("lic") || combined.includes("term plan") || combined.includes("term insurance")) {
    return "Life insurance";
  }
  if (combined.includes("mutual fund") || combined.includes("amc") || combined.includes("sip") || combined.includes("folio")) {
    return "Mutual funds";
  }
  if (combined.includes("demat") || combined.includes("share") || combined.includes("stock") || combined.includes("cdsl") || combined.includes("nsdl")) {
    return "Shares and demat accounts";
  }
  if (combined.includes("epf") || combined.includes("epfo") || /\buan\b/.test(combined) || combined.includes("provident fund")) {
    if (combined.includes("ppf") || combined.includes("public provident")) return "PPF";
    return "EPF";
  }
  if (combined.includes("ppf") || combined.includes("public provident")) {
    return "PPF";
  }
  if (combined.includes("nps") || combined.includes("pfrda") || /\bpran\b/.test(combined) || combined.includes("national pension")) {
    return "NPS";
  }
  if (combined.includes("pension") || combined.includes("annuity")) {
    return "Pension accounts";
  }
  return "Bank savings accounts";
}

function findMatchingDoc(
  docs: DbDiscoveryDocument[],
  keywords: string[]
): DbDiscoveryDocument | null {
  for (const doc of docs) {
    const hay = `${doc.category} ${doc.originalName} ${doc.notes}`.toLowerCase();
    if (keywords.some((kw) => hay.includes(kw.toLowerCase()))) {
      return doc;
    }
  }
  return null;
}

interface ChecklistTemplate {
  documentName: string;
  reason: string;
  requirementType: "Mandatory" | "Conditional" | "Institution-dependent";
  matchKeywords: string[];
  howToObtain: string;
  sourceId: string;
  needsInstitutionConfirm?: boolean;
}

function getTemplatesForSubType(
  subType: ClaimAssetSubType,
  hasNominee: boolean,
  isMinorNominee: boolean,
  hasMultipleHeirs: boolean,
  hasWill: boolean,
  hasDispute: boolean,
  additionalDocsRequested: boolean,
  institutionName: string
): ChecklistTemplate[] {
  const isLic = /lic/i.test(institutionName);
  const items: ChecklistTemplate[] = [
    {
      documentName: "Certified Death Certificate",
      reason: "Primary proof of death required before any institution can process a claim.",
      requirementType: "Mandatory",
      matchKeywords: ["death certificate", "death_cert", "deathcert"],
      howToObtain: "Obtain certified copies (or QR-verifiable e-copy) from the municipal corporation or local registrar of births and deaths.",
      sourceId:
        subType === "Bank savings accounts" || subType === "Fixed deposits"
          ? "rbi"
          : subType === "Life insurance" || subType === "Health insurance"
            ? isLic ? "lic" : "irdai"
            : subType === "Mutual funds"
              ? "amfi"
              : subType === "Shares and demat accounts"
                ? "sebi"
                : subType === "EPF"
                  ? "epfo"
                  : subType === "NPS"
                    ? "pfrda"
                    : "none",
    },
    {
      documentName: "Claimant KYC (Identity & Address Proof)",
      reason: "Verifies the identity and address of the nominee, survivor, or legal heir submitting the claim.",
      requirementType: "Mandatory",
      matchKeywords: ["identity proof", "address proof", "kyc", "aadhaar", "voter", "passport", "driving", "dl"],
      howToObtain: "Provide self-attested copies of PAN, Aadhaar, passport, or driver's license (masked copies for uploads).",
      sourceId:
        subType === "Mutual funds" ? "amfi"
          : subType === "Shares and demat accounts" ? "sebi"
            : subType === "Bank savings accounts" || subType === "Fixed deposits" ? "rbi"
              : "irdai",
    },
    {
      documentName: "Deceased Person's PAN Reference",
      reason: "Required for KYC verification, tax reporting, and high-value transmission matching.",
      requirementType: "Conditional",
      matchKeywords: ["pan document", "pan"],
      howToObtain: "Copy from tax returns, demat records, or physical PAN card.",
      sourceId: subType === "Mutual funds" ? "amfi" : subType === "Shares and demat accounts" ? "sebi" : "none",
      needsInstitutionConfirm: true,
    },
  ];

  // Asset-specific forms & supporting docs
  switch (subType) {
    case "Bank savings accounts":
      items.push(
        {
          documentName: "Bank Deceased Claim Form (Survivor / Nominee / Legal Heir)",
          reason: "Official institution form used to initiate closure or settlement of the savings account.",
          requirementType: "Mandatory",
          matchKeywords: ["claim form", "bank claim"],
          howToObtain: "Collect from the deceased account holder's home branch or download from the bank's official website.",
          sourceId: "rbi",
          needsInstitutionConfirm: true,
        },
        {
          documentName: "Passbook / Account Statement / Unused Cheque Book",
          reason: "Helps verify the account reference and settle any remaining balance cleanly.",
          requirementType: "Institution-dependent",
          matchKeywords: ["passbook", "bank statement", "statement"],
          howToObtain: "Locate physical passbook/statements or request a duplicate statement from the branch.",
          sourceId: "rbi",
          needsInstitutionConfirm: true,
        },
        {
          documentName: "Claimant Bank Account Proof (Cancelled Cheque / Passbook)",
          reason: "Enables direct NEFT/electronic settlement to the verified claimant's bank account.",
          requirementType: "Mandatory",
          matchKeywords: ["cancelled cheque", "cheque", "mandate"],
          howToObtain: "Provide a cancelled cheque leaf or first page of the claimant's bank passbook.",
          sourceId: "rbi",
        }
      );
      break;

    case "Fixed deposits":
      items.push(
        {
          documentName: "Fixed Deposit Claim / Closure Form",
          reason: "Required by the bank or institution to settle or transfer FD/RD proceeds.",
          requirementType: "Mandatory",
          matchKeywords: ["fd claim", "claim form", "deposit claim"],
          howToObtain: "Obtain from the issuing bank branch or official bank website.",
          sourceId: "rbi",
          needsInstitutionConfirm: true,
        },
        {
          documentName: "Original Fixed Deposit Receipt(s) / Advice",
          reason: "Confirms deposit number, maturity date, and holding pattern (joint/single).",
          requirementType: "Institution-dependent",
          matchKeywords: ["fixed deposit", "fd receipt", "fdr", "deposit", "bank statement"],
          howToObtain: "Locate original deposit receipts or submit a lost-receipt indemnity if missing (please confirm with the bank).",
          sourceId: "rbi",
          needsInstitutionConfirm: true,
        },
        {
          documentName: "Claimant NEFT / Bank Mandate Proof",
          reason: "Used for electronic transfer of matured or pre-closed deposit proceeds.",
          requirementType: "Mandatory",
          matchKeywords: ["cancelled cheque", "cheque", "mandate"],
          howToObtain: "Cancelled cheque or bank passbook copy showing claimant's name, account number, and IFSC.",
          sourceId: "rbi",
        }
      );
      break;

    case "Life insurance":
      items.push(
        {
          documentName: isLic ? "LIC Claim Form A (Form 3783 / 3783A)" : "Insurer Death Claim Form",
          reason: "Formal claimant statement notifying the insurer of the death and claim details.",
          requirementType: "Mandatory",
          matchKeywords: ["claim form", "3783", "insurance claim"],
          howToObtain: isLic
            ? "Download Form 3783 (or 3783A if policy ran 3+ years) from licindia.in or collect at the servicing branch."
            : "Request from the insurer's official website, branch, or claims portal.",
          sourceId: isLic ? "lic" : "irdai",
          needsInstitutionConfirm: !isLic,
        },
        {
          documentName: "Original Life Insurance Policy Document / Bond",
          reason: "Standard document verifying policy terms, sum assured, and registered endorsements.",
          requirementType: "Mandatory",
          matchKeywords: ["insurance polic", "policy bond", "policy schedule", "lic_policy", "policy"],
          howToObtain: "Locate the original bond; if lost, ask the insurer about indemnity bond / duplicate policy procedures.",
          sourceId: isLic ? "lic" : "irdai",
        },
        {
          documentName: "NEFT Mandate & Cancelled Cheque of Claimant",
          reason: "Allows direct electronic payout of approved claim proceeds.",
          requirementType: "Mandatory",
          matchKeywords: ["neft", "cancelled cheque", "mandate"],
          howToObtain: "Obtain NEFT form from the insurer and attach a cancelled cheque/bank proof.",
          sourceId: isLic ? "lic" : "irdai",
        },
        {
          documentName: "Medical / Hospital Records or FIR & Post-Mortem Report",
          reason: "May be requested if death was accidental or occurred during early policy years (e.g., within 3 years).",
          requirementType: "Conditional",
          matchKeywords: ["medical", "hospital", "fir", "post-mortem", "postmortem"],
          howToObtain: "Obtain discharge/treatment summaries from the treating hospital, or FIR/PMR from police authorities if accidental.",
          sourceId: isLic ? "lic" : "irdai",
          needsInstitutionConfirm: true,
        }
      );
      break;

    case "Health insurance":
      items.push(
        {
          documentName: "Health Insurance Reimbursement / Claim Form",
          reason: "Used to claim pending pre-death hospitalization or medical bills covered under the policy.",
          requirementType: "Mandatory",
          matchKeywords: ["claim form", "reimbursement"],
          howToObtain: "Download from the insurer or TPA's official website.",
          sourceId: "irdai",
          needsInstitutionConfirm: true,
        },
        {
          documentName: "Original Hospital Bills, Discharge Summary & Payment Receipts",
          reason: "Documents covered medical expenses and treatment timeline.",
          requirementType: "Mandatory",
          matchKeywords: ["hospital", "bill", "discharge", "medical", "receipt"],
          howToObtain: "Request certified itemized bills and final discharge/death summary from the hospital billing desk.",
          sourceId: "irdai",
        },
        {
          documentName: "Health Insurance Policy Copy & Member Card",
          reason: "Confirms policy validity, insured person, and coverage terms.",
          requirementType: "Mandatory",
          matchKeywords: ["insurance polic", "health", "policy"],
          howToObtain: "Retrieve from email archives, employer HR (if group policy), or insurer portal.",
          sourceId: "irdai",
        }
      );
      break;

    case "Mutual funds":
      items.push(
        {
          documentName: "AMFI Transmission Request Form (T2 / T3)",
          reason: "Standardized form for transferring mutual fund units to surviving joint holder (T2) or nominee/legal heir (T3).",
          requirementType: "Mandatory",
          matchKeywords: ["t2", "t3", "transmission form", "transmission"],
          howToObtain: "Download the latest Form T2/T3 and Ready Reckoner from AMFI's official forms page or the AMC/RTA website (CAMS/KFintech).",
          sourceId: "amfi",
        },
        {
          documentName: "Mutual Fund Account Statement / Folio Reference",
          reason: "Identifies scheme names, folio numbers, and unit holdings across AMCs.",
          requirementType: "Conditional",
          matchKeywords: ["investment statement", "mutual fund", "mf_statement", "cas", "folio"],
          howToObtain: "Use existing CAS/AMC statements or request a consolidated statement via CAMS/KFintech/NSDL/CDSL using the deceased's PAN.",
          sourceId: "amfi",
        },
        {
          documentName: "Claimant KYC Compliance & Bank Account Proof",
          reason: "SEBI/AMFI require the receiving claimant to be KYC-compliant with verified bank mandate details.",
          requirementType: "Mandatory",
          matchKeywords: ["kyc", "cancelled cheque", "bank proof"],
          howToObtain: "Submit claimant KYC acknowledgement and a cancelled cheque/bank statement copy.",
          sourceId: "amfi",
        }
      );
      break;

    case "Shares and demat accounts":
      items.push(
        {
          documentName: "Transmission Request Form (TRF) for Demat Account",
          reason: "Formal request to transfer securities from the deceased's demat account to the nominee or legal heir.",
          requirementType: "Mandatory",
          matchKeywords: ["trf", "transmission form", "transmission"],
          howToObtain: "Obtain from the Depository Participant (DP / broker) where the demat account is held.",
          sourceId: "sebi",
          needsInstitutionConfirm: true,
        },
        {
          documentName: "Client Master List (CML) of Claimant's Demat Account",
          reason: "Confirms the active destination demat account where shares will be credited.",
          requirementType: "Mandatory",
          matchKeywords: ["cml", "client master", "demat"],
          howToObtain: "Download signed/stamped CML from your Depository Participant (broker) app or branch.",
          sourceId: "sebi",
        },
        {
          documentName: "Latest Demat Holding Statement (NSDL / CDSL)",
          reason: "Lists ISINs, share quantities, and joint/nominee status.",
          requirementType: "Conditional",
          matchKeywords: ["demat", "holding", "investment statement", "cdsl", "nsdl"],
          howToObtain: "Locate CAS email statement or request a holding statement from the DP.",
          sourceId: "sebi",
          needsInstitutionConfirm: true,
        }
      );
      break;

    case "EPF":
      items.push(
        {
          documentName: "EPFO Composite Claim Form in Death Cases (Form 20 / 10D / 5IF)",
          reason: "Unified form to claim Provident Fund balance (Form 20), EPS pension (Form 10D), and EDLI insurance (Form 5IF) as applicable.",
          requirementType: "Mandatory",
          matchKeywords: ["form 20", "10d", "5if", "composite", "epf claim"],
          howToObtain: "Download from epfindia.gov.in or obtain through the last employer / regional EPFO office.",
          sourceId: "epfo",
        },
        {
          documentName: "UAN / Member ID & Service Details",
          reason: "Identifies the deceased member's PF account and last employer records.",
          requirementType: "Conditional",
          matchKeywords: ["uan", "epf", "pf", "salary"],
          howToObtain: "Check old salary slips, Form 16, or contact the last employer's HR department.",
          sourceId: "epfo",
          needsInstitutionConfirm: true,
        },
        {
          documentName: "Claimant Bank Account Proof (Cancelled Cheque / Passbook)",
          reason: "Required for direct ECS/NEFT credit of PF/EDLI/pension benefits.",
          requirementType: "Mandatory",
          matchKeywords: ["cancelled cheque", "cheque", "passbook"],
          howToObtain: "Provide a cancelled cheque or bank passbook page showing IFSC and account holder name.",
          sourceId: "epfo",
        }
      );
      break;

    case "PPF":
      items.push(
        {
          documentName: "PPF Closure Claim Form (Post Office / Bank Specific)",
          reason: "Used to apply for closure and payout of the deceased subscriber's PPF balance.",
          requirementType: "Mandatory",
          matchKeywords: ["ppf", "closure form", "claim form"],
          howToObtain: "Obtain directly from the bank branch or post office maintaining the PPF account (Please confirm with the institution).",
          sourceId: "none",
          needsInstitutionConfirm: true,
        },
        {
          documentName: "Original PPF Passbook",
          reason: "Tracks account number, opening date, and cumulative deposits.",
          requirementType: "Institution-dependent",
          matchKeywords: ["passbook", "ppf"],
          howToObtain: "Locate physical PPF passbook; ask the branch about lost-passbook procedure if unavailable.",
          sourceId: "none",
          needsInstitutionConfirm: true,
        }
      );
      break;

    case "NPS":
      items.push(
        {
          documentName: "NPS Death Exit / Withdrawal Form (via CRA)",
          reason: "Initiates claim settlement for accumulated NPS pension wealth under PFRDA regulations.",
          requirementType: "Mandatory",
          matchKeywords: ["nps", "withdrawal form", "exit form", "death exit"],
          howToObtain: "Obtain from the respective CRA portal (Protean/KFintech/CAMS), NPS Trust, or Nodal Office / Point of Presence (PoP).",
          sourceId: "pfrda",
          needsInstitutionConfirm: true,
        },
        {
          documentName: "PRAN Card / NPS Statement Reference",
          reason: "Identifies the subscriber's PRAN and sector (Government vs. All Citizen / Corporate).",
          requirementType: "Conditional",
          matchKeywords: ["pran", "nps", "investment statement"],
          howToObtain: "Check email statements, employer payroll records, or physical PRAN kit.",
          sourceId: "npstrust",
          needsInstitutionConfirm: true,
        }
      );
      break;

    case "Pension accounts":
      items.push(
        {
          documentName: "Family Pension / Arrears Claim Form",
          reason: "Required by the pension disbursing bank, employer, or treasury to settle pending pension/arrears.",
          requirementType: "Institution-dependent",
          matchKeywords: ["pension", "ppo", "arrears"],
          howToObtain: "Confirm the exact form directly with the pension disbursing bank, employer, or treasury office.",
          sourceId: "none",
          needsInstitutionConfirm: true,
        },
        {
          documentName: "Pension Payment Order (PPO) / Annuity Policy Copy",
          reason: "Provides the official pension reference and family pension nomination status.",
          requirementType: "Institution-dependent",
          matchKeywords: ["ppo", "pension", "annuity"],
          howToObtain: "Locate physical PPO book or request a copy from the employer / pension authority.",
          sourceId: "none",
          needsInstitutionConfirm: true,
        }
      );
      break;
  }

  // Conditional legal / special-case docs
  if (!hasNominee) {
    items.push({
      documentName: "Legal Heir Certificate / Succession Certificate (if requested)",
      reason: "When no nominee is registered, institutions often ask for legal heir proof, indemnity bond, or succession certificate depending on balance threshold and policy.",
      requirementType: "Conditional",
      matchKeywords: ["legal heir", "succession certificate", "succession"],
      howToObtain: "Legal heir certificates are issued by local revenue authorities (Tehsildar/SDM); succession certificates are granted by a civil court. Confirm with the institution if simplified threshold documentation applies.",
      sourceId:
        subType === "Bank savings accounts" || subType === "Fixed deposits" ? "rbi"
          : subType === "Mutual funds" ? "amfi"
            : subType === "Shares and demat accounts" ? "sebi"
              : "none",
      needsInstitutionConfirm: true,
    });
    items.push({
      documentName: "Indemnity Bond / Affidavit-cum-NOC from Co-Heirs",
      reason: "Commonly requested for simplified settlement without court succession orders when there is no nominee and multiple heirs exist.",
      requirementType: "Institution-dependent",
      matchKeywords: ["indemnity", "affidavit", "noc", "consent"],
      howToObtain: "Use the specific stamp-paper format provided by the bank, AMC, DP, or insurer (do not use generic templates without confirmation).",
      sourceId:
        subType === "Mutual funds" ? "amfi"
          : subType === "Shares and demat accounts" ? "sebi"
            : subType === "Bank savings accounts" || subType === "Fixed deposits" ? "rbi"
              : "none",
      needsInstitutionConfirm: true,
    });
  }

  if (hasMultipleHeirs && !hasNominee) {
    items.push({
      documentName: "KYC & Signed Consent / NOC of All Legal Heirs",
      reason: "Helps prevent disputes and satisfies institutional verification when multiple legal heirs claim the asset.",
      requirementType: "Conditional",
      matchKeywords: ["noc", "consent", "heir"],
      howToObtain: "Collect signed consent/disclaimer letters and KYC copies from every legal heir on the institution's preferred format.",
      sourceId: subType === "Mutual funds" ? "amfi" : "none",
      needsInstitutionConfirm: true,
    });
  }

  if (isMinorNominee) {
    items.push({
      documentName: "Minor Nominee Age Proof & Natural/Legal Guardian Proof",
      reason: "When a nominee is a minor, payouts generally require verification of the appointed guardian and guardianship authority.",
      requirementType: "Conditional",
      matchKeywords: ["guardian", "birth certificate", "minor"],
      howToObtain: "Attach minor's birth certificate plus guardian's KYC and court guardianship order if applicable (confirm with the institution).",
      sourceId: subType === "Life insurance" ? "irdai" : "none",
      needsInstitutionConfirm: true,
    });
  }

  if (hasWill) {
    items.push({
      documentName: "Copy of Will (and Probate / Letters of Administration if required)",
      reason: "If a will exists, institutions may verify the executor's authority and whether probate applies under local succession law.",
      requirementType: "Conditional",
      matchKeywords: ["will", "probate"],
      howToObtain: "Use the attested copy of the will; consult a qualified legal professional regarding probate requirements.",
      sourceId: "none",
      needsInstitutionConfirm: true,
    });
  }

  if (hasDispute) {
    items.push({
      documentName: "Court Order / Formal Settlement Agreement (if disputed)",
      reason: "Institutions generally freeze payouts during an active family or legal dispute until resolved lawfully.",
      requirementType: "Institution-dependent",
      matchKeywords: ["court", "order", "settlement", "dispute"],
      howToObtain: "Obtain certified copies through your legal counsel once the dispute is resolved.",
      sourceId: "none",
      needsInstitutionConfirm: true,
    });
  }

  if (additionalDocsRequested) {
    items.push({
      documentName: "Institution-Requested Additional Clarification / Supporting Papers",
      reason: "The institution specifically requested extra verification documents beyond the standard initial checklist.",
      requirementType: "Institution-dependent",
      matchKeywords: ["clarification", "additional", "letter", "endorsement"],
      howToObtain: "Review the institution's written deficiency notice carefully and confirm exact stamp/attestation requirements before submitting.",
      sourceId: "none",
      needsInstitutionConfirm: true,
    });
  }

  return items;
}

export function buildAssetChecklist(
  subType: ClaimAssetSubType,
  c: DbDiscoveryCase,
  asset: {
    institutionName: string;
    hasNominee: boolean;
  },
  additionalDocsRequested: boolean
): DbClaimChecklistEntry[] {
  const templates = getTemplatesForSubType(
    subType,
    asset.hasNominee,
    c.legal.minorNomineePresent === "Yes",
    c.legal.multipleLegalHeirs === "Yes",
    c.legal.willAvailable === "Yes",
    c.legal.ongoingDispute === "Yes",
    additionalDocsRequested,
    asset.institutionName
  );

  return templates.map((t) => {
    const matched = findMatchingDoc(c.documents, t.matchKeywords);
    const src = getSource(t.sourceId);
    const available = Boolean(matched);
    const needsConfirm = Boolean(t.needsInstitutionConfirm || !src.url);
    return {
      id: createId("chk"),
      documentName: t.documentName,
      reason: t.reason,
      requirementType: t.requirementType,
      available,
      matchedDocumentId: matched?.id ?? null,
      matchedDocumentName: matched?.originalName ?? "",
      verificationStatus: available
        ? "Uploaded"
        : needsConfirm
          ? "Institution Confirmation Required"
          : "Missing",
      howToObtain: t.howToObtain,
      sourceLabel: src.label,
      sourceUrl: src.url,
      lastCheckedDate: LAST_CHECKED_DATE,
      needsInstitutionConfirm: needsConfirm,
    };
  });
}

export interface SpecialCaseGuidanceItem {
  key: string;
  title: string;
  en: string;
  hi: string;
  gu: string;
  note: string;
}

export function detectSpecialCases(
  c: DbDiscoveryCase,
  asset?: { nomineeName?: string; hasNominee?: boolean; maskedReference?: string; additionalDocsRequested?: boolean }
): SpecialCaseGuidanceItem[] {
  const out: SpecialCaseGuidanceItem[] = [];
  const noNominee =
    c.legal.noNomineeKnown === "Yes" ||
    (asset ? !asset.hasNominee : false);
  const nomineeDifferent = Boolean(
    asset?.nomineeName &&
    c.claimant.fullName &&
    !asset.nomineeName.toLowerCase().includes(c.claimant.fullName.toLowerCase().split(" ")[0])
  );
  const missingDetails =
    c.knowsAllAssets === "I don't know all the details" ||
    (asset && (!asset.maskedReference || asset.maskedReference === "Not provided"));
  const addDocs =
    Boolean(asset?.additionalDocsRequested) ||
    (c.claimPlans || []).some((p) => p.additionalDocsRequested);

  if (noNominee) {
    out.push({
      key: "no_nominee",
      title: "No Nominee Registered",
      en: "Contact the institution and ask about their no-nominee settlement process. Depending on the asset value and rules, they may accept simplified documentation (affidavit/indemnity) or request a legal heir or succession certificate.",
      hi: "संस्था से संपर्क करें और बिना नॉमिनी के क्लेम की प्रक्रिया पूछें। राशि और नियमों के अनुसार, वे सरल दस्तावेज़ (शपथपत्र/क्षतिपूर्ति बॉन्ड) स्वीकार कर सकते हैं या कानूनी उत्तराधिकारी / उत्तराधिकार प्रमाणपत्र मांग सकते हैं।",
      gu: "સંસ્થાનો સંપર્ક કરીને નોમિની વગરની ક્લેમ પ્રક્રિયા પૂછો. રકમ અને નિયમો પ્રમાણે તેઓ સરળ દસ્તાવેજો (સોગંદનામું/ઇન્ડેમ્નિટી બોન્ડ) સ્વીકારી શકે છે અથવા કાનૂની વારસદાર / સક્સેશન સર્ટિફિકેટ માંગી શકે છે.",
      note: "Final requirement is decided by the institution under applicable law.",
    });
  }

  if (nomineeDifferent || c.legal.conflictingNomineeInfo === "Yes") {
    out.push({
      key: "nominee_different",
      title: "Nominee Different From Claimant / Conflicting Records",
      en: "Verify the exact registered nominee directly with the institution. Remember that a nominee is generally treated as a custodian/trustee for lawful heirs—not automatically the sole legal owner. Coordinate with the nominee and legal heirs before filing.",
      hi: "संस्था से सीधे पंजीकृत नॉमिनी की पुष्टि करें। ध्यान रखें कि नॉमिनी सामान्यतः कानूनी उत्तराधिकारियों के लिए ट्रस्टी/कस्टोडियन होता है, अपने आप एकमात्र कानूनी मालिक नहीं। क्लेम से पहले नॉमिनी और सभी उत्तराधिकारियों से समन्वय करें।",
      gu: "સંસ્થા પાસેથી સીધી નોંધાયેલા નોમિનીની ખાતરી કરો. યાદ રાખો કે નોમિની સામાન્ય રીતે કાનૂની વારસદારો માટે ટ્રસ્ટી હોય છે, આપોઆપ એકમાત્ર કાનૂની માલિક નથી. ક્લેમ પહેલાં નોમિની અને વારસદારો સાથે સંકલન કરો.",
      note: "This guidance is informational only and does not determine legal ownership.",
    });
  }

  if (c.legal.multipleLegalHeirs === "Yes") {
    out.push({
      key: "multiple_heirs",
      title: "Multiple Legal Heirs",
      en: "List all legal heirs clearly and gather their KYC copies. Ask the institution whether they require a joint claim application, combined affidavit-cum-NOC, or formal succession proof.",
      hi: "सभी कानूनी उत्तराधिकारियों की सूची बनाएं और उनके KYC दस्तावेज़ एकत्र करें। संस्था से पूछें कि क्या संयुक्त क्लेम फ़ॉर्म, शपथपत्र-सह-NOC या उत्तराधिकार प्रमाणपत्र आवश्यक होगा।",
      gu: "બધા કાનૂની વારસદારોની યાદી બનાવો અને તેમના KYC દસ્તાવેજો એકત્ર કરો. સંસ્થાને પૂછો કે સંયુક્ત ક્લેમ ફોર્મ, સોગંદનામું-કમ-NOC અથવા સક્સેશન સર્ટિફિકેટ જરૂરી છે કે નહીં.",
      note: "Confirm exact NOC/affidavit wording with the institution before notarizing.",
    });
  }

  if (c.legal.minorNomineePresent === "Yes") {
    out.push({
      key: "minor_nominee",
      title: "Minor Nominee Present",
      en: "Prepare the minor nominee's age proof (birth certificate) along with the natural or court-appointed guardian's KYC. Ask the institution whether they require a separate guardianship order or minor bank account.",
      hi: "नाबालिग नॉमिनी का जन्म प्रमाणपत्र और प्राकृतिक या न्यायालय द्वारा नियुक्त अभिभावक के KYC तैयार रखें। संस्था से पूछें कि क्या अलग अभिभावक आदेश या नाबालिग का बैंक खाता आवश्यक है।",
      gu: "સગીર નોમિનીનો જન્મ દાખલો અને કુદરતી અથવા કોર્ટ દ્વારા નિયુક્ત વાલીના KYC તૈયાર રાખો. સંસ્થાને પૂછો કે અલગ વાલીપણું ઓર્ડર અથવા સગીરના નામે બેંક ખાતું જરૂરી છે કે નહીં.",
      note: "Payout rules for minors vary by institution and governing law.",
    });
  }

  if (c.legal.willAvailable === "No" || c.legal.willAvailable === "Unknown") {
    out.push({
      key: "no_will",
      title: "No Will Available",
      en: "Without a will, succession follows applicable personal/intestate law. Focus first on obtaining the death certificate and checking with each institution whether legal heir documents or a succession certificate are needed.",
      hi: "वसीयत न होने पर लागू उत्तराधिकार कानून के अनुसार वितरण होता है। पहले मृत्यु प्रमाणपत्र प्राप्त करें और प्रत्येक संस्था से पूछें कि कानूनी उत्तराधिकारी दस्तावेज़ या उत्तराधिकार प्रमाणपत्र आवश्यक हैं या नहीं।",
      gu: "વસિયત ન હોય ત્યારે લાગુ વારસાઈ કાયદા મુજબ વહેંચણી થાય છે. પહેલા મૃત્યુ પ્રમાણપત્ર મેળવો અને દરેક સંસ્થાને પૂછો કે વારસદાર દસ્તાવેજો કે સક્સેશન સર્ટિફિકેટ જરૂરી છે કે નહીં.",
      note: "Consult a qualified lawyer for personal-law succession questions.",
    });
  }

  const hasDeathCertDoc = c.documents.some((d) =>
    `${d.category} ${d.originalName}`.toLowerCase().includes("death")
  );
  if (
    c.legal.deathCertificateAvailable === "No" ||
    c.legal.deathCertificateAvailable === "Unknown" ||
    !hasDeathCertDoc
  ) {
    out.push({
      key: "missing_death_cert",
      title: "Missing Death Certificate",
      en: "Apply promptly at the local municipal corporation or registrar of births and deaths for multiple certified copies (or QR-verifiable digital copy). Most institutions cannot formally finalize a claim without it.",
      hi: "स्थानीय नगर निगम या जन्म-मृत्यु पंजीयक कार्यालय से मृत्यु प्रमाणपत्र की कई प्रमाणित प्रतियां (या QR-सत्यापित डिजिटल प्रति) प्राप्त करें। इसके बिना अधिकांश संस्थाएं क्लेम अंतिम रूप से पूरा नहीं कर सकतीं।",
      gu: "સ્થાનિક મ્યુનિસિપલ કોર્પોરેશન અથવા જન્મ-મરણ નોંધણી કચેરીમાંથી મૃત્યુ પ્રમાણપત્રની અનેક પ્રમાણિત નકલો (અથવા QR-વેરિફાઈડ ડિજિટલ નકલ) મેળવો. તેના વગર મોટાભાગની સંસ્થાઓ ક્લેમ પૂર્ણ કરી શકતી નથી.",
      note: "You can still organize asset records while waiting for the certificate.",
    });
  }

  if (c.legal.ongoingDispute === "Yes") {
    out.push({
      key: "family_dispute",
      title: "Ongoing Family or Legal Dispute",
      en: "Keep neutral written records of all correspondence and notify institutions calmly of any formal dispute. Institutions generally hold disputed payouts pending mutual settlement or a court order. Consider consulting a qualified advocate.",
      hi: "सभी पत्राचार का निष्पक्ष लिखित रिकॉर्ड रखें। किसी भी औपचारिक विवाद की स्थिति में संस्थाएं सामान्यतः आपसी समझौते या न्यायालय के आदेश तक भुगतान रोक कर रखती हैं। कृपया योग्य वकील से परामर्श लें।",
      gu: "બધા પત્રવ્યવહારનો તટસ્થ લેખિત રેકોર્ડ રાખો. ઔપચારિક વિવાદની સ્થિતિમાં સંસ્થાઓ સામાન્ય રીતે પરસ્પર સમાધાન અથવા કોર્ટના આદેશ સુધી ચુકવણી અટકાવી રાખે છે. યોગ્ય વકીલની સલાહ લો.",
      note: "Family Claim Helper does not decide disputes or guarantee claim outcomes.",
    });
  }

  if (missingDetails) {
    out.push({
      key: "missing_details",
      title: "Missing Financial Account Details",
      en: "Gather old passbooks, SMS/email alerts, ITR copies, and Form 16, then scan them in the AI Document Scanner tab. You can also visit the branch or RTA with the death certificate and masked PAN reference to request verification.",
      hi: "पुरानी पासबुक, SMS/ईमेल अलर्ट, ITR और फॉर्म 16 इकट्ठा करके AI Document Scanner में स्कैन करें। आप मृत्यु प्रमाणपत्र और PAN संदर्भ के साथ संस्था/RTA से खाता विवरण सत्यापन का अनुरोध भी कर सकते हैं।",
      gu: "જૂની પાસબુક, SMS/ઈમેલ એલર્ટ, ITR અને ફોર્મ 16 એકઠા કરીને AI Document Scanner માં સ્કેન કરો. તમે મૃત્યુ પ્રમાણપત્ર અને PAN સંદર્ભ સાથે સંસ્થા/RTA પાસે ખાતાની ચકાસણી પણ માંગી શકો છો.",
      note: "Only institutions can confirm whether an active account/policy exists.",
    });
  }

  if (addDocs) {
    out.push({
      key: "additional_docs",
      title: "Institution Requests Additional Documents",
      en: "Read the institution's written letter or email line by line, note the exact reference number and deadline, upload the newly requested papers, and prepare an Additional Document Submission cover letter before replying.",
      hi: "संस्था के लिखित पत्र या ईमेल को ध्यान से पढ़ें, संदर्भ संख्या और समय-सीमा नोट करें, मांगे गए अतिरिक्त दस्तावेज़ अपलोड करें और उत्तर भेजने से पहले कवर लेटर तैयार करें।",
      gu: "સંસ્થાના લેખિત પત્ર અથવા ઈમેલને ધ્યાનથી વાંચો, રેફરન્સ નંબર અને અંતિમ તારીખ નોંધો, માંગેલા વધારાના દસ્તાવેજો અપલોડ કરો અને જવાબ આપતા પહેલાં કવર લેટર તૈયાર કરો.",
      note: "Keep stamped acknowledgement copies of every follow-up submission.",
    });
  }

  return out;
}

export function buildClaimRoadmap(
  institutionName: string,
  subType: ClaimAssetSubType
): DbClaimRoadmapTask[] {
  const steps: Array<{ title: string; description: string }> = [
    {
      title: "Identify and verify the financial institution",
      description: `Confirm the exact servicing branch, AMC/RTA, insurer office, or EPFO/CRA unit for ${institutionName} (${subType}).`,
    },
    {
      title: "Review nominee and legal-heir information",
      description: "Cross-check registered nominee status, legal heir details, will availability, and any minor nominee or dispute considerations.",
    },
    {
      title: "Collect required documents",
      description: "Gather all mandatory and conditional checklist items (death certificate, KYC, account/policy proofs, and bank mandate).",
    },
    {
      title: "Obtain and complete the institution's claim form",
      description: `Download or collect the official ${institutionName} form. Never substitute draft letters for official forms.`,
    },
    {
      title: "Prepare the claim submission",
      description: "Attach self-attested copies, verify signatures/witnesses/stamps, and keep a complete photocopy set for your records.",
    },
    {
      title: "Submit documents to the institution",
      description: "Submit in person or through the institution's official registered portal/branch process. Family Claim Helper never auto-submits claims.",
    },
    {
      title: "Record acknowledgement / reference number",
      description: "Save the stamped receipt date, officer name, and official claim tracking reference number below.",
    },
    {
      title: "Follow up on pending requirements",
      description: "Monitor institution timelines, respond to deficiency letters promptly, and log any additional documents submitted.",
    },
    {
      title: "Record the final claim outcome",
      description: "Document approval, rejection reason, or escalation details (e.g., Bima Bharosa / banking ombudsman if applicable).",
    },
  ];

  return steps.map((s, idx) => ({
    id: createId("rmt"),
    stepNumber: idx + 1,
    title: s.title,
    description: s.description,
    completed: false,
    completedAt: null,
    completedByName: "",
    notes: "",
    attachedDocumentId: null,
    attachedDocumentName: "",
    acknowledgementRef: "",
  }));
}

export function computeClaimReadiness(c: DbDiscoveryCase) {
  const plans = c.claimPlans ?? [];
  const possibleAssets = c.possibleAssets ?? [];
  const awaitingReview = possibleAssets.filter(
    (p) =>
      p.status === "Unverified" ||
      p.status === "Awaiting User Review" ||
      p.status === "Uncertain"
  ).length;

  let docsAvailable = 0;
  let docsMissing = 0;
  let completedTasks = 0;
  let pendingTasks = 0;

  const byAsset = plans.map((plan) => {
    const pDocsTotal = plan.checklist.length;
    const pDocsAvail = plan.checklist.filter((d) => d.available).length;
    const pDocsMiss = pDocsTotal - pDocsAvail;
    const pTasksTotal = plan.roadmap.length;
    const pTasksDone = plan.roadmap.filter((t) => t.completed).length;
    const pTasksPend = pTasksTotal - pTasksDone;

    docsAvailable += pDocsAvail;
    docsMissing += pDocsMiss;
    completedTasks += pTasksDone;
    pendingTasks += pTasksPend;

    // Dynamic weighted readiness calculated solely from real docs + real completed roadmap tasks
    const totalWeight = pDocsTotal + pTasksTotal;
    const readinessPct =
      totalWeight > 0 ? Math.round(((pDocsAvail + pTasksDone) / totalWeight) * 100) : 0;

    return {
      planId: plan.id,
      possibleAssetId: plan.possibleAssetId,
      institutionName: plan.institutionName,
      subType: plan.subType,
      docsAvailable: pDocsAvail,
      docsMissing: pDocsMiss,
      completedTasks: pTasksDone,
      pendingTasks: pTasksPend,
      readinessPct,
    };
  });

  return {
    totalPossibleAssets: possibleAssets.length,
    assetsAwaitingReview: awaitingReview,
    checklistsGenerated: plans.length,
    documentsAvailable: docsAvailable,
    documentsMissing: docsMissing,
    completedActionItems: completedTasks,
    pendingActions: pendingTasks,
    readinessByAsset: byAsset,
  };
}

export function refreshChecklistAvailability(
  existingChecklist: DbClaimChecklistEntry[],
  docs: DbDiscoveryDocument[]
): DbClaimChecklistEntry[] {
  // Keep user-matched docs accurate if new docs were uploaded to the case
  return existingChecklist.map((entry) => {
    if (entry.matchedDocumentId && docs.some((d) => d.id === entry.matchedDocumentId)) {
      return entry;
    }
    const kwHint = entry.documentName.toLowerCase().split(/[\s/()-]+/).filter((w) => w.length >= 4);
    const hit = docs.find((d) => {
      const hay = `${d.category} ${d.originalName} ${d.notes}`.toLowerCase();
      return kwHint.slice(0, 3).some((w) => hay.includes(w));
    });
    if (hit) {
      return {
        ...entry,
        available: true,
        matchedDocumentId: hit.id,
        matchedDocumentName: hit.originalName,
        verificationStatus: "Uploaded",
      };
    }
    return {
      ...entry,
      available: false,
      matchedDocumentId: null,
      matchedDocumentName: "",
      verificationStatus: entry.needsInstitutionConfirm
        ? "Institution Confirmation Required"
        : "Missing",
    };
  });
}

export function buildAssetRefSummary(p: DbDiscoveryPossibleAsset) {
  return {
    hasNominee: Boolean(p.nomineeName && p.nomineeName.trim()),
    nomineeName: p.nomineeName || "",
    maskedReference: p.maskedReference || "Not provided",
  };
}

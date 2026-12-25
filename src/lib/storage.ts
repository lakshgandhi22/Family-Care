import type { ChecklistItem, FinancialCategory } from "../types";

export function createId(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${random}`;
}

const DEFAULT_CHECKLISTS: Record<FinancialCategory, string[]> = {
  "Bank Accounts": [
    "Certified copy of death certificate",
    "Bank deceased claim form (with or without nomination)",
    "Claimant KYC documents (photo ID & address proof)",
    "Passbook, cheque book, or latest account statement",
    "Legal heir / succession certificate (if no nominee recorded)",
  ],
  "Fixed Deposits": [
    "Certified copy of death certificate",
    "Original Fixed Deposit receipt or advice copy",
    "Bank deposit claim form",
    "Claimant KYC and receiving bank account details",
  ],
  "Life Insurance": [
    "Certified copy of death certificate",
    "Original policy bond or policy document copy",
    "Insurer death claim form",
    "Nominee photo ID, address proof, and cancelled cheque",
    "Medical cause-of-death or hospital summary (if requested by insurer)",
  ],
  "Health Insurance": [
    "Insurer intimation and reimbursement/cashless closure form",
    "Itemized hospital bills and discharge summary",
    "Death certificate and policy copy",
    "Claimant KYC and bank transfer details",
  ],
  "Mutual Funds": [
    "Transmission request form (Form T2 / T3 as applicable)",
    "Certified copy of death certificate",
    "Nominee or claimant KYC verification and bank mandate",
    "Consolidated Account Statement (CAS) or folio details",
  ],
  "Stocks and Demat": [
    "Depository transmission request form (TRF)",
    "Client Master Report (CMR) of claimant's Demat account",
    "Certified copy of death certificate",
    "Legal heir / succession documentation if nomination is absent",
  ],
  "EPF and PPF": [
    "EPF composite claim form in death cases (Form 20 / 10D / 5IF) or PPF closure form",
    "Certified copy of death certificate",
    "Employer attestation (if required for EPF)",
    "Nominee/beneficiary KYC and bank account proof",
  ],
  "NPS and Pension": [
    "Death withdrawal claim form for NPS / pension authority",
    "Certified copy of death certificate",
    "PRAN / Pension Payment Order (PPO) copy",
    "Nominee/spouse KYC and bank proof",
  ],
  "Property and Loans": [
    "Certified copy of death certificate",
    "Title deed, loan sanction letter, or mortgage protection policy copy",
    "Legal heir certificate or probate documentation",
    "Lender communication letter regarding loan closure or restructuring",
  ],
};

export function generateChecklistForCategory(category: FinancialCategory): ChecklistItem[] {
  const items = DEFAULT_CHECKLISTS[category] ?? DEFAULT_CHECKLISTS["Bank Accounts"];
  return items.map((label) => ({
    id: createId("chk"),
    label,
    checked: false,
  }));
}

export function formatReadableDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

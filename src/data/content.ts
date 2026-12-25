import type { FinancialCategory, InfoPageId } from "../types";

export const HERO_IMAGE = "/src/assets/images/hero_family_security_1798192726082.jpg";
export const VAULT_IMAGE = "/src/assets/images/journey_vault_prepare_1798192728229.jpg";
export const CLAIM_IMAGE = "/src/assets/images/journey_claim_guidance_1798192728632.jpg";
export const SECURITY_IMAGE = "/src/assets/images/security_estate_archive_1798192728416.jpg";

export const PROBLEMS = [
  {
    index: "01",
    title: "Forgotten Financial Assets",
    description:
      "Families may not know about all the deceased person's bank accounts, policies or investments.",
  },
  {
    index: "02",
    title: "Missing Nominee Information",
    description:
      "Nominee details may be outdated, unavailable or unknown.",
  },
  {
    index: "03",
    title: "Confusing Documentation",
    description:
      "Different institutions require different forms and supporting documents.",
  },
  {
    index: "04",
    title: "Unclear Claim Procedures",
    description:
      "Families struggle to understand where to begin and what to do next.",
  },
];

export const HOW_IT_WORKS = [
  {
    step: "01",
    title: "Organize",
    description: "Record financial assets and nominee details.",
  },
  {
    step: "02",
    title: "Discover",
    description: "Use document intelligence to identify potential financial connections.",
  },
  {
    step: "03",
    title: "Prepare",
    description: "Generate personalized document checklists and claim instructions.",
  },
  {
    step: "04",
    title: "Track",
    description: "Monitor each claim and manage pending actions.",
  },
];

export const CORE_FEATURES = [
  {
    title: "Family Financial Vault",
    description:
      "A calm, structured ledger to document bank accounts, policies, deposits, investments, and property records before an emergency.",
    featured: true,
  },
  {
    title: "Multi-member Family Access",
    description:
      "Invite trusted relatives with clearly scoped access so responsibility is shared thoughtfully rather than carried alone.",
    featured: false,
  },
  {
    title: "Nominee Management",
    description:
      "Keep a clear record of who is nominated on each individual account or policy, making outdated entries easy to spot and review.",
    featured: false,
  },
  {
    title: "AI Document Scanner",
    description:
      "Upload PDF statements, policy images, or pasted message notices to surface potential financial institutions and masked reference clues.",
    featured: true,
  },
  {
    title: "Financial Asset Discovery",
    description:
      "Organize scattered clues from available records after a loss so families can build a grounded inventory of institutions to contact.",
    featured: false,
  },
  {
    title: "Smart Claim Assistant",
    description:
      "Ask plain-language questions about claim paperwork, next steps, and nominee responsibilities while preparing submissions.",
    featured: false,
  },
  {
    title: "Document Checklist Generator",
    description:
      "Receive tailored, interactive document checklists matched to each category—from life insurance and bank deposits to EPF and Demat.",
    featured: false,
  },
  {
    title: "Claim Progress Tracker",
    description:
      "Track multiple institutional claims in one view from initial identification through submission, review, and final settlement.",
    featured: false,
  },
  {
    title: "Family Collaboration",
    description:
      "Coordinate household members around shared records, emergency instructions, and pending claim documents without scattered threads.",
    featured: false,
  },
  {
    title: "Financial Blind Spot Detection",
    description:
      "Automatically highlight entries missing nominee details, document locations, or designated emergency contacts before a crisis occurs.",
    featured: false,
  },
];

export const FINANCIAL_CATEGORIES: Array<{
  name: FinancialCategory;
  note: string;
}> = [
  { name: "Bank Accounts", note: "Savings, current, and joint accounts with branch records." },
  { name: "Fixed Deposits", note: "Term deposits, receipts, and maturity renewal notes." },
  { name: "Life Insurance", note: "Term plans, endowment policies, and riders." },
  { name: "Health Insurance", note: "Individual and family floater hospital policies." },
  { name: "Mutual Funds", note: "Folio references, SIPs, and consolidated statements." },
  { name: "Stocks and Demat", note: "Brokerage and depository holding transmission records." },
  { name: "EPF and PPF", note: "Employee provident funds, UAN, and public provident savings." },
  { name: "NPS and Pension", note: "National Pension System and retirement annuity orders." },
  { name: "Property and Loans", note: "Real estate deeds, mortgages, and credit protection policies." },
];

export const SECURITY_PRACTICES = [
  {
    title: "Encrypted document storage",
    description:
      "Designed around privacy-first handling so sensitive records are never exposed carelessly or stored in public directories.",
  },
  {
    title: "Controlled family access",
    description:
      "Only explicitly designated family members should hold access to household records and emergency notes.",
  },
  {
    title: "Identity verification",
    description:
      "Structured account sign-in and verification prompts reinforce careful stewardship before accessing vault records.",
  },
  {
    title: "Role-based permissions",
    description:
      "Separate Owner, Co-Manager, and Emergency Viewer roles clarify who can edit records versus review instructions.",
  },
  {
    title: "Access activity records",
    description:
      "Every meaningful update to assets, members, or emergency notes is logged with a timestamp and actor name.",
  },
  {
    title: "Sensitive information masking",
    description:
      "Account and policy numbers are masked by default to display only the trailing four characters unless intentionally revealed.",
  },
];

export const WHY_PILLARS = [
  {
    index: "01",
    heading: "Before an emergency",
    summary:
      "Generic spreadsheets fall out of date and leave relatives guessing where records live.",
    detail:
      "Family Claim Helper structures every asset alongside its nominee, document location, emergency contact, and blind-spot alerts so preparedness stays visible and calm.",
  },
  {
    index: "02",
    heading: "After an unexpected loss",
    summary:
      "Families rarely have a neat folder waiting when someone passes away without warning.",
    detail:
      "Start with whatever paperwork or notices you have available. Our discovery workflow helps organize likely institutions into an actionable list of leads.",
  },
  {
    index: "03",
    heading: "Institution-specific documentation",
    summary:
      "Requirements differ sharply between a bank deposit, a life insurer, a Demat account, and EPF.",
    detail:
      "Instead of generic advice, each recorded asset generates a category-matched checklist so families gather the right paperwork before visiting a branch.",
  },
  {
    index: "04",
    heading: "One place to track multiple claims",
    summary:
      "Managing five to ten separate institutional procedures across emails and notebooks creates unnecessary strain.",
    detail:
      "Monitor every individual claim side by side—from identification and document gathering to submission, review, and settlement.",
  },
];

export const FAQS = [
  {
    question: "What is Family Claim Helper?",
    answer:
      "Family Claim Helper is a family financial preparedness and claim guidance platform. It helps households organize bank accounts, insurance policies, investments, and nominees ahead of time—and helps families discover likely financial institutions and manage claim paperwork after a family member passes away.",
  },
  {
    question: "Can I use it before a family member passes away?",
    answer:
      "Yes. Using the Family Financial Vault before an emergency is one of the primary ways families use the platform. You can record assets, track nominees, document where original papers are kept, invite trusted family members, and detect blind spots such as missing nominee details.",
  },
  {
    question: "What if the deceased person never registered?",
    answer:
      "Registration beforehand is not required. Families can choose 'Find and Claim a Deceased Person's Assets' to open a claim case, enter the deceased person's details, upload or paste available financial clues, and receive a structured checklist and claim tracker.",
  },
  {
    question: "Can I upload bank statements and insurance PDFs?",
    answer:
      "Yes. Inside a claim case, you can upload PDF documents, images (JPEG, PNG, WebP), or plain text files, or paste snippets of SMS alerts and emails. When the server document scanning service is configured, the AI Document Scanner reviews them to highlight potential institutions and masked reference clues.",
  },
  {
    question: "Does the application directly transfer claim money?",
    answer:
      "No. Family Claim Helper does not hold funds, connect to live bank accounts, or directly transfer claim settlements. All official claims and payouts are handled directly by the respective bank, insurer, fund house, or statutory authority.",
  },
  {
    question: "Does being a nominee automatically make me the legal owner?",
    answer:
      "In many jurisdictions—including under Indian succession law for several asset classes—a nominee primarily acts as a trustee or custodian authorized to receive funds from an institution and settle the account smoothly, rather than automatically becoming the sole legal owner over lawful heirs. Always verify with a qualified legal advisor or the specific institution's rules.",
  },
  {
    question: "Is my financial information secure?",
    answer:
      "Family Claim Helper is designed around careful privacy practices including sensitive-value masking, role-based family member roles, and activity logs. In this workspace, your vault and claim records are saved locally in your browser on this device rather than synced to an external cloud database. Do not store unmasked passwords or bank PINs here.",
  },
  {
    question: "Can multiple family members use the platform?",
    answer:
      "Yes. Within the Family Financial Vault, you can record trusted family members and assign clear roles—Owner, Co-Manager, or Emergency Viewer—so everyone understands their responsibilities and emergency procedures.",
  },
];

export const INFO_PAGES: Record<
  InfoPageId,
  { title: string; subtitle: string; sections: Array<{ heading: string; body: string }> }
> = {
  about: {
    title: "About Us",
    subtitle: "Prepare Today. Protect Tomorrow.",
    sections: [
      {
        heading: "Our Purpose",
        body: "Family Claim Helper exists to spare families from financial confusion during life's hardest moments. Too many households discover only after a loss that critical policy documents, bank accounts, or nominee records are scattered or unknown.",
      },
      {
        heading: "Two Calm Journeys",
        body: "We serve families at both ends of preparedness: households building a clear Family Financial Vault ahead of time, and relatives piecing together asset records and claim checklists after an unexpected passing.",
      },
    ],
  },
  contact: {
    title: "Contact",
    subtitle: "Reach our support team with questions about organizing your vault or navigating a claim checklist.",
    sections: [
      {
        heading: "General Guidance",
        body: "Family Claim Helper provides structured tools and procedural checklists. Please do not include account passwords, OTPs, or unmasked financial identifiers in support messages.",
      },
    ],
  },
  privacy: {
    title: "Privacy Policy",
    subtitle: "Clear, plain-language handling of your household records.",
    sections: [
      {
        heading: "Local Workspace Storage",
        body: "Because cloud database provisioning was declined for this session, account profiles, vault entries, and claim cases are stored locally inside your browser storage on this device.",
      },
      {
        heading: "Document Scanning",
        body: "Documents are only transmitted to the server-side scanning endpoint when you explicitly click to analyze a file or snippet. Requests use stateless processing (no server-side conversation retention).",
      },
      {
        heading: "What Not to Store",
        body: "Never enter banking passwords, ATM PINs, OTP codes, or complete unmasked card numbers anywhere in the application.",
      },
    ],
  },
  terms: {
    title: "Terms and Conditions",
    subtitle: "Practical terms governing use of Family Claim Helper.",
    sections: [
      {
        heading: "Informational Tool Only",
        body: "Family Claim Helper helps organize information, identify potential leads from user-provided documents, and track checklists. It is not a bank, insurer, brokerage, law firm, or fiduciary institution.",
      },
      {
        heading: "User Responsibility",
        body: "Users remain responsible for verifying institution requirements, nominee designations, and applicable succession laws directly with each institution or licensed legal counsel.",
      },
    ],
  },
  security: {
    title: "Security",
    subtitle: "Thoughtful safeguards without exaggerated claims.",
    sections: [
      {
        heading: "Design Safeguards",
        body: "Sensitive reference numbers are masked by default, passwords entered during local signup are hashed using SHA-256 with a unique salt in the browser, family members carry explicit roles, and vault changes record an activity log.",
      },
      {
        heading: "Transparent Scope",
        body: "Family Claim Helper does not claim third-party security certifications that have not been obtained. For critical original legal documents, always retain certified physical copies and verify access controls carefully.",
      },
    ],
  },
  disclaimer: {
    title: "Disclaimer",
    subtitle: "Important notice regarding legal, financial, and claim outcomes.",
    sections: [
      {
        heading: "No Direct Fund Transfers",
        body: "Family Claim Helper does not connect to live bank accounts, access government registries directly, or disburse claim money. Every claim must be filed directly with the respective financial institution.",
      },
      {
        heading: "No Legal or Financial Advice",
        body: "Checklists, document scanner suggestions, and Smart Claim Assistant replies are for general educational and organizational guidance only. They do not constitute legal, tax, or probate advice.",
      },
    ],
  },
  institutions: {
    title: "Supported Institutions",
    subtitle: "Category-based checklists suitable for major financial institution types.",
    sections: [
      {
        heading: "Banking & Deposits",
        body: "Public sector banks, private commercial banks, cooperative banks, and post-office savings or fixed deposit schemes.",
      },
      {
        heading: "Insurance & Protection",
        body: "Life insurers (term, whole life, endowment, ULIP) and health insurance providers handling family floater or individual policies.",
      },
      {
        heading: "Investments & Retirement",
        body: "Mutual fund registrars and asset management companies, depository participants and stockbrokers, EPFO, PPF, NPS trusts, pension authorities, and mortgage lenders.",
      },
    ],
  },
};

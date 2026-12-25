// Strictly isolated fictional demo dataset for Family Claim Helper Demo Mode.
// Contains ZERO real personal, PAN, Aadhaar, bank account, or policy information.
// Never sent to or mixed with real backend database records.

export const DEMO_FAMILY = {
  familyName: "Mehta Family (Fictional Demo)",
  caseRef: "FCH-DEMO-2026-001",
  emergencyContact: "Priya Mehta (Spouse) · +91-90000-00001 (fictional)",
  members: [
    { name: "Priya Mehta", role: "Primary Account Holder", relation: "Spouse" },
    { name: "Kabir Mehta", role: "Claim Coordinator", relation: "Son / Daughter" },
    { name: "Sunita Mehta", role: "Viewer (Read-Only)", relation: "Parent" },
  ],
};

export const DEMO_CASE = {
  deceasedName: "Late Arvind Mehta (Fictional)",
  dateOfPassing: "2026-09-14",
  panMasked: "XX••••0X (Fictional Placeholder)",
  aadhaarMasked: "XXXX-XXXX-0000 (Fictional)",
  claimantName: "Priya Mehta",
  capacity: "Spouse & Nominee",
  status: "In Progress",
  completionPct: 78,
};

export const DEMO_DOCUMENTS = [
  {
    id: "demo-doc-bank",
    name: "DEMO_Sample_Bank_Statement.txt",
    category: "Bank statements",
    content: `SAMPLE FICTIONAL BANK STATEMENT (DEMO ONLY)
Bank: Example National Bank (Demo Branch)
Account Holder: Arvind Mehta (Fictional)
Account Ref: DEMO-ACCT-••••1001
Nominee Recorded: Priya Mehta (Spouse)
--------------------------------------------
05-Aug-2026  NEFT Debit  Example Life Ins  Rs. 12,500  (Annual Premium)
18-Aug-2026  ECS Debit   Example MF SIP    Rs. 5,000   (Folio DEMO-MF-3003)
30-Aug-2026  Interest Cr Savings Interest  Rs. 1,420`,
  },
  {
    id: "demo-doc-ins",
    name: "DEMO_Sample_Life_Insurance_Policy.txt",
    category: "Insurance policies",
    content: `SAMPLE FICTIONAL LIFE INSURANCE POLICY (DEMO ONLY)
Insurer: Example Life Insurance Co.
Policy Ref: DEMO-POL-••••2002
Life Assured: Arvind Mehta (Fictional)
Sum Assured: Fictional Illustrative Policy
Nominee: Priya Mehta (Spouse, 100%)
Status: In Force as of Aug 2026`,
  },
  {
    id: "demo-doc-sms",
    name: "DEMO_Sample_SMS_Alert.txt",
    category: "Other supporting documents",
    content: `SAMPLE FICTIONAL SMS ALERT (DEMO ONLY)
Sender: EX-EXMPLB (Fictional)
"Your Fixed Deposit DEMO-FD-••••4004 with Example National Bank is scheduled for auto-renewal on 15-Dec-2026. Never share OTPs or PINs with anyone."`,
  },
];

export const DEMO_SIMULATED_EXTRACTIONS = [
  {
    id: "demo-ext-1",
    institution: "Example National Bank (Demo)",
    category: "Bank accounts",
    maskedRef: "DEMO-ACCT-••••1001",
    nominee: "Priya Mehta (Spouse)",
    confidence: 94,
    source: "DEMO_Sample_Bank_Statement.txt",
    note: "Simulated extraction showing a savings account with recurring insurance & mutual fund debits.",
  },
  {
    id: "demo-ext-2",
    institution: "Example Life Insurance Co. (Demo)",
    category: "Life insurance",
    maskedRef: "DEMO-POL-••••2002",
    nominee: "Priya Mehta (Spouse)",
    confidence: 91,
    source: "DEMO_Sample_Life_Insurance_Policy.txt",
    note: "Simulated extraction linked to the Aug 2026 premium debit in the demo bank statement.",
  },
  {
    id: "demo-ext-3",
    institution: "Example National Bank (Demo)",
    category: "Fixed deposits",
    maskedRef: "DEMO-FD-••••4004",
    nominee: "Uncertain — verify at branch",
    confidence: 72,
    source: "DEMO_Sample_SMS_Alert.txt",
    note: "Simulated extraction flagged as 'Needs User Review' because SMS alerts do not confirm nominee details.",
  },
];

export const DEMO_CHECKLIST = [
  { doc: "Death Certificate (Certified Copy)", status: "Uploaded", type: "Mandatory" },
  { doc: "Claimant Photo ID & Address Proof", status: "Uploaded", type: "Mandatory" },
  { doc: "Bank Claim Settlement Form (Deceased Account)", status: "Missing", type: "Mandatory" },
  { doc: "Cancelled Cheque of Claimant Account", status: "Missing", type: "Mandatory" },
  { doc: "Original Passbook / FD Receipt (or Indemnity)", status: "Institution Confirmation Required", type: "Conditional" },
];

export const DEMO_CLAIM_LETTER = `[SIMULATED DEMO DRAFT — NOT FOR ACTUAL FILING]

To,
The Branch Manager,
Example National Bank (Demo Branch)

Subject: Claim Request for Savings Account DEMO-ACCT-••••1001 — Late Arvind Mehta (Fictional)

Respected Sir/Madam,

I am writing as the spouse and recorded nominee to initiate the settlement process for the savings account maintained by the late Arvind Mehta (fictional demo case FCH-DEMO-2026-001, date of passing: 14 September 2026).

Please find enclosed the indicative supporting documents (death certificate copy, identity proof, and cancelled cheque) and advise if any additional branch-specific forms or indemnity documents are required.

Note: This draft is a fictional example generated for demonstration purposes only. Always confirm official requirements directly with the institution.

Sincerely,
Priya Mehta (Fictional Demo Claimant)`;

export const DEMO_TIMELINE = [
  {
    date: "2026-11-28",
    claimCode: "CLM-DEMO-001",
    title: "Status updated: Submitted → Additional Documents Requested",
    details: "Example National Bank requested an updated cancelled cheque. (Manual demo entry — not a live bank feed.)",
    actor: "Priya Mehta",
  },
  {
    date: "2026-11-20",
    claimCode: "CLM-DEMO-001",
    title: "Acknowledgement reference recorded",
    details: "Ref: DEMO-ACK-1001 · Branch submission logged manually.",
    actor: "Kabir Mehta",
  },
  {
    date: "2026-11-18",
    claimCode: "CLM-DEMO-002",
    title: "Status updated: Submitted → Under Review",
    details: "Example Life Insurance Co. acknowledged policy claim DEMO-POL-••••2002.",
    actor: "Priya Mehta",
  },
  {
    date: "2026-11-15",
    claimCode: "CLM-DEMO-001",
    title: "Task assigned to Kabir Mehta",
    details: "Collect two certified copies of the death certificate.",
    actor: "Priya Mehta",
  },
];

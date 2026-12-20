/**
 * Fictional sample data — not real customers or vendor pricing.
 *
 * ONE dataset for every site module and the demo video. Everything here is
 * invented: the shop, the people (555 phone numbers, .test emails), the
 * products (no real brands) and the prices. Leads carry a city only — never a
 * street address. The one exception is the Chuck Miller story (QT-5981, at the
 * end): the owner chose to keep its street address, phone and rep exactly as on
 * the real quote (CHAIN_ADDRESS, CHAIN_REP — each in one place).
 *
 * Leads LD-051…LD-060 mirror the FloorLogic demo seed
 * (floorlogicdemo/scripts/demo-seed.mjs L171-180: names, project types,
 * values, sources, statuses, reps, survey/follow-up offsets, backdated
 * created_at at L580, sample SC-0235 for LD-056 at L486).
 *
 * All money is DERIVED through src/lib/logic (carton snaps, roll math,
 * quote totals, approval, due-now, job costing) — no hand-typed totals.
 * Dates are offsets from DEMO_TODAY so builds are deterministic.
 */
import {
  addDays,
  applyArea,
  approveQuote,
  cartonHint,
  computeDueNow,
  computeQuoteTotals,
  convertApprovedQuoteDialog,
  CREATE_WO_INVOICE,
  CUSTOMER_APPROVED_TOAST,
  daysBetween,
  DEFAULT_PAYMENT_TERMS,
  DEFAULT_TAX,
  docMargin,
  docNumberSuffix,
  documentValidUntil,
  dueNowTotal,
  fmtDate,
  fmtMoney,
  quoteDeposit,
  depositLabel,
  dueNowView,
  getTaxRateFromAddress,
  invoiceStatus,
  jobFinance,
  sectionTotals,
  laborLineCost,
  materialLineCost,
  nextJobCostNumber,
  nextJobPONumber,
  nextQuoteNumber,
  orderMaterials,
  orderMaterialsLineDefaults,
  paymentFee,
  PaymentTerms,
  receivePO,
  round2,
  saveSchedule,
  sqYdFromLength,
  startedToast,
  stockAvailable,
  varianceView,
  withoutBundleRows,
  woAllocateFromInventory,
  woCardTaxRate,
  woCardTotals,
  woCostTotals,
  woFlattenLines,
  woStockForStage,
  woTransition,
  WO_LABELS,
  type DocCounters,
  type ISODate,
  type JobCostEntry,
  type Lead,
  type LeadType,
  type Payment,
  type QuoteLabor,
  type QuoteMaterial,
  type QuoteSection,
  type QuoteSelection,
  type StockBook,
  type StockItem,
  type WoEvent,
  type WoStatus,
} from '../lib/logic';

export type { Lead, LeadType } from '../lib/logic';

// ------------------------------------------------------------------ clock --

/** The "today" every sample date hangs off. */
export const DEMO_TODAY: ISODate = '2026-12-17';

/** DEMO_TODAY + `offset` days. */
export function demoDate(offset: number): ISODate {
  return addDays(DEMO_TODAY, offset);
}

/** A fixed instant (noon UTC) on a demo date — the clock for due-now maths. */
export function demoNowMs(iso: ISODate = DEMO_TODAY): number {
  return Date.parse(`${iso}T12:00:00Z`);
}

// ------------------------------------------------------------------- shop --

export const shop = {
  name: 'Pinyon Flooring Co.',
  address: '4120 Sierra Commerce Way',
  city: 'Reno, NV 89502',
  phone: '(775) 555-0140',
  email: 'office@pinyon.test',
  website: 'pinyon.test',
  license: 'NV #0074221',
} as const;

export interface Rep {
  id: string;
  name: string;
  initials: string;
  email: string;
  /** Commission, % of job profit (the app's default basis). Sample setting. */
  commissionRate: number;
}

/**
 * Owner's decision (2026-12-17): QT-5981's rep stays "Jeff Bozos", added as a sample rep like the
 * others — his initials, email and 8% commission are sample values. His commission is what
 * "Know the profit" shows.
 */
export const CHAIN_REP: Rep = { id: 'ct-rep-3', name: 'Jeff Bozos', initials: 'JB', email: 'jeff@pinyon.test', commissionRate: 8 };

export const reps: Rep[] = [
  { id: 'ct-rep-1', name: 'Dale Whitaker', initials: 'DW', email: 'dale@pinyon.test', commissionRate: 8 },
  { id: 'ct-rep-2', name: 'Marisol Vega', initials: 'MV', email: 'marisol@pinyon.test', commissionRate: 8 },
  CHAIN_REP,
];

export interface Installer {
  id: string;
  name: string;
  trade: 'Installer';
}

export const installers: Installer[] = [
  { id: 'ct-ins-1', name: 'Ruben Ortiz', trade: 'Installer' },
  { id: 'ct-ins-2', name: 'Tanner Cole', trade: 'Installer' },
];

// ---------------------------------------------------------------- catalog --

export interface Product {
  id: string;
  tier?: 'good' | 'better' | 'best';
  matNum: string;
  name: string;
  /** The style / color column, when the catalog keeps it apart from the name ("Sand Mountain"). */
  style?: string;
  category: string;
  vendor: string;
  /** How it is bought: Carton, Roll, SqYd, Linear Ft. */
  purchaseUOM: string;
  /** How it is priced: SqFt, SqYd, Linear Ft. */
  costUOM: string;
  /** SqFt per carton; 0 when not sold by the carton. */
  coverage: number;
  rollWidth?: number;
  cutCostPerSqYd?: number;
  rollCostPerSqYd?: number;
  /** Per costUOM. For roll goods this is the CUT cost, as the app uses (main L12413). */
  companyCost: number;
  retailPrice: number;
}

/**
 * Carton sizes are chosen so the app's snap and the site's agree for every
 * sample quantity (tests/logic/sample-data.test.ts proves it). The brief's
 * 22.31 SqFt for "Better" hits the app's exact-multiple bug at 912 SqFt
 * (41 cartons = 914.71, which the app re-counts as 42), so Better uses 22.32.
 */
export const products: Product[] = [
  {
    id: 'p-lvp-good', tier: 'good', matNum: 'LVP-SUM-DWO', name: 'Summit Rigid Core LVP — Driftwood Oak', category: 'LVP',
    vendor: 'Basin Floor Supply', purchaseUOM: 'Carton', costUOM: 'SqFt', coverage: 23.77, companyCost: 2.74, retailPrice: 4.55,
  },
  {
    id: 'p-lvp-better', tier: 'better', matNum: 'LVP-SUMXL-SHK', name: 'Summit XL Rigid Core — Smoked Hickory', category: 'LVP',
    vendor: 'Basin Floor Supply', purchaseUOM: 'Carton', costUOM: 'SqFt', coverage: 22.32, companyCost: 2.95, retailPrice: 4.9,
  },
  {
    id: 'p-hw-best', tier: 'best', matNum: 'HW-HER7-NAT', name: 'Heritage Engineered Oak 7in — Natural', category: 'Hardwood',
    vendor: 'Basin Floor Supply', purchaseUOM: 'Carton', costUOM: 'SqFt', coverage: 19.69, companyCost: 4.55, retailPrice: 7.4,
  },
  {
    id: 'p-carpet-sandbar', matNum: 'RMAT-SANDBAR-12', name: 'Sandbar Nylon Broadloom', category: 'Carpet',
    vendor: 'High Desert Carpet Supply', purchaseUOM: 'Roll', costUOM: 'SqYd', coverage: 0, rollWidth: 12,
    cutCostPerSqYd: 12.85, rollCostPerSqYd: 11.2, companyCost: 12.85, retailPrice: 22.4,
  },
  {
    id: 'p-pad-8lb', matNum: 'ACC-PAD8', name: '8 lb Rebond Pad', category: 'Underlayment',
    vendor: 'High Desert Carpet Supply', purchaseUOM: 'SqYd', costUOM: 'SqYd', coverage: 0, companyCost: 2.1, retailPrice: 4.2,
  },
  {
    id: 'p-base-325', matNum: 'ACC-BASE325', name: 'Primed MDF Base 3¼ in', category: 'Trim/Transition',
    vendor: 'Basin Floor Supply', purchaseUOM: 'Linear Ft', costUOM: 'Linear Ft', coverage: 0, companyCost: 0.94, retailPrice: 1.85,
  },
  // QT-5981's floor (the Chuck Miller story): name, style, number, category, carton, cost and price
  // are the real quote's; the vendor is a sample one.
  {
    id: 'p-lvp-greatbasin', matNum: 'MAT-0008', name: 'Great Basin', style: 'Sand Mountain', category: 'LVP',
    vendor: 'Basin Floor Supply', purchaseUOM: 'Carton', costUOM: 'SqFt', coverage: 33.4, companyCost: 1.21, retailPrice: 3.69,
  },
];

export interface LaborItem {
  id: string;
  name: string;
  description?: string;
  /** From the app's unit list (main L4593 systemCostUOMs). */
  uom: 'SqFt' | 'SqYd' | 'Each' | 'Linear Ft';
  companyCost: number;
  retailPrice: number;
}

export const labor: LaborItem[] = [
  { id: 'l-lvp-install', name: 'LVP Installation', uom: 'SqFt', companyCost: 1.35, retailPrice: 2.25 },
  { id: 'l-demo-carpet', name: 'Demo & haul-off — carpet', uom: 'SqFt', companyCost: 0.4, retailPrice: 0.65 },
  { id: 'l-carpet-pad', name: 'Carpet install with pad', uom: 'SqYd', companyCost: 4.1, retailPrice: 6.5 },
  { id: 'l-stair', name: 'Stair install', description: 'Per step', uom: 'Each', companyCost: 10, retailPrice: 16 },
];

/** Supply items (the seed's list, L125-132) used by job costing. */
export const supplies = [
  { id: 'sup-3', name: 'Transition strips', unitCost: 14.5, uom: 'Each' },
  { id: 'sup-2', name: 'Seam tape', unitCost: 9.75, uom: 'Roll' },
] as const;

function product(id: string): Product {
  const p = products.find((x) => x.id === id);
  if (!p) throw new Error(`sample-data: unknown product ${id}`);
  return p;
}
function laborItem(id: string): LaborItem {
  const l = labor.find((x) => x.id === id);
  if (!l) throw new Error(`sample-data: unknown labor ${id}`);
  return l;
}

// ------------------------------------------------------------------ leads --

const leadEmail = (name: string): string => `${name.split(' ')[0]!.toLowerCase().replace(/[^a-z]/g, '')}@example.test`;

function makeLead(
  id: string, number: string, name: string, phone: string, city: string, type: LeadType, projectType: string,
  status: Lead['status'], estimatedValue: number, source: string, salesRepId: string,
  opts: { createdAt: number; stageChangedAt: number; siteSurveyDate?: number; followUpDate?: number; quoteCount?: number; sampleCount?: number },
): Lead {
  const stageChangedAt = demoDate(opts.stageChangedAt);
  return {
    id, number, name, phone, email: leadEmail(name), city, type, projectType, source, status, estimatedValue, salesRepId,
    siteSurveyDate: opts.siteSurveyDate == null ? null : demoDate(opts.siteSurveyDate),
    followUpDate: opts.followUpDate == null ? null : demoDate(opts.followUpDate),
    createdAt: demoDate(opts.createdAt),
    stageChangedAt,
    stageAgeDays: daysBetween(stageChangedAt, DEMO_TODAY),
    quoteCount: opts.quoteCount ?? 0,
    sampleCount: opts.sampleCount ?? 0,
  };
}

/**
 * The board as of DEMO_TODAY — the seed's ten leads. `type` is not in the
 * seed (it leaves lead type blank); the business leads are typed here.
 * Stage clocks follow the seed (stage changed "yesterday", LD-051 today).
 * LD-056's quote (QT-330, below) is drafted today, so it shows 1 quote and
 * 1 sample out (SC-0235).
 */
export const leads: Lead[] = [
  makeLead('ld-11', 'LD-051', 'Hannah Brooks', '(775) 555-0501', 'Sparks, NV', 'Retail', 'LVP — main floor (~900 SqFt)', 'new', 5200, 'Phone', 'ct-rep-2', { createdAt: 0, stageChangedAt: 0 }),
  makeLead('ld-12', 'LD-052', 'Tom & Reyna Castillo', '(775) 555-0502', 'Reno, NV', 'Retail', 'Carpet — whole house', 'new', 12400, 'Website', 'ct-rep-1', { createdAt: -1, stageChangedAt: -1 }),
  makeLead('ld-13', 'LD-053', 'Vista Ridge Dental', '(775) 555-0503', 'Reno, NV', 'Commercial', 'Commercial LVT — operatories', 'new', 21000, 'Referral', 'ct-rep-1', { createdAt: -2, stageChangedAt: -1 }),
  makeLead('ld-14', 'LD-054', 'Marcy Templeton', '(775) 555-0504', 'Reno, NV', 'Retail', 'Hardwood — bedrooms', 'site_survey_scheduled', 7800, 'Google', 'ct-rep-2', { createdAt: -4, stageChangedAt: -1, siteSurveyDate: 2, followUpDate: 2 }),
  makeLead('ld-15', 'LD-055', 'Orchard House Senior Living', '(775) 555-0505', 'Reno, NV', 'Commercial', 'Carpet tile — corridors (3 floors)', 'site_survey_scheduled', 46500, 'Referral', 'ct-rep-1', { createdAt: -6, stageChangedAt: -1, siteSurveyDate: 4, followUpDate: 4 }),
  makeLead('ld-16', 'LD-056', 'Dev & Anjali Prasad', '(775) 555-0506', 'Reno, NV', 'Retail', 'LVP — great room + kitchen', 'send_quote', 9600, 'Home Show', 'ct-rep-2', { createdAt: -8, stageChangedAt: -1, siteSurveyDate: -2, followUpDate: 1, quoteCount: 1, sampleCount: 1 }),
  makeLead('ld-17', 'LD-057', 'Copper Canyon Coffee', '(775) 555-0507', 'Reno, NV', 'Commercial', 'LVT — dining floor', 'send_quote', 6400, 'Facebook', 'ct-rep-1', { createdAt: -7, stageChangedAt: -1, siteSurveyDate: -3, followUpDate: 2 }),
  makeLead('ld-18', 'LD-058', 'Bill Hargrove', '(775) 555-0508', 'Reno, NV', 'Retail', 'Laminate — rental refresh', 'follow_up', 3900, 'Google', 'ct-rep-2', { createdAt: -12, stageChangedAt: -1, followUpDate: 1 }),
  makeLead('ld-19', 'LD-059', 'Meadowbrook Villas HOA', '(775) 555-0509', 'Sparks, NV', 'Property Management', 'Carpet — common areas', 'follow_up', 28800, 'Referral', 'ct-rep-1', { createdAt: -10, stageChangedAt: -1, followUpDate: 3 }),
  makeLead('ld-20', 'LD-060', 'Janet Okafor', '(775) 555-0510', 'Sparks, NV', 'Retail', 'LVP — kitchen + baths', 'approved', 8900, 'Referral', 'ct-rep-2', { createdAt: -5, stageChangedAt: -1, followUpDate: 1 }),
];

/**
 * Leads the board's autoplay feeds in as "new lead arrived", in order. Their
 * numbers continue the seed (LD-061…LD-068): bump `counters.lead` by one per
 * arrival (nextLeadNumber) to stay in step.
 */
export const incomingLeads: Lead[] = [
  makeLead('ld-21', 'LD-061', 'Priya & Sam Natarajan', '(775) 555-0511', 'Reno, NV', 'Retail', 'Tile — two baths', 'new', 7400, 'Website', 'ct-rep-2', { createdAt: 0, stageChangedAt: 0 }),
  makeLead('ld-22', 'LD-062', 'Kestrel Ridge Physical Therapy', '(775) 555-0512', 'Carson City, NV', 'Commercial', 'Commercial LVT — clinic + hallway', 'new', 14800, 'Referral', 'ct-rep-1', { createdAt: 0, stageChangedAt: 0 }),
  makeLead('ld-23', 'LD-063', 'Gary & Lynn Halvorsen', '(775) 555-0513', 'Minden, NV', 'Retail', 'LVP — basement', 'new', 6100, 'Google', 'ct-rep-2', { createdAt: 0, stageChangedAt: 0 }),
  makeLead('ld-24', 'LD-064', 'Mesa Grove Townhomes HOA', '(775) 555-0514', 'Sparks, NV', 'Property Management', 'Carpet — clubhouse + halls', 'new', 11200, 'Phone', 'ct-rep-1', { createdAt: 0, stageChangedAt: 0 }),
  makeLead('ld-25', 'LD-065', 'Elena Ruiz', '(775) 555-0515', 'Gardnerville, NV', 'Retail', 'Hardwood — living + dining', 'new', 9800, 'Home Show', 'ct-rep-2', { createdAt: 0, stageChangedAt: 0 }),
  makeLead('ld-26', 'LD-066', 'Lantern Peak Builders', '(775) 555-0516', 'Carson City, NV', 'Builder', 'New construction — LVP package', 'new', 23500, 'Referral', 'ct-rep-1', { createdAt: 0, stageChangedAt: 0 }),
  makeLead('ld-27', 'LD-067', 'Marcus Bell', '(775) 555-0517', 'Reno, NV', 'Retail', 'Carpet — stairs + hall', 'new', 3200, 'Facebook', 'ct-rep-2', { createdAt: 0, stageChangedAt: 0 }),
  makeLead('ld-28', 'LD-068', 'Basalt & Pine Café', '(775) 555-0518', 'Minden, NV', 'Commercial', 'LVT — café floor', 'new', 8700, 'Google', 'ct-rep-1', { createdAt: 0, stageChangedAt: 0 }),
];

// --------------------------------------------------------------- counters --

/** Highest numbers in the demo seed: LD-060, QT-329, WO-327, IN-324. */
const SEED_COUNTERS: DocCounters = { lead: 60, quote: 329, job: 327, invoice: 324 };

const quoteNo = nextQuoteNumber(SEED_COUNTERS);

/**
 * Board counters as of DEMO_TODAY (next number = counter + 1, as the app
 * does): the next lead is LD-061, the next quote QT-331 (QT-330 is LD-056's,
 * drafted today), the next lead approved on the board makes WO-328 + IN-325.
 * Approving QT-330 itself makes WO-330 / IN-330 — the app numbers a quote's
 * work order and invoice after the quote (main L10293), not the counters.
 */
export const counters: DocCounters = quoteNo.counters;

// ----------------------------------------------------------- the thread ---

const D = demoDate;
const JOB_AREA_SQFT = 912;

function matLine(p: Product, quantity: number | '', extra: Partial<QuoteMaterial> = {}): QuoteMaterial {
  return {
    name: p.name, matNum: p.matNum, quantity, retailPrice: p.retailPrice, companyCost: p.companyCost,
    purchaseUOM: p.purchaseUOM, costUOM: p.costUOM, coverageUOM: p.costUOM, coveragePerUOM: p.coverage,
    ...(p.rollWidth ? { rollWidth: p.rollWidth } : {}),
    ...extra,
  };
}
function labLine(l: LaborItem, quantity: number | ''): QuoteLabor {
  return { name: l.name, ...(l.description ? { description: l.description } : {}), uom: l.uom, quantity, retailPrice: l.retailPrice, companyCost: l.companyCost };
}

// Section 1 — the floor itself, Good / Better / Best. Measured at 912 SqFt and
// applied with "apply job area", which snaps each to whole cartons.
const tiers = [product('p-lvp-good'), product('p-lvp-better'), product('p-hw-best')];
const floorApply = applyArea(JOB_AREA_SQFT, 'SqFt', tiers.map((p) => matLine(p, '')), [])!;
const floorSection: QuoteSection = {
  title: 'Great room + kitchen — LVP',
  kind: 'pickOne',
  chosenRowKey: null,
  materials: tiers.map((p, i) => matLine(p, floorApply.materialQty[i] ?? '')),
  labors: [],
};

// Section 2 — install & prep. Base is typed in linear feet; the 912 SqFt area
// is applied to the section's SqFt labor.
const base = matLine(product('p-base-325'), 180);
const installLabor = [labLine(laborItem('l-lvp-install'), ''), labLine(laborItem('l-demo-carpet'), '')];
const installApply = applyArea(JOB_AREA_SQFT, 'SqFt', [base], installLabor)!;
const installSection: QuoteSection = {
  title: 'Install & prep',
  kind: 'required',
  materials: [base],
  labors: installLabor.map((l, i) => ({ ...l, quantity: installApply.laborQty[i] ?? l.quantity })),
};

// Section 3 — optional stair carpet: a 12' roll cut 14' 6" long → SqYd.
const STAIR_CUT = { widthFt: 12, lengthFt: 14, lengthIn: 6 } as const;
const stairCut = sqYdFromLength(STAIR_CUT.lengthFt, STAIR_CUT.lengthIn, STAIR_CUT.widthFt)!;
const stairsSection: QuoteSection = {
  title: 'Stairs — carpet',
  kind: 'optional',
  materials: [
    matLine(product('p-carpet-sandbar'), stairCut.quantity, { lengthFt: STAIR_CUT.lengthFt, lengthIn: STAIR_CUT.lengthIn }),
    matLine(product('p-pad-8lb'), stairCut.quantity),
  ],
  labors: [labLine(laborItem('l-stair'), 13)],
};

const sections: QuoteSection[] = [floorSection, installSection, stairsSection];
const tax = getTaxRateFromAddress('Reno, NV') ?? DEFAULT_TAX;
const PAYMENT_TERMS = DEFAULT_PAYMENT_TERMS[5]; // '50% Deposit / 50% on Completion'
const DOWN_PAYMENT_PCT = 50;

/** What the Prasads clicked before "Approve": Better, plus the stairs. */
const selection: QuoteSelection = { pickOne: { 0: 'mat-1' }, optional: [2] };

const quoteMoney = { sections, taxRate: tax.rate, taxExempt: false };
const totalsAtSend = computeQuoteTotals(quoteMoney);
const totals = computeQuoteTotals(quoteMoney, selection);

/** "Round Labor Up?" as it fires when floor and labor share a section (Good at 912 → 927.03). */
const roundLaborExample = applyArea(JOB_AREA_SQFT, 'SqFt', [matLine(tiers[0]!, '')], [labLine(laborItem('l-lvp-install'), '')])!;

const quote = {
  id: 'qt-330',
  number: quoteNo.number,
  leadId: 'ld-16',
  customerName: 'Dev & Anjali Prasad',
  salesRepId: 'ct-rep-2',
  /** Final state. On DEMO_TODAY the quote is "sent" (LD-056 sits in Send Quote on the board). */
  status: 'approved' as const,
  history: [
    { status: 'draft' as const, date: D(0) },
    { status: 'sent' as const, date: D(0) },
    { status: 'approved' as const, date: D(1) },
  ],
  createdAt: D(0),
  sentAt: D(0),
  approvedAt: D(1),
  expirationDate: D(20),
  siteCity: 'Reno, NV',
  taxRate: tax.rate,
  taxCounty: tax.label,
  taxExempt: false,
  paymentTerms: PAYMENT_TERMS,
  downPaymentPct: DOWN_PAYMENT_PCT,
  jobArea: { value: JOB_AREA_SQFT, uom: 'SqFt' as const },
  stairCut: { ...STAIR_CUT, sqyd: stairCut.quantity },
  sections,
  /** "Apply job area" on section 1 and section 2 — the app's toasts included. */
  measure: { floor: floorApply, install: installApply },
  /** Carton hints per tier, e.g. "39 Cartons = 927.03 SqFt". */
  cartonHints: floorSection.materials.map((m) => cartonHint(m)),
  roundLaborExample,
  /** As sent: default pick (Good), stairs not added. */
  totalsAtSend,
  depositAtSend: quoteDeposit(totalsAtSend, DOWN_PAYMENT_PCT),
  /** The customer's picks at approval. */
  selection,
  totals,
  deposit: quoteDeposit(totals, DOWN_PAYMENT_PCT),
  depositLabel: depositLabel(quoteDeposit(totals, DOWN_PAYMENT_PCT)),
};

// Approval → WO-330 + IN-330 (numbered after the quote).
const approval = approveQuote(
  { number: quote.number, sections, taxRate: tax.rate, taxExempt: false, paymentTerms: PAYMENT_TERMS, downPaymentPct: DOWN_PAYMENT_PCT },
  selection,
  counters,
  D(1),
);

// ---- invoice IN-330: deposit online by card, balance by check ----
const inv = approval.invoice;
const dueRow = { total: inv.total, down_payment_pct: inv.downPaymentPct, payment_terms: inv.paymentTerms, created_at: inv.createdAt };
const depositDue = computeDueNow({ ...dueRow, payments: [] }, demoNowMs(D(1)));
const CARD = 'Credit Card (Stripe)';
const depositPayment: Payment = {
  amount: depositDue.dueNow, method: CARD, date: D(1), note: 'Deposit — paid on the live invoice',
  processingFee: paymentFee({ amount: depositDue.dueNow, method: CARD }),
};
const finalDue = computeDueNow({ ...dueRow, payments: [depositPayment], final_invoice: true }, demoNowMs(D(11)));
const finalPayment: Payment = { amount: finalDue.dueNow, method: 'Check', date: D(11), note: 'Check 1047 — balance' };
const payments = [depositPayment, finalPayment];

const invoiceView = (paid: number, finalInvoice: boolean, at: ISODate) =>
  dueNowView({ total: inv.total, paid, terms: inv.paymentTerms, downPaymentPct: inv.downPaymentPct, finalInvoice, createdAt: inv.createdAt }, demoNowMs(at));

const invoice = {
  id: 'in-330',
  ...inv,
  jobId: 'wo-330',
  quoteId: quote.id,
  customerName: quote.customerName,
  finalInvoice: true,
  payments,
  status: invoiceStatus(inv.total, payments),
  /** What the live invoice asks for at each point in the story. */
  dueNow: [
    { at: 'Approved', date: D(1), due: depositDue, view: invoiceView(0, false, D(1)), status: invoiceStatus(inv.total, []) },
    { at: 'Deposit paid', date: D(1), due: computeDueNow({ ...dueRow, payments: [depositPayment] }, demoNowMs(D(1))), view: invoiceView(depositPayment.amount, false, D(1)), status: invoiceStatus(inv.total, [depositPayment]) },
    { at: 'Marked final', date: D(6), due: computeDueNow({ ...dueRow, payments: [depositPayment], final_invoice: true }, demoNowMs(D(6))), view: invoiceView(depositPayment.amount, true, D(6)), status: invoiceStatus(inv.total, [depositPayment]) },
    { at: 'Paid in full', date: D(11), due: computeDueNow({ ...dueRow, payments, final_invoice: true }, demoNowMs(D(11))), view: invoiceView(depositPayment.amount + finalPayment.amount, true, D(11)), status: invoiceStatus(inv.total, payments) },
  ],
};

// ---- work order WO-330: every stage, driven by the app's transitions ----
const INSTALL_DATE = D(5);
const INSTALL_END = D(6);
const woEvents: Array<{ date: ISODate; event: WoEvent; note: string }> = [
  { date: D(1), event: { type: 'materialsOrdered', allOrdered: true, scheduledDate: null }, note: 'JPO-1193…JPO-1196 marked ordered' },
  { date: D(1), event: { type: 'schedule', date: INSTALL_DATE, end: INSTALL_END, installer: 'ct-ins-2' }, note: 'Install booked with Tanner Cole, 2 days' },
  { date: D(5), event: { type: 'start' }, note: 'Crew on site' },
  { date: D(7), event: { type: 'complete', anyInvoicePaid: false }, note: 'Install ended — moved to Final Invoice' },
  { date: D(11), event: { type: 'invoicePaid' }, note: 'Balance paid by check' },
  { date: D(12), event: { type: 'markPaid' }, note: 'Tanner Cole paid out' },
];
const woHistory: Array<{ status: WoStatus; label: string; date: ISODate; note: string }> = [
  { status: 'order_materials', label: WO_LABELS.order_materials, date: D(1), note: approval.toast },
];
for (const e of woEvents) {
  const prev = woHistory[woHistory.length - 1]!.status;
  const next = woTransition(prev, e.event);
  if (next !== prev) woHistory.push({ status: next, label: WO_LABELS[next], date: e.date, note: e.note });
}

const woMaterials = approval.workOrder.materials.map((c) => c.line);
const woLabors = approval.workOrder.labors.map((c) => c.line);

const workOrder = {
  id: 'wo-330',
  number: approval.workOrder.number,
  quoteId: quote.id,
  invoiceId: invoice.id,
  customerName: quote.customerName,
  city: quote.siteCity,
  salesRepId: quote.salesRepId,
  installerId: 'ct-ins-2',
  scheduledDate: INSTALL_DATE,
  scheduledEndDate: INSTALL_END,
  createdAt: approval.workOrder.createdAt,
  materials: woMaterials,
  labors: woLabors,
  status: woHistory[woHistory.length - 1]!.status,
  history: woHistory,
};

// ---- job costing for WO-330: POs, freight, one supply run, the installer ----
const better = product('p-lvp-better');
const betterLine = woMaterials.find((m) => m.matNum === better.matNum)!;
const carpetLine = woMaterials.find((m) => m.matNum === 'RMAT-SANDBAR-12')!;
const padLine = woMaterials.find((m) => m.matNum === 'ACC-PAD8')!;
const BASE_STICKS = 12; // base ships in 16 ft lengths: 12 × 16 = 192 LF for a 180 LF run
const po = (number: string, vendor: string, p: Product, qty: number, note: string, freight = 0) => ({
  id: number.toLowerCase(), number, jobNumber: workOrder.number, vendor, productName: p.name, matNum: p.matNum, uom: p.costUOM, qty,
  cost: p.companyCost, totalCost: round2(qty * p.companyCost), freight, status: 'received' as const, orderedAt: D(1), receivedAt: D(4), note,
});
const pos = [
  po('JPO-1193', better.vendor, better, Number(betterLine.quantity), cartonHint(betterLine)?.text ?? ''),
  po('JPO-1194', 'Basin Floor Supply', product('p-base-325'), BASE_STICKS * 16, `${BASE_STICKS} × 16 ft lengths`, 45),
  po('JPO-1195', 'High Desert Carpet Supply', product('p-carpet-sandbar'), Number(carpetLine.quantity), `12' × 14' 6" cut`),
  po('JPO-1196', 'High Desert Carpet Supply', product('p-pad-8lb'), Number(padLine.quantity), 'Cut to the carpet'),
];
const transitionStrips = supplies[0];
const costEntries: Array<JobCostEntry & { date: ISODate; vendor?: string; contractorId?: string; contractorName?: string; method?: string; paidDate?: ISODate }> = [
  {
    number: 'JC-015', kind: 'supply', category: 'Supplies', description: transitionStrips.name, quantity: 3, unitCost: transitionStrips.unitCost,
    amount: round2(3 * transitionStrips.unitCost), paid: true, date: D(5), method: 'Card',
  },
  {
    number: 'JC-016', kind: 'contractor', category: 'Labor', description: 'Install — LVP, base + 13 stair steps (2 days)', amount: 1690, paid: true,
    date: D(6), paidDate: D(12), contractorId: 'ct-ins-2', contractorName: 'Tanner Cole', method: 'Check',
  },
];
const marisol = reps.find((r) => r.id === quote.salesRepId)!;
const finance = jobFinance({
  materials: woMaterials,
  labors: woLabors,
  invoices: [{ subtotal: invoice.subtotal, tax: invoice.tax, total: invoice.total, payments, status: invoice.status }],
  pos,
  costs: costEntries,
  reps: [{ name: marisol.name, rate: marisol.commissionRate }],
});

const jobCosts = {
  workOrderId: workOrder.id,
  pos,
  entries: costEntries,
  finance,
  variance: varianceView(finance.actual, finance.estimate),
};

/**
 * The story the site and the video tell, end to end:
 * LD-056 (Home Show) → QT-330 (Pick One + optional stairs, Washoe tax,
 * 50% deposit) → the customer approves online with Better + stairs → the
 * office clicks "Create WO & Invoice" → WO-330 / IN-330 → deposit by card,
 * install (start + end date), balance by check → job costing for WO-330.
 */
export const thread = {
  lead: leads.find((l) => l.number === 'LD-056')!,
  sample: { number: 'SC-0235', productName: better.name, checkedOutAt: D(-7), expectedReturn: D(0) },
  quote,
  approval: { date: D(1), toast: approval.toast, counters: { ...counters, ...approval.counters } },
  workOrder,
  invoice,
  jobCosts,
};

// =============================================== the Chuck Miller story (QT-5981) ===
//
// The story "Run the install", "Get paid" and "Know the profit" tell — the app as it is in
// December 2026 (landmark-flooring-app 355eda6). QT-5981 is a real quote the owner made for this
// (fake customer, fake costs): every line, price, cost, bundle, tax rate, term and note below is
// copied from it; every total is derived through src/lib/logic. Later dates are offsets from
// DEMO_TODAY on the story clock below (CHAIN_DAYS) — weekdays only, no install over Christmas.
//
// Owner's decisions (2026-12-17): the street address and the rep stay exactly as on the real
// quote — CHAIN_ADDRESS and CHAIN_REP (above, in `reps`), each in one place.

/** Owner's decision: QT-5981's street address, kept exactly. The ONLY street address in this dataset. */
export const CHAIN_ADDRESS = '2085 East William Street, Carson City, Nevada 89701';

/** The quote number; the work order and invoice numbers follow from it (`approveQuote`). */
const CHAIN_QUOTE_NUMBER = 'QT-5981';

/**
 * The story clock: offsets from DEMO_TODAY (Thu Dec 17, 2026). Lead's decision (2026-12-17): no
 * install over Christmas, nothing on a weekend.
 *   Thu Dec 17 (0)   Chuck approves on his phone; the office converts the same day (CHAIN_TIMES).
 *   Fri Dec 18 (1)   deposit paid online; materials ordered; install scheduled (that day is ours).
 *   Mon Dec 21 (4)   PO received.
 *   Tue Dec 22 – Wed Dec 23 (5–6)   install, Ruben Ortiz; the office marks IN-5981 Final on the last day.
 *   Thu Dec 24 (7)   overnight, the app moves WO-5981 to Final Invoice by itself (stock used).
 *   Mon Dec 28 (11)  balance paid by check #2318 → Ready to be Paid.
 *   Tue Dec 29 (12)  Ruben's payout (check 2215) and the commission sign-off.
 */
const CHAIN_DAYS = {
  approved: 0, deposit: 1, ordered: 1, scheduled: 1, received: 4,
  installStart: 5, installEnd: 6, markedFinal: 6, completed: 7, balance: 11, payout: 12,
} as const;

/**
 * QT-5981's times on the story's first day, shop time (Carson City), as wall-clock ISO with no
 * zone — one source for the quote, phone and desk modules: sent 9:05 AM, viewed 11:32 AM, approved
 * on Chuck's phone 11:40 AM, converted by the office 12:05 PM; the phone's clock reads 12:23 PM.
 */
const CHAIN_TIMES: Record<'sent' | 'viewed' | 'approved' | 'converted' | 'phoneClock', string> = {
  sent: `${D(CHAIN_DAYS.approved)}T09:05`,
  viewed: `${D(CHAIN_DAYS.approved)}T11:32`,
  approved: `${D(CHAIN_DAYS.approved)}T11:40`,
  converted: `${D(CHAIN_DAYS.approved)}T12:05`,
  phoneClock: `${D(CHAIN_DAYS.approved)}T12:23`,
};

const chainTax = getTaxRateFromAddress(CHAIN_ADDRESS) ?? DEFAULT_TAX;
const ruben = installers.find((i) => i.id === 'ct-ins-1')!;
const greatBasin = product('p-lvp-greatbasin');

/** LD-101 — a lead that became a customer the day QT-5981 was approved (never on the board above). */
const chainLead = {
  id: 'ld-101',
  number: 'LD-101',
  name: 'Chuck Miller',
  type: 'Retail' as LeadType,
  phone: '(775) 123-1234',
  /** The real quote's lead email is a stranger's address; the site shows this one. */
  email: 'chuckmiller@example.test',
  address: CHAIN_ADDRESS,
  address2: '',
  salesRepId: CHAIN_REP.id,
};

/** The quote's site (`siteAddressTitle`, `siteContact`, `siteAddress`). */
const chainSite = { label: 'Residence', contact: 'Chuck Miller', address: CHAIN_ADDRESS, address2: '' };
/**
 * The saved site (property) the app's conversion creates for Chuck: named "Home", his primary one —
 * the WO's property note ("Also saved to Home property") and the phone's "Home · Primary". The
 * quote's own site title stays "Residence" (chainSite.label).
 */
const chainProperty = { name: 'Home', primary: true } as const;

/** A row as the app stores it on a quote or invoice: bundle header rows included. */
export interface ChainMaterialRow {
  item: string;
  style: string;
  matNum: string;
  category: string;
  quantity: number;
  companyCost: number;
  retailPrice: number;
  coverageUOM: string;
  purchaseUOM: string;
  coveragePerUOM: number;
  costUOM?: string;
  bundleId: string;
  isBundle?: boolean;
  areas?: string;
  _order: number;
}
export interface ChainLaborRow {
  name: string;
  description: string;
  uom: string;
  quantity: number;
  companyCost: number;
  retailPrice: number;
  bundleId: string;
  isBundle?: boolean;
  areas?: string;
  _order: number;
}

const AREAS = 'living room & bathroom';
const bundleHeader = (item: string, bundleId: string, order: number): ChainMaterialRow => ({
  item, style: '', matNum: '', category: '', quantity: 0, companyCost: 0, retailPrice: 0, coverageUOM: '', purchaseUOM: '', coveragePerUOM: 0,
  bundleId, isBundle: true, areas: AREAS, _order: order,
});
/** QT-5981's one section, "Materials & Labor": the Materials and Labor bundles, as the app holds them. */
const chainRows: { materials: ChainMaterialRow[]; labors: ChainLaborRow[] } = {
  materials: [
    {
      item: greatBasin.name, style: greatBasin.style ?? '', matNum: greatBasin.matNum, category: greatBasin.category, quantity: 334,
      companyCost: greatBasin.companyCost, retailPrice: greatBasin.retailPrice, coverageUOM: 'SqFt', purchaseUOM: greatBasin.purchaseUOM,
      coveragePerUOM: greatBasin.coverage, bundleId: 'bndl-materials', _order: 5,
    },
    bundleHeader('Materials', 'bndl-materials', 4),
    bundleHeader('Labor', 'bndl-labor', 6),
  ],
  labors: [
    { name: 'LVP installation', description: '', uom: 'SqFt', quantity: 320, companyCost: 1.5, retailPrice: 3.69, bundleId: 'bndl-labor', _order: 7 },
    { name: 'Remove and reinstall toilet', description: '', uom: 'Each', quantity: 1, companyCost: 50, retailPrice: 75, bundleId: 'bndl-labor', _order: 8 },
    { name: 'Tear out and dump floating floor', description: '', uom: 'SqFt', quantity: 320, companyCost: 0.5, retailPrice: 1, bundleId: 'bndl-labor', _order: 9 },
  ],
};

// Money never counts a bundle header row: the site's quote maths get the plain rows.
const chainSection: QuoteSection = {
  title: 'Materials & Labor',
  kind: 'required',
  materials: withoutBundleRows(chainRows.materials).map((m) => ({
    name: m.item, style: m.style, matNum: m.matNum, quantity: m.quantity, retailPrice: m.retailPrice, companyCost: m.companyCost,
    purchaseUOM: m.purchaseUOM, coverageUOM: m.coverageUOM, coveragePerUOM: m.coveragePerUOM,
  })),
  labors: withoutBundleRows(chainRows.labors).map((l) => ({ name: l.name, uom: l.uom, quantity: l.quantity, retailPrice: l.retailPrice, companyCost: l.companyCost })),
};
const CHAIN_TERMS = DEFAULT_PAYMENT_TERMS[5]; // '50% Deposit / 50% on Completion'
const CHAIN_PCT = 50;
const chainMoney = { sections: [chainSection], taxRate: chainTax.rate, taxExempt: false };

const chainQuote = {
  id: 'qt-5981',
  number: CHAIN_QUOTE_NUMBER,
  leadId: chainLead.id,
  customerName: chainLead.name,
  salesRepId: CHAIN_REP.id,
  projectType: 'Material and Labor',
  site: chainSite,
  /** The doc name the builder shows under its header — the address. */
  docName: CHAIN_ADDRESS,
  status: 'approved' as const,
  history: [
    { status: 'draft' as const, date: D(0) },
    { status: 'approved' as const, date: D(CHAIN_DAYS.approved) },
  ],
  createdAt: D(0),
  approvedAt: D(CHAIN_DAYS.approved),
  /** Valid 30 days (`documentValidUntil`): 01/16/2027. */
  expirationDate: documentValidUntil({ createdAt: D(0) }, false),
  taxRate: chainTax.rate,
  taxCounty: chainTax.label,
  taxExempt: false,
  paymentTerms: CHAIN_TERMS,
  downPaymentPct: CHAIN_PCT,
  jobNotes: 'Customer to move furniture prior to installation.',
  sectionTitle: chainSection.title,
  rows: chainRows,
  section: chainSection,
  totals: computeQuoteTotals(chainMoney),
};

// The customer taps "✓ Approve Quote" on the live quote; the office then clicks "🔨 Create WO &
// Invoice" the same day. A required section has no picks: every line goes over.
const chainApproval = approveQuote(
  { number: chainQuote.number, sections: [chainSection], taxRate: chainTax.rate, taxExempt: false, paymentTerms: CHAIN_TERMS, downPaymentPct: CHAIN_PCT },
  null,
  counters,
  D(CHAIN_DAYS.approved),
);
const chainConvertDialog = convertApprovedQuoteDialog(chainQuote.number, chainLead.name, true);

// ---- the work order: the app flattens the bundles and stamps their areas on each line ----
const chainWoLines = woFlattenLines(chainRows.materials, chainRows.labors);

/** Pinyon stocks Great Basin, none on hand (the stock item the PO lands on). */
const chainStockItem = (): StockItem => ({
  id: 'iv-mat-0008', matNum: greatBasin.matNum, productName: greatBasin.name, vendor: greatBasin.vendor, uom: greatBasin.purchaseUOM,
  coverage: greatBasin.coverage, coverageUOM: 'SqFt', onHand: 0, allocated: 0, available: 0,
});

// The PO and job-cost numbers carry on from the dataset's last ones (the QT-330 thread's).
const chainPONo = nextJobPONumber(Math.max(...pos.map((p) => docNumberSuffix(p.number))));
const chainOrder = orderMaterialsLineDefaults(chainApproval.workOrder.number, 0, D(CHAIN_DAYS.ordered));
const chainMat = chainWoLines.materials[0]!;
const chainPO = {
  id: chainPONo.number.toLowerCase(),
  number: chainPONo.number,
  poNumber: chainOrder.poNumber,
  jobId: 'wo-5981',
  jobNumber: chainApproval.workOrder.number,
  vendor: greatBasin.vendor,
  productName: greatBasin.name,
  style: greatBasin.style ?? '',
  matNum: greatBasin.matNum,
  // The Order Materials window orders the line's quantity in its coverage unit, at its cost.
  uom: chainMat.coverageUOM,
  qty: chainMat.quantity,
  cost: chainMat.companyCost,
  totalCost: round2(materialLineCost({ quantity: chainMat.quantity, companyCost: chainMat.companyCost })),
  freight: 0,
  status: 'received' as const,
  orderDate: chainOrder.orderDate,
  estimatedDelivery: chainOrder.estimatedDelivery,
  orderedAt: D(CHAIN_DAYS.ordered),
  receivedAt: D(CHAIN_DAYS.received),
};

// Every stage, through the app's own rules: order → schedule → PO in → start → complete → paid.
const chainStatusAt = (s: WoStatus) => WO_LABELS[s];
const chainOrdered = orderMaterials('order_materials', chainApproval.workOrder.number, [{ ...chainMat, poCreated: true }], null, 1);
if (!chainOrdered.ok) throw new Error('sample-data: QT-5981 order failed');
const chainOrderedStatus = chainOrdered.status;
const chainSchedule = saveSchedule(chainOrdered.status, chainApproval.workOrder.number, {
  start: D(CHAIN_DAYS.installStart), end: D(CHAIN_DAYS.installEnd), installerId: ruben.id, installerName: ruben.name,
});
if (!chainSchedule.ok) throw new Error('sample-data: QT-5981 schedule failed');
const chainScheduledStatus = chainSchedule.status;
const chainStarted = woTransition(chainSchedule.status, { type: 'start' });
const chainCompleted = woTransition(chainStarted, { type: 'complete', anyInvoicePaid: false });
const chainReady = woTransition(chainCompleted, { type: 'invoicePaid' });
const chainPaidOut = woTransition(chainReady, { type: 'markPaid' });

/** Stock that follows the stage (`_jpoReceive`, `_woStockForStage`), snapshot after each step. */
function chainStockStory() {
  const book: StockBook = {
    inventory: [chainStockItem()],
    jobs: [{ id: 'wo-5981', number: chainApproval.workOrder.number, status: 'order_materials', materials: [{ ...chainMat }] }],
  };
  const job = book.jobs[0]!;
  const row = job.materials[0]!;
  const snap = (at: string, date: ISODate) => {
    const inv = book.inventory[0]!;
    return { at, date, status: job.status, onHand: inv.onHand, allocated: inv.allocated, available: stockAvailable(inv), row: { ...row } };
  };
  woAllocateFromInventory(book, job); // nothing on hand: nothing held at creation
  const steps = [snap('Work order created', D(CHAIN_DAYS.approved))];
  row.poCreated = true; row.poNumber = chainPO.poNumber;
  job.status = chainOrderedStatus;
  steps.push(snap('Materials ordered', D(CHAIN_DAYS.ordered)));
  job.status = chainScheduledStatus; // scheduled on Fri D+1, before the PO comes in on Mon
  receivePO(book, { jobId: job.id, matNum: chainPO.matNum, poNumber: chainPO.poNumber, qty: chainPO.qty }, D(CHAIN_DAYS.received));
  steps.push(snap(`PO ${chainPO.poNumber} received`, D(CHAIN_DAYS.received)));
  const from = chainStarted;
  job.status = chainCompleted;
  const used = woStockForStage(book, job, from, D(CHAIN_DAYS.completed)).used;
  steps.push(snap('Install complete', D(CHAIN_DAYS.completed)));
  return { steps, used, item: book.inventory[0]!, row };
}
const chainStock = chainStockStory();

const chainWorkOrder = {
  id: 'wo-5981',
  number: chainApproval.workOrder.number,
  quoteId: chainQuote.id,
  invoiceId: 'in-5981',
  customerName: chainLead.name,
  site: chainSite,
  docName: chainQuote.docName,
  salesRepId: CHAIN_REP.id,
  installerId: ruben.id,
  scheduledDate: D(CHAIN_DAYS.installStart),
  scheduledEndDate: D(CHAIN_DAYS.installEnd),
  createdAt: chainApproval.workOrder.createdAt,
  jobNotes: chainQuote.jobNotes,
  /** Plain lines with their bundle's areas ("living room & bathroom"). */
  materials: chainWoLines.materials,
  labors: chainWoLines.labors,
  status: chainPaidOut,
  history: [
    { status: 'order_materials' as WoStatus, label: chainStatusAt('order_materials'), date: D(CHAIN_DAYS.approved), note: chainApproval.toast },
    { status: chainOrdered.status, label: chainStatusAt(chainOrdered.status), date: D(CHAIN_DAYS.ordered), note: chainOrdered.toast },
    { status: chainSchedule.status, label: chainStatusAt(chainSchedule.status), date: D(CHAIN_DAYS.scheduled), note: chainSchedule.toast },
    { status: chainStarted, label: chainStatusAt(chainStarted), date: D(CHAIN_DAYS.installStart), note: startedToast(chainApproval.workOrder.number) },
    { status: chainCompleted, label: chainStatusAt(chainCompleted), date: D(CHAIN_DAYS.completed), note: 'Install ended — moved to Final Invoice' },
    { status: chainReady, label: chainStatusAt(chainReady), date: D(CHAIN_DAYS.balance), note: 'Balance paid by check' },
    { status: chainPaidOut, label: chainStatusAt(chainPaidOut), date: D(CHAIN_DAYS.payout), note: `${ruben.name} paid out` },
  ],
  stock: chainStock,
  /** The page's cost-basis totals: materials + labor + materials × the invoice's 7.6% (GRAND TOTAL $1,124.85). */
  costTotals: woCostTotals(chainWoLines.materials, chainWoLines.labors, { taxRate: chainApproval.invoice.taxRate }),
  /**
   * The totals box on the paper (money-rules.ts `woCardTax`): the fixed app uses the header's tax,
   * so it matches the header ($1,124.85, "Tax (7.6%)"); 355eda6 showed "Tax (0%)", $1,094.14. The job
   * keeps no tax rate of its own (`jobRate` unset), as in the app.
   */
  cardTotals: woCardTotals(chainWoLines.materials, chainWoLines.labors, { linkedRate: chainApproval.invoice.taxRate, jobRate: null }),
  /**
   * Its margin line (money-rules.ts `margin`): (subtotal − cost) / subtotal — 61.0% · $1,714.12. The
   * tax passed is the box's own (retail materials × the box's rate), so the 355eda6 switch reproduces
   * that app's box too: the job's unset rate → tax 0 → also 61.0% · $1,714.12.
   */
  margin: docMargin(
    chainApproval.invoice.raw.subtotal,
    chainApproval.invoice.raw.materials * woCardTaxRate(chainApproval.invoice.taxRate, null),
    woCostTotals(chainWoLines.materials, chainWoLines.labors).subtotal,
  ),
};

// ---- the invoice: deposit by card on the live invoice, balance by check ----
const chainInv = chainApproval.invoice;
/** The invoice as the app stores it: sub + round2(tax) = 2,901.9300000000003. */
const chainInvRecord = {
  total: chainInv.raw.total, paymentTerms: chainInv.paymentTerms, downPaymentPct: chainInv.downPaymentPct, createdAt: chainInv.createdAt,
};
// The card charge is what the server asks of the STORED total (api/public-invoice-intent.js):
const chainDepositDue = PaymentTerms.forInvoice({ ...chainInvRecord, payments: [] }, demoNowMs(D(CHAIN_DAYS.deposit)));
const CHAIN_CARD = 'Credit Card (Online)';
const chainDeposit: Payment & { cardBrand: string; cardLast4: string } = {
  amount: chainDepositDue.dueNow, method: CHAIN_CARD, date: D(CHAIN_DAYS.deposit), note: 'Deposit — paid on the live invoice',
  cardBrand: 'visa', cardLast4: '4242',
};
// Marked Final the last install day; the balance is the whole remainder, paid by check.
const chainFinalDue = PaymentTerms.forInvoice({ ...chainInvRecord, payments: [chainDeposit], finalInvoice: true }, demoNowMs(D(CHAIN_DAYS.balance)));
const chainBalance: Payment & { checkNumber: string } = {
  amount: chainFinalDue.dueNow, method: 'Check', date: D(CHAIN_DAYS.balance), checkNumber: '2318', note: 'Check #2318 — balance',
};
const chainPayments = [chainDeposit, chainBalance];

/**
 * The total the invoice screens work due now from (money-rules.ts `dueNowTotal`). The fixed app
 * uses the stored total everywhere — the invoice detail, the customer's page, the invoices list
 * and the card charge all ask $1,450.97 ("remaining $1,450.96"). 355eda6's screens re-added the
 * lines with the tax unrounded (2,808.26 + 1,232.46 × 7.6% = 2,901.92696) and showed $1,450.96.
 */
const chainRecomputedTotal = chainInv.raw.subtotal + chainInv.raw.materials * chainInv.taxRate;
const chainScreenTotal = dueNowTotal(chainInv.raw.total, chainRecomputedTotal);
const chainDueAt = (paid: Payment[], finalInvoice: boolean, at: ISODate) => {
  const inv = { ...chainInvRecord, payments: paid, finalInvoice };
  const screen = PaymentTerms.forInvoice(inv, demoNowMs(at), { total: chainScreenTotal });
  const stored = PaymentTerms.forInvoice(inv, demoNowMs(at));
  return { at, screen, stored, screenNote: PaymentTerms.note(screen, fmtMoney, fmtDate, inv.paymentTerms), storedNote: PaymentTerms.note(stored, fmtMoney, fmtDate, inv.paymentTerms), status: invoiceStatus(chainInv.total, paid) };
};

const chainInvoice = {
  id: 'in-5981',
  ...chainInv,
  jobId: chainWorkOrder.id,
  quoteId: chainQuote.id,
  customerName: chainLead.name,
  site: chainSite,
  docName: chainQuote.docName,
  salesRepId: CHAIN_REP.id,
  taxCounty: chainTax.label,
  jobNotes: chainQuote.jobNotes,
  /** The invoice keeps the quote's bundle rows. */
  rows: chainRows,
  sectionTitle: chainSection.title,
  /** The total due now is worked from on screen (money-rules.ts `dueNowTotal`): the stored one in the fixed app. */
  screenTotal: chainScreenTotal,
  /** 355eda6's screen total — the lines re-added with the tax unrounded (2,901.92696). */
  recomputedTotal: chainRecomputedTotal,
  /** The "Materials & Labor" section's printed totals (money-rules.ts `sectionSubtotal`): pre-tax $2,808.26, no Sales Tax row. */
  sectionTotals: sectionTotals(chainQuote.totals.materials, chainQuote.totals.labor, chainInv.tax),
  /** Margin (money-rules.ts `margin`): (subtotal − cost) / subtotal — 61.0% · $1,714.12. */
  margin: docMargin(chainInv.subtotal, chainInv.tax, chainQuote.totals.cost.total),
  finalInvoice: true,
  finalMarkedAt: D(CHAIN_DAYS.markedFinal),
  cardPayOff: false,
  payments: chainPayments,
  status: invoiceStatus(chainInv.total, chainPayments),
  /** What it asks for at each point in the story — on the invoice screen and against the stored total. */
  dueNow: {
    created: chainDueAt([], false, D(CHAIN_DAYS.approved)),
    depositPaid: chainDueAt([chainDeposit], false, D(CHAIN_DAYS.deposit)),
    markedFinal: chainDueAt([chainDeposit], true, D(CHAIN_DAYS.markedFinal)),
    paidInFull: chainDueAt(chainPayments, true, D(CHAIN_DAYS.balance)),
  },
};

// ---- job costing: the PO, the card fee, Ruben's payout, Jeff's commission ----
const chainJobCostNo = nextJobCostNumber(costEntries.map((e) => e.number));
const chainLaborOwed = chainWoLines.labors.reduce((a, l) => a + laborLineCost(l), 0);
const chainPayout: JobCostEntry & { date: ISODate; paidDate: ISODate; contractorId: string; contractorName: string; method: string; checkNumber: string; personPayment: string } = {
  number: chainJobCostNo, kind: 'contractor', category: 'Labor', description: `Labor — ${ruben.name}`, amount: round2(chainLaborOwed), paid: true,
  date: D(CHAIN_DAYS.payout), paidDate: D(CHAIN_DAYS.payout), contractorId: ruben.id, contractorName: ruben.name, method: 'Check', checkNumber: '2215', personPayment: 'PAY-0001',
};
const chainFinanceOf = (costs: JobCostEntry[], payments: Payment[]) => jobFinance({
  materials: chainWoLines.materials,
  labors: chainWoLines.labors,
  invoices: [{ subtotal: chainInvoice.subtotal, tax: chainInvoice.tax, total: chainInvoice.total, payments, status: invoiceStatus(chainInvoice.total, payments) }],
  pos: [chainPO],
  costs,
  reps: [{ name: CHAIN_REP.name, rate: CHAIN_REP.commissionRate }],
});
const chainFinance = chainFinanceOf([chainPayout], chainPayments);
const chainJobCosts = {
  workOrderId: chainWorkOrder.id,
  pos: [chainPO],
  /**
   * The last check on file before the payout — the reference run's JC-007 (Ruben Ortiz, Oct 9); not
   * in STORY.md. The app suggests one past the highest check on file (`_ppNextCheckNumber`), which
   * is how the payout got check 2215 (tests/logic/costing-module.test.ts holds the two together).
   */
  checksOnFile: ['2214'],
  /** Before the payout (the morning of D+12) and after it. */
  beforePayout: chainFinanceOf([], chainPayments),
  entries: [chainPayout],
  finance: chainFinance,
  variance: varianceView(chainFinance.actual, chainFinance.estimate),
  depositFee: paymentFee(chainDeposit),
  laborOwed: round2(chainLaborOwed),
};

/**
 * The Chuck Miller story end to end: LD-101 → QT-5981 (bundles Materials + Labor, Carson City
 * County 7.6%, 50% deposit) → Chuck approves on his phone → the office creates WO-5981 and IN-5981
 * → deposit by card → order (PO WO-5981-1) → schedule Ruben Ortiz → PO in (stock held) → install →
 * Final (stock used) → balance by check → Ready to be Paid → Ruben paid out → job costing with
 * Jeff Bozos's commission.
 */
export const chain = {
  days: CHAIN_DAYS,
  times: CHAIN_TIMES,
  dates: Object.fromEntries(Object.entries(CHAIN_DAYS).map(([k, v]) => [k, D(v)])) as Record<keyof typeof CHAIN_DAYS, ISODate>,
  numbers: {
    lead: chainLead.number, quote: chainQuote.number, workOrder: chainWorkOrder.number, invoice: chainInvoice.number,
    po: chainPO.number, poNumber: chainPO.poNumber, jobCost: chainPayout.number!, personPayment: chainPayout.personPayment,
  },
  address: CHAIN_ADDRESS,
  rep: CHAIN_REP,
  installer: ruben,
  product: greatBasin,
  stockItem: chainStockItem,
  lead: chainLead,
  site: chainSite,
  property: chainProperty,
  quote: chainQuote,
  approval: {
    date: D(CHAIN_DAYS.approved),
    customerToast: CUSTOMER_APPROVED_TOAST,
    convertButton: CREATE_WO_INVOICE,
    convertDialog: chainConvertDialog,
    toast: chainApproval.toast,
  },
  workOrder: chainWorkOrder,
  invoice: chainInvoice,
  jobCosts: chainJobCosts,
};

/**
 * Quote money: line totals, sections (required / optional / "Pick One"),
 * materials-only tax, margin, and what an approval hands to the work order
 * and invoice.
 *
 * Source (current app, demo main): main L13531 (`qbFastRecalc`), L16243
 * (`_mqTotals`), L27324 (`_computeTotalsData` totals rows), L11948-12018
 * (choice groups and Pick One row keys), L12060-12139
 * (`qbChosenSectionsAndRows`, `qbFilterChosenItems`), L12301
 * (`_resolveQuoteLeadToCustomer`), L12333-12367 (`confirmApproveQuote`,
 * `approveQuoteVerified`) and L12367-12435 (`approveQuote`); public page
 * q L1043-1077 and L1454-1663. The totals maths is unchanged since August.
 *
 * Rules (all verified against main):
 * - Material line = qty × retail, blank qty counts as 0.
 * - Labor line = qty × retail, but a blank OR ZERO labor qty counts as 1
 *   (`Number(l.quantity)||1`) — app quirk, kept.
 * - Required sections always count. Optional sections count only when the
 *   customer adds them. A "Pick One" section counts only its chosen row
 *   (default: its first material, else its first labor row).
 * - Tax = materials × rate (never labor); 0 when exempt.
 *   total = materials + labor + tax. The label now keeps 3 decimals:
 *   "Tax (8.265%)" (August: "Tax (8.27%)").
 * - Rounding follows the app's STORED totals and invoices (`_mqTotals`,
 *   `approveQuote`): tax is rounded to the cent first, then added, so
 *   Subtotal + Tax always equals Total and the quote total equals the invoice
 *   total the approval creates. The builder header instead adds UNROUNDED
 *   tax and can print a total 1¢ off its own Subtotal + Tax rows (e.g.
 *   $9,825.98 + $593.52 shown as $10,419.51); `raw.total` keeps that builder
 *   value for parity tests.
 * - The builder and q.html also FORMAT unrounded sums (toLocaleString), which
 *   at a half-cent tie can print 1¢ below Math.round — the app's own stored
 *   totals round the other way. To reproduce those screens to the cent,
 *   format `raw.*`. The sample dataset is tie-free (tested).
 *
 * Changed since the August app (approval):
 * - the invoice is due the SAME DAY NEXT MONTH (`invoiceDueDate`), not +30 days;
 * - a quote is never converted twice: approving is refused while work orders
 *   or invoices failed to load, and a quote that already has a work order OR an
 *   invoice only re-marks itself approved (`approveQuoteGuard`);
 * - a quote is approved through a confirm ("✅ Approve QT-330?", see
 *   `approveQuoteDialog`); a customer approving online no longer creates the
 *   work order and invoice by itself — the office presses "🔨 Create WO &
 *   Invoice";
 * - approving a lead's quote turns the lead into a customer and takes it off
 *   the pipeline (`convertLeadOnQuoteApproval`, lead-pipeline.ts) — this is
 *   now the ONLY way a lead is won.
 * Bundles (QT-5981, the "Quote a job" module): a bundle is a $0 heading row in
 * the MATERIALS list (`isBundle`, even for a labor bundle) plus every line that
 * carries the same `bundleId`. The heading adds nothing to any total — its
 * children carry the money and count like loose lines (main `qbFastRecalc`,
 * q.html's subtotal reducers). On approval the work order gets the lines
 * without the headings (`_woFlattenLines`); the invoice keeps the headings as
 * $0 rows, so they are left out of `invoice.lines` here.
 * Not modelled here (no site demo uses them): private-label product names.
 */
import { type ISODate } from './dates';
import { invoiceDueDate } from './document-dates';
import { convertLeadOnQuoteApproval, type Lead } from './lead-pipeline';
import { formatDocNumber, num, round2 } from './money';
import { DEFAULT_TAX, materialsTax, taxLabel } from './tax';
import { cents, docTax, docTotal, MONEY_RULES, type MoneyRules } from './money-rules';

export type SectionKind = 'required' | 'optional' | 'pickOne';
export type RowKey = `mat-${number}` | `lab-${number}`;

export interface QuoteMaterial {
  name: string;
  /** A bundle's $0 heading row (always in the materials list). */
  isBundle?: boolean;
  /** The bundle this line belongs to (children) or heads (`isBundle`). */
  bundleId?: string;
  matNum?: string;
  style?: string;
  quantity: number | '' | null;
  retailPrice: number;
  companyCost: number;
  purchaseUOM?: string;
  costUOM?: string;
  coverageUOM?: string;
  coveragePerUOM?: number;
  rollWidth?: number;
  lengthFt?: number;
  lengthIn?: number;
}

export interface QuoteLabor {
  name: string;
  /** The bundle this labor line belongs to. */
  bundleId?: string;
  description?: string;
  uom: string;
  quantity: number | '' | null;
  retailPrice: number;
  companyCost: number;
}

export interface QuoteSection {
  title: string;
  kind: SectionKind;
  materials: QuoteMaterial[];
  labors: QuoteLabor[];
  /** Pick One only: the row the shop pre-selected (main L12001 `chosenRowKey`). */
  chosenRowKey?: RowKey | null;
}

export interface QuoteMoneyInput {
  sections: readonly QuoteSection[];
  taxRate: number;
  taxExempt?: boolean;
}

/** What the customer has picked on the live quote. */
export interface QuotePicks {
  /** Section index → chosen row, for Pick One sections. */
  pickOne?: Readonly<Record<number, RowKey>>;
  /** Indexes of optional sections the customer added. */
  optional?: readonly number[];
}

// ---------------------------------------------------------------- lines ----

export function materialLineTotal(m: Pick<QuoteMaterial, 'quantity' | 'retailPrice'>): number {
  return num(m.quantity) * num(m.retailPrice);
}
export function materialLineCost(m: Pick<QuoteMaterial, 'quantity' | 'companyCost'>): number {
  return num(m.quantity) * num(m.companyCost);
}
/** Labor qty: blank or 0 reads as 1 (`qbFastRecalc`, main L13572). */
export function laborQty(l: Pick<QuoteLabor, 'quantity'>): number {
  return num(l.quantity) || 1;
}
export function laborLineTotal(l: Pick<QuoteLabor, 'quantity' | 'retailPrice'>): number {
  return laborQty(l) * num(l.retailPrice);
}
export function laborLineCost(l: Pick<QuoteLabor, 'quantity' | 'companyCost'>): number {
  return laborQty(l) * num(l.companyCost);
}

// -------------------------------------------------------- Pick One rows ----

/** Default Pick One row: first material, else first labor (main L11988). */
export function defaultRowKey(section: Pick<QuoteSection, 'materials' | 'labors'>): RowKey | null {
  if (section.materials.length) return 'mat-0';
  if (section.labors.length) return 'lab-0';
  return null;
}

function rowExists(section: QuoteSection, key: RowKey): boolean {
  const m = /^(mat|lab)-(\d+)$/.exec(key);
  if (!m) return false;
  const i = Number(m[2]);
  return m[1] === 'mat' ? i < section.materials.length : i < section.labors.length;
}

/**
 * The live row of a Pick One section: the customer's pick, else the shop's
 * pre-selected row, else the default. A key pointing at a missing row falls
 * back to the default (q.html does this, q L1086; the builder would count
 * nothing in that case).
 */
export function chosenRowKey(section: QuoteSection, sectionIndex: number, picks?: QuotePicks): RowKey | null {
  if (section.kind !== 'pickOne') return null;
  for (const key of [picks?.pickOne?.[sectionIndex], section.chosenRowKey]) {
    if (key && rowExists(section, key)) return key;
  }
  return defaultRowKey(section);
}

// ---------------------------------------------------------------- totals ---

export interface QuoteRowTotal {
  key: RowKey;
  name: string;
  total: number;
  cost: number;
  /** False only for the unchosen rows of a Pick One section. */
  included: boolean;
}

export interface QuoteSectionTotal {
  index: number;
  title: string;
  kind: SectionKind;
  /** Whether this section is inside the quote total right now. */
  counted: boolean;
  chosenRowKey: RowKey | null;
  /** Unrounded section figures, chosen rows only. */
  materials: number;
  labor: number;
  tax: number;
  total: number;
  rows: QuoteRowTotal[];
}

export interface QuoteFigures {
  materials: number;
  labor: number;
  subtotal: number;
  tax: number;
  total: number;
}

export interface QuoteTotals extends QuoteFigures {
  /** Unrounded figures as the builder holds them (raw.total uses unrounded tax). */
  raw: QuoteFigures;
  /**
   * The total the app stores on the invoice an approval creates: UNROUNDED
   * subtotal + tax in cents (`approveQuote`, main L12413). Deposits and "Due Now" are figured
   * from this, so use it (via `quoteDeposit`) for money the customer pays.
   */
  invoiceTotal: number;
  /** Company cost of everything counted (unrounded). */
  cost: { materials: number; labor: number; total: number };
  taxRate: number;
  taxExempt: boolean;
  /** "Tax (8.27%)" / "Tax (Exempt)". */
  taxLabel: string;
  sections: QuoteSectionTotal[];
  /** Builder's "if everything is added" total: counted + every optional section, with tax (main L13602), rounded. */
  totalIfAll: number;
  /** Site margin: (subtotal − cost) ÷ subtotal. Tax is NOT revenue (the fixed app's rule — money-rules.ts `builderMargin`). */
  margin: { profit: number; pct: number };
  /**
   * APP QUIRK: the quote builder's Margin row (`_computeTotalsData`, main L27324) divides by the
   * grand total INCLUDING tax and counts the tax as profit. Kept for parity
   * tests only — the site shows `margin`.
   */
  appMargin: { profit: number; pct: number };
}

/** Totals for a quote as the customer currently has it picked. */
/**
 * How a labor line's quantity reads. Default: the app's `laborQty` (blank or 0 bills as 1).
 * money-rules.ts passes the rule MONEY_RULES picks (`FIXED_LABOR_RULE`).
 */
export interface LaborRule {
  laborQty?: (l: Pick<QuoteLabor, 'quantity'>) => number;
  /** Money rules for the tax / stored-total rounding (default MONEY_RULES). */
  money?: MoneyRules;
}

export function computeQuoteTotals(quote: QuoteMoneyInput, picks?: QuotePicks, rule?: LaborRule): QuoteTotals {
  const lq = rule?.laborQty ?? laborQty;
  const money = rule?.money ?? MONEY_RULES;
  const rate = num(quote.taxRate);
  const exempt = !!quote.taxExempt;
  const picked = new Set(picks?.optional ?? []);
  let mat = 0, lab = 0, matCost = 0, labCost = 0;

  const sections = quote.sections.map((s, index): QuoteSectionTotal => {
    const key = chosenRowKey(s, index, picks);
    const rows: QuoteRowTotal[] = [
      ...s.materials.map((m, i): QuoteRowTotal => ({
        key: `mat-${i}`, name: m.name, total: materialLineTotal(m), cost: materialLineCost(m),
        included: s.kind !== 'pickOne' || key === `mat-${i}`,
      })),
      ...s.labors.map((l, i): QuoteRowTotal => ({
        key: `lab-${i}`, name: l.name, total: lq(l) * num(l.retailPrice), cost: lq(l) * num(l.companyCost),
        included: s.kind !== 'pickOne' || key === `lab-${i}`,
      })),
    ];
    const counted = s.kind !== 'optional' || picked.has(index);
    let sm = 0, sl = 0;
    // Add line by line, in order, straight into the quote sums — the same
    // sequence of additions as the app's recalc, so the floats match exactly.
    for (const r of rows) {
      if (!r.included) continue;
      const isMat = r.key.startsWith('mat-');
      if (isMat) sm += r.total; else sl += r.total;
      if (!counted) continue;
      if (isMat) { mat += r.total; matCost += r.cost; } else { lab += r.total; labCost += r.cost; }
    }
    const tax = materialsTax(sm, rate, exempt);
    return { index, title: s.title, kind: s.kind, counted, chosenRowKey: key, materials: sm, labor: sl, tax, total: sm + sl + tax, rows };
  });

  const subtotal = mat + lab;
  const tax = materialsTax(mat, rate, exempt);
  const total = subtotal + tax;
  // Fixed app: tax and total go through cents() (MONEY_RULES.rounding); 355eda6 used round2 and
  // stored subtotal + tax unrounded.
  const taxCents = money.rounding === 'cents' ? cents(tax) : round2(tax);
  const cost = matCost + labCost;
  // Optional sections already picked are inside `total`; totalIfAll adds the rest.
  const unpickedOptional = sections.filter((s) => s.kind === 'optional' && !s.counted).reduce((a, s) => a + s.total, 0);
  const appProfit = total - cost;
  return {
    materials: round2(mat), labor: round2(lab), subtotal: round2(subtotal), tax: taxCents, total: money.rounding === 'cents' ? cents(subtotal + taxCents) : round2(subtotal + taxCents),
    raw: { materials: mat, labor: lab, subtotal, tax, total },
    invoiceTotal: docTotal(subtotal, taxCents, money),
    cost: { materials: matCost, labor: labCost, total: cost },
    taxRate: rate, taxExempt: exempt, taxLabel: taxLabel(rate, exempt),
    sections,
    totalIfAll: round2(total + unpickedOptional),
    margin: { profit: subtotal - cost, pct: subtotal > 0 ? ((subtotal - cost) / subtotal) * 100 : 0 },
    appMargin: { profit: appProfit, pct: total > 0 ? (appProfit / total) * 100 : 0 },
  };
}

/**
 * Totals the app STORES when a selection is applied or quotes are merged
 * (`_mqTotals`, main L16243): optional sections stay out, tax rounded first,
 * then total = round2(subtotal + tax).
 */
export function storedQuoteTotals(quote: QuoteMoneyInput, rule?: LaborRule): { subtotal: number; tax: number; total: number } {
  const t = computeQuoteTotals(quote, undefined, rule);
  return { subtotal: t.subtotal, tax: t.tax, total: t.total };
}

// ------------------------------------------------------------- numbering ---

export interface DocCounters {
  lead: number;
  quote: number;
  job: number;
  invoice: number;
}

/** New quote number: counter + 1, padded (`saveQuoteDraft`, main L15359). */
export function nextQuoteNumber<C extends Pick<DocCounters, 'quote'>>(counters: C): { number: string; counters: C } {
  const n = counters.quote + 1;
  return { number: formatDocNumber('QT-', n), counters: { ...counters, quote: n } };
}

// -------------------------------------------------------------- approval ---

/** What the customer submitted with "Approve" on the live quote (q L773-795). */
export interface QuoteSelection {
  pickOne?: Readonly<Record<number, RowKey>>;
  optional?: readonly number[];
}

export interface ChosenLine<T> {
  sectionIndex: number;
  line: T;
}

/**
 * Which lines go to the work order + invoice (`qbChosenSectionsAndRows` +
 * `qbFilterChosenItems`, main L12060-12145). Exactly the app's rules:
 * - required sections: always;
 * - optional sections: only when picked — but when NO selection was captured
 *   at all (the shop approved by hand) every optional section goes in;
 * - Pick One: only the picked row — and with no pick captured, EVERY row of
 *   the section goes in (the app leaves it to the office to delete extras).
 */
export function chosenItems(
  sections: readonly QuoteSection[],
  selection: QuoteSelection | null,
): { materials: ChosenLine<QuoteMaterial>[]; labors: ChosenLine<QuoteLabor>[] } {
  const optional = new Set(selection?.optional ?? []);
  const mc = selection?.pickOne ?? {};
  const noSel = !selection || (optional.size === 0 && Object.keys(mc).length === 0);
  const materials: ChosenLine<QuoteMaterial>[] = [];
  const labors: ChosenLine<QuoteLabor>[] = [];
  // APP ORDER QUIRK (main L12125-12129): sections are visited in the order
  // they first appear in the flat materials list, then the labor list, then
  // the rest — so a section with labor but no materials is visited after
  // every section that has materials, and its labor lands later on the work
  // order and invoice.
  const order: number[] = [];
  const visit = (i: number) => { if (!order.includes(i)) order.push(i); };
  sections.forEach((s, i) => { if (s.materials.length) visit(i); });
  sections.forEach((s, i) => { if (s.labors.length) visit(i); });
  sections.forEach((_, i) => visit(i));
  order.forEach((sectionIndex) => {
    const s = sections[sectionIndex]!;
    if (s.kind === 'optional' && !(optional.has(sectionIndex) || noSel)) return;
    const key = s.kind === 'pickOne' ? mc[sectionIndex] : undefined;
    if (key) {
      const m = /^(mat|lab)-(\d+)$/.exec(key);
      if (!m) return;
      const i = Number(m[2]);
      if (m[1] === 'mat' && s.materials[i]) materials.push({ sectionIndex, line: s.materials[i]! });
      if (m[1] === 'lab' && s.labors[i]) labors.push({ sectionIndex, line: s.labors[i]! });
      return;
    }
    s.materials.forEach((line) => materials.push({ sectionIndex, line }));
    s.labors.forEach((line) => labors.push({ sectionIndex, line }));
  });
  return { materials, labors };
}

export interface InvoiceLine {
  desc: string;
  qty: number;
  rate: number;
  amount: number;
}

export interface QuoteForApproval extends QuoteMoneyInput {
  number: string;
  paymentTerms?: string;
  downPaymentPct?: number | null;
  /** The quote's rep — it fills an empty rep on the customer a lead becomes. */
  salesRepId?: string;
  /** The lead this quote was written for, if any: approving converts it. */
  lead?: Pick<Lead, 'id' | 'number' | 'name' | 'phone' | 'email' | 'city' | 'source' | 'salesRepId' | 'type'> | null;
}

export interface ApprovedQuote {
  workOrder: {
    number: string;
    status: 'order_materials';
    materials: ChosenLine<QuoteMaterial>[];
    labors: ChosenLine<QuoteLabor>[];
    createdAt: ISODate;
  };
  invoice: {
    number: string;
    status: 'unpaid';
    lines: InvoiceLine[];
    /** Rounded to cents; `raw` keeps the app's unrounded figures. */
    subtotal: number;
    tax: number;
    total: number;
    raw: { subtotal: number; materials: number; tax: number; total: number };
    taxRate: number;
    paymentTerms: string;
    downPaymentPct: number;
    createdAt: ISODate;
    dueDate: ISODate;
  };
  counters: { job: number; invoice: number };
  toast: string;
  /** Set when the quote belonged to a lead: the customer it became; the lead leaves the pipeline. */
  convertedLead: ReturnType<typeof convertLeadOnQuoteApproval> | null;
}

/**
 * `approveQuote` (main L12367-12435), money and numbering only:
 * - WO and invoice numbers come from the QUOTE number: QT-330 → WO-330 / IN-330,
 *   and the job/invoice counters move up to at least 330.
 * - Invoice: subtotal = Σ line amounts, tax = round2(materials × rate),
 *   total = subtotal + tax (both left unrounded in the app); due the same
 *   day next month (`DocumentDates.invoiceDueDate` — August: +30 days).
 *   The app does not look at taxExempt here — an exempt quote already carries
 *   rate 0 (`selectQBClient`). The site applies the exempt flag explicitly.
 * - A lead's quote converts the lead (customer made, lead off the pipeline)
 *   BEFORE the work order and invoice are built, so they carry the customer.
 * Check `approveQuoteGuard` first: the app refuses or no-ops in some states.
 */
export function approveQuote(
  quote: QuoteForApproval,
  selection: QuoteSelection | null,
  counters: Pick<DocCounters, 'job' | 'invoice'>,
  today: ISODate,
  rule?: LaborRule,
): ApprovedQuote {
  const lq = rule?.laborQty ?? laborQty;
  const money = rule?.money ?? MONEY_RULES;
  const suffix = String(quote.number).replace('QT-', '');
  const n = parseInt(suffix, 10) || 0;
  const woNumber = 'WO-' + suffix;
  const inNumber = 'IN-' + suffix;
  const chosen = chosenItems(quote.sections, selection);
  const lines: InvoiceLine[] = [];
  let matSub = 0;
  let labSub = 0;
  for (const { line: m } of chosen.materials) {
    // A bundle heading is a $0 row on the invoice; it is not a billed line.
    if (m.isBundle) continue;
    // The app uses the row's qty × retail (its `totalPrice`) as the amount.
    const amount = materialLineTotal(m);
    matSub += amount;
    lines.push({ desc: [m.name, m.style].filter(Boolean).join(' | ') || 'Material', qty: num(m.quantity), rate: num(m.retailPrice), amount });
  }
  for (const { line: l } of chosen.labors) {
    const q = lq(l);
    const amount = q * num(l.retailPrice);
    labSub += amount;
    lines.push({ desc: (l.name || 'Labor') + (l.description ? ' | ' + l.description : ''), qty: q, rate: num(l.retailPrice), amount });
  }
  // Right after creating the invoice the app re-totals it as Σ materials +
  // Σ labor (`snapInv`, main L12413) — that is the stored subtotal.
  const sub = matSub + labSub;
  const rate = quote.taxExempt ? 0 : (quote.taxRate ?? DEFAULT_TAX.rate);
  // Fixed app (quote-money-fixes ecb6e08, pending push): tax = cents(materials × rate) and the stored
  // total = cents(subtotal + tax). 355eda6: round2 tax, total left as the unrounded sum.
  const tax = docTax(matSub, rate, money);
  const total = docTotal(sub, tax, money);
  return {
    // `_woFlattenLines`: the work order gets the lines without the bundle headings.
    workOrder: { number: woNumber, status: 'order_materials', materials: chosen.materials.filter((c) => !c.line.isBundle), labors: chosen.labors, createdAt: today },
    invoice: {
      number: inNumber,
      status: 'unpaid',
      lines,
      subtotal: round2(sub),
      tax,
      total: round2(total),
      raw: { subtotal: sub, materials: matSub, tax, total },
      taxRate: rate,
      paymentTerms: quote.paymentTerms || '',
      downPaymentPct: quote.downPaymentPct != null ? quote.downPaymentPct : 50,
      createdAt: today,
      dueDate: invoiceDueDate(today),
    },
    counters: { job: Math.max(counters.job, n), invoice: Math.max(counters.invoice, n) },
    toast: `Quote ${quote.number} approved! Work Order ${woNumber} & Invoice ${inNumber} created.`,
    convertedLead: quote.lead ? convertLeadOnQuoteApproval(quote.lead, today, quote.salesRepId || '') : null,
  };
}

export type ApprovalGuard =
  | { kind: 'proceed' }
  /** Nothing is made; the toast explains (error). */
  | { kind: 'refuse'; toast: string; toastKind: 'error' }
  /** Already converted: the quote is (re)marked approved and the toast says so. */
  | { kind: 'alreadyConverted'; toast: string };

/** The refusal when work orders or invoices did not load (`_conversionDataTrusted`, main L5393). */
export const APPROVE_NOT_LOADED_TOAST = 'Work orders or invoices did not finish loading. Reload the page before approving, so nothing is made twice.';

/**
 * The checks `approveQuote` runs before it makes anything (main L12367-12390):
 * refused while the work orders / invoices / quotes did not load; a quote
 * that already has a work order OR an invoice is only marked approved again
 * ("Quote already has a work order" / "… an invoice"). August checked for a
 * work order only, which is how a second invoice could be made.
 */
export function approveQuoteGuard(state: { dataLoaded: boolean; hasWorkOrder: boolean; hasInvoice: boolean }): ApprovalGuard {
  if (!state.dataLoaded) return { kind: 'refuse', toast: APPROVE_NOT_LOADED_TOAST, toastKind: 'error' };
  if (state.hasWorkOrder || state.hasInvoice) {
    return { kind: 'alreadyConverted', toast: state.hasWorkOrder ? 'Quote already has a work order' : 'Quote already has an invoice' };
  }
  return { kind: 'proceed' };
}

/**
 * The quote header's button once a customer has approved online and there is
 * no work order or invoice yet (main L12784): nothing converts on its own.
 */
export const CREATE_WO_INVOICE = {
  label: '🔨 Create WO & Invoice',
  title: 'The customer approved this quote. Nothing is created automatically — this makes its work order and invoice.',
} as const;

/** q.html's toast when the customer taps "✓ Approve Quote" (q L783). */
export const CUSTOMER_APPROVED_TOAST = 'Quote approved! Thank you.';

/**
 * The confirm "🔨 Create WO & Invoice" opens (`confirmConvertApprovedQuote`,
 * main L12337): "🔨 Create the work order and invoice for QT-330?" /
 * "<b>Dev & Anjali Prasad</b> approved this quote but it has no work order or
 * invoice yet. This creates WO-330 and IN-330 from it[, and turns the lead
 * into a customer]." `who` is the part the app bolds; `rest` follows it.
 */
export function convertApprovedQuoteDialog(quoteNumber: string, who: string, fromLead: boolean): { title: string; strong: string; rest: string; body: string; button: string; cancel: string } {
  const sfx = String(quoteNumber || '').replace(/^QT-/, '');
  const tail = ` but it has no work order or invoice yet. This creates WO-${sfx} and IN-${sfx} from it${fromLead ? ', and turns the lead into a customer' : ''}.`;
  const rest = who ? ' approved this quote' + tail : 'This quote is approved' + tail;
  return {
    title: `🔨 Create the work order and invoice for ${quoteNumber}?`,
    strong: who || '',
    rest,
    body: (who || '') + rest,
    button: '🔨 Create Work Order & Invoice',
    cancel: 'Cancel',
  };
}

/**
 * The confirm every Approve button opens (`confirmApproveQuote`, main L12333):
 * "✅ Approve QT-330?" / "This wins the job for Dev & Anjali Prasad and creates
 * the work order and invoice, and turns the lead into a customer."
 * (`who` is the customer's name, else the lead's; the app bolds it.)
 */
export function approveQuoteDialog(quoteNumber: string, who: string, fromLead: boolean): { title: string; body: string; button: string } {
  return {
    title: `✅ Approve ${quoteNumber}?`,
    body: `This wins the job${who ? ` for ${who}` : ''} and creates the work order and invoice${fromLead ? ', and turns the lead into a customer' : ''}.`,
    button: '✅ Approve',
  };
}

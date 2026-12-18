/**
 * The app's money rules where the app is being fixed (December 2026). The site draws the FIXED
 * app; each rule is one switch in MONEY_RULES, so a number can be put back quickly if the shipped
 * app differs. The other value of each switch is what landmark-flooring-app 355eda6 did (the
 * golden run of QT-5981), and the tests prove both.
 *
 *   dueNowTotal      'stored'     due now from the stored (rounded) invoice total on every screen:
 *                                 invoice detail, customer page, invoices list and card charge
 *                                 alike — IN-5981 asks $1,450.97, "remaining $1,450.96".
 *                    'recomputed' 355eda6: the invoice screens re-add the lines with the tax
 *                                 unrounded ($2,901.92696 → $1,450.96, "remaining $1,450.97").
 *   woCardTax        'linked'     the work order's totals box uses the header's tax (the linked
 *                                 invoice's, else the quote's): $1,124.85, "Tax (7.6%)".
 *                    'job'        355eda6: the job's own unset rate → "Tax (0%)", $1,094.14.
 *   laborZeroQty     'zero'       a labor line typed 0 bills $0 (a blank one still counts 1).
 *                    'one'        355eda6: `qty || 1` — 0 bills as 1.
 *   margin           'preTax'     quote/invoice margin = (subtotal − cost) / subtotal
 *                                 (QT-5981: 61.0% · $1,714.12). Job Costing keeps its own formula.
 *                    'withTax'    355eda6: (grand incl. tax − cost) / grand (62.3% · $1,807.79).
 *   sectionSubtotal  'preTax'     a section's subtotal is pre-tax; tax shows once, in the totals.
 *                    'withTax'    355eda6: a per-section Sales Tax row and a subtotal with tax.
 *   rounding         'cents'      fixed app (quote-money-fixes ecb6e08, pending push): `cents()` rounds the
 *                                 15-digit form (Math.round(Number(x.toPrecision(15)) * 100) / 100);
 *                                 a document's tax = cents(materials × rate) and its stored total =
 *                                 cents(subtotal + tax) — IN-5981 stores 2901.93.
 *                    'round2'     355eda6: tax = round2(materials × rate), stored total = subtotal + tax
 *                                 left unrounded (IN-5981 stored 2901.9300000000003).
 *
 * The same switches drive the "Quote a job" module (bottom of this file) and the Work order,
 * Invoice and Job costing tabs, so flipping one changes every screen that shows that number.
 */
import { fmtMoney, num, round2 } from './money';
import type { QuoteLabor, QuoteSectionTotal, QuoteTotals } from './quote-totals';

export interface MoneyRules {
  dueNowTotal: 'stored' | 'recomputed';
  woCardTax: 'linked' | 'job';
  laborZeroQty: 'zero' | 'one';
  margin: 'preTax' | 'withTax';
  sectionSubtotal: 'preTax' | 'withTax';
  rounding: 'cents' | 'round2';
}

/** The fixed app (provisional until it ships). */
export const MONEY_RULES: Readonly<MoneyRules> = Object.freeze({
  dueNowTotal: 'stored',
  woCardTax: 'linked',
  laborZeroQty: 'zero',
  margin: 'preTax',
  sectionSubtotal: 'preTax',
  rounding: 'cents',
});

/** What landmark-flooring-app 355eda6 did — for tests and quick reverts. */
export const MONEY_RULES_355EDA6: Readonly<MoneyRules> = Object.freeze({
  dueNowTotal: 'recomputed',
  woCardTax: 'job',
  laborZeroQty: 'one',
  margin: 'withTax',
  sectionSubtotal: 'withTax',
  rounding: 'round2',
});

/**
 * The fixed app's `cents()`: round the 15-significant-digit form to the cent, so float noise
 * (1.005 held as 1.00499…, 2901.9300000000003) can't tip the cent. Fixed app, quote-money-fixes
 * ecb6e08 (pending push).
 */
export function cents(x: unknown): number {
  const n = num(x);
  return Math.round(Number(n.toPrecision(15)) * 100) / 100;
}

/** A document's sales tax in cents: cents(materials × rate) (fixed), round2 (355eda6). */
export function docTax(materials: number, rate: number, rules: MoneyRules = MONEY_RULES): number {
  const t = num(materials) * num(rate);
  return rules.rounding === 'cents' ? cents(t) : round2(t);
}

/** A document's stored total: cents(subtotal + tax) (fixed); 355eda6 left the sum unrounded. */
export function docTotal(subtotal: number, tax: number, rules: MoneyRules = MONEY_RULES): number {
  const t = num(subtotal) + num(tax);
  return rules.rounding === 'cents' ? cents(t) : t;
}

/**
 * The invoice total that due now is worked from on screen. `stored` is the saved total
 * (sub + round2(tax), e.g. 2901.9300000000003); `recomputed` is the lines re-added with the
 * tax unrounded (sub + materials × rate, e.g. 2901.92696).
 */
export function dueNowTotal(stored: number, recomputed: number, rules: MoneyRules = MONEY_RULES): number {
  return rules.dueNowTotal === 'stored' ? stored : recomputed;
}

/** The quantity a labor line bills (and costs) at. A blank quantity counts 1 under both rules. */
export function laborBillQty(q: unknown, rules: MoneyRules = MONEY_RULES): number {
  const n = num(q);
  if (rules.laborZeroQty === 'one') return n || 1;
  const blank = q == null || (typeof q === 'string' && q.trim() === '');
  return blank ? 1 : n;
}

/** The tax rate the work order's totals box uses: the header's (linked) one, or the job's own. */
export function woCardTaxRate(linkedRate: number, jobRate: number | null | undefined, rules: MoneyRules = MONEY_RULES): number {
  return rules.woCardTax === 'linked' ? linkedRate : num(jobRate);
}

export interface DocMargin {
  /** profit ÷ base × 100 (unrounded; the app shows one decimal) */
  pct: number;
  /** base − cost */
  profit: number;
  /** what the margin is a share of: the subtotal (preTax) or the grand total with tax (withTax) */
  base: number;
}

/** A quote's or invoice's margin. `tax` is added to the base only under the 355eda6 rule. */
export function docMargin(subtotal: number, tax: number, cost: number, rules: MoneyRules = MONEY_RULES): DocMargin {
  const base = rules.margin === 'preTax' ? subtotal : subtotal + tax;
  const profit = base - cost;
  return { pct: base > 0 ? (profit / base) * 100 : 0, profit, base };
}

/** "61.0% · $1,714.12" — the margin line as the app prints it. */
export function docMarginLine(m: DocMargin, money: (n: number) => string): string {
  return `${m.pct.toFixed(1)}% · ${money(round2(m.profit))}`;
}

export interface SectionTotals {
  /** the section subtotal as printed */
  subtotal: number;
  /** a per-section Sales Tax row's amount, or null when the section shows none */
  salesTaxRow: number | null;
}

/** A section's printed totals: pre-tax with no tax row (fixed), or with a Sales Tax row (355eda6). */
export function sectionTotals(materials: number, labor: number, tax: number, rules: MoneyRules = MONEY_RULES): SectionTotals {
  return rules.sectionSubtotal === 'preTax'
    ? { subtotal: materials + labor, salesTaxRow: null }
    : { subtotal: materials + labor + tax, salesTaxRow: tax };
}

// ------------------------------------------------------------ the quote builder --
// QT-5981 under MONEY_RULES: margin 61.0% · $1,714.12 (tax is not profit); "→ $1,450.97 due
// upfront"; IN-5981 DUE NOW $1,450.97 with $1,450.96 remaining; "Materials & Labor Subtotal"
// $2,808.26 (pre-tax) with no per-section Sales Tax row.

/** A labor line's quantity in the quote builder: `laborBillQty` under the given rules. */
export function fixedLaborQty(l: Pick<QuoteLabor, 'quantity'>, rules: MoneyRules = MONEY_RULES): number {
  return laborBillQty(l.quantity, rules);
}

/** The rule set computeQuoteTotals / approveQuote take, for the given money rules. */
export function laborRuleFor(rules: MoneyRules = MONEY_RULES): { laborQty: (l: Pick<QuoteLabor, 'quantity'>) => number; money: MoneyRules } {
  return { laborQty: (l) => fixedLaborQty(l, rules), money: rules };
}

/** The labor rule under MONEY_RULES (what the site draws). */
export const FIXED_LABOR_RULE = laborRuleFor(MONEY_RULES);

/** A labor line's money in the quote builder. */
export function fixedLaborLineTotal(l: Pick<QuoteLabor, 'quantity' | 'retailPrice'>, rules: MoneyRules = MONEY_RULES): number {
  return fixedLaborQty(l, rules) * num(l.retailPrice);
}

/** The builder's Margin row (`docMargin` on the quote's unrounded figures). */
export function builderMargin(t: Pick<QuoteTotals, 'raw' | 'cost'>, rules: MoneyRules = MONEY_RULES): { profit: number; pct: number } {
  const m = docMargin(t.raw.subtotal, t.raw.tax, t.cost.total, rules);
  return { profit: m.profit, pct: m.pct };
}

/** "61.0% · $1,714.12" */
export function builderMarginText(t: Pick<QuoteTotals, 'raw' | 'cost'>, rules: MoneyRules = MONEY_RULES): string {
  return docMarginLine(docMargin(t.raw.subtotal, t.raw.tax, t.cost.total, rules), fmtMoney);
}

/**
 * One rounding rule for the deposit, everywhere: the grand total is rounded to the cent first,
 * the deposit is pct of that, to the cent, and the rest is what remains.
 * QT-5981: $2,901.92696 → $2,901.93 → $1,450.97 now, $1,450.96 on completion.
 * `pct` is taken as typed (`+v || 0`), as the builder's Down Payment box stores it.
 */
export function depositSplit(total: number, pct: unknown): { total: number; pct: number; deposit: number; remaining: number } {
  const t = round2(num(total));
  const p = num(pct);
  const deposit = round2((t * p) / 100);
  return { total: t, pct: p, deposit, remaining: round2(t - deposit) };
}

/** The builder's Down Payment line: "→ $1,450.97 due upfront". */
export function downPaymentDueLine(total: number, pct: unknown): string {
  return '→ ' + fmtMoney(depositSplit(total, pct).deposit) + ' due upfront';
}

/** The total a new invoice's "Due Now" is figured from: its grand total, to the cent. */
export function invoiceDueBasis(inv: { raw: { total: number } }): number {
  return round2(inv.raw.total);
}

/** A section's "<Title> Subtotal" row in the builder (`sectionTotals`; pre-tax under MONEY_RULES). */
export function sectionSubtotalPreTax(sec: Pick<QuoteSectionTotal, 'materials' | 'labor' | 'tax'>, rules: MoneyRules = MONEY_RULES): number {
  return sectionTotals(sec.materials, sec.labor, sec.tax, rules).subtotal;
}

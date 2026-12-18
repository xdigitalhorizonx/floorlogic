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
 */
import { num, round2 } from './money';

export interface MoneyRules {
  dueNowTotal: 'stored' | 'recomputed';
  woCardTax: 'linked' | 'job';
  laborZeroQty: 'zero' | 'one';
  margin: 'preTax' | 'withTax';
  sectionSubtotal: 'preTax' | 'withTax';
}

/** The fixed app (provisional until it ships). */
export const MONEY_RULES: Readonly<MoneyRules> = Object.freeze({
  dueNowTotal: 'stored',
  woCardTax: 'linked',
  laborZeroQty: 'zero',
  margin: 'preTax',
  sectionSubtotal: 'preTax',
});

/** What landmark-flooring-app 355eda6 did — for tests and quick reverts. */
export const MONEY_RULES_355EDA6: Readonly<MoneyRules> = Object.freeze({
  dueNowTotal: 'recomputed',
  woCardTax: 'job',
  laborZeroQty: 'one',
  margin: 'withTax',
  sectionSubtotal: 'withTax',
});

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

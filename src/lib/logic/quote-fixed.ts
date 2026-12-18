/**
 * The quote's money as the FIXED app shows it.
 *
 * PROVISIONAL: these are the planned results of the app's quote-money fix (2026-12-17, being made
 * in a separate session, not shipped yet). Re-check every rule here against the shipped commit;
 * each one is its own function, so a number can be swapped in one place. Only the "Quote a job"
 * module uses this file — every other module keeps the 355eda6 rules in quote-totals.ts until
 * the fix ships.
 *
 * QT-5981 under these rules: margin 61.0% · $1,714.12 (tax is not profit); "→ $1,450.97 due
 * upfront"; IN-5981 DUE NOW $1,450.97 with $1,450.96 remaining; "Materials & Labor Subtotal"
 * $2,808.26 (pre-tax) with no per-section Sales Tax row.
 */
import { fmtMoney, num, round2 } from './money';
import type { QuoteLabor, QuoteSectionTotal, QuoteTotals } from './quote-totals';

/**
 * Labor quantity: a line typed 0 bills $0. A BLANK quantity still bills as 1 — the fix only
 * named a typed 0, and blank-means-one is how a flat-rate labor line works today
 * (355eda6: `Number(l.quantity) || 1`, so 0 billed as 1).
 */
export function fixedLaborQty(l: Pick<QuoteLabor, 'quantity'>): number {
  const q: unknown = l.quantity;
  return q === '' || q == null ? 1 : num(q);
}

/** The rule set computeQuoteTotals / approveQuote take for the fixed app. */
export const FIXED_LABOR_RULE = { laborQty: fixedLaborQty } as const;

/** A labor line's money under the fixed rule. */
export function fixedLaborLineTotal(l: Pick<QuoteLabor, 'quantity' | 'retailPrice'>): number {
  return fixedLaborQty(l) * num(l.retailPrice);
}

/** The builder's Margin row: (subtotal − cost), as a share of the subtotal — sales tax is not profit. */
export function builderMargin(t: Pick<QuoteTotals, 'margin'>): { profit: number; pct: number } {
  return t.margin;
}

/** "61.0% · $1,714.12" */
export function builderMarginText(t: Pick<QuoteTotals, 'margin'>): string {
  const m = builderMargin(t);
  return `${m.pct.toFixed(1)}% · ${fmtMoney(m.profit)}`;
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

/** A section's "<Title> Subtotal" row in the builder: materials + labor, before tax. */
export function sectionSubtotalPreTax(sec: Pick<QuoteSectionTotal, 'materials' | 'labor'>): number {
  return sec.materials + sec.labor;
}

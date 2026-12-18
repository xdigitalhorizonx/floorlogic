/**
 * The work-order page's money at 355eda6 (`renderJobDetail`, index.html L24924-24969). A work
 * order is a COST document: its Total columns and totals are what the shop pays, not what it
 * charges; the retail price stays on each row for the linked invoice.
 *
 *   materials = Σ qty × company cost;  labor = Σ company cost × laborBillQty(qty) (money-rules.ts:
 *               typed 0 costs 0 in the fixed app; 355eda6 counted it as 1)
 *   tax       = materials × the linked invoice's rate (else the quote's; 7.6% when unset;
 *               0 when tax exempt) — left unrounded, as the app does
 *   GRAND TOTAL (header, and the paper's TOTAL) = materials + labor + tax
 */
import { num } from './money';
import { laborBillQty, MONEY_RULES, woCardTaxRate, type MoneyRules } from './money-rules';

export interface WoCostLine {
  quantity?: number | string | null;
  companyCost?: number | string | null;
}

export interface WoCostTotals {
  materials: number;
  labor: number;
  subtotal: number;
  tax: number;
  total: number;
  taxRate: number;
}

/** The app's fallback rate when neither the invoice nor the quote carries one. */
export const WO_DEFAULT_TAX_RATE = 0.076;

export function woCostTotals(
  materials: readonly WoCostLine[],
  labors: readonly WoCostLine[],
  opts: { taxRate?: number | null; taxExempt?: boolean; rules?: MoneyRules } = {},
): WoCostTotals {
  const rules = opts.rules ?? MONEY_RULES;
  const mat = materials.reduce((a, m) => a + num(m.quantity) * num(m.companyCost), 0);
  const lab = labors.reduce((a, l) => a + num(l.companyCost) * laborBillQty(l.quantity, rules), 0);
  const taxRate = opts.taxExempt ? 0 : (opts.taxRate ?? WO_DEFAULT_TAX_RATE);
  const tax = mat * taxRate;
  return { materials: mat, labor: lab, subtotal: mat + lab, tax, total: mat + lab + tax, taxRate };
}

/**
 * The totals box on the work-order paper. In the fixed app it uses the header's tax (the linked
 * invoice's rate), so it shows the header's GRAND TOTAL ($1,124.85, "Tax (7.6%)"); 355eda6 read the
 * job's own, usually unset, rate ("Tax (0%)", $1,094.14). See money-rules.ts.
 */
export function woCardTotals(
  materials: readonly WoCostLine[],
  labors: readonly WoCostLine[],
  opts: { linkedRate: number; jobRate?: number | null; taxExempt?: boolean; rules?: MoneyRules },
): WoCostTotals {
  const rules = opts.rules ?? MONEY_RULES;
  return woCostTotals(materials, labors, { taxRate: woCardTaxRate(opts.linkedRate, opts.jobRate, rules), taxExempt: opts.taxExempt, rules });
}

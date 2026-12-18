/**
 * The money rules the app is being fixed on (src/lib/logic/money-rules.ts): the fixed app by
 * default, 355eda6 behind one switch each — so a number can be swapped quickly if the shipped
 * app differs.
 */
import { describe, expect, it } from 'vitest';
import {
  cents, round2, docMargin, docMarginLine, docTax, docTotal, dueNowTotal, fmtMoney, laborBillQty, MONEY_RULES, MONEY_RULES_355EDA6, PaymentTerms, sectionTotals, woCardTaxRate, woCardTotals, woCostTotals,
  type MoneyRules,
} from '../../src/lib/logic';

const with_ = (over: Partial<MoneyRules>): MoneyRules => ({ ...MONEY_RULES, ...over });

describe('the switches', () => {
  it('default to the fixed app; 355eda6 is the other side of every one', () => {
    expect(MONEY_RULES).toEqual({ dueNowTotal: 'stored', woCardTax: 'linked', laborZeroQty: 'zero', margin: 'preTax', sectionSubtotal: 'preTax', rounding: 'cents' });
    expect(MONEY_RULES_355EDA6).toEqual({ dueNowTotal: 'recomputed', woCardTax: 'job', laborZeroQty: 'one', margin: 'withTax', sectionSubtotal: 'withTax', rounding: 'round2' });
    expect(Object.isFrozen(MONEY_RULES)).toBe(true);
  });
});

describe('due now: one rounding rule', () => {
  const stored = 2808.26 + 93.67; // 2901.9300000000003, as saved
  const recomputed = 2808.26 + 1232.46 * 0.076; // 2901.92696, the lines re-added
  const inv = { paymentTerms: '50% Deposit / 50% on Completion', downPaymentPct: 50, createdAt: '2026-12-17', payments: [] };
  it('fixed: $1,450.97 everywhere, "remaining $1,450.96"', () => {
    const d = PaymentTerms.forInvoice({ ...inv, total: stored }, undefined, { total: dueNowTotal(stored, recomputed) });
    expect(d.dueNow).toBe(1450.97);
    expect(PaymentTerms.note(d, fmtMoney)).toBe('50% deposit — remaining $1,450.96 due upon completion');
  });
  it('355eda6: the screens asked $1,450.96, "remaining $1,450.97"', () => {
    const d = PaymentTerms.forInvoice({ ...inv, total: stored }, undefined, { total: dueNowTotal(stored, recomputed, MONEY_RULES_355EDA6) });
    expect(d.dueNow).toBe(1450.96);
    expect(PaymentTerms.note(d, fmtMoney)).toBe('50% deposit — remaining $1,450.97 due upon completion');
  });
});

describe('labor quantity', () => {
  it('fixed: typed 0 bills $0; blank still counts 1', () => {
    expect([laborBillQty(0), laborBillQty('0'), laborBillQty(' 0 '), laborBillQty(2.5), laborBillQty('320')]).toEqual([0, 0, 0, 2.5, 320]);
    expect([laborBillQty(''), laborBillQty('  '), laborBillQty(null), laborBillQty(undefined)]).toEqual([1, 1, 1, 1]);
  });
  it('355eda6: 0 and blank both bill as 1', () => {
    expect([0, '0', '', null].map((q) => laborBillQty(q, MONEY_RULES_355EDA6))).toEqual([1, 1, 1, 1]);
    expect(laborBillQty(3, MONEY_RULES_355EDA6)).toBe(3);
  });
  it('flows into the work order cost', () => {
    expect(woCostTotals([], [{ quantity: 0, companyCost: 50 }]).labor).toBe(0);
    expect(woCostTotals([], [{ quantity: '', companyCost: 50 }]).labor).toBe(50);
    expect(woCostTotals([], [{ quantity: 0, companyCost: 50 }], { rules: MONEY_RULES_355EDA6 }).labor).toBe(50);
  });
});

describe('the work-order totals box', () => {
  const mats = [{ quantity: 334, companyCost: 1.21 }];
  const labs = [{ quantity: 320, companyCost: 1.5 }, { quantity: 1, companyCost: 50 }, { quantity: 320, companyCost: 0.5 }];
  it('fixed: the header\'s tax — Tax (7.6%), $1,124.85, same as the GRAND TOTAL', () => {
    expect(woCardTaxRate(0.076, null)).toBe(0.076);
    const c = woCardTotals(mats, labs, { linkedRate: 0.076, jobRate: null });
    expect(c).toEqual(woCostTotals(mats, labs, { taxRate: 0.076 }));
    expect(fmtMoney(c.total)).toBe('$1,124.85');
  });
  it('355eda6: the job\'s own unset rate — Tax (0%), $1,094.14', () => {
    expect(woCardTaxRate(0.076, null, MONEY_RULES_355EDA6)).toBe(0);
    expect(woCardTaxRate(0.076, 0.0825, MONEY_RULES_355EDA6)).toBe(0.0825);
    expect(fmtMoney(woCardTotals(mats, labs, { linkedRate: 0.076, jobRate: null, rules: MONEY_RULES_355EDA6 }).total)).toBe('$1,094.14');
  });
  it('tax exempt is 0% under both', () => {
    expect(woCardTotals(mats, labs, { linkedRate: 0.076, taxExempt: true }).tax).toBe(0);
  });
});

describe('quote / invoice margin', () => {
  it('fixed: tax left out — QT-5981 61.0% · $1,714.12', () => {
    const m = docMargin(2808.26, 93.67, 1094.14);
    expect(m.base).toBe(2808.26);
    expect(docMarginLine(m, fmtMoney)).toBe('61.0% · $1,714.12');
  });
  it('355eda6: on the grand total with tax — 62.3% · $1,807.79 (golden builder)', () => {
    expect(docMarginLine(docMargin(2808.26, 93.66696, 1094.14, MONEY_RULES_355EDA6), fmtMoney)).toBe('62.3% · $1,807.79');
  });
  it('nothing to sell: 0%, never a division by zero', () => {
    expect(docMargin(0, 0, 0).pct).toBe(0);
    expect(docMargin(0, 0, 25)).toMatchObject({ pct: 0, profit: -25 });
  });
});

describe('section totals', () => {
  it('fixed: pre-tax, no Sales Tax row', () => {
    expect(sectionTotals(1232.46, 1575.8, 93.67)).toEqual({ subtotal: 1232.46 + 1575.8, salesTaxRow: null });
    expect(fmtMoney(sectionTotals(1232.46, 1575.8, 93.67).subtotal)).toBe('$2,808.26');
  });
  it('355eda6: a Sales Tax row and a subtotal with tax ($2,901.93)', () => {
    const s = sectionTotals(1232.46, 1575.8, 93.67, with_({ sectionSubtotal: 'withTax' }));
    expect(s.salesTaxRow).toBe(93.67);
    expect(fmtMoney(s.subtotal)).toBe('$2,901.93');
  });
});

describe('cents(): the fixed app rounds the 15-digit form (quote-money-fixes ecb6e08)', () => {
  it('float noise cannot tip the cent', () => {
    expect([cents(2901.9300000000003), cents(1450.965), cents(-0.004), cents(''), cents(null)]).toEqual([2901.93, 1450.97, -0, 0, 0]);
    // 2.345 held as 2.3449999999999998 → 2.35 (round2: 2.34); 4.015000000000001 → 4.01 (round2: 4.02)
    expect([cents(2.3449999999999998), cents(4.015000000000001)]).toEqual([2.35, 4.01]);
    expect([round2(2.3449999999999998), round2(4.015000000000001)]).toEqual([2.34, 4.02]);
  });
  it('tax = cents(materials × rate); stored total = cents(subtotal + tax); 355eda6 kept the sum', () => {
    expect(docTax(1232.46, 0.076)).toBe(93.67);
    expect(docTotal(2808.26, 93.67)).toBe(2901.93);
    expect(docTotal(2808.26, 93.67, MONEY_RULES_355EDA6)).toBe(2901.9300000000003);
    expect(docTax(0.5, 0.01, MONEY_RULES)).toBe(0.01);
    expect(docTax(0.5, 0.01, MONEY_RULES_355EDA6)).toBe(0.01);
  });
});

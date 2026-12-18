/**
 * The app's payment-terms.js at 355eda6 (the one rule for the office app, the phone, the live
 * invoice and Stripe), as ported to src/lib/logic/payment-terms.ts. Worked examples from the
 * file's own header, the QT-5981 invoice, and what changed since the October port.
 */
import { describe, expect, it } from 'vitest';
import { PaymentTerms, computeDueNow as octoberDueNow, fmtDate, fmtMoney } from '../../src/lib/logic';

const { termRule, computeDueNow, forInvoice, adjustFor, note, dueDateFor, overdueFrom, isOverdue, dateOnly, addDays, invoiceAgeDays } = PaymentTerms;
const NOON = (day: string) => Date.parse(`${day}T20:00:00Z`); // noon in Carson City (PST)

describe('termRule', () => {
  it('reads the terms the app offers', () => {
    expect(termRule('50% Deposit / 50% on Completion')).toEqual({ kind: 'default' });
    expect(termRule('Due on Receipt')).toEqual({ kind: 'immediate' });
    expect(termRule('Cash Before Delivery')).toEqual({ kind: 'immediate' });
    expect(termRule('Net 15')).toEqual({ kind: 'net', days: 15 });
    expect(termRule('  net   45 ')).toEqual({ kind: 'net', days: 45 });
    expect(termRule('Net Upon Completion')).toEqual({ kind: 'completion' });
    expect(termRule('Net on Completion')).toEqual({ kind: 'completion' });
    expect(termRule('')).toEqual({ kind: 'default' });
    expect(termRule(null)).toEqual({ kind: 'default' });
  });
});

describe('the rule (payment-terms.js header examples)', () => {
  const row = { total: 10000, down_payment_pct: 50, payment_terms: '50% Deposit / 50% on Completion', created_at: '2026-12-17' };
  it('$10,000 at 50%: nothing paid → $5,000 · $2,000 paid → $3,000 · $5,000 paid → $0 until Final', () => {
    expect(computeDueNow({ ...row, payments: [] }).dueNow).toBe(5000);
    expect(computeDueNow({ ...row, payments: [{ amount: 2000 }] }).dueNow).toBe(3000);
    expect(computeDueNow({ ...row, payments: [{ amount: 5000 }] }).dueNow).toBe(0);
    expect(computeDueNow({ ...row, payments: [{ amount: 5000 }], final_invoice: true })).toMatchObject({ dueNow: 5000, basis: 'final', split: false });
  });
  it('a custom deposit % is honoured; unset is 50', () => {
    expect(computeDueNow({ ...row, down_payment_pct: 30 }).dueNow).toBe(3000);
    expect(computeDueNow({ ...row, down_payment_pct: 43.75 }).dueNow).toBe(4375);
    expect(computeDueNow({ ...row, down_payment_pct: null }).dueNow).toBe(5000);
  });
  it('Net Upon Completion asks $0 until Final, whatever the deposit %', () => {
    const r = { ...row, payment_terms: 'Net Upon Completion', down_payment_pct: 50 };
    expect(computeDueNow(r)).toMatchObject({ dueNow: 0, basis: 'completion', split: true });
    expect(computeDueNow({ ...r, final_invoice: true })).toMatchObject({ dueNow: 10000, basis: 'final' });
  });
  it('Net 15 asks $0 until day 15 (October asked the deposit meanwhile), then the whole balance', () => {
    const r = { ...row, payment_terms: 'Net 15' };
    expect(computeDueNow(r, NOON('2026-12-31'))).toMatchObject({ dueNow: 0, basis: 'net-pending', netDueDate: '2027-01-01', netDays: 15 });
    expect(computeDueNow(r, NOON('2027-01-01'))).toMatchObject({ dueNow: 10000, basis: 'net-due' });
    // the October port, for contrast: the deposit while pending
    expect(octoberDueNow({ ...r, payments: [] }, NOON('2026-12-31')).dueNow).toBe(5000);
  });
  it('never more than the balance, never below zero', () => {
    expect(computeDueNow({ ...row, payment_terms: 'Due on Receipt', payments: [{ amount: 9000 }] }).dueNow).toBe(1000);
    expect(computeDueNow({ ...row, payments: [{ amount: 12000 }] })).toMatchObject({ dueNow: 0, bal: -2000, split: false });
  });
});

describe('set by hand (due_now_adjust)', () => {
  const inv = { total: 2000, paymentTerms: '50% Deposit / 50% on Completion', downPaymentPct: 50, createdAt: '2026-12-17', payments: [{ amount: 975 }] };
  it('a deposit paid $25 short can be set to $0 due now; Final ignores it', () => {
    const d = forInvoice(inv);
    expect(d).toMatchObject({ dueNow: 25, termsDueNow: 25, adjust: 0 });
    const adj = adjustFor(d, 0);
    expect(adj).toBe(25);
    const set = forInvoice({ ...inv, dueNowAdjust: adj });
    expect(set).toMatchObject({ dueNow: 0, termsDueNow: 25, adjust: 25, bal: 1025 });
    expect(note(set, fmtMoney)).toBe('Deposit received — remaining $1,025.00 due upon completion');
    expect(forInvoice({ ...inv, dueNowAdjust: adj, finalInvoice: true })).toMatchObject({ dueNow: 1025, adjust: 0, basis: 'final' });
  });
  it('asking what the terms already ask stores nothing; Final and void refuse', () => {
    expect(adjustFor(forInvoice(inv), 25)).toBeNull();
    expect(adjustFor(forInvoice({ ...inv, finalInvoice: true }), 0)).toBeUndefined();
    expect(adjustFor(forInvoice({ ...inv, status: 'void' }), 0)).toBeUndefined();
  });
});

describe('notes', () => {
  const t = '50% Deposit / 50% on Completion';
  const base = { total: 1000, paymentTerms: t, downPaymentPct: 50, createdAt: '2026-12-17' };
  it('each basis says why', () => {
    expect(note(forInvoice({ ...base, payments: [] }), fmtMoney)).toBe('50% deposit — remaining $500.00 due upon completion');
    expect(note(forInvoice({ ...base, payments: [{ amount: 500 }] }), fmtMoney)).toBe('Deposit received — remaining $500.00 due upon completion');
    expect(note(forInvoice({ ...base, payments: [{ amount: 500 }], finalInvoice: true }), fmtMoney)).toBe('Final invoice — full remaining balance');
    expect(note(forInvoice({ ...base, payments: [{ amount: 1000 }] }), fmtMoney)).toBe('Paid in full');
    expect(note(forInvoice({ ...base, paymentTerms: 'Due on Receipt', payments: [] }), fmtMoney, fmtDate, 'Due on Receipt')).toBe('Due on Receipt — full balance due now');
    expect(note(forInvoice({ ...base, paymentTerms: 'Net Upon Completion', payments: [] }), fmtMoney)).toBe('$1,000.00 due upon completion');
    const pending = forInvoice({ ...base, paymentTerms: 'Net 30', payments: [] }, NOON('2026-12-20'));
    expect(note(pending, fmtMoney, fmtDate, 'Net 30')).toBe('Net 30 — $1,000.00 due Jan 16, 2027');
    const due = forInvoice({ ...base, paymentTerms: 'Net 30', payments: [] }, NOON('2027-01-16'));
    expect(note(due, fmtMoney, fmtDate, 'Net 30')).toBe('Net 30 — full balance due as of Jan 16, 2027');
    expect(note(forInvoice({ ...base, downPaymentPct: 100, payments: [] }), fmtMoney)).toBe('Balance due');
    expect(note(forInvoice({ ...base, status: 'void', payments: [] }), fmtMoney)).toBe('');
  });
});

describe('dates (Carson City calendar days)', () => {
  it('reads the store day, whatever the instant', () => {
    expect(dateOnly('2026-12-17')).toBe('2026-12-17');
    expect(dateOnly('2026-12-17T00:00:00+00:00')).toBe('2026-12-17'); // a date stored as UTC midnight is that day
    expect(dateOnly(Date.parse('2026-12-18T07:30:00Z'))).toBe('2026-12-17'); // 11:30 PM in Carson City
    expect(addDays('2026-12-17', 30)).toBe('2027-01-16');
    expect(invoiceAgeDays('2026-12-17', NOON('2026-12-26'))).toBe(9);
    expect(invoiceAgeDays(null, NOON('2026-12-26'))).toBeNull();
  });
  it('due dates and lateness', () => {
    expect(dueDateFor('Net 15', '2026-12-17')).toBe('2027-01-01');
    expect(dueDateFor('50% Deposit / 50% on Completion', '2026-12-26')).toBe('2026-12-26');
    const d = forInvoice({ total: 100, paymentTerms: 'Net 15', createdAt: '2026-12-17', payments: [] }, NOON('2027-01-02'));
    expect(overdueFrom(d, '2027-01-17')).toBe('2027-01-01');
    expect(isOverdue(d, '2027-01-17', '2027-01-02')).toBe(true);
    const dep = forInvoice({ total: 100, paymentTerms: '50% Deposit / 50% on Completion', createdAt: '2026-12-17', payments: [{ amount: 50 }] });
    expect(isOverdue(dep, '2027-01-17', '2027-02-01')).toBe(false); // deposit in: the rest is due on completion, not late
  });
});

describe('IN-5981 (golden: the app run on QT-5981)', () => {
  const inv = { total: 2901.93, paymentTerms: '50% Deposit / 50% on Completion', downPaymentPct: 50, createdAt: '2026-12-17', payments: [] as Array<{ amount: number }> };
  it('the stored total asks $1,450.97 (the card charge); the screen total $1,450.96', () => {
    const stored = forInvoice(inv, NOON('2026-12-17'));
    expect(stored.dueNow).toBe(1450.97);
    expect(note(stored, fmtMoney)).toBe('50% deposit — remaining $1,450.96 due upon completion');
    const screen = forInvoice(inv, NOON('2026-12-17'), { total: 2808.26 + 1232.46 * 0.076 });
    expect(screen.dueNow).toBe(1450.96);
    expect(note(screen, fmtMoney)).toBe('50% deposit — remaining $1,450.97 due upon completion');
  });
});

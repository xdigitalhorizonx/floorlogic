/**
 * "Get paid" — IN-5981 on the app's invoice screen (355eda6 renderInvoiceBuilder) beside the
 * customer's live invoice (q.html), as pure functions: no DOM, no clock but the demo day passed in.
 *
 * Three readings of one invoice, exactly as the app keeps them:
 *   - The OFFICE screen works the total out again from its lines with the tax unrounded
 *     (2,808.26 + 1,232.46 × 7.6% = 2,901.92696) and asks the builder's (unsaved) terms and
 *     Down Payment % — `_invDueLive` / `_ibDueFor`. 50% of it is $1,450.96.
 *   - TAKE PAYMENT passes the rounded balance (`balNow`) and works the total back as paid +
 *     balance (`_takePayDue`): 2,901.93, so its "Due now" is $1,450.97.
 *   - The CUSTOMER's page totals its own rows the same unrounded way (q.html `__invTotals`) with
 *     the SAVED terms — $1,450.96 — while Stripe charges what the server asks of the STORED total
 *     (api/public-invoice-intent.js): $1,450.97. The app's one-cent split, kept.
 * What is due comes only from ./payment-terms (forInvoice / adjustFor / note).
 *
 * Imported by direct path (it is not re-exported from ./index).
 */
import { forInvoice, adjustFor, note, round2, type Due, type TermsInvoice } from './payment-terms';
import { fmtMoney } from './money';
import { addDays, fmtDate, type ISODate } from './dates';
import { invoiceStatus, paymentCardLine, type InvoiceStatus } from './due-now';
import { docMargin, docMarginLine, dueNowTotal } from './money-rules';

// ------------------------------------------------------------------ data --

export interface IvmLine {
  kind: 'mat' | 'lab';
  name: string;
  /** Style (materials) or the labor's description. */
  desc: string;
  qty: number;
  /** The unit the customer's page prints (coverage UOM for materials). */
  uom: string;
  rate: number;
  cost: number;
  /** Unrounded qty × price, as the app keeps it. */
  amount: number;
  /** Materials: "Available: 0 Carton" under the name. */
  available?: string;
}
export interface IvmBundle { name: string; areas: string; lines: IvmLine[] }
export interface IvmRep { id: string; name: string; email: string }
export interface IvmTerm { id: string; title: string; body: string; defaultOn: boolean }
export interface IvmData {
  id: string;
  number: string;
  customer: string;
  initials: string;
  phone: string;
  email: string;
  address: string;
  site: { label: string; contact: string; address: string; address2: string };
  docName: string;
  /** The builder's rep selects; '' = — None —. */
  rep: string;
  rep2: string;
  reps: IvmRep[];
  shop: { name: string; address: string; city: string; phone: string; email: string; website: string; license: string };
  createdAt: ISODate;
  dueDate: ISODate;
  /** Unrounded section sums. */
  materials: number;
  labor: number;
  materialsCost: number;
  laborCost: number;
  taxRate: number;
  taxCounty: string;
  /** The stored total, rounded (the status and the invoices list). */
  total: number;
  /** The stored total as saved: subtotal + round2(tax) (2,901.9300000000003) — what Stripe charges from. */
  storedTotal: number;
  /** 355eda6's screen total: the lines re-added with the tax unrounded (2,901.92696). */
  recomputedTotal: number;
  terms: string;
  pct: number;
  termsOptions: string[];
  sectionTitle: string;
  bundles: IvmBundle[];
  jobNotes: string;
  tcs: IvmTerm[];
  task: { title: string; due: ISODate; owner: string };
  card: { method: string; brand: string; last4: string };
  /** Story days (deposit by card, marked Final, balance by check) — the QA script follows them. */
  days: { deposit: number; final: number; balance: number };
  checkNumber: string;
}

// ----------------------------------------------------------------- state --

export interface IvmPay { amount: number; method: string; date: ISODate; checkNumber?: string; cardBrand?: string; cardLast4?: string }
/** The builder's own values: the screen shows them at once; the live invoice gets them on 💾 Save. */
export interface IvmBuilder { terms: string; pct: number; rep: string; rep2: string; tc: boolean[] }
export interface IvmState {
  /** Days since the invoice was made (the demo clock). */
  age: number;
  b: IvmBuilder;
  saved: IvmBuilder;
  /** Version snapshots kept (the app keeps the last 3). */
  versions: number;
  /** Stored the moment they change: */
  final: boolean;
  cardOff: boolean;
  adjust: number | null;
  payments: IvmPay[];
  taskDone: boolean;
}

export const IVM_MAX_AGE = 60;

export function ivmInitialState(d: IvmData): IvmState {
  const b: IvmBuilder = { terms: d.terms, pct: d.pct, rep: d.rep, rep2: d.rep2, tc: d.tcs.map((t) => t.defaultOn) };
  return { age: 0, b, saved: { ...b, tc: [...b.tc] }, versions: 0, final: false, cardOff: false, adjust: null, payments: [], taskDone: false };
}

/** The demo clock's "today": the issue day + the invoice's age. */
export const ivmToday = (d: IvmData, s: IvmState): ISODate => addDays(d.createdAt, s.age);
/** A step of the story the demo clock follows: the deposit by card, marked Final, the balance by check. */
export type IvmStep = 'deposit' | 'final' | 'balance';
/** The clock for a step: its story day (`days`, days after the invoice was made), never back. */
export const ivmStepAge = (d: IvmData, s: IvmState, step: IvmStep): number => Math.max(s.age, Math.min(IVM_MAX_AGE, d.days[step]));
/** The payment that comes next in the story: the deposit first, then the balance. */
export const ivmPayStep = (s: IvmState): IvmStep => (s.payments.length ? 'balance' : 'deposit');
/**
 * Take Payment refuses what would take the balance below $0 (paying more than is owed), so the
 * screen never shows a negative balance. Null = fine.
 */
export function ivmOverpayRefusal(d: IvmData, s: IvmState, amount: number): string | null {
  const bal = Math.max(0, ivmBalNow(d, s));
  if (bal <= 0.005) return `${d.number} is paid in full — there is nothing left to pay.`;
  return amount > bal + 0.005 ? `That's more than the ${fmtMoney(bal)} balance.` : null;
}
/** Noon UTC on that day (the dataset's `demoNowMs`), so the maths never depends on the viewer's zone. */
export const ivmNowMs = (d: IvmData, s: IvmState): number => Date.parse(`${ivmToday(d, s)}T12:00:00Z`);
export const ivmPaid = (s: IvmState): number => round2(s.payments.reduce((a, p) => a + (Number(p.amount) || 0), 0));
/** The screen's balance (`balNow`): round2(screen total − paid). */
/**
 * The total due now is worked from on screen — money-rules.ts `dueNowTotal`: the stored total in the
 * fixed app (one rounding rule everywhere), 355eda6's recomputed total when that switch is flipped.
 */
export const ivmScreenTotal = (d: IvmData): number => dueNowTotal(d.storedTotal, d.recomputedTotal);
export const ivmBalNow = (d: IvmData, s: IvmState): number => round2(ivmScreenTotal(d) - ivmPaid(s));
/** The status `recordPayment` stores (paid ≥ total → paid, anything paid → deposit). */
export const ivmStatus = (d: IvmData, s: IvmState): InvoiceStatus => invoiceStatus(d.total, s.payments);
export const ivmStatusLabel = (st: InvoiceStatus): string => st.charAt(0).toUpperCase() + st.slice(1);
export const ivmPillClass = (st: InvoiceStatus): string => `a-pill ${st === 'paid' ? 'a-green' : st === 'deposit' ? 'a-amber' : 'a-gray'}`;
export const ivmDirty = (s: IvmState): boolean =>
  s.b.terms !== s.saved.terms || s.b.pct !== s.saved.pct || s.b.rep !== s.saved.rep || s.b.rep2 !== s.saved.rep2 || s.b.tc.some((v, i) => v !== s.saved.tc[i]);

/** The invoice as stored (its saved terms) — what the customer's page and Stripe read. */
function stored(d: IvmData, s: IvmState): TermsInvoice {
  return {
    total: d.storedTotal, payments: s.payments, downPaymentPct: s.saved.pct, finalInvoice: s.final,
    paymentTerms: s.saved.terms, createdAt: d.createdAt, dueNowAdjust: s.adjust,
  };
}

/** The office screen's due (`_invDueLive`): screen total, the builder's terms and %. */
export function ivmDue(d: IvmData, s: IvmState): Due {
  return forInvoice(stored(d, s), ivmNowMs(d, s), { total: ivmScreenTotal(d), paymentTerms: s.b.terms, downPaymentPct: s.b.pct });
}

/** Take Payment's due (`_takePayDue`): total = paid + the rounded balance passed in. */
export function ivmTakeDue(d: IvmData, s: IvmState, balance: number): Due {
  return forInvoice(stored(d, s), ivmNowMs(d, s), { total: ivmPaid(s) + (Number(balance) || 0), paymentTerms: s.b.terms, downPaymentPct: s.b.pct });
}

/** The customer's page (q.html computeDueNow on the screen total, the saved terms). */
export function ivmPhoneDue(d: IvmData, s: IvmState): Due {
  return forInvoice(stored(d, s), ivmNowMs(d, s), { total: ivmScreenTotal(d) });
}

/** What Stripe would charge: the server's rule on the stored total. */
export function ivmCharge(d: IvmData, s: IvmState): number {
  return forInvoice(stored(d, s), ivmNowMs(d, s)).dueNow;
}

/** The app's due-now line (`_invDueNote` → PaymentTerms.note), with the screen's money and dates. */
export const ivmNote = (due: Due, terms: string): string => note(due, fmtMoney, fmtDate, terms);

// ---------------------------------------------------------------- header --

export interface IvmHeadDue { cap: string; amount: string; big: boolean; tone: 'ok' | 'due' | 'none'; sub: string }

/** The header's totals button (`_ibDueBtnInner`): Due Now beside the balance, or Balance Due. */
export function ivmHeadDue(d: IvmData, s: IvmState): IvmHeadDue {
  const due = ivmDue(d, s);
  const bal = ivmBalNow(d, s);
  const amt = due.split ? due.dueNow : bal;
  return {
    cap: due.split ? 'Due Now' : 'Balance Due',
    amount: fmtMoney(amt),
    big: Math.abs(amt) >= 0.005,
    tone: bal <= 0.005 ? 'ok' : amt > 0.005 ? 'due' : 'none',
    sub: (due.split ? `balance ${fmtMoney(bal)} · ` : '') + `of ${fmtMoney(ivmScreenTotal(d))}`,
  };
}

export interface IvmBreakRow { label: string; value: string; tone?: 'mat' | 'lab' | 'ok' | 'due' | 'none' | 'margin' | 'loss'; highlight?: boolean; divider?: boolean }

/** The totals breakdown behind that button (`_totalsRowsForType('invoice')`), Margin included (money-rules.ts). */
export function ivmBreakdown(d: IvmData, s: IvmState): IvmBreakRow[] {
  const sub = d.materials + d.labor;
  const tax = d.materials * d.taxRate;
  const grand = sub + tax;
  const paid = ivmPaid(s);
  // Rounded to the cent, never below zero: paid in full reads "Balance Due $0.00", not "$-0.00".
  const bal = Math.max(0, round2(grand - paid));
  const due = ivmDue(d, s);
  // money-rules.ts `margin`: (subtotal − cost) / subtotal in the fixed app; 355eda6 added the tax.
  const margin = docMargin(sub, tax, d.materialsCost + d.laborCost);
  const rows: IvmBreakRow[] = [
    { label: '🧱 Materials', value: fmtMoney(d.materials), tone: 'mat' },
    { label: '🔨 Labor', value: fmtMoney(d.labor), tone: 'lab' },
    { label: '', value: '', divider: true },
    { label: 'Subtotal', value: fmtMoney(sub) },
    { label: `Tax (${+(d.taxRate * 100).toFixed(3)}%)`, value: fmtMoney(tax) },
    { label: '', value: '', divider: true },
    { label: 'Total', value: fmtMoney(grand), highlight: true },
    { label: 'Paid', value: fmtMoney(paid), tone: 'ok' },
  ];
  if (due.split) rows.push({ label: 'Balance', value: fmtMoney(bal) }, { label: 'Due Now', value: fmtMoney(due.dueNow), tone: due.dueNow > 0.005 ? 'due' : 'none' });
  else rows.push({ label: 'Balance Due', value: fmtMoney(bal), tone: bal > 0 ? 'due' : 'ok' });
  rows.push({ label: '', value: '', divider: true }, { label: 'Margin', value: docMarginLine(margin, fmtMoney), tone: margin.profit >= 0 ? 'margin' : 'loss' });
  return rows;
}

// ----------------------------------------------------------------- paper --

/** The Paid row: "-$1,450.97" once money is in, "$0.00" before (never "-$0.00"). */
export function paidLine(paid: number): string {
  return paid > 0.005 ? `-${fmtMoney(paid)}` : fmtMoney(0);
}

export interface IvmPaperDue { paid: string; split: boolean; bal: string; owe: boolean; dueNow: string; note: string; showAdj: boolean; adjTag: string }

/** The paper's rows under TOTAL (`_ibDueRowsHTML` + `_ibDueAdjRowHTML`). */
export function ivmPaperDue(d: IvmData, s: IvmState): IvmPaperDue {
  const due = ivmDue(d, s);
  const bal = ivmBalNow(d, s);
  return {
    paid: paidLine(ivmPaid(s)),
    split: due.split,
    bal: fmtMoney(bal),
    owe: due.split ? due.dueNow > 0.005 : bal > 0.005,
    dueNow: fmtMoney(due.dueNow),
    note: ivmNote(due, s.b.terms),
    showAdj: due.basis !== 'final' && due.basis !== 'void' && bal > 0.005,
    adjTag: due.adjust ? `Set by hand · terms ask ${fmtMoney(due.termsDueNow)}` : '',
  };
}

/** 💳 Payment Schedule: "→ $1,450.96 due upfront" — the screen total × the builder's %. */
export const ivmUpfront = (d: IvmData, s: IvmState): string => `→ ${fmtMoney(ivmScreenTotal(d) * (s.b.pct / 100))} due upfront`;

/** A T&C body as the checklist previews it (`_termBodyPreview(body, 140)`). */
export function ivmTermPreview(body: string, n = 140): string {
  const t = String(body || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

// ---------------------------------------------------------- take payment --

export interface IvmTakeView { dueNow: number; bal: number; note: string; split: boolean; amount: number }

/** Take Payment's strip and prefill (`openTakePaymentModal`): due now, else the whole balance. */
export function ivmTakeView(d: IvmData, s: IvmState): IvmTakeView {
  const bal = Math.max(0, round2(ivmBalNow(d, s)));
  const due = ivmTakeDue(d, s, bal);
  let text = ivmNote(due, s.b.terms);
  if (due.split && due.dueNow <= 0.005) {
    text += due.basis === 'net-pending' ? ' — nothing is due under the terms until then' : ' — nothing is due under the terms until the invoice is marked Final';
  }
  return { dueNow: due.dueNow, bal, note: text, split: due.split, amount: due.dueNow > 0.005 ? due.dueNow : bal };
}

// ------------------------------------------------------ amount due now --

export const DUE_NOW_EMPTY = 'Enter an amount, or Cancel.';
export const DUE_NOW_FINAL_TOAST = 'This invoice is Final, so it asks for the whole remaining balance. Untick Final Invoice to change what is due now.';

export type IvmSetDue = { error: string } | { ok: true; adjust: number | null; dueNow: number; setByHand: boolean };

/** `setInvoiceDueNow(amount)`: null/'' follows the terms again; refusals in the app's words. */
export function ivmSetDueNow(d: IvmData, s: IvmState, amount: string | number | null): IvmSetDue {
  if (s.final) return { error: 'This invoice is marked Final, so it asks for the whole remaining balance. Untick Final Invoice first to change what is due now.' };
  const due = ivmDue(d, s);
  let adj: number | null | undefined = null;
  if (amount != null && amount !== '') {
    const n = Math.round(Number(amount) * 100) / 100;
    if (!isFinite(n) || n < 0) return { error: 'Enter an amount of $0 or more.' };
    if (due.bal <= 0.005) return { error: 'Nothing is owed on this invoice.' };
    if (n > due.bal + 0.005) return { error: `That is more than the balance of ${fmtMoney(due.bal)}.` };
    adj = adjustFor(due, n);
    if (adj === undefined) return { error: 'This invoice always asks for its whole remaining balance.' };
  }
  const now = ivmDue(d, { ...s, adjust: adj });
  return { ok: true, adjust: adj, dueNow: now.dueNow, setByHand: !!now.adjust };
}

export function ivmDueNowToast(number: string, r: { dueNow: number; setByHand: boolean }): string {
  return r.setByHand
    ? `${number}: ${fmtMoney(r.dueNow)} due now — the rest is due on the final invoice`
    : `${number}: due now follows the terms again (${fmtMoney(r.dueNow)})`;
}

// ------------------------------------------------- final / card / save --

export const finalToast = (number: string, on: boolean): string => on
  ? `☑ ${number} marked as final — the live invoice now asks for the full remaining balance`
  : `${number} is no longer final — the live invoice asks for the deposit portion again`;
export const FINAL_TITLE = 'When active, the live invoice asks the customer for 100% of the remaining balance instead of just the deposit';
export const cardToast = (number: string, off: boolean): string => off
  ? `${number}: card payments are OFF — the live invoice asks the customer to contact us to pay`
  : `${number}: card payments are on — the customer can pay by card on the live invoice`;
export const cardTitle = (off: boolean): string => off
  ? 'Card payments OFF: the live invoice shows no card form and asks the customer to contact us to pay. Click to turn card payments back on.'
  : 'Card payments ON: the customer can pay by card on the live invoice. Click to turn card payments off for this invoice.';
/** 💾 Save: the builder's edits are saved and a snapshot added (the last 3 kept). */
export const savedToast = (versions: number): string => `💾 Version saved (${versions}/3)`;

// ------------------------------------------------------------ the phone --

export type IvmPhonePay =
  | { kind: 'done' }
  | { kind: 'none'; bal: string; when: string }
  | { kind: 'cardoff'; dueNow: string }
  | { kind: 'card'; dueNow: string; note: string; charge: number };

/** q.html's PAYMENT card, in its order: paid in full, nothing due, card payments off, the card form. */
export function ivmPhonePay(d: IvmData, s: IvmState): IvmPhonePay {
  const due = ivmPhoneDue(d, s);
  const bal = ivmBalNow(d, s);
  if (bal <= 0.005) return { kind: 'done' };
  if (due.dueNow < 0.5) {
    const on = due.netDueDate ? fmtDate(due.netDueDate) : '';
    return { kind: 'none', bal: fmtMoney(bal), when: due.basis === 'net-pending' && on ? `is due ${on}` : 'will be due upon completion' };
  }
  if (s.cardOff) return { kind: 'cardoff', dueNow: fmtMoney(due.dueNow) };
  return { kind: 'card', dueNow: fmtMoney(due.dueNow), note: ivmNote(due, s.saved.terms), charge: ivmCharge(d, s) };
}

export interface IvmPhoneTotals { tax: string; total: string; paid: string; split: boolean; bal: string; dueNow: string; note: string }

/** q.html's totals: Sales Tax, TOTAL, Amount Paid, then Balance + DUE NOW + note, or BALANCE DUE. */
export function ivmPhoneTotals(d: IvmData, s: IvmState): IvmPhoneTotals {
  const due = ivmPhoneDue(d, s);
  return {
    tax: fmtMoney(d.materials * d.taxRate),
    total: fmtMoney(ivmScreenTotal(d)),
    paid: paidLine(s.payments.reduce((a, p) => a + (Number(p.amount) || 0), 0)),
    split: due.split,
    bal: fmtMoney(ivmBalNow(d, s)),
    dueNow: fmtMoney(due.dueNow),
    note: ivmNote(due, s.saved.terms),
  };
}

/** The saved reps as the live invoice prints them (SALES REP / SALES REPS). */
export function ivmPhoneReps(d: IvmData, s: IvmState): { label: string; reps: IvmRep[] } {
  const pick = (id: string) => d.reps.find((r) => r.id === id);
  const one = pick(s.saved.rep);
  const two = pick(s.saved.rep2);
  const reps = [one, two].filter((r): r is IvmRep => !!r);
  return { label: one && two ? 'SALES REPS' : 'SALES REP', reps };
}

// -------------------------------------------------------------- payments --

/** The Payments card's method cell: the method, then the card or check in grey. */
export function ivmPayMethod(p: IvmPay): { method: string; card: string; check: string } {
  return { method: p.method || '—', card: paymentCardLine(p), check: p.checkNumber ? ` #${p.checkNumber}` : '' };
}

// ------------------------------------------------------------------ task --

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const dayNo = (iso: ISODate): number => Math.round(Date.parse(`${iso}T00:00:00Z`) / 864e5);

/**
 * The Invoice Tasks row's due line (`getTaskDueStatus` / `fmtTaskDue`): due at 11:59 PM on the
 * day; the demo clock reads noon. Overdue once the day has passed, "Today" on the day.
 */
export function ivmTaskDue(d: IvmData, s: IvmState): { status: 'overdue' | 'today' | 'soon' | 'later'; text: string } {
  const diff = dayNo(d.task.due) - dayNo(ivmToday(d, s));
  const m = Number(d.task.due.slice(5, 7));
  const day = Number(d.task.due.slice(8, 10));
  const when = diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : `${MONTHS[m - 1]} ${day}`;
  const label = `${when} at 11:59 PM`;
  if (diff < 0) return { status: 'overdue', text: `⚠ OVERDUE · Due ${label}` };
  // Under 24 h left is "today"; under 72 h "soon" (the clock sits at noon).
  const hours = diff * 24 + 12;
  return { status: diff === 0 ? 'today' : hours < 72 ? 'soon' : 'later', text: `Due ${label}` };
}

// ------------------------------------------------------------- the story --

/** What the customer is asked for now, in one line for screen readers. */
export function ivmPhoneText(d: IvmData, s: IvmState): string {
  const v = ivmPhonePay(d, s);
  if (v.kind === 'done') return 'The live invoice reads Paid in Full.';
  if (v.kind === 'none') return `The live invoice: no payment is due right now; the remaining balance of ${v.bal} ${v.when}.`;
  if (v.kind === 'cardoff') return `The live invoice: ${v.dueNow} is due now; card payment is off, so it asks the customer to call.`;
  return `The live invoice asks for ${v.dueNow} now — ${v.note}.`;
}

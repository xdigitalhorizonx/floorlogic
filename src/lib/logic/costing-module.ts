/**
 * The job-costing page's bookkeeping beyond job-costing.ts, ported from the app at 355eda6 for the
 * "Know the profit" module (imported by direct path — not part of the logic index):
 *
 * - Recorded Costs: totals and the PO row (`_jcRecordedTotals` L39221, `_jcRecordedRows` L39214,
 *   the PO row in renderJobCostingDetail L43675-43690), labor owed (`_jcLaborOwed` L43336).
 * - The Paid cell and a settled cost's label (`_jcPaidCell`, `_jcPaidLabel` L42800-42840).
 * - Payments to people — the installer payout window: its labor rows (`_ppLaborRows` L39354),
 *   the next check and payment numbers (`_ppNextCheckNumber` L39310, `_nextPersonPaymentNumber`
 *   L39301), recording one (`_ppCreate` L39450 + `saveTechPayment` L29730) and voiding one
 *   (`_ppVoid` L39557 + `voidPersonPayment` L29867).
 *
 * Pure: no DOM, no clock. Ids are deterministic (from the record numbers) so a run can be replayed.
 */
import { fmtMoney, round2 } from './money';
import { fmtDate, type ISODate } from './dates';
import { JOB_COST_KINDS, jobCostAmount, poTotal, nextJobCostNumber, type JobCostKind } from './job-costing';
import type { WoStatus } from './wo-stages';

// ------------------------------------------------------------------ types --

/** A job cost as the app stores it (`data.jobCosts` rows), the fields this page reads. */
export interface CmCost {
  id: string;
  number: string;
  jobNumber: string;
  kind: JobCostKind;
  description: string;
  category: string;
  vendor: string;
  contractorId: string;
  contractorName: string;
  costDate: ISODate;
  quantity: number;
  unitCost: number;
  amount: number;
  paid: boolean;
  paidDate: ISODate | null;
  method: string;
  checkNumber: string;
  /** The payment to a person that settled it (`paymentId`), if any. */
  paymentId: string | null;
  notes: string;
}

export interface CmPayLine {
  id: string;
  kind: 'labor' | 'other';
  jobNumber: string;
  costId: string | null;
  amount: number;
  description: string;
  /** The work order's stage before this payment closed it (`closedFrom`). */
  closedFrom?: WoStatus;
}

/** A payment to a person (`person_payments`): one check, `lines` says what it paid for. */
export interface CmPayment {
  id: string;
  number: string;
  personId: string;
  personName: string;
  /** "Pay to the order of", kept only when it differs from their name. */
  payee: string;
  payDate: ISODate;
  method: string;
  checkNumber: string;
  reference: string;
  amount: number;
  memo: string;
  notes: string;
  lines: CmPayLine[];
  status: 'active' | 'void';
  /** When it was voided (`voidedAt`) — the payment window's "Void since …". */
  voidedAt: ISODate | null;
  voidReason: string;
  source: 'manual' | 'jobcost';
  /** The day it was recorded (`createdAt`), as the page's clock reads. */
  createdAt: ISODate;
}

/** The one work order on the page, as the payment code needs it. */
export interface CmJob {
  number: string;
  status: WoStatus;
  paidAt: ISODate | null;
  /** The installer on the work order (`crew`). */
  crewId: string;
  /** `_techJobLaborCost`: Σ labor qty × company cost — the payout window's estimate. */
  laborQuoted: number;
}

/** What is already on file company-wide, so new numbers carry on from it. */
export interface CmRegister {
  costNumbers: readonly string[];
  checkNumbers: readonly string[];
  paymentNumbers: readonly string[];
}

export interface CmBook {
  job: CmJob;
  costs: CmCost[];
  payments: CmPayment[];
  register: CmRegister;
}

// ---------------------------------------------------------------- helpers --

/** `_ppMoney`. */
const money = (n: unknown): number => round2(Number(n) || 0);

/** `_ppIsCheck` (L39269). */
export function isCheckMethod(method: string | null | undefined): boolean {
  return /check/i.test(String(method || ''));
}

/** `PP_METHODS` (L39272): the ways a person can be paid, in the pay box's order. */
export const PAY_METHODS = ['Check', 'Cash', 'Venmo', 'Zelle', 'ACH / Bank Transfer', 'Credit Card', 'Other'] as const;

/** The hint under Check # when a number was suggested (`_tpayMethodChanged` L29667). */
export const CHECK_HINT = 'Next after the last one on file — make sure it matches the check in the printer.';

/**
 * `_ppNextCheckNumber` (L39310): one past the highest numeric check number on file — payments,
 * job costs and bill payments paid by check, voided ones included (their number is used up) —
 * or '' when there is none.
 */
export function nextCheckNumber(numbers: ReadonlyArray<string | null | undefined>): string {
  let max = 0;
  for (const v of numbers) {
    const s = String(v ?? '').trim();
    if (/^\d{1,9}$/.test(s)) max = Math.max(max, parseInt(s, 10));
  }
  return max ? String(max + 1) : '';
}

/** `_nextPersonPaymentNumber` (L39301): "PAY-0001", one past the highest on file. */
export function nextPaymentNumber(numbers: ReadonlyArray<string | null | undefined>): string {
  const max = Math.max(0, ...numbers.map((n) => {
    const m = /^PAY-?0*(\d+)/i.exec(String(n || ''));
    return m ? parseInt(m[1]!, 10) || 0 : 0;
  }));
  return 'PAY-' + String(max + 1).padStart(4, '0');
}

/** Every check number on file for this book: the register, payments (void too) and job costs. */
export function checkNumbersOnFile(book: CmBook): string[] {
  return [
    ...book.register.checkNumbers,
    ...book.payments.filter((p) => isCheckMethod(p.method)).map((p) => p.checkNumber),
    ...book.costs.filter((c) => isCheckMethod(c.method)).map((c) => c.checkNumber),
  ];
}
export const suggestedCheckNumber = (book: CmBook): string => nextCheckNumber(checkNumbersOnFile(book));
export const nextCostNumber = (book: CmBook) => nextJobCostNumber([...book.register.costNumbers, ...book.costs.map((c) => c.number)]);
const nextPayNumber = (book: CmBook) => nextPaymentNumber([...book.register.paymentNumbers, ...book.payments.map((p) => p.number)]);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function kindMeta(kind: JobCostKind) {
  return JOB_COST_KINDS.find((x) => x.key === kind) ?? JOB_COST_KINDS[JOB_COST_KINDS.length - 1]!;
}

// --------------------------------------------------------- recorded costs --

export interface CmPO {
  status?: string | null;
  totalCost?: number | null;
  freight?: number | null;
}

/**
 * `_jcRecordedTotals` (L39221): the Recorded Costs header — every job cost, plus each PO (a PO
 * with no vendor bill entered counts as not marked paid). `n` is the Actual card's "n recorded".
 */
export function recordedTotals(costs: readonly CmCost[], pos: readonly CmPO[]): { total: number; unpaid: number; n: number; pos: number } {
  const live = pos.filter((p) => p.status !== 'cancelled');
  const poT = live.reduce((s, p) => s + poTotal({ totalCost: p.totalCost ?? 0, freight: p.freight ?? 0 }), 0);
  let total = 0, unpaid = 0;
  for (const c of costs) {
    const a = jobCostAmount(c);
    total += a;
    if (!c.paid) unpaid += a;
  }
  return { total: total + poT, unpaid: unpaid + poT, n: costs.length + live.length, pos: live.length };
}

/** `_jcLaborOwed` (L43336): contractor labor recorded on the job and not paid yet. */
export function laborOwed(costs: readonly CmCost[]): number {
  return money(costs.reduce((s, c) => s + (c.kind === 'contractor' && !c.paid ? jobCostAmount(c) : 0), 0));
}

/** The line under a PO in Recorded Costs (L43681): "Received" + "Materials · 334 SqFt × $1.21 · Sand Mountain · PO WO-5981-1". */
export function poRecordedLine(p: { status?: string | null; qty?: number | null; uom?: string | null; cost?: number | null; style?: string | null; color?: string | null; poNumber?: string | null }): { status: string; detail: string } {
  const status = p.status === 'received' ? 'Received' : p.status === 'pending' ? 'Not ordered yet' : 'Ordered';
  const qty = Number(p.qty) || 0;
  const spec = [p.style, p.color].filter(Boolean).join(' · ');
  const detail = 'Materials'
    + (qty ? ` · ${qty}${p.uom ? ' ' + p.uom : ''} × ${fmtMoney(Number(p.cost) || 0)}` : '')
    + (spec ? ' · ' + spec : '')
    + (p.poNumber ? ` · PO ${p.poNumber}` : '');
  return { status, detail };
}

/** The newest first, then the higher number (`_jcRecordedRows` sort). */
export function byRecordedOrder<T extends { date: string; num: string }>(rows: T[]): T[] {
  return rows.slice().sort((a, b) => b.date.localeCompare(a.date) || b.num.localeCompare(a.num));
}

/** The paid pill on a settled cost (`_jcPaidCell`): "Check 2215", else the method. */
export function paymentPillText(p: Pick<CmPayment, 'method' | 'checkNumber'>): string {
  return isCheckMethod(p.method) ? (p.checkNumber ? 'Check ' + p.checkNumber : 'Check') : (p.method || 'Paid');
}
export function paymentPillTitle(p: Pick<CmPayment, 'amount' | 'personName' | 'lines'>): string {
  return `${fmtMoney(p.amount)} to ${p.personName}${p.lines.length > 1 ? ' covering ' + p.lines.length + ' jobs' : ''} — open the payment`;
}
/** `_jcPaidLabel`: "Check 2215 · Dec 29, 2026". */
export function paymentLabel(p: Pick<CmPayment, 'method' | 'checkNumber' | 'payDate'>): string {
  return paymentPillText(p) + (p.payDate ? ' · ' + fmtDate(p.payDate) : '');
}
/** `deleteJobCost`'s refusal for a cost a payment settled. */
export function settledDeleteRefusal(c: Pick<CmCost, 'number'>, p: Pick<CmPayment, 'method' | 'checkNumber' | 'number'>): string {
  return `${c.number || 'This cost'} was paid on ${isCheckMethod(p.method) && p.checkNumber ? 'check ' + p.checkNumber : 'payment ' + (p.number || '')} — void that payment first`;
}
/** The live payment that settled a cost (`_jcPayment`). */
export function settledBy(book: Pick<CmBook, 'payments'>, c: Pick<CmCost, 'paymentId'> | null | undefined): CmPayment | null {
  if (!c || !c.paymentId) return null;
  const p = book.payments.find((x) => x.id === c.paymentId);
  return p && p.status !== 'void' ? p : null;
}

// --------------------------------------------------- the payout window --

export interface CmLaborRow {
  jobNumber: string;
  amount: number;
  est: number | null;
  costIds: string[];
  source: 'recorded' | 'quoted';
  /** Money owed today (pre-ticked): recorded, or the job is at Ready to be Paid. */
  due: boolean;
  /** Opened from the work order's "Mark as Paid": always listed, ticked, tagged "THIS WO". */
  preselected: boolean;
  /** The row's grey line after the customer ("Cost recorded in Job Costing"). */
  note: string;
  /** Under the amount: "est. $690.00" / "recorded · est. $254.20". */
  estText: string;
}

/**
 * `_ppLaborRows` (L39354) for the person on this page's one work order: labor recorded and not
 * paid wins; else the work order's quoted labor stands in — unless it was recorded and paid, or
 * the job is Paid or Cancelled. "Mark as Paid" on the work order (`preselect`) never drops it.
 */
export function payoutLaborRows(book: CmBook, personId: string, opts: { preselect?: boolean; onlyCostIds?: readonly string[] } = {}): CmLaborRow[] {
  const j = book.job;
  const mine = book.costs.filter((c) => c.kind === 'contractor' && c.contractorId === personId);
  const unpaid = mine.filter((c) => !c.paid).sort((a, b) => a.costDate.localeCompare(b.costDate) || a.number.localeCompare(b.number));
  const rows: CmLaborRow[] = [];
  if (unpaid.length) {
    const amount = money(unpaid.reduce((s, c) => s + jobCostAmount(c), 0));
    const est = j.crewId === personId ? j.laborQuoted : null;
    rows.push({
      jobNumber: j.number, amount, est, costIds: unpaid.map((c) => c.id), source: 'recorded', due: true, preselected: !!opts.preselect,
      note: `${unpaid.length > 1 ? unpaid.length + ' costs' : 'Cost'} recorded in Job Costing`,
      estText: `recorded${est != null && Math.abs(est - amount) > 0.005 ? ' · est. ' + fmtMoney(est) : ''}`,
    });
  } else {
    const quoted = (forced: boolean) => rows.push({
      jobNumber: j.number, amount: money(j.laborQuoted), est: j.laborQuoted, costIds: [], source: 'quoted',
      due: forced || j.status === 'ready_to_be_paid', preselected: forced, note: '', estText: `est. ${fmtMoney(j.laborQuoted)}`,
    });
    if (opts.preselect) quoted(true);
    else if (j.crewId === personId && !mine.length && j.status !== 'paid' && j.status !== 'cancelled' && j.laborQuoted > 0) quoted(false);
  }
  return rows;
}

/**
 * Ticked when the window opens (`openTechPaymentModal`): opened from a cost's "Pay", just that
 * cost; from the work order's "Mark as Paid", just that work order; else whatever is due.
 */
export function payoutRowTicked(r: CmLaborRow, opts: { preselect?: boolean; onlyCostIds?: readonly string[] } = {}): boolean {
  const only = opts.onlyCostIds && opts.onlyCostIds.length ? opts.onlyCostIds : null;
  if (only) return r.costIds.some((id) => only.includes(id));
  return r.preselected || (!opts.preselect && r.due);
}

/** `_jcPaidLabel` (L42837): "Check 2215 · Dec 29, 2026" for a settled cost, else its own paid mark. */
export function costPaidLabel(book: Pick<CmBook, 'payments'>, c: CmCost): string {
  const p = settledBy(book, c);
  if (p) return paymentLabel(p);
  if (!c.paid) return '';
  return (c.method ? c.method + (c.checkNumber ? ' ' + c.checkNumber : '') : 'Paid') + (c.paidDate ? ' · ' + fmtDate(c.paidDate) : '');
}

/**
 * The work order's "💰 Mark as Paid…" (`openWOPaymentModal` L28011): labor already recorded and
 * paid for this person is not offered again at the quoted price — the confirm offers to close the
 * work order instead (`markJobPaid`). Otherwise the payout window opens with the job preselected.
 */
export function woMarkAsPaid(book: CmBook, person: { id: string; name: string }): { open: true } | { open: false; confirm: string; toast: string } {
  const done = book.costs.filter((c) => c.kind === 'contractor' && c.contractorId === person.id);
  if (done.length && done.every((c) => c.paid)) {
    const lbl = costPaidLabel(book, done[done.length - 1]!);
    return {
      open: false,
      confirm: `${person.name || 'The installer'}'s labor on ${book.job.number} is already paid${lbl ? ' (' + lbl + ')' : ''}.\n\nMark the work order Paid? It leaves the Pipeline board and moves to the Archive.`,
      toast: `Job ${book.job.number} marked as Paid`,
    };
  }
  return { open: true };
}

/** `markJobPaid` (L28010): the work order goes to Paid today, no payment recorded. */
export function markJobPaid(input: CmBook, today: ISODate): CmBook {
  const book = clone(input);
  book.job.status = 'paid';
  book.job.paidAt = today;
  return book;
}

/**
 * Add a job cost to a check already on file for the same person (`saveJobCost`'s join, L42885):
 * the cost is settled on it and the payment grows by the cost.
 */
export function joinPayment(input: CmBook, paymentId: string, costId: string, paidDate: ISODate): { book: CmBook; payment: CmPayment } | { error: string } {
  const book = clone(input);
  const p = book.payments.find((x) => x.id === paymentId);
  const c = book.costs.find((x) => x.id === costId);
  if (!p || p.status === 'void') return { error: 'That payment is no longer on file.' };
  if (!c) return { error: 'That cost is no longer on file.' };
  c.paid = true; c.paidDate = p.payDate || paidDate; c.method = p.method; c.checkNumber = p.checkNumber || ''; c.paymentId = p.id;
  p.lines.push({ id: `${p.id}-l${p.lines.length + 1}`, kind: 'labor', jobNumber: c.jobNumber, costId: c.id, amount: money(jobCostAmount(c)), description: c.description });
  p.amount = money(p.lines.reduce((s, l) => s + l.amount, 0));
  return { book, payment: p };
}

/** `saveJobCost`'s confirm when the check number typed is already on a check (L42885-42890). */
export function jobCostCheckConfirm(book: Pick<CmBook, 'payments'>, personId: string, personName: string, checkNo: string, amount: number): { join: CmPayment | null; confirm: string } | null {
  const s = String(checkNo || '').trim();
  if (!s) return null;
  const dup = book.payments.find((p) => isCheckMethod(p.method) && String(p.checkNumber || '').trim() === s);
  if (!dup) return null;
  if (dup.status !== 'void' && dup.personId === personId) {
    const n = dup.lines.length;
    return {
      join: dup,
      confirm: `Check ${s} is already on file: ${fmtMoney(dup.amount)} to ${personName || 'this person'} for ${n} job${n === 1 ? '' : 's'}.\n\nOK → add this job to that check (it becomes ${fmtMoney(money(dup.amount + amount))})\nCancel → go back`,
    };
  }
  return { join: null, confirm: `Check ${s} is already on file — ${fmtMoney(dup.amount)} to ${dup.personName || 'someone'}${dup.status === 'void' ? ' (void)' : ''}.\n\nRecord this as a separate payment under the same number anyway?` };
}

/**
 * Correct a payment's date, method, number, payee, memo or notes (`_ppUpdate` L39586) — what it
 * paid for cannot change. The costs it settled carry the same date and method, so they follow.
 */
export function updatePersonPayment(input: CmBook, id: string, patch: { date: ISODate; method: string; ref: string; payee: string; memo: string; notes: string }): { book: CmBook; payment: CmPayment } | { error: string } {
  const book = clone(input);
  const p = book.payments.find((x) => x.id === id);
  if (!p || p.status === 'void') return { error: 'That payment cannot be changed.' };
  if (patch.date) p.payDate = patch.date;
  p.method = String(patch.method);
  const isCheck = isCheckMethod(p.method);
  const ref = String(patch.ref).trim();
  p.checkNumber = isCheck ? ref : '';
  p.reference = isCheck ? '' : ref;
  p.memo = String(patch.memo).trim();
  p.payee = String(patch.payee).trim();
  p.notes = String(patch.notes).trim();
  for (const l of p.lines) {
    const c = l.costId ? book.costs.find((x) => x.id === l.costId) : null;
    if (c && c.paymentId === p.id) { c.paidDate = p.payDate; c.method = p.method; c.checkNumber = p.checkNumber || ''; }
    if (l.closedFrom && l.jobNumber === book.job.number && book.job.status === 'paid') book.job.paidAt = p.payDate;
  }
  return { book, payment: p };
}

/** `savePersonPaymentEdit`'s check-number guard (L29836), the payment itself excepted. */
export function editCheckTakenConfirm(book: Pick<CmBook, 'payments'>, id: string, method: string, ref: string): string | null {
  const s = String(ref || '').trim();
  if (!isCheckMethod(method) || !s) return null;
  const dup = book.payments.find((p) => p.id !== id && isCheckMethod(p.method) && String(p.checkNumber || '').trim() === s);
  return dup ? `Check ${s} is already on file for ${dup.personName || 'someone'} (${fmtMoney(dup.amount)}). Use the same number anyway?` : null;
}

/** `_techOwedTotal`: Est. Labor Owed — what the person's rows add up to, the opener aside. */
export function estLaborOwed(book: CmBook, personId: string): number {
  return money(payoutLaborRows(book, personId).reduce((s, r) => s + r.amount, 0));
}

export type CmPaySpecLine =
  | { kind: 'labor'; amount: number; costIds: readonly string[]; close: boolean; description?: string }
  | { kind: 'other'; amount: number; description: string };

export interface CmPaySpec {
  personId: string;
  personName: string;
  date: ISODate;
  method: string;
  ref: string;
  payee: string;
  memo: string;
  notes: string;
  source: 'manual' | 'jobcost';
  /** The page's today — the payment's `createdAt`. */
  today: ISODate;
  lines: readonly CmPaySpecLine[];
}

export interface CmPayResult {
  book: CmBook;
  payment: CmPayment;
  /** Work orders this payment closed (Ready to be Paid → Paid). */
  flipped: string[];
  /** Job costs it wrote (labor nobody had recorded yet). */
  made: string[];
  partial: Array<{ job: string; paid: number; rest: number }>;
  skipped: string[];
}

/**
 * Record a payment to a person (`_ppCreate` L39450, as `saveTechPayment` calls it). Labor with
 * costs settles them in order — a smaller amount splits the cost so the rest stays owed, a larger
 * one lands on the last; labor with none recorded is written to the job as it is paid. A labor
 * line that may close its work order (`close`) moves it to Paid when it is paid in full.
 */
export function recordPersonPayment(input: CmBook, spec: CmPaySpec): CmPayResult | { error: string } {
  const book = clone(input);
  const method = String(spec.method || '');
  const isCheck = isCheckMethod(method);
  const ref = String(spec.ref || '').trim();
  const number = nextPayNumber(book);
  const pay: CmPayment = {
    id: number.toLowerCase(), number, personId: spec.personId, personName: spec.personName,
    payee: spec.payee.trim() && spec.payee.trim() !== spec.personName ? spec.payee.trim() : '',
    payDate: spec.date, method, checkNumber: isCheck ? ref : '', reference: isCheck ? '' : ref,
    amount: 0, memo: spec.memo.trim(), notes: spec.notes.trim(), lines: [], status: 'active', voidedAt: null, voidReason: '', source: spec.source,
    createdAt: spec.today,
  };
  const out: Omit<CmPayResult, 'book' | 'payment'> = { flipped: [], made: [], partial: [], skipped: [] };
  const stamp = (c: CmCost) => { c.paid = true; c.paidDate = spec.date; c.method = method; c.checkNumber = isCheck ? ref : ''; c.paymentId = pay.id; };
  const resize = (c: CmCost, amt: number) => { c.amount = amt; c.quantity = 1; c.unitCost = amt; };
  const add = (l: Omit<CmPayLine, 'id'>): CmPayLine => {
    const line = { id: `${pay.id}-l${pay.lines.length + 1}`, ...l };
    pay.lines.push(line);
    return line;
  };
  const job = book.job;
  for (const src of spec.lines) {
    const amt = money(src.amount);
    if (!(amt > 0)) continue;
    if (src.kind === 'other') {
      add({ kind: 'other', jobNumber: '', costId: null, amount: amt, description: src.description.trim() || 'Payment' });
      continue;
    }
    let partial = false;
    let last: CmPayLine | null = null;
    const costs = src.costIds.map((id) => book.costs.find((c) => c.id === id)).filter((c): c is CmCost => !!c && !c.paid);
    // Costs were named but none is still unpaid: somebody settled them meanwhile.
    if (src.costIds.length && !costs.length) { out.skipped.push(job.number); continue; }
    if (costs.length) {
      let left = amt;
      costs.forEach((c, i) => {
        const owed = money(jobCostAmount(c));
        if (left <= 0.005) { partial = true; return; }
        if (left >= owed - 0.005) {
          const paidAmt = i === costs.length - 1 ? left : owed;
          if (Math.abs(paidAmt - owed) > 0.005) resize(c, paidAmt);
          stamp(c);
          last = add({ kind: 'labor', jobNumber: c.jobNumber || job.number, costId: c.id, amount: paidAmt, description: c.description });
          left = money(left - paidAmt);
        } else {
          // A part payment: the paid part is settled, the rest is a new cost, still owed.
          const rest = money(owed - left);
          const twinNo = nextCostNumber(book);
          const twin: CmCost = {
            ...c, id: twinNo.toLowerCase(), number: twinNo, paid: false, paidDate: null, method: '', checkNumber: '', paymentId: null,
            notes: `Still owed after a part payment on ${c.number || 'this cost'}`,
          };
          resize(twin, rest);
          resize(c, left);
          stamp(c);
          book.costs.push(twin);
          last = add({ kind: 'labor', jobNumber: c.jobNumber || job.number, costId: c.id, amount: left, description: c.description });
          out.partial.push({ job: c.jobNumber || job.number, paid: left, rest });
          partial = true;
          left = 0;
        }
      });
    } else {
      // Nothing recorded yet: the payment IS the record of what the labor cost.
      const no = nextCostNumber(book);
      const c: CmCost = {
        id: no.toLowerCase(), number: no, jobNumber: job.number, kind: 'contractor',
        description: src.description || `Labor — ${spec.personName || 'installer'}`, category: 'Labor', vendor: '',
        contractorId: spec.personId, contractorName: spec.personName, costDate: spec.date, quantity: 1, unitCost: amt, amount: amt,
        paid: false, paidDate: null, method: '', checkNumber: '', paymentId: null, notes: '',
      };
      book.costs.push(c);
      stamp(c);
      out.made.push(c.id);
      last = add({ kind: 'labor', jobNumber: job.number, costId: c.id, amount: amt, description: c.description });
    }
    const closing = last as CmPayLine | null;
    if (src.close && !partial && closing && job.status !== 'paid' && job.status !== 'cancelled') {
      closing.closedFrom = job.status;
      job.status = 'paid';
      job.paidAt = spec.date;
      out.flipped.push(job.number);
    }
  }
  if (!pay.lines.length) return { error: 'There is nothing to pay — tick a job or enter an amount.' };
  pay.amount = money(pay.lines.reduce((s, l) => s + l.amount, 0));
  book.payments.push(pay);
  return { book, payment: pay, ...out };
}

/** `saveTechPayment`'s toast (L29770). */
export function paymentRecordedToast(r: Pick<CmPayResult, 'payment' | 'flipped' | 'partial'>): string {
  const f = r.flipped.length;
  const rest = r.partial.reduce((s, x) => s + x.rest, 0);
  return `✓ Payment ${fmtMoney(r.payment.amount)} recorded`
    + (f ? ` · ${f} WO${f === 1 ? '' : 's'} marked Paid (moved to the Archive)` : '')
    + (r.partial.length ? ` · ${fmtMoney(rest)} still owed on ${r.partial.map((x) => x.job).join(', ')}` : '');
}

/** `saveJobCost`'s note after its toast when the cost went on a payment (L42955-42960). */
export function jobCostPayNote(r: { joined: false; payment: CmPayment; personName: string } | { joined: true; payment: CmPayment }): string {
  return r.joined ? ` · on check ${r.payment.checkNumber}, now ${fmtMoney(r.payment.amount)}` : ` · payment ${r.payment.number} recorded for ${r.personName}`;
}
/** `saveSupplyChecklist`'s toast (L42714). */
export function suppliesAddedToast(n: number, total: number, skipped: number): string {
  return `🔩 ${n} suppl${n === 1 ? 'y' : 'ies'} added · ${fmtMoney(round2(total))}${skipped ? ` (${skipped} skipped — no amount)` : ''}`;
}

/** `_ppCheckTaken`: another check payment already under this number (the one being edited aside). */
export function checkOnFile(book: Pick<CmBook, 'payments'>, ref: string, exceptId = ''): CmPayment | null {
  const s = String(ref || '').trim();
  if (!s) return null;
  return book.payments.find((p) => p.id !== exceptId && isCheckMethod(p.method) && String(p.checkNumber || '').trim() === s) ?? null;
}

/** `saveTechPayment`'s check-number guard (L29755): the confirm, or null when the number is free. */
export function checkTakenConfirm(book: Pick<CmBook, 'payments'>, method: string, ref: string): string | null {
  const s = String(ref || '').trim();
  if (!isCheckMethod(method) || !s) return null;
  const dup = book.payments.find((p) => isCheckMethod(p.method) && String(p.checkNumber || '').trim() === s);
  if (!dup) return null;
  return `Check ${s} is already on file — ${fmtMoney(dup.amount)} to ${dup.personName || 'someone'} on ${dup.payDate ? fmtDate(dup.payDate) : 'an unknown date'}${dup.status === 'void' ? ' (void)' : ''}.\n\nRecord this payment under the same number anyway?`;
}

/** `voidPersonPayment`'s prompt (L29873). */
export function voidPrompt(p: CmPayment): string {
  const n = p.lines.filter((l) => l.costId).length;
  return `Void payment ${p.number} — ${fmtMoney(p.amount)} to ${p.personName || 'this person'}${p.checkNumber ? ' (check ' + p.checkNumber + ')' : ''}?\n\n`
    + `${n ? `The labor on ${n} job cost${n === 1 ? '' : 's'} goes back to owed. ` : ''}A commission it cleared is queued again, and a work order it closed goes back to where it was. The payment stays on file as void.`;
}

/**
 * `_ppVoid` (L39557): the labor it settled is owed again, a work order it closed goes back to
 * where it stood, and the payment stays on file as void (its check number stays used).
 */
export function voidPersonPayment(input: CmBook, id: string, reason: string, today: ISODate | null = null): { book: CmBook; payment: CmPayment; unpaid: string[]; reopened: string[] } | { error: string } {
  const book = clone(input);
  const p = book.payments.find((x) => x.id === id);
  if (!p) return { error: 'That payment is no longer on file.' };
  if (p.status === 'void') return { error: 'That payment is already void.' };
  const unpaid: string[] = [], reopened: string[] = [];
  for (const l of p.lines) {
    if (l.costId) {
      const c = book.costs.find((x) => x.id === l.costId);
      if (c && c.paymentId === p.id) { c.paid = false; c.paidDate = null; c.method = ''; c.checkNumber = ''; c.paymentId = null; unpaid.push(c.number); }
    }
    if (l.closedFrom && l.jobNumber === book.job.number && book.job.status === 'paid') {
      book.job.status = l.closedFrom;
      book.job.paidAt = null;
      reopened.push(book.job.number);
    }
  }
  p.status = 'void';
  p.voidedAt = today;
  p.voidReason = String(reason || '').trim();
  return { book, payment: p, unpaid, reopened };
}

/** `voidPersonPayment`'s toast (L29879). */
export function paymentVoidedToast(r: { payment: CmPayment; unpaid: string[]; reopened: string[] }): string {
  return `Payment ${r.payment.number} voided`
    + (r.unpaid.length ? ` · ${r.unpaid.length} cost${r.unpaid.length === 1 ? '' : 's'} owed again` : '')
    + (r.reopened.length ? ` · ${r.reopened.join(', ')} back on the board` : '');
}

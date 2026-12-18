/**
 * What an invoice asks the customer for NOW, from its payment terms — the app's ONE copy of
 * the rule at 355eda6 (payment-terms.js, loaded by the office app, the phone screens, the
 * customer's live invoice and both Stripe endpoints). Ported line for line; the October port
 * in ./due-now.ts stays for the modules that still tell the October story.
 *
 * What changed since October:
 *   - "Net Upon Completion" is its own rule: $0 until the invoice is marked Final.
 *   - Net <n> asks $0 until day n (October asked the deposit in the meantime).
 *   - Due now can be set by hand before Final (due_now_adjust), ignored once Final.
 *   - Days are Carson City calendar days (America/Los_Angeles).
 *
 * THE RULE (owner-confirmed 2026-10-20):
 *   Marked Final Invoice                  -> 100% of the remaining balance.
 *   Due on Receipt / Cash Before Delivery -> 100% of the remaining balance.
 *   Net Upon Completion                   -> $0 until Final, then 100%.
 *   Net <n>                               -> $0 until day n, then 100%.
 *   everything else (deposit terms, custom %, blank) -> due now = max(0, total × pct − paid),
 *   pct = the invoice's Down Payment % (50 when unset).
 * Due now never exceeds the remaining balance and never goes below zero.
 */

export function round2(n: unknown): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export type TermRule = { kind: 'default' } | { kind: 'immediate' } | { kind: 'net'; days: number } | { kind: 'completion' };

export function termRule(terms: string | null | undefined): TermRule {
  const s = String(terms == null ? '' : terms).toLowerCase().replace(/\s+/g, ' ').trim();
  if (!s) return { kind: 'default' };
  if (s.indexOf('due on receipt') >= 0 || s.indexOf('cash before delivery') >= 0) return { kind: 'immediate' };
  const m = s.match(/\bnet\s*(\d+)\b/);
  if (m) return { kind: 'net', days: Math.max(0, parseInt(m[1]!, 10)) };
  // "Net Upon Completion" (or "Net on Completion"): nothing until Final.
  if (/\bnet\b/.test(s) && /\bcompletion\b/.test(s) && !/\d/.test(s)) return { kind: 'completion' };
  return { kind: 'default' };
}

// Calendar day in the store's time zone (America/Los_Angeles). A date-only value (or one stored
// as UTC midnight) is that day as written.
let calendar: Intl.DateTimeFormat | null = null;
try {
  calendar = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
} catch {
  calendar = null;
}

export function dateOnly(value: unknown): string {
  if (!value && value !== 0) return '';
  if (typeof value === 'string') {
    const day = value.match(/^(\d{4}-\d{2}-\d{2})(?:[T ]00:00:00(?:\.0+)?(?:Z|\+00(?::?00)?))?$/);
    if (day) return day[1]!;
  }
  const instant = new Date(value as string | number | Date);
  if (isNaN(instant.getTime())) return '';
  if (!calendar) return instant.toISOString().slice(0, 10);
  const parts: Record<string, string> = {};
  calendar.formatToParts(instant).forEach((p) => { parts[p.type] = p.value; });
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function dayNumber(day: string): number | null {
  const m = String(day || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? Math.round(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) / 86400000) : null;
}

export function addDays(value: unknown, days: number): string {
  const n = dayNumber(dateOnly(value));
  if (n == null) return '';
  const d = new Date((n + days) * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** Whole calendar days since the invoice was issued; null with no usable date. */
export function invoiceAgeDays(createdAt: unknown, nowMs?: number | null): number | null {
  if (!createdAt) return null;
  const from = dayNumber(dateOnly(createdAt));
  const to = dayNumber(dateOnly(nowMs == null ? Date.now() : nowMs));
  if (from == null || to == null) return null;
  return to - from;
}

/** The invoice in its database shape. `paid` may be given instead of `payments`. */
export interface TermsRow {
  total?: number | string | null;
  paid?: number | string | null;
  payments?: ReadonlyArray<{ amount?: number | string | null } | null> | null;
  down_payment_pct?: number | string | null;
  final_invoice?: boolean | null;
  payment_terms?: string | null;
  created_at?: string | null;
  due_now_adjust?: number | string | null;
}

export type DueBasis = 'final' | 'immediate' | 'completion' | 'net-due' | 'net-pending' | 'deposit' | 'void';

export interface Due {
  grand: number;
  paid: number;
  bal: number;
  pct: number;
  /** What the terms ask in total so far (rounded): the deposit, or the whole total. */
  deposit: number;
  dueNow: number;
  basis: DueBasis;
  /** What the terms alone ask now. */
  termsDueNow: number;
  /** The set-by-hand difference in force (0 = none, or the invoice is Final). */
  adjust: number;
  netDays: number | null;
  netDueDate: string;
  /** Due now is less than what is owed — screens show "Due Now" beside the balance. */
  split: boolean;
}

export function computeDueNow(row: TermsRow | null | undefined, nowMs?: number | null): Due {
  const r = row || {};
  const grand = Number(r.total) || 0;
  const paid = r.paid != null
    ? (Number(r.paid) || 0)
    : (Array.isArray(r.payments) ? r.payments : []).reduce((a: number, p) => a + (Number(p && p.amount) || 0), 0);
  const bal = round2(grand - paid);
  const pctRaw = Number(r.down_payment_pct);
  const pct = (r.down_payment_pct != null && r.down_payment_pct !== '' && isFinite(pctRaw)) ? Math.max(0, Math.min(100, pctRaw)) : 50;
  const rule = termRule(r.payment_terms);
  let target: number;
  let basis: DueBasis;
  let netDueDate = '';
  if (rule.kind === 'net' && r.created_at) netDueDate = addDays(r.created_at, rule.days);
  if (r.final_invoice) { target = grand; basis = 'final'; }
  else if (rule.kind === 'immediate') { target = grand; basis = 'immediate'; }
  else if (rule.kind === 'completion') { target = 0; basis = 'completion'; }
  else if (rule.kind === 'net') {
    const age = invoiceAgeDays(r.created_at, nowMs);
    if (age != null && age >= rule.days) { target = grand; basis = 'net-due'; }
    else { target = 0; basis = 'net-pending'; }
  }
  else { target = grand * pct / 100; basis = 'deposit'; }
  const termsDueNow = round2(Math.min(Math.max(target - paid, 0), Math.max(bal, 0)));
  let dueNow = termsDueNow;
  const adjRaw = Number(r.due_now_adjust);
  let adjust = 0;
  if (!r.final_invoice && r.due_now_adjust != null && r.due_now_adjust !== '' && isFinite(adjRaw) && Math.abs(adjRaw) >= 0.005) {
    adjust = round2(adjRaw);
    dueNow = round2(Math.min(Math.max(round2(target) - round2(paid) - adjust, 0), Math.max(bal, 0)));
  }
  return {
    grand, paid: round2(paid), bal, pct, deposit: round2(target),
    dueNow, basis, termsDueNow, adjust,
    netDays: rule.kind === 'net' ? rule.days : null,
    netDueDate,
    split: bal > 0.005 && dueNow < bal - 0.005,
  };
}

/** The day after which money due now is LATE (Net <n>: past day n; else the stored due date). */
export function overdueFrom(due: Pick<Due, 'basis' | 'netDueDate'> | null | undefined, dueDate: unknown): string {
  if (due && (due.basis === 'net-due' || due.basis === 'net-pending') && due.netDueDate) return due.netDueDate;
  return dueDate ? dateOnly(dueDate) : '';
}

/** Late = past that day (`today` a YYYY-MM-DD day) with money due now under the terms. */
export function isOverdue(due: Due | null | undefined, dueDate: unknown, today: string): boolean {
  const from = overdueFrom(due, dueDate);
  return !!from && !!today && from < today && !!due && due.dueNow > 0.005;
}

/** An invoice as the app holds it (camelCase). */
export interface TermsInvoice {
  total?: number | string | null;
  payments?: ReadonlyArray<{ amount?: number | string | null } | null> | null;
  downPaymentPct?: number | string | null;
  finalInvoice?: boolean | null;
  paymentTerms?: string | null;
  createdAt?: string | null;
  dueNowAdjust?: number | string | null;
  status?: string | null;
}

/** Unsaved builder values that replace the stored ones. */
export interface TermsOverride {
  total?: number;
  paid?: number;
  paymentTerms?: string;
  downPaymentPct?: number | string | null;
  finalInvoice?: boolean;
  createdAt?: string;
  dueNowAdjust?: number | null;
}

/** The rule for an invoice as the app holds it; a void invoice asks for nothing. */
export function forInvoice(inv: TermsInvoice | null | undefined, nowMs?: number | null, over?: TermsOverride | null): Due {
  const i = inv || {};
  const o = (over || {}) as Record<string, unknown>;
  const has = (k: keyof TermsOverride) => Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined;
  const due = computeDueNow({
    total: has('total') ? (o.total as number) : i.total,
    paid: has('paid') ? (o.paid as number) : undefined,
    payments: i.payments,
    down_payment_pct: has('downPaymentPct') ? (o.downPaymentPct as number) : i.downPaymentPct,
    final_invoice: has('finalInvoice') ? (o.finalInvoice as boolean) : i.finalInvoice,
    payment_terms: has('paymentTerms') ? (o.paymentTerms as string) : i.paymentTerms,
    created_at: has('createdAt') ? (o.createdAt as string) : i.createdAt,
    due_now_adjust: has('dueNowAdjust') ? (o.dueNowAdjust as number) : i.dueNowAdjust,
  }, nowMs);
  if (i.status === 'void') { due.dueNow = 0; due.bal = 0; due.split = false; due.basis = 'void'; due.adjust = 0; }
  return due;
}

/**
 * The due_now_adjust to store so `due` asks for `wanted` now (held between $0 and the balance).
 * null = no adjustment needed; undefined = refused (Final or void invoice).
 */
export function adjustFor(due: Due | null | undefined, wanted: unknown): number | null | undefined {
  if (!due || due.basis === 'final' || due.basis === 'void') return undefined;
  const w = round2(Math.min(Math.max(Number(wanted) || 0, 0), Math.max(due.bal, 0)));
  const adj = round2(round2(due.deposit) - round2(due.paid) - w);
  if (Math.abs(w - due.termsDueNow) < 0.005) return null;
  return Math.abs(adj) < 0.005 ? null : adj;
}

/** One plain-text line saying why "due now" is what it is (callers escape it for HTML). */
export function note(due: Due | null | undefined, money?: (n: number) => string, date?: (d: string) => string, terms?: string | null): string {
  const fm = money || ((n: number) => '$' + round2(n).toFixed(2));
  const fd = date || ((d: string) => d);
  const t = String(terms == null ? '' : terms).trim();
  if (!due || due.basis === 'void') return '';
  if (due.bal <= 0.005) return 'Paid in full';
  const netOn = due.netDueDate ? fd(due.netDueDate) : '';
  const remain = round2(due.bal - due.dueNow);
  if (due.adjust && due.basis !== 'final') {
    if (remain <= 0.005) return 'Balance due';
    const later = (due.basis === 'net-pending' || due.basis === 'net-due') && netOn ? 'due ' + netOn : 'due upon completion';
    return (due.dueNow < 0.005 && due.paid > 0.005 ? 'Deposit received — remaining ' : 'Remaining ') + fm(remain) + ' ' + later;
  }
  if (due.basis === 'final') return 'Final invoice — full remaining balance';
  if (due.basis === 'immediate') return (t || 'Due on receipt') + ' — full balance due now';
  if (due.basis === 'net-due') return (t || 'Net ' + due.netDays) + ' — full balance due' + (netOn ? ' as of ' + netOn : '');
  if (due.basis === 'completion') return fm(remain) + ' due upon completion';
  if (due.basis === 'net-pending') return (t || 'Net ' + due.netDays) + ' — ' + fm(remain) + ' due ' + (netOn || 'in ' + due.netDays + ' days');
  const when = 'due upon completion';
  if (due.dueNow < 0.005) {
    return (due.paid > 0.005 && due.pct > 0 ? 'Deposit received — remaining ' : '') + fm(remain) + ' ' + when;
  }
  if (due.pct >= 100) return 'Balance due';
  return due.pct + '% deposit' + (remain > 0.005 ? ' — remaining ' + fm(remain) + ' ' + when : '');
}

/** The due date of an invoice issued on `issued`, by its terms: Net <n> → n days later, else that day. */
export function dueDateFor(terms: string | null | undefined, issued: unknown): string {
  const day = dateOnly(issued);
  if (!day) return '';
  const rule = termRule(terms);
  return rule.kind === 'net' ? addDays(day, rule.days) : day;
}

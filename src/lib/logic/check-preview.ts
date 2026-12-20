/**
 * 👁 Preview check (the app's `_ppCheckPreview` + `_ppCheckData`): the check as check-print.js
 * lays it out, for a payment not recorded yet (the payout window), as its ✏️ Edit details would
 * leave it, or as it is on file. It only reads: nothing is recorded, saved or marked printed, and no
 * check number is taken — the number shown is the one already in the box.
 */
import { round2, fmtMoney } from './money';
import { fmtDate } from './dates';
import type { ISODate } from './dates';
import { linesThatFit, words, usDate, money, sheetParts } from './check-print';
import type { CheckPrintInput, CheckSheetParts } from './check-print';

export interface CheckLineInput {
  kind: 'labor' | 'other';
  /** The job's address (the stub's Job column). */
  label?: string;
  jobNumber?: string;
  description?: string;
  amount: number;
}
export interface CheckInput {
  number: string;
  payee: string;
  personName: string;
  amount: number;
  date: ISODate | '';
  memo: string;
  lines: readonly CheckLineInput[];
}
/** Another payment already under this check number (`_ppCheckTaken`). */
export interface CheckOnFile { amount: number; personName: string; payDate: ISODate | ''; status: string }

export interface CheckPaneModel {
  /** "What prints if it is recorded now, to scale. …" / "What prints for this payment, to scale." */
  sub: string;
  data: CheckPrintInput & { checkNumber: string; payee: string; lines: Required<CheckPrintInput>['lines'] };
  facts: { number: string; payee: string; amount: string; stub: string };
  notes: string[];
  /** What it still needs before it can be drawn ("The check cannot be drawn yet."). */
  missing: string[];
  fit: number;
  words: string;
  /** The sheets, when nothing is missing. */
  sheet: CheckSheetParts | null;
}

/** "Six hundred ninety and 00/100" — the check's legal line (LFChecks.words). */
export const amountInWords = (amount: number): string => words(amount);
/** "1,234.50" — the check's figures. */
export const checkFigure = (amount: number): string => money(Math.round(round2(amount) * 100));
/** "**690.00" */
export const checkStars = (amount: number): string => `**${checkFigure(amount)}`;
/** 2026-12-29 → 12/29/2026 */
export const checkDate = (iso: ISODate | ''): string => usDate(iso);

/** A stub line's Description (`_ppLineText`, with `_ppPlan`'s "Labor — <name>" for a new payment). */
export function stubLineText(l: CheckLineInput, personName: string): string {
  return (l.description || '').trim() || (l.kind === 'labor' ? `Labor — ${personName}` : 'Payment');
}

/** `_ckStubNote` */
export const stubNote = (n: number, fit: number): string => `${n} lines is more than the ${fit} a check stub holds — the check prints with a second page listing every job.`;

export const NO_NUMBER_NOTE = 'No check number recorded. The number is already printed on the check itself, but the stub and this app will not show it.';

/**
 * The preview for one payment. `unsaved`: not on file yet (the payout window). `onFile`: the
 * payment as it is recorded (no duplicate-number note then). `taken`: another payment under the same number.
 */
export function checkPane(c: CheckInput, o: { unsaved: boolean; onFile: boolean; taken?: CheckOnFile | null }): CheckPaneModel {
  const lines = c.lines.filter((l) => round2(l.amount) > 0).map((l) => ({
    label: l.kind === 'labor' ? (l.label || '') : '', ref: l.kind === 'labor' ? (l.jobNumber || '') : '',
    description: stubLineText(l, c.personName), amount: round2(l.amount),
  }));
  const data = { checkNumber: c.number.trim(), date: c.date, payee: c.payee.trim() || c.personName, amount: round2(c.amount), memo: c.memo.trim(), lines };
  const fit = linesThatFit();
  const missing: string[] = [];
  const notes: string[] = [];
  if (!data.payee) missing.push('Who it is made out to — fill in Pay to the order of.');
  if (!(Math.round(data.amount * 100) > 0)) missing.push('An amount above zero — tick a job or type an amount.');
  if (!data.checkNumber) notes.push(NO_NUMBER_NOTE);
  else if (!o.onFile && o.taken) {
    const d = o.taken;
    notes.push(`Check ${data.checkNumber} is already on file — ${fmtMoney(d.amount)} to ${d.personName || 'someone'}${d.payDate ? ' on ' + fmtDate(d.payDate) : ''}${d.status === 'void' ? ' (void)' : ''}. Recording it asks before using the same number again.`);
  }
  if (fit > 0 && lines.length > fit) notes.push(stubNote(lines.length, fit));
  let sheet: CheckSheetParts | null = null;
  if (!missing.length) {
    try { sheet = sheetParts([data]); } catch (e) { missing.push(String((e as Error)?.message || e)); }
  }
  const n = lines.length;
  return {
    sub: o.unsaved ? 'What prints if it is recorded now, to scale. Nothing is recorded or saved.' : 'What prints for this payment, to scale.',
    data,
    facts: { number: data.checkNumber || '—', payee: data.payee || '—', amount: fmtMoney(data.amount), stub: `${n} line${n === 1 ? '' : 's'}` },
    notes, missing, fit, words: words(data.amount), sheet,
  };
}

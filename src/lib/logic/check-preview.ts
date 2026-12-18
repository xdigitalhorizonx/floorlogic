/**
 * The payout's "👁 Preview check": what the check and its two stubs would print, read-only.
 * Nothing is recorded and no check number is used. A voucher check is the top third of a letter
 * sheet (8.5 × 3.5 in) with two matching stubs below it, one for the payee and one for the shop.
 */
import { round2 } from './money';
import type { ISODate } from './dates';

export interface CheckLineInput { kind: 'labor' | 'other'; jobNumber?: string; description?: string; amount: number }
export interface CheckInput {
  number: string;
  payee: string;
  personName: string;
  amount: number;
  date: ISODate | '';
  memo: string;
  lines: readonly CheckLineInput[];
}
export interface CheckStubLine { text: string; amount: string }
export interface CheckPreview {
  /** The strip above the check: "No. 2215", payee, "$690.00", "1 stub line". */
  strip: { number: string; payee: string; amount: string; lines: string };
  /** 12/29/2026 */
  date: string;
  /** **690.00 — the amount box, starred so nothing can be written in front. */
  stars: string;
  /** Six hundred ninety and 00/100 */
  words: string;
  memo: string;
  payee: string;
  number: string;
  stubLines: CheckStubLine[];
  stubTotal: string;
}

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function under1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${ONES[h]} hundred`);
  if (r) parts.push(r < 20 ? ONES[r]! : TENS[Math.floor(r / 10)]! + (r % 10 ? `-${ONES[r % 10]}` : ''));
  return parts.join(' ');
}

/** "Six hundred ninety and 00/100" — dollars in words, cents as a fraction (the check's legal line). */
export function amountInWords(amount: number): string {
  const cents = Math.round(round2(Math.abs(amount)) * 100);
  let dollars = Math.floor(cents / 100);
  const c = cents % 100;
  const scales = ['', 'thousand', 'million', 'billion'];
  const groups: string[] = [];
  let i = 0;
  while (dollars > 0 && i < scales.length) {
    const g = dollars % 1000;
    if (g) groups.unshift(under1000(g) + (scales[i] ? ` ${scales[i]}` : ''));
    dollars = Math.floor(dollars / 1000);
    i++;
  }
  const w = groups.join(' ') || 'zero';
  return `${w.charAt(0).toUpperCase()}${w.slice(1)} and ${String(c).padStart(2, '0')}/100`;
}

/** "1,234.50" — the check's figures (no dollar sign). */
export function checkFigure(amount: number): string {
  return round2(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** "**690.00" */
export const checkStars = (amount: number): string => `**${checkFigure(amount)}`;

/** 2026-12-29 → 12/29/2026 */
export function checkDate(iso: ISODate | ''): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${m[2]}/${m[3]}/${m[1]}` : '';
}

/** A stub's line: "WO-5981 Labor — Ruben Ortiz". */
export function stubLineText(l: CheckLineInput, personName: string): string {
  const desc = (l.description || '').trim() || (l.kind === 'labor' ? `Labor — ${personName}` : 'Payment');
  return l.kind === 'labor' && l.jobNumber ? `${l.jobNumber} ${desc}` : desc;
}

export function checkPreview(c: CheckInput): CheckPreview {
  const lines = c.lines.filter((l) => round2(l.amount) > 0);
  const payee = c.payee.trim() || c.personName;
  const n = lines.length;
  return {
    strip: { number: c.number ? `No. ${c.number}` : 'No check # yet', payee, amount: `$${checkFigure(c.amount)}`, lines: `${n} stub line${n === 1 ? '' : 's'}` },
    date: checkDate(c.date),
    stars: checkStars(c.amount),
    words: amountInWords(c.amount),
    memo: c.memo.trim(),
    payee,
    number: c.number,
    stubLines: lines.map((l) => ({ text: stubLineText(l, c.personName), amount: checkFigure(l.amount) })),
    stubTotal: checkFigure(c.amount),
  };
}

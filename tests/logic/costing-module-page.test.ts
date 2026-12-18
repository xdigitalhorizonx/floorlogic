import { describe, expect, it } from 'vitest';
import {
  jcmInitialState, jcmFinance, jcmTask, jcmSummary, renderJcmCtl, renderJcmHead, renderJcmMetrics, renderJcmBuckets, renderJcmProfit,
  renderJcmBilling, renderJcmPOs, renderJcmCostsHead, renderJcmRows, esc, type JcmState,
} from '../../src/islands/job-costing';
import { payoutLaborRows, suggestedCheckNumber, recordPersonPayment, voidPersonPayment, markJobPaid, type CmBook } from '../../src/lib/logic/costing-module';
import { costingData as d } from '../../src/data/modules/costing';
import { chain } from '../../src/data/sample-data';

/** The visible text of a rendered region (tags and icons dropped, whitespace folded). */
const text = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const page = (s: JcmState) => text([renderJcmCtl(d, s), renderJcmHead(d, s), renderJcmMetrics(d, s), renderJcmBuckets(d, s), renderJcmProfit(d, s), renderJcmBilling(d, s), renderJcmPOs(d), renderJcmCostsHead(d, s), renderJcmRows(d, s)].join(' '));
/** 💾 Record Payment from the work order's "Mark as Paid…" window, untouched. */
const pay = (book: CmBook): CmBook => {
  const row = payoutLaborRows(book, d.installer.id, { preselect: true })[0]!;
  const r = recordPersonPayment(book, {
    personId: d.installer.id, personName: d.installer.name, date: d.today, method: 'Check', ref: suggestedCheckNumber(book), payee: d.installer.name,
    memo: '', notes: '', source: 'manual', today: d.today, lines: [{ kind: 'labor', amount: row.amount, costIds: row.costIds, close: true }],
  });
  if ('error' in r) throw new Error(r.error);
  return r.book;
};

describe('Know the profit — WO-5981 Job Costing page', () => {
  const s0 = jcmInitialState(d);

  it('opens on payout day at Ready to be Paid, every figure from chain + jobFinance', () => {
    expect(d.today).toBe(chain.dates.payout);
    expect(s0.book.job.status).toBe('ready_to_be_paid');
    const t = page(s0);
    for (const p of [
      'Chuck Miller · WO-5981 · Ready to be Paid', 'Revenue $2,808.26 invoiced', 'Estimated $1,094.14 quoted cost', 'Actual $1,136.52 1 recorded',
      'Variance +$42.38 over', 'Margin 59.5% before commission', 'Profit $1,538.00 after commission', 'Sales Tax $93.67 invoiced',
      'Labor › nothing recorded yet — showing quoted $690.00 $690.00 —', 'Card processing — $42.38 —', 'Total Cost $1,094.14 $1,136.52 +$42.38',
      '− Commission · Jeff Bozos $133.74', 'Job Profit $1,538.00', 'Margin before commission 59.5% · 54.8% after',
      'Invoiced (with tax) $2,901.93', 'Collected $2,901.93', 'Outstanding $0.00', 'WO-5981-1 · Great Basin · received $404.14',
      '$404.14 total · $404.14 not marked paid · 1 PO', 'Received · Materials · 334 SqFt × $1.21 · Sand Mountain · PO WO-5981-1', 'No bill yet',
    ]) expect(t).toContain(p);
    expect(jcmTask(d, s0)).toEqual({ done: false, text: 'Try it: pay Ruben Ortiz’s $690.00 labor by check — the labor turns from quoted to actual and WO-5981 closes as Paid.' });
  });

  it('the card fee is a cost and tax is never revenue (estimate $1,094.14 → actual $1,136.52)', () => {
    const f = jcmFinance(d, s0);
    expect(f.estimate).toBeCloseTo(1094.14, 2);
    expect(f.actual).toBeCloseTo(1136.52, 2);
    expect(f.feeCost).toBeCloseTo(42.38, 2);
    expect(f.revenue).toBeCloseTo(d.invoice.subtotal, 2);
    expect(jcmSummary(f)).toBe('Actual cost $1,136.52, +$42.38 over the estimate. Margin 59.5% before commission; job profit $1,538.00.');
  });

  it('paying Ruben by check turns the labor actual and closes WO-5981 as Paid — money unchanged', () => {
    const s1: JcmState = { ...s0, book: pay(s0.book) };
    const t = page(s1);
    expect(s1.book.job.status).toBe('paid');
    for (const p of [
      'Chuck Miller · WO-5981 · Paid', 'Actual $1,136.52 2 recorded', 'Labor › contractor payments recorded $690.00 $690.00 —', 'Profit $1,538.00 after commission',
      '$1,094.14 total · $404.14 not marked paid · 1 PO', 'Labor — Ruben Ortiz', 'Check 2215', 'WO-5981 is Paid: PAY-0001 — $690.00 to Ruben Ortiz on check 2215.',
    ]) expect(t).toContain(p);
    expect(t).not.toContain('Mark Paid');
    expect(jcmTask(d, s1)).toEqual({ done: true, text: 'Done: Ruben Ortiz paid $690.00 on check 2215. WO-5981 is Paid and its labor is actual now — margin 59.5% before commission.' });
    // newest first: the Dec 29 labor sits above the Dec 18 PO
    const rows = renderJcmRows(d, s1);
    expect(rows.indexOf('Labor — Ruben Ortiz')).toBeLessThan(rows.indexOf('Great Basin'));
  });

  it('voiding the payment puts the labor back to owed and WO-5981 back on the board', () => {
    const b1 = pay(s0.book);
    const r = voidPersonPayment(b1, b1.payments[0]!.id, 'Wrong check', d.today);
    if ('error' in r) throw new Error(r.error);
    const t = page({ ...s0, book: r.book });
    expect(r.book.job.status).toBe('ready_to_be_paid');
    expect(t).toContain('$690.00 labor owed');
    expect(t).toContain('Pay');
    expect(t).toContain('Mark as Paid…');
    expect(suggestedCheckNumber(r.book)).toBe('2216');
  });

  it('header Mark Paid without a payout keeps the quoted labor', () => {
    const t = page({ ...s0, book: markJobPaid(s0.book, d.today) });
    expect(t).toContain('WO-5981 is Paid — closed without a payout, so its labor still counts at the quoted $690.00.');
    expect(t).toContain('Labor › nothing recorded yet — showing quoted');
  });

  it('the commission sign-off button follows the app (Mark ready to pay → ✓ Ready to pay)', () => {
    expect(text(renderJcmProfit(d, s0))).toContain('Not signed off for payout yet Mark ready to pay');
    expect(renderJcmProfit(d, { ...s0, signedOffAt: d.today })).toContain('aria-pressed="true"');
  });

  it('escapes what it prints', () => {
    expect(esc(`<b a="x">'&`)).toBe('&lt;b a=&quot;x&quot;&gt;&#39;&amp;');
  });
});

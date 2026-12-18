import { describe, expect, it } from 'vitest';
import {
  nextCheckNumber, nextPaymentNumber, suggestedCheckNumber, payoutLaborRows, payoutRowTicked, estLaborOwed, recordPersonPayment,
  paymentRecordedToast, voidPersonPayment, paymentVoidedToast, voidPrompt, recordedTotals, laborOwed, poRecordedLine, byRecordedOrder,
  paymentPillText, paymentLabel, costPaidLabel, woMarkAsPaid, markJobPaid, joinPayment, jobCostCheckConfirm, checkTakenConfirm,
  updatePersonPayment, editCheckTakenConfirm, settledDeleteRefusal, jobCostPayNote, suppliesAddedToast, isCheckMethod,
  type CmBook, type CmCost, type CmPayResult,
} from '../../src/lib/logic/costing-module';
import { jobFinance, jobCostingMetrics, round2 } from '../../src/lib/logic';
import { chain } from '../../src/data/sample-data';
import { costingData as d } from '../../src/data/modules/costing';

const laborQuoted = d.labors.reduce((s, l) => s + l.companyCost * (Number(l.quantity) || 1), 0);
const fresh = (): CmBook => ({
  job: { number: d.wo, status: d.status, paidAt: null, crewId: d.installer.id, laborQuoted },
  costs: d.costs.map((c) => ({ ...c })),
  payments: [],
  register: d.register,
});
const ruben = d.installer;
/** What 💾 Record Payment sends after "Mark as Paid" on WO-5981, untouched (saveTechPayment). */
const payoutSpec = (book: CmBook) => {
  const row = payoutLaborRows(book, ruben.id, { preselect: true })[0]!;
  return {
    personId: ruben.id, personName: ruben.name, date: d.today, method: 'Check', ref: suggestedCheckNumber(book), payee: ruben.name,
    memo: '', notes: '', source: 'manual' as const, today: d.today,
    lines: [{ kind: 'labor' as const, amount: row.amount, costIds: row.costIds, close: book.job.status === 'ready_to_be_paid' || row.preselected }],
  };
};
const ok = <T extends object>(r: T | { error: string }): T => {
  if ('error' in r) throw new Error(r.error);
  return r;
};
const financeOf = (book: CmBook) => jobFinance({
  materials: d.materials, labors: d.labors,
  invoices: [{ subtotal: d.invoice.subtotal, tax: d.invoice.tax, total: d.invoice.total, payments: d.invoice.payments, status: d.invoice.status }],
  pos: d.pos, costs: book.costs, reps: [d.rep],
});
const cost = (over: Partial<CmCost>): CmCost => ({
  id: 'x', number: 'JC-900', jobNumber: d.wo, kind: 'contractor', description: 'Labor — Ruben Ortiz', category: 'Labor', vendor: '', contractorId: ruben.id,
  contractorName: ruben.name, costDate: d.today, quantity: 1, unitCost: 690, amount: 690, paid: false, paidDate: null, method: '', checkNumber: '',
  paymentId: null, notes: '', ...over,
});

describe('check and payment numbers (_ppNextCheckNumber, _nextPersonPaymentNumber)', () => {
  it('suggests one past the highest numeric check, or nothing', () => {
    expect(nextCheckNumber([])).toBe('');
    expect(nextCheckNumber(['', 'ACH-7', null, '0'])).toBe('');
    expect(nextCheckNumber(['2201', '2214', 'void 3000', '2208'])).toBe('2215');
    expect(nextCheckNumber([' 99 ', '1234567890'])).toBe('100');
  });
  it('numbers payments PAY-0001 on', () => {
    expect(nextPaymentNumber([])).toBe('PAY-0001');
    expect(nextPaymentNumber(['PAY-0002', 'pay-1', 'X'])).toBe('PAY-0003');
  });
  it('the dataset alone keeps no check number, so the app would leave Check # blank', () => {
    const datasetOnly = { ...fresh(), register: { ...d.register, checkNumbers: d.register.checkNumbers.filter((n) => n !== '2214') } };
    expect(suggestedCheckNumber(datasetOnly)).toBe('');
  });
  it('with the reference run’s last check on file it suggests the payout’s check in chain', () => {
    expect(suggestedCheckNumber(fresh())).toBe(chain.jobCosts.entries[0]!.checkNumber);
  });
});

describe('the payout window for Ruben Ortiz (_ppLaborRows, openTechPaymentModal)', () => {
  it('lists WO-5981 at its quoted labor, preselected and ticked', () => {
    const rows = payoutLaborRows(fresh(), ruben.id, { preselect: true });
    expect(rows).toHaveLength(1);
    const r = rows[0]!;
    expect(r).toMatchObject({ jobNumber: 'WO-5981', amount: chain.jobCosts.laborOwed, est: 690, costIds: [], source: 'quoted', due: true, preselected: true, estText: 'est. $690.00', note: '' });
    expect(payoutRowTicked(r, { preselect: true })).toBe(true);
    expect(estLaborOwed(fresh(), ruben.id)).toBe(690);
  });
  it('drops the job once it is Paid or the labor is recorded and paid', () => {
    const paid = fresh(); paid.job.status = 'paid';
    expect(payoutLaborRows(paid, ruben.id)).toEqual([]);
    expect(payoutLaborRows(paid, ruben.id, { preselect: true })).toHaveLength(1);
    const settled = fresh(); settled.costs.push(cost({ paid: true }));
    expect(payoutLaborRows(settled, ruben.id)).toEqual([]);
    expect(payoutLaborRows(fresh(), 'ct-ins-2')).toEqual([]);
  });
  it('recorded labor wins over the quote and says so', () => {
    const b = fresh(); b.costs.push(cost({ id: 'jc-a', number: 'JC-017', amount: 700, unitCost: 700 }));
    const r = payoutLaborRows(b, ruben.id)[0]!;
    expect(r).toMatchObject({ amount: 700, est: 690, costIds: ['jc-a'], source: 'recorded', note: 'Cost recorded in Job Costing', estText: 'recorded · est. $690.00' });
    expect(payoutRowTicked(r, { onlyCostIds: ['jc-a'] })).toBe(true);
    expect(payoutRowTicked(r, { onlyCostIds: ['jc-zz'] })).toBe(false);
  });
});

describe('recording the payout (_ppCreate via saveTechPayment)', () => {
  const run = () => ok(recordPersonPayment(fresh(), payoutSpec(fresh()))) as CmPayResult;
  it('writes the labor cost chain holds, settles it on PAY-0001 and closes WO-5981', () => {
    const r = run();
    const want = chain.jobCosts.entries[0]!;
    expect(r.payment).toMatchObject({ number: want.personPayment, personName: ruben.name, payee: '', payDate: want.paidDate, method: 'Check', checkNumber: want.checkNumber, amount: want.amount, status: 'active', source: 'manual' });
    expect(r.book.costs).toHaveLength(1);
    expect(r.book.costs[0]).toMatchObject({
      number: want.number, kind: 'contractor', description: want.description, category: want.category, contractorName: want.contractorName,
      costDate: want.date, quantity: 1, unitCost: want.amount, amount: want.amount, paid: true, paidDate: want.paidDate, method: want.method, checkNumber: want.checkNumber, paymentId: r.payment.id,
    });
    expect(r.payment.lines).toEqual([expect.objectContaining({ kind: 'labor', costId: r.book.costs[0]!.id, amount: 690, closedFrom: 'ready_to_be_paid' })]);
    expect(r.book.job).toMatchObject({ status: 'paid', paidAt: chain.dates.payout });
    expect(r.flipped).toEqual(['WO-5981']);
    expect(paymentRecordedToast(r)).toBe('✓ Payment $690.00 recorded · 1 WO marked Paid (moved to the Archive)');
  });
  it('leaves the figures where chain has them: +$42.38 over (the card fee), $1,538.00 profit', () => {
    const before = financeOf(fresh());
    const after = financeOf(run().book);
    for (const f of [before, after]) {
      expect(round2(f.estimate)).toBe(1094.14);
      expect(round2(f.actual)).toBe(1136.52);
      expect(round2(f.variance)).toBe(42.38);
      expect(round2(f.feeCost)).toBe(chain.jobCosts.depositFee);
      expect(round2(f.commission)).toBe(133.74);
      expect(round2(f.profit)).toBe(1538);
      expect(f.margin.toFixed(1)).toBe('59.5');
    }
    expect(before.laborActual).toBe(false);
    expect(after.laborActual).toBe(true);
    expect(round2(after.profit)).toBe(round2(chain.jobCosts.finance.profit));
    expect(round2(before.profit)).toBe(round2(chain.jobCosts.beforePayout.profit));
    // The Actual card counts the PO, then the PO and the payout.
    expect(recordedTotals(fresh().costs, d.pos).n).toBe(1);
    expect(recordedTotals(run().book.costs, d.pos).n).toBe(2);
    expect(jobCostingMetrics(after, { count: 2 }).find((m) => m.label === 'Actual')!.note).toBe('2 recorded');
  });
  it('a smaller amount splits the cost so the rest stays owed and the job stays open', () => {
    const b = fresh(); b.costs.push(cost({ id: 'jc-a', number: 'JC-017' }));
    const r = ok(recordPersonPayment(b, { ...payoutSpec(b), lines: [{ kind: 'labor', amount: 500, costIds: ['jc-a'], close: true }] })) as CmPayResult;
    expect(r.partial).toEqual([{ job: 'WO-5981', paid: 500, rest: 190 }]);
    expect(r.flipped).toEqual([]);
    expect(r.book.job.status).toBe('ready_to_be_paid');
    const twin = r.book.costs.find((c) => c.number === 'JC-018')!;
    expect(twin).toMatchObject({ amount: 190, paid: false, notes: 'Still owed after a part payment on JC-017' });
    expect(laborOwed(r.book.costs)).toBe(190);
    expect(paymentRecordedToast(r)).toBe('✓ Payment $500.00 recorded · $190.00 still owed on WO-5981');
  });
  it('more than recorded lands on the last cost; nothing ticked pays a general amount; nothing at all is refused', () => {
    const b = fresh(); b.costs.push(cost({ id: 'jc-a', number: 'JC-017' }));
    const r = ok(recordPersonPayment(b, { ...payoutSpec(b), lines: [{ kind: 'labor', amount: 720, costIds: ['jc-a'], close: true }] })) as CmPayResult;
    expect(r.book.costs[0]).toMatchObject({ amount: 720, unitCost: 720, paid: true });
    const g = ok(recordPersonPayment(fresh(), { ...payoutSpec(fresh()), lines: [{ kind: 'other', amount: 50, description: 'General payment' }] })) as CmPayResult;
    expect(g.payment.lines).toEqual([expect.objectContaining({ kind: 'other', costId: null, description: 'General payment' })]);
    expect(g.book.job.status).toBe('ready_to_be_paid');
    expect(recordPersonPayment(fresh(), { ...payoutSpec(fresh()), lines: [] })).toEqual({ error: 'There is nothing to pay — tick a job or enter an amount.' });
  });
});

describe('voiding and correcting (_ppVoid, _ppUpdate)', () => {
  it('puts the labor back to owed and WO-5981 back to Ready to be Paid', () => {
    const r = ok(recordPersonPayment(fresh(), payoutSpec(fresh()))) as CmPayResult;
    expect(voidPrompt(r.payment)).toBe('Void payment PAY-0001 — $690.00 to Ruben Ortiz (check 2215)?\n\nThe labor on 1 job cost goes back to owed. A commission it cleared is queued again, and a work order it closed goes back to where it was. The payment stays on file as void.');
    const v = ok(voidPersonPayment(r.book, r.payment.id, ' wrong amount ', d.today));
    expect(v.payment).toMatchObject({ status: 'void', voidedAt: d.today, voidReason: 'wrong amount' });
    expect(v.book.job).toMatchObject({ status: 'ready_to_be_paid', paidAt: null });
    expect(v.book.costs[0]).toMatchObject({ paid: false, paidDate: null, method: '', checkNumber: '', paymentId: null });
    expect(paymentVoidedToast(v)).toBe('Payment PAY-0001 voided · 1 cost owed again · WO-5981 back on the board');
    expect(voidPersonPayment(v.book, r.payment.id, '')).toEqual({ error: 'That payment is already void.' });
    // A void check's number is used up: the next suggestion moves on, the next payment is PAY-0002.
    expect(suggestedCheckNumber(v.book)).toBe('2216');
    const again = ok(recordPersonPayment(v.book, payoutSpec(v.book))) as CmPayResult;
    expect(again.payment.number).toBe('PAY-0002');
    expect(again.payment.lines[0]!.costId).toBe(v.book.costs[0]!.id);
    expect(checkTakenConfirm(v.book, 'Check', '2215')).toBe('Check 2215 is already on file — $690.00 to Ruben Ortiz on Dec 29, 2026 (void).\n\nRecord this payment under the same number anyway?');
    expect(checkTakenConfirm(v.book, 'Zelle', '2215')).toBeNull();
  });
  it('a corrected date or number follows onto the cost it settled', () => {
    const r = ok(recordPersonPayment(fresh(), payoutSpec(fresh()))) as CmPayResult;
    const u = ok(updatePersonPayment(r.book, r.payment.id, { date: '2026-12-30', method: 'Check', ref: '2216', payee: '', memo: ' Dec install ', notes: '' }));
    expect(u.payment).toMatchObject({ payDate: '2026-12-30', checkNumber: '2216', memo: 'Dec install' });
    expect(u.book.costs[0]).toMatchObject({ paidDate: '2026-12-30', checkNumber: '2216' });
    expect(u.book.job.paidAt).toBe('2026-12-30');
    expect(editCheckTakenConfirm(u.book, r.payment.id, 'Check', '2216')).toBeNull();
  });
});

describe('the page around it', () => {
  it('the PO row reads as the app writes it', () => {
    expect(poRecordedLine(d.pos[0]!)).toEqual({ status: 'Received', detail: 'Materials · 334 SqFt × $1.21 · Sand Mountain · PO WO-5981-1' });
    expect(poRecordedLine({ status: 'ordered' }).status).toBe('Ordered');
    expect(poRecordedLine({ status: 'pending', qty: 0 })).toEqual({ status: 'Not ordered yet', detail: 'Materials' });
  });
  it('Recorded Costs counts a PO with no bill as not marked paid', () => {
    expect(recordedTotals([], d.pos)).toEqual({ total: 404.14, unpaid: 404.14, n: 1, pos: 1 });
    const r = ok(recordPersonPayment(fresh(), payoutSpec(fresh()))) as CmPayResult;
    const t = recordedTotals(r.book.costs, d.pos);
    expect(round2(t.total)).toBe(1094.14);
    expect(round2(t.unpaid)).toBe(404.14);
    expect(byRecordedOrder([{ date: '2026-12-18', num: 'JPO-1197' }, { date: '2026-12-29', num: 'JC-017' }]).map((x) => x.num)).toEqual(['JC-017', 'JPO-1197']);
  });
  it('labels a settled cost by its check', () => {
    const r = ok(recordPersonPayment(fresh(), payoutSpec(fresh()))) as CmPayResult;
    expect(paymentPillText(r.payment)).toBe('Check 2215');
    expect(paymentLabel(r.payment)).toBe('Check 2215 · Dec 29, 2026');
    expect(costPaidLabel(r.book, r.book.costs[0]!)).toBe('Check 2215 · Dec 29, 2026');
    expect(settledDeleteRefusal(r.book.costs[0]!, r.payment)).toBe('JC-017 was paid on check 2215 — void that payment first');
    expect(isCheckMethod('ACH / Bank Transfer')).toBe(false);
  });
  it('the work order’s Mark as Paid opens the payout, or offers to close a job whose labor is paid', () => {
    expect(woMarkAsPaid(fresh(), ruben)).toEqual({ open: true });
    const r = ok(recordPersonPayment(fresh(), { ...payoutSpec(fresh()), lines: [{ kind: 'labor', amount: 690, costIds: [], close: false }] })) as CmPayResult;
    expect(r.book.job.status).toBe('ready_to_be_paid');
    const gate = woMarkAsPaid(r.book, ruben);
    expect(gate).toEqual({ open: false, toast: 'Job WO-5981 marked as Paid', confirm: "Ruben Ortiz's labor on WO-5981 is already paid (Check 2215 · Dec 29, 2026).\n\nMark the work order Paid? It leaves the Pipeline board and moves to the Archive." });
    expect(markJobPaid(r.book, d.today).job).toMatchObject({ status: 'paid', paidAt: d.today });
  });
  it('Add Cost with a check number already on a check offers to add the job to it', () => {
    const r = ok(recordPersonPayment(fresh(), payoutSpec(fresh()))) as CmPayResult;
    const q = jobCostCheckConfirm(r.book, ruben.id, ruben.name, '2215', 50)!;
    expect(q.join?.id).toBe(r.payment.id);
    expect(q.confirm).toBe('Check 2215 is already on file: $690.00 to Ruben Ortiz for 1 job.\n\nOK → add this job to that check (it becomes $740.00)\nCancel → go back');
    expect(jobCostCheckConfirm(r.book, 'ct-ins-2', 'Tanner Cole', '2215', 50)!.join).toBeNull();
    const b = { ...r.book, costs: [...r.book.costs, cost({ id: 'jc-b', number: 'JC-018', amount: 50, unitCost: 50, description: 'Extra trip' })] };
    const j = ok(joinPayment(b, r.payment.id, 'jc-b', d.today));
    expect(j.payment.amount).toBe(740);
    expect(j.book.costs[1]).toMatchObject({ paid: true, checkNumber: '2215', paymentId: r.payment.id });
    expect(jobCostPayNote({ joined: true, payment: j.payment })).toBe(' · on check 2215, now $740.00');
    expect(jobCostPayNote({ joined: false, payment: r.payment, personName: ruben.name })).toBe(' · payment PAY-0001 recorded for Ruben Ortiz');
  });
  it('the supplies toast', () => {
    expect(suppliesAddedToast(2, 24.25, 1)).toBe('🔩 2 supplies added · $24.25 (1 skipped — no amount)');
    expect(suppliesAddedToast(1, 14.5, 0)).toBe('🔩 1 supply added · $14.50');
  });
});

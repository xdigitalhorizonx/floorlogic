import { describe, expect, it } from 'vitest';
import { chain } from '../../src/data/sample-data';
import { addDays, dueNowTotal, MONEY_RULES_355EDA6, PaymentTerms } from '../../src/lib/logic';
import { paidLine } from '../../src/lib/logic/invoice-module';
import { invoiceData as d } from '../../src/data/modules/invoice';
import {
  ivmInitialState, ivmHeadDue, ivmPaperDue, ivmPhonePay, ivmPhoneTotals, ivmPhoneDue, ivmTakeView, ivmSetDueNow, ivmDueNowToast,
  ivmBreakdown, ivmTermPreview, ivmTaskDue, ivmPhoneReps, ivmDirty, ivmUpfront, ivmStatus, ivmCharge, ivmDue, ivmPayMethod,
  ivmScreenTotal, finalToast, cardToast, savedToast, ivmStepAge, ivmPayStep, ivmOverpayRefusal, ivmToday, type IvmPay, type IvmState,
} from '../../src/lib/logic/invoice-module';
import { paymentAmount, fmtMoney } from '../../src/lib/logic';

const card = (amount: number, day: number): IvmPay => ({ amount, method: d.card.method, date: addDays(d.createdAt, day), cardBrand: d.card.brand, cardLast4: d.card.last4 });
const at = (s: IvmState, age: number): IvmState => ({ ...s, age });
/** The story: deposit by card Fri D+1 (what Stripe charges), Final Wed D+6, check #2318 Mon D+11. */
function story() {
  const s0 = ivmInitialState(d);
  const charge = ivmCharge(d, at(s0, d.days.deposit));
  const s1: IvmState = { ...at(s0, d.days.deposit), payments: [card(charge, d.days.deposit)] };
  const s2: IvmState = { ...at(s1, d.days.final), final: true };
  const take = ivmTakeView(d, at(s2, d.days.balance));
  const s3: IvmState = { ...at(s2, d.days.balance), payments: [...s1.payments, { amount: take.amount, method: 'Check', date: chain.dates.balance, checkNumber: d.checkNumber }] };
  return { s0, s1, s2, s3, charge, take };
}

describe('Get paid — IN-5981 data from the chain', () => {
  it('reads the invoice, people and shop off sample-data', () => {
    expect(d.number).toBe('IN-5981');
    expect(d.customer).toBe('Chuck Miller');
    expect(d.initials).toBe('CM');
    expect(d.email).toBe('chuckmiller@example.test');
    expect(d.address).toBe(chain.address);
    expect(d.reps.find((r) => r.id === d.rep)!.name).toBe('Jeff Bozos');
    expect(d.reps.map((r) => r.name)).toEqual(['Dale Whitaker', 'Jeff Bozos', 'Marisol Vega']);
    expect(d.shop).toMatchObject({ name: 'Pinyon Flooring Co.', phone: '(775) 555-0140', website: 'pinyon.test', license: 'NV #0074221' });
    expect(d.createdAt).toBe(chain.invoice.createdAt);
    expect(d.dueDate).toBe('2027-01-17');
    // the story's days: deposit Fri Dec 18, Final Wed Dec 23, Chuck's check Mon Dec 28
    expect(d.days).toEqual({ deposit: 1, final: 6, balance: 11 });
    expect(d.days).toEqual({ deposit: chain.days.deposit, final: chain.days.markedFinal, balance: chain.days.balance });
  });
  it('keeps the two bundles in the quote order, and their money', () => {
    expect(d.bundles.map((b) => `${b.name} — ${b.areas}`)).toEqual(['Materials — living room & bathroom', 'Labor — living room & bathroom']);
    expect(d.bundles[0]!.lines.map((l) => [l.name, l.desc, l.qty, l.uom, l.available])).toEqual([['Great Basin', 'Sand Mountain', 334, 'SqFt', 'Available: 0 Carton']]);
    expect(d.bundles[1]!.lines.map((l) => l.name)).toEqual(['LVP installation', 'Remove and reinstall toilet', 'Tear out and dump floating floor']);
    expect(d.materials + d.labor).toBeCloseTo(chain.invoice.raw.subtotal, 9);
    expect(ivmScreenTotal(d)).toBe(chain.invoice.screenTotal);
    expect(d.recomputedTotal).toBe(chain.invoice.recomputedTotal);
    expect(d.total).toBe(2901.93);
    expect(d.materialsCost).toBeCloseTo(404.14, 9);
    expect(d.laborCost).toBeCloseTo(690, 9);
    // exactly the app's six System List terms, in its order — no seventh
    expect(d.termsOptions).toEqual(['Due on Receipt', 'Net 15', 'Net 30', 'Net 45', 'Net 60', '50% Deposit / 50% on Completion']);
  });
});

describe('Get paid — start (unpaid, right after the convert)', () => {
  const s = ivmInitialState(d);
  it('the fixed app: header and paper ask $1,450.97 now, one rounding rule everywhere', () => {
    expect(ivmHeadDue(d, s)).toEqual({ cap: 'Due Now', amount: '$1,450.97', big: true, tone: 'due', sub: 'balance $2,901.93 · of $2,901.93' });
    expect(ivmPaperDue(d, s)).toMatchObject({ paid: '$0.00', split: true, bal: '$2,901.93', dueNow: '$1,450.97', owe: true, note: '50% deposit — remaining $1,450.96 due upon completion', showAdj: true, adjTag: '' });
    expect(ivmUpfront(d, s)).toBe('→ $1,450.97 due upfront');
    expect(ivmStatus(d, s)).toBe('unpaid');
  });
  it('the customer page computes the same due as the chain, and the card is charged the same', () => {
    expect(ivmPhoneDue(d, s)).toEqual(chain.invoice.dueNow.created.screen);
    expect(ivmPaperDue(d, s).note).toBe(chain.invoice.dueNow.created.screenNote);
    expect(ivmPhoneTotals(d, s)).toEqual({ tax: '$93.67', total: '$2,901.93', paid: '$0.00', split: true, bal: '$2,901.93', dueNow: '$1,450.97', note: '50% deposit — remaining $1,450.96 due upon completion' });
    expect(ivmPhonePay(d, s)).toEqual({ kind: 'card', dueNow: '$1,450.97', note: '50% deposit — remaining $1,450.96 due upon completion', charge: 1450.97 });
  });
  it('one switch in money-rules.ts puts back 355eda6 (the golden $1,450.96)', () => {
    const old = PaymentTerms.forInvoice({ total: d.storedTotal, payments: [], paymentTerms: d.terms, downPaymentPct: d.pct, createdAt: d.createdAt }, Date.parse(`${d.createdAt}T12:00:00Z`), { total: dueNowTotal(d.storedTotal, d.recomputedTotal, MONEY_RULES_355EDA6) });
    expect(old.dueNow).toBe(1450.96);
  });
  it('Take Payment works from the rounded balance: $1,450.97 due', () => {
    expect(ivmTakeView(d, s)).toEqual({ dueNow: 1450.97, bal: 2901.93, note: '50% deposit — remaining $1,450.96 due upon completion', split: true, amount: 1450.97 });
  });
  it('the totals breakdown carries the fixed margin: (subtotal − cost) / subtotal', () => {
    const rows = ivmBreakdown(d, s).filter((r) => !r.divider).map((r) => `${r.label}=${r.value}`);
    expect(rows).toEqual(['🧱 Materials=$1,232.46', '🔨 Labor=$1,575.80', 'Subtotal=$2,808.26', 'Tax (7.6%)=$93.67', 'Total=$2,901.93', 'Paid=$0.00', 'Balance=$2,901.93', 'Due Now=$1,450.97', 'Margin=61.0% · $1,714.12']);
  });
});

describe('Get paid — the story to Paid', () => {
  const { s1, s2, s3, charge, take } = story();
  it('the card deposit is what the server charges ($1,450.97), as in the chain', () => {
    expect(charge).toBe(chain.invoice.payments[0]!.amount);
    expect(ivmStatus(d, s1)).toBe('deposit');
    expect(ivmPhoneDue(d, s1)).toEqual(chain.invoice.dueNow.depositPaid.screen);
    expect(ivmPaperDue(d, s1).note).toBe(chain.invoice.dueNow.depositPaid.screenNote);
    expect(ivmHeadDue(d, s1)).toEqual({ cap: 'Due Now', amount: '$0.00', big: false, tone: 'none', sub: 'balance $1,450.96 · of $2,901.93' });
    expect(ivmPaperDue(d, s1)).toMatchObject({ paid: '-$1,450.97', split: true, bal: '$1,450.96', dueNow: '$0.00', owe: false, note: 'Deposit received — remaining $1,450.96 due upon completion', showAdj: true });
    expect(ivmPhonePay(d, s1)).toEqual({ kind: 'none', bal: '$1,450.96', when: 'will be due upon completion' });
    expect(ivmTakeView(d, s1)).toEqual({ dueNow: 0, bal: 1450.96, split: true, amount: 1450.96, note: 'Deposit received — remaining $1,450.96 due upon completion — nothing is due under the terms until the invoice is marked Final' });
    expect(ivmPayMethod(s1.payments[0]!)).toEqual({ method: 'Credit Card (Online)', card: 'Visa ••••4242', check: '' });
  });
  it('Final asks the whole balance everywhere', () => {
    expect(ivmPhoneDue(d, s2)).toEqual(chain.invoice.dueNow.markedFinal.screen);
    expect(ivmPhoneDue(d, s3)).toEqual(chain.invoice.dueNow.paidInFull.screen);
    expect(ivmHeadDue(d, s2)).toMatchObject({ cap: 'Balance Due', amount: '$1,450.96', tone: 'due', sub: 'of $2,901.93' });
    expect(ivmPaperDue(d, s2)).toMatchObject({ split: false, bal: '$1,450.96', owe: true, showAdj: false });
    expect(ivmPhonePay(d, s2)).toEqual({ kind: 'card', dueNow: '$1,450.96', note: 'Final invoice — full remaining balance', charge: 1450.96 });
    expect(take).toEqual({ dueNow: 1450.96, bal: 1450.96, note: 'Final invoice — full remaining balance', split: false, amount: 1450.96 });
    expect(finalToast('IN-5981', true)).toBe('☑ IN-5981 marked as final — the live invoice now asks for the full remaining balance');
  });
  it('check #2318 for the balance pays it in full', () => {
    expect(s3.payments.map((p) => p.amount)).toEqual(chain.invoice.payments.map((p) => p.amount));
    expect(ivmStatus(d, s3)).toBe('paid');
    expect(ivmHeadDue(d, s3)).toEqual({ cap: 'Balance Due', amount: '$0.00', big: false, tone: 'ok', sub: 'of $2,901.93' });
    expect(ivmPaperDue(d, s3)).toMatchObject({ paid: '-$2,901.93', split: false, bal: '$0.00', owe: false, showAdj: false });
    expect(ivmPhonePay(d, s3)).toEqual({ kind: 'done' });
    expect(ivmPayMethod(s3.payments[1]!)).toEqual({ method: 'Check', card: '', check: ' #2318' });
  });
});

describe('Get paid — card payments, terms, Save', () => {
  const s = ivmInitialState(d);
  it('card payments off: the live invoice asks the customer to contact the shop', () => {
    expect(ivmPhonePay(d, { ...s, cardOff: true })).toEqual({ kind: 'cardoff', dueNow: '$1,450.97' });
    expect(cardToast('IN-5981', true)).toBe('IN-5981: card payments are OFF — the live invoice asks the customer to contact us to pay');
  });
  it('builder terms change the screen at once; the live invoice only after 💾 Save', () => {
    const edited: IvmState = { ...s, b: { ...s.b, terms: 'Net 30' } };
    expect(ivmDirty(edited)).toBe(true);
    expect(ivmPaperDue(d, edited)).toMatchObject({ split: true, dueNow: '$0.00', note: 'Net 30 — $2,901.93 due Jan 16, 2027' });
    expect(ivmPhonePay(d, edited).kind).toBe('card');
    const saved: IvmState = { ...edited, saved: { ...edited.b, tc: [...edited.b.tc] }, versions: 1 };
    expect(ivmDirty(saved)).toBe(false);
    expect(ivmPhonePay(d, saved)).toEqual({ kind: 'none', bal: '$2,901.93', when: 'is due Jan 16, 2027' });
    expect(ivmHeadDue(d, at(saved, 30))).toMatchObject({ cap: 'Balance Due', amount: '$2,901.93' });
    expect(ivmPaperDue(d, at(saved, 30)).note).toBe('Net 30 — full balance due as of Jan 16, 2027');
    expect(ivmPhonePay(d, at(saved, 30))).toMatchObject({ kind: 'card', dueNow: '$2,901.93', charge: 2901.93 });
    expect(savedToast(1)).toBe('💾 Version saved (1/3)');
  });
  it('Due on Receipt follows the rule', () => {
    const imm: IvmState = { ...s, b: { ...s.b, terms: 'Due on Receipt' } };
    expect(ivmPaperDue(d, imm)).toMatchObject({ split: false, bal: '$2,901.93', note: 'Due on Receipt — full balance due now', showAdj: true });
  });
  it('Down Payment % moves the upfront line and the deposit', () => {
    const pct: IvmState = { ...s, b: { ...s.b, pct: 30 } };
    expect(ivmUpfront(d, pct)).toBe('→ $870.58 due upfront');
    expect(ivmPaperDue(d, pct)).toMatchObject({ dueNow: '$870.58', note: '30% deposit — remaining $2,031.35 due upon completion' });
  });
  it('the live invoice names the saved reps', () => {
    expect(ivmPhoneReps(d, s)).toEqual({ label: 'SALES REP', reps: [{ id: 'ct-rep-3', name: 'Jeff Bozos', email: 'jeff@pinyon.test' }] });
    expect(ivmPhoneReps(d, { ...s, saved: { ...s.saved, rep2: 'ct-rep-2' } }).label).toBe('SALES REPS');
  });
});

describe('Get paid — Change amount due now', () => {
  const s = ivmInitialState(d);
  it('sets due now by hand and back to the terms', () => {
    const r = ivmSetDueNow(d, s, '500');
    expect(r).toEqual({ ok: true, adjust: 950.97, dueNow: 500, setByHand: true });
    if (!('ok' in r)) throw new Error('refused');
    expect(ivmDueNowToast('IN-5981', r)).toBe('IN-5981: $500.00 due now — the rest is due on the final invoice');
    const adj: IvmState = { ...s, adjust: r.adjust };
    expect(ivmPaperDue(d, adj)).toMatchObject({ dueNow: '$500.00', adjTag: 'Set by hand · terms ask $1,450.97', note: 'Remaining $2,401.93 due upon completion' });
    expect(ivmPhonePay(d, adj)).toMatchObject({ kind: 'card', dueNow: '$500.00' });
    const back = ivmSetDueNow(d, adj, null);
    expect(back).toEqual({ ok: true, adjust: null, dueNow: 1450.97, setByHand: false });
    expect(ivmDueNowToast('IN-5981', back as { dueNow: number; setByHand: boolean })).toBe('IN-5981: due now follows the terms again ($1,450.97)');
    expect(ivmSetDueNow(d, s, '1450.97')).toMatchObject({ adjust: null, setByHand: false });
  });
  it('refuses in the app words', () => {
    expect(ivmSetDueNow(d, s, '-1')).toEqual({ error: 'Enter an amount of $0 or more.' });
    expect(ivmSetDueNow(d, s, 'abc')).toEqual({ error: 'Enter an amount of $0 or more.' });
    expect(ivmSetDueNow(d, s, '5000')).toEqual({ error: 'That is more than the balance of $2,901.93.' });
    expect(ivmSetDueNow(d, { ...s, final: true }, '10')).toEqual({ error: 'This invoice is marked Final, so it asks for the whole remaining balance. Untick Final Invoice first to change what is due now.' });
    const paid: IvmState = { ...s, payments: [{ amount: 2901.93, method: 'Cash', date: d.createdAt }] };
    expect(ivmSetDueNow(d, paid, '10')).toEqual({ error: 'Nothing is owed on this invoice.' });
    expect(ivmDue(d, paid).bal).toBeCloseTo(0, 9);
  });
});

describe('Get paid — tasks and the T&C list', () => {
  const s = ivmInitialState(d);
  it('the follow-up task falls due 30 days out at 11:59 PM', () => {
    expect(d.task).toEqual({ title: 'Follow Up on Payment — IN-5981 — Chuck Miller', due: '2027-01-16', owner: 'Jeff Bozos' });
    expect(ivmTaskDue(d, s)).toEqual({ status: 'later', text: 'Due Jan 16 at 11:59 PM' });
    expect(ivmTaskDue(d, at(s, 28))).toEqual({ status: 'soon', text: 'Due Jan 16 at 11:59 PM' });
    expect(ivmTaskDue(d, at(s, 29))).toEqual({ status: 'soon', text: 'Due Tomorrow at 11:59 PM' });
    expect(ivmTaskDue(d, at(s, 30))).toEqual({ status: 'today', text: 'Due Today at 11:59 PM' });
    expect(ivmTaskDue(d, at(s, 31))).toEqual({ status: 'overdue', text: '⚠ OVERDUE · Due Jan 16 at 11:59 PM' });
  });
  it('previews each term at 140 characters, as the golden detail shows', () => {
    expect(ivmTermPreview(d.tcs[0]!.body)).toBe('Payment is due per the terms stated above. We accept check, credit card, and ACH transfer. Please reference the invoice number on all paymen…');
    expect(ivmTermPreview(d.tcs[1]!.body)).toBe(d.tcs[1]!.body);
    expect(s.b.tc).toEqual([true, true, true, false, false]);
  });
});

describe('Get paid — Take Payment rules (rounding, overpaying, the story clock)', () => {
  it('rounds the amount first and refuses anything not above zero (0.004 is not a $0.00 payment)', () => {
    expect(paymentAmount('0.004')).toBeNull();
    expect(paymentAmount('0')).toBeNull();
    expect(paymentAmount('')).toBeNull();
    expect(paymentAmount('-5')).toBeNull();
    expect(paymentAmount('abc')).toBeNull();
    expect(paymentAmount('0.005')).toBe(0.01);
    expect(paymentAmount('1450.964')).toBe(1450.96);
  });

  it('never takes the balance below $0, and paid in full never reads $-0.00', () => {
    const { s3 } = story();
    expect(ivmStatus(d, s3)).toBe('paid');
    expect(ivmOverpayRefusal(d, s3, 0.01)).toContain('paid in full');
    const { s1 } = story();
    const bal = ivmTakeView(d, s1).bal;
    expect(ivmOverpayRefusal(d, s1, bal)).toBeNull();
    expect(ivmOverpayRefusal(d, s1, bal + 0.01)).toBe(`That's more than the ${fmtMoney(bal)} balance.`);
    expect(ivmOverpayRefusal(d, s1, 2000)).toBe(`That's more than the ${fmtMoney(bal)} balance.`);
    const rows = ivmBreakdown(d, s3);
    const due = rows.find((r) => r.label === 'Balance Due' || r.label === 'Balance')!;
    expect(due.value).toBe('$0.00');
    expect(rows.map((r) => r.value).join(' ')).not.toContain('-0.00');
    expect(fmtMoney(-1e-9)).toBe('$0.00');
    expect(fmtMoney(-0.004)).toBe('$0.00');
    expect(fmtMoney(-12.5)).toBe('$-12.50');
  });

  it('moves the clock to each payment’s story day: deposit Fri Dec 18, check #2318 Mon Dec 28', () => {
    const s0 = ivmInitialState(d);
    expect(ivmPayStep(s0)).toBe('deposit');
    expect(ivmToday(d, at(s0, ivmStepAge(d, s0, 'deposit')))).toBe(chain.dates.deposit);
    const { s1 } = story();
    expect(ivmPayStep(s1)).toBe('balance');
    expect(ivmToday(d, at(s1, ivmStepAge(d, s1, 'balance')))).toBe(chain.dates.balance);
    expect(d.checkNumber).toBe('2318');
    // Never back: a clock already past the day stays put.
    expect(ivmStepAge(d, at(s0, 20), 'deposit')).toBe(20);
  });
});

describe('Get paid — the Paid row never reads -$0.00', () => {
  it('shows $0.00 before any payment and a minus once money is in', () => {
    expect(paidLine(0)).toBe('$0.00');
    expect(paidLine(0.001)).toBe('$0.00');
    expect(paidLine(1450.97)).toBe('-$1,450.97');
  });
});

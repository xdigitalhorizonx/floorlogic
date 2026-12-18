/**
 * The Chuck Miller story (QT-5981 → WO-5981 / IN-5981 → job costing), checked against what the
 * real app (landmark-flooring-app 355eda6) did with the same quote, offline: the numbers below
 * come from that run (golden-qt5981.json — the app's own screens, toasts and stored rows).
 * The last block re-reads the committed golden values (tests/fixtures/golden-qt5981.json) and compares.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CHAIN_ADDRESS, CHAIN_REP, chain, counters, demoDate, DEMO_TODAY, installers, leads, products, reps, shop } from '../../src/data/sample-data';
import {
  cents,
  coverageUnits, docMargin, docMarginLine, dueNowTotal, fmtMoney, fmtWeekdayShort, isCardPayment, MONEY_RULES_355EDA6, PaymentTerms, sectionTotals, woCardTotals,
} from '../../src/lib/logic';

// The golden values, committed with the tests (tests/fixtures/golden-qt5981.json — see its _about).
const GOLDEN = fileURLToPath(new URL('../fixtures/golden-qt5981.json', import.meta.url));

describe('the owner\'s decisions, each in one place', () => {
  it('the street address and the rep are QT-5981\'s', () => {
    expect(CHAIN_ADDRESS).toBe('2085 East William Street, Carson City, Nevada 89701');
    expect(CHAIN_REP).toEqual({ id: 'ct-rep-3', name: 'Jeff Bozos', initials: 'JB', email: 'jeff@pinyon.test', commissionRate: 8 });
    expect(reps).toContain(CHAIN_REP);
    for (const doc of [chain.quote, chain.workOrder, chain.invoice]) {
      expect(doc.site.address).toBe(CHAIN_ADDRESS);
      expect(doc.docName).toBe(CHAIN_ADDRESS);
      expect(doc.salesRepId).toBe(CHAIN_REP.id);
    }
  });
  it('the customer: Chuck Miller, Retail, a .test email; the shop stays Pinyon', () => {
    expect(chain.lead).toMatchObject({ number: 'LD-101', name: 'Chuck Miller', type: 'Retail', phone: '(775) 123-1234', email: 'chuckmiller@example.test' });
    expect(chain.site).toMatchObject({ label: 'Residence', contact: 'Chuck Miller' });
    expect(leads.map((l) => l.number)).not.toContain('LD-101'); // not on the lead board
    expect(shop.name).toBe('Pinyon Flooring Co.');
  });
});

describe('the story clock (lead, 2026-12-17): weekdays only, no install over Christmas', () => {
  it('each step lands on the weekday the story names', () => {
    const named = Object.fromEntries(Object.entries(chain.dates).map(([k, v]) => [k, fmtWeekdayShort(v)]));
    expect(named).toEqual({
      approved: 'Thu, Dec 17', deposit: 'Fri, Dec 18', ordered: 'Fri, Dec 18', scheduled: 'Fri, Dec 18', received: 'Mon, Dec 21',
      installStart: 'Tue, Dec 22', installEnd: 'Wed, Dec 23', markedFinal: 'Wed, Dec 23', completed: 'Thu, Dec 24',
      balance: 'Mon, Dec 28', payout: 'Tue, Dec 29',
    });
    for (const d of Object.values(chain.dates)) {
      expect(new Date(`${d}T12:00:00Z`).getUTCDay() % 6).not.toBe(0); // never a Saturday or Sunday
      expect(['2026-12-25', '2026-12-26']).not.toContain(d);
    }
  });
  it('QT-5981\'s first day, in shop time: sent 9:05, viewed 11:32, approved 11:40, converted 12:05; the phone reads 12:23', () => {
    expect(chain.times).toEqual({
      sent: '2026-12-17T09:05', viewed: '2026-12-17T11:32', approved: '2026-12-17T11:40', converted: '2026-12-17T12:05', phoneClock: '2026-12-17T12:23',
    });
    const t = Object.values(chain.times);
    expect([...t].sort()).toEqual(t); // in order
    expect(t.every((x) => x.startsWith(chain.approval.date))).toBe(true);
  });
  it('the saved site the conversion makes is "Home", his primary; the quote\'s site title stays "Residence"', () => {
    expect(chain.property).toEqual({ name: 'Home', primary: true });
    expect(chain.site.label).toBe('Residence');
  });
});

describe('QT-5981 as quoted', () => {
  it('the floor is the real quote\'s Great Basin, Sand Mountain, 33.4 SqFt cartons', () => {
    expect(products.find((p) => p.matNum === 'MAT-0008')).toMatchObject({
      name: 'Great Basin', style: 'Sand Mountain', category: 'LVP', purchaseUOM: 'Carton', coverage: 33.4, companyCost: 1.21, retailPrice: 3.69,
    });
    expect(coverageUnits(334, 33.4)).toBe(10); // golden: "📦 10 Cartons = 334.00 SqFt"
  });
  it('totals (golden asIs): $1,232.46 + $1,575.80 = $2,808.26, tax $93.67, $2,901.93', () => {
    const t = chain.quote.totals;
    expect([t.materials, t.labor, t.subtotal, t.tax, t.total]).toEqual([1232.46, 1575.8, 2808.26, 93.67, 2901.93]);
    expect(t.raw.tax).toBeCloseTo(93.66696, 10);
    expect(t.raw.total).toBeCloseTo(2901.9269600000002, 10);
    expect(t.cost).toEqual({ materials: 404.14, labor: 690, total: 404.14 + 690 });
    expect(chain.quote.taxCounty).toBe('Carson City County');
    expect(chain.quote.paymentTerms).toBe('50% Deposit / 50% on Completion');
    expect(chain.quote.expirationDate).toBe('2027-01-16');
  });
  it('bundles: header rows Materials and Labor, both for the living room & bathroom', () => {
    expect(chain.quote.rows.materials.filter((m) => m.isBundle).map((m) => [m.item, m.areas])).toEqual([
      ['Materials', 'living room & bathroom'], ['Labor', 'living room & bathroom'],
    ]);
    expect(chain.quote.section.materials).toHaveLength(1);
    expect(chain.quote.section.labors.map((l) => [l.name, l.uom, l.quantity, l.retailPrice, l.companyCost])).toEqual([
      ['LVP installation', 'SqFt', 320, 3.69, 1.5],
      ['Remove and reinstall toilet', 'Each', 1, 75, 50],
      ['Tear out and dump floating floor', 'SqFt', 320, 1, 0.5],
    ]);
  });
});

describe('approval and convert (golden office.result)', () => {
  it('Chuck approves on demo today; the office creates WO-5981 and IN-5981', () => {
    expect(DEMO_TODAY).toBe('2026-12-17');
    expect(chain.approval.date).toBe('2026-12-17');
    expect(chain.approval.customerToast).toBe('Quote approved! Thank you.');
    expect(chain.approval.toast).toBe('Quote QT-5981 approved! Work Order WO-5981 & Invoice IN-5981 created.'); // ✅ is the toast's icon
    expect(chain.approval.convertDialog.title).toBe('🔨 Create the work order and invoice for QT-5981?');
    expect(chain.approval.convertDialog.body).toBe(
      'Chuck Miller approved this quote but it has no work order or invoice yet. This creates WO-5981 and IN-5981 from it, and turns the lead into a customer.',
    );
    expect(chain.numbers).toMatchObject({ lead: 'LD-101', quote: 'QT-5981', workOrder: 'WO-5981', invoice: 'IN-5981', poNumber: 'WO-5981-1' });
    expect(chain.workOrder.history[0]).toMatchObject({ status: 'order_materials', date: '2026-12-17' });
  });
  it('the invoice section is pre-tax with no Sales Tax row; margin leaves tax out (fixed app)', () => {
    expect(chain.invoice.sectionTotals).toEqual({ subtotal: 2808.26, salesTaxRow: null });
    expect(docMarginLine(chain.invoice.margin, fmtMoney)).toBe('61.0% · $1,714.12');
    // 355eda6: the section printed $2,901.93 with a Sales Tax row; margin on the grand with tax
    expect(sectionTotals(1232.46, 1575.8, 93.67, MONEY_RULES_355EDA6)).toEqual({ subtotal: 1232.46 + 1575.8 + 93.67, salesTaxRow: 93.67 });
    expect(docMarginLine(docMargin(2808.26, 93.66696, 1094.14, MONEY_RULES_355EDA6), fmtMoney)).toBe('62.3% · $1,807.79'); // golden asIs margin
  });
  it('the invoice as stored: cents(2,808.26 + 93.67) = 2,901.93 (fixed app; 355eda6 stored 2,901.9300000000003), due a month on', () => {
    const inv = chain.invoice;
    expect([inv.subtotal, inv.tax, inv.raw.total]).toEqual([2808.26, 93.67, 2901.93]);
    expect(2808.26 + 93.67).toBe(2901.9300000000003); // what the golden (355eda6) run stored
    expect([inv.createdAt, inv.dueDate]).toEqual(['2026-12-17', '2027-01-17']);
    expect(inv.taxRate).toBe(0.076);
    expect(inv.downPaymentPct).toBe(50);
  });
  it('the QT-330 thread\'s counters are untouched', () => {
    expect(counters).toEqual({ lead: 60, quote: 330, job: 327, invoice: 324 }); // approveQuote returns new counters; it never writes the shared ones
  });
});

describe('IN-5981: due now at each step (the fixed app: one rounding rule)', () => {
  const d = chain.invoice.dueNow;
  it('every screen asks $1,450.97 — the invoice detail, the customer page, the list and the card charge', () => {
    expect(chain.invoice.screenTotal).toBe(chain.invoice.raw.total);
    expect(d.created.screen.dueNow).toBe(1450.97);
    expect(d.created.screenNote).toBe('50% deposit — remaining $1,450.96 due upon completion');
    expect(d.created.stored).toEqual(d.created.screen);
    expect(Math.round(d.created.stored.dueNow * 100)).toBe(145097); // Stripe cents
  });
  it('355eda6 (the golden run) asked $1,450.96 on its screens — one switch puts it back', () => {
    expect(chain.invoice.recomputedTotal).toBeCloseTo(2901.92696, 10);
    const old = PaymentTerms.forInvoice({ ...chain.invoice, payments: [], finalInvoice: false }, Date.parse('2026-12-17T20:00:00Z'), {
      total: dueNowTotal(chain.invoice.raw.total, chain.invoice.recomputedTotal, MONEY_RULES_355EDA6),
    });
    expect(old.dueNow).toBe(1450.96);
    expect(PaymentTerms.note(old, fmtMoney)).toBe('50% deposit — remaining $1,450.97 due upon completion');
  });
  it('the deposit is what the card was charged; then $0 until Final', () => {
    const [dep, bal] = chain.invoice.payments;
    expect(dep).toMatchObject({ amount: 1450.97, method: 'Credit Card (Online)', date: demoDate(1), cardBrand: 'visa', cardLast4: '4242' });
    expect(isCardPayment(dep!.method)).toBe(true);
    expect(d.depositPaid.screen).toMatchObject({ dueNow: 0, bal: 1450.96 });
    expect(d.depositPaid.screenNote).toBe('Deposit received — remaining $1,450.96 due upon completion');
    expect(d.depositPaid.status).toBe('deposit');
    expect(d.markedFinal.screen).toMatchObject({ dueNow: 1450.96, basis: 'final' });
    expect(d.markedFinal.screenNote).toBe('Final invoice — full remaining balance');
    expect(bal).toMatchObject({ amount: 1450.96, method: 'Check', checkNumber: '2318', date: demoDate(11) }); // Mon Dec 28
  });
  it('the two payments come to the stored total exactly: paid', () => {
    // $1,450.97 + $1,450.96 adds to 2901.9300000000003 in floats; to the cent it is the stored 2,901.93.
    expect(cents(chain.invoice.payments.reduce((a, p) => a + p.amount, 0))).toBe(chain.invoice.raw.total);
    expect(chain.invoice.status).toBe('paid');
    expect(d.paidInFull.screen.dueNow).toBe(0);
    expect(d.paidInFull.screenNote).toBe('Paid in full');
    expect(PaymentTerms.note(d.paidInFull.stored, fmtMoney)).toBe('Paid in full');
  });
});

describe('WO-5981: stages and stock', () => {
  it('walks Order Materials → … → Paid through the app\'s own rules', () => {
    expect(chain.workOrder.history.map((h) => [h.date, h.status])).toEqual([
      ['2026-12-17', 'order_materials'],
      ['2026-12-18', 'ready_to_schedule'],
      ['2026-12-18', 'scheduled'],
      ['2026-12-22', 'in_progress'],
      ['2026-12-24', 'final_invoice'], // overnight after the install's last day, by itself
      ['2026-12-28', 'ready_to_be_paid'],
      ['2026-12-29', 'paid'],
    ]);
    expect(chain.workOrder.history[1]!.note).toBe('✓ 1 PO marked as ordered — WO-5981 → Ready to Schedule');
    expect(chain.workOrder.history[2]!.note).toBe('📅 WO-5981 scheduled for Dec 22, 2026 → Dec 23, 2026 (2 days) · Ruben Ortiz');
    expect(chain.workOrder.installerId).toBe(installers[0]!.id);
    expect(chain.installer.name).toBe('Ruben Ortiz');
  });
  it('lines carry their bundle\'s areas; no header rows', () => {
    expect(chain.workOrder.materials.map((m) => [m.item, m.areas])).toEqual([['Great Basin', 'living room & bathroom']]);
    expect(chain.workOrder.labors.every((l) => l.areas === 'living room & bathroom')).toBe(true);
    expect(chain.workOrder.labors).toHaveLength(3);
  });
  it('GRAND TOTAL is the cost basis: $1,124.85 (golden workOrderHeaderTotal)', () => {
    const t = chain.workOrder.costTotals;
    expect(t.total).toBeCloseTo(1124.8546399999998, 10);
    expect(fmtMoney(t.total)).toBe('$1,124.85');
    expect([fmtMoney(t.materials), fmtMoney(t.labor), fmtMoney(t.subtotal)]).toEqual(['$404.14', '$690.00', '$1,094.14']);
  });
  it('the totals box matches the header in the fixed app: Tax (7.6%), $1,124.85; margin 61.0% · $1,714.12', () => {
    const c = chain.workOrder.cardTotals;
    expect(c).toEqual(chain.workOrder.costTotals);
    expect([c.taxRate, fmtMoney(c.tax), fmtMoney(c.total)]).toEqual([0.076, '$30.71', '$1,124.85']);
    expect(docMarginLine(chain.workOrder.margin, fmtMoney)).toBe('61.0% · $1,714.12');
    // 355eda6 read the job's own unset rate: Tax (0%), $1,094.14 (golden workOrderTotalsCard)
    const old = woCardTotals(chain.workOrder.materials, chain.workOrder.labors, { linkedRate: 0.076, jobRate: null, rules: MONEY_RULES_355EDA6 });
    expect([old.taxRate, fmtMoney(old.tax), fmtMoney(old.total)]).toEqual([0, '$0.00', '$1,094.14']);
    // …and that box's margin, on its own (unset) tax: still 61.0% · $1,714.12 (golden workOrderTotalsCard)
    const oldMargin = docMargin(chain.invoice.raw.subtotal, chain.invoice.raw.materials * old.taxRate, old.subtotal, MONEY_RULES_355EDA6);
    expect(docMarginLine(oldMargin, fmtMoney)).toBe('61.0% · $1,714.12');
  });
  it('stock follows the stage: none on hand → PO in holds 10 cartons → install complete uses them', () => {
    const s = chain.workOrder.stock.steps.map((x) => [x.date, x.status, x.onHand, x.allocated, x.available]);
    expect(s).toEqual([
      ['2026-12-17', 'order_materials', 0, 0, 0],
      ['2026-12-18', 'ready_to_schedule', 0, 0, 0],
      ['2026-12-21', 'scheduled', 0, 10, 0],
      ['2026-12-24', 'final_invoice', 0, 0, 0],
    ]);
    expect(chain.workOrder.stock.steps[2]!.row).toMatchObject({ allocatedFromInventory: true, invId: 'iv-mat-0008', allocatedQty: 10, matReceivedAt: '2026-12-21' });
    expect(chain.workOrder.stock.row.materialsConsumedAt).toBe('2026-12-24');
    expect(chain.workOrder.stock.used).toEqual([{ name: 'Great Basin', qty: 10, uom: 'Carton', matNum: 'MAT-0008' }]);
    expect(chain.stockItem()).toMatchObject({ id: 'iv-mat-0008', onHand: 0, allocated: 0 }); // a fresh copy each time
  });
});

describe('job costing: estimate vs actual, Jeff\'s commission', () => {
  const f = chain.jobCosts.finance;
  it('the PO at QT-5981\'s cost, the card fee, Ruben\'s payout', () => {
    expect(chain.jobCosts.pos[0]).toMatchObject({ poNumber: 'WO-5981-1', qty: 334, uom: 'SqFt', cost: 1.21, totalCost: 404.14, status: 'received', orderDate: '2026-12-18', estimatedDelivery: '2027-01-01' });
    expect(chain.jobCosts.depositFee).toBe(42.38); // 1,450.97 × 2.9% + $0.30
    expect(chain.jobCosts.entries[0]).toMatchObject({ kind: 'contractor', amount: 690, paid: true, contractorName: 'Ruben Ortiz', method: 'Check', date: '2026-12-29' });
  });
  it('revenue $2,808.26 · estimate $1,094.14 · actual $1,136.52 · +$42.38 over', () => {
    expect([f.revenue, f.tax, f.collected, f.outstanding]).toEqual([2808.26, 93.67, 2901.9300000000003, 0]);
    expect(f.estimate).toBeCloseTo(1094.14, 10);
    expect(f.actual).toBeCloseTo(1136.52, 10);
    expect(chain.jobCosts.variance).toMatchObject({ text: '+$42.38', label: 'over estimate' });
    expect(f.quotedProfit).toBeCloseTo(1714.12, 10); // golden: the WO totals card's margin "61.0% · $1,714.12"
  });
  it('Jeff Bozos 8%: $133.74; profit $1,671.74 before, $1,538.00 after (59.5% → 54.8%)', () => {
    expect(f.reps).toEqual([expect.objectContaining({ name: 'Jeff Bozos', rate: 8 })]);
    expect(fmtMoney(f.commission)).toBe('$133.74');
    expect(fmtMoney(f.preCommProfit)).toBe('$1,671.74');
    expect(fmtMoney(f.profit)).toBe('$1,538.00');
    expect(f.margin.toFixed(1)).toBe('59.5');
    expect(((f.profit / f.revenue) * 100).toFixed(1)).toBe('54.8');
  });
  it('before the payout is recorded, labor is still the quoted figure', () => {
    expect(chain.jobCosts.beforePayout.laborActual).toBe(false);
    expect(chain.jobCosts.beforePayout.costs.total).toBe(0);
    expect(f.laborActual).toBe(true);
  });
});

describe('against the golden file itself', () => {
  it('is committed with the tests', () => { expect(existsSync(GOLDEN)).toBe(true); });
  const g = JSON.parse(readFileSync(GOLDEN, 'utf8'));
  it('office result, due now, work-order totals', () => {
    const o = g.summary.afterApproval.office;
    expect(o.result.job).toEqual({ number: chain.workOrder.number, status: 'order_materials' });
    expect(o.result.invoice).toMatchObject({
      number: chain.invoice.number, status: 'unpaid', subtotal: chain.invoice.subtotal, tax: chain.invoice.tax,
      // the golden run is 355eda6 (2901.9300000000003); the site stores cents() of it (fixed app)
      total: expect.closeTo(chain.invoice.raw.total, 9),
      createdAt: chain.invoice.createdAt, dueDate: chain.invoice.dueDate,
    });
    expect(o.result.customer.name).toBe(chain.lead.name);
    expect(o.toast).toEqual([`✅ ${chain.approval.toast}`]);
    // the list and the card charge used the stored total in 355eda6 too — what every screen asks now
    expect(o.dueNow.invoicesList.number).toBe(chain.invoice.dueNow.created.stored.dueNow);
    expect(o.dueNow.stripeCharge.number).toBe(chain.invoice.payments[0]!.amount);
    // 355eda6's invoice screen and customer page, reproduced exactly by the 'recomputed' switch
    const old = PaymentTerms.forInvoice({ ...chain.invoice, payments: [], finalInvoice: false }, Date.parse('2026-12-17T20:00:00Z'), {
      total: dueNowTotal(chain.invoice.raw.total, chain.invoice.recomputedTotal, MONEY_RULES_355EDA6),
    });
    expect(old).toMatchObject(g.browser.customerInvoicePage.invDue);
    expect(o.dueNow.invoiceScreen.number).toBe(old.dueNow);
    expect(o.dueNow.invoiceScreen.note).toBe(PaymentTerms.note(old, fmtMoney));
    expect(g.browser.invoiceDetail.dueLines).toContain(`DUE NOW	${fmtMoney(old.dueNow)}`);
    // and 355eda6's WO totals box (Tax 0%)
    const card = woCardTotals(chain.workOrder.materials, chain.workOrder.labors, { linkedRate: 0.076, jobRate: null, rules: MONEY_RULES_355EDA6 });
    expect(o.workOrderTotalsCard.values.slice(0, 5)).toEqual([card.materials, card.labor, card.subtotal, card.tax, card.total].map((n) => fmtMoney(n)));
    expect(o.workOrderHeaderTotal.number).toBeCloseTo(chain.workOrder.costTotals.total, 10);
    const a = g.summary.asIs;
    expect([a.materials.number, a.labor.number, a.subtotal.number]).toEqual([chain.quote.totals.materials, chain.quote.totals.labor, chain.quote.totals.subtotal]);
    expect(a.grandTotal.number).toBeCloseTo(chain.quote.totals.raw.total, 10);
  });
});

import { describe, it, expect } from 'vitest';
import { workOrderData as d } from '../../src/data/modules/work-order';
import { chain, shop } from '../../src/data/sample-data';
import * as M from '../../src/lib/logic/wo-module';
import { addDays, fmtDate, fmtWeekdayShort, fmtMoney, docMarginLine, MARK_PAID_TITLE, MARK_PAID_DISABLED_TITLE, MONEY_RULES_355EDA6 } from '../../src/lib/logic';
import { renderWomPaper, renderWomHeader, renderWomTotalsCard, renderWomTasks, renderWomActions, renderWomClock, renderWomBell } from '../../src/islands/wo-button';

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

describe('Run the install — the work order adapter', () => {
  it('carries WO-5981 from the chain: people, site and the two totals', () => {
    expect(d.wo).toBe(chain.workOrder.number);
    expect(d.customer.name).toBe('Chuck Miller');
    expect(d.rep.name).toBe('Jeff Bozos');
    expect(d.installers.find((p) => p.id === d.storyInstaller)?.name).toBe('Ruben Ortiz');
    expect(d.site.address).toBe(chain.workOrder.site.address);
    // Header GRAND TOTAL: cost basis with the invoice's 7.6% (the app's quirk).
    const near = (o: object, want: Record<string, number>) => Object.entries(want).forEach(([k, v]) => expect((o as Record<string, number>)[k]).toBeCloseTo(v, 2));
    near(d.costTotals, { materials: 404.14, labor: 690, subtotal: 1094.14, tax: 30.71, total: 1124.85 });
    // The WORK ORDER TOTAL box (fixed app): the header's tax, so it matches the header.
    const card = M.womTotalsCard(d);
    near(card, { materials: 404.14, labor: 690, subtotal: 1094.14, tax: 30.71, total: 1124.85, profit: 1714.12 });
    expect(card).toMatchObject({ taxLabel: 'Tax (7.6%)', margin: '61.0% · $1,714.12' });
    near(card, { tax: chain.workOrder.cardTotals.tax, total: chain.workOrder.cardTotals.total });
    expect(card.margin).toBe(docMarginLine(chain.workOrder.margin, fmtMoney));
  });

  it('one switch in money-rules.ts puts back 355eda6: Tax (0%), $1,094.14; labor 0 bills as 1', () => {
    const old = M.womTotalsCard(d, MONEY_RULES_355EDA6);
    expect(old.taxLabel).toBe('Tax (0%)');
    expect(old.total).toBeCloseTo(1094.14, 2);
    expect(old.margin).toBe('61.0% · $1,714.12'); // what 355eda6's work-order box printed (golden)
    expect(M.womRowPricing({ quantity: 0, companyCost: 50, retailPrice: 75 }, true, MONEY_RULES_355EDA6)).toMatchObject({ lineTotal: 75, lineCost: 50 });
  });

  it("prints Pinyon's letterhead (Address / Website / Phone / License), never Landmark", () => {
    expect(d.shop).toMatchObject({ name: shop.name, website: 'pinyon.test', license: 'NV #0074221', phone: shop.phone });
    const s = M.womInitialState(d);
    const paper = text(renderWomPaper(d, s));
    expect(paper).toContain(`Address ${shop.address}`);
    expect(paper).toContain('Website pinyon.test');
    expect(paper).toContain(`Phone ${shop.phone}`);
    expect(paper).toContain('License NV #0074221');
    expect(paper).not.toMatch(/Email/);
    const all = JSON.stringify(d) + renderWomPaper(d, s) + renderWomHeader(d, s) + renderWomTasks(d, s);
    expect(all).not.toMatch(/landmark|erick/i);
    expect(all).not.toMatch(/\bAI\b/);
  });

  it('renders the header $1,124.85 and a totals box that matches it (Tax (7.6%))', () => {
    const s = M.womInitialState(d);
    expect(text(renderWomHeader(d, s))).toContain('Grand Total $1,124.85');
    const card = text(renderWomTotalsCard(d));
    expect(card).toContain('Subtotal $1,094.14 Tax (7.6%) $30.71');
    expect(card).toContain('Total $1,124.85');
    expect(card).toContain('Margin 61.0% · $1,714.12');
    expect(text(renderWomPaper(d, s))).toContain('Tax $30.71 Total $1,124.85');
  });

  it('prices a row like the info modal (fixed app: a labor line typed 0 bills $0; blank counts 1)', () => {
    expect(M.womRowPricing({ quantity: 0, companyCost: 50, retailPrice: 75 }, true)).toMatchObject({ lineTotal: 0, lineCost: 0, margin: '33.3', profit: 0 });
    expect(M.womRowPricing({ quantity: '' as unknown as number, companyCost: 50, retailPrice: 75 }, true)).toMatchObject({ lineTotal: 75, lineCost: 50 });
    expect(M.womRowPricing({ quantity: 0, companyCost: 50, retailPrice: 75 }, false)).toMatchObject({ lineTotal: 0, lineCost: 0, margin: '33.3', profit: 0 });
    expect(M.womRowPricing({ quantity: 2, companyCost: 50, retailPrice: 0 }, false).margin).toBeNull();
  });
});

describe('Run the install — the state machine', () => {
  it('starts right after convert: Order Materials on approval day, nothing in stock', () => {
    const s = M.womInitialState(d);
    expect(s.status).toBe('order_materials');
    expect(s.today).toBe(chain.dates.approved);
    expect(M.womPrimary(d, s)).toMatchObject({ kind: 'button', action: 'orderMaterials', label: '📦 Order Materials' });
    expect(M.womStock(s)).toEqual({ onHand: 0, allocated: 0, available: 0, uom: 'Carton' });
    expect(M.womChip(s, 0)).toEqual({ kind: 'none' });
    expect(s.pos[0]).toMatchObject({ poNumber: 'WO-5981-1', orderDate: chain.dates.approved, eta: addDays(chain.dates.approved, 14) });
    expect(text(renderWomPaper(d, s))).toContain('ⓘ Material Info | Available: 0 Carton');
    expect(text(renderWomActions(d, s))).toBe('📦 Order Materials');
  });

  it('walks WO-5981 from Order Materials to Paid with the app toasts and the stock following', () => {
    const s = M.womInitialState(d);
    const h = chain.workOrder.history;
    const steps = chain.workOrder.stock.steps;

    // 1 · Order Materials (story day: ordered). The card deposit lands on the way.
    const n1 = M.womGoTo(d, s, M.womStepDay(d, s, 'order'));
    expect(s.today).toBe(chain.dates.ordered);
    expect(s.payments.map((p) => p.amount)).toEqual([chain.invoice.payments[0]!.amount]);
    expect(n1.join(' ')).toContain('paid the deposit');
    const win = s.pos.map((_p, i) => M.womFreshPO(d, i, s.today));
    expect(M.womOrder(d, s, win, [])).toMatchObject({ ok: false, toastKind: 'warning' });
    const o = M.womOrder(d, s, win, [0]);
    expect(o.ok && o.toast).toBe(h[1]!.note);
    expect(s.status).toBe(h[1]!.status);
    expect(s.pos[0]!.jpo).toBe(chain.numbers.po);
    expect(M.womChip(s, 0)).toEqual({ kind: 'eta', eta: addDays(chain.dates.ordered, 14) });
    expect(M.womStock(s)).toMatchObject({ onHand: steps[1]!.onHand, allocated: steps[1]!.allocated, available: steps[1]!.available });
    expect(M.womPrimary(d, s)).toMatchObject({ action: 'schedule', label: '📅 Schedule Install' });

    // 2 · Schedule Install: Tue–Wed, Dec 22–23, Ruben.
    M.womGoTo(d, s, M.womStepDay(d, s, 'schedule'));
    const sc = M.womSchedule(d, s, { start: chain.dates.installStart, end: chain.dates.installEnd, crew: d.storyInstaller });
    expect(sc.ok && sc.toast).toBe(h[2]!.note);
    expect(s.status).toBe(h[2]!.status);
    expect(M.womNextStop(d, s)).toEqual({ date: chain.dates.received, label: `Skip to ${fmtWeekdayShort(chain.dates.received)} — the PO arrives` });

    // 3 · The PO arrives; ✓ Receive holds the stock for this job.
    const n3 = M.womGoTo(d, s, M.womNextStop(d, s).date);
    expect(n3.join(' ')).toContain('delivered PO WO-5981-1');
    const r = M.womReceive(d, s, 0);
    expect(r.ok && r.toast).toBe(`✓ ${chain.numbers.po} marked received`);
    expect(M.womReceive(d, s, 0).ok).toBe(false);
    expect(M.womStock(s)).toMatchObject({ onHand: steps[2]!.onHand, allocated: steps[2]!.allocated, available: steps[2]!.available });
    expect(M.womStock(s).allocated).toBe(10);
    expect(M.womChip(s, 0)).toEqual({ kind: 'allocated' });
    expect(M.womLineFate(s, 0)).toBe('allocated');

    // 4 · Install day: the bell's Job today notice; Mark In Progress.
    const stop = M.womNextStop(d, s);
    expect(stop).toEqual({ date: chain.dates.installStart, label: `Skip to ${fmtWeekdayShort(chain.dates.installStart)} — install day` });
    const n4 = M.womGoTo(d, s, stop.date);
    expect(n4.join(' ')).toContain('"Job today" notice');
    expect(M.womNotice(d, s)).toMatchObject({ kind: 'job-today', id: `job-today-${d.wo}`, priority: 2, title: `Job today: ${d.site.address}` });
    const st = M.womStart(d, s);
    expect(st.ok && st.toast).toBe(h[3]!.note);
    expect(s.status).toBe(h[3]!.status);
    expect(M.womNotice(d, s)).toBeNull();

    // 5 · Mark Job Complete on the last install day: stock used, Final Invoice.
    M.womGoTo(d, s, M.womStepDay(d, s, 'complete'));
    expect(s.today).toBe(chain.dates.installEnd);
    expect(M.womPrimary(d, s)).toMatchObject({ action: 'complete', label: '✅ Mark Job Complete' });
    const c = M.womComplete(d, s);
    expect(c.ok && c.toast).toContain(d.wo);
    expect(c.ok && c.notes.join(' ')).toContain('10 Cartons of Great Basin came off stock');
    expect(s.status).toBe(h[4]!.status);
    expect(M.womStock(s)).toMatchObject({ onHand: steps[3]!.onHand, allocated: steps[3]!.allocated, available: steps[3]!.available });
    expect(M.womPrimary(d, s)).toMatchObject({ action: 'viewFinalInvoice' });

    // 6 · The invoice: mark it Final, take the balance by check #2318 → Ready to be Paid by itself.
    M.womGoTo(d, s, M.womStepDay(d, s, 'payment'));
    expect(s.today).toBe(chain.dates.balance);
    const f = M.womToggleFinal(d, s);
    expect(f.ok && f.toast).toBe(`☑ ${d.invoice.number} marked as final — the live invoice now asks for the full remaining balance`);
    const amount = M.womTakePayAmount(d, s);
    expect(amount).toBe(M.womBalance(d, s));
    const p = M.womRecordPayment(d, s, { amount, method: 'Check', checkNumber: '2318', date: s.today });
    expect(p.ok).toBe(true);
    expect(M.womInvoiceStatus(d, s)).toBe('paid');
    expect(s.status).toBe(h[5]!.status);
    expect(M.womPrimary(d, s)).toMatchObject({ action: 'markPaid', label: '💰 Mark as Paid…', enabled: true, title: MARK_PAID_TITLE });

    // 7 · Pay Ruben for the labor → Paid, "✅ Paid in Full".
    M.womGoTo(d, s, M.womStepDay(d, s, 'payout'));
    expect(s.today).toBe(chain.dates.payout);
    expect(M.womPayout(d, s, { rowTicked: false, rowAmount: 0, otherAmount: 0 })).toMatchObject({ ok: false, toastKind: 'error' });
    const po = M.womPayout(d, s, { rowTicked: true, rowAmount: d.payout.amount, otherAmount: 0 });
    expect(po.ok && po.toast).toBe('✓ Payment $690.00 recorded · 1 WO marked Paid (moved to the Archive)');
    expect(s.status).toBe(h[6]!.status);
    expect(M.womPrimary(d, s)).toEqual({ kind: 'text', label: '✅ Paid in Full' });
    expect(text(renderWomClock(d, s))).toContain('On hand 0');
  });

  it('keeps 💰 Mark as Paid… locked, with the app title, until the invoice is paid', () => {
    const s = M.womInitialState(d);
    s.status = 'ready_to_be_paid';
    expect(M.womPrimary(d, s)).toMatchObject({ action: 'markPaid', enabled: false, title: MARK_PAID_DISABLED_TITLE });
    expect(renderWomActions(d, s)).toMatch(/data-wom-primary[^>]*disabled/);
  });

  it('sweeps an install that has ended: Final Invoice overnight, stock used, nobody clicks', () => {
    const s = M.womInitialState(d);
    M.womGoTo(d, s, chain.dates.ordered);
    M.womOrder(d, s, s.pos.map((_p, i) => M.womFreshPO(d, i, s.today)), [0]);
    M.womSchedule(d, s, { start: chain.dates.installStart, end: chain.dates.installEnd, crew: d.storyInstaller });
    M.womGoTo(d, s, chain.dates.received, { quietDelivery: true });
    M.womReceive(d, s, 0);
    const notes = M.womGoTo(d, s, addDays(chain.dates.installEnd, 1));
    expect(s.status).toBe('final_invoice');
    expect(notes.join(' ')).toContain('Nobody clicked anything');
    expect(M.womStock(s).allocated).toBe(0);
  });

  it('never moves the clock back, and refuses a bad schedule', () => {
    const s = M.womInitialState(d);
    M.womGoTo(d, s, chain.dates.scheduled);
    expect(M.womGoTo(d, s, chain.dates.approved)).toEqual([]);
    expect(s.today).toBe(chain.dates.scheduled);
    const bad = M.womSchedule(d, s, { start: chain.dates.installEnd, end: chain.dates.installStart, crew: '' });
    expect(bad.ok).toBe(false);
  });

  it('dates the four job tasks like the app and sorts them by due date', () => {
    const s = M.womInitialState(d);
    expect(M.womTaskDue(addDays(s.today, 0), s.today)).toEqual({ status: 'today', label: 'Today at 11:59 PM' });
    expect(M.womTaskDue(addDays(s.today, 1), s.today)).toEqual({ status: 'soon', label: 'Tomorrow at 11:59 PM' });
    expect(M.womTaskDue('2026-12-19', '2026-12-17')).toEqual({ status: 'soon', label: 'Dec 19 at 11:59 PM' });
    expect(M.womTaskDue('2026-12-22', '2026-12-17').status).toBe('scheduled');
    expect(M.womTaskDue('2026-12-19', '2026-12-20').status).toBe('overdue');
    const t = M.womTasks(d, s);
    // The demo opens right after "Create WO & Invoice": that task's work is done.
    expect(t.pending.map((x) => x.title.split(' — ')[0])).toEqual(['Confirm Measurements', 'Order Materials', 'Schedule Job']);
    expect(t.done.map((x) => x.title.split(' — ')[0])).toEqual(['Create Work Order']);
    expect(text(renderWomTasks(d, s))).toContain('3 pending · 1 done');
    s.tasksDone[0] = true;
    expect(M.womTasks(d, s).done.map((x) => x.i)).toEqual([0, 2]);
  });

  it('ticks off a task when its work is done; a finished task never reads OVERDUE', () => {
    const s = M.womInitialState(d);
    M.womGoTo(d, s, chain.dates.ordered);
    const o = M.womOrder(d, s, s.pos.map((_p, i) => M.womFreshPO(d, i, s.today)), [0]);
    expect(o.ok && o.notes.join(' ')).toContain('Job task ticked off: Order Materials');
    const sc = M.womSchedule(d, s, { start: chain.dates.installStart, end: chain.dates.installEnd, crew: d.storyInstaller });
    expect(sc.ok && sc.notes.join(' ')).toContain('Job task ticked off: Schedule Job');
    M.womGoTo(d, s, chain.dates.received, { quietDelivery: true });
    M.womReceive(d, s, 0);
    M.womGoTo(d, s, chain.dates.installEnd);
    expect(M.womComplete(d, s).ok).toBe(true);
    const html = renderWomTasks(d, s);
    // Only Confirm Measurements is still open (nothing in the demo does it): overdue, as in the app.
    expect(M.womTasks(d, s).pending.map((x) => x.title.split(' — ')[0])).toEqual(['Confirm Measurements']);
    expect((html.match(/OVERDUE/g) || []).length).toBe(1);
    expect(text(html)).toContain('1 pending · 3 done');
    for (const name of ['Order Materials', 'Schedule Job', 'Create Work Order']) {
      const li = html.split('<li').find((x) => x.includes(name)) ?? '';
      expect(li).not.toContain('OVERDUE');
    }
  });

  it('asks before completing a job whose materials are not in', () => {
    const s = M.womInitialState(d);
    expect(M.womCompleteWarning(d, s)).toBe(`Materials for ${d.materials[0]!.item} (never ordered) haven't been received yet. Mark the job complete anyway?`);
    M.womGoTo(d, s, chain.dates.ordered);
    M.womOrder(d, s, s.pos.map((_p, i) => M.womFreshPO(d, i, s.today)), [0]);
    expect(M.womCompleteWarning(d, s)).toBe(`Materials on ${chain.numbers.po} haven't been received yet. Mark the job complete anyway?`);
    M.womGoTo(d, s, chain.dates.received, { quietDelivery: true });
    M.womReceive(d, s, 0);
    expect(M.womCompleteWarning(d, s)).toBeNull();
  });

  it('refuses a payment over the open balance and keeps it; up to the balance works as before', () => {
    const s = M.womInitialState(d);
    M.womGoTo(d, s, chain.dates.balance);
    const bal = M.womBalance(d, s);
    expect(bal).toBeGreaterThan(0);
    const over = M.womRecordPayment(d, s, { amount: 2000, method: 'Check', date: s.today });
    expect(over).toEqual({ ok: false, toast: `That's more than the ${fmtMoney(bal)} balance.`, toastKind: 'warning' });
    expect(M.womBalance(d, s)).toBe(bal);
    expect(M.womOverpayRefusal(d, s, bal + 0.01)).not.toBeNull();
    expect(M.womOverpayRefusal(d, s, bal)).toBeNull();
    expect(M.womRecordPayment(d, s, { amount: bal, method: 'Check', date: s.today }).ok).toBe(true);
    expect(M.womBalance(d, s)).toBe(0);
    expect(M.womOverpayRefusal(d, s, 1)).toBe(`${d.invoice.number} is paid in full — there is nothing left to pay.`);
  });

  it('closes the Installer box and + Add Installer once the work order is Paid or Cancelled', () => {
    const s = M.womInitialState(d);
    expect(renderWomPaper(d, s)).toContain('+ Add Installer');
    expect(renderWomPaper(d, s)).toContain('data-wom-inst');
    for (const st of ['paid', 'cancelled'] as const) {
      s.status = st;
      expect(M.womInstallerLocked(s)).toBe(true);
      expect(renderWomPaper(d, s)).not.toContain('+ Add Installer');
      expect(renderWomPaper(d, s)).not.toContain('data-wom-inst');
    }
  });

  it('heads the invoice window "Final Invoice" once Final is ticked', () => {
    const s = M.womInitialState(d);
    expect(M.womInvoiceTitle(s)).toBe('Invoice');
    M.womToggleFinal(d, s);
    expect(M.womInvoiceTitle(s)).toBe('Final Invoice');
  });

  it('formats dates like the app inputs and units with its plural rule', () => {
    expect(M.womUsDate('2026-12-24')).toBe('12/24/2026');
    expect(M.womUsDate('')).toBe('');
    expect(M.womUnits(10, 'Carton')).toBe('10 Cartons');
    expect(M.womUnits(1, 'Carton')).toBe('1 Carton');
  });
});

describe('Run the install — the bell and the schedule window', () => {
  const ordered = () => {
    const s = M.womInitialState(d);
    M.womGoTo(d, s, M.womStepDay(d, s, 'order'));
    const win = s.pos.map((_p, i) => M.womFreshPO(d, i, s.today));
    M.womOrder(d, s, win, [0]);
    return s;
  };

  it('lists the app notices: Schedule at Ready to Schedule, an upcoming job within 7 days, Job today', () => {
    const s = ordered();
    expect(s.status).toBe('ready_to_schedule');
    expect(M.womNotice(d, s)).toMatchObject({ kind: 'job-needs-schedule', title: `Schedule: ${d.site.address}`, sub: `${d.customer.name} · ${d.wo} · materials ready` });
    expect(renderWomBell(d, s)).toContain('aria-label="Notifications: 1 new — Job ready to schedule"');
    expect(M.womNoticeUrgency(M.womNotice(d, s)!).label).toBe('Due today');
    expect(M.womNoticeWhen(M.womNotice(d, s)!, s)).toBe('Not scheduled yet');
    M.womSchedule(d, s, { start: chain.dates.installStart, end: chain.dates.installEnd, crew: d.storyInstaller });
    // Scheduled Tue Dec 22 on Fri Dec 18: 4 days out → the upcoming-job notice, with the crew.
    expect(M.womNotice(d, s)).toMatchObject({ kind: 'job-scheduled', label: 'Upcoming job', priority: 3, title: `${d.site.address} — in 4 days`, sub: `${d.customer.name} · ${d.wo} · Ruben Ortiz` });
    expect(M.womNoticeUrgency(M.womNotice(d, s)!).label).toBe('Coming up');
    expect(M.womNoticeWhen(M.womNotice(d, s)!, s)).toBe(`${fmtDate(chain.dates.installStart)} (in 4 days)`);
    M.womGoTo(d, s, addDays(chain.dates.installStart, -1));
    expect(M.womNotice(d, s)?.title).toBe(`${d.site.address} — tomorrow`);
    M.womGoTo(d, s, chain.dates.installStart);
    expect(M.womNotice(d, s)).toMatchObject({ kind: 'job-today', title: `Job today: ${d.site.address}` });
  });

  it('keeps quiet past 7 days out; a dismissed notice stays dismissed until the job’s notice changes type (app ids)', () => {
    const s = ordered();
    const far = addDays(s.today, 11);
    M.womSchedule(d, s, { start: far, end: far, crew: d.storyInstaller });
    expect(M.womNotice(d, s)).toBeNull();
    expect(renderWomBell(d, s)).toContain('Notifications: none');
    expect(renderWomBell(d, s)).toContain('All caught up!');
    M.womGoTo(d, s, addDays(far, -7));
    const n = M.womNotice(d, s)!;
    expect(n.title).toBe(`${d.site.address} — in 7 days`);
    expect(renderWomBell(d, s)).toContain(`🕒 ${fmtDate(far)}`);
    s.noticeDismissed = n.id;
    expect(M.womNotice(d, s)).toBeNull();
    M.womGoTo(d, s, addDays(far, -6));
    expect(M.womNotice(d, s)).toBeNull();
    M.womGoTo(d, s, far);
    expect(M.womNotice(d, s)?.kind).toBe('job-today');
  });

  it("schedules from the notice like _ndSetJobSchedule: dates as a pair, no installer, Ready to Schedule → Scheduled", () => {
    const s = ordered();
    expect(M.womNoticeSchedule(d, s, '', '')).toMatchObject({ ok: false, toast: 'Pick a date' });
    const bad = M.womNoticeSchedule(d, s, chain.dates.installEnd, chain.dates.installStart);
    expect(bad.ok).toBe(false);
    const r = M.womNoticeSchedule(d, s, chain.dates.installStart, chain.dates.installEnd);
    expect(r.ok && r.toast).toBe(`📅 ${d.wo} scheduled for ${fmtDate(chain.dates.installStart)} → ${fmtDate(chain.dates.installEnd)} (2 days)`);
    expect(s.status).toBe('scheduled');
    expect(s.crew).toBe('');
    expect(M.womNotice(d, s)?.sub).toBe(`${d.customer.name} · ${d.wo} · ⚠ no crew assigned`);
  });

  it('opens Schedule Install empty like the app; the story dates sit on the site task line instead', () => {
    const s = ordered();
    expect(s.start).toBe('');
    expect(s.crew).toBe('');
    const hint = M.womScheduleHint(d, s);
    expect(hint).toContain(`${fmtWeekdayShort(chain.dates.installStart)} – ${fmtWeekdayShort(chain.dates.installEnd)} with Ruben Ortiz`);
    M.womSchedule(d, s, { start: chain.dates.installStart, end: chain.dates.installEnd, crew: d.storyInstaller });
    expect(M.womScheduleHint(d, s)).toBe('');
  });

  it('follows whatever valid dates are saved: install day, completion and the paid-out end', () => {
    const s = ordered();
    const start = addDays(chain.dates.installStart, 3);
    const end = addDays(start, 1);
    const sc = M.womSchedule(d, s, { start, end, crew: d.storyInstaller });
    expect(sc.ok).toBe(true);
    // The PO arrives first, then install day on the saved start.
    M.womGoTo(d, s, M.womNextStop(d, s).date);
    M.womReceive(d, s, 0);
    expect(M.womNextStop(d, s)).toEqual({ date: start, label: `Skip to ${fmtWeekdayShort(start)} — install day` });
    const n = M.womGoTo(d, s, start);
    expect(n.join(' ')).toContain('"Job today" notice');
    expect(M.womNotice(d, s)?.kind).toBe('job-today');
    expect(M.womStart(d, s).ok).toBe(true);
    M.womGoTo(d, s, M.womStepDay(d, s, 'complete'));
    expect(s.today).toBe(end);
    expect(M.womComplete(d, s).ok).toBe(true);
    expect(s.status).toBe('final_invoice');
  });
});

describe('Run the install — every row button names its line', () => {
  it('four rows, four different "Row tools: <item>" buttons', () => {
    const html = renderWomPaper(d, M.womInitialState(d));
    const labels = [...html.matchAll(/aria-label="(Row tools[^"]*)"/g)].map((m) => m[1]);
    expect(labels).toHaveLength(d.materials.length + d.labors.length);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels[0]).toBe(`Row tools: ${d.materials[0]!.item}`);
    expect(html).not.toContain('aria-label="Row tools"');
  });
});

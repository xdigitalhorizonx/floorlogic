/**
 * "Run the install" — WO-5981's work-order page (landmark-flooring-app 355eda6, renderJobDetail)
 * as a small state machine on the demo clock. Pure: no DOM. src/islands/wo-button.ts draws it and
 * wires the clicks; src/data/modules/work-order.ts fills `WomData` from the `chain` story.
 *
 * Every rule here is the app's, through the logic files beside this one:
 *   status button + transitions ........ wo-stages (woPrimaryAction, woTransition, autoAdvance…)
 *   stock held / used .................. wo-stock (receivePO, woStockForStage, stockAvailable)
 *   what the invoice asks for now ...... payment-terms (forInvoice, note)
 *   invoice status after a payment ..... due-now (invoiceStatus, paymentRecordedToast)
 *   totals box, margin, labor qty ...... wo-page + money-rules (woCardTotals, docMargin, laborBillQty)
 * The site draws the FIXED app (money-rules.ts MONEY_RULES); pass MONEY_RULES_355EDA6 to get 355eda6.
 * The demo clock only moves forward; each step happens on the day it happened in the story
 * (`WomData.dates`, from `chain.dates`).
 *
 * Imported by direct path (not through ./index) — it is the module's own helper.
 */
import {
  WO_LABELS, woPrimaryAction, woTransition, autoAdvance, installSpan, installRangeLabel, orderMaterials, saveSchedule,
  orderMaterialsLineDefaults, nextJobPONumber, completeToast, startedToast,
} from './wo-stages';
import type { WoStatus, WoPrimary, WoMaterialLine } from './wo-stages';
import { receivePO, woStockForStage, woAllocateFromInventory, stockAvailable } from './wo-stock';
import type { StockBook, StockItem, StockRow, StockMove } from './wo-stock';
import { forInvoice, note as termsNote } from './payment-terms';
import type { Due } from './payment-terms';
import { invoiceStatus, paymentRecordedToast, paymentTypeLabel } from './due-now';
import type { InvoiceStatus } from './due-now';
import { addDays, daysBetween, fmtDate, fmtWeekdayShort } from './dates';
import type { ISODate } from './dates';
import { fmtMoney, round2 } from './money';
import { cartonUnitLabel } from './cartons';
import { woCardTotals, woCostTotals } from './wo-page';
import { MONEY_RULES, laborBillQty, docMargin, docMarginLine } from './money-rules';
import type { MoneyRules } from './money-rules';

// ------------------------------------------------------------------ data --

export interface WomMaterial {
  item: string; style: string; matNum: string; vendor: string; category: string;
  quantity: number; companyCost: number; retailPrice: number;
  coverageUOM: string; purchaseUOM: string; coveragePerUOM: number;
  /** The bundle's areas the work order stamps on each line ("living room & bathroom"). */
  areas: string;
}
export interface WomLabor {
  name: string; description: string; uom: string; quantity: number; companyCost: number; retailPrice: number; areas: string;
}
export interface WomPerson { id: string; name: string; trade?: string }
export interface WomPayment {
  amount: number; method: string; date: ISODate;
  checkNumber?: string; cardBrand?: string; cardLast4?: string; note?: string;
}
/** A job task the conversion made (the app's default templates); due at 11:59 PM that day. */
export interface WomTaskSeed { title: string; due: ISODate }
export type WomStoryDay =
  | 'approved' | 'deposit' | 'ordered' | 'scheduled' | 'received' | 'installStart' | 'installEnd'
  | 'markedFinal' | 'completed' | 'balance' | 'payout';

export interface WomData {
  wo: string;
  jobId: string;
  quote: string;
  customer: { name: string; initials: string; phone: string; email: string };
  site: { label: string; contact: string; address: string; address2: string };
  /** The saved site (property) the conversion made for this address: "Home", the customer's primary. */
  property: { name: string; primary: boolean };
  /** The doc name under the header (the app shows the address). */
  docName: string;
  /** The paper's letterhead rows (ADDRESS / WEBSITE / PHONE / LICENSE) and footer. */
  shop: { name: string; address: string; city: string; phone: string; website: string; license: string };
  rep: WomPerson;
  /** Sales reps in the app's dropdown order (by name). */
  reps: WomPerson[];
  /** People whose Role is Installer, by name. */
  installers: WomPerson[];
  /** Who installs in the story (the schedule window opens with him). */
  storyInstaller: string;
  issued: ISODate;
  jobNotes: string;
  materials: WomMaterial[];
  labors: WomLabor[];
  /** The page's cost-basis totals (`woCostTotals`): materials, labor, subtotal, tax (unrounded), total. */
  costTotals: { materials: number; labor: number; subtotal: number; tax: number; total: number; taxRate: number };
  invoice: {
    number: string;
    /** Stored total (rounded on save) — what "paid" is measured against. */
    total: number;
    /** What the invoice screen works out again from its lines (tax unrounded). */
    screenTotal: number;
    subtotal: number;
    tax: number;
    taxRate: number;
    paymentTerms: string;
    downPaymentPct: number;
    createdAt: ISODate;
    /** The card deposit Chuck pays on the live invoice (story day `deposit`). */
    deposit: WomPayment;
  };
  /** Ruben's payout in the story: the quoted labor, by check. */
  payout: { amount: number; method: string; checkNumber: string };
  /** The inventory item the PO lands on (a copy of `chain.stockItem()`). */
  stockItem: StockItem;
  /** The last JPO record number before ours; Finish numbers the PO after it. */
  poCounter: number;
  dates: Record<WomStoryDay, ISODate>;
  tasks: WomTaskSeed[];
  /** Who the job's tasks are for (the template has no default assignee: the job's sales rep). */
  taskFor: string;
  /** The work order's OWN tax rate — conversion leaves it unset (null), so the totals card shows Tax (0%). */
  jobTaxRate: number | null;
  /** Line icons the site's icon set lacks (▶️ ▸ 🖨 ⚙ undo/redo), as the app draws them. */
  icons: Record<'play' | 'caret' | 'printer' | 'gear' | 'undo' | 'redo', string>;
  start: WoStatus;
}

// ------------------------------------------------------ the totals card --

/**
 * "WORK ORDER TOTAL" — the totals box the header's GRAND TOTAL opens (`_computeTotalsData('job')`):
 * cost basis; tax at the header's (linked invoice's) rate in the fixed app, so it matches the header
 * ("Tax (7.6%)", $1,124.85) — 355eda6 read the job's own unset rate ("Tax (0%)", $1,094.14). Margin
 * line (`docMargin` on the linked invoice): 61.0% · $1,714.12. One switch each in money-rules.ts.
 */
export function womTotalsCard(d: Pick<WomData, 'materials' | 'labors' | 'jobTaxRate' | 'invoice'>, rules: MoneyRules = MONEY_RULES): {
  materials: number; labor: number; subtotal: number; taxLabel: string; tax: number; total: number; profit: number; margin: string;
} {
  const t = woCardTotals(d.materials, d.labors, { linkedRate: d.invoice.taxRate, jobRate: d.jobTaxRate, rules });
  // The job box's margin never had tax in its base (355eda6's job branch: (retail − cost) / retail), so
  // tax 0 here: docMargin's withTax switch is the quote/invoice rule and must not move this line.
  const m = docMargin(d.invoice.subtotal, 0, woCostTotals(d.materials, d.labors, { rules }).subtotal, rules);
  return {
    materials: t.materials, labor: t.labor, subtotal: t.subtotal, taxLabel: `Tax (${+(t.taxRate * 100).toFixed(3)}%)`, tax: t.tax, total: t.total,
    profit: round2(m.profit), margin: docMarginLine(m, fmtMoney),
  };
}

/** A row's Internal Pricing block (`_showRowInfoModal`): line total, line cost, margin % and profit. */
export function womRowPricing(r: { quantity: number; companyCost: number; retailPrice: number }, labor: boolean, rules: MoneyRules = MONEY_RULES): {
  lineTotal: number; lineCost: number; margin: string | null; profit: number;
} {
  const q = labor ? laborBillQty(r.quantity, rules) : (Number(r.quantity) || 0);
  const p = Number(r.retailPrice) || 0;
  const c = Number(r.companyCost) || 0;
  return { lineTotal: p * q, lineCost: c * q, margin: p ? ((p - c) / p * 100).toFixed(1) : null, profit: (p - c) * q };
}

// ----------------------------------------------------------------- state --

export interface WomPO {
  ordered: boolean;
  poNumber: string;
  orderDate: ISODate;
  eta: ISODate;
  freight: number | '';
  qty: number;
  cost: number;
  /** The purchase-order record Finish made ("JPO-1197"). */
  jpo: string;
  /** The day the PO was marked received, or ''. */
  received: ISODate | '';
}

export interface WomState {
  status: WoStatus;
  today: ISODate;
  start: ISODate | '';
  end: ISODate | '';
  crew: string;
  pos: WomPO[];
  poCounter: number;
  /** The stock the job and the item see (`data.inventory` + this job), mutated by wo-stock. */
  book: StockBook;
  payments: WomPayment[];
  finalInvoice: boolean;
  completedAt: ISODate | '';
  tasksDone: boolean[];
  /** The bell's notice for this job was dismissed (until the notice changes). */
  noticeDismissed: string;
  /** What happened on the last move of the clock, for the strip above the frame ('' = nothing). */
  note: string;
}

const stockRowOf = (m: WomMaterial): StockRow => ({
  matNum: m.matNum, item: m.item, quantity: m.quantity, coveragePerUOM: m.coveragePerUOM, purchaseUOM: m.purchaseUOM, costUOM: m.coverageUOM,
});

/** Right after "🔨 Create WO & Invoice": WO-5981 at Order Materials on the day QT-5981 was approved. */
export function womInitialState(d: WomData): WomState {
  const today = d.dates.approved;
  const book: StockBook = {
    inventory: [{ ...d.stockItem }],
    jobs: [{ id: d.jobId, number: d.wo, status: d.start, materials: d.materials.map(stockRowOf) }],
  };
  // The app tries to hold free stock for each line at creation (`_woAllocateFromInventory`): none on hand.
  woAllocateFromInventory(book, book.jobs[0]!);
  return {
    status: d.start,
    today,
    start: '',
    end: '',
    crew: '',
    pos: d.materials.map((_m, i) => womFreshPO(d, i, today)),
    poCounter: d.poCounter,
    book,
    payments: [],
    finalInvoice: false,
    completedAt: '',
    tasksDone: womTasksAtStart(d),
    noticeDismissed: '',
    note: '',
  };
}

/** A line not ordered yet, as the Order Materials window opens it (PO # "WO-5981-1", today, +14 days). */
export function womFreshPO(d: WomData, i: number, today: ISODate): WomPO {
  const def = orderMaterialsLineDefaults(d.wo, i, today);
  const m = d.materials[i]!;
  return { ordered: false, poNumber: def.poNumber, orderDate: def.orderDate, eta: def.estimatedDelivery, freight: def.freight, qty: m.quantity, cost: m.companyCost, jpo: '', received: '' };
}

// ------------------------------------------------------------- readings --

export const womJob = (s: WomState) => s.book.jobs[0]!;
export const womItem = (s: WomState) => s.book.inventory[0]!;
export const womRow = (s: WomState, i = 0) => womJob(s).materials[i]!;

export const womPaid = (s: WomState): number => round2(s.payments.reduce((a, p) => a + p.amount, 0));
/** The STORED status `recordPayment` writes (paid ≥ the stored total → paid). */
export const womInvoiceStatus = (d: WomData, s: WomState): InvoiceStatus => invoiceStatus(d.invoice.total, s.payments);
/** What the invoice screen shows as the balance (its own total, tax unrounded) — never below 0. */
export const womBalance = (d: WomData, s: WomState): number => Math.max(0, round2(d.invoice.screenTotal - womPaid(s)));

/**
 * A Paid or Cancelled work order is closed: its Installer box reads only, and "+ Add Installer"
 * (splitting the job into a second work order) is not offered either.
 */
export const womInstallerLocked = (s: Pick<WomState, 'status'>): boolean => s.status === 'paid' || s.status === 'cancelled';

/** The one status-driven control in the header for the current state. */
export function womPrimary(d: WomData, s: WomState): WoPrimary {
  return woPrimaryAction(s.status, { hasLinkedInvoice: true, anyInvoicePaid: womInvoiceStatus(d, s) === 'paid' });
}

/** On hand / Allocated / Available for the stock item, in its unit. */
export function womStock(s: WomState): { onHand: number; allocated: number; available: number; uom: string } {
  const inv = womItem(s);
  return { onHand: Number(inv.onHand) || 0, allocated: Number(inv.allocated) || 0, available: stockAvailable(inv), uom: inv.uom || '' };
}

/** "10 Cartons" — a count in the item's unit with the app's plural rule. */
export const womUnits = (n: number, uom: string): string => `${n} ${cartonUnitLabel(n, uom)}`;

/**
 * The line under a material's quantity on the paper (`woBuildMatRowHtml`): stock held for it,
 * else its PO's est. delivery, else not ordered yet.
 */
export function womChip(s: WomState, i: number): { kind: 'allocated' | 'eta' | 'none'; eta?: ISODate } {
  const row = womRow(s, i);
  if (row.allocatedFromInventory) return { kind: 'allocated' };
  const po = s.pos[i];
  if (po?.ordered && po.eta) return { kind: 'eta', eta: po.eta };
  return { kind: 'none' };
}

/** Where a line stands in the Order Materials / Manage POs window (`lockedState`). */
export function womLineFate(s: WomState, i: number): 'allocated' | 'ordered' | 'open' {
  if (womRow(s, i).allocatedFromInventory) return 'allocated';
  return s.pos[i]?.ordered ? 'ordered' : 'open';
}

/** Due now on Take Payment (`_takePayDue`): the terms on the screen's balance (total = paid + balance). */
export function womTakePayDue(d: WomData, s: WomState): Due {
  const bal = womBalance(d, s);
  return forInvoice(
    { total: d.invoice.total, payments: s.payments, downPaymentPct: d.invoice.downPaymentPct, finalInvoice: s.finalInvoice, paymentTerms: d.invoice.paymentTerms, createdAt: d.invoice.createdAt },
    noonMs(s.today),
    { total: round2(womPaid(s) + bal) },
  );
}

/** The due strip's second line: the terms' note, plus why nothing is due when that is the case. */
export function womDueNote(d: WomData, due: Due): string {
  const base = termsNote(due, fmtMoney, fmtDate, d.invoice.paymentTerms);
  if (!(due.split && due.dueNow <= 0.005)) return base;
  return base + (due.basis === 'net-pending' ? ' — nothing is due under the terms until then' : ' — nothing is due under the terms until the invoice is marked Final');
}

/** Amount Take Payment opens with: what is due now, else the whole balance. */
export function womTakePayAmount(d: WomData, s: WomState): number {
  const due = womTakePayDue(d, s);
  return due.dueNow > 0.005 ? due.dueNow : womBalance(d, s);
}

// ------------------------------------------------------------- the tasks --

export type WomTaskStatus = 'overdue' | 'today' | 'soon' | 'scheduled';

/**
 * `getTaskDueStatus` + `fmtTaskDue` for a task due at 11:59 PM on `due`, read at midday on
 * `today`: overdue once the day has passed, "today" under 24 h, "soon" under 72 h.
 */
export function womTaskDue(due: ISODate, today: ISODate): { status: WomTaskStatus; label: string } {
  const days = daysBetween(today, due);
  const status: WomTaskStatus = days < 0 ? 'overdue' : days === 0 ? 'today' : days <= 2 ? 'soon' : 'scheduled';
  const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : fmtDate(due).replace(/, \d{4}$/, '');
  return { status, label: `${day} at 11:59 PM` };
}

/** The template a job task came from: its title is "<template name> — <WO> — <customer>". */
const taskIndex = (d: Pick<WomData, 'tasks'>, name: string): number => d.tasks.findIndex((t) => t.title.split(' — ')[0] === name);

/**
 * The tasks already done when the demo opens: it opens right after "🔨 Create WO & Invoice", so the
 * work order the "Create Work Order" task asks for exists — that one is ticked off, the rest are open.
 */
export function womTasksAtStart(d: Pick<WomData, 'tasks'>): boolean[] {
  const made = taskIndex(d, 'Create Work Order');
  return d.tasks.map((_t, i) => i === made);
}

/**
 * Tick off the job task whose work a step just did, as the person doing it would ("Order
 * Materials" once every line is ordered, "Schedule Job" once the install dates are saved). The app
 * never ticks a task by itself; a task nobody ticked stays open and reads OVERDUE once its day has
 * passed, as there. Returns the line for the strip, or '' when there is nothing to tick.
 */
export function womTickTask(d: Pick<WomData, 'tasks'>, s: Pick<WomState, 'tasksDone'>, name: string): string {
  const i = taskIndex(d, name);
  if (i < 0 || s.tasksDone[i]) return '';
  s.tasksDone[i] = true;
  return `✅ Job task ticked off: ${d.tasks[i]!.title} — that work is done`;
}

/** Pending tasks by due date (renderJobDetail sorts them), each with its index into `d.tasks`. */
export function womTasks(d: WomData, s: WomState): { pending: { i: number; title: string; due: ISODate }[]; done: { i: number; title: string }[] } {
  const all = d.tasks.map((t, i) => ({ i, title: t.title, due: t.due }));
  return {
    pending: all.filter((t) => !s.tasksDone[t.i]).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.i - b.i)),
    done: all.filter((t) => s.tasksDone[t.i]).map(({ i, title }) => ({ i, title })),
  };
}

// ------------------------------------------------------------ the bell --

export type WomNoticeKind = 'job-overdue' | 'job-needs-schedule' | 'job-today' | 'job-scheduled';
export interface WomNotice {
  kind: WomNoticeKind;
  id: string;
  /** The bell row's title, as the app writes it. */
  title: string;
  /** The bell row's second line. */
  sub: string;
  /** Short words for the bell's label ("1 new — Upcoming job"). */
  label: string;
  /** The app's priority: 1 overdue, 2 needs doing today (ready to schedule, job today), 3 coming up. */
  priority: 1 | 2 | 3;
  /** The date the app stamps on the row when it has no first-seen time (`n.date`). */
  date: ISODate;
}

/**
 * The detail window's heading badge (`openNotificationDetailModal`): by priority, never by type —
 * so "Schedule: …" reads "Due today" like "Job today: …", and an upcoming job "Coming up".
 */
export function womNoticeUrgency(n: Pick<WomNotice, 'priority'>): { cls: 'overdue' | 'today' | 'soon'; label: string } {
  return n.priority === 1 ? { cls: 'overdue', label: 'Overdue' } : n.priority === 2 ? { cls: 'today', label: 'Due today' } : { cls: 'soon', label: 'Coming up' };
}

/**
 * The detail window's "Scheduled" value: the start date alone (never the range), with how far
 * it is — "(3 days ago)", "(today)", "(in 5 days)" — and "Not scheduled yet" on a "Schedule:" notice.
 */
export function womNoticeWhen(n: Pick<WomNotice, 'kind'>, s: Pick<WomState, 'start' | 'today'>): string {
  if (n.kind === 'job-needs-schedule' || !s.start) return 'Not scheduled yet';
  if (n.kind === 'job-overdue') { const days = daysBetween(s.start, s.today); return `${fmtDate(s.start)} (${days} day${days === 1 ? '' : 's'} ago)`; }
  if (n.kind === 'job-today') return `${fmtDate(s.start)} (today)`;
  const days = s.start > s.today ? daysBetween(s.today, s.start) : 0;
  return `${fmtDate(s.start)} (${days ? `in ${days} day${days === 1 ? '' : 's'}` : 'today'})`;
}

/**
 * The notice window's own date pair + "📅 Schedule" / "📅 Reschedule" / "📅 Save new date"
 * (`_ndSetJobSchedule`): start and end save as a pair; a Ready to Schedule job becomes Scheduled.
 * No installer is set here — the app leaves the crew as it was.
 */
export function womNoticeSchedule(d: WomData, s: WomState, start: ISODate | '', end: ISODate | ''): WomStep {
  if (!start) return { ok: false, toast: 'Pick a date', toastKind: 'warning' };
  const span = installSpan(start, end);
  if (span.error !== undefined) return { ok: false, toast: span.error, toastKind: 'warning' };
  s.start = start;
  s.end = end as ISODate;
  if (s.status === 'ready_to_schedule') womSetStatus(s, 'scheduled');
  const ticked = womTickTask(d, s, 'Schedule Job');
  const swept = womSweep(d, s);
  return { ok: true, toast: `📅 ${d.wo} scheduled for ${installRangeLabel(start, span.days)}`, notes: [ticked, swept].filter(Boolean) };
}

/** How far ahead the bell lists a scheduled job (the app's default look-ahead for "job-scheduled"). */
export const WOM_NOTICE_LEAD_DAYS = 7;

/**
 * The bell's notice for this job (`_buildNotifications`, jobs part, as ported in the phone app):
 * Scheduled with the start already past → "Job overdue: <address>"; Ready to Schedule →
 * "Schedule: <address>"; Scheduled and starting today → "Job today: <address>"; starting within
 * the next 7 days → "<address> — in N days" (an upcoming job). Null otherwise, or once dismissed.
 * Ids are the app's — type + job — so a dismissed notice stays gone until the job's notice changes type.
 */
export function womNotice(d: WomData, s: WomState): WomNotice | null {
  const addr = d.site.address;
  const sp = `${d.customer.name} · ${d.wo} · `;
  const crew = d.installers.find((p) => p.id === s.crew)?.name || '⚠ no crew assigned';
  let n: WomNotice | null = null;
  if (s.status === 'scheduled' && s.start && s.start < s.today) {
    const days = daysBetween(s.start, s.today);
    n = { kind: 'job-overdue', id: `job-overdue-${d.wo}`, title: `Job overdue: ${addr}`, sub: `${sp}scheduled ${days} day${days === 1 ? '' : 's'} ago — not yet complete`, label: 'Job overdue', priority: 1, date: s.start };
  } else if (s.status === 'ready_to_schedule') {
    n = { kind: 'job-needs-schedule', id: `job-needs-schedule-${d.wo}`, title: `Schedule: ${addr}`, sub: `${sp}materials ready`, label: 'Job ready to schedule', priority: 2, date: d.issued };
  } else if (s.status === 'scheduled' && s.start && s.start === s.today) {
    n = { kind: 'job-today', id: `job-today-${d.wo}`, title: `Job today: ${addr}`, sub: `${sp}${crew}`, label: 'Job today', priority: 2, date: s.today };
  } else if ((['order_materials', 'materials_ordered', 'scheduled', 'in_progress'] as WoStatus[]).includes(s.status) && s.start && s.start > s.today) {
    const days = daysBetween(s.today, s.start);
    if (days <= WOM_NOTICE_LEAD_DAYS) {
      const due = days === 1 ? 'tomorrow' : `in ${days} days`;
      n = { kind: 'job-scheduled', id: `job-scheduled-${d.wo}`, title: `${addr} — ${due}`, sub: `${sp}${crew}`, label: 'Upcoming job', priority: 3, date: s.start };
    }
  }
  return n && n.id !== s.noticeDismissed ? n : null;
}

// -------------------------------------------------------- the demo clock --

/** Midday on a demo date (the clock behind due-now and task maths). */
export function noonMs(iso: ISODate): number {
  return Date.parse(`${iso}T12:00:00Z`);
}

/** The status change itself + the stock that goes with it (`_woStockForStage`). Returns the stock used. */
export function womSetStatus(s: WomState, next: WoStatus): StockMove[] {
  const job = womJob(s);
  const from = s.status;
  s.status = next;
  job.status = next;
  return woStockForStage(s.book, job, from, s.today).used;
}

const usedLine = (used: StockMove[]): string =>
  used.map((u) => `${womUnits(u.qty, u.uom)} of ${u.name} came off stock (held for this job, now used)`).join('; ');

/**
 * Move the demo clock forward to `date` and let the app do what it does on its own on the way:
 * the deposit Chuck pays on the live invoice (story day `deposit`), the delivery of an ordered PO,
 * the install-day notice, and `_plAutoAdvanceSweep` (install ended → Final Invoice; invoice paid
 * in full → Ready to be Paid). Returns what happened, oldest first. Never goes back.
 */
export function womGoTo(d: WomData, s: WomState, date: ISODate, opts: { quietDelivery?: boolean } = {}): string[] {
  if (!date || date <= s.today) return [];
  const from = s.today;
  s.today = date;
  const out: string[] = [];
  const dep = d.invoice.deposit;
  if (!s.payments.length && d.dates.deposit > from && d.dates.deposit <= date) {
    s.payments.push({ ...dep });
    out.push(`${fmtWeekdayShort(d.dates.deposit)}: ${d.customer.name} paid the deposit on ${d.invoice.number}'s live link — ${fmtMoney(dep.amount)}, ${paymentTypeLabel(dep)}`);
  }
  const po = s.pos[0];
  if (!opts.quietDelivery && po?.ordered && !po.received && d.dates.received > from && d.dates.received <= date) {
    out.push(`${fmtWeekdayShort(d.dates.received)}: ${d.materials[0]!.vendor} delivered PO ${po.poNumber} — mark it received in 📦 Manage POs`);
  }
  const swept = womSweep(d, s);
  if (swept) out.push(swept);
  const n = womNotice(d, s);
  if (n?.kind === 'job-today') out.push(`${fmtWeekdayShort(s.today)} is install day: FloorLogic put a "Job today" notice in the 🔔 bell`);
  return out;
}

/** `_plAutoAdvanceSweep` for this job on today's date (no toast). '' when nothing moved. */
export function womSweep(d: WomData, s: WomState): string {
  const st = womInvoiceStatus(d, s);
  const days = s.start ? installSpan(s.start, s.end || s.start).days ?? 1 : null;
  const r = autoAdvance({ number: d.wo, status: s.status, scheduledDate: s.start || null, durationDays: days }, s.today, { anyPaid: st === 'paid', allPaid: st === 'paid' });
  if (!r) return '';
  // completeJob(auto) stamps the install END as the completion date and uses the stock up.
  const used = womSetStatus(s, r.status);
  if (r.completedAt) s.completedAt = r.completedAt;
  return `Overnight, FloorLogic moved it on by itself — ${r.activity.join(' · ')}${used.length ? `. ${usedLine(used)}` : ''}. Nobody clicked anything`;
}

/** The clock strip's button: the next day the story has something on, else the next day. */
export function womNextStop(d: WomData, s: WomState): { date: ISODate; label: string } {
  const t = s.today;
  const po = s.pos[0];
  const active = s.status === 'scheduled' || s.status === 'in_progress';
  if (active && po?.ordered && !po.received && d.dates.received > t && (!s.start || d.dates.received < s.start)) {
    return { date: d.dates.received, label: `Skip to ${fmtWeekdayShort(d.dates.received)} — the PO arrives` };
  }
  if (active && s.start && s.start > t) return { date: s.start, label: `Skip to ${fmtWeekdayShort(s.start)} — install day` };
  if (active && s.start) {
    const end = s.end || s.start;
    if (end >= t) {
      const after = addDays(end, 1);
      return { date: after, label: `Skip to ${fmtWeekdayShort(after)}, the day after the install` };
    }
  }
  const next = addDays(t, 1);
  return { date: next, label: 'Next day' };
}

// ------------------------------------------------------------- the steps --

export type WomStep = { ok: true; toast: string; notes: string[] } | { ok: false; toast: string; toastKind: 'warning' | 'error' };

/**
 * Order Materials → Finish (`submitOrderMaterials` + `_matMaybeAdvance`): each ticked line gets
 * the next JPO record and its PO; every line ordered moves the job on.
 */
export function womOrder(d: WomData, s: WomState, win: WomPO[], picked: number[]): WomStep {
  if (!picked.length) return { ok: false, toast: 'Tick at least one line to mark as ordered', toastKind: 'warning' };
  if (picked.some((i) => !win[i]!.poNumber)) return { ok: false, toast: 'Every selected line needs a PO #', toastKind: 'warning' };
  picked.forEach((i) => {
    const n = nextJobPONumber(s.poCounter);
    s.poCounter = n.counter;
    s.pos[i] = { ...win[i]!, ordered: true, jpo: n.number, received: '' };
    const row = womRow(s, i);
    row.poCreated = true;
    row.poNumber = s.pos[i]!.poNumber;
  });
  const linesAfter: WoMaterialLine[] = d.materials.map((m, i) => ({ quantity: m.quantity, productName: m.item, poCreated: s.pos[i]!.ordered }));
  const r = orderMaterials(s.status, d.wo, linesAfter, s.start || null, picked.length);
  if (!r.ok) return r;
  womSetStatus(s, r.status);
  const ticked = s.pos.every((p, i) => p.ordered || !!womRow(s, i).allocatedFromInventory) ? womTickTask(d, s, 'Order Materials') : '';
  return { ok: true, toast: r.toast, notes: ticked ? [ticked] : [] };
}

/**
 * "✓ Receive" on the job's PO (`markJobPOReceived` → `_jpoReceive`): the PO is in, the line is
 * ticked received and holds the stock — Allocated goes up by the PO's cartons; On Hand does not.
 */
export function womReceive(d: WomData, s: WomState, i: number): WomStep {
  const po = s.pos[i];
  if (!po?.ordered) return { ok: false, toast: 'Order this line first', toastKind: 'warning' };
  if (po.received) return { ok: false, toast: `${po.jpo} is already received`, toastKind: 'warning' };
  po.received = s.today;
  const r = receivePO(s.book, { jobId: d.jobId, matNum: d.materials[i]!.matNum, poNumber: po.poNumber, qty: po.qty }, s.today);
  const inv = womItem(s);
  const notes = r.held ? [`${womUnits(r.held, inv.uom || '')} of ${inv.productName ?? d.materials[i]!.item} held for ${d.wo}: Allocated ${r.held}, On Hand unchanged (stock that arrives for a job is held, not free)`] : [];
  return { ok: true, toast: `✓ ${po.jpo} marked received${r.createdItem ? ' · inventory item created' : ''}`, notes };
}

/**
 * The site's task line while the job waits for install dates. The app's Schedule Install window
 * opens empty ("No install dates yet.", "— Unassigned —"), so the story's dates are offered here,
 * outside the app window: any valid dates work and the story follows them. '' when not scheduling.
 */
export function womScheduleHint(d: WomData, s: WomState): string {
  if (s.status !== 'ready_to_schedule' || s.start) return '';
  const who = d.installers.find((p) => p.id === d.storyInstaller)?.name ?? '';
  if (d.dates.installStart >= s.today) {
    return `Try it: press 📅 Schedule Install. In the story the install is ${fmtWeekdayShort(d.dates.installStart)} – ${fmtWeekdayShort(d.dates.installEnd)}${who ? ` with ${who}` : ''}; pick those or any dates from ${fmtWeekdayShort(s.today)} on.`;
  }
  return `Try it: press 📅 Schedule Install and pick any install dates${who ? ` and an installer (${who} in the story)` : ''}.`;
}

/** The schedule window's Save (`saveScheduleJob`). */
export function womSchedule(d: WomData, s: WomState, input: { start: ISODate | ''; end: ISODate | ''; crew: string }): WomStep {
  const crewName = d.installers.find((p) => p.id === input.crew)?.name ?? '';
  const r = saveSchedule(s.status, d.wo, { start: input.start || null, end: input.end || null, installerId: input.crew || null, installerName: crewName || null });
  if (!r.ok) return r;
  s.start = input.start;
  s.end = input.end;
  s.crew = input.crew;
  s.noticeDismissed = '';
  womSetStatus(s, r.status);
  const ticked = womTickTask(d, s, 'Schedule Job');
  // An install that has already ended (past dates picked) is swept at once, as the app's next pass would.
  const swept = womSweep(d, s);
  return { ok: true, toast: r.toast, notes: [ticked, swept].filter(Boolean) };
}

/** "▶️ Mark In Progress" on the Job today notice (`_ndMarkJobStarted`). */
export function womStart(d: WomData, s: WomState): WomStep {
  womSetStatus(s, woTransition(s.status, { type: 'start' }));
  return { ok: true, toast: startedToast(d.wo), notes: [] };
}

/**
 * Asked before "✅ Mark Job Complete" when a line's materials are not in: ordered but the PO not
 * marked received, or never ordered and not held from stock. The app completes without a word; the
 * demo asks first (OK completes anyway, Cancel leaves the job as it is). Null when everything is in.
 */
export function womCompleteWarning(d: WomData, s: WomState): string | null {
  const out: string[] = [];
  d.materials.forEach((m, i) => {
    if (womRow(s, i).allocatedFromInventory) return;
    const po = s.pos[i];
    if (po?.ordered) { if (!po.received) out.push(`on ${po.jpo || po.poNumber}`); }
    else out.push(`for ${m.item} (never ordered)`);
  });
  if (!out.length) return null;
  const list = out.length === 1 ? out[0]! : `${out.slice(0, -1).join(', ')} and ${out[out.length - 1]!}`;
  return `Materials ${list} haven't been received yet. Mark the job complete anyway?`;
}

/** "✅ Mark Job Complete" (`completeJob`): stock used; Final Invoice, or Ready to be Paid if paid. */
export function womComplete(d: WomData, s: WomState): WomStep {
  const next = woTransition(s.status, { type: 'complete', anyInvoicePaid: womInvoiceStatus(d, s) === 'paid' });
  const used = womSetStatus(s, next);
  s.completedAt = s.today;
  return { ok: true, toast: completeToast(d.wo, next), notes: used.length ? [usedLine(used)] : [] };
}

/** The invoice window's heading word: "Final Invoice" once ☑ Final Invoice is on, else "Invoice". */
export const womInvoiceTitle = (s: Pick<WomState, 'finalInvoice'>): string => (s.finalInvoice ? 'Final Invoice' : 'Invoice');

/** "☐ / ☑ Final Invoice" on the invoice (`toggleFinalInvoice`). */
export function womToggleFinal(d: WomData, s: WomState): WomStep {
  s.finalInvoice = !s.finalInvoice;
  return {
    ok: true,
    toast: s.finalInvoice
      ? `☑ ${d.invoice.number} marked as final — the live invoice now asks for the full remaining balance`
      : `${d.invoice.number} is no longer final — the live invoice asks for the deposit portion again`,
    notes: [],
  };
}

/**
 * On this site Record Payment takes no more than the open balance: a bigger amount is refused with
 * the reason, and the window stays open. Null when the amount is fine.
 */
export function womOverpayRefusal(d: WomData, s: WomState, amount: number): string | null {
  const bal = womBalance(d, s);
  if (bal <= 0.005) return `${d.invoice.number} is paid in full — there is nothing left to pay.`;
  return round2(amount) > bal + 0.005 ? `That's more than the ${fmtMoney(bal)} balance.` : null;
}

/**
 * Take Payment → Record Payment (`recordPayment`): paid in full moves a job waiting at Final
 * Invoice to Ready to be Paid by itself.
 */
export function womRecordPayment(d: WomData, s: WomState, pay: WomPayment): WomStep {
  if (!(round2(pay.amount) > 0)) return { ok: false, toast: 'Enter valid amount', toastKind: 'warning' };
  const over = womOverpayRefusal(d, s, pay.amount);
  if (over) return { ok: false, toast: over, toastKind: 'warning' };
  s.payments.push({ ...pay, amount: round2(pay.amount) });
  if (womInvoiceStatus(d, s) === 'paid') {
    const next = woTransition(s.status, { type: 'invoicePaid' });
    if (next !== s.status) womSetStatus(s, next);
  }
  return { ok: true, toast: paymentRecordedToast(round2(pay.amount), d.invoice.number), notes: [] };
}

/**
 * The installer payout's "💾 Record Payment" (`saveTechPayment` → `_ppCreate`): labor on this work
 * order, with nothing recorded against it yet, IS the labor cost — any amount closes the work order
 * (Paid, off the board to the Archive). Without the row ticked it is a payment for other work.
 */
export function womPayout(_d: WomData, s: WomState, p: { rowTicked: boolean; rowAmount: number; otherAmount: number }): WomStep {
  const row = p.rowTicked ? round2(p.rowAmount) : 0;
  const other = round2(p.otherAmount);
  if (!(row > 0) && !(other > 0)) return { ok: false, toast: 'There is nothing to pay — tick a job or enter an amount.', toastKind: 'error' };
  const flipped = row > 0 && s.status !== 'paid' && s.status !== 'cancelled';
  if (flipped) womSetStatus(s, 'paid');
  return { ok: true, toast: `✓ Payment ${fmtMoney(round2(row + other))} recorded${flipped ? ' · 1 WO marked Paid (moved to the Archive)' : ''}`, notes: [] };
}

/** The no-installer confirm's OK (`markJobPaid`). */
export function womMarkPaid(d: WomData, s: WomState): WomStep {
  womSetStatus(s, woTransition(s.status, { type: 'markPaid' }));
  return { ok: true, toast: `Job ${d.wo} marked as Paid`, notes: [] };
}

/** Plain words for the status, for announcements. */
export const womStatusLabel = (s: WomState): string => WO_LABELS[s.status];

// ------------------------------------------------------- story days --

export type WomStepKey = 'order' | 'schedule' | 'receive' | 'complete' | 'invoice' | 'payment' | 'payout';

/**
 * The day each step happened in the story (`chain.dates`): pressing a step's button first moves
 * the demo clock there (never back). Completing uses the install's own last day.
 */
export function womStepDay(d: WomData, s: WomState, step: WomStepKey): ISODate {
  const at: Record<WomStepKey, ISODate> = {
    order: d.dates.ordered,
    schedule: d.dates.scheduled,
    receive: d.dates.received,
    complete: s.end || s.start || s.today,
    invoice: s.today,
    payment: d.dates.balance,
    payout: d.dates.payout,
  };
  return at[step] > s.today ? at[step] : s.today;
}

/** A date as the app's date inputs show it in en-US: 12/22/2026. */
export function womUsDate(iso: ISODate | '' | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${m[2]}/${m[3]}/${m[1]}` : '';
}

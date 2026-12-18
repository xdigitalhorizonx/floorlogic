/**
 * "Know the profit" — WO-5981's own Job Costing page in the 355eda6 app (renderJobCostingDetail
 * L43552), set on the chain's payout day (Tue Dec 29): IN-5981 is collected in full, the PO is on the
 * books and the work order waits at Ready to be Paid with its labor still showing the quote. The
 * visitor pays Ruben Ortiz through the app's own installer-payout window (openTechPaymentModal /
 * saveTechPayment) — the one the work order's "💰 Mark as Paid…" opens — which records the labor as
 * an actual cost, settles it on the check and closes WO-5981 as Paid.
 *
 * Also live, as in the app: 💰 Mark Paid (jcMarkGroupPaid), the bucket breakdowns
 * (openJobCostBucket), ➕ Add Cost / edit / delete (openJobCostModal, saveJobCost, deleteJobCost),
 * ☑️ Supplies (openSupplyChecklist), the paid toggle and a row's "Pay" (toggleJobCostPaid), the
 * payment window with ✏️ Edit details and Void (openPersonPaymentModal, openPersonPaymentEdit,
 * voidPersonPayment), the commission sign-off and Privacy Mode. Every figure is re-run through
 * jobFinance (src/lib/logic/job-costing.ts) and the payout book (src/lib/logic/costing-module.ts)
 * on each change. What a sample cannot do — open other pages, preview PDFs, print, upload, keep
 * drafts — answers with a one-line toast saying so. Fictional sample data; nothing is saved or sent.
 */
import gsap from 'gsap';
import {
  jobFinance, jobCostingMetrics, bucketDelta, commissionOwed, markGroupPaid, poTotal, jobCostAmount, jobCostBucket, jobCostDescription,
  jobCostRefusal, jobCostAddedToast, jobCostDeleteConfirm, jobCostPaidTitle, jobCostSubline, materialsBucketNote, laborBucketNote, marginLine,
  commissionSignOffText, commissionSignOffAllowed, commissionSignOffToast, JOB_COST_KINDS, JOB_COST_CATEGORIES, JOB_COST_METHODS,
  JOB_COST_UPDATED, JOB_COST_DELETED, JOB_COST_NEED_DESC, CARD_FEE, PRIVACY_MODE, JOB_STATUS_COLOR_NAMES, WO_LABELS, fmtMoney, fmtDate, round2,
} from '../lib/logic';
import type { JobFinance, JobCostKind, Payment, ISODate, WoStatus } from '../lib/logic';
import {
  PAY_METHODS, CHECK_HINT, isCheckMethod, suggestedCheckNumber, kindMeta, recordedTotals, laborOwed, poRecordedLine, byRecordedOrder,
  paymentPillText, paymentPillTitle, settledDeleteRefusal, settledBy, payoutLaborRows, payoutRowTicked, costPaidLabel, woMarkAsPaid,
  markJobPaid, joinPayment, jobCostCheckConfirm, updatePersonPayment, editCheckTakenConfirm, estLaborOwed, recordPersonPayment,
  paymentRecordedToast, jobCostPayNote, suppliesAddedToast, checkTakenConfirm, voidPrompt, voidPersonPayment, paymentVoidedToast,
  nextCostNumber,
} from '../lib/logic/costing-module';
import type { CmBook, CmCost, CmPayment, CmRegister, CmPaySpecLine } from '../lib/logic/costing-module';
import { iconSvg, withAppIcons } from '../data/modules/app-icons';
import { appToaster } from '../data/modules/app-toast';

// ------------------------------------------------------------------ data --

export interface JcmLine { name: string; quantity: number | '' | null; companyCost: number; retailPrice: number }
export interface JcmPO {
  id: string; number: string; poNumber: string; productName: string; style: string; color: string; vendor: string; uom: string;
  qty: number; cost: number; totalCost: number; freight: number; status: string; orderDate: ISODate;
}
export interface JcmSupply { id: string; name: string; unitCost: number; uom: string }
/** The three icons the shared map lacks, as the app draws them (icons.js: printer, caret-right-sm, dot-outline). */
export interface JcmIcons { printer: string; caret: string; dotOutline: string }
export interface JcmData {
  wo: string;
  quote: string;
  customer: string;
  address: string;
  /** Where the work order stands when the page opens. */
  status: WoStatus;
  /** The page's "today". */
  today: ISODate;
  scheduledDate: ISODate;
  rep: { name: string; rate: number };
  installer: { id: string; name: string };
  people: Array<{ id: string; name: string }>;
  vendors: string[];
  supplies: JcmSupply[];
  materials: JcmLine[];
  labors: JcmLine[];
  invoice: { number: string; subtotal: number; tax: number; total: number; status: string; payments: Payment[] };
  pos: JcmPO[];
  costs: CmCost[];
  register: CmRegister;
  icons: JcmIcons;
}
export interface JcmState {
  book: CmBook;
  /** When the commission was signed off for payout (`commissionReadyAt`). */
  signedOffAt: ISODate | null;
  privacy: boolean;
}

export function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** The app's emoji → its SVG icons (the shared map), plus the three that map lacks. */
export function jcmIcons(html: string, icons: JcmIcons): string {
  return withAppIcons(html).replace(/🖨️?/gu, icons.printer).replace(/▸/g, icons.caret).replace(/○/g, icons.dotOutline);
}

/** The work order's quoted labor (`_jobFinance`'s labor estimate: a line's qty, or 1). */
const laborQuotedOf = (d: Pick<JcmData, 'labors'>): number => round2(d.labors.reduce((s, l) => s + l.companyCost * (Number(l.quantity) || 1), 0));
const cloneBook = (b: CmBook): CmBook => JSON.parse(JSON.stringify(b)) as CmBook;

export function jcmBook(d: JcmData): CmBook {
  return {
    job: { number: d.wo, status: d.status, paidAt: null, crewId: d.installer.id, laborQuoted: laborQuotedOf(d) },
    costs: d.costs.map((c) => ({ ...c })),
    payments: [],
    register: { costNumbers: [...d.register.costNumbers], checkNumbers: [...d.register.checkNumbers], paymentNumbers: [...d.register.paymentNumbers] },
  };
}

export function jcmInitialState(d: JcmData): JcmState {
  return { book: jcmBook(d), signedOffAt: null, privacy: false };
}

/** jobFinance over the page's book: the invoice, the PO, every recorded cost and the rep. */
export function jcmFinance(d: JcmData, s: JcmState): JobFinance {
  return jobFinance({
    materials: d.materials,
    labors: d.labors,
    invoices: [{ subtotal: d.invoice.subtotal, tax: d.invoice.tax, total: d.invoice.total, payments: d.invoice.payments, status: d.invoice.status }],
    pos: d.pos.map((p) => ({ id: p.id, status: p.status, totalCost: p.totalCost, freight: p.freight })),
    costs: s.book.costs.map((c) => ({
      number: c.number, kind: c.kind, category: c.category, description: c.description, amount: c.amount, quantity: c.quantity, unitCost: c.unitCost,
      paid: c.paid, status: 'active' as const,
    })),
    reps: [d.rep],
  });
}

/** The live payment whose labor line closed the work order, if any. */
function closingPayment(book: CmBook): CmPayment | null {
  return book.payments.find((p) => p.status !== 'void' && p.lines.some((l) => !!l.closedFrom && l.jobNumber === book.job.number)) ?? null;
}

const pill = (st: WoStatus, cls = ''): string => `<span class="a-pill a-${JOB_STATUS_COLOR_NAMES[st]}${cls}">${esc(WO_LABELS[st])}</span>`;
const TONE: Record<string, string> = { blue: 'jcm-blue', red: 'jcm-red', green: 'jcm-green', amber: 'jcm-amber' };
const DTONE: Record<string, string> = { danger: 'jcm-red', success: 'jcm-green', gray: 'jcm-gray' };
const paidHow = (p: CmPayment): string => (isCheckMethod(p.method) && p.checkNumber ? `on check ${p.checkNumber}` : `by ${p.method || 'payment'}`);

// ------------------------------------------------------------ renderers --

/** The site control above the frame: the work order's own "💰 Mark as Paid…" while it waits, then what closed it. */
export function renderJcmCtl(d: JcmData, s: JcmState): string {
  const job = s.book.job;
  if (job.status === 'ready_to_be_paid') {
    return `<span class="jcm-ctl-l">On its work order, <b>${esc(d.wo)}</b> waits at Ready to be Paid — paying the installer closes it:</span>`
      + `<button type="button" class="mod-ctl-btn" data-k="wopay" data-jcm-wopay title="Record payment for this WO (and optionally bundle other WOs in the same payment)">💰 Mark as Paid…</button>`;
  }
  if (job.status === 'paid') {
    const p = closingPayment(s.book);
    // .mod-note is a flex row (icon | text): the sentence stays one item so an inline icon cannot split it.
    return p
      ? `<p class="mod-note" tabindex="-1" data-k="note">✓<span>${esc(d.wo)} is Paid: ${esc(p.number)} — ${fmtMoney(p.amount)} to ${esc(p.personName)} ${esc(paidHow(p))}. To undo it, open <span class="jcm-nobr">✓ ${esc(paymentPillText(p))}</span> under Recorded Costs and Void it.</span></p>`
      : `<p class="mod-note" tabindex="-1" data-k="note">✓<span>${esc(d.wo)} is Paid — closed without a payout, so its labor still counts at the quoted ${fmtMoney(job.laborQuoted)}.</span></p>`;
  }
  return `<span class="jcm-ctl-l"><b>${esc(d.wo)}</b> is at ${esc(WO_LABELS[job.status])}.</span>`;
}

/** The page header (L43552): back link, 🧮 address, customer · WO · status, the people, and the button row. */
export function renderJcmHead(d: JcmData, s: JcmState): string {
  const st = s.book.job.status;
  const eye = (k: string, title: string): string => `<button type="button" class="a-btn a-outline a-btn-sm jcm-eye" data-k="${k}" data-soon="pdf" title="${esc(title)}" aria-label="${esc(title)}">👁</button>`;
  return '<div class="jcm-ph"><div class="jcm-ph-l">'
    + '<div class="jcm-back"><button type="button" class="jcm-backlink" data-k="back" data-soon="list">← Job Costing</button></div>'
    + `<h4 class="jcm-h1" tabindex="-1" data-k="title">🧮 ${esc(d.address)}</h4>`
    + `<div class="jcm-sub">${esc(d.customer)} · <span class="jcm-mono">${esc(d.wo)}</span> · ${pill(st)}</div>`
    + `<div class="jcm-chips"><span class="jcm-chip" title="Sales rep: ${esc(d.rep.name)}">💼 ${esc(d.rep.name)}</span><span class="jcm-chip" title="Installer">👷 ${esc(d.installer.name)}</span></div>`
    + '</div><div class="jcm-ph-r">'
    + `<span class="jcm-hstatus">${pill(st)}</span>`
    + (st === 'ready_to_be_paid'
      ? '<button type="button" class="a-btn a-primary" data-k="markpaid" data-jcm-markpaid title="Costed and paid out — close the job; it moves off the board to Projects → Archive">💰 Mark Paid</button>'
      : '')
    + `<span class="jcm-split"><button type="button" class="a-btn a-outline a-btn-sm" data-k="wo" data-soon="wo">🔨 Work Order</button>${eye('wo-eye', `Preview the work order PDF for ${d.wo} — the same export the crew gets`)}</span>`
    + '<button type="button" class="a-btn a-outline a-btn-sm" data-k="pos" data-soon="pos" title="Reopen the materials window — add or receive POs">📦 Manage POs</button>'
    + `<span class="jcm-split"><button type="button" class="a-btn a-outline a-btn-sm" data-k="quote" data-soon="quote">📐 Quote ${esc(d.quote)}</button>${eye('quote-eye', 'Preview the quote PDF — the copy the customer was sent')}</span>`
    + `<span class="jcm-split"><button type="button" class="a-btn a-outline a-btn-sm" data-k="inv" data-soon="invoice">🧾 Invoice ${esc(d.invoice.number)}</button>${eye('inv-eye', 'Preview the invoice PDF — the copy the customer was sent')}</span>`
    + '</div></div>';
}

/** The seven-figure bar (`_jcMetricBar`, L43546); "n recorded" counts recorded costs and POs. */
export function renderJcmMetrics(d: JcmData, s: JcmState): string {
  const f = jcmFinance(d, s);
  const n = recordedTotals(s.book.costs, d.pos).n;
  return jobCostingMetrics(f, { count: n }).map((m) => `<div class="jcm-m" title="${esc(m.title)}"><div class="jcm-m-l">${esc(m.label)}</div>`
    + `<div class="jcm-m-v num${m.tone ? ' ' + TONE[m.tone] : ''}" data-m="${m.label.toLowerCase().replace(/\s+/g, '-')}">${m.private ? `<span class="is-private">${esc(m.value)}</span>` : esc(m.value)}</div>`
    + `<div class="jcm-m-n">${esc(m.note)}</div></div>`).join('');
}

/** 📐 Estimate vs Actual rows: three clickable buckets, card processing, Total Cost. */
export function renderJcmBuckets(d: JcmData, s: JcmState): string {
  const f = jcmFinance(d, s);
  const poCount = d.pos.filter((p) => p.status !== 'cancelled').length;
  const row = (key: string, label: string, est: number | null, act: number, note: string): string => {
    const dl = bucketDelta(est, act);
    return `<tr class="jcm-bk" data-bucket="${key}" title="See what makes up this line, and add to it">`
      + `<th scope="row"><button type="button" class="jcm-bk-btn" data-k="bk-${key}">${label} <span class="jcm-chev" aria-hidden="true">›</span></button>`
      + (note ? `<span class="jcm-bk-note">${esc(note)}</span>` : '') + '</th>'
      + `<td class="num jcm-est">${est == null ? '—' : fmtMoney(est)}</td><td class="num jcm-act">${fmtMoney(act)}</td><td class="num ${DTONE[dl.tone]}">${dl.text}</td></tr>`;
  };
  const tot = bucketDelta(f.estimate, f.actual);
  const fee = f.feeCost > 0.005
    ? `<tr class="jcm-bk-fee" title="What the card processor kept — ${CARD_FEE.pct}% + ${fmtMoney(CARD_FEE.fixed)} on card payments"><th scope="row"><span class="jcm-bk-lbl">💳 Card processing</span></th>`
      + `<td class="num jcm-est">—</td><td class="num jcm-act">${fmtMoney(f.feeCost)}</td><td class="num jcm-gray">—</td></tr>`
    : '';
  return row('material', '🧱 Materials', f.matQuoted, f.matCost, materialsBucketNote(f, poCount))
    + row('labor', '🔨 Labor', f.laborQuoted, f.laborCost, laborBucketNote(f))
    + row('other', '🔩 Supplies &amp; other', null, f.otherCost, 'never estimated on the work order')
    + fee
    + `<tr class="jcm-bk-total"><th scope="row">Total Cost</th><td class="num jcm-est">${fmtMoney(f.estimate)}</td><td class="num jcm-act">${fmtMoney(f.actual)}</td><td class="num ${DTONE[tot.tone]}">${tot.text}</td></tr>`;
}

/** The profit box (blurred by Privacy Mode). Like the app it lists "− Card processing" and then "− Cost", which already holds the fee. */
export function renderJcmProfit(d: JcmData, s: JcmState): string {
  const f = jcmFinance(d, s);
  const st = s.book.job.status;
  const m = marginLine(f);
  const src = (x: string): string => (x === 'invoice' ? '(invoiced)' : '(quoted)');
  const signoff = f.reps.length && f.commission > 0.005
    ? `<div class="jcm-signoff"><span>${esc(commissionSignOffText(s.signedOffAt, st))}</span>`
      + (s.signedOffAt
        ? '<button type="button" class="a-btn a-btn-sm jcm-ready is-on" data-k="signoff" data-jcm-signoff aria-pressed="true" title="Click to un-mark">✓ Ready to pay</button>'
        : commissionSignOffAllowed(st)
          ? '<button type="button" class="a-btn a-outline a-btn-sm jcm-ready" data-k="signoff" data-jcm-signoff aria-pressed="false" title="Queue this commission for the next payout run">Mark ready to pay</button>'
          : '<button type="button" class="a-btn a-outline a-btn-sm jcm-ready" data-k="signoff" disabled title="Commissions are only paid once the job is complete and the final invoice is collected in full">Mark ready to pay</button>')
      + '</div>'
    : '';
  return `<div class="jcm-pl"><span>Revenue ${src(f.revSource)}</span><span class="num">${fmtMoney(f.revenue)}</span></div>`
    + `<div class="jcm-pl" title="Collected for the state, not earned by the job — it is never part of revenue, profit or a commission basis"><span>Sales tax ${src(f.taxSource)} <small>not revenue</small></span><span class="num">${fmtMoney(f.tax)}</span></div>`
    + (f.feeCost > 0.005 ? `<div class="jcm-pl" title="Card processing kept by the processor"><span>− Card processing</span><span class="num">${fmtMoney(f.feeCost)}</span></div>` : '')
    + `<div class="jcm-pl"><span>− Cost</span><span class="num">${fmtMoney(f.actual)}</span></div>`
    + `<div class="jcm-pl jcm-pl-comm"><span>− Commission${f.reps.length ? ` <small>· ${f.reps.map((r) => esc(r.name)).join(', ')}</small>` : ''}</span><span class="num">${fmtMoney(f.commission)}</span></div>`
    + signoff
    + `<div class="jcm-jp"><span>Job Profit</span><span class="num ${f.profit >= 0 ? 'jcm-green' : 'jcm-red'}" data-m="jobprofit">${fmtMoney(f.profit)}</span></div>`
    + `<div class="jcm-mb" title="Revenue less cost, before the commission. The commission is a share OF this, so counting it again would make a job look worse the better it sold."><span>Margin before commission</span><span class="num jcm-mb-v">${m.before}${m.after ? ` <span class="jcm-after">· ${m.after}</span>` : ''}</span></div>`;
}

export function renderJcmBilling(d: JcmData, s: JcmState): string {
  const f = jcmFinance(d, s);
  return `<div class="jcm-sec">🧾 Billing · ${esc(d.invoice.number)}</div>`
    + `<div class="jcm-pl"><span>Invoiced (with tax)</span><span class="num">${fmtMoney(f.invTotal)}</span></div>`
    + `<div class="jcm-pl"><span>Collected</span><span class="num jcm-green">${fmtMoney(f.collected)}</span></div>`
    + `<div class="jcm-pl jcm-out"><span>Outstanding</span><span class="num ${f.outstanding > 0.005 ? 'jcm-red' : 'jcm-green'}">${fmtMoney(f.outstanding)}</span></div>`;
}

/** 📦 Purchase orders (L43656): PO # · product · status, goods + freight, the pencil, the footnote. */
export function renderJcmPOs(d: JcmData): string {
  if (!d.pos.length) return '';
  return '<div class="jcm-sec">📦 Purchase orders <span class="jcm-sec-sub">· click one to edit</span></div>'
    + d.pos.map((p) => {
      const tag = p.status === 'cancelled' ? 'cancelled' : p.status === 'received' ? 'received' : p.status === 'pending' ? 'not ordered' : '';
      return `<button type="button" class="jcm-po-row" data-k="po-${esc(p.id)}" data-soon="poEdit" title="Edit this purchase order">`
        + `<span class="jcm-po-t"><span>${esc(p.poNumber || p.number)} · ${esc(p.productName)}</span>${tag ? ` <span class="jcm-po-tag">· ${tag}</span>` : ''}</span>`
        + `<span class="num jcm-po-v">${fmtMoney(poTotal(p))}${p.freight > 0 ? ' <span class="jcm-gray">incl. freight</span>' : ''} <span class="jcm-gray" aria-hidden="true">✏️</span></span></button>`;
    }).join('')
    + '<p class="jcm-po-foot">Listed under Recorded Costs too — ordered material is an actual cost.</p>';
}

/** Recorded Costs' summary line (L43670). */
export function renderJcmCostsHead(d: JcmData, s: JcmState): string {
  const t = recordedTotals(s.book.costs, d.pos);
  const owed = laborOwed(s.book.costs);
  return `${fmtMoney(t.total)} total · `
    + (owed > 0.005 ? `<span class="jcm-warn" title="Labor recorded here and not paid yet">${fmtMoney(owed)} labor owed</span> · ` : '')
    + `<span title="Everything not marked paid, receipts and bills included">${fmtMoney(t.unpaid)} not marked paid</span>`
    + (t.pos ? ` · <span title="Material ordered through a purchase order">${t.pos} PO${t.pos === 1 ? '' : 's'}</span>` : '');
}

/** The Paid cell (`_jcPaidCell`): the payment's pill, a "Pay" for labor owed to a person, else the ✅ toggle. */
function paidCell(book: CmBook, c: CmCost): string {
  const k = `paycell-${esc(c.id)}`;
  const p = settledBy(book, c);
  if (p) {
    return `<button type="button" class="a-pill a-green jcm-paypill" data-k="${k}" data-jcm-payment="${esc(p.id)}" title="${esc(paymentPillTitle(p))}">✓ ${esc(paymentPillText(p))}</button>`
      + `<span class="jcm-paydate">${fmtDate(p.payDate)}</span>`;
  }
  if (!c.paid && c.kind === 'contractor' && c.contractorId) {
    return `<button type="button" class="a-btn a-outline a-btn-sm jcm-paybtn" data-k="${k}" data-jcm-pay="${esc(c.id)}" title="Pay ${esc(c.contractorName || 'them')} — this job is ticked, and anything else they are owed can go on the same check">Pay</button>`;
  }
  return `<button type="button" class="jcm-tick${c.paid ? ' is-paid' : ''}" data-k="${k}" data-jcm-tick="${esc(c.id)}" aria-pressed="${c.paid}" title="${esc(jobCostPaidTitle(c))}"><span aria-hidden="true">✅</span><span class="sr-only">Paid: ${esc(c.number)}</span></button>`
    + (c.paid && c.checkNumber ? `<span class="jcm-mono jcm-chk">#${esc(c.checkNumber)}</span>` : '');
}

/** Recorded Costs rows (`_jcRecordedRows`): every PO and every cost, newest first. */
export function renderJcmRows(d: JcmData, s: JcmState): string {
  const out: Array<{ date: string; num: string; html: string }> = [];
  for (const p of d.pos) {
    if (p.status === 'cancelled') continue;
    const l = poRecordedLine(p);
    out.push({
      date: p.orderDate, num: p.number,
      html: '<tr class="jcm-porow">'
        + `<td class="jcm-c-date"><span>${fmtDate(p.orderDate)}</span><span class="jcm-mono">${esc(p.number)}</span></td>`
        + `<td class="jcm-c-cost"><span class="jcm-cost-t"><b>📦 ${esc(p.productName)}</b> <span class="a-pill a-purple jcm-pill9" title="Ordered through a purchase order — counts in Materials">PO</span></span>`
        + `<span class="jcm-sub2"><b>${esc(l.status)}</b> · ${esc(l.detail)}</span></td>`
        + `<td class="jcm-c-who">${esc(p.vendor)}</td>`
        + `<td class="jcm-c-amt num">${fmtMoney(poTotal(p))}</td>`
        + '<td class="jcm-c-paid"><span class="jcm-nobill" title="No vendor bill is entered for this PO yet. Enter it under Accounting → Bills (or 📄 Add Bill above) to track paying it.">No bill yet</span></td>'
        + `<td class="jcm-c-act"><button type="button" class="a-btn a-outline a-btn-sm" data-k="poedit-${esc(p.id)}" data-soon="poEdit" title="Edit this purchase order" aria-label="Edit purchase order ${esc(p.poNumber || p.number)}">✏️</button></td></tr>`,
    });
  }
  for (const c of s.book.costs) {
    const k = kindMeta(c.kind);
    const sub = jobCostSubline(c);
    out.push({
      date: c.costDate, num: c.number,
      html: `<tr data-jc="${esc(c.id)}">`
        + `<td class="jcm-c-date"><span>${fmtDate(c.costDate)}</span><span class="jcm-mono">${esc(c.number)}</span></td>`
        + `<td class="jcm-c-cost"><span class="jcm-cost-t"><b>${k.icon} ${esc(c.description)}</b></span>${sub ? `<span class="jcm-sub2">${esc(sub)}</span>` : ''}</td>`
        + `<td class="jcm-c-who">${esc(c.contractorName || c.vendor || '—')}${c.notes ? `<span class="jcm-sub2">${esc(c.notes)}</span>` : ''}</td>`
        + `<td class="jcm-c-amt num">${fmtMoney(jobCostAmount(c))}</td>`
        + `<td class="jcm-c-paid">${paidCell(s.book, c)}</td>`
        + `<td class="jcm-c-act"><button type="button" class="a-btn a-outline a-btn-sm jcm-attach" data-k="att-${esc(c.id)}" data-soon="attach" title="Attach a receipt" aria-label="Attach a receipt to ${esc(c.number)}">📎<span aria-hidden="true">+</span></button>`
        + `<button type="button" class="a-btn a-outline a-btn-sm" data-k="edit-${esc(c.id)}" data-jcm-edit="${esc(c.id)}" title="Edit" aria-label="Edit ${esc(c.number)}">✏️</button></td></tr>`,
    });
  }
  if (!out.length) {
    return '<tr><td colspan="6"><div class="jcm-empty"><div class="jcm-empty-i" aria-hidden="true">🧾</div><h6>Nothing recorded yet</h6><p>Add a contractor payment, a receipt, or the misc supplies this job ate through.</p></div></td></tr>';
  }
  return byRecordedOrder(out).map((r) => r.html).join('');
}

/** The module's task line: what to try, then what was done. */
export function jcmTask(d: JcmData, s: JcmState): { done: boolean; text: string } {
  const p = s.book.job.status === 'paid' ? closingPayment(s.book) : null;
  if (p) {
    const f = jcmFinance(d, s);
    return { done: true, text: `Done: ${p.personName} paid ${fmtMoney(p.amount)} ${paidHow(p)}. ${d.wo} is Paid and its labor is actual now — margin ${f.margin.toFixed(1)}% before commission.` };
  }
  return { done: false, text: `Try it: pay ${d.installer.name}’s ${fmtMoney(laborQuotedOf(d))} labor by check — the labor turns from quoted to actual and ${d.wo} closes as Paid.` };
}

/** One sentence for screen readers after a change. */
export function jcmSummary(f: JobFinance): string {
  const v = f.actual - f.estimate;
  const dv = Math.abs(v) < 0.005 ? 'level with' : `${v > 0 ? '+' : '−'}${fmtMoney(Math.abs(v))} ${v > 0 ? 'over' : 'under'}`;
  return `Actual cost ${fmtMoney(f.actual)}, ${dv} the estimate. Margin ${f.margin.toFixed(1)}% before commission; job profit ${fmtMoney(f.profit)}.`;
}

// ---------------------------------------------------------------- island --

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const SOON: Record<string, string> = {
  app: 'That is in the app — not part of this sample.',
  list: 'The Job Costing list is in the app — not part of this sample.',
  wo: 'The work order page is in the app — not part of this sample.',
  pdf: 'PDF previews are in the app — not part of this sample.',
  pos: 'Purchase orders are managed in the app — not part of this sample.',
  quote: 'The quote page is in the app — not part of this sample.',
  invoice: 'The invoice page is in the app — not part of this sample.',
  poEdit: 'Editing purchase orders is in the app — not part of this sample.',
  quoted: 'Recording quoted materials is in the app — not part of this sample.',
  bill: 'Vendor bills are entered in the app’s Accounting — not part of this sample.',
  attach: 'Attaching receipts is in the app — not part of this sample.',
  upload: 'Uploading receipts is in the app — not part of this sample.',
  draft: 'Saving drafts is in the app — not part of this sample.',
  printRecord: 'Printing checks is in the app — Record Payment records it in this sample.',
  print: 'Printing checks is in the app — not part of this sample.',
  catalog: 'The supply catalog is in the app — not part of this sample.',
};
type BucketKey = 'material' | 'labor' | 'other';
const BUCKETS: Record<BucketKey, { icon: string; label: string; adds: JobCostKind[] }> = {
  material: { icon: '🧱', label: 'Materials', adds: ['receipt', 'freight'] },
  labor: { icon: '🔨', label: 'Labor', adds: ['contractor'] },
  other: { icon: '🔩', label: 'Supplies & other', adds: ['supply', 'other'] },
};
interface TpRow {
  key: string; kind: 'labor' | 'other'; job: boolean; amount: number; estText: string; costIds: string[];
  ticked: boolean; pre: boolean; removable: boolean; title: string; extra: string; description: string;
}

export function initJobCostingModules(): void {
  document.querySelectorAll<HTMLElement>('[data-jcm]').forEach(initOne);
}

function initOne(root: HTMLElement): void {
  if (root.dataset.jcmReady) return;
  root.dataset.jcmReady = '1';
  const dataEl = root.querySelector('[data-jcm-data]');
  if (!dataEl) return;
  const d = JSON.parse(dataEl.textContent || '{}') as JcmData;
  let s = jcmInitialState(d);
  const base = JSON.stringify(s.book);
  const ic = (h: string): string => jcmIcons(h, d.icons);
  const $ = <T extends HTMLElement = HTMLElement>(sel: string): T => root.querySelector<T>(sel)!;

  const app = $('[data-jcm-app]');
  const ctl = $('[data-jcm-ctl]');
  const head = $('[data-jcm-head]');
  const metrics = $('[data-jcm-metrics]');
  const buckets = $('[data-jcm-buckets]');
  const profit = $('[data-jcm-profitbox]');
  const billing = $('[data-jcm-billing]');
  const posEl = $('[data-jcm-pos]');
  const costsHead = $('[data-jcm-costshead]');
  const rows = $('[data-jcm-rows]');
  const twrap = $('[data-jcm-twrap]');
  const addBtn = $<HTMLButtonElement>('[data-jcm-addcost]');
  const privBtn = $<HTMLButtonElement>('[data-jcm-priv]');
  const dlg = $<HTMLDialogElement>('[data-jcm-dlg]');
  const cf = $<HTMLDialogElement>('[data-jcm-cf]');
  const toastEl = $('[data-jcm-toast]');
  const live = $('[data-jcm-live]');
  const task = $('[data-task]');
  const reset = $<HTMLButtonElement>('[data-jcm-reset]');

  const fx = { open: (_el: Element) => {}, flash: (_els: Element[]) => {} };
  gsap.matchMedia().add({ motion: '(prefers-reduced-motion: no-preference)', reduce: '(prefers-reduced-motion: reduce)' }, (ctx) => {
    const { motion } = ctx.conditions as { motion: boolean };
    if (!motion) { fx.open = () => {}; fx.flash = () => {}; return; }
    fx.open = (box) => { gsap.fromTo(box, { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' }); };
    // A changed figure washes blue for a moment (colour only — nothing moves or scales).
    fx.flash = (els) => { if (els.length) gsap.fromTo(els, { backgroundColor: 'rgba(0,116,211,.18)' }, { backgroundColor: 'rgba(0,116,211,0)', duration: 1, ease: 'power1.out', clearProps: 'backgroundColor' }); };
  });

  // The app's showToast, lifted above an open window.
  const toast = appToaster(toastEl, dlg);
  let liveTimer = 0;
  const announce = (msg: string): void => {
    window.clearTimeout(liveTimer);
    live.textContent = '';
    liveTimer = window.setTimeout(() => { live.textContent = msg; }, 80);
  };
  const inApp = (key: string): void => { const msg = SOON[key] ?? SOON.app!; toast(msg, 'info'); announce(msg); };
  const titleEl = (): HTMLElement | null => head.querySelector<HTMLElement>('[data-k="title"]');
  const fallbackFocus = (): HTMLElement | null => ctl.querySelector<HTMLElement>('.mod-note') ?? titleEl();
  const dirty = (): boolean => JSON.stringify(s.book) !== base || !!s.signedOffAt || s.privacy;

  // ---- render: every region from the state; focus stays on the control with the same key ----
  function syncWrap(): void {
    const over = twrap.scrollWidth > twrap.clientWidth + 1;
    if (over) { twrap.setAttribute('role', 'region'); twrap.setAttribute('aria-label', 'Recorded costs — scrolls sideways'); twrap.tabIndex = 0; }
    else { twrap.removeAttribute('role'); twrap.removeAttribute('aria-label'); twrap.removeAttribute('tabindex'); }
  }
  function render(prev: JobFinance | null): void {
    const ae = document.activeElement as HTMLElement | null;
    const inDlg = !!ae && (dlg.contains(ae) || cf.contains(ae));
    const key = ae && !inDlg && root.contains(ae) ? (ae.closest<HTMLElement>('[data-k]')?.dataset.k ?? null) : null;
    const f = jcmFinance(d, s);
    ctl.innerHTML = ic(renderJcmCtl(d, s));
    head.innerHTML = ic(renderJcmHead(d, s));
    metrics.innerHTML = renderJcmMetrics(d, s);
    buckets.innerHTML = ic(renderJcmBuckets(d, s));
    profit.innerHTML = ic(renderJcmProfit(d, s));
    profit.classList.toggle('is-loss', f.profit < 0);
    billing.innerHTML = ic(renderJcmBilling(d, s));
    posEl.innerHTML = ic(renderJcmPOs(d));
    costsHead.innerHTML = renderJcmCostsHead(d, s);
    rows.innerHTML = ic(renderJcmRows(d, s));
    const t = jcmTask(d, s);
    task.textContent = t.text;
    task.classList.toggle('is-done', t.done);
    reset.hidden = !dirty();
    if (key) {
      const el = root.querySelector<HTMLElement>(`[data-k="${key}"]`);
      if (el && document.activeElement !== el) el.focus({ preventScroll: true });
    }
    if (prev) {
      const moved: Element[] = [];
      const pairs: Array<[string, number, number]> = [['actual', prev.actual, f.actual], ['variance', prev.variance, f.variance], ['margin', prev.margin, f.margin], ['profit', prev.profit, f.profit]];
      for (const [k, a, b] of pairs) if (Math.abs(a - b) > 0.0001) { const el = metrics.querySelector(`[data-m="${k}"]`)?.parentElement; if (el) moved.push(el); }
      const bk: Array<[string, number, number]> = [['material', prev.matCost, f.matCost], ['labor', prev.laborCost, f.laborCost], ['other', prev.otherCost, f.otherCost]];
      for (const [k, a, b] of bk) if (Math.abs(a - b) > 0.0001) { const el = buckets.querySelector(`[data-bucket="${k}"]`); if (el) moved.push(el); }
      fx.flash(moved);
    }
    syncWrap();
  }

  // ---- the app's windows: a native modal <dialog> (page inert, Esc closes), focus back to the opener ----
  let opener: HTMLElement | null = null;
  let openerKey: string | null = null;
  function openModal(html: string, opts: { width?: number; focus?: string } = {}): HTMLElement {
    const wasOpen = dlg.open;
    if (!wasOpen) {
      const ae = document.activeElement as HTMLElement | null;
      opener = ae && ae !== document.body && root.contains(ae) ? ae : null;
      openerKey = opener?.closest<HTMLElement>('[data-k]')?.dataset.k ?? null;
    }
    dlg.style.setProperty('--dlg-w', `${opts.width ?? 480}px`);
    dlg.setAttribute('aria-labelledby', 'jcm-dlg-t');
    dlg.innerHTML = `<div class="a-dlg">${ic(html)}</div>`;
    if (!wasOpen) dlg.showModal();
    const box = dlg.querySelector<HTMLElement>('.a-dlg')!;
    if (!wasOpen) fx.open(box);
    const first = (opts.focus ? box.querySelector<HTMLElement>(opts.focus) : null) ?? box.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus({ preventScroll: true });
    return box;
  }
  function closeModal(restore = true, to: HTMLElement | null = null): void {
    if (!dlg.open) return;
    dlg.close();
    dlg.innerHTML = '';
    if (!restore) return;
    const back = to
      ?? (opener && opener.isConnected ? opener : null)
      ?? (openerKey ? root.querySelector<HTMLElement>(`[data-k="${openerKey}"]`) : null)
      ?? fallbackFocus();
    back?.focus({ preventScroll: true });
  }
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeModal(); });
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) closeModal(); });
  dlg.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-close]')) { closeModal(); return; }
    const soon = t.closest<HTMLElement>('[data-soon]');
    if (soon) { inApp(soon.dataset.soon || 'app'); return; }
    const cal = t.closest<HTMLElement>('[data-cal]');
    if (cal) {
      const inp = cal.parentElement?.querySelector<HTMLInputElement>('input[type="date"]');
      if (inp) { try { inp.showPicker(); } catch { inp.focus(); } }
    }
  });

  // ---- the browser's confirm / prompt / alert, drawn as the app's window over whatever is open ----
  let cfResolve: ((v: string | null) => void) | null = null;
  let cfReturn: HTMLElement | null = null;
  function cfFinish(v: string | null): void {
    const r = cfResolve;
    cfResolve = null;
    if (cf.open) cf.close();
    cf.innerHTML = '';
    if (cfReturn && cfReturn.isConnected) cfReturn.focus({ preventScroll: true });
    cfReturn = null;
    r?.(v);
  }
  function ask(kind: 'confirm' | 'prompt' | 'alert', msg: string, label = ''): Promise<string | null> {
    if (cfResolve) cfFinish(null);
    return new Promise((resolve) => {
      cfResolve = resolve;
      cfReturn = document.activeElement as HTMLElement | null;
      const [first = '', ...rest] = msg.split('\n\n');
      cf.style.setProperty('--dlg-w', '460px');
      cf.innerHTML = `<div class="a-dlg"><div class="a-dlg-h"><h4 id="jcm-cf-t">${esc(first)}</h4></div>`
        + (rest.length || kind === 'prompt'
          ? `<div class="a-dlg-b" id="jcm-cf-d">${rest.map((p) => `<p class="jcm-cf-p">${esc(p)}</p>`).join('')}`
            + (kind === 'prompt' ? `<div class="a-field"><label class="a-flabel" for="jcm-cf-in">${esc(label)}</label><input id="jcm-cf-in" class="a-input" data-cf-input maxlength="200" autocomplete="off"></div>` : '')
            + '</div>'
          : '')
        + `<div class="a-dlg-f">${kind === 'alert' ? '' : '<button type="button" class="a-btn a-outline" data-cf="cancel">Cancel</button>'}<button type="button" class="a-btn a-primary" data-cf="ok">OK</button></div></div>`;
      if (rest.length) cf.setAttribute('aria-describedby', 'jcm-cf-d'); else cf.removeAttribute('aria-describedby');
      cf.showModal();
      (cf.querySelector<HTMLElement>('[data-cf-input]') ?? cf.querySelector<HTMLElement>('[data-cf="ok"]'))?.focus();
    });
  }
  cf.addEventListener('cancel', (e) => { e.preventDefault(); cfFinish(null); });
  cf.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cf]');
    if (!b) return;
    if (b.dataset.cf === 'ok') cfFinish(cf.querySelector<HTMLInputElement>('[data-cf-input]')?.value ?? 'ok');
    else cfFinish(null);
  });
  cf.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (e.key === 'Enter' && t.matches('[data-cf-input]')) { e.preventDefault(); cfFinish((t as HTMLInputElement).value); }
  });
  const confirmAsk = (msg: string): Promise<boolean> => ask('confirm', msg).then((v) => v !== null);
  const promptAsk = (msg: string, label: string): Promise<string | null> => ask('prompt', msg, label);
  const alertAsk = (msg: string): Promise<unknown> => ask('alert', msg);

  function commit(book: CmBook, prev: JobFinance): void {
    s = { ...s, book };
    render(prev);
  }

  // ---- 💰 Mark Paid (header, `jcMarkGroupPaid`) ----
  async function markPaid(): Promise<void> {
    const f = jcmFinance(d, s);
    const owed = commissionOwed(f.commission, [{ commissionPaidAt: null, repRates: [d.rep.rate] }]);
    const step = markGroupPaid([{ number: d.wo, status: s.book.job.status }], owed);
    if (!step.ok) { toast(step.toast, step.toastKind); announce(step.toast); return; }
    if (step.confirm && !(await confirmAsk(step.confirm))) return;
    commit(markJobPaid(s.book, d.today), f);
    toast(step.toast);
    announce(`${step.toast}.`);
    fallbackFocus()?.focus({ preventScroll: true });
  }

  // ---- the work order's "💰 Mark as Paid…" (`openWOPaymentModal`) ----
  async function woPay(): Promise<void> {
    const r = woMarkAsPaid(s.book, d.installer);
    if (r.open) { openPayout({ preselect: true }); return; }
    if (!(await confirmAsk(r.confirm))) return;
    commit(markJobPaid(s.book, d.today), jcmFinance(d, s));
    toast(r.toast);
    announce(`${r.toast}.`);
    fallbackFocus()?.focus({ preventScroll: true });
  }

  // ---- the installer payout window (`openTechPaymentModal`, `_tpayRowHTML`, `saveTechPayment`) ----
  function openPayout(opts: { preselect: boolean; onlyCostIds?: string[] }): void {
    const person = d.installer;
    const book = s.book;
    const job = book.job;
    const owed = estLaborOwed(book, person.id);
    const suggested = suggestedCheckNumber(book);
    const tpRows: TpRow[] = payoutLaborRows(book, person.id, opts).map((r, i) => ({
      key: 'l' + i, kind: 'labor', job: true, amount: r.amount, estText: r.estText, costIds: r.costIds, ticked: payoutRowTicked(r, opts),
      pre: r.preselected, removable: false, title: '', extra: r.note, description: '',
    }));
    const mine = book.payments.filter((p) => p.personId === person.id);
    const payee = mine.length ? (mine[mine.length - 1]!.payee || person.name) : person.name;
    let autoRef = '';
    let seq = 0;
    let picked = false;
    const rowHtml = (r: TpRow): string => {
      const headHtml = r.job
        ? `<strong>📍 ${esc(d.address)}</strong><span class="jcm-mono">${esc(job.number)}</span>${pill(job.status, ' jcm-pill9')}${r.pre ? '<span class="jcm-thiswo">▸ THIS WO</span>' : ''}`
        : `<strong>${esc(r.title || 'Not tied to a job')}</strong>`;
      const sub = r.job ? [d.customer, r.extra, d.scheduledDate ? 'Scheduled ' + fmtDate(d.scheduledDate) : ''].filter(Boolean).join(' · ') : r.extra;
      const label = r.job ? job.number : (r.title || 'this line');
      return `<div class="jcm-tp-row${r.pre ? ' is-pre' : ''}" data-tp-row="${r.key}">`
        + `<label class="jcm-tp-lab"><input type="checkbox" data-tp-tick${r.ticked ? ' checked' : ''}><span class="jcm-tp-txt"><span class="jcm-tp-head">${headHtml}</span>${sub ? `<span class="jcm-tp-sub">${esc(sub)}</span>` : ''}</span></label>`
        + `<div class="jcm-tp-amt"><span class="jcm-tp-cur"><span aria-hidden="true">$</span><input type="number" class="a-input num" step="0.01" min="0" data-tp-rowamt value="${r.amount.toFixed(2)}" aria-label="Amount for ${esc(label)}">`
        + (r.removable ? '<button type="button" class="a-btn a-outline a-btn-sm jcm-tp-x" data-tp-remove title="Remove this line" aria-label="Remove this line">✕</button>' : '')
        + '</span>'
        + (r.estText ? `<span class="jcm-tp-est" data-est="${r.amount}">${esc(r.estText)}</span>` : '')
        + '</div></div>';
    };
    const has = tpRows.length > 0;
    const html = `<div class="a-dlg-h"><h4 id="jcm-dlg-t">💵 Add Payment — ${esc(person.name)}</h4><button type="button" class="a-x" data-close aria-label="Close">✕</button></div>`
      + '<div class="a-dlg-b">'
      + '<div class="jcm-tp-strip"><div><div class="jcm-tp-k" title="What is recorded against each job in Job Costing, and the work order\'s quoted labor where nothing is recorded yet — the actual payout is whatever you type on each row">Est. Labor Owed</div>'
      + `<div class="jcm-tp-big num">${fmtMoney(owed)}</div></div>`
      + '<div class="jcm-tp-selw"><div class="jcm-tp-k">Selected</div><div class="jcm-tp-big num jcm-green" data-tp-sel>$0.00</div></div></div>'
      + '<div class="a-row2"><div class="a-field"><label class="a-flabel" for="jcm-tp-amt">Amount <span class="a-req">*</span></label>'
      + `<span class="jcm-money"><span aria-hidden="true">$</span><input id="jcm-tp-amt" class="a-input num" type="number" step="0.01" min="0.01" placeholder="0.00" value="${owed.toFixed(2)}" data-tp-amt aria-describedby="jcm-tp-amth"></span>`
      + '<span class="a-help" id="jcm-tp-amth" data-tp-amth hidden>The total of the rows ticked below — change a row to change it.</span></div>'
      + `<div class="a-field"><label class="a-flabel" for="jcm-tp-method">Method</label><select id="jcm-tp-method" class="a-select" data-tp-method>${PAY_METHODS.map((m) => `<option>${esc(m)}</option>`).join('')}</select></div></div>`
      + `<div class="a-row2"><div class="a-field"><label class="a-flabel" for="jcm-tp-date">Date</label><input id="jcm-tp-date" class="a-input" type="date" value="${esc(d.today)}" data-tp-date></div>`
      + '<div class="a-field"><label class="a-flabel" for="jcm-tp-ref">Check # / Reference</label><input id="jcm-tp-ref" class="a-input" placeholder="Optional" autocomplete="off" data-tp-ref aria-describedby="jcm-tp-refh">'
      + `<span class="a-help" id="jcm-tp-refh" data-tp-refh hidden>${esc(CHECK_HINT)}</span></div></div>`
      + '<div class="jcm-tp-for">'
      + (has
        ? '<div class="jcm-tp-forh"><span class="a-flabel" id="jcm-tp-forl">What is this paying for? <span class="jcm-tp-forsub">(labor closes a work order that is at Ready to be Paid; commission clears the sign-off and leaves the work order alone)</span></span>'
          + '<span class="jcm-tp-all"><button type="button" class="a-btn a-outline a-btn-sm" data-tp-all>Select all</button><button type="button" class="a-btn a-outline a-btn-sm" data-tp-clear>Clear</button></span></div>'
        : '<div class="jcm-tp-none" data-tp-none>Nothing outstanding — no labor recorded or quoted on an open work order, and no commissions signed off. Sign one off on a job\'s <strong>Job Costing</strong> screen or in Accounting → Commissions. Payment will be recorded as general, unless you add a job below.</div>')
      + `<div class="jcm-tp-jobs" role="group" aria-label="What this payment covers" data-tp-jobs${has ? '' : ' hidden'}>`
      + (has ? `<div class="jcm-tp-lh">🔨 Labor — assigned work orders${owed <= 0.005 ? ' (nothing outstanding)' : ''}</div>${tpRows.map(rowHtml).join('')}` : '')
      + '<div data-tp-extra></div></div>'
      + '<div class="jcm-tp-add"><span class="jcm-tp-q"><span class="jcm-tp-qi" aria-hidden="true">🔍</span>'
      + '<input type="search" class="a-input" data-tp-q placeholder="Another job: street, WO # or customer" title="Another job this payment covers. Leave it empty for money not tied to a job." role="combobox" aria-autocomplete="list" aria-controls="jcm-tp-list" aria-expanded="false" aria-label="Another job this payment covers" autocomplete="off"></span>'
      + '<input class="a-input jcm-tp-desc" data-tp-desc placeholder="What for (optional)" aria-label="What for (optional)" autocomplete="off">'
      + '<input type="number" class="a-input num jcm-tp-addamt" step="0.01" min="0" data-tp-addamt placeholder="0.00" aria-label="Amount for the added line">'
      + '<button type="button" class="a-btn a-outline a-btn-sm" data-tp-add>+ Add line</button></div>'
      + '<div class="jcm-tp-list" id="jcm-tp-list" role="listbox" aria-label="Matching jobs" data-tp-list hidden></div></div>'
      + '<div class="a-row2"><div class="a-field"><label class="a-flabel" for="jcm-tp-payee">Pay to the order of</label>'
      + `<input id="jcm-tp-payee" class="a-input" value="${esc(payee)}" placeholder="${esc(person.name)}" data-tp-payee aria-describedby="jcm-tp-payeeh" autocomplete="off">`
      + '<span class="a-help" id="jcm-tp-payeeh">Printed on the check — change it if they are paid under a business name.</span></div>'
      + '<div class="a-field"><label class="a-flabel" for="jcm-tp-memo">Memo</label><input id="jcm-tp-memo" class="a-input" maxlength="60" placeholder="Prints on the check (optional)" data-tp-memo aria-describedby="jcm-tp-memoh" autocomplete="off">'
      + '<span class="a-help" id="jcm-tp-memoh">Can show through a window envelope — nothing private.</span></div></div>'
      + '<div class="a-field"><label class="a-flabel" for="jcm-tp-notes">Notes</label><textarea id="jcm-tp-notes" class="a-input" rows="2" placeholder="Payment period, job reference, etc." data-tp-notes></textarea></div>'
      + '</div>'
      + '<div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-close>Cancel</button>'
      + '<button type="button" class="a-btn a-outline" data-soon="draft" title="Keep it to finish later — nothing is paid, no check number is used">📝 Save draft</button>'
      + '<button type="button" class="a-btn a-outline" data-tp-print data-soon="printRecord" title="Record it, then open the check to print">🖨️ Record &amp; Print Check</button>'
      + '<button type="button" class="a-btn a-primary" data-tp-save>💾 Record Payment</button></div>';
    const box = openModal(html, { width: 640, focus: '[data-tp-amt]' });
    const g = <T extends HTMLElement = HTMLElement>(sel: string): T => box.querySelector<T>(sel)!;
    const amtIn = g<HTMLInputElement>('[data-tp-amt]');
    const methodSel = g<HTMLSelectElement>('[data-tp-method]');
    const refIn = g<HTMLInputElement>('[data-tp-ref]');
    const qIn = g<HTMLInputElement>('[data-tp-q]');
    const list = g('[data-tp-list]');
    const descIn = g<HTMLInputElement>('[data-tp-desc]');
    const addAmt = g<HTMLInputElement>('[data-tp-addamt]');

    const updateTotals = (): void => {
      let t = 0;
      let n = 0;
      box.querySelectorAll<HTMLElement>('[data-tp-row]').forEach((el) => {
        const v = round2(parseFloat(el.querySelector<HTMLInputElement>('[data-tp-rowamt]')!.value) || 0);
        if (el.querySelector<HTMLInputElement>('[data-tp-tick]')!.checked) { t += v; n++; }
        const est = el.querySelector<HTMLElement>('.jcm-tp-est');
        if (est) est.classList.toggle('is-off', Math.abs(v - Number(est.dataset.est)) > 0.005);
      });
      t = round2(t);
      g('[data-tp-sel]').textContent = fmtMoney(t);
      amtIn.value = t > 0 ? t.toFixed(2) : '';
      amtIn.readOnly = n > 0;
      amtIn.classList.toggle('is-ro', n > 0);
      g('[data-tp-amth]').hidden = !(n > 0);
    };
    const methodChanged = (): void => {
      const check = isCheckMethod(methodSel.value);
      if (check && !refIn.value && suggested) { refIn.value = suggested; autoRef = suggested; }
      else if (!check && autoRef && refIn.value === autoRef) refIn.value = '';
      refIn.placeholder = check ? 'The number on the check' : 'Optional';
      g('[data-tp-refh]').hidden = !(check && !!suggested);
      g('[data-tp-print]').hidden = !check;
    };

    // The job picker (`_ppJobSearch`): the one job on this page, matched on street, WO # or customer.
    let active = -1;
    const closeList = (): void => { list.hidden = true; list.innerHTML = ''; qIn.setAttribute('aria-expanded', 'false'); qIn.removeAttribute('aria-activedescendant'); active = -1; };
    const openList = (): void => {
      const v = qIn.value.trim();
      if (!v) { closeList(); return; }
      const toks = v.toLowerCase().split(/\s+/).filter(Boolean);
      const hay = `${d.address} ${d.wo} ${d.customer}`.toLowerCase();
      if (job.status !== 'cancelled' && toks.every((t) => hay.includes(t))) {
        active = 0;
        list.innerHTML = ic(`<div role="option" id="jcm-tp-opt0" class="jcm-tp-opt is-active" aria-selected="true" data-tp-opt><span class="jcm-tp-head"><strong>📍 ${esc(d.address)}</strong><span class="jcm-mono">${esc(d.wo)}</span>${pill(job.status, ' jcm-pill9')}</span>`
          + `<span class="jcm-tp-sub">${esc(d.customer)}${d.scheduledDate ? ' · Scheduled ' + fmtDate(d.scheduledDate) : ''}</span></div>`);
        qIn.setAttribute('aria-activedescendant', 'jcm-tp-opt0');
      } else {
        active = -1;
        list.innerHTML = `<div class="jcm-tp-nomatch" role="option" aria-disabled="true" aria-selected="false">No open job matches “${esc(v)}”. Try part of the street, the WO number or the customer's name.</div>`;
        qIn.removeAttribute('aria-activedescendant');
      }
      list.hidden = false;
      qIn.setAttribute('aria-expanded', 'true');
    };
    const choose = (): void => { qIn.value = `${d.address} · ${d.wo}`; picked = true; closeList(); addAmt.focus(); };
    qIn.addEventListener('input', () => { picked = false; openList(); });
    qIn.addEventListener('keydown', (e) => {
      const open = !list.hidden;
      if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); closeList(); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) openList(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); return; }
      if (e.key === 'Enter') { e.preventDefault(); if (open && active >= 0) choose(); }
    });
    qIn.addEventListener('blur', () => { window.setTimeout(() => { if (document.activeElement !== qIn) closeList(); }, 180); });
    list.addEventListener('mousedown', (e) => { if ((e.target as HTMLElement).closest('[data-tp-opt]')) { e.preventDefault(); choose(); } });

    const addRow = (r: TpRow): void => {
      tpRows.push(r);
      g('[data-tp-extra]').insertAdjacentHTML('beforeend', ic(rowHtml(r)));
    };
    const addLine = (): void => {
      const qv = qIn.value.trim();
      const desc = descIn.value.trim();
      const amt = round2(parseFloat(addAmt.value) || 0);
      if (!picked && qv) { toast('Pick the job from the list — or clear the search box for money not tied to a job', 'error'); openList(); qIn.focus(); return; }
      if (!(amt > 0)) { toast('Enter the amount for this line', 'error'); addAmt.focus(); return; }
      if (picked) {
        const listed = tpRows.find((r) => r.job);
        const el = listed ? box.querySelector<HTMLElement>(`[data-tp-row="${listed.key}"]`) : null;
        if (el) {
          el.querySelector<HTMLInputElement>('[data-tp-tick]')!.checked = true;
          el.querySelector<HTMLInputElement>('[data-tp-rowamt]')!.value = amt.toFixed(2);
          toast('That job was already listed — it is ticked with this amount', 'info');
        } else {
          addRow({ key: 'x' + (++seq), kind: 'labor', job: true, amount: amt, estText: 'added', costIds: [], ticked: true, pre: false, removable: true, title: desc || 'Not tied to a job', extra: desc || 'Added to this payment', description: desc });
        }
      } else {
        addRow({ key: 'x' + (++seq), kind: 'other', job: false, amount: amt, estText: '', costIds: [], ticked: true, pre: false, removable: true, title: desc || 'Not tied to a job', extra: 'Not tied to a job', description: desc || 'Payment' });
      }
      g('[data-tp-jobs]').hidden = false;
      const none = box.querySelector<HTMLElement>('[data-tp-none]');
      if (none) none.hidden = true;
      qIn.value = ''; descIn.value = ''; addAmt.value = ''; picked = false;
      updateTotals();
      qIn.focus();
    };
    addAmt.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addLine(); } });

    const save = async (): Promise<void> => {
      const lines: CmPaySpecLine[] = [];
      for (const r of tpRows) {
        const el = box.querySelector<HTMLElement>(`[data-tp-row="${r.key}"]`);
        if (!el || !el.querySelector<HTMLInputElement>('[data-tp-tick]')!.checked) continue;
        const amount = round2(parseFloat(el.querySelector<HTMLInputElement>('[data-tp-rowamt]')!.value) || 0);
        if (!(amount > 0)) continue;
        if (r.kind === 'labor') lines.push({ kind: 'labor', amount, costIds: r.costIds, close: job.status === 'ready_to_be_paid' || opts.preselect, ...(r.description ? { description: r.description } : {}) });
        else lines.push({ kind: 'other', amount, description: r.description || 'Payment' });
      }
      if (!lines.length) {
        const amt = parseFloat(amtIn.value);
        if (!(amt > 0)) { await alertAsk('Enter a valid amount'); amtIn.focus(); return; }
        lines.push({ kind: 'other', amount: round2(amt), description: 'General payment' });
      }
      const method = methodSel.value;
      const ref = refIn.value.trim();
      const dup = checkTakenConfirm(s.book, method, ref);
      if (dup && !(await confirmAsk(dup))) return;
      const r = recordPersonPayment(s.book, {
        personId: person.id, personName: person.name, date: g<HTMLInputElement>('[data-tp-date]').value || d.today, method, ref,
        payee: g<HTMLInputElement>('[data-tp-payee]').value, memo: g<HTMLInputElement>('[data-tp-memo]').value, notes: g<HTMLTextAreaElement>('[data-tp-notes]').value,
        source: 'manual', today: d.today, lines,
      });
      if ('error' in r) { toast(r.error, 'error'); return; }
      commit(r.book, jcmFinance(d, s));
      closeModal(true);
      const msg = paymentRecordedToast(r);
      toast(msg);
      announce(`${msg}. ${jcmSummary(jcmFinance(d, s))}`);
    };

    box.addEventListener('change', (e) => {
      const t = e.target as HTMLElement;
      if (t.matches('[data-tp-tick]')) updateTotals();
      else if (t.matches('[data-tp-method]')) methodChanged();
    });
    box.addEventListener('input', (e) => { if ((e.target as HTMLElement).matches('[data-tp-rowamt]')) updateTotals(); });
    box.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-tp-all]') || t.closest('[data-tp-clear]')) {
        const on = !!t.closest('[data-tp-all]');
        box.querySelectorAll<HTMLInputElement>('[data-tp-tick]').forEach((c) => { if (!c.disabled) c.checked = on; });
        updateTotals();
        return;
      }
      const rm = t.closest<HTMLElement>('[data-tp-remove]');
      if (rm) {
        const el = rm.closest<HTMLElement>('[data-tp-row]')!;
        const i = tpRows.findIndex((r) => r.key === el.dataset.tpRow);
        if (i >= 0) tpRows.splice(i, 1);
        el.remove();
        updateTotals();
        qIn.focus();
        return;
      }
      if (t.closest('[data-tp-add]')) { addLine(); return; }
      if (t.closest('[data-tp-save]')) void save();
    });
    updateTotals();
    methodChanged();
  }

  // ---- a payment (`openPersonPaymentModal`), its ✏️ Edit details, and Void ----
  function openPayment(id: string): void {
    const p = s.book.payments.find((x) => x.id === id);
    if (!p) return;
    const isVoid = p.status === 'void';
    const isCheck = isCheckMethod(p.method);
    const ref = isCheck ? p.checkNumber : p.reference;
    const badge = isVoid ? '<span class="a-pill a-gray jcm-pill9">Void</span>'
      : isCheck && p.checkNumber ? '<span class="a-pill a-amber jcm-pill9" title="No check has been printed from this payment">Not printed</span>' : '';
    const cell = (k: string, v: string): string => `<div class="jcm-pp-c"><div class="jcm-pp-k">${k}</div><div class="jcm-pp-v">${v}</div></div>`;
    const lines = p.lines.map((l) => '<tr>'
      + `<td>${l.kind === 'labor' && l.jobNumber ? `<button type="button" class="jcm-pp-job" data-pp-job>📍 ${esc(d.address)}</button> <span class="jcm-mono">${esc(l.jobNumber)}</span>` : '<span class="jcm-gray">—</span>'}</td>`
      + `<td class="jcm-pp-for">${l.kind === 'labor' ? '<span class="a-pill a-blue jcm-pill9">Labor</span>' : '<span class="a-pill a-gray jcm-pill9">Other</span>'} <span class="jcm-gray">${esc(l.description || (l.kind === 'labor' ? 'Labor' : 'Payment'))}</span></td>`
      + `<td class="num jcm-pp-a">${fmtMoney(l.amount)}</td></tr>`).join('');
    const html = `<div class="a-dlg-h"><h4 id="jcm-dlg-t">💵 Payment ${esc(p.number)} — ${esc(p.personName)}</h4><button type="button" class="a-x" data-close aria-label="Close">✕</button></div>`
      + '<div class="a-dlg-b">'
      + (isVoid ? `<div class="jcm-pp-void"><strong>Void${p.voidedAt ? ' since ' + fmtDate(p.voidedAt) : ''}.</strong> Nothing below counts as paid any more${p.voidReason ? ' — ' + esc(p.voidReason) : ''}.</div>` : '')
      + `<div class="jcm-pp-grid">${cell('Amount', `<span class="jcm-pp-big num${isVoid ? ' is-void' : ''}">${fmtMoney(p.amount)}</span>`)}${cell('Date', fmtDate(p.payDate))}${cell('Method', esc(p.method || '—'))}`
      + cell(isCheck ? 'Check #' : 'Reference', `${ref ? `<span class="jcm-mono jcm-pp-ref">${esc(ref)}</span>` : '—'} ${badge}`)
      + (p.payee ? cell('Pay to the order of', esc(p.payee)) : '') + '</div>'
      + `<table class="jcm-pp-t"><thead><tr><th scope="col">Job</th><th scope="col">For</th><th scope="col" class="r">Amount</th></tr></thead><tbody>${lines || '<tr><td colspan="3" class="jcm-gray">Nothing listed.</td></tr>'}</tbody></table>`
      + (p.memo ? `<p class="jcm-pp-memo"><strong>Memo:</strong> ${esc(p.memo)}</p>` : '')
      + (p.notes ? `<p class="jcm-pp-notes">${esc(p.notes)}</p>` : '')
      + `<p class="jcm-pp-rec">Recorded ${fmtDate(p.createdAt)}</p></div>`
      + '<div class="a-dlg-f">'
      + (isVoid ? '' : '<button type="button" class="a-btn a-danger jcm-mr-auto" data-pp-void title="The labor goes back to owed; the check number stays on file as void">Void</button>')
      + '<button type="button" class="a-btn a-outline" data-close>Close</button>'
      + (isVoid ? '' : '<button type="button" class="a-btn a-outline" data-pp-edit>✏️ Edit details</button>')
      + (!isVoid && isCheck ? '<button type="button" class="a-btn a-primary" data-soon="print">🖨️ Print check</button>' : '')
      + '</div>';
    const box = openModal(html, { width: 640, focus: '[data-close].a-btn' });
    box.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-pp-job]')) { closeModal(true, titleEl()); return; }
      if (t.closest('[data-pp-edit]')) { openPaymentEdit(p.id); return; }
      if (t.closest('[data-pp-void]')) void doVoid(p);
    });
  }
  async function doVoid(p: CmPayment): Promise<void> {
    const reason = await promptAsk(voidPrompt(p), 'Reason (optional)');
    if (reason === null) return;
    const r = voidPersonPayment(s.book, p.id, reason, d.today);
    if ('error' in r) { toast(r.error, 'info'); return; }
    commit(r.book, jcmFinance(d, s));
    closeModal(true);
    const msg = paymentVoidedToast(r);
    toast(msg);
    announce(`${msg}. ${jcmSummary(jcmFinance(d, s))}`);
  }
  function openPaymentEdit(id: string): void {
    const p = s.book.payments.find((x) => x.id === id);
    if (!p) return;
    const isCheck = isCheckMethod(p.method);
    const methods: string[] = [...PAY_METHODS];
    if (p.method && !methods.includes(p.method)) methods.push(p.method);
    const html = `<div class="a-dlg-h"><h4 id="jcm-dlg-t">✏️ Payment ${esc(p.number)}</h4><button type="button" class="a-x" data-close aria-label="Close">✕</button></div>`
      + '<div class="a-dlg-b">'
      + `<p class="jcm-intro">${fmtMoney(p.amount)} to ${esc(p.personName)}. The jobs it paid for cannot be changed here — void the payment and record it again for that.</p>`
      + `<div class="a-row2"><div class="a-field"><label class="a-flabel" for="jcm-pe-date">Date</label><input id="jcm-pe-date" class="a-input" type="date" value="${esc(p.payDate)}" data-pe-date></div>`
      + `<div class="a-field"><label class="a-flabel" for="jcm-pe-method">Method</label><select id="jcm-pe-method" class="a-select" data-pe-method>${methods.map((m) => `<option${m === p.method ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></div></div>`
      + `<div class="a-row2"><div class="a-field"><label class="a-flabel" for="jcm-pe-ref">Check # / Reference</label><input id="jcm-pe-ref" class="a-input" value="${esc(isCheck ? p.checkNumber : p.reference)}" data-pe-ref autocomplete="off"></div>`
      + `<div class="a-field"><label class="a-flabel" for="jcm-pe-payee">Pay to the order of</label><input id="jcm-pe-payee" class="a-input" value="${esc(p.payee)}" placeholder="${esc(p.personName)}" data-pe-payee autocomplete="off"></div></div>`
      + `<div class="a-field"><label class="a-flabel" for="jcm-pe-memo">Memo</label><input id="jcm-pe-memo" class="a-input" maxlength="60" value="${esc(p.memo)}" placeholder="Prints on the check" data-pe-memo autocomplete="off"></div>`
      + `<div class="a-field"><label class="a-flabel" for="jcm-pe-notes">Notes</label><textarea id="jcm-pe-notes" class="a-input" rows="2" data-pe-notes>${esc(p.notes)}</textarea></div>`
      + '</div><div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-pe-cancel>Cancel</button><button type="button" class="a-btn a-primary" data-pe-save>Save Changes</button></div>';
    const box = openModal(html, { width: 480, focus: '[data-pe-date]' });
    const v = (sel: string): string => box.querySelector<HTMLInputElement>(sel)!.value;
    box.addEventListener('click', async (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-pe-cancel]')) { openPayment(p.id); return; }
      if (!t.closest('[data-pe-save]')) return;
      const method = v('[data-pe-method]');
      const ref = v('[data-pe-ref]');
      const taken = editCheckTakenConfirm(s.book, p.id, method, ref);
      if (taken && !(await confirmAsk(taken))) return;
      const r = updatePersonPayment(s.book, p.id, { date: v('[data-pe-date]') || p.payDate, method, ref, payee: v('[data-pe-payee]'), memo: v('[data-pe-memo]'), notes: v('[data-pe-notes]') });
      if ('error' in r) { toast(r.error, 'error'); return; }
      commit(r.book, jcmFinance(d, s));
      openPayment(p.id);
      toast('Payment updated');
      announce('Payment updated.');
    });
  }

  // ---- ➕ Add / ✏️ Edit Job Cost (`openJobCostModal`, `saveJobCost`, `deleteJobCost`) ----
  function openCost(ex: CmCost | null, preset: JobCostKind = 'receipt'): void {
    const book = s.book;
    const settled = settledBy(book, ex);
    let kind: JobCostKind = ex ? ex.kind : preset;
    const lock = settled ? ' disabled' : '';
    const people = d.people.slice().sort((a, b) => a.name.localeCompare(b.name));
    const vendors = [...d.vendors];
    if (ex && ex.vendor && !vendors.includes(ex.vendor)) vendors.push(ex.vendor);
    const cat = ex ? ex.category : kindMeta(kind).cat;
    const cats: string[] = [...JOB_COST_CATEGORIES];
    const dateField = (id: string, attr: string, value: string): string => `<span class="jcm-datef"><input id="${id}" class="a-input" type="date" ${attr} value="${esc(value)}">`
      + '<button type="button" class="a-btn a-outline jcm-cal" data-cal title="Open calendar picker" aria-label="Open calendar picker">📅</button></span>';
    const paid0 = ex ? ex.paid : true;
    const html = `<div class="a-dlg-h"><h4 id="jcm-dlg-t">${ex ? `✏️ Edit Job Cost · ${esc(ex.number)}` : '➕ Add Job Cost'}</h4><button type="button" class="a-x" data-close aria-label="Close">✕</button></div>`
      + '<div class="a-dlg-b">'
      + '<div class="a-field"><span class="a-flabel" id="jcm-cm-kl">What kind of cost?</span><div class="jcm-kinds" role="group" aria-labelledby="jcm-cm-kl">'
      + JOB_COST_KINDS.map((k) => `<button type="button" class="a-btn a-btn-sm ${k.key === kind ? 'a-primary' : 'a-outline'}" data-cm-kind="${k.key}" aria-pressed="${k.key === kind}"${settled && k.key !== kind ? ' disabled' : ''}>${k.icon} ${esc(k.label)}</button>`).join('')
      + '</div></div>'
      + `<div class="a-row2"><div class="a-field"><label class="a-flabel" for="jcm-cm-job">Job / Work Order <span class="a-req">*</span></label><select id="jcm-cm-job" class="a-select" data-cm-job><option value="${esc(d.wo)}" selected>${esc(d.wo)} · ${esc(d.customer)}</option></select></div>`
      + `<div class="a-field"><label class="a-flabel" for="jcm-cm-date">Date</label>${dateField('jcm-cm-date', 'data-cm-date', ex ? ex.costDate : d.today)}</div></div>`
      + '<div class="a-field" data-cm-row="supply"><label class="a-flabel" for="jcm-cm-sup">Supply Item</label><select id="jcm-cm-sup" class="a-select" data-cm-sup aria-describedby="jcm-cm-suph"><option value="">— Pick from catalog, or just type below —</option>'
      + d.supplies.map((x) => `<option value="${esc(x.id)}">${esc(x.name)} · ${fmtMoney(x.unitCost)}/${esc(x.uom)}</option>`).join('')
      + '</select><span class="a-help" id="jcm-cm-suph">Manage the catalog in Settings → System Lists → Supply Items.</span></div>'
      + '<div class="a-field"><label class="a-flabel" for="jcm-cm-desc">Description <span class="a-req" data-cm-descreq>*</span><span class="jcm-opt" data-cm-descopt>(optional)</span></label>'
      + `<input id="jcm-cm-desc" class="a-input" data-cm-desc placeholder="What was bought or done" value="${esc(ex ? ex.description : '')}" autocomplete="off"></div>`
      + `<div class="a-field" data-cm-row="person"><label class="a-flabel" for="jcm-cm-person">Contractor / Installer</label><select id="jcm-cm-person" class="a-select" data-cm-person${lock}><option value="">— Not linked to a person —</option>`
      + people.map((p) => `<option value="${esc(p.id)}"${ex && ex.contractorId === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('') + '</select></div>'
      + '<div class="a-row2"><div class="a-field" data-cm-row="vendor"><label class="a-flabel" for="jcm-cm-vendor">Vendor / Store</label><select id="jcm-cm-vendor" class="a-select" data-cm-vendor aria-describedby="jcm-cm-vh"><option value="">— None —</option>'
      + vendors.map((v) => `<option${ex && ex.vendor === v ? ' selected' : ''}>${esc(v)}</option>`).join('')
      + '</select><span class="a-help" id="jcm-cm-vh">Managed in Settings → System Lists → Vendors.</span></div>'
      + '<div class="a-field"><label class="a-flabel" for="jcm-cm-cat">Expense Category</label><select id="jcm-cm-cat" class="a-select" data-cm-cat>'
      + cats.map((c) => `<option${c === cat ? ' selected' : ''}>${esc(c)}</option>`).join('')
      + (cat && !cats.includes(cat) ? `<option value="${esc(cat)}" selected>${esc(cat)} (not on the list)</option>` : '') + '</select></div></div>'
      + `<div class="a-row2"><div class="a-field"><label class="a-flabel" for="jcm-cm-qty">Qty</label><input id="jcm-cm-qty" class="a-input num" type="number" step="any" min="0" value="${ex ? ex.quantity : 1}" data-cm-qty${lock}></div>`
      + `<div class="a-field"><label class="a-flabel" for="jcm-cm-unit">Unit Cost</label><input id="jcm-cm-unit" class="a-input num" type="number" step="0.01" min="0" placeholder="0.00" value="${ex && ex.unitCost ? ex.unitCost : ''}" data-cm-unit${lock}></div></div>`
      + '<div class="a-field"><label class="a-flabel" for="jcm-cm-amount">Total Amount <span class="a-req">*</span></label>'
      + `<input id="jcm-cm-amount" class="a-input num jcm-amt-in" type="number" step="0.01" min="0" placeholder="0.00" value="${ex ? ex.amount.toFixed(2) : ''}" data-cm-amount aria-describedby="jcm-cm-amth"${lock}>`
      + `<span class="a-help" id="jcm-cm-amth">${settled ? 'Set by the payment that settled it.' : 'Qty × unit cost fills this in — override it for a receipt that doesn’t split neatly.'}</span></div>`
      + (settled && ex
        ? `<div class="jcm-settled">✍️ <strong>Paid — ${esc(costPaidLabel(book, ex))}</strong> · payment ${esc(settled.number)}${settled.lines.length > 1 ? ` covering ${settled.lines.length} jobs (${fmtMoney(settled.amount)})` : ''}. The amount and how it was paid are changed on the payment. `
          + '<button type="button" class="a-btn a-outline a-btn-sm" data-cm-openpay>Open payment</button></div>'
        : '')
      + `<div class="a-field" data-cm-row="paidck"${settled ? ' hidden' : ''}><label class="jcm-check"><input type="checkbox" data-cm-paid${paid0 ? ' checked' : ''}> Already paid</label>`
      + '<span class="a-help" data-cm-paidhint>For someone under People this records a payment to them. Several jobs on one check? Leave this unticked and use <strong>Pay</strong> on the Pay People screen, or type the same check number on each.</span></div>'
      + '<div class="jcm-paidrow" data-cm-row="paid">'
      + `<div class="a-field"><label class="a-flabel" for="jcm-cm-pdate">Paid Date</label>${dateField('jcm-cm-pdate', 'data-cm-pdate', (ex && ex.paidDate) || (ex ? ex.costDate : d.today))}<span class="a-help">The P&amp;L counts this cost on this date.</span></div>`
      + `<div class="a-field"><label class="a-flabel" for="jcm-cm-method">Method</label><select id="jcm-cm-method" class="a-select" data-cm-method>${JOB_COST_METHODS.map((m) => `<option value="${esc(m)}"${ex && ex.method === m ? ' selected' : ''}>${m ? esc(m) : '—'}</option>`).join('')}</select></div>`
      + `<div class="a-field" data-cm-row="check"><label class="a-flabel" for="jcm-cm-check">Check #</label><input id="jcm-cm-check" class="a-input" placeholder="e.g. 1042" value="${esc(ex ? ex.checkNumber : '')}" data-cm-check autocomplete="off"></div>`
      + '</div>'
      + '<div class="a-field"><span class="a-flabel" id="jcm-cm-filel">Receipt / Invoice</span><span class="jcm-file"><button type="button" class="jcm-file-btn" data-soon="upload" aria-labelledby="jcm-cm-filel jcm-cm-fileb" id="jcm-cm-fileb" aria-describedby="jcm-cm-fileh">Choose File</button><span class="jcm-file-t">No file chosen</span></span>'
      + '<span class="a-help" id="jcm-cm-fileh">Photo or PDF, 25 MB max. Lands in this job’s Files too.</span></div>'
      + `<div class="a-field"><label class="a-flabel" for="jcm-cm-notes">Notes</label><textarea id="jcm-cm-notes" class="a-input" rows="2" placeholder="Optional" data-cm-notes>${esc(ex ? ex.notes : '')}</textarea></div>`
      + '</div>'
      + `<div class="a-dlg-f">${ex && !settled ? '<button type="button" class="a-btn a-danger jcm-mr-auto" data-cm-del>Delete</button>' : ''}<button type="button" class="a-btn a-outline" data-close>Cancel</button><button type="button" class="a-btn a-primary" data-cm-save>${ex ? 'Save Changes' : 'Add Cost'}</button></div>`;
    const box = openModal(html, { width: 640, focus: ex ? '[data-cm-desc]' : '[data-cm-kind][aria-pressed="true"]' });
    const g = <T extends HTMLElement = HTMLElement>(sel: string): T => box.querySelector<T>(sel)!;
    const v = (sel: string): string => (box.querySelector<HTMLInputElement>(sel)?.value ?? '').trim();
    const paidCk = g<HTMLInputElement>('[data-cm-paid]');
    const methodSel = g<HTMLSelectElement>('[data-cm-method]');
    const sync = (): void => {
      g('[data-cm-row="supply"]').hidden = kind !== 'supply';
      g('[data-cm-row="person"]').hidden = kind !== 'contractor';
      g('[data-cm-row="vendor"]').hidden = kind === 'contractor';
      g('[data-cm-descreq]').hidden = kind === 'contractor';
      g('[data-cm-descopt]').hidden = kind !== 'contractor';
      const paid = !settled && paidCk.checked;
      g('[data-cm-row="paid"]').hidden = !paid;
      g('[data-cm-row="check"]').hidden = !(paid && methodSel.value === 'Check');
      g('[data-cm-paidhint]').hidden = !(kind === 'contractor' && paidCk.checked);
    };
    const setKind = (k: JobCostKind, initial: boolean): void => {
      kind = k;
      box.querySelectorAll<HTMLButtonElement>('[data-cm-kind]').forEach((b) => {
        const on = b.dataset.cmKind === k;
        b.classList.toggle('a-primary', on);
        b.classList.toggle('a-outline', !on);
        b.setAttribute('aria-pressed', String(on));
      });
      if (!initial) g<HTMLSelectElement>('[data-cm-cat]').value = kindMeta(k).cat;
      sync();
    };
    const recalc = (): void => {
      const q = parseFloat(v('[data-cm-qty]')) || 0;
      const u = parseFloat(v('[data-cm-unit]')) || 0;
      if (q * u > 0) g<HTMLInputElement>('[data-cm-amount]').value = (q * u).toFixed(2);
    };
    const pickSupply = (): void => {
      const it = d.supplies.find((x) => x.id === v('[data-cm-sup]'));
      if (!it) return;
      const desc = g<HTMLInputElement>('[data-cm-desc]');
      if (!desc.value.trim()) desc.value = it.name;
      g<HTMLInputElement>('[data-cm-unit]').value = String(it.unitCost);
      g<HTMLSelectElement>('[data-cm-cat]').value = 'Supplies';
      recalc();
    };
    const del = async (c: CmCost): Promise<void> => {
      const p = settledBy(s.book, c);
      if (p) { toast(settledDeleteRefusal(c, p), 'error'); return; }
      if (!(await confirmAsk(jobCostDeleteConfirm(c)))) return;
      const prev = jcmFinance(d, s);
      const next = cloneBook(s.book);
      next.costs = next.costs.filter((x) => x.id !== c.id);
      commit(next, prev);
      closeModal(true, addBtn);
      toast(JOB_COST_DELETED);
      announce(`${JOB_COST_DELETED}. ${jcmSummary(jcmFinance(d, s))}`);
    };
    const save = async (): Promise<void> => {
      const k: JobCostKind = settled && ex ? ex.kind : kind;
      const desc = v('[data-cm-desc]');
      const amount = settled && ex ? ex.amount : round2(parseFloat(v('[data-cm-amount]')) || 0);
      const refusal = jobCostRefusal(desc, k, amount);
      if (refusal) { toast(refusal, 'error'); g(refusal === JOB_COST_NEED_DESC ? '[data-cm-desc]' : '[data-cm-amount]').focus(); return; }
      const personId = settled && ex ? ex.contractorId : k === 'contractor' ? v('[data-cm-person]') : '';
      const personName = settled && ex ? ex.contractorName : (d.people.find((p) => p.id === personId)?.name ?? '');
      const costDate = v('[data-cm-date]') || d.today;
      const paid = paidCk.checked;
      const paidDate = v('[data-cm-pdate]') || costDate;
      const method = v('[data-cm-method]');
      const checkNo = method === 'Check' ? v('[data-cm-check]') : '';
      const descFinal = jobCostDescription(desc, k, personName);
      const viaPayment = !settled && k === 'contractor' && !!personId && paid && !(ex && ex.paid);
      let join: CmPayment | null = null;
      if (viaPayment && checkNo) {
        const c = jobCostCheckConfirm(s.book, personId, personName, checkNo, amount);
        if (c) {
          const ok = await confirmAsk(c.confirm);
          if (!ok) return;
          join = c.join;
        }
      }
      const prev = jcmFinance(d, s);
      let next = cloneBook(s.book);
      let cost: CmCost;
      if (ex && settled) {
        cost = next.costs.find((x) => x.id === ex.id)!;
        cost.description = descFinal;
        cost.category = v('[data-cm-cat]') || cost.category;
        cost.costDate = costDate;
        cost.notes = v('[data-cm-notes]');
        next.payments.find((p) => p.id === cost.paymentId)?.lines.forEach((l) => { if (l.costId === cost.id) l.description = descFinal; });
      } else {
        const flagged = paid && !viaPayment;
        const rec = {
          kind: k, description: descFinal, category: v('[data-cm-cat]') || kindMeta(k).cat, vendor: k === 'contractor' ? '' : v('[data-cm-vendor]'),
          contractorId: k === 'contractor' ? personId : '', contractorName: k === 'contractor' ? personName : '',
          costDate, quantity: parseFloat(v('[data-cm-qty]')) || 1, unitCost: round2(parseFloat(v('[data-cm-unit]')) || 0), amount,
          paid: flagged, paidDate: flagged ? paidDate : null, method: flagged ? method : '', checkNumber: flagged ? checkNo : '', notes: v('[data-cm-notes]'),
        };
        if (ex) {
          cost = next.costs.find((x) => x.id === ex.id)!;
          Object.assign(cost, rec);
        } else {
          const number = nextCostNumber(next);
          cost = { id: number.toLowerCase(), number, jobNumber: d.wo, paymentId: null, ...rec };
          next.costs.push(cost);
        }
      }
      let payNote = '';
      if (viaPayment) {
        if (join) {
          const r = joinPayment(next, join.id, cost.id, paidDate);
          if ('error' in r) { toast(r.error, 'error'); return; }
          next = r.book;
          payNote = jobCostPayNote({ joined: true, payment: r.payment });
        } else {
          const r = recordPersonPayment(next, {
            personId, personName, date: paidDate, method, ref: checkNo, payee: '', memo: '', notes: '', source: 'jobcost', today: d.today,
            lines: [{ kind: 'labor', amount: cost.amount, costIds: [cost.id], close: false }],
          });
          if ('error' in r) { toast(r.error, 'error'); return; }
          next = r.book;
          payNote = jobCostPayNote({ joined: false, payment: r.payment, personName });
        }
      }
      commit(next, prev);
      closeModal(true);
      const msg = `${ex ? JOB_COST_UPDATED : jobCostAddedToast(k, amount)}${payNote}`;
      toast(msg);
      announce(`${msg}. ${jcmSummary(jcmFinance(d, s))}`);
    };
    box.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const kb = t.closest<HTMLButtonElement>('[data-cm-kind]');
      if (kb) { if (!kb.disabled) setKind(kb.dataset.cmKind as JobCostKind, false); return; }
      if (t.closest('[data-cm-openpay]') && settled) { openPayment(settled.id); return; }
      if (t.closest('[data-cm-del]') && ex) { void del(ex); return; }
      if (t.closest('[data-cm-save]')) void save();
    });
    box.addEventListener('keydown', (e) => {
      const kb = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-cm-kind]');
      if (!kb || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
      const all = [...box.querySelectorAll<HTMLButtonElement>('[data-cm-kind]:not([disabled])')];
      const i = all.indexOf(kb);
      const nextBtn = all[(i + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length];
      if (nextBtn) { e.preventDefault(); nextBtn.focus(); }
    });
    box.addEventListener('change', (e) => {
      const t = e.target as HTMLElement;
      if (t.matches('[data-cm-paid], [data-cm-method]')) sync();
      else if (t.matches('[data-cm-sup]')) pickSupply();
    });
    box.addEventListener('input', (e) => { if ((e.target as HTMLElement).matches('[data-cm-qty], [data-cm-unit]')) recalc(); });
    setKind(kind, true);
  }

  // ---- a bucket's breakdown (`openJobCostBucket`) ----
  function openBucket(key: BucketKey): void {
    const b = BUCKETS[key];
    const f = jcmFinance(d, s);
    const est = key === 'material' ? f.matQuoted : key === 'labor' ? f.laborQuoted : null;
    const act = key === 'material' ? f.matCost : key === 'labor' ? f.laborCost : f.otherCost;
    const members = s.book.costs.filter((c) => {
      const bk = jobCostBucket(c);
      return key === 'other' ? bk === 'supply' || bk === 'other' : bk === key;
    });
    const quoted = key === 'material'
      ? d.materials.map((m) => ({ name: m.name, q: Number(m.quantity) || 0, u: m.companyCost })).filter((x) => x.q || x.u)
      : key === 'labor' ? d.labors.map((l) => ({ name: l.name, q: Number(l.quantity) || 1, u: l.companyCost })).filter((x) => x.u) : [];
    const qTotal = round2(quoted.reduce((t, x) => t + x.q * x.u, 0));
    const actRows: Array<{ date: string; num: string; html: string; amount: number }> = [];
    if (key === 'material') {
      for (const p of d.pos) {
        if (p.status === 'cancelled') continue;
        actRows.push({
          date: p.orderDate, num: p.number, amount: poTotal(p),
          html: `<tr class="jcm-bm-act" data-bm-po="${esc(p.id)}" title="Edit this purchase order"><td><button type="button" class="jcm-rowbtn" data-soon="poEdit">${esc(p.poNumber || p.number)} · ${esc(p.productName)}<span class="jcm-gray jcm-small"> · purchase order</span></button></td>`
            + `<td class="jcm-gray">${esc(p.vendor)}</td><td class="jcm-gray jcm-nowrap">${fmtDate(p.orderDate)}</td><td></td><td class="num jcm-bm-amt">${fmtMoney(poTotal(p))}</td></tr>`,
        });
      }
    }
    for (const c of members) {
      const paidMark = c.paid
        ? `<span title="${esc(c.checkNumber ? `Paid · check #${c.checkNumber}` : 'Paid')}"><span aria-hidden="true">✅</span><span class="sr-only">Paid</span>${c.checkNumber ? `<span class="jcm-mono"> #${esc(c.checkNumber)}</span>` : ''}</span>`
        : '<span class="jcm-warn" title="Not paid yet"><span aria-hidden="true">○</span><span class="sr-only">Not paid yet</span></span>';
      actRows.push({
        date: c.costDate, num: c.number, amount: jobCostAmount(c),
        html: `<tr class="jcm-bm-act" data-bm-cost="${esc(c.id)}" title="Edit this cost"><td><button type="button" class="jcm-rowbtn" data-bm-edit="${esc(c.id)}">${kindMeta(c.kind).icon} ${esc(c.description)}</button></td>`
          + `<td class="jcm-gray">${esc(c.contractorName || c.vendor || '')}</td><td class="jcm-gray jcm-nowrap">${fmtDate(c.costDate)}</td><td class="jcm-c">${paidMark}</td><td class="num jcm-bm-amt">${fmtMoney(jobCostAmount(c))}</td></tr>`,
      });
    }
    const v = est == null ? null : act - est;
    const stat = (label: string, value: string, cls: string): string => `<div class="jcm-bm-stat"><div class="jcm-bm-k">${label}</div><div class="jcm-bm-v num ${cls}">${value}</div></div>`;
    const fallback = est != null && !members.length && !(key === 'material' && actRows.length) && Math.abs(act - est) < 0.005
      ? `<div class="jcm-bm-note">Nothing has been recorded here yet, so the job still counts the quoted <strong>${fmtMoney(est)}</strong> for ${esc(b.label.toLowerCase())}. The first real cost recorded replaces it.</div>`
      : '';
    const adds = b.adds.map((k) => { const m = kindMeta(k); return `<button type="button" class="a-btn a-primary a-btn-sm" data-bm-add="${k}">➕ ${m.icon} ${esc(m.label)}</button>`; }).join('')
      + (key === 'other' ? '<button type="button" class="a-btn a-outline a-btn-sm" data-bm-check title="Tick several supply items and add them in one go">☑️ Checklist</button>' : '');
    const html = `<div class="a-dlg-h"><h4 id="jcm-dlg-t">${b.icon} ${esc(b.label)} · ${esc(d.wo)}</h4><button type="button" class="a-x" data-close aria-label="Close">✕</button></div>`
      + '<div class="a-dlg-b">'
      + `<div class="jcm-bm-stats">${stat('Estimate', est == null ? '—' : fmtMoney(est), 'jcm-gray')}${stat('Recorded', fmtMoney(act), 'jcm-bm-rec')}`
      + stat('Variance', v == null ? '—' : (v > 0 ? '+' : '−') + fmtMoney(Math.abs(v)), v == null ? '' : v > 0.005 ? 'jcm-red' : 'jcm-green') + '</div>'
      + fallback
      + '<div class="jcm-bm-sec">📐 Estimated — from the work order</div>'
      + (quoted.length
        ? `<table class="jcm-bm-t"><tbody>${quoted.map((x) => `<tr><td>${esc(x.name)}</td><td class="jcm-gray jcm-r">${x.q} × ${fmtMoney(x.u)}</td><td class="num">${fmtMoney(round2(x.q * x.u))}</td></tr>`).join('')}`
          + (quoted.length > 1 ? `<tr class="jcm-bm-tot"><td colspan="2">Total quoted</td><td class="num">${fmtMoney(qTotal)}</td></tr>` : '') + '</tbody></table>'
        : `<p class="jcm-bm-empty">${key === 'other' ? 'Supplies and other costs are never quoted on the work order — there is nothing to compare against.' : 'Nothing quoted for this on the work order.'}</p>`)
      + `<div class="jcm-bm-sec jcm-bm-sec2"><span>🧾 Actual — what has been recorded</span><span class="jcm-bm-adds">${adds}</span></div>`
      + (actRows.length
        ? `<table class="jcm-bm-t"><tbody>${byRecordedOrder(actRows).map((r) => r.html).join('')}`
          + (actRows.length > 1 ? `<tr class="jcm-bm-tot"><td colspan="4">Total recorded</td><td class="num">${fmtMoney(round2(actRows.reduce((t, r) => t + r.amount, 0)))}</td></tr>` : '') + '</tbody></table>'
        : '<p class="jcm-bm-empty">Nothing recorded against this yet.</p>')
      + '</div><div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-close>Close</button></div>';
    const box = openModal(html, { width: 640, focus: '[data-close].a-btn' });
    box.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const add = t.closest<HTMLElement>('[data-bm-add]');
      if (add) { openCost(null, add.dataset.bmAdd as JobCostKind); return; }
      if (t.closest('[data-bm-check]')) { openSupplies(); return; }
      if (t.closest('[data-soon]')) return;
      const po = t.closest<HTMLElement>('[data-bm-po]');
      if (po) { inApp('poEdit'); return; }
      const row = t.closest<HTMLElement>('[data-bm-cost]');
      if (row) { const c = s.book.costs.find((x) => x.id === row.dataset.bmCost); if (c) openCost(c); }
    });
  }

  // ---- ☑️ Supplies (`openSupplyChecklist`, `_supChkRowHTML`) ----
  function openSupplies(): void {
    const items = d.supplies.slice().sort((a, b) => a.name.localeCompare(b.name));
    const html = '<div class="a-dlg-h"><h4 id="jcm-dlg-t">🔩 Add Supplies</h4><button type="button" class="a-x" data-close aria-label="Close">✕</button></div>'
      + '<div class="a-dlg-b">'
      + `<div class="a-row2"><div class="a-field"><label class="a-flabel" for="jcm-sc-job">Job / Work Order <span class="a-req">*</span></label><select id="jcm-sc-job" class="a-select" data-sc-job><option value="${esc(d.wo)}" selected>${esc(d.wo)} · ${esc(d.customer)}</option></select></div>`
      + `<div class="a-field"><label class="a-flabel" for="jcm-sc-date">Date</label><span class="jcm-datef"><input id="jcm-sc-date" class="a-input" type="date" value="${esc(d.today)}" data-sc-date><button type="button" class="a-btn a-outline jcm-cal" data-cal title="Open calendar picker" aria-label="Open calendar picker">📅</button></span></div></div>`
      + '<div class="a-row2"><div class="a-field"><label class="a-flabel" for="jcm-sc-vendor">Vendor <span class="jcm-opt">(optional)</span></label><select id="jcm-sc-vendor" class="a-select" data-sc-vendor><option value="">— None —</option>'
      + d.vendors.map((x) => `<option>${esc(x)}</option>`).join('') + '</select></div>'
      + '<div class="a-field"><span class="a-flabel" id="jcm-sc-pl">Already paid?</span><span class="jcm-sc-paid" role="group" aria-labelledby="jcm-sc-pl"><label class="jcm-check"><input type="checkbox" data-sc-paid> Paid</label>'
      + '<select class="a-select" data-sc-method aria-label="Method" hidden><option value="">Method…</option><option>Cash</option><option>Check</option><option>Card</option><option>ACH</option><option>Other</option></select>'
      + '<input class="a-input jcm-sc-chk" data-sc-check placeholder="Check #" aria-label="Check #" hidden autocomplete="off"></span></div></div>'
      + '<div class="jcm-sc-filter"><span class="jcm-tp-q"><span class="jcm-tp-qi" aria-hidden="true">🔍</span><input type="search" class="a-input" placeholder="Filter the list…" data-sc-filter aria-label="Filter the supply list" autocomplete="off"></span>'
      + '<button type="button" class="a-btn a-outline a-btn-sm" data-soon="catalog" title="Add an item to the supply catalog without leaving this job">➕ New supply item</button></div>'
      + '<div class="jcm-sc-wrap" role="region" aria-label="Supply items" tabindex="0"><table class="jcm-sc"><thead><tr><th scope="col"><span class="sr-only">Add</span></th><th scope="col">Item</th><th scope="col" class="jcm-r">Unit Cost</th><th scope="col" class="jcm-r">Qty</th><th scope="col" class="jcm-r">Total</th></tr></thead><tbody>'
      + items.map((it) => `<tr data-sc-row="${esc(it.id)}"><td class="jcm-sc-c"><input type="checkbox" id="jcm-sc-${esc(it.id)}" data-sc-tick></td>`
        + `<td class="jcm-sc-item"><label for="jcm-sc-${esc(it.id)}"><span class="jcm-sc-n">${esc(it.name)}</span><span class="jcm-sc-s">Supplies · per ${esc(it.uom)}</span></label>`
        + `<button type="button" class="a-btn a-outline a-btn-sm jcm-sc-edit" data-soon="catalog" title="Edit this item in the supply catalog" aria-label="Edit ${esc(it.name)} in the supply catalog">✏️</button></td>`
        + `<td class="jcm-r"><input type="number" class="a-input num jcm-sc-u" step="0.01" min="0" value="${it.unitCost}" data-sc-unit aria-label="Unit cost for ${esc(it.name)}"></td>`
        + `<td class="jcm-r"><input type="number" class="a-input num jcm-sc-q" step="any" min="0" value="1" data-sc-qty aria-label="Quantity of ${esc(it.name)}"></td>`
        + '<td class="num jcm-sc-t" data-sc-total>—</td></tr>').join('')
      + '</tbody></table><p class="jcm-sc-none" data-sc-none hidden>Nothing matches that.</p></div>'
      + '<p class="jcm-sc-foot">Each ticked item is recorded as its own cost, so the job keeps the detail. Costs are added to <strong>Supplies &amp; other</strong>.</p>'
      + '</div><div class="a-dlg-f"><button type="button" class="a-btn a-outline jcm-mr-auto" data-close>Cancel</button><span class="jcm-sc-sum" data-sc-sum>Nothing selected</span><button type="button" class="a-btn a-primary" data-sc-save disabled>➕ Add</button></div>';
    const box = openModal(html, { width: 640, focus: '[data-sc-filter]' });
    const g = <T extends HTMLElement = HTMLElement>(sel: string): T => box.querySelector<T>(sel)!;
    const rowsEls = (): HTMLElement[] => [...box.querySelectorAll<HTMLElement>('[data-sc-row]')];
    const line = (el: HTMLElement): { q: number; u: number; on: boolean } => ({
      q: parseFloat(el.querySelector<HTMLInputElement>('[data-sc-qty]')!.value) || 0,
      u: parseFloat(el.querySelector<HTMLInputElement>('[data-sc-unit]')!.value) || 0,
      on: el.querySelector<HTMLInputElement>('[data-sc-tick]')!.checked,
    });
    const update = (): void => {
      let n = 0;
      let t = 0;
      for (const el of rowsEls()) {
        const x = line(el);
        el.querySelector<HTMLElement>('[data-sc-total]')!.textContent = x.on ? fmtMoney(round2(x.q * x.u)) : '—';
        if (x.on) { n++; t += round2(x.q * x.u); }
      }
      g('[data-sc-sum]').textContent = n ? `${n} item${n === 1 ? '' : 's'} · ${fmtMoney(round2(t))}` : 'Nothing selected';
      const btn = g<HTMLButtonElement>('[data-sc-save]');
      btn.disabled = !n;
      btn.innerHTML = ic(n ? `➕ Add ${n} cost${n === 1 ? '' : 's'}` : '➕ Add');
    };
    const syncPaid = (): void => {
      const paid = g<HTMLInputElement>('[data-sc-paid]').checked;
      const m = g<HTMLSelectElement>('[data-sc-method]');
      m.hidden = !paid;
      g('[data-sc-check]').hidden = !(paid && m.value === 'Check');
    };
    box.addEventListener('input', (e) => {
      const t = e.target as HTMLElement;
      if (t.matches('[data-sc-filter]')) {
        const q = (t as HTMLInputElement).value.trim().toLowerCase();
        let shown = 0;
        for (const el of rowsEls()) {
          const hit = !q || (el.querySelector('.jcm-sc-n')?.textContent ?? '').toLowerCase().includes(q);
          el.hidden = !hit;
          if (hit) shown++;
        }
        g('[data-sc-none]').hidden = shown > 0;
        return;
      }
      if (t.matches('[data-sc-qty], [data-sc-unit]')) {
        // Typing a cost or quantity ticks the row (`_supChkArm`).
        const tick = t.closest('[data-sc-row]')?.querySelector<HTMLInputElement>('[data-sc-tick]');
        if (tick) tick.checked = true;
        update();
      }
    });
    box.addEventListener('change', (e) => {
      const t = e.target as HTMLElement;
      if (t.matches('[data-sc-tick]')) update();
      else if (t.matches('[data-sc-paid], [data-sc-method]')) syncPaid();
    });
    box.addEventListener('click', (e) => {
      if (!(e.target as HTMLElement).closest('[data-sc-save]')) return;
      const ticked = rowsEls().filter((el) => line(el).on);
      if (!ticked.length) { toast('Tick at least one item', 'error'); return; }
      const priced = ticked.map((el) => ({ it: d.supplies.find((x) => x.id === el.dataset.scRow)!, ...line(el) })).filter((x) => round2(x.q * x.u) > 0);
      if (!priced.length) { toast('Those rows come to nothing — set a quantity and cost', 'error'); return; }
      const costDate = g<HTMLInputElement>('[data-sc-date]').value || d.today;
      const vendor = g<HTMLSelectElement>('[data-sc-vendor]').value;
      const paid = g<HTMLInputElement>('[data-sc-paid]').checked;
      const method = paid ? g<HTMLSelectElement>('[data-sc-method]').value : '';
      const check = paid && method === 'Check' ? g<HTMLInputElement>('[data-sc-check]').value.trim() : '';
      const prev = jcmFinance(d, s);
      const next = cloneBook(s.book);
      let total = 0;
      for (const x of priced) {
        const number = nextCostNumber(next);
        const amount = round2(x.q * x.u);
        total += amount;
        next.costs.push({
          id: number.toLowerCase(), number, jobNumber: d.wo, kind: 'supply', description: x.it.name, category: 'Supplies', vendor, contractorId: '', contractorName: '',
          costDate, quantity: x.q, unitCost: x.u, amount, paid, paidDate: paid ? costDate : null, method, checkNumber: check, paymentId: null, notes: '',
        });
      }
      commit(next, prev);
      closeModal(true);
      const msg = suppliesAddedToast(priced.length, total, ticked.length - priced.length);
      toast(msg);
      announce(`${msg}. ${jcmSummary(jcmFinance(d, s))}`);
    });
  }

  // ---- the paid toggle (`toggleJobCostPaid`) and the commission sign-off (`toggleCommissionReadyGroup`) ----
  function toggleTick(id: string): void {
    const c = s.book.costs.find((x) => x.id === id);
    if (!c) return;
    const p = settledBy(s.book, c);
    if (p) { openPayment(p.id); return; }
    const prev = jcmFinance(d, s);
    const next = cloneBook(s.book);
    const x = next.costs.find((y) => y.id === id)!;
    x.paid = !x.paid;
    x.paidDate = x.paid ? (x.costDate || d.today) : null;
    commit(next, prev);
    announce(`${x.number} marked ${x.paid ? 'paid' : 'not paid'}.`);
  }
  function toggleSignoff(): void {
    const st = s.book.job.status;
    if (!s.signedOffAt && !commissionSignOffAllowed(st)) return;
    const ready = !s.signedOffAt;
    s = { ...s, signedOffAt: ready ? d.today : null };
    render(null);
    const msg = commissionSignOffToast(d.wo, ready);
    toast(msg);
    announce(`${msg}. ${commissionSignOffText(s.signedOffAt, st)}.`);
  }

  function setPrivacy(on: boolean, withToast: boolean): void {
    // togglePrivacyMode: blur, not remove; the eye becomes sunglasses.
    s = { ...s, privacy: on };
    app.dataset.privacy = on ? 'on' : 'off';
    privBtn.setAttribute('aria-pressed', String(on));
    privBtn.innerHTML = iconSvg(on ? 'sunglasses' : 'eye');
    reset.hidden = !dirty();
    if (withToast) {
      toast(on ? '🕶️ Privacy mode on — cost & margin hidden' : '👁 Privacy mode off — internal data visible', 'info');
      announce(on ? 'Privacy mode on — margin and profit hidden.' : 'Privacy mode off — internal data visible.');
    }
  }

  // ---- the page's controls ----
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (dlg.contains(t) || cf.contains(t)) return;
    const soon = t.closest<HTMLElement>('[data-soon]');
    if (soon) { inApp(soon.dataset.soon || 'app'); return; }
    if (t.closest('[data-jcm-wopay]')) { void woPay(); return; }
    if (t.closest('[data-jcm-markpaid]')) { void markPaid(); return; }
    const bk = t.closest<HTMLElement>('tr[data-bucket]');
    if (bk) { openBucket(bk.dataset.bucket as BucketKey); return; }
    if (t.closest('[data-jcm-signoff]')) { toggleSignoff(); return; }
    if (t.closest('[data-jcm-addcost]')) { openCost(null); return; }
    if (t.closest('[data-jcm-supplies]')) { openSupplies(); return; }
    const pay = t.closest<HTMLElement>('[data-jcm-payment]');
    if (pay) { openPayment(pay.dataset.jcmPayment!); return; }
    const payBtn = t.closest<HTMLElement>('[data-jcm-pay]');
    if (payBtn) { openPayout({ preselect: false, onlyCostIds: [payBtn.dataset.jcmPay!] }); return; }
    const tick = t.closest<HTMLElement>('[data-jcm-tick]');
    if (tick) { toggleTick(tick.dataset.jcmTick!); return; }
    const edit = t.closest<HTMLElement>('[data-jcm-edit]');
    if (edit) { const c = s.book.costs.find((x) => x.id === edit.dataset.jcmEdit); if (c) openCost(c); return; }
    if (t.closest('[data-jcm-priv]')) { setPrivacy(!s.privacy, true); return; }
    if (t.closest('[data-jcm-reset]')) {
      closeModal(false);
      s = jcmInitialState(d);
      setPrivacy(false, false);
      render(null);
      announce(`Started over. ${jcmSummary(jcmFinance(d, s))}`);
      (ctl.querySelector<HTMLElement>('[data-jcm-wopay]') ?? titleEl())?.focus();
    }
  });

  privBtn.title = PRIVACY_MODE.tooltip;
  new ResizeObserver(syncWrap).observe(twrap);
  render(null);
  root.classList.add('is-live');
}

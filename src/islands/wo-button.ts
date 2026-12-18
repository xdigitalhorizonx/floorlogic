/**
 * "Run the install" — FloorLogic's work-order page for WO-5981 (landmark-flooring-app 355eda6,
 * renderJobDetail) and its ONE status-driven header button, walked from Order Materials to Paid:
 *
 *   📦 Order Materials   → the Order Materials window (_renderOrderMaterialsModal): PO # WO-5981-1,
 *                          order date, est. delivery +14 days. Ordering every line → Ready to Schedule.
 *   📅 Schedule Install  → Start / End / Assigned Installer (saveScheduleJob) → Scheduled.
 *   📦 Manage POs        → the same window, done; its Job PO row's "✓ Receive" (markJobPOReceived)
 *                          holds the stock for this job (Allocated up, On hand not).
 *   ✅ Mark Job Complete → completeJob: stock used, Final Invoice. (The day after the install ends
 *                          the app does it by itself: _plAutoAdvanceSweep.)
 *   📄 View Final Invoice → IN-5981, ☐ Final Invoice, 💰 Take Payment → Record Payment; paid in
 *                          full moves the job to Ready to be Paid.
 *   💰 Mark as Paid…     → the installer payout (openTechPaymentModal) → Paid, "✅ Paid in Full".
 *
 * Rules, labels, toasts and money come from src/lib/logic (wo-module.ts holds this page's state
 * machine). The page renders on the server; this island makes it live. Fictional sample data:
 * nothing is saved, sent, fetched or navigated.
 */
import gsap from 'gsap';
import {
  WO_LABELS, MANAGE_POS, ORDER_MATERIALS_INFO, RECORD_PAYMENT_METHODS, ENTER_VALID_AMOUNT, JOB_STATUS_COLOR_NAMES, showsManagePOs,
  installRangeHint, endFollowingStart, installSpan, poFieldSavedToast, cartonHint, laborLineCost, materialLineCost, canTakePayment,
  paymentTypeLabel, fmtMoney, fmtDate, fmtWeekdayShort, addDays, round2, laborBillQty, paymentAmount, CARD_CHARGE_NOTE,
} from '../lib/logic';
import type { WoStatus, ISODate } from '../lib/logic';
import {
  womInitialState, womFreshPO, womPrimary, womStock, womChip, womLineFate, womBalance, womPaid, womInvoiceStatus, womTakePayDue,
  womDueNote, womInstallerLocked, womScheduleHint, womCompleteWarning, womOverpayRefusal, womTasksAtStart, womInvoiceTitle, womTakePayAmount, womTaskDue, womTasks, womNotice, womGoTo, womNextStop, womOrder, womReceive, womSchedule, womStart,
  womComplete, womNoticeSchedule, womNoticeUrgency, womNoticeWhen, womToggleFinal, womRecordPayment, womPayout, womMarkPaid, womTotalsCard, womRowPricing, womStepDay, womUsDate, womUnits,
  womItem,
} from '../lib/logic/wo-module';
import type { WomData, WomState, WomPO, WomPayment, WomStep, WomStepKey } from '../lib/logic/wo-module';
import { withAppIcons } from '../data/modules/app-icons';
import { openPayoutWindow } from './payout-window';
import { hoverOpen } from './hover-open';
import { appToaster } from '../data/modules/app-toast';

// --------------------------------------------------------------- helpers --

export function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
/** A label without its leading emoji (for announcements). */
export function plain(label: string): string {
  return label.replace(/^[^\p{L}\p{N}$]+/u, '').trim();
}
export function womPill(status: WoStatus): { cls: string; label: string } {
  return { cls: `a-pill a-${JOB_STATUS_COLOR_NAMES[status]}`, label: WO_LABELS[status] };
}
const pillHTML = (status: WoStatus, extra = '') => { const p = womPill(status); return `<span class="${p.cls}${extra}">${esc(p.label)}</span>`; };

/** The one-line toasts for controls that only work inside FloorLogic (what they do there). */
export const HONEST: Readonly<Record<string, string>> = {
  back: 'In FloorLogic, ← Back returns to the Work Orders list.',
  cust: 'In FloorLogic, the customer chip opens Chuck Miller’s customer card.',
  eye: 'In FloorLogic, Activity lists who made this work order and every send, link open and PDF.',
  ver: 'In FloorLogic, Current Version lists saved versions of this work order (the last 3).',
  share: 'In FloorLogic, Share previews or exports the work order PDF (English or Spanish) or emails it to a teammate.',
  save: 'In FloorLogic, Save stores your edits and adds a version snapshot to history.',
  gear: 'In FloorLogic, the gear menu holds Project, Quote, Invoice, Files, Job Costing, Move to project, Paper view / Full width, Duplicate and Delete.',
  ro: 'In FloorLogic you edit this right on the work order; this sample keeps the paper read-only.',
  when: 'In FloorLogic you can set the install dates and installer here too; this sample uses 📅 Schedule Install.',
  addInst: 'In FloorLogic, + Add Installer splits this job into a second work order for another installer.',
  pdf: 'In FloorLogic, these switches show or hide a column or detail on the work order PDF.',
  rail: 'In FloorLogic, ⋮ opens the row’s tools: Search / Replace, Reset Price, Save Custom Price, Allocation Adjustment, Move Up / Down, Toggle Hide and Delete Row.',
  addLine: 'In FloorLogic, + Add line item adds a material or labor line from the catalog.',
  price: 'In FloorLogic, this edits the line’s price and margin.',
  fmt: 'In FloorLogic, these buttons format the note: bold, size, highlight and lists.',
  taskOpen: 'In FloorLogic, Open shows the task’s details, notes and due date.',
  note: 'In FloorLogic, this adds an internal sticky note to the work order.',
  call: 'In FloorLogic, Call dials (775) 123-1234 from your phone or calling app.',
  email: 'In FloorLogic, Email starts a message to chuckmiller@example.test.',
  snooze: 'In FloorLogic, Snooze hides this notice for an hour, until tomorrow or next week.',
  openJob: 'This is the work order already — Open Job → goes to it in FloorLogic.',
  editProduct: 'In FloorLogic, Edit Product changes Great Basin in the Product List and Inventory.',
  replace: 'In FloorLogic, Search / Replace swaps this line for another catalog product.',
  draft: 'In FloorLogic, Save draft keeps the payment to finish later — nothing is paid.',
  print: 'In FloorLogic, this records the payment and opens the check to print.',
  addPay: 'In FloorLogic, + Add line adds an amount for another job, or one that is not for a job, like a bonus.',
  card: CARD_CHARGE_NOTE,
};

const PINYON_LOGO = '<svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true" focusable="false"><rect x="18.2" y="25" width="3.6" height="9" rx="1.4" fill="#7a5a3a"/><path d="M20 3.5c5.4 4.8 10.2 9.6 10.2 15.3 0 4-2.9 6.7-6.6 6.7h-7.2c-3.7 0-6.6-2.7-6.6-6.7C9.8 13.1 14.6 8.3 20 3.5z" fill="#3f6b4f"/><path d="M20 12.2c3.9 3.4 7 6.6 7 10.3 0 2.6-1.9 4.3-4.3 4.3h-5.4c-2.4 0-4.3-1.7-4.3-4.3 0-3.7 3.1-6.9 7-10.3z" fill="#5a8a68"/><path d="M5 36.5h30" stroke="#c4a87c" stroke-width="2.2" stroke-linecap="round"/></svg>';

// ---------------------------------------------------------- the header --

export interface PrimaryView { kind: 'button' | 'text' | 'none'; action: string; text: string; cls: string; locked: boolean; title: string }
export function womPrimaryView(d: WomData, s: WomState): PrimaryView {
  const p = womPrimary(d, s);
  if (!p) return { kind: 'none', action: '', text: '', cls: '', locked: false, title: '' };
  if (p.kind === 'text') return { kind: 'text', action: '', text: p.label, cls: '', locked: false, title: '' };
  return { kind: 'button', action: p.action, text: p.label, cls: `a-${p.variant}`, locked: !p.enabled, title: p.title ?? '' };
}

/** Manage POs + the status button (renderJobDetail L16922), and the lock note under a disabled one. */
export function renderWomActions(d: WomData, s: WomState): string {
  const v = womPrimaryView(d, s);
  const pos = showsManagePOs(s.status) ? `<button type="button" class="a-btn a-btn-sm a-outline wom-pos" data-wom-pos title="${esc(MANAGE_POS.title)}">${MANAGE_POS.label}</button>` : '';
  let main = '';
  if (v.kind === 'button') {
    main = `<button type="button" class="a-btn a-btn-sm ${v.cls} wom-primary" data-wom-primary data-action="${v.action}"${v.title ? ` title="${esc(v.title)}"` : ''}${v.locked ? ' disabled aria-describedby="wom-lock"' : ''}>${esc(v.text)}</button>`;
  } else if (v.kind === 'text') {
    main = `<span class="wom-paidtext" data-wom-done tabindex="-1">${esc(v.text)}</span>`;
  }
  return pos + main;
}
export function renderWomLock(d: WomData, s: WomState): string {
  const v = womPrimaryView(d, s);
  return v.locked ? `🔒 Locked until ${esc(d.invoice.number)} is paid in full` : '';
}

export function renderWomHeader(d: WomData, s: WomState): string {
  const ic = d.icons;
  return `<div class="wom-h-l">
      <button type="button" class="wom-back" data-wom-honest="back">← Back</button>
      <button type="button" class="wom-cust" data-wom-honest="cust" title="Open ${esc(d.customer.name)}"><span class="wom-ava" aria-hidden="true">${esc(d.customer.initials)}</span><span class="wom-cname">${esc(d.customer.name)}</span><span class="wom-ctag">Customer</span></button>
      <button type="button" class="wom-eye" data-wom-honest="eye" title="Who made this work order, and every send, link open and PDF" aria-label="Activity">👁</button>
    </div>
    <div class="wom-h-c">
      <div class="wom-title"><h4 class="wom-doc" id="wom-doc-h">🔨 Work Order</h4><span class="wom-num">${esc(d.wo)}</span><span data-wom-pill>${pillHTML(s.status)}</span></div>
    </div>
    <div class="wom-h-r">
      <button type="button" class="wom-share" data-wom-honest="share" title="Share this work order">📤 Share <span class="wom-caret">▾</span></button>
      <button type="button" class="a-btn a-primary wom-save" data-wom-honest="save" title="Save changes + add a version snapshot to history (keeps the last 3)">💾 Save</button>
      <button type="button" class="a-btn a-outline wom-gear" data-wom-honest="gear" title="Settings" aria-label="Settings">${ic.gear}</button>
    </div>
    <div class="wom-h-act" data-wom-actions>${renderWomActions(d, s)}</div>
    <div class="wom-h-ver"><button type="button" class="wom-ver" data-wom-honest="ver">📋 Current Version <span class="wom-caret">▾</span></button></div>
    <div class="wom-h-tot">
      <button type="button" class="wom-total" data-wom-total aria-expanded="false" aria-controls="wom-tcard" title="Hover or click to see the breakdown"><span class="wom-total-cap">Grand Total</span><span class="wom-total-val num">${fmtMoney(d.costTotals.total)} <span class="wom-total-caret">▾</span></span></button>
      <div class="wom-tcard" id="wom-tcard" data-wom-tcard role="region" aria-label="Work order total breakdown" hidden>${renderWomTotalsCard(d)}</div>
    </div>
    <div class="wom-h-undo">
      <span class="wom-undo" role="group" aria-label="Undo and redo"><button type="button" class="wom-undo-b" disabled title="Nothing to undo yet" aria-label="Undo">${ic.undo}<span class="wom-undo-l">Undo</span></button><button type="button" class="wom-undo-b" disabled title="Nothing to redo" aria-label="Redo"><span class="wom-undo-l">Redo</span>${ic.redo}</button></span>
      <span class="wom-lock" id="wom-lock" data-wom-lock>${renderWomLock(d, s)}</span>
    </div>
    <div class="wom-h-name"><input class="wom-name" value="${esc(d.docName)}" aria-label="Job name" placeholder="+ Name this job — e.g. Crest Drive, Kitchen &amp; Bath"></div>`;
}

/** "WORK ORDER TOTAL" — the header GRAND TOTAL's breakdown card (the work order's own 0% tax). */
export function renderWomTotalsCard(d: WomData): string {
  const t = womTotalsCard(d);
  const row = (l: string, v: string, cls = '') => `<div class="wom-tc-row${cls}"><span class="wom-tc-l">${l}</span><span class="wom-tc-v num">${v}</span></div>`;
  return `<div class="wom-tc-h"><span>Work Order Total</span><button type="button" class="wom-tc-x" data-wom-tclose aria-label="Close the breakdown">✕</button></div>`
    + row('<span class="wom-tc-mat">🧱 Materials</span>', fmtMoney(t.materials)) + row('<span class="wom-tc-lab">🔨 Labor</span>', fmtMoney(t.labor))
    + '<hr class="wom-tc-sep">' + row('Subtotal', fmtMoney(t.subtotal)) + row(esc(t.taxLabel), fmtMoney(t.tax))
    + '<hr class="wom-tc-sep">' + row('Total', fmtMoney(t.total), ' is-hi')
    + '<hr class="wom-tc-sep">' + row('Margin', esc(t.margin), ' is-margin');
}

/**
 * The app's top bar bell and its panel (`renderNotifPanel`, Notifications → Active): the job's one
 * notice under "🔨 Jobs" (icon, title, second line, 🕒 date stamp), or "🎉 All caught up!".
 * The stamp is the app's `n.date` fallback (no first-seen time in a demo).
 */
export function renderWomBell(d: WomData, s: WomState): string {
  const n = womNotice(d, s);
  const body = n
    ? `<div class="wom-np-sec"><span><span aria-hidden="true">🔨</span> Jobs</span><span class="wom-np-ct">1</span></div>`
      + `<button type="button" class="wom-np-item is-p${n.priority}" data-wom-notice><span class="wom-np-ic" aria-hidden="true">🔨</span>`
      + `<span class="wom-np-b"><span class="wom-np-t">${esc(n.title)}</span><span class="wom-np-s">${esc(n.sub)}</span><span class="wom-np-st" title="Dated ${esc(fmtDate(n.date))}">🕒 ${esc(fmtDate(n.date))}</span></span></button>`
    : '<div class="wom-np-empty">🎉 All caught up!<br><span>No active alerts right now</span></div>';
  return `<button type="button" class="wom-bell${n ? ' has-n' : ''}" data-wom-bell aria-expanded="false" aria-controls="wom-np" aria-label="${n ? `Notifications: 1 new — ${esc(n.label)}` : 'Notifications: none'}">🔔${n ? '<span class="wom-bell-n" aria-hidden="true">1</span>' : ''}</button>`
    + `<div class="wom-np" id="wom-np" role="region" aria-label="Notifications" tabindex="-1" data-wom-np hidden><div class="wom-np-h"><strong>Notifications</strong></div>${body}</div>`;
}

// ----------------------------------------------------------- the paper --

const roBox = (v: string, cls = '') => `<span class="wom-in${cls}" data-wom-ro>${v}</span>`;

/** ISSUED / START / END / INSTALLER / SALES REP / SALES REP 2 beside the WORK ORDER box. */
export function renderWomFields(d: WomData, s: WomState): string {
  const crew = d.installers.find((p) => p.id === s.crew);
  const date = (iso: ISODate | '', ph: string, cls: string, title: string) => `<span class="wom-in wom-in-d${iso ? '' : ' is-ph'}${cls}" data-wom-ro="when" title="${esc(title)}">${iso ? womUsDate(iso) : ph}</span>`;
  return `<dt>Issued</dt><dd>${roBox(womUsDate(d.issued), ' wom-in-d is-b')}</dd>
    <dt>Start</dt><dd>${date(s.start, 'mm/dd/yyyy', '', 'First day on site — moving it keeps the same number of days')}</dd>
    <dt>End</dt><dd>${date(s.end, 'mm/dd/yyyy', s.start ? '' : ' is-off', s.start ? 'Last day on site' : 'Pick a start date first')}</dd>
    <dt>Installer</dt><dd>${womInstallerLocked(s)
      ? `<span class="wom-in wom-in-sel${crew ? '' : ' is-ph'}" data-wom-ro>${crew ? `${esc(crew.name)} · ${esc(crew.trade ?? 'Installer')}` : 'Select...'}</span>`
      : `<button type="button" class="wom-in wom-in-sel${crew ? '' : ' is-ph'}" data-wom-inst aria-label="Installer: ${crew ? esc(crew.name) : 'none'} — change">${crew ? `${esc(crew.name)} · ${esc(crew.trade ?? 'Installer')}` : 'Select...'}</button><button type="button" class="wom-addinst" data-wom-honest="addInst" title="Split this job into a second work order for another installer">+ Add Installer</button>`}</dd>
    <dt>Sales Rep</dt><dd><span class="wom-in wom-in-sel" data-wom-ro>${esc(d.rep.name)}</span></dd>
    <dt>Sales Rep 2</dt><dd><span class="wom-in wom-in-sel" data-wom-ro>— None —</span></dd>`;
}

export function renderWomMatInfo(_d: WomData, s: WomState, i: number): string {
  const inv = womItem(s);
  const st = womStock(s);
  return `<button type="button" class="wom-info" data-wom-info="mat:${i}" title="Click for full product details">ⓘ Material Info</button>${inv ? `<span class="wom-bar" aria-hidden="true">|</span> Available: <span class="num">${st.available}</span> ${esc(st.uom)}` : ''}`;
}
export function renderWomMatChip(_d: WomData, s: WomState, i: number): string {
  const c = womChip(s, i);
  if (c.kind === 'allocated') return '<span class="wom-chip is-alloc" title="Allocated from on-hand inventory">📦 Allocated from inventory</span>';
  if (c.kind === 'eta') return `<span class="wom-chip is-eta" title="Estimated delivery — set in the Order Materials window">🚚 Est. delivery: ${fmtDate(c.eta)}</span>`;
  return '<span class="wom-chip" title="Not yet ordered — set delivery date in Order Materials window">🚚 Est. delivery: —</span>';
}
export function renderWomStatus(_d: WomData, s: WomState): string {
  return `<span class="wom-st-k">Status:</span> ${pillHTML(s.status, ' wom-st-pill')}`;
}

/** A column's or the section totals' PDF pill. The app gives these no tooltip (only the row rails' and
 *  the Site Details pills have one), so the name says what it switches. */
const pdfPill = (on: boolean, label: string, what: string) => `<button type="button" class="wom-pdf${on ? ' is-on' : ''}" data-wom-honest="pdf" aria-label="${esc(what)}: ${on ? 'in PDF' : 'hidden from PDF'}">${on ? '👁 in PDF' : `🚫 ${label}`}</button>`;
/** A row's ⋮ tools and PDF eye; each names its own line, so four rows are four different buttons. */
const railPill = (item: string): string => `<span class="wom-rail"><button type="button" class="wom-rail-t" data-wom-honest="rail" title="Row tools" aria-label="Row tools: ${esc(item)}">⋮</button><button type="button" class="wom-rail-p" data-wom-honest="pdf" title="Visible in PDF — click to hide" aria-label="Visible in PDF: ${esc(item)} — click to hide">👁 in PDF</button></span>`;

function linesHead(first: string): string {
  return `<thead><tr>
    <th scope="col" class="wom-c-item">${first} <span class="wom-ti" aria-hidden="true">ⓘ</span></th>
    <th scope="col" class="wom-c-desc"><span class="wom-thp">${pdfPill(true, '', 'Description column')}</span>Description <span class="wom-ti" aria-hidden="true">ⓘ</span></th>
    <th scope="col" class="wom-c-qty"><span class="wom-thp">${pdfPill(true, '', 'Qty / UOM column')}</span>Qty <span class="wom-th-sub">/ UOM</span> <span class="wom-ti" aria-hidden="true">ⓘ</span></th>
    <th scope="col" class="wom-c-cost"><span class="wom-thp">${pdfPill(false, 'hidden', 'Co. Cost column')}</span>Co. Cost <span class="wom-ti" aria-hidden="true">ⓘ</span></th>
    <th scope="col" class="wom-c-tot"><span class="wom-thp">${pdfPill(false, 'hidden', 'Total column')}</span>Total <span class="wom-ti" aria-hidden="true">ⓘ</span></th>
  </tr></thead>`;
}

function richEditor(id: string, label: string, text: string, ph: string, cls: string): string {
  const sw = [['#FEF08A', 'yellow'], ['#BBF7D0', 'green'], ['#BAE6FD', 'blue'], ['#FBCFE8', 'pink'], ['#FED7AA', 'orange']];
  // Names come from sr-only text (no aria-label), so the visible glyph never fights the name;
  // swatches keep an 18px look on a 24px target.
  const tb = (label: string, glyph: string) => `<button type="button" class="wom-rt" data-wom-honest="fmt" title="${label}"><span aria-hidden="true">${glyph}</span><span class="sr-only">${label}</span></button>`;
  return `<div class="wom-rich ${cls}"><div class="wom-rtb" role="toolbar" aria-label="Format ${esc(label)}">
      ${tb('Bold', '<b>B</b>')}${tb('Italic', '<i>I</i>')}${tb('Underline', '<u>U</u>')}${tb('Strikethrough', '<s>S</s>')}
      <span class="wom-rsep" aria-hidden="true"></span>
      <select class="wom-rsize" data-wom-fmtsel aria-label="Text size"><option value="">Size</option>${[10, 11, 12, 13, 14, 16, 18, 20, 24].map((n) => `<option>${n}${n === 13 ? ' (default)' : ''}</option>`).join('')}</select>
      <span class="wom-rsep" aria-hidden="true"></span>
      <span class="wom-rhi" aria-hidden="true">Hi:</span>${sw.map(([c, n]) => `<button type="button" class="wom-rsw" style="--sw:${c}" data-wom-honest="fmt" title="Highlight ${n}"><span class="sr-only">Highlight ${n}</span></button>`).join('')}${tb('Remove highlight', '×').replace('wom-rt', 'wom-rsw is-x')}
      <span class="wom-rsep" aria-hidden="true"></span>
      ${tb('Bulleted list', '•≡')}${tb('Numbered list', '1≡')}
      <span class="wom-rsep" aria-hidden="true"></span>
      ${tb('Clear formatting', 'T<sub>x</sub>')}
    </div><div class="wom-red" id="${id}" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${esc(label)}" data-placeholder="${esc(ph)}">${esc(text)}</div></div>`;
}

export function renderWomPaper(d: WomData, s: WomState): string {
  const ct = d.costTotals;
  const mats = d.materials.map((m, i) => {
    const h = cartonHint({ quantity: m.quantity, coveragePerUOM: m.coveragePerUOM, purchaseUOM: m.purchaseUOM, costUOM: m.coverageUOM, coverageUOM: m.coverageUOM });
    return `<tr class="wom-row">
      <td class="wom-c-item" data-l="Item">${railPill(m.item)}${roBox(esc(m.item), ' wom-in-name is-mat')}
        <div class="wom-infoline" data-wom-matinfo="${i}">${renderWomMatInfo(d, s, i)}</div>
        <div class="wom-areas"><span class="wom-pin" aria-hidden="true">📍</span>${roBox(esc(m.areas), ' wom-in-area')}</div>
        <div class="wom-chipline" data-wom-matchip="${i}">${renderWomMatChip(d, s, i)}</div></td>
      <td class="wom-c-desc" data-l="Description">${roBox(esc(m.style))}</td>
      <td class="wom-c-qty" data-l="Qty / UOM"><div class="wom-qrow">${roBox(m.quantity.toFixed(2), ' wom-in-num')}${roBox('—', ' wom-in-uom')}</div>${h ? `<div class="wom-qhint"><b>📦 ${esc(h.count)}</b> <span>${esc(h.equals)}</span></div>` : ''}</td>
      <td class="wom-c-cost wom-priv" data-l="Co. Cost"><div class="wom-mrow"><span class="wom-cur" aria-hidden="true">$</span>${roBox(m.companyCost.toFixed(2), ' wom-in-num')}</div><button type="button" class="wom-price" data-wom-honest="price" title="Click to edit price &amp; margin">$ Price ${fmtMoney(m.retailPrice)}</button></td>
      <td class="wom-c-tot wom-priv" data-l="Total"><div class="wom-mrow"><span class="wom-cur is-g" aria-hidden="true">$</span>${roBox(materialLineCost(m).toFixed(2), ' wom-in-num is-g')}</div></td>
    </tr>`;
  }).join('');
  const labs = d.labors.map((l, i) => `<tr class="wom-row">
      <td class="wom-c-item" data-l="Labor item">${railPill(l.name)}${roBox(esc(l.name), ' wom-in-name is-lab')}
        <div class="wom-infoline"><button type="button" class="wom-info" data-wom-info="lab:${i}" title="Click for full labor details">ⓘ Labor Info</button></div>
        <div class="wom-areas"><span class="wom-pin" aria-hidden="true">📍</span>${roBox(esc(l.areas), ' wom-in-area')}</div></td>
      <td class="wom-c-desc" data-l="Description">${roBox(l.description ? esc(l.description) : 'Details...', l.description ? '' : ' is-ph')}</td>
      <td class="wom-c-qty" data-l="Qty / UOM"><div class="wom-qrow">${roBox(l.quantity.toFixed(2), ' wom-in-num')}${roBox('—', ' wom-in-uom')}</div></td>
      <td class="wom-c-cost wom-priv" data-l="Co. Cost"><div class="wom-mrow"><span class="wom-cur" aria-hidden="true">$</span>${roBox(l.companyCost.toFixed(2), ' wom-in-num')}</div><button type="button" class="wom-price" data-wom-honest="price" title="Click to edit price &amp; margin">$ Price ${fmtMoney(l.retailPrice)}</button></td>
      <td class="wom-c-tot wom-priv" data-l="Total"><div class="wom-mrow"><span class="wom-cur is-g" aria-hidden="true">$</span>${roBox(laborLineCost(l).toFixed(2), ' wom-in-num is-g')}</div></td>
    </tr>`).join('');
  const secFoot = `<div class="wom-addrow"><button type="button" class="wom-addline" data-wom-honest="addLine">+ Add line item</button></div><div class="wom-sectot"><span>Section totals</span>${pdfPill(false, 'hidden', 'Section totals')}</div>`;
  return `<div class="wom-p-top">
      <div class="wom-p-co">
        <div class="wom-logo">${PINYON_LOGO}<span class="wom-logo-t"><b>Pinyon</b><small>Flooring Co.</small></span></div>
        <dl class="wom-shop"><dt>Address</dt><dd>${esc(d.shop.address)}<br>${esc(d.shop.city)}</dd><dt>Website</dt><dd>${esc(d.shop.website)}</dd><dt>Phone</dt><dd>${esc(d.shop.phone)}</dd><dt>License</dt><dd>${esc(d.shop.license)}</dd></dl>
      </div>
      <div class="wom-p-wo">
        <div class="wom-wobox"><div class="wom-wobox-h">Work Order</div><div class="wom-wobox-n">${esc(d.wo)}</div></div>
        <dl class="wom-fields" data-wom-fields>${renderWomFields(d, s)}</dl>
      </div>
    </div>
    <div class="wom-two">
      <section class="wom-box" aria-labelledby="wom-site-h"><h5 class="wom-box-h" id="wom-site-h">Site Details</h5><div class="wom-box-b">
        <dl class="wom-site"><dt>Label</dt><dd>${roBox(esc(d.site.label))}</dd><dt>Contact</dt><dd>${roBox(esc(d.site.contact))}</dd><dt>Address</dt><dd>${roBox(esc(d.site.address))}${roBox(d.site.address2 ? esc(d.site.address2) : 'Suite / Unit (optional)', d.site.address2 ? '' : ' is-ph')}</dd></dl>
        <div class="wom-showpdf"><span class="wom-showpdf-k">Show on PDF</span><button type="button" class="wom-pdf" data-wom-honest="pdf" title="Hidden from the work order PDF">🚫 Contact name</button><button type="button" class="wom-pdf" data-wom-honest="pdf" title="Hidden from the work order PDF">🚫 Contact phone</button></div>
      </div></section>
      <section class="wom-box" aria-labelledby="wom-prop-h"><h5 class="wom-box-h" id="wom-prop-h">Property Notes &amp; Access</h5><div class="wom-box-b">
        <div class="wom-warn"><textarea class="wom-ta" aria-labelledby="wom-prop-h" placeholder="Gate codes, lockbox, parking, alarm codes, dog in back — anything the crew needs to know on site." rows="4"></textarea>
        <p class="wom-warn-f">💾 Also saved to <strong>${esc(d.property.name)}</strong> property — reused on the next WO for this site.</p></div>
      </div></section>
    </div>
    <section class="wom-sec" aria-labelledby="wom-mat-h"><div class="wom-band"><h5 id="wom-mat-h">🧱 Materials</h5><span class="num">Cost: ${fmtMoney(ct.materials)}</span></div>
      <div class="wom-sec-b"><table class="wom-lt" aria-labelledby="wom-mat-h">${linesHead('Item')}<tbody>${mats}</tbody></table>${secFoot}</div></section>
    <section class="wom-sec" aria-labelledby="wom-lab-h"><div class="wom-band"><h5 id="wom-lab-h">🔨 Labor</h5><span class="num">Cost: ${fmtMoney(ct.labor)}</span></div>
      <div class="wom-sec-b"><table class="wom-lt" aria-labelledby="wom-lab-h">${linesHead('Labor Item')}<tbody>${labs}</tbody></table>${secFoot}</div></section>
    <section class="wom-sec" aria-labelledby="wom-jn-h"><div class="wom-band is-note"><h5 id="wom-jn-h">📝 Job Notes</h5><span class="wom-band-sub">internal · the scope, carried over from the quote · not on the work order PDF or anything sent to the installer</span></div>
      <div class="wom-sec-b is-white">${richEditor('wom-jn', 'Job notes', d.jobNotes, 'Describe the scope of work — areas, special notes, etc.', 'is-tall')}</div></section>
    <section class="wom-sec is-crew" aria-labelledby="wom-wn-h"><div class="wom-band is-crew"><h5 id="wom-wn-h"><span class="wom-emoji" aria-hidden="true">🧰</span> Work Order Notes</h5><span class="wom-band-sub">for the crew · printed on the work order, never on the quote or invoice</span></div>
      <div class="wom-sec-b is-white">${richEditor('wom-wn', 'Work order notes', '', 'Notes for the crew on this job — what to check first, prep, who to call on site…', '')}</div></section>
    <table class="wom-ptot" aria-label="Work order totals"><tbody>
      <tr><th scope="row">Materials</th><td class="num">${fmtMoney(ct.materials)}</td></tr>
      <tr><th scope="row">Labor</th><td class="num">${fmtMoney(ct.labor)}</td></tr>
      <tr><th scope="row">Subtotal</th><td class="num">${fmtMoney(ct.subtotal)}</td></tr>
      <tr><th scope="row">Tax</th><td class="num">${fmtMoney(ct.tax)}</td></tr>
      <tr class="is-total"><th scope="row">Total</th><td class="num">${fmtMoney(ct.total)}</td></tr>
    </tbody></table>
    <div class="wom-status" data-wom-status>${renderWomStatus(d, s)}</div>
    <div class="wom-pfoot">${esc(d.shop.name)} | ${esc(d.shop.address)}, ${esc(d.shop.city)} | ${esc(d.shop.phone)}<em>Thank you for choosing ${esc(d.shop.name)}!</em></div>`;
}

// ---------------------------------------------------- tasks and notes --

export function renderWomTasks(d: WomData, s: WomState): string {
  const t = womTasks(d, s);
  const rows = t.pending.map((x) => {
    const due = womTaskDue(x.due, s.today);
    const pre = due.status === 'overdue' ? '⚠ OVERDUE · ' : '';
    return `<li class="wom-task is-${due.status}"><button type="button" class="a-btn a-btn-sm a-success wom-task-ok" data-wom-task="${x.i}" title="Mark complete" aria-label="Mark complete: ${esc(x.title)}">✓</button>
      <div class="wom-task-t"><span class="wom-task-n">${esc(x.title)}</span><span class="wom-task-d">${pre}Due ${esc(due.label)} · For: 🧑‍💼 ${esc(d.taskFor)}</span></div>
      <button type="button" class="a-btn a-btn-sm a-outline wom-task-open" data-wom-honest="taskOpen">Open</button></li>`;
  }).join('');
  const done = t.done.length
    ? `<details class="wom-tdone"><summary>Show ${t.done.length} completed</summary><ul>${t.done.map((x) => `<li><span aria-hidden="true">✓</span> <s>${esc(x.title)}</s></li>`).join('')}</ul></details>`
    : '';
  return `<div class="wom-card-h"><span class="wom-card-ic is-blue" aria-hidden="true">✅</span><h5 class="wom-card-t" id="wom-tasks-h">Job Tasks <span class="wom-card-sub">${t.pending.length} pending · ${t.done.length} done</span></h5></div>
    ${rows ? `<ul class="wom-tasklist">${rows}</ul>` : '<p class="wom-tasknone">No pending tasks.</p>'}${done}`;
}

// ------------------------------------------------------ the demo clock --

export function renderWomClock(d: WomData, s: WomState): string {
  const st = womStock(s);
  const next = womNextStop(d, s);
  const done = s.status === 'paid';
  return `<div class="wom-clock-l"><span aria-hidden="true">📅</span> Demo clock <b data-wom-today>${fmtWeekdayShort(s.today)}</b></div>
    <button type="button" class="mod-ctl-btn" data-wom-skip="${next.date}"${done ? ' disabled' : ''}>${esc(next.label)} <span aria-hidden="true">›</span></button>
    <div class="wom-stock" role="group" aria-label="Stock of ${esc(womItem(s).productName ?? '')}, ${esc(womItem(s).matNum)}, in ${esc(st.uom)}s">
      <span class="wom-stock-k">${esc(womItem(s).productName ?? '')} <small>${esc(womItem(s).matNum)} · ${esc(st.uom)}s</small></span>
      <span class="wom-stock-v"><small>On hand</small><b class="num" data-wom-sv="onHand">${st.onHand}</b></span>
      <span class="wom-stock-v"><small>Allocated</small><b class="num" data-wom-sv="allocated">${st.allocated}</b></span>
      <span class="wom-stock-v"><small>Available</small><b class="num" data-wom-sv="available">${st.available}</b></span>
    </div>`;
}

// ---------------------------------------------------------- the island --

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

export function initWorkOrderModules(): void {
  document.querySelectorAll<HTMLElement>('[data-wom]').forEach(initOne);
}

function initOne(root: HTMLElement): void {
  if (root.dataset.womReady) return;
  root.dataset.womReady = '1';
  const dataEl = root.querySelector('[data-wom-data]');
  if (!dataEl) return;
  const d = JSON.parse(dataEl.textContent || '{}') as WomData;
  let s: WomState = womInitialState(d);

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const hdr = $('[data-wom-hdr]');
  const paper = $('[data-wom-paper]');
  const tasksEl = $('[data-wom-tasks]');
  const clock = $('[data-wom-clock]');
  const noteEl = $('[data-wom-note]');
  const topDate = $('[data-wom-topdate]');
  const bellSlot = $('[data-wom-bellslot]');
  const body = $('[data-wom-body]');
  const dlg = $<HTMLDialogElement>('[data-wom-dlg]');
  const toastEl = $('[data-wom-toast]');
  const live = $('[data-wom-live]');
  const task = $('[data-task]');
  const reset = $<HTMLButtonElement>('[data-wom-reset]');
  const taskText = task.textContent || '';

  // ---- motion: dialogs rise; changed numbers glow; nothing moves under reduced motion ----
  const fx = { open: (_b: Element) => {}, glow: (_e: Element) => {} };
  gsap.matchMedia().add({ motion: '(prefers-reduced-motion: no-preference)' }, () => {
    fx.open = (b) => { gsap.fromTo(b, { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' }); };
    fx.glow = (e) => { gsap.fromTo(e, { backgroundColor: 'rgba(0,116,211,.22)' }, { backgroundColor: 'rgba(0,116,211,0)', duration: 1.1, ease: 'power1.out', clearProps: 'backgroundColor' }); };
    return () => { fx.open = () => {}; fx.glow = () => {}; };
  });

  const toast = appToaster(toastEl, dlg);
  let liveTimer = 0;
  function announce(msg: string): void {
    window.clearTimeout(liveTimer);
    live.textContent = '';
    liveTimer = window.setTimeout(() => { live.textContent = msg; }, 60);
  }
  const say = (msg: string, type: 'success' | 'info' | 'warning' | 'error' = 'info') => { toast(msg, type); announce(msg); };

  // ---- render: the status-driven bits only, so typing in the notes is never lost ----
  let notes: string[] = [];
  const tasksAtStart = womTasksAtStart(d);
  const slotHTML = new WeakMap<Element, string>();
  const setHTML = (el: Element, html: string) => { if (slotHTML.get(el) === html) return; el.innerHTML = html; slotHTML.set(el, html); };
  function render(): void {
    const prevSv = Array.from(clock.querySelectorAll<HTMLElement>('[data-wom-sv]')).map((e) => e.textContent);
    setHTML(clock, withAppIcons(renderWomClock(d, s)));
    const sv = Array.from(clock.querySelectorAll<HTMLElement>('[data-wom-sv]'));
    sv.forEach((e, i) => { if (prevSv.length && prevSv[i] !== e.textContent) fx.glow(e.parentElement!); });
    noteEl.hidden = !notes.length;
    setHTML(noteEl, notes.length ? `<span aria-hidden="true">🕒</span><span>${notes.map(esc).join('<br>')}</span>` : '');
    topDate.textContent = fmtWeekdayShort(s.today);
    setHTML(bellSlot, withAppIcons(renderWomBell(d, s)));
    setHTML($('[data-wom-pill]'), pillHTML(s.status));
    setHTML($('[data-wom-actions]'), withAppIcons(renderWomActions(d, s)));
    setHTML($('[data-wom-lock]'), withAppIcons(renderWomLock(d, s)));
    setHTML($('[data-wom-fields]'), withAppIcons(renderWomFields(d, s)));
    paper.querySelectorAll<HTMLElement>('[data-wom-matinfo]').forEach((e) => { setHTML(e, withAppIcons(renderWomMatInfo(d, s, Number(e.dataset.womMatinfo)))); });
    paper.querySelectorAll<HTMLElement>('[data-wom-matchip]').forEach((e) => { setHTML(e, withAppIcons(renderWomMatChip(d, s, Number(e.dataset.womMatchip)))); });
    setHTML($('[data-wom-status]'), renderWomStatus(d, s));
    setHTML(tasksEl, withAppIcons(renderWomTasks(d, s)));
    if (s.status === 'paid' && !task.classList.contains('is-done')) {
      task.classList.add('is-done');
      task.textContent = `Done: ${d.wo} went from ordering materials to paid — on to the Archive.`;
    } else if (!task.classList.contains('is-done')) {
      const want = womScheduleHint(d, s) || taskText;
      if (task.textContent !== want) task.textContent = want;
    }
    reset.hidden = s.status === d.start && s.today === d.dates.approved && s.tasksDone.every((v, i) => v === tasksAtStart[i]);
    syncScroll();
  }
  /** The page scrolls inside the frame on wide screens: then (only) it is a keyboard stop. */
  function syncScroll(): void {
    const scrolls = body.scrollHeight > body.clientHeight + 2;
    if (scrolls) body.setAttribute('tabindex', '0'); else body.removeAttribute('tabindex');
  }
  window.addEventListener('resize', syncScroll, { passive: true });

  const primaryBtn = () => root.querySelector<HTMLButtonElement>('[data-wom-primary]');
  function focusNext(): void {
    const b = primaryBtn();
    if (b && !b.disabled) { b.focus({ preventScroll: true }); return; }
    root.querySelector<HTMLElement>('[data-wom-done]')?.focus({ preventScroll: true });
  }
  function nextStep(): string {
    const v = womPrimaryView(d, s);
    if (v.kind === 'text') return ` ${plain(v.text)}.`;
    if (v.kind !== 'button') return '';
    return v.locked ? ` Next: ${plain(v.text)}, locked until the invoice is paid.` : ` Next: ${plain(v.text)}.`;
  }

  /** Move the clock to a step's story day first (never back); what happened on the way goes in the strip. */
  function goTo(date: ISODate, opts: { quietDelivery?: boolean } = {}): string[] {
    const from = s.today;
    const happened = womGoTo(d, s, date, opts);
    if (s.today !== from) notes = [`Demo clock moved ${fmtWeekdayShort(from)} → ${fmtWeekdayShort(s.today)}.`, ...happened];
    return happened;
  }
  function stepTo(step: WomStepKey, opts: { quietDelivery?: boolean } = {}): void {
    goTo(womStepDay(d, s, step), opts);
    render();
  }
  /** After a step: toast, render, announce, focus the next thing to do. */
  function finish(r: WomStep, extra = ''): boolean {
    if (!r.ok) { say(r.toast, r.toastKind); return false; }
    if (r.notes.length) notes = [...notes, ...r.notes];
    render();
    toast(r.toast, 'success');
    announce(`${r.toast}.${extra} Work order status: ${WO_LABELS[s.status]}.${nextStep()}${notes.length ? ` ${notes.join(' ')}` : ''}`);
    return true;
  }

  // ---- dialogs: a native modal <dialog>; Esc closes; focus returns to the opener ----
  let opener: HTMLElement | null = null;
  let openerKey = '';
  const KEYS = ['data-wom-pos', 'data-wom-bell', 'data-wom-total', 'data-wom-info', 'data-wom-primary', 'data-wom-skip'];
  const keyOf = (el: HTMLElement | null): string => {
    for (const k of KEYS) if (el?.hasAttribute(k)) { const v = el.getAttribute(k); return v ? `[${k}="${v}"]` : `[${k}]`; }
    return '';
  };
  function openModal(html: string, o: { labelledBy: string; focus?: string; alert?: boolean; width?: number }): HTMLElement {
    closeModal(false);
    const a = document.activeElement as HTMLElement | null;
    opener = a && a !== document.body && root.contains(a) ? a : null;
    openerKey = keyOf(opener);
    dlg.style.setProperty('--dlg-w', `${o.width ?? 480}px`);
    dlg.setAttribute('aria-labelledby', o.labelledBy);
    if (o.alert) dlg.setAttribute('role', 'alertdialog'); else dlg.removeAttribute('role');
    dlg.innerHTML = `<div class="a-dlg">${withAppIcons(html)}</div>`;
    dlg.showModal();
    const box = dlg.querySelector<HTMLElement>('.a-dlg')!;
    fx.open(box);
    const first = (o.focus ? box.querySelector<HTMLElement>(o.focus) : null) ?? box.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus({ preventScroll: true });
    return box;
  }
  function closeModal(restore = true): void {
    if (!dlg.open) return;
    dlg.close();
    dlg.innerHTML = '';
    if (restore) {
      const back = opener?.isConnected ? opener : openerKey ? root.querySelector<HTMLElement>(openerKey) : null;
      if (back && !(back as HTMLButtonElement).disabled) back.focus({ preventScroll: true }); else focusNext();
    }
    opener = null;
    openerKey = '';
  }
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeModal(); });
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) closeModal(); });
  // Every window: ✕ / Cancel / Close, and the honest buttons inside.
  dlg.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-close],[data-wom-honest]');
    if (!t) return;
    if (t.matches('[data-close]')) closeModal();
    else say(HONEST[t.dataset.womHonest!] ?? HONEST.ro!);
  });
  const dlgHead = (id: string, title: string) => `<div class="a-dlg-h"><h4 id="${id}">${title}</h4><button type="button" class="a-x" data-close aria-label="Close">✕</button></div>`;

  // ---------------------------------------------- Order Materials / Manage POs --
  function openOrderMaterials(): void {
    const win: WomPO[] = s.pos.map((p, i) => (p.ordered ? p : womFreshPO(d, i, s.today)));
    const sel = win.map(() => false);
    const orderable = () => win.map((_p, i) => (womLineFate(s, i) === 'open' ? i : -1)).filter((i) => i >= 0);
    const done = orderable().length === 0;
    const inv = womItem(s);
    const title = `📦 ${done ? 'Manage POs' : 'Order Materials'} — ${esc(d.wo)} · ${esc(d.customer.name)}`;
    const info = (done ? ORDER_MATERIALS_INFO.done : ORDER_MATERIALS_INFO.todo).replace('Finish', '<strong>Finish</strong>').replace('Ordered tab', '<strong>Ordered</strong> tab');
    const lineHTML = (i: number) => {
      const m = d.materials[i]!;
      const po = win[i]!;
      const fate = womLineFate(s, i);
      const locked = fate !== 'open';
      const ro = locked ? ' disabled' : '';
      const dateRo = fate === 'allocated' ? ' disabled' : '';
      const fr = po.freight === '' ? '' : Number(po.freight).toFixed(2);
      const badge = fate === 'allocated' ? ['a-green', '📦 Allocated from inventory'] : fate === 'ordered' ? ['a-blue', '✓ PO created'] : ['a-gray', '○ Not selected'];
      return `<div class="wom-line" data-om-row="${i}" data-fate="${fate === 'open' ? 'none' : fate}">
        <div class="wom-line-h"><input type="checkbox" id="wom-om-${i}" data-om-line="${i}"${locked ? ' checked disabled' : ''} title="${locked ? 'This line is already allocated/ordered' : 'Select this line to mark as ordered'}">
          <label class="wom-line-name" for="wom-om-${i}"><b>${esc(m.item)}</b><span><span class="wom-mono">#${esc(m.matNum)}</span> · ${esc(m.style)} · ${esc(m.vendor)}</span></label>
          <span class="a-pill ${badge[0]}" data-om-fate>${badge[1]}</span></div>
        <div class="wom-line-f">
          <div><label class="a-label" for="wom-om-q-${i}">Quantity</label><div class="wom-inrow"><input class="a-input num" type="number" step="0.01" id="wom-om-q-${i}" data-om-q="${i}" value="${po.qty.toFixed(2)}"${ro}><span class="wom-unit">${esc(m.coverageUOM)}</span></div><span class="wom-unit">${inv ? `📦 ${womStock(s).onHand} on hand` : 'Not in inventory yet'}</span></div>
          <div><label class="a-label" for="wom-om-c-${i}">Cost / Unit</label><div class="wom-inrow"><span class="wom-unit" aria-hidden="true">$</span><input class="a-input num" type="number" step="0.01" id="wom-om-c-${i}" data-om-c="${i}" value="${po.cost.toFixed(2)}"${ro}></div><span class="wom-unit">Line total: <b class="num" data-om-lt="${i}">${fmtMoney(po.qty * po.cost)}</b></span></div>
          <div><label class="a-label" for="wom-om-po-${i}">PO #</label><input class="a-input wom-po-in" id="wom-om-po-${i}" data-om-po="${i}" value="${esc(po.poNumber)}" placeholder="Auto-generated"${ro}></div>
          <div><label class="a-label" for="wom-om-od-${i}">Order Date</label><input class="a-input" type="date" id="wom-om-od-${i}" data-om-od="${i}" value="${po.orderDate}"${dateRo}></div>
          <div><label class="a-label" for="wom-om-ed-${i}">Est. Delivery</label><input class="a-input" type="date" id="wom-om-ed-${i}" data-om-ed="${i}" value="${po.eta}"${dateRo}></div>
          <div><label class="a-label" for="wom-om-fr-${i}">Est. Freight</label><div class="wom-inrow"><span class="wom-unit" aria-hidden="true">$</span><input class="a-input num" type="number" step="0.01" min="0" id="wom-om-fr-${i}" data-om-fr="${i}" value="${fr}" placeholder="0.00"${dateRo}></div></div>
        </div></div>`;
    };
    // The PO record itself (Purchase Orders → Job POs): where FloorLogic marks it received.
    const jpoHTML = () => s.pos.filter((p) => p.ordered).map((p) => {
      const i = s.pos.indexOf(p);
      const m = d.materials[i]!;
      return `<tr><td class="wom-mono">${esc(p.jpo)}</td><td><b>${esc(m.item)}</b> <span class="wom-mono wom-muted">#${esc(m.matNum)}</span><br><span class="wom-muted">${esc(m.style)} · ${esc(m.vendor)}</span></td>
        <td class="num">${p.qty.toFixed(2)} ${esc(m.coverageUOM)}</td><td class="num r">${fmtMoney(p.qty * p.cost)}</td><td>${fmtDate(p.eta)}</td>
        <td>${p.received ? '<span class="a-pill a-green">Received</span>' : '<span class="a-pill a-blue">Ordered</span>'}</td>
        <td class="r">${p.received ? `<span class="wom-muted">${fmtDate(p.received)}</span>` : `<button type="button" class="a-btn a-btn-sm a-success" data-om-recv="${i}" title="Mark as received">✓ Receive</button>`}</td></tr>`;
    }).join('');
    const box = openModal(
      dlgHead('wom-om-h', title)
      + `<div class="a-dlg-b wom-om-b"><div class="a-info">💡 <strong>How this works:</strong> ${info}</div>`
      + (done ? '' : '<div class="wom-selall"><input type="checkbox" id="wom-om-all" data-om-all><label for="wom-om-all">Select all orderable</label><span class="wom-selcount" data-om-count aria-live="polite"></span></div>')
      + `<div class="wom-tiles" data-om-tiles></div><div class="wom-lines" data-om-lines>${win.map((_p, i) => lineHTML(i)).join('')}</div>`
      + (done ? `<section class="wom-jpo" aria-labelledby="wom-jpo-h"><h5 id="wom-jpo-h">🛒 Purchase order <span class="wom-muted">— in FloorLogic this row is on Purchase Orders → Job POs</span></h5><div class="wom-jpo-s" tabindex="0" role="region" aria-labelledby="wom-jpo-h"><table class="wom-jpo-t"><thead><tr><th scope="col">PO #</th><th scope="col">Product</th><th scope="col">Qty</th><th scope="col" class="r">Total</th><th scope="col">Est. delivery</th><th scope="col">Status</th><th scope="col" class="r"><span class="sr-only">Receive</span></th></tr></thead><tbody data-om-jpo>${jpoHTML()}</tbody></table></div></section>` : '')
      + `</div><div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-close>${done ? 'Close' : 'Cancel'}</button>${done ? '' : '<button type="button" class="a-btn a-primary" data-om-finish>Finish</button>'}</div>`,
      { labelledBy: 'wom-om-h', width: 1100, focus: done ? (s.pos.some((p) => p.ordered && !p.received) ? '[data-om-recv]' : '[data-close]') : '#wom-om-all' },
    );
    function sync(): void {
      const ord = orderable();
      const n = ord.filter((i) => sel[i]).length;
      const lockedN = win.length - ord.length;
      const skipped = ord.length - n;
      const total = win.reduce((a, p, i) => a + (sel[i] ? p.qty * p.cost + (Number(p.freight) || 0) : 0), 0);
      const count = box.querySelector('[data-om-count]');
      if (count) count.innerHTML = `<strong>${n}</strong> of ${ord.length} orderable selected${skipped ? ` · ${skipped} skipped` : ''}${lockedN ? ` · ${lockedN} already done` : ''}`;
      const all = box.querySelector<HTMLInputElement>('[data-om-all]');
      if (all) all.checked = ord.length > 0 && n === ord.length;
      box.querySelector('[data-om-tiles]')!.innerHTML = `<div class="wom-tile is-sel"><span>Selected to order</span><b class="num">${n}</b></div><div class="wom-tile is-done"><span>Already allocated / ordered</span><b class="num">${lockedN}</b></div><div class="wom-tile is-skip"><span>Pending / skipped</span><b class="num">${skipped}</b></div><div class="wom-tile is-total"><span>Selected Total</span><b class="num">${fmtMoney(total)}</b></div>`;
      box.querySelectorAll<HTMLElement>('[data-om-row]').forEach((row) => {
        const i = Number(row.dataset.omRow);
        if (womLineFate(s, i) !== 'open') return;
        row.dataset.fate = sel[i] ? 'selected' : 'none';
        const f = row.querySelector('[data-om-fate]')!;
        f.className = `a-pill ${sel[i] ? 'a-green' : 'a-gray'}`;
        f.innerHTML = withAppIcons(sel[i] ? '✓ Will be marked Ordered' : '○ Not selected');
        const lt = row.querySelector('[data-om-lt]');
        if (lt) lt.textContent = fmtMoney(win[i]!.qty * win[i]!.cost);
      });
    }
    sync();
    box.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement;
      const n = (k: string) => Number(t.dataset[k]);
      if (t.matches('[data-om-line]')) { sel[n('omLine')] = t.checked; sync(); return; }
      if (t.matches('[data-om-all]')) {
        orderable().forEach((i) => { sel[i] = t.checked; });
        box.querySelectorAll<HTMLInputElement>('[data-om-line]:not([disabled])').forEach((cb) => { cb.checked = t.checked; });
        sync();
        return;
      }
      if (t.matches('[data-om-q]')) { win[n('omQ')]!.qty = Math.max(0, Number(t.value) || 0); sync(); return; }
      if (t.matches('[data-om-c]')) { win[n('omC')]!.cost = Math.max(0, Number(t.value) || 0); sync(); return; }
      if (t.matches('[data-om-po]')) { win[n('omPo')]!.poNumber = t.value.trim(); return; }
      const field = t.matches('[data-om-od]') ? 'orderDate' : t.matches('[data-om-ed]') ? 'estimatedDelivery' : t.matches('[data-om-fr]') ? 'freight' : null;
      if (!field) return;
      const i = n(field === 'orderDate' ? 'omOd' : field === 'estimatedDelivery' ? 'omEd' : 'omFr');
      const po = win[i]!;
      if (field === 'freight') {
        const raw = t.value.trim();
        const v: number | '' = raw === '' ? '' : Math.round((Number(raw) || 0) * 100) / 100;
        if (v !== '' && v < 0) { say("Freight can't be negative", 'warning'); t.value = ''; return; }
        if ((po.freight === '' ? '' : Number(po.freight)) === v) return;
        po.freight = v;
      } else if (field === 'orderDate') {
        if ((t.value || '') === po.orderDate) return;
        po.orderDate = (t.value || s.today) as ISODate;
      } else {
        if ((t.value || '') === po.eta) return;
        po.eta = (t.value || addDays(s.today, 14)) as ISODate;
      }
      sync();
      // A PO'd line's dates and freight save straight to its PO (_omUpdatePO).
      if (po.ordered) { s.pos[i] = po; render(); say(poFieldSavedToast(po.poNumber, field), 'success'); }
    });
    box.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('button');
      if (!t) return;
      if (t.matches('[data-om-recv]')) {
        const i = Number(t.dataset.omRecv);
        if (s.today < womStepDay(d, s, 'receive')) stepTo('receive', { quietDelivery: true });
        const r = womReceive(d, s, i);
        if (!finish(r)) return;
        // Refresh the window in place: the line is now held from stock; the PO row is received.
        const row = box.querySelector<HTMLElement>(`[data-om-row="${i}"]`);
        if (row) row.outerHTML = withAppIcons(lineHTML(i));
        box.querySelector('[data-om-jpo]')!.innerHTML = withAppIcons(jpoHTML());
        sync();
        box.querySelector<HTMLElement>('[data-close]')?.focus({ preventScroll: true });
        return;
      }
      if (!t.matches('[data-om-finish]')) return;
      const picked = orderable().filter((i) => sel[i] && win[i]!.qty > 0);
      const r = womOrder(d, s, win, picked);
      if (!r.ok) { say(r.toast, r.toastKind); return; }
      closeModal(false);
      const jpos = picked.map((i) => s.pos[i]!.jpo).join(', ');
      finish(r, ` Purchase order ${jpos} filed, PO # ${picked.map((i) => s.pos[i]!.poNumber).join(', ')}, est. delivery ${fmtDate(s.pos[picked[0]!]!.eta)}.`);
      focusNext();
    });
  }

  // ------------------------------------------------------- Schedule Install --
  function openSchedule(): void {
    const opts = d.installers.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} · ${esc(p.trade ?? 'Installer')} 🔧</option>`).join('');
    // Like the app, the window opens with what the job already has (empty the first time); the
    // story's dates are on the site's task line above the app, not typed in for you.
    const start = s.start;
    const end = s.end;
    const crew = s.crew;
    let days = Math.max(1, start && end ? installSpan(start, end).days ?? 1 : 1);
    const box = openModal(
      dlgHead('wom-sc-h', `📅 Schedule Install · ${esc(d.wo)}`)
      + `<div class="a-dlg-b"><div class="a-custbox"><span class="a-label">Customer</span><div><strong>${esc(d.customer.name)}</strong> · ${esc(d.customer.phone)}</div><span class="a-label wom-mt">Site Address</span><div>${esc(d.site.address)}</div></div>
        <div class="a-row2">
          <div class="a-field"><label for="wom-sc-start">Start date <span class="a-req" aria-hidden="true">*</span></label><input class="a-input" type="date" id="wom-sc-start" value="${start}" aria-required="true"></div>
          <div class="a-field"><label for="wom-sc-end">End date <span class="a-req" aria-hidden="true">*</span></label><input class="a-input" type="date" id="wom-sc-end" value="${end}" min="${start}" aria-required="true" aria-describedby="wom-sc-span"><div class="wom-span" id="wom-sc-span" aria-live="polite"></div></div>
        </div>
        <div class="a-field"><label for="wom-sc-inst">Assigned Installer</label><select class="a-select" id="wom-sc-inst"><option value="">— Unassigned —</option>${opts}</select></div>
        <p class="a-help">Pick the first and last day on site — the same day for a one-day job. Setting the dates flips the WO to <strong>Scheduled</strong>. You can save just an installer without dates — the WO stays in <strong>Ready to Schedule</strong> until you pick them.</p></div>`
      + '<div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-close>Cancel</button><button type="button" class="a-btn a-primary" data-sc-save>📅 Schedule</button></div>',
      { labelledBy: 'wom-sc-h', width: 560, focus: '[data-sc-save]' },
    );
    const startEl = box.querySelector<HTMLInputElement>('#wom-sc-start')!;
    const endEl = box.querySelector<HTMLInputElement>('#wom-sc-end')!;
    const instEl = box.querySelector<HTMLSelectElement>('#wom-sc-inst')!;
    instEl.value = crew;
    const span = box.querySelector<HTMLElement>('#wom-sc-span')!;
    const hint = () => {
      const h = installRangeHint(startEl.value, endEl.value);
      span.className = `wom-span${h.kind === 'error' ? ' is-err' : ''}`;
      span.innerHTML = h.kind === 'span' ? withAppIcons(`${h.icon} <strong>${esc(h.label)}</strong>${esc(h.rest)}`) : esc(h.text);
    };
    hint();
    startEl.addEventListener('change', () => { endEl.value = endFollowingStart(startEl.value, days); endEl.min = startEl.value || ''; hint(); });
    endEl.addEventListener('change', () => { const sp = installSpan(startEl.value, endEl.value); if (sp.days !== undefined) days = sp.days; hint(); });
    box.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('button');
      if (!t?.matches('[data-sc-save]')) return;
      const r = womSchedule(d, s, { start: startEl.value as ISODate | '', end: endEl.value as ISODate | '', crew: instEl.value });
      if (!r.ok) { say(r.toast, r.toastKind); return; }
      closeModal(false);
      finish(r);
      focusNext();
    });
  }

  // ------------------------------------------------- Material / Labor Info --
  function openInfo(kind: 'mat' | 'lab', i: number): void {
    const kv = (k: string, v: string) => `<div class="wom-kv"><span>${k}</span><span>${v}</span></div>`;
    const sec = (t: string, rows: string) => `<div class="wom-isec"><h5>${t}</h5>${rows}</div>`;
    const money = (n: number) => fmtMoney(n);
    let html = '';
    if (kind === 'mat') {
      const m = d.materials[i]!;
      const st = womStock(s);
      const pr = womRowPricing(m, false);
      const cartons = cartonHint({ quantity: m.quantity, coveragePerUOM: m.coveragePerUOM, purchaseUOM: m.purchaseUOM, costUOM: m.coverageUOM, coverageUOM: m.coverageUOM });
      const po = s.pos[i];
      html = sec('Identification', kv('Item Name', esc(m.item)) + kv('Material #', `<span class="wom-mono">${esc(m.matNum)}</span>`) + kv('SKU', '<span class="wom-mono">—</span>') + kv('Vendor', esc(m.vendor)) + kv('Style', esc(m.style)) + kv('Color', '—') + kv('PO Number', `<span class="wom-mono">${po?.ordered ? esc(po.poNumber) : '—'}</span>`) + kv('Source', '<span class="a-pill a-green">Inventory</span>'))
        + sec('Units &amp; Coverage', kv('Quantity', `<span class="num">${m.quantity.toFixed(2)}</span> ${esc(m.coverageUOM)}`) + kv('Purchase UOM', esc(m.purchaseUOM)) + kv('Coverage / Unit', `<span class="num">${m.coveragePerUOM}</span> ${esc(m.coverageUOM)} per ${esc(m.purchaseUOM)}`)
          + (cartons ? kv('Purchase Qty', `<span class="num">${cartons.cartons}</span> ${esc(womUnits(cartons.cartons, m.purchaseUOM).replace(/^\d+ /, ''))} needed`) : '')
          + kv('Available Stock', `<span class="num wom-avail${st.available >= m.quantity ? ' is-ok' : ''}">${st.available}</span> ${esc(st.uom)}`))
        + `<div class="wom-ipriv"><h5>Internal Pricing <small>— never shown to customer</small></h5>${kv('Company Cost', money(m.companyCost)) + kv('Retail Price', money(m.retailPrice)) + kv('Line Total', money(pr.lineTotal)) + kv('Line Cost', money(pr.lineCost)) + (pr.margin ? kv('Margin', `<b class="wom-blue">${pr.margin}%</b> <span class="wom-muted">(${money(pr.profit)} profit)</span>`) : '')}</div>`
        + '<div class="a-info"><strong>💡 Tip:</strong> This item is linked to the Inventory. Click "Edit in Inventory" to update the default pricing or stock info.</div>';
    } else {
      const l = d.labors[i]!;
      const pr = womRowPricing(l, true);
      html = sec('Identification', kv('Labor Name', esc(l.name)) + kv('Description', l.description ? esc(l.description) : '—') + kv('Labor ID', '<span class="wom-mono">(manual)</span>'))
        + sec('Units', kv('Quantity', `<span class="num">${laborBillQty(l.quantity).toFixed(2)}</span>`) + kv('UOM', esc(l.uom || '—')))
        + `<div class="wom-ipriv"><h5>Internal Pricing <small>— never shown to customer</small></h5>${kv('Company Cost', money(l.companyCost)) + kv('Retail Price', money(l.retailPrice)) + kv('Line Total', money(pr.lineTotal)) + kv('Line Cost', money(pr.lineCost)) + (pr.margin ? kv('Margin', `<b class="wom-blue">${pr.margin}%</b> <span class="wom-muted">(${money(pr.profit)} profit)</span>`) : '')}</div>`;
    }
    openModal(
      dlgHead('wom-in-h', kind === 'mat' ? '🧱 Material Info' : '🔨 Labor Info') + `<div class="a-dlg-b wom-info-b">${html}</div>`
      + `<div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-close>Close</button>${kind === 'mat' ? '<button type="button" class="a-btn a-outline" data-wom-honest="editProduct">✏️ Edit Product</button>' : ''}<button type="button" class="a-btn a-primary" data-wom-honest="replace">🔍 Search / Replace</button></div>`,
      { labelledBy: 'wom-in-h', width: 560, focus: '[data-close]' },
    );
  }

  // ------------------------------------------------- Invoice + Take Payment --
  function invPill(): string {
    const st = womInvoiceStatus(d, s);
    // The app's stored payment status: "Deposit" = a deposit is paid and a balance is still open.
    const tip = st === 'paid' ? 'Paid in full' : st === 'deposit' ? 'Payment status: deposit paid, balance still open' : 'Payment status: nothing paid yet';
    return `<span class="a-pill ${st === 'paid' ? 'a-green' : st === 'deposit' ? 'a-amber' : 'a-gray'}" title="${tip}">${st === 'paid' ? 'Paid' : st === 'deposit' ? 'Deposit' : 'Unpaid'}</span>`;
  }
  /** The window's heading follows the ☐ / ☑ Final Invoice switch: "Invoice IN-5981" or "Final Invoice IN-5981". */
  const invTitle = (): string => `🧾 ${womInvoiceTitle(s)} ${esc(d.invoice.number)} <span data-iv-pill>${invPill()}</span>`;
  function openInvoice(): void {
    const draw = () => {
      const bal = womBalance(d, s);
      const due = womTakePayDue(d, s);
      const pays = s.payments.length
        ? `<table class="wom-ptable"><thead><tr><th scope="col">Date</th><th scope="col">Method</th><th scope="col" class="r">Amount</th></tr></thead><tbody>${s.payments.map((p) => `<tr><td>${fmtDate(p.date)}</td><td>${esc(paymentTypeLabel(p))}</td><td class="r num wom-green">${fmtMoney(p.amount)}</td></tr>`).join('')}</tbody></table>`
        : '<p class="wom-muted">No payments recorded yet.</p>';
      return `<div class="wom-iv-top"><button type="button" class="wom-final${s.finalInvoice ? ' is-final' : ''}" data-iv-final aria-pressed="${s.finalInvoice}" title="When active, the live invoice asks the customer for 100% of the remaining balance instead of just the deposit">${s.finalInvoice ? '☑' : '☐'} Final Invoice</button>
          <div class="wom-iv-due"><span>${due.split ? 'Due Now' : 'Balance Due'}</span><b class="num">${fmtMoney(due.split ? due.dueNow : bal)}</b><small>${esc(womDueNote(d, due))}</small></div></div>
        <table class="wom-itot"><tbody><tr><th scope="row">Subtotal</th><td class="num">${fmtMoney(d.invoice.subtotal)}</td></tr><tr><th scope="row">Tax (${+(d.invoice.taxRate * 100).toFixed(3)}%)</th><td class="num">${fmtMoney(d.invoice.screenTotal - d.invoice.subtotal)}</td></tr><tr class="is-grand"><th scope="row">Total</th><td class="num">${fmtMoney(d.invoice.screenTotal)}</td></tr><tr class="is-paid"><th scope="row">Paid</th><td class="num">${fmtMoney(womPaid(s))}</td></tr><tr class="is-bal${bal > 0.005 ? ' is-due' : ''}"><th scope="row">Balance</th><td class="num">${fmtMoney(bal)}</td></tr></tbody></table>
        <div class="wom-pays"><h5>💳 Payments</h5>${pays}</div>`;
    };
    const box = openModal(
      dlgHead('wom-iv-h', invTitle())
      + `<div class="a-dlg-b"><p class="wom-sub">${esc(d.customer.name)} · ${esc(d.invoice.paymentTerms)} · the invoice for ${esc(d.wo)}</p><div data-iv-body>${draw()}</div></div>`
      + `<div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-close>Close</button>${canTakePayment(womBalance(d, s)) ? '<button type="button" class="a-btn a-success" data-iv-take>💰 Take Payment</button>' : '<span class="wom-paidtext">✅ Paid in Full</span>'}</div>`,
      { labelledBy: 'wom-iv-h', width: 560, focus: '[data-iv-take]' },
    );
    box.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('button');
      if (!t) return;
      if (t.matches('[data-iv-final]')) {
        const r = womToggleFinal(d, s);
        box.querySelector('#wom-iv-h')!.innerHTML = withAppIcons(invTitle());
        box.querySelector('[data-iv-body]')!.innerHTML = withAppIcons(draw());
        say(r.toast, 'success');
        box.querySelector<HTMLElement>('[data-iv-final]')?.focus({ preventScroll: true });
      } else if (t.matches('[data-iv-take]')) {
        const back = opener;
        closeModal(false);
        openTakePayment(back);
      }
    });
  }

  function openTakePayment(returnTo: HTMLElement | null): void {
    // The balance is taken on its story day (Mon after the install: Chuck's check).
    if (s.today < womStepDay(d, s, 'payment')) stepTo('payment');
    const bal = womBalance(d, s);
    const due = womTakePayDue(d, s);
    const amt = womTakePayAmount(d, s);
    // recordPayment's window opens as the app's does: on Cash, the Check # box hidden and empty.
    const methods = RECORD_PAYMENT_METHODS.map((m) => `<option>${m}</option>`).join('');
    const box = openModal(
      dlgHead('wom-tp-h', `💰 Take Payment — ${esc(d.invoice.number)}`)
      + `<div class="a-dlg-b"><div class="wom-tpdue"><div><strong>Due now: ${fmtMoney(due.dueNow)}</strong> · Balance ${fmtMoney(bal)}</div><small>${esc(womDueNote(d, due))}</small>${due.split ? `<div class="wom-tpq"><button type="button" class="a-btn a-btn-sm a-outline" data-tp-set="${due.dueNow.toFixed(2)}">Due now</button><button type="button" class="a-btn a-btn-sm a-outline" data-tp-set="${bal.toFixed(2)}">Full balance</button></div>` : ''}</div>
        <div class="a-tabs" role="tablist" aria-label="How the payment is taken"><button type="button" class="a-tab" role="tab" id="wom-tab-rec" aria-selected="true" aria-controls="wom-pane-rec" data-tp-tab="rec">📝 Record Payment</button><button type="button" class="a-tab" role="tab" id="wom-tab-card" aria-selected="false" aria-controls="wom-pane-card" data-tp-tab="card" tabindex="-1">💳 Charge Card</button></div>
        <div id="wom-pane-rec" role="tabpanel" aria-labelledby="wom-tab-rec" class="wom-pane">
          <div class="a-field"><label for="wom-tp-amt">Amount</label><input class="a-input num" id="wom-tp-amt" type="number" step="0.01" min="0" max="${bal.toFixed(2)}" inputmode="decimal" value="${amt.toFixed(2)}" aria-describedby="wom-tp-err"><p class="wom-tp-err" id="wom-tp-err" role="alert" hidden></p></div>
          <div class="a-field"><label for="wom-tp-method">Method</label><select class="a-select" id="wom-tp-method">${methods}</select></div>
          <div class="a-field" data-tp-chk hidden><label for="wom-tp-chk">Check #</label><input class="a-input" id="wom-tp-chk" type="text" placeholder="e.g. 1042" autocomplete="off"></div>
          <div class="a-field"><label for="wom-tp-date">Date</label><input class="a-input" id="wom-tp-date" type="date" value="${s.today}"></div>
        </div>
        <div id="wom-pane-card" role="tabpanel" aria-labelledby="wom-tab-card" class="wom-pane" hidden>
          <div class="wom-cardrow"><div class="wom-cardcol"><label class="a-label" for="wom-tp-camt">Amount</label><span class="wom-camt"><span aria-hidden="true">$</span><input class="a-input num" id="wom-tp-camt" type="number" step="0.01" min="0.50" inputmode="decimal" value="${Math.max(0.5, amt).toFixed(2)}"></span></div>
          <div class="wom-cardcol"><span class="a-label">Customer</span><div class="wom-cname2">${esc(d.customer.name)}</div>${d.customer.email ? `<div class="wom-cmail">${esc(d.customer.email)}</div>` : ''}</div></div>
          <div class="wom-cardbox"><p>${esc(HONEST.card)}</p></div>
        </div></div>`
      + '<div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-close>Cancel</button><button type="button" class="a-btn a-primary" data-tp-save>Record Payment</button></div>',
      { labelledBy: 'wom-tp-h', width: 480, focus: '#wom-tp-amt' },
    );
    if (returnTo) { opener = returnTo; openerKey = keyOf(returnTo); }
    const method = box.querySelector<HTMLSelectElement>('#wom-tp-method')!;
    const amtEl = box.querySelector<HTMLInputElement>('#wom-tp-amt')!;
    const saveBtn = box.querySelector<HTMLButtonElement>('[data-tp-save]')!;
    const errEl = box.querySelector<HTMLElement>('#wom-tp-err')!;
    amtEl.addEventListener('input', () => { if (!errEl.hidden) { errEl.hidden = true; errEl.textContent = ''; amtEl.removeAttribute('aria-invalid'); } });
    amtEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveBtn.click(); } });
    method.addEventListener('change', () => { box.querySelector<HTMLElement>('[data-tp-chk]')!.hidden = method.value !== 'Check'; });
    const tabs = Array.from(box.querySelectorAll<HTMLButtonElement>('[data-tp-tab]'));
    const setTab = (k: string, focus = false) => {
      tabs.forEach((t) => { const on = t.dataset.tpTab === k; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; if (on && focus) t.focus(); });
      box.querySelector<HTMLElement>('#wom-pane-rec')!.hidden = k !== 'rec';
      box.querySelector<HTMLElement>('#wom-pane-card')!.hidden = k !== 'card';
      saveBtn.innerHTML = withAppIcons(k === 'rec' ? 'Record Payment' : '💳 Charge Card');
      saveBtn.disabled = k !== 'rec';
    };
    box.querySelector('[role="tablist"]')!.addEventListener('keydown', (e) => {
      const k = (e as KeyboardEvent).key;
      if (k === 'ArrowRight' || k === 'ArrowLeft') { e.preventDefault(); const cur = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true'); setTab(tabs[(cur + 1) % 2]!.dataset.tpTab!, true); }
    });
    box.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('button');
      if (!t) return;
      if (t.matches('[data-tp-set]')) {
        // _takePaySetAmt: the card's amount follows, never below $0.50.
        amtEl.value = t.dataset.tpSet!;
        box.querySelector<HTMLInputElement>('#wom-tp-camt')!.value = Math.max(0.5, Number(t.dataset.tpSet)).toFixed(2);
        amtEl.focus();
        return;
      }
      if (t.matches('[data-tp-tab]')) { setTab(t.dataset.tpTab!); return; }
      if (!t.matches('[data-tp-save]')) return;
      const a = paymentAmount(amtEl.value);
      if (a === null) { say(ENTER_VALID_AMOUNT, 'warning'); return; }
      const over = womOverpayRefusal(d, s, a);
      if (over) { errEl.textContent = over; errEl.hidden = false; amtEl.setAttribute('aria-invalid', 'true'); amtEl.focus(); amtEl.select(); return; }
      const chk = box.querySelector<HTMLInputElement>('#wom-tp-chk')!.value.trim();
      const pay: WomPayment = { amount: a, method: method.value, date: (box.querySelector<HTMLInputElement>('#wom-tp-date')!.value || s.today) as ISODate };
      if (pay.method === 'Check' && chk) pay.checkNumber = chk;
      const r = womRecordPayment(d, s, pay);
      if (!r.ok) { say(r.toast, r.toastKind); return; }
      closeModal(false);
      finish(r, ` Invoice ${d.invoice.number}: ${womInvoiceStatus(d, s)}, balance ${fmtMoney(womBalance(d, s))}.`);
      focusNext();
    });
  }

  /** ✅ Mark Job Complete — asks first when the materials are not in, in the same window as the no-installer question. */
  function completeJob(): void {
    const warn = womCompleteWarning(d, s);
    if (!warn) { finish(womComplete(d, s)); focusNext(); return; }
    const box = openModal(
      dlgHead('wom-cf-h', `Mark ${esc(d.wo)} complete?`)
      + `<div class="a-dlg-b"><p>${esc(warn)}</p><p class="wom-muted">OK → mark it complete anyway<br>Cancel → go back and receive the materials first</p></div>`
      + '<div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-close>Cancel</button><button type="button" class="a-btn a-primary" data-cf-ok>OK</button></div>',
      { labelledBy: 'wom-cf-h', alert: true, focus: '[data-close]' },
    );
    box.addEventListener('click', (e) => {
      if (!(e.target as HTMLElement).closest('[data-cf-ok]')) return;
      closeModal(false);
      finish(womComplete(d, s));
      focusNext();
    });
  }

  // ---------------------------------------------------- installer payout --
  function openPayout(): void {
    if (s.today < womStepDay(d, s, 'payout')) stepTo('payout');
    const crew = d.installers.find((p) => p.id === s.crew);
    if (!crew) {
      const box = openModal(
        dlgHead('wom-cf-h', `Mark ${esc(d.wo)} as Paid?`)
        + `<div class="a-dlg-b"><p>No installer assigned to ${esc(d.wo)}.</p><p>Assign one first to record a payment to a technician, or mark this WO Paid without recording a payment?</p><p class="wom-muted">OK → mark Paid without payment<br>Cancel → go back and assign an installer first</p></div>`
        + '<div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-close>Cancel</button><button type="button" class="a-btn a-primary" data-cf-ok>OK</button></div>',
        { labelledBy: 'wom-cf-h', alert: true, focus: '[data-cf-ok]' },
      );
      box.addEventListener('click', (e) => {
        if (!(e.target as HTMLElement).closest('[data-cf-ok]')) return;
        closeModal(false);
        finish(womMarkPaid(d, s));
        focusNext();
      });
      return;
    }
    // The same window "Know the profit" opens from Job Costing (payout-window.ts).
    const owed = d.payout.amount;
    const pre = s.status === 'ready_to_be_paid' || s.status === 'paid';
    openPayoutWindow({
      openModal: (html, o) => openModal(html, { labelledBy: 'wom-py-h', ...o }),
      titleId: 'wom-py-h',
      ic: withAppIcons,
      pill: (st) => pillHTML(st),
      toast: (msg, kind) => say(msg, kind ?? 'info'),
      alertAsk: async (msg) => { say(msg, 'error'); },
      confirmAsk: async () => true,
      soon: (key) => say(HONEST[key === 'draft' ? 'draft' : 'print']!),
      person: { id: crew.id, name: crew.name },
      job: { number: d.wo, address: d.site.address, customer: d.customer.name, status: s.status, scheduledDate: s.start },
      owed,
      suggested: d.payout.checkNumber,
      payee: crew.name,
      today: s.today,
      rows: [{ amount: owed, estText: `est. ${fmtMoney(owed)}`, costIds: [], ticked: true, pre: true, note: '' }],
      closesJob: pre,
      checkTaken: () => null,
      checkOnFile: () => null,
      record: (spec) => {
        const row = spec.lines.filter((l) => l.kind === 'labor').reduce((t, l) => t + l.amount, 0);
        const other = spec.lines.filter((l) => l.kind === 'other').reduce((t, l) => t + l.amount, 0);
        const r = womPayout(d, s, { rowTicked: row > 0, rowAmount: row, otherAmount: other });
        if (!r.ok) return r.toast;
        closeModal(false);
        finish(r);
        focusNext();
        return null;
      },
    });
  }

  // ------------------------------------------------------ the bell's notice --
  /** The bell's panel: open under the bell, closed by Escape, a click outside, or opening the notice. */
  function bellPanel(open?: boolean): void {
    const bell = bellSlot.querySelector<HTMLElement>('[data-wom-bell]');
    const np = bellSlot.querySelector<HTMLElement>('[data-wom-np]');
    if (!bell || !np) return;
    const on = open ?? np.hidden;
    np.hidden = !on;
    bell.setAttribute('aria-expanded', String(on));
    if (on) (np.querySelector<HTMLElement>('[data-wom-notice]') ?? np).focus?.({ preventScroll: true });
  }
  document.addEventListener('click', (e) => {
    const np = bellSlot.querySelector<HTMLElement>('[data-wom-np]');
    if (np && !np.hidden && !bellSlot.contains(e.target as Node)) bellPanel(false);
  });
  bellSlot.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key !== 'Escape') return;
    const np = bellSlot.querySelector<HTMLElement>('[data-wom-np]');
    if (!np || np.hidden) return;
    e.stopPropagation();
    bellPanel(false);
    bellSlot.querySelector<HTMLElement>('[data-wom-bell]')?.focus();
  });

  /** The notice's window (`openNotificationDetailModal`, the job types): what the app shows and offers. */
  function openNotice(): void {
    const n = womNotice(d, s);
    if (!n) return;
    const crew = d.installers.find((p) => p.id === s.crew);
    const urg = womNoticeUrgency(n);
    const row = (k: string, v: string) => `<div class="wom-nd-row"><span class="wom-nd-k">${k}</span><span class="wom-nd-v">${v}</span></div>`;
    const whenCls = n.kind === 'job-overdue' ? 'wom-nd-late' : n.kind === 'job-today' ? 'wom-today' : n.kind === 'job-scheduled' ? 'wom-nd-soon' : 'wom-muted';
    // _ndRangeInputs: Start "to" End; the end keeps the job's days on site and moves with the start.
    const from = n.kind === 'job-scheduled' ? s.start : s.today;
    let days = n.kind === 'job-needs-schedule' ? 1 : Math.max(1, s.start && s.end ? installSpan(s.start, s.end).days ?? 1 : 1);
    const range = `<input type="date" class="a-input wom-nd-date" id="wom-nd-start" value="${from}" title="Start date" aria-label="Start date"><span class="wom-muted">to</span><input type="date" class="a-input wom-nd-date" id="wom-nd-end" value="${endFollowingStart(from, days)}" min="${from}" title="End date" aria-label="End date">`;
    const btn = (cls: string, attr: string, label: string) => `<button type="button" class="a-btn a-btn-sm ${cls}" ${attr}>${label}</button>`;
    const startBtn = s.status !== 'in_progress' ? btn('a-primary', 'data-nd-start', `${d.icons.play} Mark In Progress`) : '';
    const startOutline = s.status !== 'in_progress' ? btn('a-outline', 'data-nd-start', `${d.icons.play} Mark In Progress`) : '';
    const quick = n.kind === 'job-needs-schedule' ? ['Set the install dates', range + btn('a-primary', 'data-nd-set', '📅 Schedule')]
      : n.kind === 'job-overdue' ? ['Resolve', btn('a-success', 'data-nd-done', '✅ Mark Complete') + range + btn('a-primary', 'data-nd-set', '📅 Reschedule')]
      : n.kind === 'job-scheduled' ? ['Reschedule or update', range + btn('a-primary', 'data-nd-set', '📅 Save new date') + startOutline]
      : ['Today\'s job', startBtn + btn('a-success', 'data-nd-done', '✅ Mark Complete')];
    const box = openModal(
      `<div class="wom-nd-h"><span class="wom-nd-ic is-p${n.priority}" aria-hidden="true">🔨</span><div><h4 id="wom-nd-t">${esc(n.title)}</h4><span class="wom-urg is-${urg.cls}">${esc(urg.label)}</span></div><button type="button" class="a-x" data-close aria-label="Close">✕</button></div>`
      + `<div class="a-dlg-b"><div class="wom-nd-sum">${row('Job', `<strong>${esc(d.wo)}</strong> ${pillHTML(s.status)}`) + row('Customer', `<strong>${esc(d.customer.name)}</strong> · <button type="button" class="a-link" data-wom-honest="call">${esc(d.customer.phone)}</button>`) + (d.site.address ? row('Site', esc(d.site.address)) : '') + row('Scheduled', `<span class="${whenCls}">${esc(womNoticeWhen(n, s))}</span>`) + row('Crew', crew ? esc(crew.name) : '<span class="wom-nd-nocrew">⚠ No crew assigned</span>') + (d.jobNotes ? row('Scope', esc(d.jobNotes)) : '')}</div>
        <div class="wom-nd-g"><div class="wom-nd-l">${quick[0]}</div><div class="wom-nd-btns">${quick[1]}</div></div>
        <div class="wom-nd-g"><div class="wom-nd-l">Contact ${esc(d.customer.name)}</div><div class="wom-nd-btns"><button type="button" class="a-btn a-btn-sm a-outline" data-wom-honest="call">📞 Call</button><button type="button" class="a-btn a-btn-sm a-outline" data-wom-honest="email">✉️ Email</button></div></div></div>`
      + '<div class="a-dlg-f wom-nd-f"><span class="wom-nd-fl"><button type="button" class="a-btn a-btn-sm a-outline" data-wom-honest="snooze">🕒 Snooze</button><button type="button" class="a-btn a-btn-sm a-outline" data-nd-dismiss>✕ Dismiss</button></span><button type="button" class="a-btn a-btn-sm a-outline" data-close>Close</button><button type="button" class="a-btn a-btn-sm a-primary" data-nd-open>Open Job →</button></div>',
      { labelledBy: 'wom-nd-t', width: 560, focus: n.kind === 'job-today' ? (s.status !== 'in_progress' ? '[data-nd-start]' : '[data-nd-done]') : n.kind === 'job-overdue' ? '[data-nd-done]' : '#wom-nd-start' },
    );
    const startEl = box.querySelector<HTMLInputElement>('#wom-nd-start');
    const endEl = box.querySelector<HTMLInputElement>('#wom-nd-end');
    startEl?.addEventListener('change', () => { if (!endEl) return; endEl.value = endFollowingStart(startEl.value, days); endEl.min = startEl.value || ''; });
    endEl?.addEventListener('change', () => { const sp = installSpan(startEl?.value, endEl.value); if (sp.days !== undefined) days = sp.days; });
    box.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('button');
      if (!t) return;
      if (t.matches('[data-nd-start]')) { closeModal(false); finish(womStart(d, s)); focusNext(); }
      else if (t.matches('[data-nd-done]')) { closeModal(false); completeJob(); }
      else if (t.matches('[data-nd-set]')) {
        const r = womNoticeSchedule(d, s, (startEl?.value ?? '') as ISODate | '', (endEl?.value ?? '') as ISODate | '');
        if (!r.ok) { say(r.toast, r.toastKind); return; }
        closeModal(false); finish(r); focusNext();
      }
      else if (t.matches('[data-nd-dismiss]')) { s.noticeDismissed = n.id; closeModal(false); render(); announce('Notice dismissed'); focusNext(); }
      else if (t.matches('[data-nd-open]')) { closeModal(false); say(HONEST.openJob!); focusNext(); }
    });
  }

  // -------------------------------------------------------------- wiring --
  root.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    if (dlg.contains(el)) return;
    const b = el.closest<HTMLElement>('button, [data-wom-ro]');
    if (!b || !root.contains(b)) return;
    if (b.matches('[data-wom-honest]')) { say(HONEST[b.dataset.womHonest!] ?? HONEST.ro!); return; }
    if (b.matches('[data-wom-ro]')) { say(HONEST[b.dataset.womRo || 'ro'] ?? HONEST.ro!); return; }
    if (b.matches('[data-wom-inst]')) { openSchedule(); return; }
    if (b.matches('[data-wom-info]')) { const [k, i] = b.dataset.womInfo!.split(':'); openInfo(k as 'mat' | 'lab', Number(i)); return; }
    if (b.matches('[data-wom-pos]')) { openOrderMaterials(); return; }
    if (b.matches('[data-wom-bell]')) { bellPanel(); return; }
    if (b.matches('[data-wom-notice]')) { bellPanel(false); bellSlot.querySelector<HTMLElement>('[data-wom-bell]')?.focus({ preventScroll: true }); openNotice(); return; }
    if (b.matches('[data-wom-total]')) { if (totHover.onClick() === 'toggle') toggleTotals(); return; }
    if (b.matches('[data-wom-tclose]')) { toggleTotals(false); return; }
    if (b.matches('[data-wom-task]')) {
      const i = Number(b.dataset.womTask);
      s.tasksDone[i] = true;
      render();
      say(`✅ Task completed: ${d.tasks[i]!.title}`, 'success');
      (tasksEl.querySelector<HTMLElement>('[data-wom-task]') ?? tasksEl.querySelector<HTMLElement>('summary'))?.focus({ preventScroll: true });
      return;
    }
    if (b.matches('[data-wom-skip]')) {
      const date = b.dataset.womSkip as ISODate;
      closeModal(false);
      const happened = goTo(date);
      render();
      announce(`Demo clock: ${fmtWeekdayShort(s.today)}. ${happened.join('. ') || 'Nothing changed overnight.'} Work order status: ${WO_LABELS[s.status]}.${nextStep()}`);
      clock.querySelector<HTMLElement>('[data-wom-skip]')?.focus({ preventScroll: true });
      return;
    }
    if (b.matches('[data-wom-reset]')) {
      closeModal(false);
      s = womInitialState(d);
      notes = [];
      task.classList.remove('is-done');
      task.textContent = taskText;
      render();
      announce(`Started over. ${d.wo} is back at ${WO_LABELS[s.status]}, ${fmtWeekdayShort(s.today)}.`);
      focusNext();
      return;
    }
    if (!b.matches('[data-wom-primary]') || (b as HTMLButtonElement).disabled) return;
    switch (b.dataset.action) {
      case 'orderMaterials': stepTo('order'); openOrderMaterials(); break;
      case 'schedule': stepTo('schedule'); openSchedule(); break;
      case 'complete': stepTo('complete'); completeJob(); break;
      case 'viewFinalInvoice': openInvoice(); break;
      case 'markPaid': openPayout(); break;
    }
  });
  // The note editors' Size picker only formats in the app.
  root.addEventListener('change', (e) => {
    const t = e.target as HTMLSelectElement;
    if (t.matches('[data-wom-fmtsel]')) { t.value = ''; say(HONEST.fmt!); }
  });
  // The totals card: the header GRAND TOTAL's dropdown; Esc or a click outside closes it.
  function toggleTotals(force?: boolean, focus = true): void {
    const btn = $('[data-wom-total]');
    const card = $('[data-wom-tcard]');
    const open = force ?? card.hidden;
    card.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (!open) totHover.reset();
    if (open && focus) card.querySelector<HTMLElement>('[data-wom-tclose]')?.focus({ preventScroll: true });
    else if (!open && card.contains(document.activeElement)) btn.focus({ preventScroll: true });
  }
  // "Hover or click to see the breakdown": a resting mouse opens it (focus stays put), a click pins it.
  const totHover = hoverOpen({
    zone: $('.wom-h-tot'),
    button: $('[data-wom-total]'),
    isOpen: () => !$('[data-wom-tcard]').hidden,
    open: () => toggleTotals(true, false),
    close: () => toggleTotals(false),
  });
  document.addEventListener('mousedown', (e) => {
    const card = root.querySelector<HTMLElement>('[data-wom-tcard]');
    if (card && !card.hidden && !(e.target as HTMLElement).closest('.wom-h-tot')) toggleTotals(false);
  });
  hdr.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('[data-wom-tcard]').hidden) { e.preventDefault(); toggleTotals(false); } });

  render();
  root.classList.add('is-live');
  root.dataset.hydrated = ''; // the integrated QA (qa-chain.mjs) looks for [data-hydrated]
}

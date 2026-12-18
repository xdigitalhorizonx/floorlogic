// "Quote a job" — QT-5981 in today's quote builder, the customer's live link on their phone, and the
// office turning the customer's approval into WO-5981 + IN-5981.
//
// The current app (landmark-flooring-app origin/main, 2026-12-17), drawn from its own code:
//   builder — renderQuoteBuilder (index L20574): header bar (L20704-20714), the paper's shop block,
//             Bill To / Site Details (L20720-20757), the section band (renderSec L20773), the line
//             table with its "in PDF" column pills (L20994), bundles (qbBuildBundleBannerHtml L21909,
//             _bndHeadHtml L22050, _bndGroupHtml L22055), the material and labor rows
//             (qbBuildMatRowHtml L21364, qbBuildLabRowHtml L21386, the carton chip
//             qbBuildQtyExtraHtml L21349, "Available" qbBuildItemInfoLine L21336, "Add areas"
//             _lnAreasParts L19805), Section Totals (L20990), Job Notes + TOTAL (L20810-20856),
//             Terms & Conditions (L20859), Approval + Down Payment (L20861), the footer; the header's
//             Grand Total breakdown (the paper view's "Quote Total" panel, _totalsRowsForType L37252);
//             at this frame's width the app shows each bundle's tab inside its heading row and the
//             line tags in the left gutter, cut off by the window edge (qbSyncRails L37375).
//   phone   — q.html at a 390 px phone: header box, BILL TO / SITE DETAILS, the section with each
//             bundle as a heading row + its itemised children (bundleRowFor q L875), subtotal, job
//             notes, payment terms, Sales Tax / TOTAL (q L1600-1625), the terms the RPC sends
//             (enabled terms, else the shop's default-on ones), Approve (q L1353) and, once approved,
//             the APPROVED stamp (kept LEVEL — the app tilts it) and the approved card.
//   office  — a customer approving online only marks the quote approved (the builder locks). The
//             header's "Create WO & Invoice" (L20708) asks (confirmConvertApprovedQuote L19934), then
//             approveQuote (L19982) makes WO-5981 + IN-5981 — numbered from the quote number.
//
// Every number comes from src/lib/logic. The quote's money follows MONEY_RULES (money-rules.ts —
// the fixed app, provisional until the app's 2026-12 money fix ships; the same switches drive the
// Work order, Invoice and Job costing tabs): margin without tax, one deposit rounding
// rule, a pre-tax section subtotal, a labor line typed 0 bills $0. Fictional sample data; nothing
// leaves the browser.
import gsap from 'gsap';
import {
  addDays,
  approveQuote,
  builderMargin,
  builderMarginText,
  computeQuoteTotals,
  convertApprovedQuoteDialog,
  CUSTOMER_APPROVED_TOAST,
  downPaymentDueLine,
  dueNowView,
  FIXED_LABOR_RULE,
  fixedLaborLineTotal,
  fixedLaborQty,
  fmtDate,
  fmtMoney,
  fmtNum,
  fmtQty,
  invoiceDueBasis,
  materialLineTotal,
  materialQtyFromInput,
  qtyExtra,
  sectionSubtotalPreTax,
  WO_LABELS,
  type ApprovedQuote,
  type ISODate,
  type LeadType,
  type QuoteLabor,
  type QuoteMaterial,
  type QuoteTotals,
} from '../lib/logic';
import { iconSvg, withAppIcons } from '../data/modules/app-icons';
import { appToaster } from '../data/modules/app-toast';

// ------------------------------------------------------------------ types --

export interface QmBundleCols { qty: boolean; desc: boolean; price: boolean; total: boolean; footer: boolean }

/** A material row in the app's shape — a catalog line, or a bundle's $0 heading (`isBundle`). */
export interface QmMat {
  item: string;
  style?: string;
  matNum?: string;
  category?: string;
  quantity: number | '';
  retailPrice: number;
  companyCost: number;
  coverageUOM?: string;
  purchaseUOM?: string;
  costUOM?: string;
  coveragePerUOM?: number;
  bundleId?: string;
  isBundle?: boolean;
  bundleCols?: QmBundleCols;
  description?: string;
  /** Bundle heading: where the bundle's work is. Any other line: its own Areas. */
  areas?: string;
  hidden?: boolean;
  _order: number;
}

export interface QmLab {
  name: string;
  description?: string;
  uom: string;
  quantity: number | '';
  retailPrice: number;
  companyCost: number;
  bundleId?: string;
  areas?: string;
  hidden?: boolean;
  _order: number;
}

export interface QmCols { desc: boolean; qty: boolean; price: boolean; total: boolean }
export interface QmTerm { id: string; title: string; body: string; defaultOn?: boolean }

/** Everything the module needs (src/data/modules/quote.ts). */
export interface QmSeed {
  quote: {
    number: string; createdAt: ISODate; expirationDate: ISODate; taxRate: number; taxCounty: string; taxExempt: boolean;
    paymentTerms: string; downPaymentPct: number; siteAddressTitle: string; siteAddress: string; siteAddress2: string;
    siteContact: string; docName: string; jobNotes: string; salesRep: string; salesRepEmail: string; salesRep2: string;
    versionsCount: number; showBreakdown: boolean; enabledTerms: string[];
    section: { title: string; cols: QmCols; hideSecTotals: boolean };
    materials: QmMat[]; labors: QmLab[];
  };
  lead: { id: string; number: string; name: string; initials: string; type: LeadType; phone: string; email: string; address: string; city: string };
  shop: { name: string; address: string; city: string; phone: string; email: string; website: string; license: string };
  stock: Record<string, { available: number; uom: string }>;
  uoms: string[];
  terms: QmTerm[];
  /** The day the customer approves and the office converts. */
  approveDay: ISODate;
  /** The clock for the new invoice's "Due Now". */
  nowMs: number;
}

/** The parts of the quote the visitor can change. */
export interface QmDoc {
  materials: QmMat[];
  labors: QmLab[];
  title: string;
  cols: QmCols;
  hideSecTotals: boolean;
  showBreakdown: boolean;
  downPct: number;
  enabledTerms: string[];
  /** Job Notes as the editor holds it (sanitised HTML). */
  jobNotes: string;
  createdAt: ISODate;
  expirationDate: ISODate;
  siteAddressTitle: string;
  siteContact: string;
  siteAddress: string;
  siteAddress2: string;
  /** The job's name in the header (the app's docName). */
  docName: string;
}

export interface QmState {
  doc: QmDoc;
  /** Customer link opens (the office's 👁 count): the phone has the link open. */
  views: number;
  approval: { at: ISODate } | null;
  converted: ApprovedQuote | null;
}

/** Display-only state (not part of the quote). */
export interface QmUi { canUndo: boolean; canRedo: boolean; undoN: number; redoN: number; areasOpen: ReadonlySet<string> }

// ---------------------------------------------------------------- helpers --

const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Builder number cells print like the app's inputs: toFixed(2), no grouping. */
const cents = (n: unknown): string => (Number(n) || 0).toFixed(2);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const ICON_REFRESH = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="lf-icon" aria-hidden="true" focusable="false"><path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"/></svg>';
const ICON_UNDO = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
const ICON_REDO = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>';

/** Elements whose text a sweep never touches (as app-icons.ts). */
const SKIP_TEXT = /^(textarea|option|script|style|title|svg)$/i;
/**
 * Apply `fn` to the TEXT runs of well-formed module markup only — never to tags, attribute values
 * (input values, titles) or the text of <textarea>/<option>/<script>/<style>/<title>/<svg>.
 */
export function mapTextRuns(html: string, fn: (text: string) => string): string {
  const parts = html.split(/(<[^>]+>)/);
  let skipTag = '';
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]!;
    if (!p) continue;
    if (p.charCodeAt(0) === 60 /* < */) {
      const m = /^<\/?\s*([a-zA-Z0-9-]+)/.exec(p);
      const tag = m ? m[1]!.toLowerCase() : '';
      if (skipTag) { if (p.startsWith('</') && tag === skipTag) skipTag = ''; }
      else if (!p.startsWith('</') && SKIP_TEXT.test(tag) && !p.endsWith('/>')) skipTag = tag;
      continue;
    }
    if (!skipTag) parts[i] = fn(p);
  }
  return parts.join('');
}

/** The app's text-node sweep plus the one icon this module uses that the shared map lacks (🔄) — text only. */
export const quoteIcons = (html: string): string => mapTextRuns(withAppIcons(html), (t) => t.replace(/🔄/g, ICON_REFRESH));
const icons = quoteIcons;

export function initialState(seed: QmSeed): QmState {
  const q = seed.quote;
  return {
    doc: {
      materials: clone(q.materials),
      labors: clone(q.labors),
      title: q.section.title,
      cols: { ...q.section.cols },
      hideSecTotals: q.section.hideSecTotals,
      showBreakdown: q.showBreakdown,
      downPct: q.downPaymentPct,
      enabledTerms: [...q.enabledTerms],
      jobNotes: esc(q.jobNotes),
      createdAt: q.createdAt,
      expirationDate: q.expirationDate,
      siteAddressTitle: q.siteAddressTitle,
      siteContact: q.siteContact,
      siteAddress: q.siteAddress,
      siteAddress2: q.siteAddress2,
      docName: q.docName,
    },
    // The phone on the right has the customer's link open: one view.
    views: 1,
    approval: null,
    converted: null,
  };
}

const UI0: QmUi = { canUndo: false, canRedo: false, undoN: 0, redoN: 0, areasOpen: new Set() };

/** The lines in the shape src/lib/logic adds up (bundle headings carry $0). */
function moneyLines(d: QmDoc): { materials: QuoteMaterial[]; labors: QuoteLabor[] } {
  return {
    materials: d.materials.map((m) => ({ name: m.item, ...(m.style ? { style: m.style } : {}), quantity: m.quantity, retailPrice: m.retailPrice, companyCost: m.companyCost, ...(m.isBundle ? { isBundle: true } : {}), ...(m.bundleId ? { bundleId: m.bundleId } : {}), ...(m.coveragePerUOM ? { coveragePerUOM: m.coveragePerUOM } : {}), ...(m.purchaseUOM ? { purchaseUOM: m.purchaseUOM } : {}), ...(m.coverageUOM ? { coverageUOM: m.coverageUOM } : {}), ...(m.costUOM ? { costUOM: m.costUOM } : {}) })),
    labors: d.labors.map((l) => ({ name: l.name, ...(l.description ? { description: l.description } : {}), uom: l.uom, quantity: l.quantity, retailPrice: l.retailPrice, companyCost: l.companyCost, ...(l.bundleId ? { bundleId: l.bundleId } : {}) })),
  };
}

export function quoteTotals(seed: QmSeed, s: QmState): QuoteTotals {
  const { materials, labors } = moneyLines(s.doc);
  return computeQuoteTotals({ sections: [{ title: s.doc.title, kind: 'required', materials, labors }], taxRate: seed.quote.taxRate, taxExempt: seed.quote.taxExempt }, undefined, FIXED_LABOR_RULE);
}

/** "→ $1,450.97 due upfront" — the fixed app's one rounding rule (depositSplit, money-rules.ts). */
export function downPaymentLine(t: QuoteTotals, pct: number): string {
  return downPaymentDueLine(t.raw.total, pct);
}

/** A bundle's children's money (`kidTot`, L20952 / q.html `_bundleTotals`). */
function bundleTotal(d: QmDoc, bid: string): number {
  return d.materials.filter((m) => m.bundleId === bid && !m.isBundle).reduce((a, m) => a + materialLineTotal(m), 0)
    + d.labors.filter((l) => l.bundleId === bid).reduce((a, l) => a + fixedLaborLineTotal(l), 0);
}

type Row = { type: 'mat'; i: number; m: QmMat; order: number } | { type: 'lab'; i: number; l: QmLab; order: number };
/** The section's rows in `_order` (L20936-20938). */
function sectionRows(d: QmDoc): Row[] {
  return [
    ...d.materials.map((m, i): Row => ({ type: 'mat', i, m, order: m._order })),
    ...d.labors.map((l, i): Row => ({ type: 'lab', i, l, order: l._order })),
  ].sort((a, b) => a.order - b.order);
}
const rowBundle = (r: Row): string => (r.type === 'mat' ? r.m.bundleId || '' : r.l.bundleId || '');
const isHead = (r: Row): boolean => r.type === 'mat' && !!r.m.isBundle;

/** Bundles grouped: a heading followed by its children; children of no heading stay loose (L20944-20947). */
function groupedRows(d: QmDoc): Array<{ head: Row & { type: 'mat' }; kids: Row[] } | Row> {
  const rows = sectionRows(d);
  const heads = new Set(rows.filter(isHead).map(rowBundle));
  const out: Array<{ head: Row & { type: 'mat' }; kids: Row[] } | Row> = [];
  for (const r of rows) {
    if (isHead(r)) out.push({ head: r as Row & { type: 'mat' }, kids: rows.filter((k) => !isHead(k) && rowBundle(k) === rowBundle(r)) });
    else if (!rowBundle(r) || !heads.has(rowBundle(r))) out.push(r);
  }
  return out;
}

/** The lead becomes a customer when the office converts (the app gives it one property, "Home"). */
const isCustomer = (s: QmState) => !!s.converted;

// ------------------------------------------------------- builder (the app) --

function bStatus(s: QmState): string {
  // QUOTE_STATUS_COLORS: draft = gray, approved = green.
  return s.approval ? '<span class="badge-pill badge-green">Approved</span>' : '<span class="badge-pill badge-gray">Draft</span>';
}

function bAct(s: QmState): string {
  if (!s.approval || s.converted) return '';
  return '<button type="button" class="qb-btn qb-btn-success qb-btn-sm qm-convert" id="qm-convert" data-convert title="The customer approved this quote. Nothing is created automatically — this makes its work order and invoice.">🔨 Create WO &amp; Invoice</button>';
}

function bEye(s: QmState): string {
  const n = s.views;
  const lbl = n ? `Viewed ${n}×` : 'Not viewed yet';
  const tip = n ? 'Customer last viewed just now — click for the full history' : 'Click for sends, views and PDFs';
  // is-compact: the header shows the count only. The green dot = a view in the last 15 minutes.
  return `<button type="button" class="doc-eye is-compact${n ? ' is-viewed is-fresh' : ''}" data-say="eye" title="${esc(tip)}" aria-label="${esc(lbl)} — the customer link’s history"><span class="doc-eye-ico" aria-hidden="true">👁</span><span class="doc-eye-lbl">${lbl}</span><span class="doc-eye-n" aria-hidden="true">${n}</span></button>`;
}

function bGrand(t: QuoteTotals): string {
  return `<span class="ttl-cap">Grand Total</span><span class="ttl-val"><span class="num">${fmtMoney(t.raw.total)}</span><span class="ttl-caret" aria-hidden="true">▾</span></span>`;
}

/** The app's tooltips (`_undoTitle`, L8631-8633). */
export function undoTitle(dir: -1 | 1, n: number): string {
  if (dir < 0) return n ? `Undo the last change (Ctrl+Z) — ${n} to go back through` : 'Nothing to undo yet';
  return n ? 'Redo (Ctrl+Y) — put back what you just undid' : 'Nothing to redo';
}

function bUndo(ui: QmUi): string {
  const u = ui.canUndo ? ui.undoN : 0;
  const r = ui.canRedo ? ui.redoN : 0;
  return `<button type="button" class="hdr-undo-btn" id="qm-undo" data-undo="-1"${u ? '' : ' disabled'} title="${esc(undoTitle(-1, u))}" aria-label="Undo" aria-keyshortcuts="Control+Z">${ICON_UNDO}<span class="hdr-undo-lbl">Undo</span></button>`
    + `<button type="button" class="hdr-undo-btn" id="qm-redo" data-undo="1"${r ? '' : ' disabled'} title="${esc(undoTitle(1, r))}" aria-label="Redo" aria-keyshortcuts="Control+Y"><span class="hdr-undo-lbl">Redo</span>${ICON_REDO}</button>`;
}

/** What an undo step changed, in the app's words (`_undoWhat` + `_UNDO_WORDS`, L8583). */
const UNDO_WORDS: Partial<Record<keyof QmDoc, string>> = {
  materials: 'line items', labors: 'line items',
  title: 'sections', cols: 'sections', hideSecTotals: 'sections',
  jobNotes: 'job notes', docName: 'the name',
  siteAddress: 'the site address', siteAddress2: 'the site address', siteAddressTitle: 'the site address',
  siteContact: 'the site contact', downPct: 'the deposit', enabledTerms: 'terms',
  expirationDate: 'the expiration date', createdAt: 'the date',
};
export function undoWhat(a: QmDoc, b: QmDoc): string {
  const words: string[] = [];
  for (const k of Object.keys({ ...a, ...b }) as Array<keyof QmDoc>) {
    if (JSON.stringify(a[k]) === JSON.stringify(b[k])) continue;
    const w = UNDO_WORDS[k];
    if (w && !words.includes(w)) words.push(w);
  }
  if (!words.length) return 'a change';
  if (words.length > 2) return 'several changes';
  return 'a change to ' + words.join(' and ');
}

/** The QUOTE TOTAL panel the header's Grand Total opens (the paper view's rail panel). */
function bPop(t: QuoteTotals): string {
  const m = builderMargin(t);
  return `<div class="totals-head"><span id="qm-pop-h">Quote Total</span><button type="button" class="totals-close" data-pop-close title="Unpin" aria-label="Close the breakdown">✕</button></div>`
    + '<div class="totals-body">'
    + `<div class="totals-row"><span class="tlbl tl-mat">🧱 Materials</span><span class="tval num">${fmtMoney(t.raw.materials)}</span></div>`
    + `<div class="totals-row"><span class="tlbl tl-lab">🔨 Labor</span><span class="tval num">${fmtMoney(t.raw.labor)}</span></div>`
    + '<hr class="tsep">'
    + `<div class="totals-row"><span class="tlbl">Subtotal</span><span class="tval num">${fmtMoney(t.raw.subtotal)}</span></div>`
    + `<div class="totals-row"><span class="tlbl">${esc(t.taxLabel)}</span><span class="tval num">${fmtMoney(t.raw.tax)}</span></div>`
    + '<hr class="tsep">'
    + `<div class="totals-row highlight"><span class="tlbl">Grand Total</span><span class="tval num">${fmtMoney(t.raw.total)}</span></div>`
    + '<hr class="tsep">'
    // Margin on the subtotal: sales tax is not the shop's money (the fixed app's rule, builderMargin).
    + `<div class="totals-row is-private" title="Never shown to the customer"><span class="tlbl">Margin</span><span class="tval num${m.profit < 0 ? ' is-neg' : ''}">${builderMarginText(t)}</span></div>`
    + '</div>';
}

/** The locked banner's words (L20718, as the fixed app has them): before WO + IN exist, and after. */
export function lockedBannerText(converted: boolean): string {
  return converted
    ? 'The work order and invoice were made from these line items. Click any section’s 🔒 icon to unlock and edit — re-locking will submit a <strong>change order</strong> to the linked work order for review.'
    : 'No work order or invoice has been made from it yet. 🔨 Create WO &amp; Invoice makes them from these line items. Click any section’s 🔒 icon to unlock and edit.';
}

/**
 * The banner on an approved quote once it is UNLOCKED. With no work order linked, nothing goes for
 * review on re-lock — the fixed app says so (quote-money-fixes ecb6e08, pending push). The site
 * doesn't unlock (the lock answers with a toast), so the toast carries this text.
 */
export function unlockedBannerText(converted: boolean): string {
  return converted
    ? 'Re-lock it when you are done (click any section’s 🔓 icon) — re-locking makes a change order for the linked work order to review.'
    : 'Re-lock it when you are done (click any section’s 🔓 icon). No work order is linked yet, so no change order is made.';
}

function bBanner(seed: QmSeed, s: QmState): string {
  if (!s.approval) return '';
  const c = s.converted;
  let h = '<div class="qb-locked-banner" role="note"><span class="ico" aria-hidden="true">🔒</span><div class="qb-locked-body"><span class="qb-locked-title">This quote is locked</span>'
    + `<span>${lockedBannerText(!!c)}</span></div>`
    + '<button type="button" class="qb-locked-act" data-say="unapprove" title="Take the approval back: its work order and invoice go to the Recycle Bin">↩ Unapprove</button></div>';
  if (!c) return h;
  const wo = c.workOrder;
  const inv = c.invoice;
  // What the new invoice asks for now: its total to the cent, then the deposit (one rounding rule).
  const due = dueNowView({ total: invoiceDueBasis(inv), paid: 0, terms: inv.paymentTerms, downPaymentPct: inv.downPaymentPct, finalInvoice: false, createdAt: inv.createdAt }, seed.nowMs);
  const dueHtml = due.kind === 'due'
    ? `<div class="qm-doc-due"><span>${esc(due.label)}</span><b class="num">${esc(due.amount)}</b></div><div class="qm-doc-sub">${esc(due.sub)}</div>`
    : '';
  const nm = wo.materials.length;
  const nl = wo.labors.length;
  h += `<section class="qm-docs" data-docs aria-labelledby="qm-docs-h" tabindex="-1"><div class="qm-docs-h"><h4 id="qm-docs-h">Created from ${esc(seed.quote.number)}</h4></div>`
    + '<div class="qm-docs-grid">'
    + `<div class="qm-doc qm-doc-wo"><div class="qm-doc-top"><span class="qm-doc-num">🔨 ${esc(wo.number)}</span><span class="a-pill a-purple">${esc(WO_LABELS[wo.status])}</span></div>`
    + `<div class="qm-doc-line">Work order · ${nm} material${nm === 1 ? '' : 's'}, ${nl} labor</div>`
    + `<div class="qm-doc-sub">Created ${esc(fmtDate(wo.createdAt))} · from ${esc(seed.quote.number)}’s line items</div></div>`
    // INV_STATUS_COLORS.unpaid = red.
    + `<div class="qm-doc qm-doc-in"><div class="qm-doc-top"><span class="qm-doc-num">🧾 ${esc(inv.number)}</span><span class="a-pill a-red">Unpaid</span></div>`
    + `<div class="qm-doc-line">Invoice · <span class="num">${fmtMoney(inv.total)}</span> · due ${esc(fmtDate(inv.dueDate))}</div>${dueHtml}</div>`
    + '</div>'
    + (c.convertedLead ? `<p class="qm-docs-note">Lead ${esc(seed.lead.number)} is now the customer ${esc(c.convertedLead.customer.name)} and leaves the lead pipeline.</p>` : '')
    + '</section>';
  return h;
}

function bDates(s: QmState, locked: boolean): string {
  const d = s.doc;
  const dis = locked ? ' disabled' : '';
  return '<div class="qp-lbl">Issued</div>'
    + `<div><input type="date" class="qp-date" id="qm-issued" data-date="createdAt" value="${esc(d.createdAt)}" aria-label="Issued"${dis}></div>`
    + '<div class="qp-lbl">Valid Until</div>'
    + `<div><input type="date" class="qp-date" id="qm-valid" data-date="expirationDate" value="${esc(d.expirationDate)}" aria-label="Valid until"${dis}></div>`;
}

function bSite(seed: QmSeed, s: QmState, locked: boolean): string {
  const d = s.doc;
  const dis = locked ? ' disabled' : '';
  let h = '';
  if (isCustomer(s)) {
    // The customer the lead became has one property, "Home" (L20748).
    h += '<div class="qp-prop"><div class="qp-lbl qp-lbl-b">Property</div><div class="qp-prop-card"><div class="qp-prop-t"><div class="qp-prop-n">🏠 Home</div>'
      + `<div class="qp-prop-a">📍 ${esc(seed.lead.address)}</div></div><button type="button" class="qb-btn qb-btn-outline qb-btn-xs" data-say="property" title="Pick a different property"${dis}>🔄 Change</button></div></div>`;
  }
  h += '<div class="qp-site">'
    + '<label class="qp-lbl" for="qm-site-label">Label</label>'
    + `<div><input class="qp-in" id="qm-site-label" data-site="siteAddressTitle" value="${esc(d.siteAddressTitle)}" placeholder="Site label..."${dis}></div>`
    + '<label class="qp-lbl" for="qm-site-contact">Contact</label>'
    + `<div><input class="qp-in" id="qm-site-contact" data-site="siteContact" value="${esc(d.siteContact)}" placeholder="On-site contact"${dis}></div>`
    + '<label class="qp-lbl" for="qm-site-addr">Address</label>'
    + `<div><input class="qp-in" id="qm-site-addr" data-site="siteAddress" value="${esc(d.siteAddress)}" placeholder="123 Main St, Las Vegas NV"${dis}>`
    + `<input class="qp-in qp-in-2" id="qm-site-addr2" data-site="siteAddress2" value="${esc(d.siteAddress2)}" placeholder="Suite / Unit (optional)" aria-label="Suite or unit"${dis}></div>`
    + '</div>';
  if (isCustomer(s)) {
    h += `<div class="qp-access"><div class="qp-lbl qp-access-l">📋 Property Notes / Access</div><textarea class="qp-access-in" id="qm-access" placeholder="Gate codes, lockbox, parking, etc." aria-label="Property notes and access"${dis}></textarea></div>`;
  }
  return h;
}

/** One "in PDF" pill over a column (bldTgl, L20587). A span in the app: it stays live on a locked quote. */
function colPill(col: keyof QmCols, on: boolean): string {
  const names: Record<keyof QmCols, string> = { desc: 'Description', qty: 'Qty', price: 'Price', total: 'Total' };
  // The accessible name keeps the pill's own words ("in PDF" / "hidden") and says which column.
  return `<button type="button" class="qb-bld-tgl${on ? '' : ' is-off'}" id="qm-col-${col}" data-col="${col}" aria-pressed="${on}" title="${on ? 'Shown on the customer copy — click to hide' : 'Hidden from the customer copy — click to show'}" aria-label="${names[col]}: ${on ? 'in PDF' : 'hidden'}">${on ? '👁 in PDF' : '🚫 hidden'}</button>`;
}

function uomSelect(id: string, data: string, value: string, uoms: string[], label: string, locked: boolean): string {
  const opts = ['<option value="">—</option>', ...uoms.map((u) => `<option${u === value ? ' selected' : ''}>${esc(u)}</option>`)];
  if (value && !uoms.includes(value)) opts.push(`<option selected>${esc(value)}</option>`);
  return `<select class="qb-uom" id="${id}" ${data}${locked ? ' disabled' : ''} title="Unit of measure" aria-label="${esc(label)}">${opts.join('')}</select>`;
}

function areasParts(kind: 'mat' | 'lab', i: number, areas: string, open: boolean, locked: boolean, name: string): { link: string; box: string } {
  const show = open || !!String(areas || '').trim();
  const id = `qm-ar-${kind}-${i}`;
  return {
    link: `<button type="button" class="ln-areas-add" data-areas-open="${kind}:${i}" aria-controls="${id}"${locked ? ' disabled' : ''} title="Say where this line’s work is — e.g. stairs, loft, 3 bedrooms">📍 Add areas</button>`,
    box: `<div class="ln-areas${show ? ' is-open' : ''}"><span class="ln-areas-ico" aria-hidden="true">📍</span><input class="ln-areas-in" id="${id}" data-areas="${kind}:${i}" value="${esc(areas || '')}" placeholder="Areas — e.g. stairs, loft, 3 bedrooms" aria-label="Areas for ${esc(name)}"${locked ? ' disabled' : ''}></div>`,
  };
}

function bMatRow(seed: QmSeed, s: QmState, ui: QmUi, m: QmMat, i: number, locked: boolean): string {
  const d = s.doc;
  const dis = locked ? ' disabled' : '';
  const kid = !!m.bundleId;
  const uom = m.costUOM || m.coverageUOM || m.purchaseUOM || '';
  const stock = m.matNum ? seed.stock[m.matNum] : undefined;
  const info = m.matNum
    ? `<div class="qb-info"><button type="button" class="qb-info-btn" data-say="mat-info:${i}" title="Click for full product details">ⓘ Material Info</button>${stock ? `<span class="qb-info-sep" aria-hidden="true">|</span> Available: ${stock.available} ${esc(stock.uom)}` : ''}`
    : '<div class="qb-info">';
  const ar = areasParts('mat', i, m.areas || '', ui.areasOpen.has(`mat:${i}`), locked, m.item);
  const x = qtyExtra({ ...m, item: m.item, category: m.category } as never);
  const extra = x && x.kind === 'cartons'
    ? `<div class="qb-cartons" id="qm-cartons-${i}"><span class="qb-cartons-n">📦 ${esc(x.hint.count)}</span> <span class="qb-cartons-eq">${esc(x.hint.equals)}</span></div>`
    : '';
  const c = Number(m.companyCost) || 0;
  const pdfOff = (col: keyof QmCols) => (d.cols[col] ? '' : ' is-off');
  return `<tr class="qb-row${kid ? ' qb-row-kid' : ''}" id="qm-row-mat-${i}" data-row="mat:${i}">`
    + `<td class="qb-c-rail"><span class="qb-rail-pill" aria-hidden="true"><span class="qb-rail-menu">⋮</span><span class="qb-rail-toggle${m.hidden ? ' is-hidden' : ''}">${m.hidden ? '🚫 hidden' : '👁 in PDF'}</span></span></td>`
    + `<td class="qb-c-item"><div class="qb-ta"><textarea class="qb-row-text qb-row-name-mat" rows="1" id="qm-name-mat-${i}" data-name="mat:${i}" aria-label="Line item name"${dis}>${esc(m.item)}</textarea></div>`
    + `${info}<span class="ln-areas-sep" aria-hidden="true">·</span>${ar.link}</div>${ar.box}</td>`
    + `<td class="qb-c-desc${pdfOff('desc')}"><div class="qb-ta"><textarea class="qb-row-text" rows="1" id="qm-style-mat-${i}" data-style="${i}" placeholder="Style/Color" aria-label="Style or color, ${esc(m.item)}"${dis}>${esc(m.style || '')}</textarea></div></td>`
    + `<td class="qb-c-qty${pdfOff('qty')}"><div class="qb-qtywrap"><input class="qb-num" type="number" step="0.01" inputmode="decimal" id="qb-qty-mat-${i}" data-qty="mat:${i}" value="${esc(fmtQty(m.quantity))}" placeholder="0" aria-label="Quantity, ${esc(m.item)} (${esc(uom)})"${dis}>`
    + `${uomSelect(`qm-uom-mat-${i}`, `data-uom="mat:${i}"`, uom, seed.uoms, `Unit, ${m.item}`, locked)}</div>${extra}</td>`
    + `<td class="qb-c-price${pdfOff('price')}"><div class="qb-moneywrap"><span class="qb-dollar" aria-hidden="true">$</span><input class="qb-num qb-num-price" type="number" step="0.01" inputmode="decimal" id="qb-pr-mat-${i}" data-price="mat:${i}" value="${cents(m.retailPrice)}" aria-label="Price per ${esc(uom || 'unit')}, ${esc(m.item)}"${dis}></div>`
    + `<div class="qb-cost is-private"><button type="button" class="qb-cost-btn" data-say="cost:mat:${i}" title="Click to edit cost &amp; margin — never shown to customer">💰 ${c > 0 ? 'Cost $' + c.toFixed(2) : 'Set cost'}</button></div></td>`
    + `<td class="qb-c-total${pdfOff('total')}"><div class="qb-moneywrap"><span class="qb-dollar" aria-hidden="true">$</span><input class="qb-num qb-num-total" type="number" step="0.01" inputmode="decimal" id="qb-tot-mat-${i}" data-total="mat:${i}" value="${cents(materialLineTotal(m))}" title="Edit total — price updates automatically" aria-label="Line total, ${esc(m.item)}"${dis}></div></td>`
    + '</tr>';
}

function bLabRow(seed: QmSeed, s: QmState, ui: QmUi, l: QmLab, i: number, locked: boolean): string {
  const d = s.doc;
  const dis = locked ? ' disabled' : '';
  const kid = !!l.bundleId;
  const ar = areasParts('lab', i, l.areas || '', ui.areasOpen.has(`lab:${i}`), locked, l.name);
  const c = Number(l.companyCost) || 0;
  const pdfOff = (col: keyof QmCols) => (d.cols[col] ? '' : ' is-off');
  return `<tr class="qb-row${kid ? ' qb-row-kid' : ''}" id="qm-row-lab-${i}" data-row="lab:${i}">`
    + `<td class="qb-c-rail"><span class="qb-rail-pill" aria-hidden="true"><span class="qb-rail-menu">⋮</span><span class="qb-rail-toggle${l.hidden ? ' is-hidden' : ''}">${l.hidden ? '🚫 hidden' : '👁 in PDF'}</span></span></td>`
    + `<td class="qb-c-item"><div class="qb-ta"><textarea class="qb-row-text qb-row-name-lab" rows="1" id="qm-name-lab-${i}" data-name="lab:${i}" aria-label="Labor line name"${dis}>${esc(l.name)}</textarea></div>`
    + `<div class="qb-info"><button type="button" class="qb-info-btn" data-say="lab-info:${i}" title="Click for full labor details">ⓘ Labor Info</button><span class="ln-areas-sep" aria-hidden="true">·</span>${ar.link}</div>${ar.box}</td>`
    + `<td class="qb-c-desc${pdfOff('desc')}"><div class="qb-ta"><textarea class="qb-row-text" rows="1" id="qm-desc-lab-${i}" data-ldesc="${i}" placeholder="Details..." aria-label="Details, ${esc(l.name)}"${dis}>${esc(l.description || '')}</textarea></div></td>`
    + `<td class="qb-c-qty${pdfOff('qty')}"><div class="qb-qtywrap"><input class="qb-num" type="number" step="0.01" inputmode="decimal" id="qb-qty-lab-${i}" data-qty="lab:${i}" value="${esc(fmtQty(l.quantity))}" placeholder="${LAB_QTY_PLACEHOLDER}" title="${LAB_QTY_TITLE}" aria-label="Quantity, ${esc(l.name)} (${esc(l.uom)})"${dis}>`
    + `${uomSelect(`qm-uom-lab-${i}`, `data-uom="lab:${i}"`, l.uom, seed.uoms, `Unit, ${l.name}`, locked)}</div></td>`
    + `<td class="qb-c-price${pdfOff('price')}"><div class="qb-moneywrap"><span class="qb-dollar" aria-hidden="true">$</span><input class="qb-num qb-num-price" type="number" step="0.01" inputmode="decimal" id="qb-pr-lab-${i}" data-price="lab:${i}" value="${cents(l.retailPrice)}" aria-label="Price per ${esc(l.uom || 'unit')}, ${esc(l.name)}"${dis}></div>`
    + `<div class="qb-cost is-private"><button type="button" class="qb-cost-btn" data-say="cost:lab:${i}" title="Click to edit cost &amp; margin — never shown to customer">💰 ${c > 0 ? 'Cost $' + c.toFixed(2) : 'Set cost'}</button></div></td>`
    + `<td class="qb-c-total${pdfOff('total')}"><div class="qb-moneywrap"><span class="qb-dollar" aria-hidden="true">$</span><input class="qb-num qb-num-total" type="number" step="0.01" inputmode="decimal" id="qb-tot-lab-${i}" data-total="lab:${i}" value="${cents(fixedLaborLineTotal(l))}" title="Edit total — price updates automatically" aria-label="Line total, ${esc(l.name)}"${dis}></div></td>`
    + '</tr>';
}

function bBundleHead(m: QmMat, i: number, locked: boolean): string {
  const show = !!(m.bundleCols && m.bundleCols.footer === true);
  const bid = m.bundleId || '';
  const dis = locked ? ' disabled' : '';
  // _bndHeadHtml: the in-row tab (the gutter has no room at this width), name, Areas.
  return `<tr class="qb-bundle-head" id="qm-bundle-${esc(bid)}"><td class="qb-c-rail"></td><td colspan="5" class="qb-bundle-cell"><div class="bnd-head">`
    + `<button type="button" class="bnd-tab bnd-tab-inline" id="qm-bnd-${esc(bid)}" data-bnd-menu="${esc(bid)}" aria-haspopup="menu" aria-expanded="false"${dis} title="Bundle actions — unbundle, delete, total line, description" aria-label="${esc(m.item)} bundle: ${show ? 'Total shown' : 'Total hidden'} — bundle actions">`
    + `<span class="bnd-tab-ico" aria-hidden="true">📦</span><span class="bnd-pill${show ? '' : ' is-hidden'}"><span class="bnd-pill-ico" aria-hidden="true">${show ? '👁' : '🚫'}</span><span class="bnd-pill-long">${show ? 'Total shown' : 'Total hidden'}</span></span><span class="bnd-tab-caret" aria-hidden="true">▾</span></button>`
    + `<input class="bnd-name" id="qm-bname-${i}" data-bname="${i}" value="${esc(m.item)}" placeholder="Bundle name" aria-label="Bundle name" title="Rename this bundle — this is the single line the customer sees"${dis}>`
    + `<label class="bnd-areas-wrap"><span class="bnd-areas-lbl">Areas</span><input class="bnd-areas" id="qm-bareas-${i}" data-bareas="${i}" value="${esc(m.areas || '')}" placeholder="e.g. stairs, loft, 3 bedrooms" title="Where this bundle’s work is — printed after the bundle name on the customer quote"${dis}></label>`
    + '</div></td></tr>';
}

/** The section card: band, the line table with its bundles, "+ Add line item", Section Totals (renderSec + _qbBuildRowsForSection). */
function bSection(seed: QmSeed, s: QmState, t: QuoteTotals, ui: QmUi): string {
  const d = s.doc;
  const locked = !!s.approval;
  const dis = locked ? ' disabled' : '';
  const lockTitle = locked ? 'Quote is locked — click to unlock and edit' : 'Lock engages once the quote is approved';
  let h = '<div class="qb-band">'
    + `<span class="qb-band-l"><span class="qb-section-drag-handle" aria-hidden="true">⇅</span><span class="qb-band-ic" aria-hidden="true">📋</span>`
    + `<input class="qb-band-title" id="qm-sec-title" data-sectitle value="${esc(d.title)}" placeholder="Materials &amp; Labor" aria-label="Section heading" title="Click to edit this section heading"${dis}></span>`
    + `<button type="button" class="qb-band-btn" data-say="bundle-all"${dis} title="One click: create a Materials bundle and a Labor bundle, sort every line item in this section into the right one">📦 Bundle Materials &amp; Labor</button>`
    + `<button type="button" class="qb-band-btn" data-say="add-bundle"${dis} title="Add a bundle — a parent line item whose child items roll up into a single line on the customer quote &amp; PDF">📦 + Bundle</button>`
    + `<button type="button" class="qb-band-btn qb-section-menu-btn" data-say="section-menu"${dis} title="Section actions" aria-label="Section actions">⋮</button>`
    + `<button type="button" class="qb-section-lock-btn${locked ? ' locked' : ''}" data-say="${locked ? 'lock-on' : 'lock-off'}" title="${lockTitle}" aria-label="${lockTitle}">${locked ? '🔒' : '🔓'}</button>`
    + '</div>';
  h += '<div class="qb-secbody"><div class="qb-tblwrap"><table class="qb-line-table">'
    + '<caption class="sr-only">Line items in ' + esc(d.title) + '</caption>'
    + '<thead><tr><th class="qb-c-rail"><span class="sr-only">Tags</span></th><th class="qb-c-item" scope="col">Line Items</th>'
    + `<th class="qb-c-desc" scope="col">${colPill('desc', d.cols.desc)}<span class="qb-th-t">Description</span></th>`
    + `<th class="qb-c-qty" scope="col">${colPill('qty', d.cols.qty)}<span class="qb-th-t">Qty <span class="qb-th-sub">/ UOM</span></span></th>`
    + `<th class="qb-c-price" scope="col">${colPill('price', d.cols.price)}<span class="qb-th-t">Price</span></th>`
    + `<th class="qb-c-total" scope="col">${colPill('total', d.cols.total)}<span class="qb-th-t">Total</span></th></tr></thead><tbody>`;
  const units = groupedRows(d);
  const rowOf = (r: Row) => (r.type === 'mat' ? bMatRow(seed, s, ui, r.m, r.i, locked) : bLabRow(seed, s, ui, r.l, r.i, locked));
  const GAP = '<tr class="qb-bundle-gap" aria-hidden="true"><td colspan="6"></td></tr>';
  units.forEach((u, ui2) => {
    if ('head' in u) {
      const m = u.head.m;
      const bid = m.bundleId || '';
      const next = units[ui2 + 1];
      const foot = m.bundleCols && m.bundleCols.footer === true
        ? `<tr class="qb-bundle-total"><td class="qb-c-rail"></td><td colspan="5"><span class="qb-bt-n">${esc(m.item || 'Bundle')}:</span> <strong class="num">${fmtMoney(bundleTotal(d, bid))}</strong></td></tr>`
        : '';
      const ghost = locked ? '' : `<tr class="qb-bundle-ghost"><td class="qb-c-rail"></td><td colspan="5"><button type="button" class="ali-btn ali-btn-bundle" data-say="add-line:${esc(m.item)}">+ Add line item</button></td></tr>`;
      // _bndGroupHtml: a framed tbody per bundle, a spacer before it (and after, unless another bundle follows).
      h += GAP + `</tbody><tbody class="qb-bundle-group" data-bid="${esc(bid)}">` + bBundleHead(m, u.head.i, locked) + u.kids.map(rowOf).join('') + foot + ghost + '</tbody><tbody>' + (next && 'head' in next ? '' : GAP);
    } else {
      h += rowOf(u);
    }
  });
  if (!locked) h += '<tr class="qb-add-row"><td class="qb-c-rail"></td><td colspan="5"><button type="button" class="ali-btn" data-say="add-line">+ Add line item</button></td></tr>';
  h += '</tbody></table></div>';
  // Section Totals (L20990), as the fixed app has them: "<Title> Subtotal" before tax — tax shows once,
  // in the TOTAL box. The pill (a span in the app, live when locked) hides them from the customer.
  const pillOn = !d.hideSecTotals;
  const sec0 = t.sections[0];
  h += '<div class="qb-sectot"><div class="qb-sectot-h"><span class="qb-sectot-l">Section Totals</span>'
    + `<button type="button" class="qb-bld-tgl${pillOn ? '' : ' is-off'}" id="qm-sectot" data-sectot aria-pressed="${pillOn}" aria-label="Section totals: ${pillOn ? 'in PDF' : 'hidden'}" title="${pillOn ? 'Shown on the customer copy — click to hide' : 'Hidden from the customer copy — click to show'}">${pillOn ? '👁 in PDF' : '🚫 hidden'}</button></div>`
    + `<table class="qb-sectot-t${pillOn ? '' : ' is-off'}"><tbody>`
    + `<tr class="qb-st-sub"><td class="qb-st-l">${esc(d.title || 'Materials & Labor')} Subtotal</td><td class="qb-st-v num">${fmtMoney(sec0 ? sectionSubtotalPreTax(sec0) : t.raw.subtotal)}</td></tr>`
    + '</tbody></table></div></div>';
  return h;
}

/**
 * TOTAL box + the breakdown checkbox (L20850-20855). Like the app's, a layout table: label/value pairs,
 * a dashed rule as its first row and the checkbox row — so it carries no table semantics.
 */
function bTotal(s: QmState, t: QuoteTotals): string {
  const d = s.doc;
  const locked = !!s.approval;
  const bd = d.showBreakdown
    ? '<tr><td colspan="2" class="qb-tb-sep"><div></div></td></tr>'
      + `<tr><td class="qb-tb-l">Materials</td><td class="qb-tb-v num">${fmtMoney(t.raw.materials)}</td></tr>`
      + `<tr><td class="qb-tb-l">Labor</td><td class="qb-tb-v num">${fmtMoney(t.raw.labor)}</td></tr>`
      + (t.taxExempt ? '' : `<tr><td class="qb-tb-l">Sales Tax</td><td class="qb-tb-v num">${fmtMoney(t.raw.tax)}</td></tr>`)
    : '';
  return `<table class="qb-totbox" role="presentation">${bd}<tr class="qb-tb-total"><td>Total</td><td class="num">${fmtMoney(t.raw.total)}</td></tr>`
    + `<tr><td colspan="2" class="qb-tb-chk"><label title="When checked, the customer's PDF and public link will show an aggregate Materials / Labor / Sales Tax breakdown above the TOTAL."><input type="checkbox" id="qm-breakdown" data-breakdown${d.showBreakdown ? ' checked' : ''}${locked ? ' disabled' : ''}>Show Materials &amp; Labor breakdown to customer</label></td></tr></table>`;
}

function termPreview(html: string, max = 140): string {
  const txt = html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
  return txt.length > max ? txt.slice(0, max) + '…' : txt;
}

function bTerms(seed: QmSeed, s: QmState): string {
  const on = new Set(s.doc.enabledTerms);
  const locked = !!s.approval;
  return seed.terms.map((t, i) => {
    const checked = on.has(t.id);
    return `<label class="qb-term${checked ? ' is-on' : ''}"><input type="checkbox" id="qm-term-${esc(t.id)}" data-term="${esc(t.id)}"${checked ? ' checked' : ''}${locked ? ' disabled' : ''}>`
      + `<span class="qb-term-b"><span class="qb-term-t"><span class="qb-term-n" aria-hidden="true">${i + 1}</span><strong>${esc(t.title)}</strong>${t.defaultOn ? '<span class="badge-pill badge-gray qb-term-def">Default On</span>' : ''}</span>`
      + `<span class="qb-term-p">${esc(termPreview(t.body))}</span></span></label>`;
  }).join('');
}

function bDeposit(s: QmState, t: QuoteTotals): string {
  const locked = !!s.approval;
  return '<label class="qb-dp-l" for="qm-dp">Down Payment:</label>'
    + `<input type="number" min="0" max="100" step="1" inputmode="numeric" class="qb-dp-in" id="qm-dp" data-dp value="${esc(s.doc.downPct)}"${locked ? ' disabled' : ''}>`
    + `<span class="qb-dp-pct" aria-hidden="true">%</span><span class="qb-dp-amt num" id="qm-dp-amt">${esc(downPaymentLine(t, s.doc.downPct))}</span>`;
}

// ------------------------------------------------- phone (q.html, customer) --

const P_CELL = 'qq-kid';
const P_CELLN = 'qq-kid qq-num';

/** "<name> — Areas: <areas>" (bundleHeading, q L871). */
function bundleHeading(m: QmMat): string {
  const n = m.item || 'Bundle';
  const a = String(m.areas ?? '').trim();
  return a ? n + ' — Areas: ' + a : n;
}
/** A line's own Areas under its name (lineAreas, q L874). */
function lineAreas(a?: string): string {
  const v = String(a ?? '').trim().replace(/^areas?\s*[:\-–—]\s*/i, '').trim();
  return v ? `<span class="qq-ln-areas">Areas: ${esc(v)}</span>` : '';
}

function pSection(s: QmState, t: QuoteTotals): string {
  const d = s.doc;
  const cols = d.cols;
  const th = (lbl: string, vis: boolean, n = false) => `<th${n ? ' class="qq-num"' : ''}>${vis ? lbl : ''}</th>`;
  let rows = '';
  // matRowFor / labRowFor in list order: a bundle heading prints itself + its children; children print nowhere else.
  const sorted = [...d.materials.map((m, i) => ({ m, i }))];
  for (const { m } of sorted) {
    if (m.isBundle) {
      const bid = m.bundleId || '';
      const kids = [
        ...d.materials.filter((x) => x.bundleId === bid && !x.isBundle && !x.hidden).map((x) => ({ o: x._order, name: x.item, areas: lineAreas(x.areas), desc: [x.style].filter(Boolean).join(' '), qty: Number(x.quantity) || 0, uom: x.costUOM || x.coverageUOM || x.purchaseUOM || '', rate: Number(x.retailPrice) || 0, ttl: materialLineTotal(x) })),
        ...d.labors.filter((x) => x.bundleId === bid && !x.hidden).map((x) => ({ o: x._order, name: x.name || 'Labor', areas: lineAreas(x.areas), desc: x.description || '', qty: fixedLaborQty(x), uom: x.uom || '', rate: Number(x.retailPrice) || 0, ttl: fixedLaborLineTotal(x) })),
      ].sort((a, b) => a.o - b.o);
      const bc = m.bundleCols || { qty: true, desc: true, price: true, total: true, footer: false };
      rows += `<tr><td class="qq-bhead">${esc(bundleHeading(m))}</td><td></td><td class="qq-num"></td><td class="qq-num"></td><td class="qq-num"></td><td class="qq-num"></td></tr>`;
      const descText = String(m.description ?? '');
      if (descText.trim()) {
        rows += `<tr><td class="${P_CELL}"></td><td class="${P_CELL} qq-pre">${esc(descText)}</td><td colspan="4" class="${P_CELL}"></td></tr>`;
      } else {
        for (const k of kids) {
          rows += `<tr><td class="${P_CELL}">${esc(k.name)}${k.areas}</td><td class="${P_CELL}">${bc.desc && k.desc ? esc(k.desc) : ''}</td>`
            + `<td class="${P_CELLN}">${bc.qty ? fmtNum(k.qty) : ''}</td><td class="${P_CELLN}">${bc.qty ? esc(k.uom) : ''}</td>`
            + `<td class="${P_CELLN}">${bc.price ? fmtMoney(k.rate) : ''}</td><td class="${P_CELLN}">${bc.total ? fmtMoney(k.ttl) : ''}</td></tr>`;
        }
      }
      if (bc.footer === true) {
        rows += `<tr><td colspan="4" class="qq-bfoot-l"></td><td colspan="2" class="qq-num qq-bfoot">${esc(m.item || 'Bundle')}: ${fmtMoney(bundleTotal(d, bid))}</td></tr>`;
      }
      continue;
    }
    if (m.bundleId || m.hidden) continue;
    const qty = Number(m.quantity) || 0;
    rows += `<tr><td>${esc(m.item)}${lineAreas(m.areas)}</td><td>${cols.desc ? esc(m.style || '') : ''}</td><td class="qq-num">${cols.qty ? fmtNum(qty) : ''}</td><td class="qq-num">${cols.qty ? esc(m.costUOM || m.coverageUOM || m.purchaseUOM || '') : ''}</td><td class="qq-num">${cols.price ? fmtMoney(m.retailPrice) : ''}</td><td class="qq-num">${cols.total ? fmtMoney(materialLineTotal(m)) : ''}</td></tr>`;
  }
  for (const l of d.labors) {
    if (l.bundleId || l.hidden) continue;
    rows += `<tr><td>${esc(l.name || 'Labor')}${lineAreas(l.areas)}</td><td>${cols.desc ? esc(l.description || '') : ''}</td><td class="qq-num">${cols.qty ? fmtNum(fixedLaborQty(l)) : ''}</td><td class="qq-num">${cols.qty ? esc(l.uom) : ''}</td><td class="qq-num">${cols.price ? fmtMoney(l.retailPrice) : ''}</td><td class="qq-num">${cols.total ? fmtMoney(fixedLaborLineTotal(l)) : ''}</td></tr>`;
  }
  const title = (d.title || 'Materials & Labor');
  return `<div class="qq-section-h" id="qq-sec-h">${esc(title.toUpperCase())}</div>`
    + `<div class="qq-lt-wrap" data-keep-scroll tabindex="0" role="region" aria-label="${esc(title)} line items (scrolls sideways)"><table class="qq-lt qq-lt-attached" aria-labelledby="qq-sec-h"><thead><tr><th>Line Items</th>${th('Description', cols.desc)}${th('Qty', cols.qty, true)}${th('UOM', cols.qty, true)}${th('Price', cols.price, true)}${th('Total', cols.total, true)}</tr></thead><tbody>${rows}</tbody></table></div>`
    + (d.hideSecTotals ? '' : `<table class="qq-lt qq-sec-totals"><tbody><tr class="qq-total-row"><td>${esc(title)} Subtotal</td><td class="num">${fmtMoney(t.raw.subtotal)}</td></tr></tbody></table>`);
}

function pBot(seed: QmSeed, s: QmState, t: QuoteTotals): string {
  const d = s.doc;
  const jd = d.jobNotes.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
  let h = '<div>';
  if (jd) h += `<div class="qq-jd-h">JOB NOTES</div><div class="qq-jd-body${/<[a-z][\s\S]*>/i.test(d.jobNotes) ? ' qq-jd-rich' : ''}">${d.jobNotes}</div>`;
  if (seed.quote.paymentTerms) h += `<div class="qq-pterms${jd ? '' : ' qq-pterms-top'}"><span class="qq-lbl">PAYMENT TERMS</span>${esc(seed.quote.paymentTerms)}</div>`;
  h += '</div><div class="qq-totals">';
  if (!d.showBreakdown && !seed.quote.taxExempt) h += `<div class="qq-row"><span>Sales Tax</span><span class="num">${fmtMoney(t.raw.tax)}</span></div>`;
  if (d.showBreakdown) {
    h += `<div class="qq-row qq-bd"><span>Materials</span><span class="num">${fmtMoney(t.raw.materials)}</span></div>`
      + `<div class="qq-row qq-bd"><span>Labor</span><span class="num">${fmtMoney(t.raw.labor)}</span></div>`
      + (seed.quote.taxExempt ? '' : `<div class="qq-row qq-bd"><span>Sales Tax</span><span class="num">${fmtMoney(t.raw.tax)}</span></div>`);
  }
  h += `<div class="qq-row qq-grand"><span>TOTAL</span><span class="num">${fmtMoney(t.raw.total)}</span></div></div>`;
  return h;
}

/** What get_quote_by_token sends as quote_terms: the enabled ones, else the shop's default-on ones. */
export function customerTerms(seed: QmSeed, enabled: readonly string[]): QmTerm[] {
  return enabled.length ? seed.terms.filter((t) => enabled.includes(t.id)) : seed.terms.filter((t) => t.defaultOn);
}

function pTerms(seed: QmSeed, s: QmState): string {
  const list = customerTerms(seed, s.doc.enabledTerms);
  if (!list.length) return '';
  return '<div class="qq-tc-h">TERMS &amp; CONDITIONS</div><div class="qq-tc">' + list.map((t) => `<h3>${esc(t.title)}</h3>${t.body}`).join('') + '</div>';
}

function pApproval(s: QmState): string {
  const a = s.approval;
  if (a) {
    return `<div class="qq-approved-card" id="qq-approved"><div class="qq-big">✓ Quote Approved</div><div class="qq-meta-x">Approved on ${esc(fmtDate(a.at))}</div><div class="qq-lock-row">🔒 Locked — changes disabled</div></div>`;
  }
  return '<div class="qq-approve-wrap"><div class="qq-approve-helper">Click below to approve this quote — we\'ll get started right away.</div>'
    + '<button type="button" class="qq-btn" id="qq-approve" data-approve>✓ Approve Quote</button></div>';
}

function pStamp(s: QmState): string {
  const a = s.approval;
  if (!a) return '';
  // The app tilts this stamp (−8°, −4° on phones). The site keeps it level, on purpose.
  return `<div class="qq-approved-stamp" role="img" aria-label="Approved ${esc(fmtDate(a.at))}">Approved<span class="qq-stamp-date">${esc(fmtDate(a.at))}</span></div>`;
}

function pDates(s: QmState): string {
  const { issued, validUntil } = phoneDates(s.doc);
  return `<div class="qq-r-row"><span class="qq-r-lbl">ISSUED</span><span class="qq-r-val">${esc(issued)}</span></div>`
    + `<div class="qq-r-row"><span class="qq-r-lbl">VALID UNTIL</span><span class="qq-r-val">${esc(validUntil)}</span></div>`;
}

function pSite(seed: QmSeed, s: QmState): string {
  const d = s.doc;
  const addr = [d.siteAddress, d.siteAddress2].filter((x) => String(x || '').trim()).join(', ');
  return '<div class="qq-box-h">SITE DETAILS</div><dl>'
    + (d.siteContact ? `<dt>CONTACT</dt><dd>${esc(d.siteContact)}</dd>` : '')
    + (addr ? `<dt>ADDRESS</dt><dd>${esc(addr)}</dd>` : '')
    + `<dt>PHONE</dt><dd>${esc(seed.lead.phone)}</dd></dl>`;
}

// ------------------------------------------------------------ the slots --

/** Every dynamic region of the module, keyed by its data-slot name. */
export function renderSlots(seed: QmSeed, s: QmState, ui: QmUi = UI0): Record<string, string> {
  const t = quoteTotals(seed, s);
  const locked = !!s.approval;
  const out: Record<string, string> = {
    'b-status': bStatus(s),
    'b-act': bAct(s),
    'b-eye': bEye(s),
    'b-gt': bGrand(t),
    'b-undo': bUndo(ui),
    'b-banner': bBanner(seed, s),
    'b-dates': bDates(s, locked),
    'b-site': bSite(seed, s, locked),
    'b-sec': bSection(seed, s, t, ui),
    'b-total': bTotal(s, t),
    'b-terms': bTerms(seed, s),
    'b-dep': bDeposit(s, t),
    'b-pop': bPop(t),
    'p-stamp': pStamp(s),
    'p-dates': pDates(s),
    'p-site': pSite(seed, s),
    'p-sec': pSection(s, t),
    'p-bot': pBot(seed, s, t),
    'p-terms': pTerms(seed, s),
    'p-ap': pApproval(s),
  };
  // The app swaps mapped emoji for its line icons on its own screens; q.html and the docked totals
  // panel are not swept, so those keep plain emoji.
  for (const k of Object.keys(out)) if (k.startsWith('b-') && k !== 'b-pop') out[k] = icons(out[k]!);
  return out;
}

// ------------------------------------------------------- the shop's edits --
// Pure, so the tests can run them: each changes a QmDoc the way the app's own setter does and says
// whether anything changed (an unchanged commit makes no undo step — the app's undo is diff-based).

type LineRef = { kind: 'mat'; i: number; m: QmMat } | { kind: 'lab'; i: number; l: QmLab };

/** "mat:0" / "lab:2" → the line. */
export function lineRef(d: QmDoc, key: string): LineRef | null {
  const [k, n] = String(key).split(':');
  const i = Number(n);
  if (!Number.isInteger(i) || i < 0) return null;
  if (k === 'mat') { const m = d.materials[i]; return m ? { kind: 'mat', i, m } : null; }
  if (k === 'lab') { const l = d.labors[i]; return l ? { kind: 'lab', i, l } : null; }
  return null;
}

/**
 * setQBMaterialQty (L21138) / qbSetLabQty (L21305): blank stays blank, a carton product snaps UP to
 * whole cartons, anything else is kept as typed — a negative is a credit.
 */
/**
 * A labor line's quantity box: a grey "1" when blank, because a blank labor quantity bills once
 * (a flat-rate line) and a typed 0 bills $0 (MONEY_RULES.laborZeroQty). Fixed app, quote-money-fixes
 * ecb6e08 (pending push); the October app showed "0" here while billing a blank line as 1.
 */
export const LAB_QTY_PLACEHOLDER = '1';
export const LAB_QTY_TITLE = 'Blank counts as 1 — type 0 to bill $0';

export function applyQty(d: QmDoc, key: string, raw: string): boolean {
  const L = lineRef(d, key);
  if (!L) return false;
  const v = String(raw ?? '').trim();
  if (v !== '' && !Number.isFinite(Number(v))) return false;
  if (L.kind === 'mat') {
    const next = v === '' ? '' : materialQtyFromInput(Number(v), Number(L.m.coveragePerUOM) || 0);
    if (next === L.m.quantity) return false;
    L.m.quantity = next;
    return true;
  }
  const next = v === '' ? '' : Number(v);
  if (next === L.l.quantity) return false;
  L.l.quantity = next;
  return true;
}

/** qbSetMatPrice / qbSetLabPrice (`+this.value`): blank is $0; a negative price is a credit. */
export function applyPrice(d: QmDoc, key: string, raw: string): boolean {
  const L = lineRef(d, key);
  if (!L) return false;
  const p = Number(raw) || 0;
  if (L.kind === 'mat') { if (L.m.retailPrice === p) return false; L.m.retailPrice = p; }
  else { if (L.l.retailPrice === p) return false; L.l.retailPrice = p; }
  return true;
}

/** The quantity a typed line total is divided by: materials as stored, labor by the fixed rule. */
export function totalDivisor(L: LineRef): number {
  return L.kind === 'mat' ? Number(L.m.quantity) || 0 : fixedLaborQty(L.l);
}

/**
 * setQBMaterialTotal / setQBLaborTotal (L21302): the price follows a typed total (rounded to the cent)
 * when the line has a quantity above 0 to divide by; otherwise nothing changes. True when the price moved.
 */
export function applyTotal(d: QmDoc, key: string, raw: string): boolean {
  const L = lineRef(d, key);
  if (!L) return false;
  const val = Math.round((Number(raw) || 0) * 100) / 100;
  const q = totalDivisor(L);
  if (!(q > 0)) return false;
  const price = val / q;
  if (L.kind === 'mat') { if (L.m.retailPrice === price) return false; L.m.retailPrice = price; }
  else { if (L.l.retailPrice === price) return false; L.l.retailPrice = price; }
  return true;
}

/** _qbSyncBundleCols (L18948): every bundle takes the section's column choices (its footer stays). */
export function syncBundleCols(d: QmDoc): void {
  for (const m of d.materials) {
    if (!m.isBundle) continue;
    m.bundleCols = { ...(m.bundleCols || { qty: true, desc: true, price: true, total: true, footer: false }), desc: d.cols.desc, qty: d.cols.qty, price: d.cols.price, total: d.cols.total };
  }
}

/** _toggleSectionCol (L18985): flip one "in PDF" column, then the bundles follow. */
export function toggleCol(d: QmDoc, col: keyof QmCols): void {
  d.cols[col] = !d.cols[col];
  syncBundleCols(d);
}

/** q.html (L853-858): a blank Issued prints blank; a blank Valid Until falls back to Issued + 30 days. */
export function phoneDates(d: Pick<QmDoc, 'createdAt' | 'expirationDate'>): { issued: string; validUntil: string } {
  const issued = d.createdAt ? fmtDate(d.createdAt) : '';
  const validUntil = d.expirationDate ? fmtDate(d.expirationDate) : d.createdAt ? fmtDate(addDays(d.createdAt, 30)) : '';
  return { issued, validUntil };
}

/** qbUpdateIssuedDate (L22998): after Issued changes, offer Valid Until = Issued + 30 days — unless it already is. */
export function validUntilOffer(issued: string, current: string): { current: string; suggested: string } | null {
  const suggested = issued ? addDays(issued, 30) : '';
  if (!issued || !suggested || (current || '') === suggested) return null;
  return { current: current || '', suggested };
}

// ------------------------------------------------- Job Notes: the allow-list --
// Everything the editor holds is rebuilt from scratch through this list before it is stored or shown on
// the phone: kept tags are created new (never copied), the only attribute is a style rebuilt property by
// property from strict patterns (q.html's sanitizeRich keeps the same tags and style properties).

const RICH_KEEP = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'MARK', 'SPAN', 'BR', 'P', 'DIV', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
const RICH_DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED', 'APPLET', 'LINK', 'META', 'BASE', 'HEAD', 'TITLE', 'FORM', 'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'BUTTON', 'TEMPLATE', 'SLOT', 'SVG', 'MATH', 'IMG', 'PICTURE', 'SOURCE', 'TRACK', 'VIDEO', 'AUDIO', 'CANVAS', 'NOSCRIPT', 'DIALOG', 'PORTAL']);

/** What the allow-list does with an element: keep it, keep it as a plain span (FONT), drop it with its contents, or unwrap it (its text stays). */
export function richTagAction(tag: string): 'keep' | 'span' | 'drop' | 'unwrap' {
  const t = String(tag).toUpperCase();
  if (t === 'FONT') return 'span';
  if (RICH_KEEP.has(t)) return 'keep';
  if (RICH_DROP.has(t)) return 'drop';
  return 'unwrap';
}

export const RICH_PROPS = ['font-size', 'background-color', 'color', 'font-weight', 'font-style', 'text-decoration-line'] as const;
const RGB = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(?:,\s*(?:0|1|0?\.\d{1,4})\s*)?\)$/;
const HEX = /^#[0-9a-f]{3,8}$/i;

/** A style value the notes may keep, as written — or '' (dropped). Nothing else can pass. */
export function safeRichStyle(prop: string, value: string): string {
  const v = String(value ?? '').trim();
  if (!v || v.length > 40) return '';
  switch (prop) {
    case 'font-size': {
      const m = /^(\d{1,3}(?:\.\d{1,2})?)px$/.exec(v);
      return m && Number(m[1]) >= 6 && Number(m[1]) <= 96 ? v : '';
    }
    case 'background-color':
    case 'color': return RGB.test(v) || HEX.test(v) || v === 'transparent' ? v : '';
    case 'font-weight': return /^(?:normal|bold|bolder|lighter|[1-9]00)$/.test(v) ? v : '';
    case 'font-style': return /^(?:normal|italic|oblique)$/.test(v) ? v : '';
    case 'text-decoration-line': return /^(?:none|(?:underline|line-through|overline)(?: (?:underline|line-through|overline)){0,2})$/.test(v) ? v : '';
    default: return '';
  }
}

/** Rebuild `src`'s children through the allow-list; returns the HTML the notes store. */
export function cleanNotes(src: Node, doc: Document = document): string {
  const out = doc.createElement('div');
  const walk = (from: Node, to: Node, depth: number): void => {
    if (depth > 40) return;
    for (const n of Array.from(from.childNodes)) {
      if (n.nodeType === 3) { to.appendChild(doc.createTextNode(n.nodeValue || '')); continue; }
      if (n.nodeType !== 1) continue;
      const el = n as Element;
      const act = richTagAction(el.tagName);
      if (act === 'drop') continue;
      if (act === 'unwrap') { walk(el, to, depth + 1); continue; }
      const k = doc.createElement(act === 'span' ? 'span' : el.tagName.toLowerCase());
      if (k.tagName !== 'BR') {
        const st = (el as HTMLElement).style;
        if (st && typeof st.getPropertyValue === 'function') {
          for (const p of RICH_PROPS) { const v = safeRichStyle(p, st.getPropertyValue(p)); if (v) k.style.setProperty(p, v); }
        }
        walk(el, k, depth + 1);
      }
      to.appendChild(k);
    }
  };
  walk(src, out, 0);
  return out.innerHTML;
}

// ---------------------------------------------------------- the morph patch --
// A slot's new HTML is laid over the old DOM node by node: same tag (and same id) → attributes synced and
// children walked; anything else replaced. Controls under the pointer or the keyboard stay the same
// elements, so a click that started before a re-render still lands, and focus stays where it was.

function syncAttrs(to: Element, from: Element): void {
  for (const a of Array.from(to.attributes)) if (!from.hasAttribute(a.name)) to.removeAttribute(a.name);
  for (const a of Array.from(from.attributes)) if (to.getAttribute(a.name) !== a.value) to.setAttribute(a.name, a.value);
}
function sameNode(a: Node, b: Node): boolean {
  if (a.nodeType !== b.nodeType) return false;
  if (a.nodeType !== 1) return true;
  const x = a as Element;
  const y = b as Element;
  return x.tagName === y.tagName && (x.getAttribute('id') || '') === (y.getAttribute('id') || '');
}
function morphNode(o: Node, n: Node): void {
  if (o.nodeType !== 1) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; return; }
  const oe = o as Element;
  const ne = n as Element;
  if (oe.namespaceURI === 'http://www.w3.org/2000/svg') { if (oe.outerHTML !== ne.outerHTML) oe.replaceWith(ne); return; }
  syncAttrs(oe, ne);
  if (oe.tagName === 'TEXTAREA') { if (oe.textContent !== ne.textContent) oe.textContent = ne.textContent; return; }
  if (oe.tagName === 'INPUT') return;
  morphChildren(oe, ne);
}
function morphChildren(to: Element, from: Element | DocumentFragment): void {
  const kept = (x: Node) => x.nodeType === 1 && (x as Element).hasAttribute('data-morph-keep');
  const olds = Array.from(to.childNodes).filter((x) => !kept(x));
  const anchor = Array.from(to.childNodes).find(kept) ?? null;
  const news = Array.from(from.childNodes);
  news.forEach((n, i) => {
    const o = olds[i];
    if (!o) to.insertBefore(n, anchor);
    else if (!sameNode(o, n)) to.replaceChild(n, o);
    else morphNode(o, n);
  });
  for (let i = news.length; i < olds.length; i++) olds[i]!.remove();
}
function morphInto(el: Element, html: string): void {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  morphChildren(el, tpl.content);
}

/**
 * After a patch, the boxes show what the quote holds. 'full': every box the visitor is not typing in.
 * 'fast' (qbFastRecalc's setInputVal, L21462): only material quantities and line totals — the app never
 * rewrites a price or a labor quantity after it is typed. A focused box keeps the typed text — unless the
 * change came from elsewhere (Undo / Redo, a dialog), when every box shows the quote (`all`).
 */
function reconcile(scope: Element, fast: boolean, all = false): void {
  const act = all ? null : document.activeElement;
  scope.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select').forEach((f) => {
    if (f instanceof HTMLInputElement && (f.type === 'checkbox' || f.type === 'radio')) {
      const c = f.hasAttribute('checked');
      if (f.checked !== c) f.checked = c;
      return;
    }
    if (f === act && !(f instanceof HTMLSelectElement)) return;
    if (fast && !(f.matches('[data-qty^="mat:"]') || f.classList.contains('qb-num-total'))) return;
    if (f instanceof HTMLTextAreaElement) { if (f.value !== f.defaultValue) f.value = f.defaultValue; return; }
    if (f instanceof HTMLSelectElement) {
      const i = Array.from(f.options).findIndex((o) => o.hasAttribute('selected'));
      const want = i < 0 ? 0 : i;
      if (f.selectedIndex !== want) f.selectedIndex = want;
      return;
    }
    const v = f.getAttribute('value') ?? '';
    if (f.value !== v) f.value = v;
  });
}

// ------------------------------------------------------------ the island --

const TASK_TODO = 'Try it: change the square feet, then tap Approve on the phone.';
const TASK_APPROVED = 'Approved on the phone. Nothing is made yet — press Create WO & Invoice.';
const taskDone = (wo: string, inv: string) => `Done: ${wo} and ${inv} were made from the approved quote.`;

/** One-line answers for the app's controls that would leave this page (open a window, save, send). */
export function sayFor(key: string, seed: QmSeed, s: QmState): string {
  const n = seed.quote.number;
  const [k, a, b] = key.split(':');
  const d = s.doc;
  switch (k) {
    case 'back': return `In the app, Back returns to the Quotes list — ${n} stays here in this demo.`;
    case 'customer': return isCustomer(s) ? `In the app this opens ${seed.lead.name}’s customer card.` : `In the app this opens ${seed.lead.name}’s lead card (${seed.lead.number}).`;
    case 'eye': return `In the app this lists ${n}’s sends, link views and PDFs.`;
    case 'version': return `In the app this lists ${n}’s ${seed.quote.versionsCount} saved versions to look back at.`;
    case 'share': return `Sharing is off in this demo — in the app Share sends ${n} by email or text, previews the PDF or copies the customer link.`;
    case 'save': return `Saving is off in this demo — in the app this saves ${n} and its version history.`;
    case 'settings': return 'In the app this menu holds paper view, guided mode, duplicate and delete.';
    case 'caspar': return `In the app, Edit with Caspar opens ${n} in the Caspar assistant — not part of this demo.`;
    case 'rep': return `In the app this picks the sales rep from your team — ${seed.quote.salesRep} stays on this sample.`;
    case 'rep2': return 'In the app this picks a second sales rep from your team — none is set on this sample.';
    case 'terms-pick': return `In the app this picks the payment terms — this sample keeps “${seed.quote.paymentTerms}”.`;
    case 'view': return isCustomer(s) ? `In the app this opens ${seed.lead.name}’s full customer record.` : `In the app this opens ${seed.lead.name}’s lead record.`;
    case 'change': return 'In the app this picks a different customer or lead for this quote.';
    case 'property': return 'In the app this picks a different property of this customer.';
    case 'bundle-all': return 'In the app this sorts every line into a Materials and a Labor bundle — this quote is already bundled.';
    case 'add-bundle': return 'In the app this adds a new, empty bundle to this section.';
    case 'section-menu': return 'In the app this menu shows the Job Area, marks the section optional or pick-one, adds it to a choice group or moves it.';
    case 'lock-off': return 'The lock engages once the quote is approved.';
    case 'lock-on': return `In the app this unlocks the approved quote so you can edit it. ${unlockedBannerText(!!s.converted)}`;
    case 'add-line': return `Adding lines is off in this demo — in the app this searches your catalog and labor list${a ? ` and adds the line to the ${a} bundle` : ''}.`;
    case 'add-section': return 'In the app this adds a new section — its ⋮ menu can make it optional or a pick-one choice.';
    case 'mat-info': return `In the app this shows ${d.materials[Number(a)]?.item || 'the product'}’s catalog details, vendor and stock.`;
    case 'lab-info': return `In the app this shows ${d.labors[Number(a)]?.name || 'the labor item'}’s details from your labor list.`;
    case 'cost': return `In the app this edits ${a === 'mat' ? d.materials[Number(b)]?.item : d.labors[Number(b)]?.name}’s cost and margin — never shown to the customer.`;
    case 'notes-add': return 'In the app this adds a sticky note the customer never sees.';
    case 'wording': return 'In the app this opens System Lists → Quote Terms to edit the wording.';
    case 'unapprove': return s.converted
      ? 'In the app an admin can take the approval back here — its work order and invoice go to the Recycle Bin.'
      : `In the app an admin can take the approval back here — ${n} has no work order or invoice to remove yet.`;
    case 'pdf': return 'PDF download is off in this demo.';
    case 'chat': return 'Chat is off in this demo — on the real link the customer asks a question here and the rep’s reply goes to their email.';
    case 'bnd-unbundle': return 'In the app this takes the lines out of the bundle and deletes the heading.';
    case 'bnd-desc': return 'In the app a bundle description replaces its itemised list on the customer copy.';
    case 'bnd-delete': return 'In the app this deletes the bundle and every line in it — it asks first.';
    default: return 'Not part of this demo.';
  }
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** A box the keyboard types into: the app's undo shortcut leaves those to the browser (L8670). */
function isTextBox(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t.tagName === 'TEXTAREA') return true;
  return t.tagName === 'INPUT' && !/^(?:checkbox|radio|button|submit|reset|range|color|file|image)$/i.test((t as HTMLInputElement).type);
}

type SyncMode = 'full' | 'fast';

export function initQuoteDemo(): void {
  const rootEl = document.querySelector<HTMLElement>('[data-qm]');
  if (!rootEl || rootEl.dataset.qmReady) return;
  const root: HTMLElement = rootEl;
  root.dataset.qmReady = '1';
  const seedEl = root.querySelector('[data-qm-seed]');
  if (!seedEl) return;
  const seed = JSON.parse(seedEl.textContent || '{}') as QmSeed;
  let s = initialState(seed);

  const $ = <T extends Element = HTMLElement>(sel: string): T => root.querySelector<T>(sel)!;
  const app = $('[data-qm-app]');
  const builder = $('[data-qb]');
  const task = $('[data-task]');
  const privacyBtn = $<HTMLButtonElement>('[data-privacy-btn]');
  const phoneScroll = $('[data-phone-scroll]');
  const phoneScreen = $('[data-phone-screen]');
  const paper = $('[data-q-paper]');
  const live = $('[data-live]');
  const liveChip = $('[data-live-chip]');
  const bToast = $('[data-btoast]');
  const pToast = $('[data-ptoast]');
  const dlg = $<HTMLDialogElement>('[data-qm-dlg]');
  const body = $('[data-qm-body]');
  const pop = $('[data-pop]');
  const gtBtn = $<HTMLButtonElement>('[data-gt]');
  const notes = $('[data-notes]');
  const docInput = $<HTMLInputElement>('[data-docname]');
  const caspar = $<HTMLButtonElement>('[data-caspar]');
  const secSlot = $('[data-slot="b-sec"]');

  const slotEls = new Map<string, HTMLElement>();
  root.querySelectorAll<HTMLElement>('[data-slot]').forEach((el) => slotEls.set(el.dataset.slot!, el));
  const cache = new Map<string, string>();

  // ---- undo / redo: snapshots of the quote before each committed change ----
  const undoStack: QmDoc[] = [];
  const redoStack: QmDoc[] = [];
  const areasOpen = new Set<string>();
  let pendingSnap: QmDoc | null = null;
  // A number box being typed in: its change commits on blur, so Undo is live already (a press on a
  // disabled button would be lost — CODE-5).
  let pendingNum = false;
  // Number commits wait one tick (focus lands on the next field first); Undo and Approve run them first.
  const pendingCommits: Array<() => void> = [];
  function flushCommits() {
    if (!pendingCommits.length) return;
    pendingNum = false;
    pendingCommits.splice(0).forEach((f) => f());
  }
  // The Job Notes selection, kept while the Size dropdown has focus (_richSel).
  let notesSel: Range | null = null;
  const locked = () => !!s.approval;
  const ui = (): QmUi => {
    const u = locked() ? 0 : undoStack.length + (pendingNum ? 1 : 0);
    const r = locked() ? 0 : redoStack.length;
    return { canUndo: u > 0, canRedo: r > 0, undoN: u, redoN: r, areasOpen };
  };

  // ---- motion: the stamp drops in level, the documents rise; nothing under reduced motion ----
  const fx = { smooth: false, hide: (_e: Element[]) => {}, stamp: (_e: HTMLElement) => {}, docs: (_e: HTMLElement[]) => {}, open: (_e: Element) => {} };
  gsap.matchMedia().add({ motion: '(prefers-reduced-motion: no-preference)', still: '(prefers-reduced-motion: reduce)' }, (ctx) => {
    const motion = !!ctx.conditions?.motion;
    fx.smooth = motion;
    if (motion) {
      fx.hide = (els) => { gsap.set(els, { autoAlpha: 0 }); };
      fx.stamp = (el) => {
        gsap.timeline()
          .fromTo(el, { y: -14, autoAlpha: 0 }, { y: 0, autoAlpha: 0.85, duration: 0.32, ease: 'power3.in' })
          .fromTo(paper, { y: 0 }, { y: 3, duration: 0.06, yoyo: true, repeat: 1, ease: 'power1.out' })
          .set([el, paper], { clearProps: 'transform,opacity,visibility' });
      };
      fx.docs = (els) => { gsap.fromTo(els, { y: 16, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.45, ease: 'power2.out', stagger: 0.1, clearProps: 'transform,opacity,visibility' }); };
      fx.open = (el) => { gsap.fromTo(el, { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' }); };
    } else {
      fx.hide = () => {};
      fx.stamp = (el) => { gsap.set(el, { clearProps: 'all' }); };
      fx.docs = (els) => { gsap.set(els, { clearProps: 'all' }); };
      fx.open = () => {};
    }
    return () => { fx.smooth = false; fx.hide = () => {}; fx.stamp = () => {}; fx.docs = () => {}; fx.open = () => {}; };
  });

  // ---- feedback ----
  const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
  // showToast (white card, coloured edge, top-right, 3 s); screen readers hear the live region instead.
  const toastB = appToaster(bToast, dlg, 3200);
  let pTimer = 0;
  function toastP(msg: string) {
    pToast.textContent = msg; // q.html toast(): dark pill, 2.5 s
    pToast.classList.add('is-on');
    window.clearTimeout(pTimer);
    pTimer = window.setTimeout(() => pToast.classList.remove('is-on'), 2500);
  }
  let liveTimer = 0;
  function announce(msg: string) {
    window.clearTimeout(liveTimer);
    live.textContent = '';
    liveTimer = window.setTimeout(() => { live.textContent = msg; }, 60);
  }
  function pulse() {
    liveChip.classList.remove('is-sync');
    void liveChip.offsetWidth;
    liveChip.classList.add('is-sync');
  }
  function flash(el: Element | null) {
    if (!el) return;
    el.classList.remove('qm-flash');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('qm-flash');
  }
  function say(key: string, where: 'b' | 'p' = 'b') {
    const msg = sayFor(key, seed, s);
    if (where === 'p') toastP(msg); else toastB(msg, 'info');
    announce(msg);
  }

  /** Lay each changed slot over the page (morph), then reconcile the boxes; focus and caret stay put. */
  function patch(slots: Record<string, string>, mode: SyncMode | 'text', force = false, all = false) {
    const active = document.activeElement as HTMLElement | null;
    const activeId = active && root.contains(active) && active.id ? active.id : '';
    let selStart: number | null = null;
    let selEnd: number | null = null;
    try { if (active && 'selectionStart' in active) { selStart = (active as HTMLInputElement).selectionStart; selEnd = (active as HTMLInputElement).selectionEnd; } } catch { /* number inputs */ }
    const touched: HTMLElement[] = [];
    for (const [name, html] of Object.entries(slots)) {
      const el = slotEls.get(name);
      if (!el) continue;
      touched.push(el);
      if (!force && cache.get(name) === html) continue;
      const keep = Array.from(el.querySelectorAll<HTMLElement>('[data-keep-scroll]'), (n) => n.scrollLeft);
      morphInto(el, html);
      cache.set(name, html);
      el.querySelectorAll<HTMLElement>('[data-keep-scroll]').forEach((n, k) => { if (keep[k] && n.scrollLeft !== keep[k]) n.scrollLeft = keep[k]!; });
    }
    if (mode !== 'text') touched.forEach((el) => reconcile(el, mode === 'fast', all));
    // The open bundle menu stays open over its (kept) tab.
    if (menuEl && menuBtn) { if (menuBtn.isConnected) menuBtn.setAttribute('aria-expanded', 'true'); else closeMenu(); }
    const now = document.activeElement as HTMLElement | null;
    const lost = !now || now === document.body || !root.contains(now) || (now as HTMLButtonElement).disabled === true;
    if (activeId && (lost || now.id !== activeId)) {
      let again = document.getElementById(activeId) as HTMLInputElement | null;
      // Undo pressed down to the last step disables itself: the keyboard moves to its partner.
      if (again && again.disabled && (activeId === 'qm-undo' || activeId === 'qm-redo')) again = document.getElementById(activeId === 'qm-undo' ? 'qm-redo' : 'qm-undo') as HTMLInputElement | null;
      if (again && root.contains(again) && !again.disabled) {
        again.focus({ preventScroll: true });
        try { if (selStart != null && 'setSelectionRange' in again && again.id === activeId) again.setSelectionRange(selStart, selEnd ?? selStart); } catch { /* number inputs */ }
      }
    }
    autosize();
  }

  /** Grow each line-name textarea to its content (`_qbAutoResizeTA`). */
  function autosize(scope: ParentNode = root) {
    scope.querySelectorAll<HTMLTextAreaElement>('textarea.qb-row-text').forEach((ta) => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 2 + 'px'; });
  }

  /**
   * The line table keeps the app's column widths where the paper has room. Where it doesn't, the Item and
   * Description columns give up width first (`is-tight`, CSS), so the text stays at its true size and Qty,
   * Price and Total stay in view. Only if that still doesn't fit is the table drawn smaller (CSS zoom:
   * re-laid-out text, crisp, never above true size). Below TABLE_ZOOM_FLOOR (a phone) it keeps its size and
   * scrolls sideways, with a fade on the side that has more.
   */
  const TABLE_ZOOM_FLOOR = 0.75;
  function fitTable() {
    const wrap = secSlot.querySelector<HTMLElement>('.qb-tblwrap');
    const table = wrap?.querySelector<HTMLElement>('.qb-line-table');
    if (!wrap || !table) return;
    const was = `${secSlot.style.getPropertyValue('--qb-tz') || '1'}|${secSlot.dataset.tight || ''}`;
    secSlot.style.setProperty('--qb-tz', '1');
    wrap.classList.remove('is-tight');
    const cs = getComputedStyle(wrap);
    const avail = wrap.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    let need = table.offsetWidth;
    const tight = avail > 0 && need > avail + 0.5;
    if (tight) { wrap.classList.add('is-tight'); need = table.offsetWidth; }
    let next = '1';
    if (avail > 0 && need > avail + 0.5) {
      const z = Math.floor((avail / need) * 1000) / 1000;
      if (z >= TABLE_ZOOM_FLOOR) next = String(z);
    }
    secSlot.style.setProperty('--qb-tz', next);
    secSlot.dataset.tight = tight ? '1' : '';
    if (`${next}|${secSlot.dataset.tight}` !== was) autosize(secSlot);
    markCut(wrap);
  }
  /** The scrolling table's fade: on the side(s) where more of it is hidden. */
  function markCut(wrap: HTMLElement) {
    const max = wrap.scrollWidth - wrap.clientWidth;
    wrap.classList.toggle('cut-l', max > 1 && wrap.scrollLeft > 1);
    wrap.classList.toggle('cut-r', max > 1 && wrap.scrollLeft < max - 1);
  }
  root.addEventListener('scroll', (e) => { const t = e.target as HTMLElement; if (t.classList?.contains('qb-tblwrap')) markCut(t); }, true);

  /** Redraw from the quote. `all`: the change came from elsewhere, so even a focused box is rewritten. */
  function sync(mode: SyncMode = 'full', force = false, all = false): void {
    const lockedNow = locked();
    builder.classList.toggle('qb-locked', lockedNow);
    paper.classList.toggle('is-locked', lockedNow);
    patch(renderSlots(seed, s, ui()), mode, force, all);
    // The app's locked quote: paper buttons greyed and frozen (L3587), no Caspar (L20714).
    root.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('[data-lockable], .rich-toolbar button, .rich-toolbar select').forEach((b) => { if (b.disabled !== lockedNow) b.disabled = lockedNow; });
    caspar.hidden = lockedNow;
    if (mode === 'full' && (all || document.activeElement !== docInput) && docInput.value !== s.doc.docName) docInput.value = s.doc.docName;
    if (popOpen) placePop();
    fitTable();
  }
  /** While typing in a text box: the Undo buttons and the customer's phone follow every keystroke. */
  function syncText() {
    const all = renderSlots(seed, s, ui());
    const out: Record<string, string> = { 'b-undo': all['b-undo']! };
    for (const k of Object.keys(all)) if (k.startsWith('p-')) out[k] = all[k]!;
    patch(out, 'text');
  }
  function syncUndoButtons() { patch({ 'b-undo': quoteIcons(bUndo(ui())) }, 'text'); }

  /** Scroll the phone's own screen (never the page). */
  function phoneScrollTo(top: number) {
    phoneScroll.scrollTo({ top, behavior: fx.smooth ? 'smooth' : 'auto' });
  }
  function scrollEnd(el: HTMLElement, maxMs: number): Promise<void> {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (done) return; done = true; el.removeEventListener('scrollend', finish); resolve(); };
      el.addEventListener('scrollend', finish, { once: true });
      window.setTimeout(finish, maxMs);
    });
  }

  // ---- the Grand Total breakdown (hover pins it, click toggles it, ✕ / Esc closes) ----
  let popOpen = false;
  let popPinned = false;
  let popTimer = 0;
  function placePop() {
    const head = root.querySelector<HTMLElement>('.qb-header-bar');
    if (head) pop.style.top = `${head.offsetTop + head.offsetHeight + 8}px`;
  }
  function showPop(pinned: boolean) {
    window.clearTimeout(popTimer);
    popPinned = pinned || popPinned;
    if (!popOpen) { popOpen = true; placePop(); pop.hidden = false; }
    pop.classList.toggle('emphasized', !popPinned);
    gtBtn.setAttribute('aria-expanded', 'true');
  }
  function hidePop(focusBtn = false) {
    window.clearTimeout(popTimer);
    popOpen = false;
    popPinned = false;
    pop.hidden = true;
    gtBtn.setAttribute('aria-expanded', 'false');
    if (focusBtn) gtBtn.focus({ preventScroll: true });
  }
  gtBtn.addEventListener('mouseenter', () => { if (!popOpen) showPop(false); else { window.clearTimeout(popTimer); pop.classList.add('emphasized'); } });
  gtBtn.addEventListener('mouseleave', () => { pop.classList.remove('emphasized'); if (!popPinned) popTimer = window.setTimeout(() => { if (!pop.matches(':hover')) hidePop(); }, 220); });
  pop.addEventListener('mouseenter', () => window.clearTimeout(popTimer));
  pop.addEventListener('mouseleave', () => { if (!popPinned) popTimer = window.setTimeout(() => hidePop(), 220); });
  gtBtn.addEventListener('click', () => {
    if (popOpen && popPinned) { hidePop(); return; }
    showPop(true);
    pop.classList.remove('emphasized');
    announce(`Quote total: grand total ${fmtMoney(quoteTotals(seed, s).raw.total)}.`);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && popOpen && !dlg.open) hidePop(root.contains(document.activeElement)); });
  document.addEventListener('pointerdown', (e) => { if (popOpen && popPinned && !pop.contains(e.target as Node) && !gtBtn.contains(e.target as Node)) hidePop(); }, true);

  // ---- dialogs (the app's openModal look) — a native modal <dialog>: page inert, Esc closes, focus returns ----
  let opener: HTMLElement | null = null;
  function openDialog(html: string, opts: { labelledBy: string; width?: number; focus?: string; cls?: string; returnTo?: HTMLElement | null }): HTMLElement {
    closeDialog(false);
    const active = document.activeElement as HTMLElement | null;
    opener = opts.returnTo ?? (active && active !== document.body && root.contains(active) ? active : null);
    dlg.style.setProperty('--dlg-w', `${opts.width ?? 480}px`);
    dlg.setAttribute('aria-labelledby', opts.labelledBy);
    dlg.innerHTML = `<div class="a-dlg${opts.cls ? ` ${opts.cls}` : ''}">${withAppIcons(html)}</div>`;
    dlg.showModal();
    const box = dlg.querySelector<HTMLElement>('.a-dlg')!;
    fx.open(box);
    const first = (opts.focus ? box.querySelector<HTMLElement>(opts.focus) : null) ?? box.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus({ preventScroll: true });
    return box;
  }
  function closeDialog(restore = true) {
    if (!dlg.open) return;
    dlg.close();
    dlg.innerHTML = '';
    if (restore && opener && opener.isConnected && !(opener as HTMLButtonElement).disabled) opener.focus({ preventScroll: true });
    opener = null;
  }
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeDialog(); });
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) closeDialog(); });

  // ---- the bundle tab's menu (bndOpenMenu: Unbundle All, Show / Hide bundle total, Description, Delete) ----
  let menuEl: HTMLElement | null = null;
  let menuBtn: HTMLElement | null = null;
  function closeMenu(focusBtn = false) {
    if (!menuEl) return;
    menuEl.remove();
    menuEl = null;
    if (menuBtn) { menuBtn.setAttribute('aria-expanded', 'false'); if (focusBtn && menuBtn.isConnected) menuBtn.focus({ preventScroll: true }); }
    menuBtn = null;
    document.removeEventListener('mousedown', onMenuOutside, true);
  }
  function onMenuOutside(e: MouseEvent) {
    if (menuEl && (menuEl.contains(e.target as Node) || (menuBtn && menuBtn.contains(e.target as Node)))) return;
    closeMenu();
  }
  function openBundleMenu(btn: HTMLElement, bid: string) {
    if (locked()) return;
    if (menuEl) { const same = menuBtn === btn; closeMenu(); if (same) return; }
    const m = s.doc.materials.find((x) => x.isBundle && x.bundleId === bid);
    if (!m) return;
    const show = !!(m.bundleCols && m.bundleCols.footer);
    menuBtn = btn;
    btn.setAttribute('aria-expanded', 'true');
    const el = document.createElement('div');
    el.className = 'qb-menu';
    el.setAttribute('role', 'menu');
    el.setAttribute('aria-label', `${m.item} bundle`);
    el.setAttribute('data-morph-keep', '');
    el.innerHTML = quoteIcons(`<button type="button" role="menuitem" tabindex="-1" data-bact="unbundle"><span class="ico" aria-hidden="true">📤</span><span>Unbundle All</span></button>`
      + `<button type="button" role="menuitem" tabindex="-1" data-bact="foot"><span class="ico" aria-hidden="true">${show ? '🚫' : '👁'}</span><span>${show ? 'Hide bundle total' : 'Show bundle total'}</span></button>`
      + `<button type="button" role="menuitem" tabindex="-1" data-bact="desc"><span class="ico" aria-hidden="true">✏</span><span>Description</span></button><hr>`
      + `<button type="button" role="menuitem" tabindex="-1" data-bact="delete" class="danger"><span class="ico" aria-hidden="true">🗑</span><span>Delete Bundle</span></button>`);
    btn.closest('.bnd-head')!.appendChild(el);
    menuEl = el;
    const items = Array.from(el.querySelectorAll<HTMLButtonElement>('button'));
    items[0]?.focus({ preventScroll: true });
    el.addEventListener('keydown', (e) => {
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = items.length, dd = e.key === 'ArrowDown' ? 1 : -1; items[(i < 0 ? 0 : i + dd + n) % n]!.focus(); }
      else if (e.key === 'Home') { e.preventDefault(); items[0]!.focus(); }
      else if (e.key === 'End') { e.preventDefault(); items[items.length - 1]!.focus(); }
      else if (e.key === 'Tab') closeMenu();
    });
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-bact]');
      if (!b) return;
      const act = b.dataset.bact!;
      closeMenu(true);
      if (act === 'foot') {
        pushUndo(clone(s.doc));
        m.bundleCols = { ...(m.bundleCols || { qty: true, desc: true, price: true, total: true, footer: false }), footer: !show };
        afterEdit(`${m.item} bundle: total ${show ? 'hidden from' : 'shown on'} the customer copy.`);
        document.getElementById(`qm-bnd-${bid}`)?.focus({ preventScroll: true });
      } else say('bnd-' + act);
    });
    window.setTimeout(() => document.addEventListener('mousedown', onMenuOutside, true), 0);
  }

  // ---- the shop's edits ----
  let approving = false;
  let run = 0;

  function afterEdit(msg: string, mode: SyncMode = 'full') {
    sync(mode);
    pulse();
    flash(gtBtn);
    announce(msg);
  }
  const grandSay = () => `Grand total ${fmtMoney(quoteTotals(seed, s).raw.total)}.`;
  const lineName = (L: LineRef) => (L.kind === 'mat' ? L.m.item : L.l.name);

  function pushUndo(before: QmDoc) { undoStack.push(before); if (undoStack.length > 60) undoStack.shift(); redoStack.length = 0; }
  /** A text box's first keystroke stores the quote as it was BEFORE it (one undo step per edit). */
  function beginTextEdit() { if (!pendingSnap) { pendingSnap = clone(s.doc); pushUndo(pendingSnap); } }

  function setQty(key: string, raw: string) {
    if (locked()) return;
    const before = clone(s.doc);
    const changed = applyQty(s.doc, key, raw);
    const L = lineRef(s.doc, key);
    if (!L) return;
    if (!changed) { sync('fast'); return; }
    pushUndo(before);
    if (L.kind === 'mat') {
      const x = qtyExtra(L.m as never);
      afterEdit(`${L.m.item}: ${fmtQty(L.m.quantity) || 'blank'} ${L.m.costUOM || L.m.coverageUOM || ''}${x && x.kind === 'cartons' ? ` — ${x.hint.text}` : ''}. ${grandSay()}`, 'fast');
    } else {
      afterEdit(`${L.l.name}: ${fmtQty(L.l.quantity) || 'blank'} ${L.l.uom}. ${grandSay()}`, 'fast');
    }
  }
  function setPrice(key: string, raw: string) {
    if (locked()) return;
    const before = clone(s.doc);
    const changed = applyPrice(s.doc, key, raw);
    const L = lineRef(s.doc, key);
    if (!L) return;
    if (!changed) { sync('fast'); return; }
    pushUndo(before);
    afterEdit(`${lineName(L)} priced at ${fmtMoney(L.kind === 'mat' ? L.m.retailPrice : L.l.retailPrice)}. ${grandSay()}`, 'fast');
  }
  function setTotal(key: string, raw: string) {
    if (locked()) return;
    const before = clone(s.doc);
    const changed = applyTotal(s.doc, key, raw);
    const L = lineRef(s.doc, key);
    if (!L) return;
    // The app writes the new price into its box (toFixed(2)) whenever the line has a quantity.
    if (totalDivisor(L) > 0) {
      const pr = document.getElementById(`qb-pr-${L.kind}-${L.i}`) as HTMLInputElement | null;
      const p = (L.kind === 'mat' ? L.m.retailPrice : L.l.retailPrice).toFixed(2);
      if (pr && document.activeElement !== pr && pr.value !== p) pr.value = p;
    }
    if (!changed) { sync('fast'); return; }
    pushUndo(before);
    const tot = L.kind === 'mat' ? materialLineTotal(L.m) : fixedLaborLineTotal(L.l);
    afterEdit(`${lineName(L)}: total ${fmtMoney(tot)}, price follows. ${grandSay()}`, 'fast');
  }
  function setUom(key: string, val: string) {
    if (locked()) return;
    const L = lineRef(s.doc, key);
    if (!L) return;
    if ((L.kind === 'mat' ? L.m.costUOM || '' : L.l.uom) === val) return;
    pushUndo(clone(s.doc));
    if (L.kind === 'mat') L.m.costUOM = val; else L.l.uom = val;
    afterEdit(`${lineName(L)}: unit ${val || 'none'}.`);
  }
  function setDownPct(raw: string) {
    if (locked()) return;
    const n = Number(raw);
    const v = Number.isFinite(n) ? n : 0; // qbUpdateDownPayment: +v||0
    if (v === s.doc.downPct) { sync('fast'); return; }
    pushUndo(clone(s.doc));
    s.doc.downPct = v;
    sync('fast');
    pulse();
    announce(`Down payment ${s.doc.downPct}%: ${downPaymentLine(quoteTotals(seed, s), s.doc.downPct).replace('→ ', '')}.`);
  }

  function undo(dir: -1 | 1) {
    flushCommits(); // a number typed just before (its change fired as the button was pressed)
    if (locked()) return;
    const from = dir < 0 ? undoStack : redoStack;
    const to = dir < 0 ? redoStack : undoStack;
    const doc = from.pop();
    if (!doc) return;
    const was = s.doc;
    to.push(clone(was));
    s.doc = doc;
    pendingSnap = null;
    pendingNum = false;
    notes.innerHTML = s.doc.jobNotes;
    sync('full', false, true);
    pulse();
    flash(gtBtn);
    // _undoDo's toast: "Undid a change to line items" (info).
    const what = (dir < 0 ? 'Undid ' : 'Redid ') + undoWhat(was, s.doc);
    toastB(what, 'info');
    announce(`${what}. ${grandSay()}`);
  }

  // ---- dates: the app's calendar on click (L9387) and its typing hold (L9394-9420) ----
  const dTyping = new WeakSet<HTMLInputElement>();
  const dHeld = new WeakSet<HTMLInputElement>();
  const isDate = (t: EventTarget | null): t is HTMLInputElement => t instanceof HTMLInputElement && t.type === 'date';
  function releaseDate(el: HTMLInputElement) {
    if (!dHeld.has(el)) return;
    dHeld.delete(el);
    dTyping.delete(el);
    const ev = new Event('change', { bubbles: true }) as Event & { _lfDateCommit?: boolean };
    ev._lfDateCommit = true;
    el.dispatchEvent(ev);
  }
  root.addEventListener('click', (e) => {
    const el = e.target;
    if (!isDate(el) || el.disabled || el.readOnly || typeof el.showPicker !== 'function') return;
    try { if (el.matches(':open')) return; } catch { /* :open unsupported */ }
    try { el.showPicker(); } catch { /* no user activation */ }
  }, true);
  root.addEventListener('keydown', (e) => {
    const el = e.target;
    if (!isDate(el)) return;
    if (e.key === 'Enter') { if (dHeld.has(el)) { e.preventDefault(); releaseDate(el); } return; }
    if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete' || e.key === 'ArrowUp' || e.key === 'ArrowDown') dTyping.add(el);
  }, true);
  root.addEventListener('mousedown', (e) => { if (isDate(e.target)) dTyping.delete(e.target); }, true);
  root.addEventListener('change', (e) => {
    const el = e.target;
    if (!isDate(el) || (e as Event & { _lfDateCommit?: boolean })._lfDateCommit) return;
    let inField = document.activeElement === el;
    if (!inField) { try { inField = el.matches(':focus-within'); } catch { /* old engines */ } }
    if (dTyping.has(el) && inField) { e.stopImmediatePropagation(); dHeld.add(el); }
  }, true);
  root.addEventListener('focusout', (e) => { if (isDate(e.target)) releaseDate(e.target); }, true);

  function setDate(key: 'createdAt' | 'expirationDate', el: HTMLInputElement) {
    if (locked()) return;
    const v = el.value; // blank is allowed, like the app
    if (s.doc[key] === v) { sync('full'); return; }
    pushUndo(clone(s.doc));
    s.doc[key] = v;
    sync('full');
    pulse();
    announce(`${key === 'createdAt' ? 'Issued' : 'Valid until'} ${v ? fmtDate(v) : 'cleared'}.`);
    if (key === 'createdAt') {
      const offer = validUntilOffer(v, s.doc.expirationDate);
      // After the field has let go of focus (the change may come from leaving it).
      if (offer) window.setTimeout(() => {
        if (locked() || s.doc.createdAt !== v) return;
        const a = document.activeElement as HTMLElement | null;
        openValidUntil(offer, a && a !== document.body && root.contains(a) ? a : el);
      }, 0);
    }
  }
  /** qbUpdateIssuedDate's prompt (L22998): keep Valid Until, or move it to Issued + 30 days. */
  function openValidUntil(o: { current: string; suggested: string }, returnTo: HTMLElement) {
    const cur = o.current ? fmtDate(o.current) : '— not set —';
    const sug = fmtDate(o.suggested);
    const box = openDialog(
      `<div class="a-dlg-h"><h4 id="qm-vu-h">📅 Update Valid Until?</h4><button type="button" class="a-x" data-close aria-label="Close">✕</button></div>`
      + '<div class="a-dlg-b"><p class="qm-vu-p">You changed the issued date. Do you also want to move Valid Until to 30 days after it?</p>'
      + '<div class="qm-vu-grid">'
      + `<div class="qm-vu-box qm-vu-cur"><div class="qm-vu-l">Current Valid Until</div><div class="qm-vu-v">${esc(cur)}</div></div>`
      + '<div class="qm-vu-arrow" aria-hidden="true">→</div>'
      + `<div class="qm-vu-box qm-vu-new"><div class="qm-vu-l">Issued + 30 Days</div><div class="qm-vu-v">${esc(sug)}</div></div>`
      + '</div></div>'
      + `<div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-close>${esc(o.current ? `Keep ${cur}` : 'Keep unchanged')}</button><button type="button" class="a-btn a-primary" data-vu-set>${esc(`Set to ${sug}`)}</button></div>`,
      { labelledBy: 'qm-vu-h', width: 560, focus: '[data-vu-set]', cls: 'qm-cvdlg qm-vudlg', returnTo },
    );
    box.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('button');
      if (!t) return;
      if (t.matches('[data-close]')) { closeDialog(); return; }
      if (t.matches('[data-vu-set]')) {
        // Redraw first, then hand focus back: the box focus returns to (often Valid Until itself) shows the new date.
        const back = opener;
        closeDialog(false);
        if (!locked()) {
          // qbApplyExpirationDate: its own step.
          pushUndo(clone(s.doc));
          s.doc.expirationDate = o.suggested;
          sync('full', false, true);
          pulse();
          toastB(`✓ Expiration date set to ${sug}`);
          announce(`Valid until ${sug}.`);
        }
        if (back && back.isConnected && !(back as HTMLButtonElement).disabled) back.focus({ preventScroll: true });
      }
    });
  }

  function setPrivacy(on: boolean, withToast: boolean) {
    app.dataset.privacy = on ? 'on' : 'off';
    privacyBtn.setAttribute('aria-pressed', String(on));
    privacyBtn.innerHTML = iconSvg(on ? 'sunglasses' : 'eye');
    // togglePrivacyMode: the topbar eye flips to sunglasses, and these toasts.
    const msg = on ? '🕶️ Privacy mode on — cost & margin hidden' : '👁 Privacy mode off — internal data visible';
    if (withToast) { toastB(msg, 'info'); announce(on ? 'Privacy mode on — cost and margin hidden.' : 'Privacy mode off — internal data visible.'); }
  }

  // ---- the customer, on their phone ----
  async function approve() {
    if (s.approval || approving) return;
    flushCommits();
    approving = true;
    const mine = ++run;
    const btn = root.querySelector<HTMLButtonElement>('[data-approve]');
    if (btn) btn.disabled = true;
    hidePop();
    closeMenu();
    if (dlg.open) closeDialog(false);
    toastP(CUSTOMER_APPROVED_TOAST); // q L773
    await wait(fx.smooth ? 900 : 0); // the page reloads approved (q L805)
    if (mine !== run) return;
    s.approval = { at: seed.approveDay };
    s.views += 1; // the reload is another view
    undoStack.length = 0;
    redoStack.length = 0;
    pendingSnap = null;
    pendingNum = false;
    notes.setAttribute('contenteditable', 'false');
    notes.setAttribute('aria-disabled', 'true');
    sync('full');
    pulse();
    const stamp = phoneScroll.querySelector<HTMLElement>('.qq-approved-stamp');
    if (stamp) fx.hide([stamp]);
    phoneScroll.focus({ preventScroll: true });
    if (phoneScroll.scrollTop > 2) {
      phoneScrollTo(0);
      if (fx.smooth) await scrollEnd(phoneScroll, 900);
      if (mine !== run) return;
    }
    if (stamp) fx.stamp(stamp);
    approving = false;
    // The office may have converted while the phone scrolled back up: its "Done" line stays (CODE-8).
    if (s.converted) return;
    body.scrollTo({ top: 0, behavior: fx.smooth ? 'smooth' : 'auto' });
    flash(root.querySelector('[data-convert]'));
    task.textContent = TASK_APPROVED;
    announce(`${seed.lead.name} approved ${seed.quote.number} on their phone. The quote is locked and nothing is made yet. In the office, the quote now shows Create WO and Invoice.`);
  }

  // ---- the office: 🔨 Create WO & Invoice → the app's confirm → approveQuote ----
  function openConvert() {
    if (!s.approval || s.converted) return;
    const d = convertApprovedQuoteDialog(seed.quote.number, seed.lead.name, true);
    const box = openDialog(
      `<div class="a-dlg-h"><h4 id="qm-cv-h">${esc(d.title)}</h4><button type="button" class="a-x" data-close aria-label="Close">✕</button></div>`
      // Document numbers never break at their hyphen ("WO-|5981").
      + `<div class="a-dlg-b"><p class="qm-cv-p"><strong>${esc(d.strong)}</strong>${esc(d.rest).replace(/\b(?:WO|IN|QT|LD)-\d+/g, (n) => `<span class="a-nowrap">${n}</span>`)}</p></div>`
      + `<div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-close>${esc(d.cancel)}</button><button type="button" class="a-btn a-success" id="qm-cv-go" data-cv-go>${esc(d.button)}</button></div>`,
      { labelledBy: 'qm-cv-h', width: 560, focus: '[data-cv-go]', cls: 'qm-cvdlg' },
    );
    box.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('button');
      if (!t) return;
      if (t.matches('[data-close]')) { closeDialog(); return; }
      if (t.matches('[data-cv-go]')) { closeDialog(false); convert(); }
    });
  }

  function convert() {
    if (!s.approval || s.converted) return;
    const { materials, labors } = moneyLines(s.doc);
    const result = approveQuote(
      {
        number: seed.quote.number, sections: [{ title: s.doc.title, kind: 'required', materials, labors }], taxRate: seed.quote.taxRate, taxExempt: seed.quote.taxExempt,
        paymentTerms: seed.quote.paymentTerms, downPaymentPct: s.doc.downPct, salesRepId: `sr-${seed.quote.salesRep.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        lead: { id: seed.lead.id, number: seed.lead.number, name: seed.lead.name, phone: seed.lead.phone, email: seed.lead.email, city: seed.lead.city, source: 'Phone', salesRepId: '', type: seed.lead.type },
      },
      null,
      { job: 0, invoice: 0 },
      seed.approveDay,
      FIXED_LABOR_RULE,
    );
    s.converted = result;
    sync('full');
    const docs = Array.from(root.querySelectorAll<HTMLElement>('[data-docs] .qm-doc'));
    fx.hide(docs);
    body.scrollTo({ top: 0, behavior: fx.smooth ? 'smooth' : 'auto' });
    toastB(result.toast);
    fx.docs(docs);
    const docsBox = root.querySelector<HTMLElement>('[data-docs]');
    docsBox?.focus({ preventScroll: true });
    if (docsBox) {
      const r = docsBox.getBoundingClientRect();
      const top = parseFloat(getComputedStyle(root).getPropertyValue('--app-stick')) || 84;
      if (r.top < top || r.bottom > window.innerHeight) docsBox.scrollIntoView({ block: 'center', behavior: fx.smooth ? 'smooth' : 'auto' });
    }
    const done = taskDone(result.workOrder.number, result.invoice.number);
    task.textContent = done;
    task.classList.add('is-done');
    announce(`${result.toast} ${done}`);
  }

  function reset() {
    run++;
    approving = false;
    gsap.killTweensOf(root.querySelectorAll('.qq-approved-stamp, .qm-doc'));
    gsap.killTweensOf(paper);
    gsap.set(paper, { clearProps: 'transform' });
    closeMenu();
    closeDialog(false);
    hidePop();
    s = initialState(seed);
    undoStack.length = 0;
    redoStack.length = 0;
    pendingSnap = null;
    pendingNum = false;
    pendingCommits.length = 0;
    notesSel = null;
    areasOpen.clear();
    notes.innerHTML = s.doc.jobNotes;
    notes.setAttribute('contenteditable', 'true');
    notes.removeAttribute('aria-disabled');
    docInput.value = s.doc.docName;
    setPrivacy(false, false);
    sync('full', true);
    phoneScroll.scrollTop = 0;
    body.scrollTop = 0;
    root.querySelectorAll<HTMLElement>('[data-keep-scroll]').forEach((n) => { n.scrollLeft = 0; });
    window.clearTimeout(pTimer);
    bToast.classList.remove('is-on');
    pToast.classList.remove('is-on');
    task.textContent = TASK_TODO;
    task.classList.remove('is-done');
    announce(`Demo reset. ${seed.quote.number} is back to Draft.`);
  }

  // ---- wiring (event delegation, so patched markup needs no re-binding) ----
  // Number boxes commit on change (blur, or Enter — the browser's own change), like the app's onchange;
  // the commit waits a tick so focus can land on the next field first.
  root.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    const ds = el.dataset;
    if (ds.qty || ds.price || ds.total || ds.dp !== undefined) {
      const v = el.value;
      pendingCommits.push(ds.qty ? () => setQty(ds.qty!, v) : ds.price ? () => setPrice(ds.price!, v) : ds.total ? () => setTotal(ds.total!, v) : () => setDownPct(v));
      window.setTimeout(flushCommits, 0);
    } else if (ds.uom) setUom(ds.uom, el.value);
    else if (ds.breakdown !== undefined) {
      if (locked()) { sync('full'); return; }
      pushUndo(clone(s.doc));
      s.doc.showBreakdown = el.checked;
      afterEdit(el.checked ? 'The customer’s page now shows Materials, Labor and Sales Tax above the total.' : 'Breakdown off: the customer sees Sales Tax and the total.');
    } else if (ds.term) {
      if (locked()) { sync('full'); return; }
      pushUndo(clone(s.doc));
      const on = new Set(s.doc.enabledTerms);
      if (el.checked) on.add(ds.term); else on.delete(ds.term);
      s.doc.enabledTerms = seed.terms.map((t) => t.id).filter((id) => on.has(id));
      sync('full');
      pulse();
      const t = seed.terms.find((x) => x.id === ds.term);
      announce(`${t?.title}: ${el.checked ? 'included on' : 'left off'} the customer copy.`);
    } else if (ds.date) {
      setDate(ds.date as 'createdAt' | 'expirationDate', el);
    } else if (ds.name || ds.style || ds.ldesc || ds.bname || ds.bareas || ds.areas || ds.site || ds.sectitle !== undefined || ds.docname !== undefined) {
      // The text box is committed: its undo step ends here; redraw everything (values unchanged).
      pendingSnap = null;
      sync('full');
    }
  });
  root.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement | HTMLTextAreaElement;
    const ds = el.dataset;
    // The job's name sits in the header bar, which a locked quote leaves live (L3590).
    if (ds.docname !== undefined) {
      if (!locked()) beginTextEdit();
      s.doc.docName = el.value;
      if (!locked()) syncText();
      return;
    }
    if (locked()) return;
    if (ds.qty || ds.price || ds.total || ds.dp !== undefined) {
      if (!pendingNum) { pendingNum = true; syncUndoButtons(); }
      return;
    }
    const isText = ds.name || ds.style || ds.ldesc || ds.bname || ds.bareas || ds.areas || ds.site || ds.sectitle !== undefined;
    if (!isText) return;
    beginTextEdit();
    if (ds.name) { const L = lineRef(s.doc, ds.name); if (L) { if (L.kind === 'mat') L.m.item = el.value; else L.l.name = el.value; } autosize(el.closest('tr') || root); }
    else if (ds.style) { const m = s.doc.materials[Number(ds.style)]; if (m) m.style = el.value; autosize(el.closest('tr') || root); }
    else if (ds.ldesc) { const l = s.doc.labors[Number(ds.ldesc)]; if (l) l.description = el.value; autosize(el.closest('tr') || root); }
    else if (ds.bname) { const m = s.doc.materials[Number(ds.bname)]; if (m) m.item = el.value; }
    else if (ds.bareas) { const m = s.doc.materials[Number(ds.bareas)]; if (m) m.areas = el.value; }
    else if (ds.areas) { const A = lineRef(s.doc, ds.areas); if (A) { if (A.kind === 'mat') A.m.areas = el.value; else A.l.areas = el.value; } }
    else if (ds.site) { (s.doc as unknown as Record<string, string>)[ds.site] = el.value; }
    else if (ds.sectitle !== undefined) {
      s.doc.title = el.value;
      // The Section Totals' "<title> Subtotal" follows as you type (setQBSectionTitle).
      const lbl = root.querySelector('.qb-st-sub .qb-st-l');
      if (lbl) lbl.textContent = `${el.value || 'Materials & Labor'} Subtotal`;
    }
    syncText();
    pulse();
  });
  // A number box left without a commit (typed, then put back): Undo goes back to what the quote holds.
  root.addEventListener('focusout', (e) => {
    const ds = (e.target as HTMLElement).dataset;
    if (ds && (ds.qty || ds.price || ds.total || ds.dp !== undefined)) window.setTimeout(() => { if (pendingNum) { pendingNum = false; syncUndoButtons(); } }, 0);
  });

  // ---- Job Notes (the app's _richField: execCommand on the editor) ----
  notes.addEventListener('input', () => {
    if (locked()) return;
    beginTextEdit();
    s.doc.jobNotes = cleanNotes(notes);
    syncText();
    pulse();
  });
  notes.addEventListener('blur', () => { pendingSnap = null; });
  // Pasted or dropped rich text goes in through the allow-list only.
  const insertClean = (html: string, text: string) => {
    if (html) document.execCommand('insertHTML', false, cleanNotes(new DOMParser().parseFromString(html, 'text/html').body));
    else if (text) document.execCommand('insertText', false, text);
  };
  notes.addEventListener('paste', (e) => {
    e.preventDefault();
    if (locked() || !e.clipboardData) return;
    insertClean(e.clipboardData.getData('text/html'), e.clipboardData.getData('text/plain'));
  });
  let dragFromNotes = false;
  notes.addEventListener('dragstart', () => { dragFromNotes = true; });
  document.addEventListener('dragend', () => { dragFromNotes = false; });
  notes.addEventListener('drop', (e) => {
    if (dragFromNotes) return; // moving text inside the editor: already clean
    e.preventDefault();
    const dt = e.dataTransfer;
    if (locked() || !dt) return;
    const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
    notes.focus({ preventScroll: true });
    if (r && notes.contains(r.startContainer)) { const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(r); }
    insertClean(dt.getData('text/html'), dt.getData('text/plain'));
  });
  // _richStashSel: the size dropdown takes focus, so the selection is remembered while it is still live.
  const stashSel = () => {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const r = sel.getRangeAt(0);
    if (notes.contains(r.commonAncestorContainer)) notesSel = r.cloneRange();
  };
  notes.addEventListener('mouseup', stashSel);
  notes.addEventListener('keyup', stashSel);
  function restoreSel(): boolean {
    notes.focus({ preventScroll: true });
    const r = notesSel;
    if (!r || !notes.contains(r.commonAncestorContainer)) { notesSel = null; return false; }
    try { const sel = window.getSelection()!; sel.removeAllRanges(); sel.addRange(r); return !sel.isCollapsed; } catch { return false; }
  }
  /** _richSetFontSize (L20348): the selection gets an exact pixel size (execCommand only knows 1–7). */
  function setFontSize(px: number) {
    if (locked() || !px) return;
    if (!restoreSel()) { toastB('Select the text you want to resize first.'); return; }
    beginTextEdit();
    try { document.execCommand('styleWithCSS', false, 'false'); } catch { /* old engines */ }
    document.execCommand('fontSize', false, '7');
    const made: HTMLElement[] = [];
    notes.querySelectorAll('font[size="7"]').forEach((f) => {
      const sp = document.createElement('span');
      sp.style.fontSize = `${px}px`;
      while (f.firstChild) sp.appendChild(f.firstChild);
      f.replaceWith(sp);
      // A size set earlier on nested text would outrank this one.
      sp.querySelectorAll<HTMLElement>('*').forEach((d) => { if (d.style && d.style.fontSize) d.style.fontSize = ''; });
      made.push(sp);
    });
    if (made.length) {
      try {
        const r = document.createRange();
        r.setStartBefore(made[0]!);
        r.setEndAfter(made[made.length - 1]!);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(r);
        notesSel = r.cloneRange();
      } catch { /* selection moved */ }
    }
    s.doc.jobNotes = cleanNotes(notes);
    syncText();
    pulse();
  }
  function richCmd(cmd: string, v?: string) {
    if (locked()) return;
    notes.focus();
    beginTextEdit();
    try {
      if (cmd === 'hilite') document.execCommand('hiliteColor', false, v || 'transparent');
      else document.execCommand(cmd, false, v);
    } catch { /* unsupported command: nothing changes */ }
    s.doc.jobNotes = cleanNotes(notes);
    syncText();
    pulse();
  }
  const sizeSel = root.querySelector<HTMLSelectElement>('[data-rt-size]');
  if (sizeSel) {
    sizeSel.addEventListener('mousedown', stashSel);
    sizeSel.addEventListener('change', () => {
      const px = parseInt(sizeSel.value, 10);
      sizeSel.selectedIndex = 0; // the app resets the dropdown to "Size"
      if (px) setFontSize(px);
    });
  }
  // Keep the editor's selection when a toolbar button is pressed.
  root.querySelector('.rich-toolbar')?.addEventListener('mousedown', (e) => { if ((e.target as HTMLElement).closest('button')) e.preventDefault(); });

  root.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-reset]')) { reset(); root.querySelector<HTMLElement>('.mod-foot [data-reset]')?.focus({ preventScroll: true }); return; }
    if (target.closest('[data-approve]')) { void approve(); return; }
    if (target.closest('[data-convert]')) { openConvert(); return; }
    if (target.closest('[data-privacy-btn]')) { setPrivacy(app.dataset.privacy !== 'on', true); return; }
    if (target.closest('[data-pop-close]')) { hidePop(true); return; }
    const sayBtn = target.closest<HTMLElement>('[data-say]');
    if (sayBtn) { say(sayBtn.dataset.say!, sayBtn.closest('[data-phone]') ? 'p' : 'b'); return; }
    const u = target.closest<HTMLElement>('[data-undo]');
    if (u) { undo(Number(u.dataset.undo) < 0 ? -1 : 1); return; }
    // The "in PDF" pills are spans in the app: live on a locked quote too, and the bundles follow (L18985).
    const col = target.closest<HTMLElement>('[data-col]');
    if (col) {
      const k = col.dataset.col as keyof QmCols;
      if (!locked()) pushUndo(clone(s.doc));
      toggleCol(s.doc, k);
      afterEdit(`${({ desc: 'Description', qty: 'Qty and UOM', price: 'Price', total: 'Total' } as const)[k]} column ${s.doc.cols[k] ? 'shown on' : 'hidden from'} the customer copy.`);
      return;
    }
    if (target.closest('[data-sectot]')) {
      if (!locked()) pushUndo(clone(s.doc));
      s.doc.hideSecTotals = !s.doc.hideSecTotals;
      afterEdit(`Section totals ${s.doc.hideSecTotals ? 'hidden from' : 'shown on'} the customer copy.`);
      return;
    }
    const bm = target.closest<HTMLElement>('[data-bnd-menu]');
    if (bm) { openBundleMenu(bm, bm.dataset.bndMenu!); return; }
    const ao = target.closest<HTMLElement>('[data-areas-open]');
    if (ao) {
      // _lnAreasOpen: the box opens under the line and takes focus.
      areasOpen.add(ao.dataset.areasOpen!);
      const box = ao.closest('td')?.querySelector<HTMLElement>('.ln-areas');
      box?.classList.add('is-open');
      box?.querySelector<HTMLInputElement>('input')?.focus();
      return;
    }
    const rt = target.closest<HTMLElement>('[data-rt]');
    if (rt) { e.preventDefault(); richCmd(rt.dataset.rt!, rt.dataset.v); }
  });
  root.addEventListener('focusout', (e) => {
    // _lnAreasBlur: an empty Areas box closes again.
    const el = e.target as HTMLInputElement;
    if (!el.dataset?.areas || String(el.value).trim()) return;
    areasOpen.delete(el.dataset.areas);
    el.closest('.ln-areas')?.classList.remove('is-open');
  });

  // Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) like the app (L8670): never inside a text box (the browser's own undo
  // runs there) or a dialog, and only for the builder — focus in it, or its last click.
  let pointerInBuilder = false;
  document.addEventListener('pointerdown', (e) => { pointerInBuilder = builder.contains(e.target as Node); }, true);
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented) return;
    const k = e.key.toLowerCase();
    if (k !== 'z' && k !== 'y') return;
    if (dlg.open || isTextBox(e.target)) return;
    const t = e.target as Node;
    if (!(builder.contains(t) || ((t === document.body || t === document.documentElement) && pointerInBuilder))) return;
    e.preventDefault();
    undo(k === 'y' || e.shiftKey ? 1 : -1);
  });

  // The customer's page is laid out at a 390 px phone viewport and zoomed (CSS zoom < 1 keeps text
  // crisp — no transform) to the drawn screen; QuoteModule.astro has the no-JS steps.
  const fitPhone = () => {
    const w = phoneScroll.clientWidth;
    if (w > 0) phoneScreen.style.setProperty('--qq-z', String(Math.floor((w / 390) * 10000) / 10000));
  };
  fitPhone();
  if ('ResizeObserver' in window) {
    new ResizeObserver(fitPhone).observe(phoneScroll);
    new ResizeObserver(() => { autosize(); fitTable(); if (popOpen) placePop(); }).observe(builder);
  }

  // Hydrate: lay the same markup the server rendered over itself, then hand over.
  setPrivacy(false, false);
  sync('full');
  task.textContent = TASK_TODO;
  root.classList.add('is-live');
}

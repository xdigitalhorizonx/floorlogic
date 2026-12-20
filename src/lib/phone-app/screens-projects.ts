// Projects tab: Quotes, Work orders, Invoices and their pages.
// Port of mobile.js 2f5ba24: scrQuotes, scrQuote, scrWorkOrders, scrWorkOrder, scrInvoices,
// scrInvoice and their parts (quoteBlocks, lineRow, sectionHtml, totalsHtml, woBlock, woLine,
// woContactBar, invActions, eyeHtml, projectHint), with the index.html helpers they call.
//
// Each list is drawn once per filter ("quotes?f=sent"), and every quote, work order and
// invoice gets its page. What the app saves, sends, prints or opens elsewhere is a one-line
// toast saying what it does there.
import {
  NOW_MS, QST, TODAY, avatar, clientOf, crewName, data, empty, esc, firstName, fmtDate, fullAppLink,
  getCustomer, getJob, getLead, getQuote, go, ic, invBalance, invChip, invDue, invDueNote, invDueText,
  invLate, invLateFrom, invPaid, invRow, invStatus, isCustomerCompany, jobChip, jobDone, jobLate,
  jobStatusLabel, kv, money, moneyShort, myInvoices, myJobs, myQuotes, notesSection, qAttr, quoteChip,
  quoteExpired, quoteRow, quoteTotal, repName, searchBox, section, segs, toast, whenDay, woRow, woWhen,
  type Row,
  addr1,
} from './html';
import { phoneWorld } from '../../data/phone-app/world';
import type { Screen, ScreenGroup, Screens } from './types';

const LA = 'America/Los_Angeles';

// ------------------------------------------------------ index.html helpers --
function isoAddDays(iso: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n)).toISOString().slice(0, 10) : '';
}
/** _installRangeLabel: "Dec 20, 2026 → Dec 21, 2026 (2 days)". */
function installRange(start: string, days: unknown): string {
  const d = Math.max(1, Number(days) || 1);
  return d > 1 ? `${fmtDate(start)} → ${fmtDate(isoAddDays(start, d - 1))} (${d} days)` : fmtDate(start);
}
/** mobile.js edPlainNotes(…).plain: the rich editor's HTML as plain text. */
export function plainNotes(jd: unknown): string {
  return String(jd || '').replace(/<br\s*\/?>/gi, '\n').replace(/<li[^>]*>/gi, '\n• ').replace(/<(div|p|ul|ol)\b[^>]*>/gi, '\n').replace(/<\/(ul|ol)>/gi, '\n')
    .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
export const lnAreasText = (a: unknown): string => String(a == null ? '' : a).trim().replace(/^areas?\s*[:\-–—]\s*/i, '').trim();
export function areasSmall(a: string): string {
  return a ? '<small class="m-li-areas">' + ic('map-pin') + 'Areas: ' + esc(a) + '</small>' : '';
}
/** _cnInvName: a material's name on the shop's own paperwork. */
export function cnInvName(m: Row): string {
  if (!m) return '';
  const renamed = !!(m.customName && String(m.customName).trim());
  return String((renamed ? (m.privateLabel || m.productName || m.item) : (m.item || m.productName)) || '');
}
/** _isAdminUser: the signed-in login's role. */
function isAdmin(): boolean {
  const me = phoneWorld().user.id;
  const p = data().profiles.find((x) => x && x.id === me);
  return !!p && p.role === 'admin';
}
const digits = (s: unknown): string => String(s || '').replace(/\D/g, '');

// ------------------------------------------------------------- the 👁 badge --
/** The badge's "43m ago" counts from the phone's one clock (the app reads the device's). */
const NOW = NOW_MS;
const NOW_YEAR = TODAY.slice(0, 4);
type DocType = 'quote' | 'invoice' | 'job';
/** _docEvents: a document's sends, views and PDFs, newest first. */
function docEvents(type: DocType, id: string): Row[] {
  const k = type === 'invoice' ? 'invoiceId' : type === 'job' ? 'jobId' : 'quoteId';
  return data().quoteInteractions.filter((x) => x && x[k] === id)
    .sort((a, b) => (Number(a.kind === 'created') - Number(b.kind === 'created')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}
/** _docRelTime */
function relTime(iso: string): string {
  const t = new Date(iso).getTime();
  if (!isFinite(t)) return '';
  const s = Math.max(0, Math.round((NOW - t) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  if (s < 7 * 86400) return Math.floor(s / 86400) + 'd ago';
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: LA });
}
/** _docEvtTime: "Dec 16, 6:02 PM" (the year only when it is not this one). */
function evtTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: LA };
  if (d.toLocaleDateString('en-US', { year: 'numeric', timeZone: LA }) !== NOW_YEAR) opts.year = 'numeric';
  return d.toLocaleString('en-US', opts).replace(/\s/g, ' ');
}
const EYE_TOAST: Readonly<Record<DocType, string>> = {
  quote: 'In the app this opens the quote’s activity: every send, customer view and PDF, with the time.',
  invoice: 'In the app this opens the invoice’s activity: every send, customer view and PDF, with the time.',
  job: 'In the app this opens the work order’s activity: who made it, and every send, link open and PDF.',
};
/** _docEyeHtml in mobile.js's .m-eye: customer views of the live link (staff opens don't count). */
function eyeHtml(type: DocType, id: string): string {
  const ev = docEvents(type, id);
  const views = ev.filter((x) => x.kind === 'view' && !x.userId), last = views[0] || null;
  const sent = ev.filter((x) => x.kind === 'emailed' || x.kind === 'sms_sent' || x.kind === 'sms_drafted').length;
  const n = views.length, job = type === 'job';
  const fresh = !!last && NOW - new Date(last.createdAt).getTime() < 15 * 60 * 1000;
  const lbl = n ? (job ? `Opened ${n}×` : `Viewed ${n}×`) : (job ? 'Activity' : 'Not viewed yet');
  const when = last ? relTime(last.createdAt) : '';
  const tip = job
    ? (last ? `The PDF link was last opened ${evtTime(last.createdAt)} — click for the full history` : (sent ? `Sent ${sent}× — no texted PDF link has been opened yet. Click for the history.` : 'Who made this work order, and every send, link open and PDF'))
    : (last ? `Customer last viewed ${evtTime(last.createdAt)} — click for the full history` : (sent ? `Sent ${sent}× — the customer hasn't opened it yet. Click for the history.` : 'Click for sends, views and PDFs'));
  return '<div class="m-eye"><button type="button" class="doc-eye' + (n ? ' is-viewed' : '') + (fresh ? ' is-fresh' : '') + '" data-doc-eye="' + type + ':' + esc(id) + '"' + toast(EYE_TOAST[type]) + ' title="' + esc(tip) + '">' +
    '<span class="doc-eye-ico" aria-hidden="true">👁</span><span class="doc-eye-lbl">' + lbl + '</span><span class="doc-eye-n" aria-hidden="true">' + (job && !n ? '' : n) + '</span>' +
    (when ? '<span class="doc-eye-when">' + when + '</span>' : '') + '</button></div>';
}

// ------------------------------------------------------------------ search --
/** _clientSearchPairs(c, who): a client's name, phones, emails and contacts. */
function clientQ(c: Row | null): unknown[] {
  if (!c) return [];
  const out: unknown[] = [c.name, c.phone, digits(c.phone), c.email, c.altPhone, digits(c.altPhone), c.altEmail];
  (Array.isArray(c.contacts) ? c.contacts : []).forEach((ct: Row) => {
    if (ct) out.push([ct.name, ct.title].filter(Boolean).join(', '), ct.phone, digits(ct.phone), ct.email);
  });
  return out;
}
/** What the search box finds a document by: the app's _docSearchPairs (its own fields and its client's). */
function docQ(d: Row, kind: DocType): string {
  const cu = d.customerId ? getCustomer(d.customerId) : null;
  const ld = !cu && d.leadId ? getLead(d.leadId) : null;
  const owner = cu || ld;
  const prop = (cu && d.propertyId && (cu.properties || []).find((p: Row) => p && p.id === d.propertyId)) || null;
  const pick = [[d.siteAddress, d.siteAddress2], [prop && prop.address, prop && prop.address2], [owner && owner.address, owner && owner.address2]].find((p) => String(p[0] || '').trim());
  const parts: unknown[] = [d.number, d.docName, pick ? addr1(pick[0], pick[1]) : '', [d.siteAddressTitle, addr1(d.siteAddress, d.siteAddress2)].filter(Boolean).join(' — '), prop && prop.label, plainNotes(d.jobDescription)];
  if (kind === 'quote') parts.push((QST[d.status] || [d.status])[0], d.salesRep);
  if (kind === 'job') {
    parts.push(jobStatusLabel(d.status));
    [d.crew, d.crew2].forEach((id) => { if (!id) return; const c = data().contractors.find((x) => x && x.id === id); parts.push((c && c.name) || id); });
    parts.push(plainNotes(d.workOrderNotes));
  }
  if (kind === 'invoice') parts.push(invStatus(d), d.status);
  return qAttr(...parts, ...clientQ(cu), ...clientQ(ld));
}
/** html.ts's list rows, searchable by everything the app searches (phone, email, crew, notes…). */
function withDocQ(row: string, d: Row, kind: DocType): string {
  if (!/ data-q="[^"]*"/.test(row)) throw new Error('phone app: no data-q on the ' + kind + ' row');
  return row.replace(/ data-q="[^"]*"/, docQ(d, kind));
}
/** The app's "No matches" state; the island shows it (with the words typed) when nothing matches. */
function noMatch(): string {
  return '<div data-q-empty hidden>' + empty('search', 'No matches', 'Nothing matches “<span data-q-text></span>”.') + '</div>';
}
type Tab = readonly [string, string];
function tabRow<T>(list: string, tabs: readonly Tab[], cur: string, pool: T[], pass: (x: T, k: string) => boolean): string {
  return segs(list, cur, tabs.map(([k, label]) => ({ k, label, n: pool.filter((x) => pass(x, k)).length })));
}
const listKey = (list: string, k: string): string => (k === 'open' ? list : list + '?f=' + k);
/** mobile.js linkRow: a linked record as a tappable row (sub is HTML). */
function linkRowGo(icon: string, title: string, sub: string, attrs: string): string {
  return '<button type="button" class="m-ct m-ct-btn"' + attrs + '><span class="m-li-ic">' + ic(icon) + '</span><span class="m-ct-txt"><b>' + esc(title) + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span>' + ic('chevron-right') + '</button>';
}
/** _docEmailRecipient(doc).greet: whom a send is addressed to (a company by its whole name). */
function docGreet(doc: Row): string {
  const lead = doc.leadId ? data().leads.find((l) => l && l.id === doc.leadId) || null : null;
  const cu = getCustomer(doc.customerId) || (lead && lead.convertedCustomerId ? getCustomer(lead.convertedCustomerId) : null);
  const em = (x: Row | null) => String((x && x.email) || '').trim();
  const nm = (x: Row | null) => String((x && x.name) || '').trim();
  const firstWithEmail = (list: unknown): Row | null => { const l = (Array.isArray(list) ? list : []).filter((c: Row) => c && em(c)); return l.find((c: Row) => c.primary) || l[0] || null; };
  const to = (person: Row | null, rec: Row | null): string => {
    const who = nm(person) ? person : rec, name = nm(who);
    return who === person || !isCustomerCompany(rec) ? name.split(/\s+/)[0] || '' : name;
  };
  let greet = '';
  if (cu) {
    const contacts: Row[] = Array.isArray(cu.contacts) ? cu.contacts : [];
    const byId = (id: unknown) => (id ? contacts.find((c) => c && c.id === id) || null : null);
    const prop = doc.propertyId ? (cu.properties || []).find((p: Row) => p && p.id === doc.propertyId) : null;
    const sel = byId(doc.contactId) || byId(prop && prop.contactId);
    if (em(sel) || em(cu)) return to(sel, cu);
    const c = firstWithEmail(contacts);
    if (c) return to(c, cu);
    greet = to(sel, cu);
  }
  if (lead) {
    if (em(lead)) return greet || to(null, lead);
    const c = firstWithEmail(lead.contacts);
    if (c) return greet || to(c, lead);
    if (!greet) greet = to(null, lead);
  }
  if (!cu && !lead && String(doc.siteContact || '').trim()) greet = to({ name: doc.siteContact }, null);
  return greet;
}

// ------------------------------------------------------------------ quotes --
const QUOTE_TABS: readonly Tab[] = [['open', 'Open'], ['draft', 'Drafts'], ['sent', 'Sent'], ['approved', 'Won'], ['declined', 'Declined'], ['archived', 'Archived'], ['all', 'All']];
const quoteTab = (x: Row, k: string): boolean => k === 'all' || (k === 'open' ? x.status === 'draft' || x.status === 'sent' : x.status === k);
const NEW_QUOTE = 'In the app this starts a quote: pick the customer or lead, then build it.';
function quotesScreen(f: string): Screen {
  const pool = myQuotes();
  const sortKey = (x: Row): string => String((x.status === 'approved' ? (x.approvedAt || x.createdAt) : x.status === 'sent' ? (x.sentAt || x.createdAt) : x.createdAt) || '');
  const list = pool.filter((x) => quoteTab(x, f)).sort((a, b) => sortKey(b).localeCompare(sortKey(a)) || String(b.number || '').localeCompare(String(a.number || ''), 'en', { numeric: true }));
  const total = list.reduce((s, x) => s + quoteTotal(x), 0);
  const body = '<div class="m-sticky">' + searchBox('quotes', 'Name, phone, address, quote #…') + tabRow('quotes', QUOTE_TABS, f, pool, quoteTab) + '</div>' +
    '<div>' + (list.length ? '<p class="m-sum" data-sum="quote">' + list.length + ' quote' + (list.length === 1 ? '' : 's') + ' · ' + money(total) + '</p>' : '') +
    '<div class="m-list">' + (list.length ? list.map((x) => withDocQ(quoteRow(x), x, 'quote')).join('') + noMatch()
      : empty('file-text', 'Nothing here', 'Quotes you build show up here.', '<button type="button" class="m-btn primary"' + toast(NEW_QUOTE) + '>' + ic('file-plus') + 'New quote</button>')) + '</div></div>';
  return { title: 'Quotes', body, tab: 'proj', actions: '<button type="button" class="m-icbtn"' + toast(NEW_QUOTE) + ' aria-label="New quote">' + ic('file-plus') + '</button>' };
}

/** The quotes the builder is drawn for: one approved and locked, one a lead's draft. */
export const BUILD_QUOTES = ['QT-5981', 'QT-330'] as const;
export const EDIT_INVOICES = ['IN-5981'] as const;
export const EDIT_WORK_ORDERS = ['WO-5981'] as const;

/** Where a record's Edit goes: its editor's screen (or, for a locked quote, the sheet that asks
 *  first); '' when the phone has no editor drawn for it. */
export function editTarget(kind: 'quote' | 'job' | 'invoice', r: Row): { attrs: string } | null {
  const num = String(r.number || '');
  if (kind === 'quote' && (BUILD_QUOTES as readonly string[]).includes(num)) {
    const locked = r.status === 'approved' && !r.editUnlocked;
    return { attrs: locked ? ' data-sheet="unlock/' + esc(r.id) + '"' : go('build', r.id) };
  }
  if (kind === 'job' && (EDIT_WORK_ORDERS as readonly string[]).includes(num)) return { attrs: go('wo-edit', r.id) };
  if (kind === 'invoice' && (EDIT_INVOICES as readonly string[]).includes(num)) return { attrs: go('inv-edit', r.id) };
  return null;
}

// A quote's lines, grouped as the desktop draws them: bundles (with their lines) and loose
// lines, in _order (quoteBlocks).
export interface LineX { t: 'm' | 'l'; i: number; r: Row }
interface Block { bundle?: LineX; kids: LineX[]; loose?: LineX }
const orderOf = (x: LineX | undefined): number => (x == null || x.r._order == null ? 1e9 : Number(x.r._order));
export function quoteBlocks(q: Row, sIdx: number): Block[] {
  const rows: LineX[] = [];
  (q.materials || []).forEach((m: Row, i: number) => { if (m && (m._section || 0) === sIdx) rows.push({ t: 'm', i, r: m }); });
  (q.labors || []).forEach((l: Row, i: number) => { if (l && (l._section || 0) === sIdx) rows.push({ t: 'l', i, r: l }); });
  rows.sort((a, b) => orderOf(a) - orderOf(b) || (a.t === b.t ? a.i - b.i : a.t === 'm' ? -1 : 1));
  const bundles: Record<string, Block> = {}, blocks: Block[] = [];
  rows.forEach((x) => { if (x.t === 'm' && x.r.isBundle) { const b: Block = { bundle: x, kids: [] }; bundles[x.r.bundleId] = b; blocks.push(b); } });
  rows.forEach((x) => {
    if (x.t === 'm' && x.r.isBundle) return;
    const b = x.r.bundleId && bundles[x.r.bundleId];
    if (b) b.kids.push(x); else blocks.push({ loose: x, kids: [] });
  });
  // Loose lines stay where their _order puts them among the bundles.
  blocks.sort((a, b) => orderOf(a.bundle || a.loose) - orderOf(b.bundle || b.loose));
  return blocks;
}
// Same arithmetic as the builder: a material with no qty is $0; a labor line with no qty counts once.
export const lineQty = (x: LineX): number => (x.t === 'm' ? Number(x.r.quantity) || 0 : Number(x.r.quantity) || 1);
export const lineTotal = (x: LineX): number => lineQty(x) * (Number(x.r.retailPrice) || 0);
export const lineName = (x: LineX): string => (x.t === 'm' ? x.r.item || x.r.productName || 'Material' : x.r.name || 'Labor');
export const lineUom = (x: LineX): string => (x.t === 'm' ? x.r.coverageUOM || x.r.costUOM || x.r.purchaseUOM || '' : x.r.uom || '');
export function lineSub(x: LineX): string {
  const lf = Number(x.r.lengthFt) || 0, li = Number(x.r.lengthIn) || 0;
  const len = x.t === 'm' && (lf > 0 || li > 0) ? ' · ' + lf + "'" + (li > 0 ? ' ' + li + '"' : '') + ' long' : '';
  return Math.round(lineQty(x) * 100) / 100 + (lineUom(x) ? ' ' + lineUom(x) : '') + ' × ' + money(x.r.retailPrice) + len;
}
/** A material's description: style and color together, as the desktop's Style/Color box. */
export const matDesc = (r: Row): string => [r.style, r.color].filter(Boolean).join(' / ');
/** The sheet an editor's line opens (M.editLine), drawn by screens-editors.ts lineSheet. */
export const lineSheetKey = (docId: string, x: LineX): string => 'line/' + docId + '/' + x.t + x.i;
/** lineRow; docId: the record an editor is open on, whose lines are buttons that open their sheet. */
export function lineRow(x: LineX, docId = ''): string {
  const r = x.r;
  const desc = x.t === 'm' ? matDesc(r) : r.description || '';
  const inner = '<span class="m-li-ic">' + ic(x.t === 'm' ? 'box' : 'hammer') + '</span><span class="m-li-txt"><b>' + esc(lineName(x)) +
    (x.t === 'm' && r.customName ? '<span class="m-cn" title="Renamed for the customer">' + ic('tag') + '</span>' : '') + (r.hidden ? ' <em>hidden</em>' : '') + '</b>' +
    (desc ? '<small class="m-li-desc">' + esc(desc) + '</small>' : '') + areasSmall(lnAreasText(r.areas)) + '<small>' + esc(lineSub(x)) + '</small></span><strong>' + money(lineTotal(x)) + '</strong>';
  if (docId) return '<button type="button" class="m-li' + (r.hidden ? ' is-hidden' : '') + '" data-sheet="' + esc(lineSheetKey(docId, x)) + '">' + inner + '</button>';
  return '<div class="m-li' + (r.hidden ? ' is-hidden' : '') + '">' + inner + '</div>';
}
/** _quoteSecActive / _choiceActiveIdxs: inside a choice group only the live members count. */
export function quoteSecActive(o: Row, sIdx: number): boolean {
  const secs: Row[] = (o && o.sections) || [];
  const sec = secs[sIdx];
  if (!sec) return true;
  const cg = String(sec.choiceGroup || '').trim();
  if (!cg) return true;
  const members = secs.map((s, i) => (String((s && s.choiceGroup) || '').trim() === cg ? i : -1)).filter((i) => i >= 0);
  if (members.length < 2) return true;
  const sel = members.filter((i) => secs[i] && secs[i].isChoiceSelected === true);
  let live: number[];
  if (sel.length) live = sel;
  else if (members.some((i) => secs[i] && secs[i].chooseOne === false)) live = members.slice();
  else { const d = members.find((i) => secs[i] && secs[i].isChoiceDefault); live = [d == null ? members[0] : d]; }
  return live.indexOf(sIdx) >= 0;
}
/** A field of an editor: shown as the app draws it, but this sample keeps it as it is. */
export function roField(msg: string): string {
  return ' readonly' + toast(msg);
}
/** mobile.js PDF_COLS / pdfColsHtml: which columns the customer PDF shows for a section (_qbSecCols). */
const PDF_COLS: ReadonlyArray<[string, string]> = [['styleColor', 'Description'], ['qty', 'Qty & unit'], ['price', 'Price'], ['total', 'Line total']];
function secCols(q: Row, sIdx: number): Record<string, boolean> {
  const keys = ['desc', 'qty', 'price', 'total'];
  const from = (o: Row | null) => Object.fromEntries(keys.map((k) => [k, !(o && o[k] === false)]));
  const sec = Array.isArray(q.sections) ? q.sections[sIdx] : null;
  if (sec && sec.cols) return from(sec.cols);
  const bs = (q.materials || []).filter((m: Row) => m && m.isBundle && m.bundleCols && (m._section || 0) === sIdx);
  if (bs.length) return Object.fromEntries(keys.map((k) => [k, bs.some((b: Row) => !!b.bundleCols[k])]));
  // _qbEnsureSectionCols: the section above, else the first with cols, else the quote defaults
  // (the sample shop's are all on).
  const first = (q.sections || []).find((x: Row) => x && x.cols);
  return from(first ? first.cols : null);
}
function pdfColsHtml(q: Row, sIdx: number): string {
  const sc = secCols(q, sIdx);
  return '<div class="m-pdfcols" role="group" data-sec="' + sIdx + '" aria-label="Columns on the customer PDF for this section"><span>Show on the PDF</span><div>' +
    PDF_COLS.map(([k, label]) => {
      const on = !!sc[k === 'styleColor' ? 'desc' : k];
      return '<button type="button" class="m-pdfcol' + (on ? ' on' : '') + '" aria-pressed="' + on + '"' + toast(on ? 'In the app this takes ' + label + ' off the customer PDF for this section.' : 'In the app this puts ' + label + ' on the customer PDF for this section.') + '>' + ic(on ? 'eye' : 'eye-off') + label + '</button>';
    }).join('') + '</div></div>';
}
/** The editors' section and bundle menus (M.secMenu, M.bundleMenu), said in a line. */
function secMenuToast(ed: 'build' | 'inv', s: Row, many: boolean): string {
  return toast('In the app this opens the section’s options: group its lines into bundles' + (ed === 'build' ? ', make it ' + (s.optional ? 'required' : 'optional') : '') + (many ? ', or delete it' : '') + '.');
}
const bundleMenuToast = (ed: 'build' | 'inv', name: string): string => toast('In the app this opens ' + name + '’s options: a description' + (ed === 'build' ? ', the bundle total on the customer copy' : '') + ', unbundle, or delete it with its lines.');
/** sectionHtml; editable: the quote builder's ('build') or the invoice editor's ('inv') section. */
export function sectionHtml(q: Row, s: Row, sIdx: number, editable: '' | 'build' | 'inv' = ''): string {
  const blocks = quoteBlocks(q, sIdx);
  const active = quoteSecActive(q, sIdx);
  const ed = !!editable;
  const title = s.title || 'Section ' + (sIdx + 1);
  const tag = s.optional ? '<em class="m-tag">Optional</em>' : s.multipleChoice ? '<em class="m-tag">Customer picks one</em>' : s.choiceGroup ? '<em class="m-tag">Option · ' + esc(s.choiceGroup) + (active ? ' · chosen' : '') + '</em>' : '';
  // The header is the section's own total. In a "Customer picks one" section that is the live row
  // only (the customer's pick, else the shop's default), as the totals count it (mcCounts). The app's
  // phone adds up every option here (mobile.js sectionHtml); its desktop builder counts the pick only.
  let secTotal = 0;
  blocks.forEach((b) => (b.bundle ? b.kids : [b.loose as LineX]).forEach((x) => { if (mcCounts(q, sIdx, x.t === 'm' ? 'mat' : 'lab', x.i, x.r)) secTotal += lineTotal(x); }));
  let h = '<div class="m-qsec' + (active ? '' : ' inactive') + '"><div class="m-qsec-hd">' +
    (ed ? '<input class="m-qsec-title" name="section-name" value="' + esc(title) + '" aria-label="Section name"' + roField('In the app you rename the section here.') + '>' : '<b>' + esc(title) + '</b>') + tag + '<span>' + money(secTotal) + '</span>' +
    (ed ? '<button type="button" class="m-icbtn sm"' + secMenuToast(editable as 'build' | 'inv', s, (q.sections || []).length > 1) + ' aria-label="Section options">' + ic('ellipsis') + '</button>' : '') + '</div>';
  if (editable === 'build') h += pdfColsHtml(q, sIdx);
  if (!blocks.length) h += '<p class="m-sub m-pad">' + (ed ? 'Empty — add a line or a bundle below.' : 'No line items.') + '</p>';
  blocks.forEach((b) => {
    if (!b.bundle) { h += lineRow(b.loose as LineX, ed ? q.id : ''); return; }
    const m = b.bundle.r;
    const name = m.item || m.productName || 'Bundle';
    const kt = b.kids.reduce((sum, x) => sum + lineTotal(x), 0);
    h += '<div class="m-bundle"><div class="m-bundle-hd">' + ic('package') +
      (ed ? '<input class="m-bundle-name" name="bundle-name" value="' + esc(m.item || m.productName || '') + '" placeholder="Bundle name" aria-label="Bundle name"' + roField('In the app you rename the bundle here.') + '>' : '<b>' + esc(name) + '</b>') +
      '<strong>' + money(kt) + '</strong>' + (ed ? '<button type="button" class="m-icbtn sm"' + bundleMenuToast(editable as 'build' | 'inv', name) + ' aria-label="Bundle options">' + ic('ellipsis') + '</button>' : '') + '</div>' +
      (ed ? '<label class="m-bundle-areas-row"><span>Areas</span><input class="m-bundle-areas" name="bundle-areas" value="' + esc(m.areas || '') + '" placeholder="e.g. stairs, 3 bedrooms"' + roField('In the app you set where the bundle’s work is here; it prints on the customer copy.') + '></label>'
        : m.areas ? '<p class="m-bundle-areas-ro">' + esc(m.areas) + '</p>' : '') +
      (m.description ? '<p class="m-bundle-desc">' + esc(m.description) + '</p>' : '') +
      b.kids.map((x) => lineRow(x, ed ? q.id : '')).join('') +
      (ed ? '<button type="button" class="m-add-line"' + toast('In the app this adds a line to ' + (m.item || 'the bundle') + ': search the inventory, labor and the product catalog.') + '>' + ic('plus') + 'Add to ' + esc(m.item || 'bundle') + '</button>' : '') + '</div>';
  });
  if (ed) h += '<div class="m-add-row"><button type="button" class="m-add-line"' + toast('In the app this adds a line: search the inventory, labor and the product catalog.') + '>' + ic('plus') + 'Add line</button>' +
    '<button type="button" class="m-add-line"' + toast('In the app this adds a bundle to the section, and you name it straight away.') + '>' + ic('package') + 'Add bundle</button></div>';
  return h + '</div>';
}
/** totalsHtml; extra: rows after the total (an invoice's paid and balance). */
export function totalsHtml(t: { subtotal: number; tax: number; total: number; optional?: number }, q: Row, extra = ''): string {
  const rate = q.taxExempt ? 0 : Number(q.taxRate != null ? q.taxRate : 0.076);
  return '<div class="m-card m-totals"><div><span>Subtotal</span><b>' + money(t.subtotal) + '</b></div>' +
    '<div><span>Tax<small>' + (q.taxExempt ? 'Tax exempt' : (rate * 100).toFixed(3).replace(/0+$/, '').replace(/\.$/, '') + '%' + (q.taxCounty ? ' · ' + esc(q.taxCounty) : '') + ' · materials only') + '</small></span><b>' + money(t.tax) + '</b></div>' +
    '<div class="grand"><span>Total</span><b>' + money(t.total) + '</b></div>' +
    (t.optional ? '<div class="opt"><span>Optional add-ons</span><b>+' + money(t.optional) + '</b></div>' : '') + extra + '</div>';
}
/** qbMcIsChosen for a saved quote: the section's chosen row (else its first material, else first labor). */
function mcChosen(q: Row, sIdx: number, type: 'mat' | 'lab', gi: number): boolean {
  const sec = q.sections && q.sections[sIdx];
  const at = (arr: Row[]) => arr.findIndex((r) => ((r && r._section) || 0) === sIdx);
  const want = sec.chosenRowKey ? String(sec.chosenRowKey) : at(q.materials || []) >= 0 ? 'mat-0' : at(q.labors || []) >= 0 ? 'lab-0' : '';
  if (!want) return false;
  const arr: Row[] = (type === 'mat' ? q.materials : q.labors) || [];
  let n = 0, local = -1;
  for (let i = 0; i < arr.length; i++) {
    if (((arr[i] && arr[i]._section) || 0) !== sIdx) continue;
    if (i === gi) { local = n; break; }
    n++;
  }
  return local >= 0 && want === type + '-' + local;
}
/** _mqTotals' mcDrop, turned round: does a line count? In a "Customer picks one" section only the
 *  live row does (mcChosen), and a bundle's lines go with their bundle. Any other section's lines do. */
export function mcCounts(q: Row, sIdx: number, type: 'mat' | 'lab', gi: number, row: Row): boolean {
  const sec = q.sections && q.sections[sIdx || 0];
  if (!sec || !sec.multipleChoice) return true;
  if (row && row.bundleId && !row.isBundle) {
    const p = (q.materials || []).findIndex((x: Row) => x && x.isBundle && x.bundleId === row.bundleId);
    if (p >= 0) return mcChosen(q, sIdx, 'mat', p);
  }
  return mcChosen(q, sIdx, type, gi);
}
/** _mqTotals: the quote builder's own sums (optional sections apart, tax on materials). */
export function mqTotals(q: Row): { subtotal: number; tax: number; total: number; optional: number; cost: number } {
  const secs: Row[] = q.sections || [];
  const isOpt = (s: number) => !!(secs[s || 0] && secs[s || 0].optional);
  const mcDrop = (type: 'mat' | 'lab', sIdx: number, gi: number, row: Row): boolean => !mcCounts(q, sIdx, type, gi, row);
  // cost: _qbRecalcRowTotals' materialsTotalCost + laborTotalCost (required lines only), for the
  // builder's Cost · Margin line.
  let mat = 0, lab = 0, opt = 0, cost = 0;
  (q.materials || []).forEach((m: Row, gi: number) => { const s = m._section || 0; if (!quoteSecActive(q, s) || mcDrop('mat', s, gi, m)) return; const v = (m.quantity || 0) * (m.retailPrice || 0); if (isOpt(s)) opt += v; else { mat += v; cost += (m.quantity || 0) * (m.companyCost || 0); } });
  (q.labors || []).forEach((l: Row, gi: number) => { const s = l._section || 0; if (!quoteSecActive(q, s) || mcDrop('lab', s, gi, l)) return; const v = (l.retailPrice || 0) * (l.quantity || 1); if (isOpt(s)) opt += v; else { lab += v; cost += (l.companyCost || 0) * (l.quantity || 1); } });
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const subtotal = mat + lab, taxRate = q.taxRate ?? 0.076, tax = r2(mat * taxRate);
  return { subtotal: r2(subtotal), tax, total: r2(subtotal + tax), optional: r2(opt), cost: r2(cost) };
}
/** _quotesAwaitingConversion: approved with no work order or invoice yet (and no number twin). */
function awaitingConversion(q: Row): boolean {
  if (q.status !== 'approved') return false;
  const d = data();
  if (d.jobs.some((j) => j && j.quoteId === q.id) || d.invoices.some((i) => i && i.quoteId === q.id)) return false;
  const sfx = String(q.number || '').replace(/^QT-/, '');
  if (!sfx) return true;
  const qc = q.customerId || '', ql = q.leadId || '';
  const someoneElses = (r: Row) => { const rc = r.customerId || '', rl = r.leadId || ''; if (rc && qc) return rc !== qc; if (rl && ql) return rl !== ql; return false; };
  const mine = (r: Row) => !!r && !r.quoteId && !someoneElses(r);
  return !(d.jobs.some((j) => j && j.number === 'WO-' + sfx && mine(j)) || d.invoices.some((i) => i && i.number === 'IN-' + sfx && mine(i)));
}
function quoteScreen(q: Row): Screen {
  const c = clientOf(q);
  const t = mqTotals(q);
  const secs: Row[] = Array.isArray(q.sections) && q.sections.length ? q.sections : [{ title: q.lineItemsHeader || 'Materials & Labor' }];
  const job = data().jobs.find((j) => j && j.quoteId === q.id);
  const inv = data().invoices.find((i) => i && i.quoteId === q.id);
  const locked = q.status === 'approved' && !q.editUnlocked;
  const who = docGreet(q) || firstName(c.name) || 'the customer';
  const dates = ([
    ['Created', q.createdAt ? whenDay(q.createdAt) : ''],
    ['Sent', q.sentAt ? whenDay(q.sentAt) : ''],
    ['Expires', q.expirationDate ? whenDay(q.expirationDate) + (quoteExpired(q) ? ' (expired)' : '') : ''],
    ['Approved', q.approvedAt ? whenDay(q.approvedAt) : ''],
  ] as Array<[string, string]>).filter((d) => d[1]);
  let primary = '';
  if (q.status === 'draft') primary = '<button type="button" class="m-btn primary block"' + toast('In the app this sends ' + q.number + ' to ' + who + ': by email, a text from the shop line, a text from your phone, or a shared link.') + '>' + ic('send') + 'Send to ' + esc(firstName(c.name) || 'customer') + '</button>';
  else if (q.status === 'sent') primary = '<div class="m-btnrow"><button type="button" class="m-btn success"' + toast('In the app this approves ' + q.number + ' and makes its work order and invoice' + (c.kind === 'lead' ? ', and turns the lead into a customer.' : '.')) + '>' + ic('circle-check') + 'Approve</button>' +
    '<button type="button" class="m-btn ghost"' + toast('In the app this sends ' + q.number + ' to ' + who + ' again: by email, a text, or a shared link.') + '>' + ic('send') + 'Resend</button></div>';
  else if (q.status === 'approved') primary = '<div class="m-banner c-green">' + ic('circle-check') + '<span>Approved' + (q.approvedAt ? ' ' + esc(whenDay(q.approvedAt)) : '') +
    (job ? ' · <button type="button" class="m-inl"' + go('work-order', job.id) + '>' + esc(job.number) + '</button>' : '') +
    (inv ? ' · <button type="button" class="m-inl"' + go('invoice', inv.id) + '>' + esc(inv.number) + '</button>' : '') + '</span></div>' +
    (awaitingConversion(q) ? '<button type="button" class="m-btn primary block"' + toast('In the app this makes the work order and invoice from ' + q.number + '.') + '>' + ic('hammer') + 'Create work order &amp; invoice</button>' : '') +
    (q.editUnlocked ? '<div class="m-banner c-amber">' + ic('triangle-alert') + '<span>Unlocked for editing. Lock it again to send your saved changes to the work order.</span><button type="button" class="m-link"' + toast('In the app this locks ' + q.number + ' again and sends the saved changes to the work order as a change order to review.') + '>Lock again</button></div>' : '');
  else if (q.status === 'declined') primary = '<div class="m-banner c-red">' + ic('circle-x') + '<span>Declined.</span><button type="button" class="m-link"' + toast('In the app this moves ' + q.number + ' back to Drafts so you can change and resend it.') + '>Reopen as draft</button></div>';
  else if (q.status === 'archived') primary = '<div class="m-banner c-purple">' + ic('archive') + '<span>Archived.</span><button type="button" class="m-link"' + toast('In the app this unarchives ' + q.number + ' back to Drafts.') + '>Unarchive</button></div>';
  const editToast = locked
    ? 'In the app this offers to unlock ' + q.number + '; locking it again sends your changes to the work order to review.'
    : 'In the app this opens ' + q.number + ' in the quote builder: sections, lines and prices.';
  // The quotes the phone has the builder drawn for open it (a locked one asks first, as the app).
  const editAt = editTarget('quote', q)?.attrs || toast(editToast);
  const tools = '<div class="m-tools">' +
    '<button type="button"' + toast('In the app this opens the live quote, as ' + who + ' sees it.') + '>' + ic('eye') + '<span>Customer view</span></button>' +
    '<button type="button"' + toast('In the app this downloads the quote PDF.') + '>' + ic('file-down') + '<span>PDF</span></button>' +
    '<button type="button"' + toast('In the app this shares the quote link: text, WhatsApp, Messenger or copy.') + '>' + ic('share-2') + '<span>Share link</span></button>' +
    '<button type="button"' + editAt + '>' + ic(locked ? 'lock' : 'pencil') + '<span>' + (locked ? 'Locked' : 'Edit') + '</span></button></div>';
  const site = q.siteAddress ? ' · ' + esc(addr1(q.siteAddress, q.siteAddress2)) : '';
  const body =
    '<div class="m-qhero"><small>' + esc(q.number) + (q.docName ? ' · ' + esc(q.docName) : '') + '</small><h1>' + money(t.total) + '</h1>' + quoteChip(q) + eyeHtml('quote', q.id) +
    '<button type="button" class="m-qclient"' + (c.kind && c.rec ? go(c.kind, c.rec.id) : '') + '>' + avatar(c.name, c.kind === 'lead' ? 'blue' : 'teal') +
    '<span><b>' + esc(c.name) + '</b><small>' + esc(c.kind === 'lead' ? 'Lead' : c.kind === 'customer' ? 'Customer' : '') + site + '</small></span>' + (c.kind ? ic('chevron-right') : '') + '</button></div>' +
    primary + tools +
    secs.map((s, i) => sectionHtml(q, s || {}, i)).join('') +
    totalsHtml(t, q) +
    '<div class="m-card m-kvs">' + dates.map((d) => kv(d[0], d[1])).join('') + kv('Sales rep', q.salesRep || repName(q.salesRepId)) + kv('Payment terms', q.paymentTerms) + kv('Site contact', q.siteContact) + '</div>' +
    // As the app: tags stripped, entities left as they are.
    (q.jobDescription ? section('Job notes', '<div class="m-card"><p class="m-pre">' + esc(String(q.jobDescription).replace(/<[^>]+>/g, '')) + '</p></div>') : '') +
    notesSection('quote', q) +
    '<div class="m-danger-zone">' +
    (q.status === 'sent' ? '<button type="button" class="m-btn ghost"' + toast('In the app this marks ' + q.number + ' declined: the customer said no. You can reopen it later.') + '>' + ic('circle-x') + 'Mark declined</button>' : '') +
    (q.status === 'draft' ? '<button type="button" class="m-btn ghost"' + toast('In the app this marks ' + q.number + ' sent, for when it went out some other way. It starts the follow-up clock.') + '>' + ic('check') + 'Mark as sent</button>' : '') +
    '<button type="button" class="m-btn ghost"' + toast('In the app this makes a new draft with the same lines and customer.') + '>' + ic('copy') + 'Duplicate</button>' +
    (q.status !== 'archived' && q.status !== 'approved' ? '<button type="button" class="m-btn ghost"' + toast('In the app this archives ' + q.number + ': it leaves the open list until you unarchive it.') + '>' + ic('archive') + 'Archive</button>' : '') +
    (q.status !== 'approved' ? '<button type="button" class="m-btn ghost danger"' + toast('In the app this moves ' + q.number + ' to the Recycle Bin, where it can be restored for 30 days.') + '>' + ic('trash-2') + 'Delete</button>' : '') +
    (q.status === 'approved' && isAdmin() ? '<button type="button" class="m-btn ghost danger"' + toast('In the app an admin can take the approval back: it says what goes to the Recycle Bin, then returns ' + q.number + ' to Sent or Draft.') + '>' + ic('undo-2') + 'Unapprove</button>' : '') + '</div>';
  return {
    title: q.number || 'Quote', back: true, big: false, body, tab: 'proj',
    actions: '<button type="button" class="m-icbtn"' + editAt + ' aria-label="' + (locked ? 'Quote is locked' : 'Edit quote') + '">' + ic(locked ? 'lock' : 'pencil') + '</button>',
  };
}

// ------------------------------------------------------------- work orders --
// Filters are the desktop's (renderJobs), plus Open: everything not paid, complete or cancelled.
const WO_FILTERS: Readonly<Record<string, (j: Row) => boolean>> = {
  open: (j) => !jobDone(j),
  need_materials: (j) => j.status === 'order_materials',
  need_schedule: (j) => j.status === 'ready_to_schedule' || (j.status === 'scheduled' && !j.scheduledDate),
  active: (j) => j.status === 'scheduled' || j.status === 'in_progress',
  overdue: jobLate,
  paid: (j) => j.status === 'paid' || j.status === 'complete',
  all: () => true,
};
const WO_TABS: readonly Tab[] = [['open', 'Open'], ['need_materials', 'Need materials'], ['need_schedule', 'Need schedule'], ['active', 'Active'], ['overdue', 'Overdue'], ['paid', 'Paid'], ['all', 'All']];
const woTab = (j: Row, k: string): boolean => (WO_FILTERS[k] || WO_FILTERS.open)(j);
/** _jobNumSeq */
const woSeq = (j: Row): number => { const m = /(\d+)/.exec(String((j && j.number) || '')); return m ? parseInt(m[1], 10) : 0; };
function woListScreen(f: string): Screen {
  const pool = myJobs();
  const list = pool.filter((j) => woTab(j, f));
  // Jobs on the calendar read soonest first; everything else newest first.
  if (f === 'active' || f === 'overdue') list.sort((a, b) => String(a.scheduledDate || '9999').localeCompare(String(b.scheduledDate || '9999')));
  else list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || woSeq(b) - woSeq(a));
  const body = '<div class="m-sticky">' + searchBox('work-orders', 'Name, phone, address, WO #, crew…') + tabRow('work-orders', WO_TABS, f, pool, woTab) + '</div>' +
    '<div>' + (list.length ? '<p class="m-sum" data-sum="wo">' + list.length + ' work order' + (list.length === 1 ? '' : 's') + '</p>' : '') +
    '<div class="m-list">' + (list.length ? list.map((j) => withDocQ(woRow(j), j, 'job')).join('') + noMatch() : empty('hammer', 'Nothing here', 'Work orders are made when a quote is approved.')) + '</div></div>';
  return { title: 'Work orders', body, tab: 'proj' };
}
// What the work order PDF prints: the desktop's _WO_PC_DEFAULTS (Co. Cost and Total start
// hidden — the work order is the installer's copy; the site contact's name and phone start off).
const WO_COLS: readonly Tab[] = [['styleColor', 'Description'], ['qty', 'Qty & unit'], ['price', 'Co. Cost'], ['total', 'Total']];
const WO_PC: Readonly<Record<'mat' | 'lab', Readonly<Record<string, boolean>>>> = {
  mat: { styleColor: true, qty: true, uom: true, price: false, total: false },
  lab: { styleColor: true, qty: true, uom: true, price: false, total: false, desc: true },
};
function woToggle(on: boolean, label: string, msg: string): string {
  return '<button type="button" class="m-pdfcol' + (on ? ' on' : '') + '" aria-pressed="' + on + '"' + toast(msg) + '>' + ic(on ? 'eye' : 'eye-off') + esc(label) + '</button>';
}
function woColsHtml(tbl: 'mat' | 'lab', title: string): string {
  const pc = WO_PC[tbl];
  return '<div class="m-pdfcols m-wo-cols" role="group" aria-label="' + esc(title) + ' columns on the work order PDF" data-wo-cols="' + tbl + '"><span>' + esc(title) + ' on the PDF</span><div>' +
    WO_COLS.map(([k, label]) => woToggle(pc[k] !== false, label, pc[k] !== false ? 'In the app this takes ' + label + ' off the work order PDF.' : 'In the app this puts ' + label + ' on the work order PDF.')).join('') +
    woToggle(false, 'Section total', 'In the app this adds the ' + title + ' total to the work order PDF.') + '</div></div>';
}
function woSiteColsHtml(): string {
  return '<div class="m-pdfcols m-wo-cols" role="group" aria-label="Site details on the work order PDF" data-wo-cols="site"><span>Site details on the PDF</span><div>' +
    woToggle(false, 'Contact name', 'In the app this puts the site contact’s name on the work order PDF.') +
    woToggle(false, 'Contact phone', 'In the app this puts the site contact’s phone number on the work order PDF.') + '</div></div>';
}
/** _woGroupInvoice: the work order's invoice (a split sheet uses its parent's). */
function woGroupInvoice(j: Row): Row | null {
  const invs = data().invoices;
  const own = invs.find((i) => i && i.jobId === j.id);
  if (own) return own;
  const p = j.parentJobId ? getJob(j.parentJobId) || j : j;
  if (!p || p.id === j.id) return null;
  return invs.find((i) => i && i.jobId === p.id) || null;
}
/** _woLineAreas: a line's Areas — its invoice twin's (the line's own, else its bundle's) unless set on the work order. */
export function woLineAreas(j: Row, r: Row, kind: 'mat' | 'lab'): string {
  if (!r) return '';
  let a = r.areas;
  if (!r.areasOwn) {
    const inv = woGroupInvoice(j);
    if (inv) {
      const nameOf = (x: Row) => String((kind === 'lab' ? x && x.name : x && (x.item || x.productName)) || '').trim().toLowerCase();
      const rows: Row[] = ((kind === 'lab' ? inv.labors : inv.materials) || []).filter((x: Row) => x && !x.isBundle);
      const nm = nameOf(r);
      const byLink = r.linkId ? rows.find((x) => x.linkId === r.linkId) : null;
      let twin: Row | null = byLink && nameOf(byLink) === nm ? byLink : null;
      if (!twin && nm) { const byName = rows.filter((x) => nameOf(x) === nm); twin = byName.length === 1 ? byName[0] : null; }
      if (twin) {
        const bundleAreas: Record<string, string> = {};
        (inv.materials || []).forEach((m: Row) => { if (m && m.isBundle && m.bundleId) { const v = String(m.areas == null ? '' : m.areas).trim(); if (v) bundleAreas[m.bundleId] = v; } });
        a = String(twin.areas == null ? '' : twin.areas).trim() || (twin.bundleId ? bundleAreas[twin.bundleId] || '' : '');
      }
    }
  }
  return lnAreasText(a);
}
/** A material or labor line of the install list, with the columns the work order PDF prints. */
function woLine(j: Row, r: Row, kind: 'm' | 'l'): string {
  const tbl = kind === 'm' ? 'mat' : 'lab', pc = WO_PC[tbl];
  const name = kind === 'm' ? cnInvName(r) || 'Material' : r.name || 'Labor';
  const desc = pc.styleColor === false ? '' : kind === 'm' ? [r.style, r.color].filter(Boolean).join(' · ') : r.description || '';
  const qty = kind === 'm' ? Number(r.quantity) || 0 : Number(r.quantity) || 1;
  const uom = kind === 'm' ? r.coverageUOM || r.costUOM || r.purchaseUOM || '' : r.uom || '';
  // Co. Cost and Total print only when switched on; they start off.
  const cc = Number(r.companyCost) || 0;
  const total = kind === 'm' ? Number(r.totalCost) || cc * (Number(r.quantity) || 0) : cc * (Number(r.quantity) || 1);
  const cost = [pc.price !== false ? 'Co. Cost ' + money(cc) : '', pc.total !== false ? 'Total ' + money(total) : ''].filter(Boolean).join(' · ');
  const shown = !r.hidden;
  return '<div class="m-li' + (r.hidden ? ' is-hidden' : '') + '"><span class="m-li-ic">' + ic(kind === 'm' ? 'box' : 'hammer') + '</span><span class="m-li-txt"><b>' + esc(name) + (r.hidden ? ' <em>hidden</em>' : '') + '</b>' +
    (desc ? '<small class="m-li-desc">' + esc(desc) + '</small>' : '') + areasSmall(woLineAreas(j, r, tbl)) + (cost ? '<small class="m-li-cost qb-private">' + esc(cost) + '</small>' : '') + '</span>' +
    (pc.qty !== false ? '<strong>' + esc(Math.round(qty * 100) / 100 + (uom ? ' ' + uom : '')) + '</strong>' : '') +
    '<button type="button" class="m-icbtn sm m-li-eye' + (shown ? ' on' : '') + '" aria-pressed="' + shown + '" aria-label="' + (shown ? 'On the PDF — tap to hide ' : 'Hidden from the PDF — tap to show ') + esc(name) + '"' +
    toast(shown ? 'In the app this leaves ' + name + ' off the work order PDF.' : 'In the app this puts ' + name + ' back on the work order PDF.') + '>' + ic(shown ? 'eye' : 'eye-off') + '</button></div>';
}
function woBlock(j: Row, kind: 'm' | 'l', rows: Row[]): string {
  if (!rows.length) return '';
  const title = kind === 'm' ? 'Materials' : 'Labor';
  const off = kind === 'l' && j.hideLabor ? '<div class="m-banner c-gray">' + ic('eye-off') + '<span>Labor is left off this work order’s PDF.</span></div>' : '';
  return woColsHtml(kind === 'm' ? 'mat' : 'lab', title) + off + '<div class="m-qsec"><div class="m-qsec-hd"><b>' + title + '</b><span>' + rows.length + '</span></div>' +
    rows.map((r) => woLine(j, r, kind)).join('') + '</div>';
}
/** Who a work order's Call / Text / Email reach: its installers (crew, then crew2), not the customer. */
function woInstallers(j: Row): Array<{ name: string; phone: string; email: string }> {
  return [j.crew, j.crew2].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).map((id) => {
    const c = data().contractors.find((x) => x && x.id === id);
    return { name: String((c && c.name) || id), phone: (c && String(c.phone || '').trim()) || '', email: (c && String(c.email || '').trim()) || '' };
  });
}
function woContactBar(j: Row, site: string): string {
  const crew = woInstallers(j);
  const withPhone = crew.filter((w) => w.phone), withEmail = crew.filter((w) => w.email);
  const btn = (on: boolean, icon: string, label: string, msg: string) => on
    ? '<button type="button" class="m-cbtn"' + toast(msg) + '>' + ic(icon) + '<span>' + label + '</span></button>'
    : '<span class="m-cbtn off" aria-disabled="true">' + ic(icon) + '<span>' + label + '</span></span>';
  // One installer: straight to them. Two: the app asks which.
  const one = (list: Array<{ name: string }>) => (list.length === 1 ? list[0].name : 'the installer you pick');
  const who = crew.length ? 'Installer · ' + crew.map((w) => w.name).join(' & ') : 'No installer assigned yet';
  return '<p class="m-cbar-for">' + ic('hammer') + '<span>' + esc(who) + '</span></p><div class="m-cbar">' +
    btn(withPhone.length > 0, 'phone', 'Call', 'In the app this calls ' + one(withPhone) + ' from your phone.') +
    btn(withPhone.length > 0, 'message-square', 'Text', 'In the app this texts ' + one(withPhone) + ' the job, from the shop line or your phone, with a link to the work order PDF.') +
    btn(withEmail.length > 0, 'mail', 'Email', 'In the app this emails ' + one(withEmail) + ' the job, with the work order PDF attached.') +
    btn(!!site, 'navigation', 'Directions', 'In the app this opens directions to ' + site + ' in your maps app.') + '</div>';
}
function woScreen(j: Row): Screen {
  const cu = j.customerId ? getCustomer(j.customerId) : null;
  const site = addr1(j.siteAddress, j.siteAddress2) || (cu ? addr1(cu.address, cu.address2) : '');
  const q = j.quoteId ? getQuote(j.quoteId) : null;
  const inv = woGroupInvoice(j);
  const lines = woBlock(j, 'm', (j.materials || []).filter((m: Row) => m && !m.isBundle)) + woBlock(j, 'l', (j.labors || []).filter(Boolean));
  const links = (q ? linkRowGo('file-text', 'Quote ' + q.number, quoteChip(q) + ' ' + esc(money(quoteTotal(q))), go('quote', q.id)) : '') +
    (inv ? linkRowGo('receipt', 'Invoice ' + inv.number, invChip(inv) + (invBalance(inv) > 0.005 ? ' <span class="m-due">' + esc(invDueText(inv)) + '</span>' : ''), go('invoice', inv.id)) : '');
  const repOf = (r: Row | null) => (r ? r.salesRep || repName(r.salesRepId) : '');
  const jd = plainNotes(j.jobDescription), won = plainNotes(j.workOrderNotes);
  const editToast = 'In the app this opens ' + (j.number || 'the work order') + ' to edit: install dates, installer, site and the install list.';
  const editAt = editTarget('job', j)?.attrs || toast(editToast);
  const body =
    '<div class="m-qhero m-qhero-txt"><small>' + esc(j.number || 'Work order') + (j.docName ? ' · ' + esc(j.docName) : '') + '</small>' +
    '<h1>' + esc(j.scheduledDate ? whenDay(j.scheduledDate) : 'Not scheduled') + '</h1>' + jobChip(j) + eyeHtml('job', j.id) +
    (cu ? '<button type="button" class="m-qclient"' + go('customer', cu.id) + '>' + avatar(cu.name, 'teal') + '<span><b>' + esc(cu.name) + '</b><small>' + esc(site || 'Customer') + '</small></span>' + ic('chevron-right') + '</button>' : '') + '</div>' +
    (jobLate(j) ? '<div class="m-banner c-red">' + ic('triangle-alert') + '<span>Scheduled ' + esc(whenDay(j.scheduledDate)) + ' and still not started.</span></div>' : '') +
    woContactBar(j, site) +
    '<div class="m-tools m-tools-3">' +
    '<button type="button"' + toast('In the app this opens the work order PDF, as the installer gets it.') + '>' + ic('eye') + '<span>Preview PDF</span></button>' +
    '<button type="button"' + toast('In the app this downloads the work order PDF.') + '>' + ic('file-down') + '<span>Download PDF</span></button>' +
    '<button type="button"' + editAt + '>' + ic('pencil') + '<span>Edit</span></button></div>' +
    '<div class="m-card m-kvs">' + kv('Status', jobStatusLabel(j.status)) + kv('Install date', j.scheduledDate ? installRange(String(j.scheduledDate).slice(0, 10), j.durationDays) : 'Not scheduled', { always: true }) +
    kv('Crew', crewName(j) || 'Not assigned', { always: true }) + kv('Site', site) + kv('Site contact', j.siteContact) + kv('Access details', j.accessDetails) +
    kv('Started', j.startedAt ? whenDay(j.startedAt) : '') + kv('Completed', j.completedAt ? whenDay(j.completedAt) : '') +
    kv('Sales rep', repOf(j) || repOf(inv) || repOf(q)) + kv('Created', j.createdAt ? whenDay(j.createdAt) : '') + '</div>' +
    woSiteColsHtml() +
    (lines ? section('Install list', lines) : '') +
    (jd ? section('Job notes', '<div class="m-card m-job-notes"><p class="m-sub m-internal">Internal · not on the work order PDF or anything sent to the installer</p><p class="m-pre">' + esc(jd) + '</p></div>') : '') +
    (won ? section('Work order notes', '<div class="m-card m-wo-notes"><p class="m-pre">' + esc(won) + '</p></div>') : '') +
    notesSection('work order', j) +
    (links ? section('Linked', '<div class="m-card m-list-plain">' + links + '</div>') : '') +
    fullAppLink('this work order');
  return {
    title: j.number || 'Work order', back: true, big: false, body, tab: 'proj',
    actions: '<button type="button" class="m-icbtn"' + editAt + ' aria-label="Edit work order">' + ic('pencil') + '</button>',
  };
}

// ---------------------------------------------------------------- invoices --
const INV_FILTERS: Readonly<Record<string, (i: Row) => boolean>> = {
  open: (i) => { const s = invStatus(i); return s === 'unpaid' || s === 'deposit'; },
  overdue: invLate,
  unpaid: (i) => invStatus(i) === 'unpaid',
  deposit: (i) => invStatus(i) === 'deposit',
  paid: (i) => invStatus(i) === 'paid',
  all: () => true,
};
const INV_TABS: readonly Tab[] = [['open', 'Open'], ['overdue', 'Overdue'], ['unpaid', 'Unpaid'], ['deposit', 'Deposit'], ['paid', 'Paid'], ['all', 'All']];
const invTab = (i: Row, k: string): boolean => (INV_FILTERS[k] || INV_FILTERS.open)(i);
function invListScreen(f: string): Screen {
  const pool = myInvoices();
  const list = pool.filter((i) => invTab(i, f));
  // Overdue: longest-waiting first. Otherwise newest first, as the desktop.
  if (f === 'overdue') list.sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')));
  else list.sort((a, b) => ((b.createdAt || '') + '_' + (b.id || '')).localeCompare((a.createdAt || '') + '_' + (a.id || '')));
  const total = list.reduce((s, i) => s + (i.status === 'void' ? 0 : Number(i.total) || 0), 0);
  // What is due NOW across the list (the payment terms), and what is owed in all.
  const due = list.reduce((s, i) => s + invBalance(i), 0);
  const dueNow = list.reduce((s, i) => { const d = invDue(i); return s + (d.split ? d.dueNow : invBalance(i)); }, 0);
  const sum = list.length ? '<p class="m-sum" data-sum="inv">' + list.length + ' invoice' + (list.length === 1 ? '' : 's') + ' · ' + money(total) +
    (due > 0.005 ? ' · <span class="m-due">' + money(dueNow) + ' due now</span>' + (Math.abs(due - dueNow) > 0.005 ? ' · ' + money(due) + ' owed' : '') : '') + '</p>' : '';
  const body = '<div class="m-sticky">' + searchBox('invoices', 'Name, phone, address, invoice #…') + tabRow('invoices', INV_TABS, f, pool, invTab) + '</div>' +
    '<div>' + sum + '<div class="m-list">' + (list.length ? list.map((i) => withDocQ(invRow(i), i, 'invoice')).join('') + noMatch()
      : empty('receipt', 'Nothing here', f === 'open' || f === 'overdue' ? 'No money is waiting on a customer right now.' : 'Invoices are made when a quote is approved.')) + '</div></div>';
  return { title: 'Invoices', body, tab: 'proj' };
}
/** _finalSentLabel: "Sent Dec 18 · 9:05 AM · Email" while the invoice is marked Final. */
function finalSentLabel(i: Row): string {
  if (!i.finalInvoice || !i.finalSentAt) return '';
  const d = new Date(i.finalSentAt);
  if (isNaN(d.getTime())) return '';
  const when = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: LA }) + ' · ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: LA }).replace(/\s/g, ' ');
  return 'Sent ' + when + (i.finalSentVia ? ' · ' + i.finalSentVia : '');
}
/** invActions: Send, then the tools row, then the Final / due now / card switches. */
function invActions(i: Row): string {
  if (invStatus(i) === 'void') return '';
  const cu = i.customerId ? getCustomer(i.customerId) : null;
  const greet = docGreet(i) || firstName(cu && cu.name);
  const n = i.number || 'the invoice';
  const send = '<button type="button" class="m-btn primary block"' + toast('In the app this sends ' + n + (greet ? ' to ' + greet : '') + ': by email, a text from the shop line, a text from your phone, or a shared link.') + '>' +
    ic('send') + (i.sentAt ? 'Resend' : 'Send') + (greet ? ' to ' + esc(greet) : '') + '</button>';
  const tools = '<div class="m-tools">' +
    '<button type="button"' + toast('In the app this opens the live invoice, as the customer sees it.') + '>' + ic('eye') + '<span>Customer view</span></button>' +
    '<button type="button"' + toast('In the app this downloads the invoice PDF.') + '>' + ic('file-down') + '<span>PDF</span></button>' +
    '<button type="button"' + toast('In the app this copies the live invoice link.') + '>' + ic('link') + '<span>Copy link</span></button>' +
    '<button type="button"' + (editTarget('invoice', i)?.attrs || toast('In the app this opens ' + n + ' to edit: lines, payment terms, due date and site.')) + '>' + ic('pencil') + '<span>Edit</span></button></div>';
  const sent = finalSentLabel(i);
  const fin = '<label class="m-card m-final"><input type="checkbox" name="final-invoice"' + (i.finalInvoice ? ' checked' : '') +
    toast(i.finalInvoice ? 'In the app this turns Final off: the customer is asked for what the terms call for now.' : 'In the app this marks it the final invoice: the customer is asked for the whole remaining balance.') + '>' +
    '<span><b>Final invoice</b><small>' + (i.finalInvoice ? 'On — the customer is asked for the whole remaining balance' : 'Off — the customer is asked for what the terms call for now') + '</small>' +
    (sent ? '<small class="m-final-sent">✓ ' + esc(sent) + '</small>' : '') + '</span></label>';
  const card = '<label class="m-card m-final"><input type="checkbox" name="card-payments"' + (i.cardPayOff ? '' : ' checked') +
    toast(i.cardPayOff ? 'In the app this turns card payments on: the customer can pay by card on the live invoice.' : 'In the app this turns card payments off: the live invoice asks the customer to contact you to pay.') + '>' +
    '<span><b>Card payments</b><small>' + (i.cardPayOff ? 'Off — the live invoice asks the customer to contact us to pay' : 'On — the customer can pay by card on the live invoice') + '</small></span></label>';
  // Due now, set by hand: only before Final, while money is owed.
  const dd = invDue(i);
  const dn = !i.finalInvoice && dd.bal > 0.005
    ? '<div class="m-card m-final m-dn" role="button" tabindex="0"' + toast('In the app this changes what ' + n + ' asks for now; the rest stays on the balance for the final invoice.') + '>' + ic('pencil') +
      '<span><b>Amount due now: ' + esc(money(dd.dueNow)) + '</b><small>' + (dd.adjust ? 'Set by hand — the terms ask ' + esc(money(dd.termsDueNow)) + '. Tap to change.' : 'Tap to change what this invoice asks for now') + '</small></span></div>'
    : '';
  return send + tools + fin + dn + card;
}
function invScreen(i: Row): Screen {
  const cu = i.customerId ? getCustomer(i.customerId) : null;
  const site = addr1(i.siteAddress, i.siteAddress2);
  const q = i.quoteId ? getQuote(i.quoteId) : null;
  const j = i.jobId ? getJob(i.jobId) : null;
  const paid = invPaid(i), bal = invBalance(i), s = invStatus(i), dn = invDue(i), late = invLate(i);
  // While the terms only call for part of the balance, the banner leads with what is due NOW and why.
  const banner = s === 'void' ? '<div class="m-banner c-gray">' + ic('circle-x') + '<span>This invoice is void.</span></div>'
    : s === 'paid' ? '<div class="m-banner c-green">' + ic('circle-check') + '<span>Paid in full.</span></div>'
    : dn.split && dn.dueNow <= 0.005 ? '<div class="m-banner c-gray">' + ic('wallet') + '<span><b>Nothing due now</b> · ' + esc(invDueNote(dn, i.paymentTerms)) + '</span></div>'
    : '<div class="m-banner ' + (late ? 'c-red' : 'c-amber') + '">' + ic(late ? 'triangle-alert' : 'wallet') + '<span><b>' + esc(money(dn.split ? dn.dueNow : bal)) + '</b> due' + (dn.split ? ' now' : '') +
      (i.dueDate ? (late ? ' — was due ' + esc(whenDay(invLateFrom(i))) :' by ' + esc(whenDay(i.dueDate))) : '') + (paid > 0.005 ? ' · ' + esc(money(paid)) + ' paid' : '') +
      (dn.split ? '<br><small>' + esc(invDueNote(dn, i.paymentTerms)) + '</small>' : '') + '</span></div>';
  // Lines: the builder's rows when the invoice has them; older invoices only carry lineItems.
  const hasRows = (i.materials || []).length || (i.labors || []).length;
  const secs: Row[] = Array.isArray(i.sections) && i.sections.length ? i.sections : [{ title: i.lineItemsHeader || 'Materials & Labor' }];
  const lines = hasRows ? secs.map((sec, k) => sectionHtml(i, sec || {}, k)).join('')
    : (i.lineItems || []).length ? '<div class="m-qsec">' + (i.lineItems as Row[]).map((li) =>
      '<div class="m-li"><span class="m-li-ic">' + ic('file-text') + '</span><span class="m-li-txt"><b>' + esc(li.desc || 'Item') + '</b><small>' + esc(Math.round((Number(li.qty) || 0) * 100) / 100 + ' × ' + money(li.rate)) + '</small></span><strong>' + money(li.amount) + '</strong></div>').join('') + '</div>'
    : '';
  const pays: Row[] = (i.payments || []).filter(Boolean).slice().sort((a: Row, b: Row) => String(b.date || '').localeCompare(String(a.date || '')));
  const payHtml = pays.length ? section('Payments', '<div class="m-card m-list-plain">' + pays.map((p) =>
    '<div class="m-ct"><span class="m-ct-txt"><b>' + esc(money(p.amount)) + '</b><small>' + esc([p.date ? whenDay(p.date) : '', p.method, p.note].filter(Boolean).join(' · ')) + '</small></span></div>').join('') + '</div>', { count: pays.length }) : '';
  const links = (q ? linkRowGo('file-text', 'Quote ' + q.number, quoteChip(q) + ' ' + esc(money(quoteTotal(q))), go('quote', q.id)) : '') +
    (j ? linkRowGo('hammer', 'Work order ' + j.number, jobChip(j) + ' ' + esc(woWhen(j)), go('work-order', j.id)) : '');
  const t = { subtotal: Number(i.subtotal) || 0, tax: Number(i.tax) || 0, total: Number(i.total) || 0 };
  const editToast = 'In the app this opens ' + (i.number || 'the invoice') + ' to edit: lines, payment terms, due date and site.';
  const body =
    '<div class="m-qhero"><small>' + esc(i.number || 'Invoice') + (i.docName ? ' · ' + esc(i.docName) : '') + '</small><h1>' + money(t.total) + '</h1>' + invChip(i) + eyeHtml('invoice', i.id) +
    (cu ? '<button type="button" class="m-qclient"' + go('customer', cu.id) + '>' + avatar(cu.name, 'teal') + '<span><b>' + esc(cu.name) + '</b><small>Customer' + (site ? ' · ' + esc(site) : '') + '</small></span>' + ic('chevron-right') + '</button>' : '') + '</div>' +
    banner + invActions(i) + lines +
    totalsHtml(t, i, '<div><span>Paid</span><b>' + money(paid) + '</b></div>' + (dn.split
      ? '<div><span>Balance</span><b>' + money(bal) + '</b></div><div class="bal"><span>Due now</span><b' + (dn.dueNow > 0.005 ? ' class="m-due"' : '') + '>' + money(dn.dueNow) + '</b></div>'
      : '<div class="bal"><span>Balance due</span><b' + (bal > 0.005 ? ' class="m-due"' : '') + '>' + money(bal) + '</b></div>')) +
    payHtml +
    '<div class="m-card m-kvs">' + kv('Created', i.createdAt ? whenDay(i.createdAt) : '') + kv('Due', i.dueDate ? whenDay(i.dueDate) : '') + kv('Payment terms', i.paymentTerms) +
    kv('Sales rep', i.salesRep || repName(i.salesRepId)) + kv('Site', site) + '</div>' +
    notesSection('invoice', i) +
    (links ? section('Linked', '<div class="m-card m-list-plain">' + links + '</div>') : '') +
    fullAppLink('this invoice');
  return {
    title: i.number || 'Invoice', back: true, big: false, body, tab: 'proj',
    actions: s !== 'void' ? '<button type="button" class="m-icbtn"' + (editTarget('invoice', i)?.attrs || toast(editToast)) + ' aria-label="Edit invoice">' + ic('pencil') + '</button>' : '',
  };
}

// ---------------------------------------------------------------- assembly --
/** Every Projects screen: each list once per filter, and every quote, work order and invoice. */
export function projectScreens(): ScreenGroup {
  const screens: Screens = {};
  for (const [k] of QUOTE_TABS) screens[listKey('quotes', k)] = quotesScreen(k);
  for (const [k] of WO_TABS) screens[listKey('work-orders', k)] = woListScreen(k);
  for (const [k] of INV_TABS) screens[listKey('invoices', k)] = invListScreen(k);
  for (const q of myQuotes()) screens['quote/' + q.id] = quoteScreen(q);
  for (const j of myJobs()) screens['work-order/' + j.id] = woScreen(j);
  for (const i of myInvoices()) screens['invoice/' + i.id] = invScreen(i);
  return { screens, sheets: {} };
}

/** The one line under each Projects menu choice (mobile.js projectHint): what is waiting there. */
export function projectHint(name: 'quotes' | 'work-orders' | 'invoices'): string {
  if (name === 'quotes') {
    let d = 0, s = 0;
    myQuotes().forEach((x) => { if (x.status === 'draft') d++; else if (x.status === 'sent' && !quoteExpired(x)) s++; });
    return [d ? d + ' draft' + (d === 1 ? '' : 's') : '', s ? s + ' sent' : ''].filter(Boolean).join(' · ') || 'Nothing open';
  }
  if (name === 'work-orders') {
    const open = myJobs().filter((x) => !jobDone(x)), late = open.filter(jobLate).length;
    return open.length ? open.length + ' open' + (late ? ' · ' + late + ' overdue' : '') : 'Nothing open';
  }
  // "due" = due NOW under each invoice's payment terms.
  const inv = myInvoices().filter((x) => invBalance(x) > 0.005);
  return inv.length ? inv.length + ' unpaid · ' + moneyShort(inv.reduce((s, x) => { const d = invDue(x); return s + (d.split ? d.dueNow : invBalance(x)); }, 0)) + ' due' : 'Nothing due';
}

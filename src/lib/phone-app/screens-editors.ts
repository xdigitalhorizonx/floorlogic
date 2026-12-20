// The three editors, as the app's Edit opens them: the quote builder (scrBuild) for QT-5981 and
// QT-330, the invoice editor (scrInvEdit) for IN-5981 and the work order editor (scrWoEdit) for
// WO-5981. Port of mobile.js 2f5ba24 (scrBuild, taxLine, repOptions, opt, notesField, scrInvEdit,
// crewOptions, woEndDate, woLineRow, scrWoEdit, M.editQuote's confirmSheet, M.totalsSheet, M.editLine,
// lineCost, areasField).
//
// Drawn as the app draws them, from the shop's saved records. Nothing here changes: every field
// is read-only, and a tap on one, a line, Save or Add says what it does in the app instead.
import {
  avatar, data, esc, getCustomer, getLead, go, ic, invPaid, jobStatusLabel, money,
  section, streetOf, systemSalesReps, toast, whenDay, type Row,
} from './html';
import {
  BUILD_QUOTES, EDIT_INVOICES, EDIT_WORK_ORDERS, areasSmall, cnInvName, lineName, lineQty, lineSheetKey, lineTotal, lineUom, matDesc, mqTotals,
  quoteBlocks, roField, sectionHtml, totalsHtml, woLineAreas, type LineX,
} from './screens-projects';
import { isRolled, rollQtyIsSqYd, rollWidthFor } from '../logic/roll';
import type { Screen, ScreenGroup, Sheet, Sheets } from './types';

const SAVE_NOTE = 'This sample keeps it as it is.';

function opt(v: string, label: string | null, sel: boolean): string {
  return '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + '>' + esc(label == null ? v : label) + '</option>';
}
/** A picker of the app's: it can be opened, but a choice goes back and says what it does there. */
function roSelect(name: string, msg: string, options: string, attrs = ''): string {
  return '<select name="' + name + '"' + attrs + ' data-ro-toast="' + esc(msg) + '">' + options + '</select>';
}
function repOptions(sel: unknown): string {
  return opt('', 'Unassigned', !sel) + systemSalesReps().map((r) => opt(String(r.id), String(r.name), r.id === sel)).join('');
}
function termOptions(cur: unknown): string {
  const terms: string[] = (data().settings && (data().settings as Row).systemPaymentTerms) || [];
  const c = String(cur || '');
  return opt('', 'None', !c) + terms.concat(c && terms.indexOf(c) < 0 ? [c] : []).map((x) => opt(x, x, x === c)).join('');
}
/** mobile.js taxLine. */
function taxLine(o: Row): string {
  if (o.taxExempt) return 'Tax exempt' + (o.taxExemptNumber ? ' · ' + esc(o.taxExemptNumber) : '');
  const r = Number(o.taxRate != null ? o.taxRate : 0.076) * 100;
  return 'Sales tax ' + r.toFixed(3).replace(/0+$/, '').replace(/\.$/, '') + '% · ' + esc(o.taxCounty || 'from the site address');
}
/** mobile.js notesHtml: the rich editor's HTML, or a plain note with its line breaks. */
function notesHtml(v: unknown): string {
  const s = String(v || '');
  return /<[a-z][^>]*>/i.test(s) ? s : esc(s).replace(/\n/g, '<br>');
}
/** mobile.js notesField: the rich-text notes box (bold, italic, underline, bullets). */
function notesField(v: unknown, o: { title?: string; sub?: string; placeholder?: string } = {}): string {
  const title = o.title || 'Job notes';
  const say = 'In the app you write ' + title.toLowerCase() + ' here, with bold, italics, underline and bullet lists.';
  const tb = (label: string, name: string) => '<button type="button" class="m-rt-btn" aria-label="' + name + '"' + toast(say) + '>' + label + '</button>';
  return section(title, (o.sub ? '<p class="m-sub m-notes-sub">' + esc(o.sub) + '</p>' : '') +
    '<div class="m-card m-notes"><div class="m-rt-bar">' + tb('<b>B</b>', 'Bold') + tb('<i>I</i>', 'Italic') + tb('<u>U</u>', 'Underline') + tb(ic('list'), 'Bullet list') + '</div>' +
    '<div class="m-rich" role="textbox" aria-multiline="true" aria-readonly="true" tabindex="0" aria-label="' + esc(title) + '" data-ph="' + esc(o.placeholder || 'Scope, prep, anything the crew should know') + '"' + toast(say) + '>' + notesHtml(v) + '</div></div>');
}
/** The footer's Total, which opens the totals sheet (M.totalsSheet). */
function totalBtn(sheetKey: string, total: number): string {
  return '<button type="button" class="m-bld-total" data-sheet="' + esc(sheetKey) + '"><small>Total</small><b>' + money(total) + '</b></button>';
}
function saveBtn(label: string, msg: string): string {
  return '<button type="button" class="m-btn primary"' + toast(msg) + '>' + ic('check') + esc(label) + '</button>';
}
const addrField = (id: string, v: unknown, msg: string) =>
  '<label class="m-field"><span>Address</span><div class="m-addr"><input id="' + id + '" name="site-address" autocomplete="off" value="' + esc(v || '') + '" placeholder="Job site address"' + roField(msg) + '><div class="addr-dd"></div></div></label>';
const field = (label: string, input: string) => '<label class="m-field"><span>' + label + '</span>' + input + '</label>';
const input = (name: string, v: unknown, msg: string, extra = '') => '<input name="' + name + '" value="' + esc(v == null ? '' : v) + '"' + extra + roField(msg) + '>';

// ------------------------------------------------------------ the builder --
/** mobile.js scrBuild, for a saved quote (an approved one as it opens once unlocked). */
function buildScreen(q: Row): Screen {
  const cu = q.customerId ? getCustomer(q.customerId) : null;
  const lead = !cu && q.leadId ? getLead(q.leadId) : null;
  const who = cu || lead;
  const t = mqTotals(q);
  const secs: Row[] = Array.isArray(q.sections) && q.sections.length ? q.sections : [{ title: 'Materials & Labor' }];
  const props: Row[] = (cu && cu.properties) || [];
  const lines = (q.materials || []).filter((m: Row) => m && !m.isBundle).length + (q.labors || []).length;
  // The cost of what the customer would pay for (required lines only) and the margin it leaves, to
  // the whole percent, as the app prints them under the totals.
  const margin = t.subtotal > 0 ? Math.round(((t.subtotal - t.cost) / t.subtotal) * 100) : null;
  const jd = String(q.jobDescription || '');
  const jdRich = /<(?!\/?(br|div|p)\b)[a-z][^>]*>/i.test(jd);
  const jdPlain = jd.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n{3,}/g, '\n\n').trim();
  const n = q.number || 'the quote';
  const body =
    (q.status === 'approved' ? '<div class="m-banner c-amber">' + ic('triangle-alert') + '<span>This quote is approved and unlocked. After you save, lock it again on the quote so the changes reach the work order.</span></div>' : '') +
    '<div class="m-card m-bld-who"><button type="button" class="m-qclient"' + toast('In the app this picks who the quote is for: any customer or lead.') + '>' + avatar(who ? who.name : '?', cu ? 'teal' : 'blue') +
    '<span><b>' + esc(who ? who.name : 'Pick a customer') + '</b><small>' + (cu ? 'Customer' : lead ? 'Lead' : 'Required') + ' · tap to change</small></span>' + ic('chevron-right') + '</button></div>' +
    section('Site', '<div class="m-card m-form">' +
      (props.length > 1 ? field('Site', roSelect('site', 'In the app this puts another of the customer’s sites on the quote.', opt('', 'Another address', !q.propertyId) + props.map((p) => opt(p.id, (p.label || 'Site') + ' — ' + streetOf(p.address), p.id === q.propertyId)).join(''), ' id="m-qb-site"')) : '') +
      addrField('m-qb-addr', q.siteAddress, 'In the app you type the job site here; the sales tax follows the address.') +
      '<div class="m-2col">' + field('Unit / suite', input('unit', q.siteAddress2, 'In the app you add the unit or suite here.')) + field('Site contact', input('site-contact', q.siteContact, 'In the app you set who to ask for on site here.')) + '</div>' +
      '<p class="m-taxline" id="m-taxline">' + ic('tag') + taxLine(q) + '</p></div>') +
    section('Details', '<div class="m-card m-form">' +
      field('Quote name <small>(optional)</small>', input('quote-name', q.docName, 'In the app you name the quote here.', ' id="m-qb-name" placeholder="e.g. Upstairs carpet"')) +
      '<div class="m-2col"><label class="m-field' + (!q.salesRepId && !q.salesRep ? ' m-need' : '') + '"><span>Sales rep *</span>' + roSelect('sales-rep', 'In the app this changes the sales rep on ' + n + '.', repOptions(q.salesRepId), ' id="m-qb-rep"') + '</label>' +
      field('Expires', '<input type="date" name="expires" value="' + esc(q.expirationDate || '') + '"' + roField('In the app you change when the quote expires here.') + '>') + '</div>' +
      field('Payment terms', roSelect('payment-terms', 'In the app this changes the payment terms on ' + n + '.', termOptions(q.paymentTerms))) + '</div>') +
    '<h2 class="m-sec-t m-sec-t-pad">Line items<span class="m-count">' + lines + '</span></h2>' +
    secs.map((s, i) => sectionHtml(q, s || {}, i, 'build')).join('') +
    '<button type="button" class="m-btn ghost block"' + toast('In the app this adds a section, or an option the customer can pick.') + '>' + ic('layers') + 'Add section / option</button>' +
    totalsHtml(t, q) +
    (margin != null ? '<p class="m-sub m-center qb-private">Cost ' + money(t.cost) + ' · Margin ' + margin + '%</p>' : '') +
    section('Job notes', '<div class="m-card">' + (jdRich
      ? '<p class="m-pre">' + esc(jdPlain) + '</p><p class="m-sub">' + ic('monitor') + 'These notes have formatting — edit them on the desktop so it is kept.</p>'
      : '<textarea class="m-ta" name="job-notes" rows="3" placeholder="Scope, prep, anything the crew and customer should know"' + roField('In the app you write the job notes here: the scope, prep, anything the crew and customer should know.') + '>' + esc(jdPlain) + '</textarea>') + '</div>');
  const footer = '<div class="m-bld-bar">' + totalBtn('totals/' + q.id, t.total) +
    saveBtn('Save', 'In the app Save keeps your changes to ' + n + '. ' + SAVE_NOTE) + '</div>';
  return { title: 'Edit ' + q.number, back: true, big: false, body, footer, noTabs: true, tab: '' };
}

// ---------------------------------------------------------------- invoice --
/** index.html _ibTotals over the invoice's rows (edRows first: a line's total is qty × price). */
function ibTotals(o: Row): { subtotal: number; tax: number; total: number } {
  const mat = (o.materials || []).reduce((s: number, m: Row) => s + (m && !m.isBundle ? (Number(m.retailPrice) || 0) * (Number(m.quantity) || 0) : 0), 0);
  const lab = (o.labors || []).reduce((s: number, l: Row) => s + (l ? (Number(l.retailPrice) || 0) * (Number(l.quantity) || 1) : 0), 0);
  const rate = o.taxExempt ? 0 : o.taxRate ?? 0.076;
  const subtotal = mat + lab, tax = Math.round(mat * rate * 100) / 100;
  return { subtotal, tax, total: Math.round((subtotal + tax) * 100) / 100 };
}
/** mobile.js scrInvEdit. */
function invEditScreen(inv: Row): Screen {
  const cu = inv.customerId ? getCustomer(inv.customerId) : null;
  const t = ibTotals(inv);
  const paid = invPaid(inv), bal = Math.max(0, Math.round((t.total - paid) * 100) / 100);
  const secs: Row[] = Array.isArray(inv.sections) && inv.sections.length ? inv.sections : [{ title: inv.lineItemsHeader || 'Materials & Labor' }];
  const lines = (inv.materials || []).filter((m: Row) => m && !m.isBundle).length + (inv.labors || []).length;
  const n = inv.number || 'the invoice';
  const body =
    (cu ? '<div class="m-card m-bld-who"><div class="m-qclient">' + avatar(cu.name, 'teal') + '<span><b>' + esc(cu.name) + '</b><small>Customer</small></span></div></div>' : '') +
    section('Site', '<div class="m-card m-form">' +
      addrField('m-ie-addr', inv.siteAddress, 'In the app you type the job site here; the sales tax follows the address.') +
      '<div class="m-2col">' + field('Unit / suite', input('unit', inv.siteAddress2, 'In the app you add the unit or suite here.')) + field('Site contact', input('site-contact', inv.siteContact, 'In the app you set who to ask for on site here.')) + '</div>' +
      '<p class="m-taxline">' + ic('tag') + taxLine(inv) + '</p></div>') +
    section('Details', '<div class="m-card m-form">' +
      field('Invoice name <small>(optional)</small>', input('invoice-name', inv.docName, 'In the app you name the invoice here; the quote and work order take the name too.', ' placeholder="e.g. Upstairs carpet"')) +
      field('Sales rep', roSelect('sales-rep', 'In the app this changes the sales rep on ' + n + ', and on its quote and work order.', repOptions(inv.salesRepId))) +
      '<div class="m-2col">' + field('Due date', '<input type="date" name="due-date" value="' + esc(String(inv.dueDate || '').slice(0, 10)) + '"' + roField('In the app you change when the invoice is due here.') + '>') +
      field('Payment terms', roSelect('payment-terms', 'In the app this changes the payment terms on ' + n + '.', termOptions(inv.paymentTerms))) + '</div></div>') +
    '<h2 class="m-sec-t m-sec-t-pad">Line items<span class="m-count">' + lines + '</span></h2>' +
    secs.map((s, i) => sectionHtml(inv, s || {}, i, 'inv')).join('') +
    '<button type="button" class="m-btn ghost block"' + toast('In the app this adds a section to the invoice.') + '>' + ic('layers') + 'Add section</button>' +
    totalsHtml(t, inv, '<div><span>Paid</span><b>' + money(paid) + '</b></div><div class="bal"><span>Balance</span><b' + (bal > 0.005 ? ' class="m-due"' : '') + '>' + money(bal) + '</b></div>') +
    notesField(inv.jobDescription);
  const footer = '<div class="m-bld-bar">' + totalBtn('totals/' + inv.id, t.total) +
    saveBtn('Save', 'In the app Save keeps your changes as a new version of ' + n + '. ' + SAVE_NOTE) + '</div>';
  return { title: 'Edit ' + n, back: true, big: false, body, footer, noTabs: true, tab: '' };
}

// ------------------------------------------------------------- work order --
/** mobile.js crewOptions: the installers (by role, type or trade), else everyone active. */
function crewOptions(sel: unknown): string {
  const cs = data().contractors.filter((c) => c && c.active !== false);
  const inst = cs.filter((c) => /install/i.test([c.role, c.type, c.trade].join(' ')));
  let list = inst.length ? inst : cs;
  if (sel && !list.some((c) => c.id === sel)) { const cur = cs.find((c) => c.id === sel); if (cur) list = list.concat([cur]); }
  return opt('', 'Not assigned', !sel) + list.map((c) => opt(String(c.id), String(c.name), c.id === sel)).join('');
}
function woEndDate(j: Row): string {
  const d = Math.max(1, Number(j.durationDays) || 1);
  if (!j.scheduledDate) return '';
  const e = new Date(String(j.scheduledDate).slice(0, 10) + 'T12:00:00Z');
  e.setUTCDate(e.getUTCDate() + d - 1);
  return e.toISOString().slice(0, 10);
}
/** mobile.js woLineRow. */
function woLineRow(j: Row, t: 'm' | 'l', i: number, r: Row): string {
  const x: LineX = { t, i, r };
  const name = t === 'm' ? cnInvName(r) || 'Material' : lineName(x);
  const desc = t === 'm' ? matDesc(r) : r.description;
  return '<button type="button" class="m-li' + (r.hidden ? ' is-hidden' : '') + '"' + toast('In the app this opens ' + name + ' on the install list: name, description, areas and quantity.') + '><span class="m-li-ic">' + ic(t === 'm' ? 'box' : 'hammer') + '</span><span class="m-li-txt"><b>' + esc(name) + (r.hidden ? ' <em>hidden</em>' : '') + '</b>' +
    (desc ? '<small class="m-li-desc">' + esc(desc) + '</small>' : '') +
    (t === 'm' && r.customName ? '<small class="m-li-desc m-cn-note">Customer sees “' + esc(r.customName) + '”</small>' : '') + areasSmall(woLineAreas(j, r, t === 'm' ? 'mat' : 'lab')) +
    '<small>' + esc(Math.round(lineQty(x) * 100) / 100 + (lineUom(x) ? ' ' + lineUom(x) : '')) + '</small></span>' + ic('chevron-right') + '</button>';
}
/** mobile.js scrWoEdit. */
function woEditScreen(j: Row): Screen {
  const cu = j.customerId ? getCustomer(j.customerId) : null;
  const n = j.number || 'the work order';
  const mats = (j.materials || []).map((m: Row, i: number) => (m && !m.isBundle ? woLineRow(j, 'm', i, m) : '')).join('');
  const labs = (j.labors || []).map((l: Row, i: number) => (l ? woLineRow(j, 'l', i, l) : '')).join('');
  const days = Math.max(1, Number(j.durationDays) || 1);
  const body =
    (cu ? '<div class="m-card m-bld-who"><div class="m-qclient">' + avatar(cu.name, 'teal') + '<span><b>' + esc(cu.name) + '</b><small>Customer · ' + esc(j.number || '') + '</small></span></div></div>' : '') +
    section('Install', '<div class="m-card m-form">' +
      '<div class="m-2col">' + field('Install date', '<input type="date" id="m-we-start" name="install-date" value="' + esc(String(j.scheduledDate || '').slice(0, 10)) + '"' + roField('In the app you pick the install date here; the work order goes on the calendar.') + '>') +
      field('Last day', '<input type="date" id="m-we-end" name="last-day" value="' + esc(woEndDate(j)) + '"' + (j.scheduledDate ? roField('In the app you set the install’s last day here.') : ' disabled') + '>') + '</div>' +
      field('Installer', roSelect('installer', 'In the app this puts an installer on ' + n + '.', crewOptions(j.crew || ''))) +
      '<p class="m-sub">' + esc(jobStatusLabel(j.status)) + (j.scheduledDate ? ' · ' + days + ' day' + (days === 1 ? '' : 's') : '') + '</p></div>') +
    section('Site', '<div class="m-card m-form">' +
      field('Address', input('site-address', j.siteAddress, 'In the app you change the job site here.', ' placeholder="Job site address"')) +
      '<div class="m-2col">' + field('Unit / suite', input('unit', j.siteAddress2, 'In the app you add the unit or suite here.')) + field('Site contact', input('site-contact', j.siteContact, 'In the app you set who to ask for on site here.')) + '</div>' +
      field('Access details', '<textarea name="access-details" rows="2" placeholder="Gate code, parking, pets…"' + roField('In the app you write how the crew gets in here: gate code, parking, pets.') + '>' + esc(j.accessDetails || '') + '</textarea>') + '</div>') +
    section('Details', '<div class="m-card m-form">' + field('Work order name <small>(optional)</small>', input('work-order-name', j.docName, 'In the app you name the work order here.', ' placeholder="e.g. Unit 4B refresh"')) + '</div>') +
    section('Install list', '<div class="m-qsec"><div class="m-qsec-hd"><b>Materials</b><span>' + (j.materials || []).filter((m: Row) => m && !m.isBundle).length + '</span></div>' + (mats || '<p class="m-sub m-pad">No materials.</p>') +
      '<div class="m-add-row"><button type="button" class="m-add-line"' + toast('In the app this adds a material to the install list.') + '>' + ic('plus') + 'Add material</button></div></div>' +
      '<div class="m-qsec"><div class="m-qsec-hd"><b>Labor</b><span>' + (j.labors || []).filter(Boolean).length + '</span></div>' + (labs || '<p class="m-sub m-pad">No labor.</p>') +
      '<div class="m-add-row"><button type="button" class="m-add-line"' + toast('In the app this adds labor to the install list.') + '>' + ic('plus') + 'Add labor</button></div></div>') +
    notesField(j.jobDescription, { sub: 'Internal. The scope, carried over from the quote. Not on the work order PDF or anything sent to the installer.' }) +
    notesField(j.workOrderNotes, { title: 'Work order notes', sub: 'For the crew. On the work order PDF, never on the quote or invoice.', placeholder: 'What to check first, prep, who to call on site…' });
  const footer = '<div class="m-bld-bar"><span class="m-bld-total"><small>' + esc(j.number || '') + '</small><b>' + esc(j.scheduledDate ? whenDay(j.scheduledDate) : 'Not scheduled') + '</b></span>' +
    saveBtn('Save', 'In the app Save keeps your changes to ' + n + ' as a new version. ' + SAVE_NOTE) + '</div>';
  return { title: 'Edit ' + n, back: true, big: false, body, footer, noTabs: true, tab: '' };
}

// ------------------------------------------------------------------ a line --
/** mobile.js lineCost: what the line costs the shop, and the margin its price leaves. */
export function lineCost(x: LineX): string {
  const c = lineQty(x) * (Number(x.r.companyCost) || 0), p = lineTotal(x);
  if (!c) return '';
  return 'Cost ' + money(c) + ' · Margin ' + (p > 0 ? Math.round(((p - c) / p) * 100) + '%' : '—');
}
/** mobile.js areasField. */
function areasField(v: unknown, note: string): string {
  return '<label class="m-field"><span>Areas <small>(optional)</small></span><input name="areas" value="' + esc(v) + '" placeholder="e.g. stairs, loft, 3 bedrooms" autocomplete="off"' +
    roField('In the app you set where this line’s work is here.') + '></label>' + (note ? '<p class="m-sub m-areas-note">' + esc(note) + '</p>' : '');
}
const numField = (label: string, name: string, v: unknown, msg: string): string =>
  field(label, '<input name="' + name + '" type="number" inputmode="decimal" min="0" step="any" value="' + esc(v) + '"' + roField(msg) + '>');
/** M.editLine: the sheet a line of the quote builder or the invoice editor opens, with the line as
 *  saved, its total and what it costs the shop (lineCost). Done closes it; nothing changes. */
function lineSheet(o: Row, x: LineX, what: string): Sheet {
  const r = x.r, t = x.t, d = data();
  const name = lineName(x), n = o.number || what;
  // A line renamed for the customer gets a note naming its inventory item (_cnInvLabel); no line in
  // the sample's editors is renamed, so the sheet does not draw one.
  if (t === 'm' && r.customName) throw new Error('phone app: no customer-name note for ' + name);
  // Rolled SqYd lines (carpet) get length + width fields; the width shown is the line's, its
  // product's, or 12' assumed (_rollWidthFor).
  const rw = t === 'm' && isRolled(r) && rollQtyIsSqYd(r) ? rollWidthFor(r, { inventory: d.inventory, productList: d.productList }) : { w: 0, src: '' };
  const rolled = rw.w > 0;
  const rwFt = rolled ? Math.floor(rw.w) : '', rwIn = rolled ? Math.round((rw.w - Math.floor(rw.w)) * 12 * 100) / 100 : '';
  const cov = t === 'm' ? Number(r.coveragePerUOM) || 0 : 0;
  const uom = lineUom(x);
  const bundles = (o.materials || []).filter((m: Row) => m && m.isBundle && (m._section || 0) === (r._section || 0));
  const len = 'In the app you type the length off the roll here; the SqYd fills in.';
  const wide = 'In the app you change the roll width here; the SqYd stays and the length is worked out again.';
  const body = '<div class="m-form m-line-form">' +
    field('Name', input('name', name, 'In the app you rename the line here.')) +
    field('Description', '<textarea name="desc" rows="2"' + (t === 'm' ? ' placeholder="Style / color"' : '') +
      roField(t === 'm' ? 'In the app you change the style and color here.' : 'In the app you change the line’s description here.') + '>' + esc(t === 'm' ? matDesc(r) : r.description || '') + '</textarea>') +
    areasField(r.areas == null ? '' : r.areas, r.bundleId ? 'Where this line\'s work is. Its own Areas win over the bundle\'s.' : 'Where this line\'s work is. Printed under the line on the customer copy.') +
    (rolled ? '<div class="m-2col">' + numField('Length (ft)', 'length-ft', r.lengthFt, len) + numField('+ inches', 'length-in', r.lengthIn, len) + '</div>' +
      '<div class="m-2col">' + numField('Roll width (ft)', 'width-ft', rwFt, wide) + numField('+ inches', 'width-in', rwIn ? rwIn : '', wide) + '</div>' +
      '<p class="m-sub" id="m-rw-note">' + (rw.src === 'default' ? 'No roll width on this product — ' + esc(rwFt) + "' assumed. " : '') + 'Type SqYd or a length — the other fills in.</p>' : '') +
    '<div class="m-2col">' + numField('Quantity' + (uom ? ' (' + esc(uom) + ')' : ''), 'qty', r.quantity,
      rolled ? 'In the app you type the SqYd here; the length fills in.' : cov > 1 ? 'In the app you change the quantity here; it rounds up to full cartons.' : 'In the app you change the quantity here; the line total follows.') +
    numField('Price' + (uom ? ' / ' + esc(uom) : ''), 'price', r.retailPrice == null ? '' : Math.round(Number(r.retailPrice) * 10000) / 10000, 'In the app you change the price here; the line total follows.') + '</div>' +
    (cov > 1 ? '<p class="m-sub">Rounds up to full cartons of ' + esc(cov) + (uom ? ' ' + esc(uom) : '') + '.</p>' : '') +
    (r.customPriceApplied ? '<p class="m-sub">' + ic('tag') + 'Customer price applied.</p>' : '') +
    '<div class="m-line-total"><span>Line total</span><b id="m-lt">' + money(lineTotal(x)) + '</b></div>' +
    '<p class="m-sub qb-private" id="m-lc">' + lineCost(x) + '</p>' +
    (bundles.length ? field('Bundle', roSelect('bundle', 'In the app this puts the line in another bundle, or takes it out of one.',
      opt('', 'Not in a bundle', !r.bundleId) + bundles.map((b: Row) => opt(String(b.bundleId), b.item || 'Bundle', b.bundleId === r.bundleId)).join(''))) : '') +
    '<label class="m-check"><input type="checkbox" name="hidden"' + (r.hidden ? ' checked' : '') +
      toast(r.hidden ? 'In the app this shows the line on the customer copy again.' : 'In the app this hides the line on the customer copy.') + '><span>Hide this line on the customer copy</span></label>' +
    '<div class="m-btnrow"><button type="button" class="m-btn ghost danger"' + toast('In the app this removes ' + name + ' from ' + n + '.') + '>' + ic('trash-2') + 'Remove</button>' +
      '<button type="button" class="m-btn primary" data-close>' + ic('check') + 'Done</button></div></div>';
  return { title: t === 'm' ? 'Material' : 'Labor', body };
}
/** Every line an editor draws (sectionHtml over its sections), with the sheet it opens. */
function lineSheets(o: Row, what: string, sheets: Sheets): void {
  const n = Array.isArray(o.sections) && o.sections.length ? o.sections.length : 1;
  for (let s = 0; s < n; s++) {
    for (const b of quoteBlocks(o, s)) for (const x of b.bundle ? b.kids : [b.loose as LineX]) sheets[lineSheetKey(o.id, x)] = lineSheet(o, x, what);
  }
}

// ---------------------------------------------------------------- entries --
/** M.editQuote's question for a locked quote, as a sheet (confirmSheet). */
function unlockSheet(q: Row): { title: string; body: string } {
  return {
    title: q.number + ' is locked',
    body: '<p class="m-confirm-t">The work order and invoice were made from these lines. Unlock it to edit. When you lock it again, your saved changes go to the work order as a change order to review.</p>' +
      '<div class="m-btnrow"><button type="button" class="m-btn ghost" data-close>Cancel</button><button type="button" class="m-btn primary"' + go('build', q.id) +
      toast('In the app this unlocks ' + q.number + ' and opens it here. This sample keeps it locked: what you see is the builder as it opens.') + '>Unlock and edit</button></div>',
  };
}

export function editorScreens(): ScreenGroup {
  const screens: Record<string, Screen> = {};
  const sheets: Sheets = {};
  const d = data();
  for (const num of BUILD_QUOTES) {
    const q = d.quotes.find((x) => x && x.number === num);
    if (!q) continue;
    screens['build/' + q.id] = buildScreen(q);
    sheets['totals/' + q.id] = { title: 'Totals', body: totalsHtml(mqTotals(q), q) };
    if (q.status === 'approved' && !q.editUnlocked) sheets['unlock/' + q.id] = unlockSheet(q);
    lineSheets(q, 'the quote', sheets);
  }
  for (const num of EDIT_INVOICES) {
    const i = d.invoices.find((x) => x && x.number === num);
    if (!i) continue;
    screens['inv-edit/' + i.id] = invEditScreen(i);
    sheets['totals/' + i.id] = { title: 'Totals', body: totalsHtml(ibTotals(i), i) };
    lineSheets(i, 'the invoice', sheets);
  }
  for (const num of EDIT_WORK_ORDERS) {
    const j = d.jobs.find((x) => x && x.number === num);
    if (j) screens['wo-edit/' + j.id] = woEditScreen(j);
  }
  return { screens, sheets };
}

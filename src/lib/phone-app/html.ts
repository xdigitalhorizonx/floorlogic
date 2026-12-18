// Building blocks of the phone app on the home page: a port of the app's /mobile screens
// (mobile.js at 2f5ba24) that draws the same markup at BUILD time from the sample shop.
//
// Same classes, same wording, same order as the app. What differs, on purpose:
// - nothing calls, texts, emails, opens a map or saves: those controls carry `data-toast`,
//   a one-line note of what the control does in the app (the island shows it);
// - taps between screens carry `data-go="screen/id"` instead of the app's onclick;
// - icons are <use> references to one sprite, drawn from the app's own icon paths.
import { DEMO_TODAY } from '../../data/sample-data';
import { phoneWorld, type Row } from '../../data/phone-app/world';
import { QT5981_MOMENTS } from '../../data/phone-app/qt5981';
import { ICONS } from './icons';

export type { Row };

/** Demo today. The app reads the device clock; the site's phone lives on the demo day. */
export const TODAY: string = DEMO_TODAY;
/** The phone's one clock: 12:23 PM in Carson City on demo today (chain.times.phoneClock). Every
 *  "43m ago", "due in 2h" and "overdue" on the phone is counted from it. */
export const NOW_MS: number = Date.parse(QT5981_MOMENTS.phoneClock);

export const data = () => phoneWorld().data;

// ------------------------------------------------------------------ text --
export function esc(s: unknown): string {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}
const MONEY = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** The app's fmt$. */
export function money(n: unknown): string {
  return '$' + MONEY.format(Number(n || 0));
}
export function moneyShort(v: unknown): string {
  const n = Number(v) || 0;
  if (Math.abs(n) >= 1e6) return '$' + Math.round(n / 1e5) / 10 + 'M';
  if (Math.abs(n) >= 1e5) return '$' + Math.round(n / 1e3) + 'k';
  return '$' + Math.round(n).toLocaleString('en-US');
}

// ----------------------------------------------------------------- dates --
export function localISO(): string {
  return TODAY;
}
export function dayNum(s: unknown): number | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
  if (!m) {
    const d = new Date(String(s));
    if (isNaN(d.getTime())) return null;
    return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
  }
  return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5);
}
export function todayNum(): number {
  return dayNum(TODAY) as number;
}
export function daysSince(s: unknown): number | null {
  const n = dayNum(s);
  return n == null ? null : todayNum() - n;
}
export function ago(s: unknown): string {
  const d = daysSince(s);
  if (d == null) return '';
  if (d <= 0) return 'today';
  if (d === 1) return '1d';
  if (d < 14) return d + 'd';
  if (d < 60) return Math.round(d / 7) + 'w';
  return Math.round(d / 30) + 'mo';
}
export function whenDay(s: unknown): string {
  const n = dayNum(s);
  if (n == null) return '';
  const diff = n - todayNum();
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  const opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' };
  if (Math.abs(diff) > 180) opts.year = 'numeric';
  return new Date(n * 864e5).toLocaleDateString('en-US', opts);
}
/** index.html fmtDate: "Dec 17, 2026". */
export function fmtDate(s: unknown): string {
  const n = dayNum(s);
  if (n == null) return '';
  return new Date(n * 864e5).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
/** index.html _clockTime: "9:30 am" → "09:30". */
export function clockTime(v: unknown): string {
  const s = String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return '';
  if (s === 'noon') return '12:00';
  let m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s);
  if (m) { const h = +m[1], mi = +m[2]; return h <= 23 && mi <= 59 ? String(h).padStart(2, '0') + ':' + m[2] : ''; }
  m = /^(\d{1,2})(?:[:.](\d{2}))? ?([ap])\.? ?m?\.?$/.exec(s);
  if (m) {
    let h = +m[1];
    const mi = m[2] == null ? 0 : +m[2];
    if (h < 1 || h > 12 || mi > 59) return '';
    if (m[3] === 'p' && h < 12) h += 12;
    if (m[3] === 'a' && h === 12) h = 0;
    return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
  }
  return '';
}

// ----------------------------------------------------------------- names --
export function initials(name: unknown): string {
  const p = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '?';
  return ((p[0][0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
}
export function firstName(name: unknown): string {
  return String(name || '').trim().split(/[\s@]+/)[0] || '';
}
export function cityOf(a: unknown): string {
  const p = String(a || '').split(',').map((x) => x.trim()).filter(Boolean);
  return p.length >= 2 ? p[p.length - 2] : '';
}
export function streetOf(a: unknown): string {
  return String(a || '').split(',')[0].trim();
}

// ----------------------------------------------------------------- icons --
const usedIcons = new Set<string>();
/** The app's ic(): an icon, drawn from the shared sprite. */
export function ic(name: string, cls?: string): string {
  if (!ICONS[name]) throw new Error('phone app: no icon named ' + name);
  usedIcons.add(name);
  return '<svg class="m-ic' + (cls ? ' ' + cls : '') + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="#pa-i-' + name + '"></use></svg>';
}
/** One hidden <svg> holding every icon the rendered screens used. */
export function iconSprite(): string {
  const names = [...usedIcons].sort();
  return '<svg class="pa-sprite" width="0" height="0" aria-hidden="true" focusable="false">' +
    names.map((n) => '<symbol id="pa-i-' + n + '" viewBox="0 0 24 24">' + ICONS[n] + '</symbol>').join('') + '</svg>';
}

// ------------------------------------------------------------- behaviour --
/** Open another screen: route "name" or "name/id". */
export function go(name: string, id?: string): string {
  return ' data-go="' + esc(id ? name + '/' + id : name) + '"';
}
/** A control the site does not carry out: the toast says what it does in the app. */
export function toast(msg: string): string {
  return ' data-toast="' + esc(msg) + '"';
}
// ---------------------------------------------------------------- search --
// The app's one search (index.html _searchHit): every word typed must be in some field of the
// record, abbreviations spelled out ("st" finds "Street"), and digits typed alone find a phone
// however it was written. Each field is stored here already cleaned and normalized
// (_gsCleanText, _gsNorm), fields split by "|"; a phone also as "#" + its digits.
export const GS_ABBR: Readonly<Record<string, string>> = { st: 'street', str: 'street', ave: 'avenue', av: 'avenue', rd: 'road', roa: 'road', dr: 'drive', drv: 'drive', dri: 'drive', ln: 'lane', lan: 'lane', ct: 'court', crt: 'court', cir: 'circle', circ: 'circle', blvd: 'boulevard', blv: 'boulevard', boul: 'boulevard', pkwy: 'parkway', pky: 'parkway', hwy: 'highway', pl: 'place', pla: 'place', ter: 'terrace', terr: 'terrace', trl: 'trail', sq: 'square', wy: 'way', n: 'north', s: 'south', e: 'east', w: 'west', ne: 'northeast', nw: 'northwest', se: 'southeast', sw: 'southwest', apt: 'unit', ste: 'unit', suite: 'unit', bldg: 'building', fl: 'floor', rm: 'room' };
function gsClean(v: unknown): string {
  const raw = String(v);
  return /[<&]/.test(raw)
    ? raw.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim()
    : raw.replace(/\s+/g, ' ').trim();
}
function gsNorm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).map((t) => GS_ABBR[t] || t).join(' ');
}
/** What the search box finds a row by: each value is one field of the app's search pairs. */
export function qAttr(...parts: unknown[]): string {
  const out = new Set<string>();
  for (const p of parts) {
    if (p == null || p === '') continue;
    const clean = gsClean(p);
    if (!clean) continue;
    const n = gsNorm(clean);
    if (n) out.add(n);
    const d = clean.replace(/\D/g, '');
    if (d.length >= 7 && /^[\d\s().+-]+$/.test(clean)) out.add('#' + d);
  }
  return ' data-q="' + esc([...out].join('|')) + '"';
}
/** Products (stock, purchase orders) are found the quote builder's way (index.html _qbQueryHit):
 *  every word typed is in the fields' text, or typed solid where the code has spaces or dashes. */
export function pqAttr(...fields: unknown[]): string {
  return ' data-pq="' + esc(fields.filter((f) => f != null && f !== '').map(String).join('\n').toLowerCase()) + '"';
}
/** index.html _addrOneLine: the street line and its unit / suite on one line. */
export function addr1(a1: unknown, a2: unknown): string {
  const l1 = String(a1 == null ? '' : a1).trim(), l2 = String(a2 == null ? '' : a2).trim();
  if (!l2) return l1;
  if (!l1) return l2;
  const i = l1.indexOf(',');
  return i < 0 ? l1 + ', ' + l2 : l1.slice(0, i) + ', ' + l2 + l1.slice(i);
}
/** _clientSearchPairs(c, ''): a lead's or customer's own name, phones, emails, address, contacts and sites. */
function clientFields(c: Row): unknown[] {
  const out: unknown[] = [c.name, c.phone, c.email, c.altPhone, c.altEmail, addr1(c.address, c.address2)];
  (Array.isArray(c.contacts) ? c.contacts : []).forEach((ct: Row) => { if (ct) out.push([ct.name, ct.title].filter(Boolean).join(', '), ct.phone, ct.email); });
  (Array.isArray(c.properties) ? c.properties : []).forEach((p: Row) => { if (p) out.push([p.label, addr1(p.address, p.address2)].filter(Boolean).join(' — ')); });
  return out;
}
const noteTexts = (notes: unknown): unknown[] => (Array.isArray(notes) ? notes : []).map((n) => (n && typeof n === 'object' ? (n as Row).text : n));
/** data.systemSalesReps as the app fills it when it loads (index.html, the end of its data load):
 *  always _deriveSalesReps(d.contractors), the active people whose role is a sales rep, sorted by
 *  name. The Settings list (app_settings.system_sales_reps) is read first but replaced by this.
 *  One list for the calendar's "Mine", the bell, the rep pickers and search. */
export function systemSalesReps(): Row[] {
  return data().contractors
    .filter((t) => t && t.active !== false && /sales\s*rep|sales\s*person|^sales$|salesperson/.test(String(t.role || '').toLowerCase().trim()))
    .map((t) => ({ id: t.id, name: t.name || t.email || 'Sales Rep', email: t.email || '', phone: t.phone || '', commissionRate: t.commissionRate != null ? t.commissionRate : null, userId: t.userId || '' }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}
/** _salesRepName: the rep on the shop's reps list, by id. */
function salesRepListName(id: unknown): string {
  const r = id ? systemSalesReps().find((x: Row) => x && x.id === id) : null;
  return r ? String(r.name || '') : '';
}
/** _leadSearchPairs. */
export function leadQ(l: Row): string {
  const ref = l.referredByCustomerId ? getCustomer(l.referredByCustomerId) : null;
  return qAttr(...clientFields(l), l.number, l.projectType, l.source, ref ? ref.name : '', l.type, l.sqFt, l.taxExemptNumber, salesRepListName(l.salesRepId), ...noteTexts(l.notes));
}
/** _customerSearchPairs. */
export function customerQ(cu: Row): string {
  return qAttr(...clientFields(cu), cu.type, cu.source, cu.taxExemptNumber, salesRepListName(cu.salesRepId), ...noteTexts(cu.notes));
}
/** A row's numbers for its list's summary line, so a search can add up what it found (island). */
export function sAttr(...n: number[]): string {
  return ' data-s="' + n.map((x) => Math.round(x * 100) / 100).join(',') + '"';
}
/** Calls, as the app's tel: links (the app also offers Dialpad when the shop has it). */
export function callToast(name: unknown, which = ''): string {
  return toast('In the app this calls ' + (String(name || '').trim() || 'them') + (which ? ' on the ' + which : '') + ' from your phone, or through Dialpad.');
}

// ------------------------------------------------------- building blocks --
export function avatar(name: unknown, color?: string): string {
  return '<span class="m-av c-' + (color || 'blue') + '" aria-hidden="true">' + esc(initials(name)) + '</span>';
}
export function section(title: string, body: string, opts: { cls?: string; count?: number | null; more?: string } = {}): string {
  if (!body) return '';
  return '<section class="m-sec' + (opts.cls ? ' ' + opts.cls : '') + '">' + (title ? '<h2 class="m-sec-t">' + title + (opts.count != null ? '<span class="m-count">' + opts.count + '</span>' : '') + (opts.more || '') + '</h2>' : '') + body + '</section>';
}
export function empty(icon: string, title: string, text?: string, action?: string): string {
  return '<div class="m-empty">' + ic(icon) + '<h3>' + esc(title) + '</h3>' + (text ? '<p>' + text + '</p>' : '') + (action || '') + '</div>';
}
export function kv(label: string, value: unknown, opts: { always?: boolean; html?: boolean } = {}): string {
  if (!value && !opts.always) return '';
  return '<div class="m-kv"><span>' + esc(label) + '</span><b>' + (opts.html ? String(value) : esc(value || '—')) + '</b></div>';
}
/** A search box; the island filters the rows of `list` as you type. */
export function searchBox(list: string, placeholder: string): string {
  return '<label class="m-search">' + ic('search') + '<input type="search" name="search" enterkeyhint="search" autocomplete="off" placeholder="' + esc(placeholder) + '" aria-label="' + esc(placeholder) + '" data-search="' + esc(list) + '" value=""></label>';
}
/** The app's segs(): a filter row. Picking one shows that pre-drawn list. */
export function segs(list: string, current: string, items: Array<{ k: string; label: string; n?: number | null }>): string {
  return '<div class="m-segs" role="tablist">' + items.map((it) => {
    const on = it.k === current;
    return '<button type="button" role="tab" aria-selected="' + on + '" class="m-seg' + (on ? ' on' : '') + '" data-seg="' + esc(list + ':' + it.k) + '">' + esc(it.label) + (it.n != null ? '<i>' + it.n + '</i>' : '') + '</button>';
  }).join('') + '</div>';
}
/** Call · Text · Email · Directions under a lead or customer. */
export function contactBar(o: { phone?: unknown; email?: unknown; address?: unknown; name?: unknown }): string {
  const btn = (on: boolean, icon: string, label: string, msg: string) => on
    ? '<button type="button" class="m-cbtn"' + toast(msg) + '>' + ic(icon) + '<span>' + label + '</span></button>'
    : '<span class="m-cbtn off" aria-disabled="true">' + ic(icon) + '<span>' + label + '</span></span>';
  const name = String(o.name || '').trim() || 'them';
  const phone = !!String(o.phone || '').replace(/[^\d+]/g, '');
  const callBtn = phone
    ? '<button type="button" class="m-cbtn"' + callToast(name) + '>' + ic('phone') + '<span>Call</span></button>'
    : btn(false, 'phone', 'Call', '');
  return '<div class="m-cbar">' + callBtn +
    btn(phone, 'message-square', 'Text', 'In the app this texts ' + name + ': a quick message, or a quote or invoice link.') +
    btn(!!String(o.email || '').trim(), 'mail', 'Email', 'In the app this starts an email to ' + name + '.') +
    btn(!!String(o.address || '').trim(), 'navigation', 'Directions', 'In the app this opens directions to ' + String(o.address || '').trim() + ' in your maps app.') +
    '</div>';
}
/** A tappable row inside a card (linked documents, etc.). */
export function linkRow(icon: string, title: string, sub: string, attrs: string): string {
  return '<button type="button" class="m-ct m-ct-btn"' + attrs + '><span class="m-li-ic">' + ic(icon) + '</span><span class="m-ct-txt"><b>' + esc(title) + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span>' + ic('chevron-right') + '</button>';
}
/** "Open in the full app to edit" — the desktop app is not on this page. */
export function fullAppLink(what: string): string {
  return '<button type="button" class="m-btn ghost block"' + toast('In the app this opens ' + what + ' in the full desktop app.') + '>' + ic('monitor') + 'Open in the full app to edit</button>';
}

// ---------------------------------------------------------------- lookup --
export const getLead = (id: unknown): Row | null => data().leads.find((x) => x && x.id === id) || null;
export const getCustomer = (id: unknown): Row | null => data().customers.find((x) => x && x.id === id) || null;
export const getQuote = (id: unknown): Row | null => data().quotes.find((x) => x && x.id === id) || null;
export const getJob = (id: unknown): Row | null => data().jobs.find((x) => x && x.id === id) || null;
export const getInvoice = (id: unknown): Row | null => data().invoices.find((x) => x && x.id === id) || null;
export const myLeads = (): Row[] => data().leads.filter((l) => l && !l.convertedCustomerId);
export const activeLeads = (): Row[] => myLeads().filter((l) => l.status !== 'approved' && l.status !== 'lost');
export const myCustomers = (): Row[] => data().customers.filter(Boolean);
export const myQuotes = (): Row[] => data().quotes.filter(Boolean);
export const myJobs = (): Row[] => data().jobs.filter(Boolean);
export const myInvoices = (): Row[] => data().invoices.filter(Boolean);
export function custName(id: unknown): string {
  const cu = id ? getCustomer(id) : null;
  return cu ? String(cu.name || '') : '';
}
export function clientOf(q: Row): { kind: string; rec: Row | null; name: string } {
  const cu = q.customerId ? getCustomer(q.customerId) : null;
  if (cu) return { kind: 'customer', rec: cu, name: cu.name };
  const l = q.leadId ? getLead(q.leadId) : null;
  if (l) return { kind: 'lead', rec: l, name: l.name };
  return { kind: '', rec: null, name: q.siteContact || 'No customer' };
}
/** A rep's or user's name by contractor id. */
export function repName(id: unknown): string {
  const r = data().contractors.find((x) => x && x.id === id);
  return r ? String(r.name || '') : '';
}
/** index.html isCustomerCompany. */
export function isCustomerCompany(cuOrType: unknown): boolean {
  const t = cuOrType && typeof cuOrType === 'object' ? (cuOrType as Row).type : cuOrType;
  return !!t && t !== 'Retail' && t !== 'individual';
}

// ----------------------------------------------------------------- leads --
export const STAGE: Readonly<Record<string, { label: string; short: string; color: string }>> = {
  new: { label: 'New', short: 'New', color: 'blue' },
  site_survey_scheduled: { label: 'Site survey', short: 'Survey', color: 'indigo' },
  send_quote: { label: 'Send quote', short: 'Quote', color: 'amber' },
  quote_sent: { label: 'Send quote', short: 'Quote', color: 'amber' },
  follow_up: { label: 'Follow-up', short: 'Follow-up', color: 'pink' },
  approved: { label: 'Approved', short: 'Won', color: 'green' },
  lost: { label: 'Lost', short: 'Lost', color: 'gray' },
};
export const PIPE = ['new', 'site_survey_scheduled', 'send_quote', 'follow_up'];
export function stage(s: unknown) {
  return STAGE[String(s)] || { label: String(s || '—'), short: String(s || '—'), color: 'gray' };
}
export function stageChip(s: unknown): string {
  const st = stage(s);
  return '<span class="m-chip c-' + st.color + '">' + esc(st.label) + '</span>';
}
const LEAD_STALE_DAYS: Readonly<Record<string, number>> = { new: 7, site_survey_scheduled: 14, send_quote: 7, follow_up: 14, approved: 999, lost: 999, quote_sent: 14 };
/** index.html isLeadStale. */
export function isLeadStale(l: Row): boolean {
  if (l.status === 'approved' || l.status === 'lost') return false;
  const ref = l.stageChangedAt || l.createdAt || TODAY;
  const age = (todayNum() - (dayNum(ref) ?? todayNum()));
  return age >= (LEAD_STALE_DAYS[l.status] || 14);
}
/** index.html _fmtSurveyWindow. */
export function fmtSurveyWindow(start: unknown, end: unknown, short = false): string {
  const s = clockTime(start), e = clockTime(end);
  if (!s || !e) return '';
  const p = (t: string) => { let h = +t.slice(0, 2); const mi = t.slice(3), ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return { t: short && mi === '00' ? String(h) : h + ':' + mi, ap }; };
  const a = p(s), b = p(e);
  return a.ap === b.ap ? `${a.t}–${b.t} ${b.ap}` : `${a.t} ${a.ap}–${b.t} ${b.ap}`;
}
export function surveyWhen(l: Row): string {
  const d = whenDay(l && l.siteSurveyDate);
  return d ? d + ' · ' + (fmtSurveyWindow(l.siteSurveyStart, l.siteSurveyEnd) || 'time not set') : '';
}
/** The app's leadRow(). */
export function leadRow(l: Row, extra?: string, noChip?: boolean): string {
  const st = stage(l.status);
  const a = ago(l.createdAt);
  let bits = [l.projectType, l.source, a && (a === 'today' ? 'today' : a + ' ago')].filter(Boolean);
  if (l.status === 'site_survey_scheduled' && l.siteSurveyDate) bits = ['Survey ' + surveyWhen(l), streetOf(l.address)].filter(Boolean);
  else if (l.status === 'follow_up' && l.followUpDate) bits = ['Follow up ' + whenDay(l.followUpDate)].concat(l.projectType ? [l.projectType] : []);
  const stale = isLeadStale(l);
  return '<div class="m-row"' + leadQ(l) + '>' +
    '<button type="button" class="m-row-main"' + go('lead', l.id) + '>' + avatar(l.name, st.color) +
    '<span class="m-row-txt"><b>' + esc(l.name || 'Unnamed lead') + (stale ? '<em class="m-stale" title="Sitting in this stage too long">' + ic('flame') + '</em>' : '') + '</b><small>' + esc(extra || bits.join(' · ')) + '</small></span>' + (noChip ? '' : stageChip(l.status)) + '</button>' +
    (String(l.phone || '').replace(/[^\d+]/g, '') ? '<button type="button" class="m-row-call"' + callToast(l.name) + ' aria-label="Call ' + esc(l.name) + '">' + ic('phone') + '</button>' : '') +
    '</div>';
}

// ------------------------------------------------------------- customers --
/** The app's customerRow(); openCounts: customer id → open quotes. */
export function customerRow(cu: Row, openCounts?: Record<string, number>): string {
  const open = (openCounts && openCounts[cu.id]) || 0;
  const sub = [isCustomerCompany(cu) ? cu.type : '', cityOf(cu.address), cu.phone].filter(Boolean).join(' · ');
  return '<div class="m-row"' + customerQ(cu) + '>' +
    '<button type="button" class="m-row-main"' + go('customer', cu.id) + '>' + avatar(cu.name, isCustomerCompany(cu) ? 'indigo' : 'teal') +
    '<span class="m-row-txt"><b>' + esc(cu.name || 'Unnamed') + '</b><small>' + esc(sub) + '</small></span>' +
    (open ? '<span class="m-pill">' + open + ' open</span>' : '') + '</button>' +
    (String(cu.phone || '').replace(/[^\d+]/g, '') ? '<button type="button" class="m-row-call"' + callToast(cu.name) + ' aria-label="Call ' + esc(cu.name) + '">' + ic('phone') + '</button>' : '') +
    '</div>';
}

// ---------------------------------------------------------------- quotes --
export function quoteExpired(q: Row): boolean {
  return !!q.expirationDate && q.status !== 'approved' && q.status !== 'archived' && (dayNum(q.expirationDate) as number) < todayNum();
}
export const quoteTotal = (q: Row): number => Number(q.total) || 0;
export const QST: Readonly<Record<string, [string, string]>> = { draft: ['Draft', 'gray'], sent: ['Sent', 'blue'], approved: ['Approved', 'green'], declined: ['Declined', 'red'], archived: ['Archived', 'purple'] };
export function quoteChip(q: Row): string {
  if (quoteExpired(q) && q.status === 'sent') return '<span class="m-chip c-red">Expired</span>';
  const s = QST[q.status] || [q.status || 'Draft', 'gray'];
  return '<span class="m-chip c-' + s[1] + '">' + esc(s[0]) + '</span>';
}
/** The app's quoteRow(). inCustomer: on that customer's page, the title is the job. */
export function quoteRow(q: Row, extra?: string, inCustomer?: boolean): string {
  let c: { name: string } = clientOf(q);
  const site = streetOf(q.siteAddress);
  if (inCustomer) c = { name: q.docName || site || q.number };
  let when = extra;
  if (!when) {
    if (q.status === 'sent') when = 'Sent ' + (ago(q.sentAt || q.createdAt) === 'today' ? 'today' : ago(q.sentAt || q.createdAt) + ' ago');
    else if (q.status === 'approved') when = 'Approved ' + (q.approvedAt ? whenDay(q.approvedAt) : '');
    else when = 'Created ' + whenDay(q.createdAt);
  }
  return '<button type="button" class="m-qrow"' + go('quote', q.id) + qAttr(q.number, clientOf(q).name, q.siteAddress, q.docName, q.siteContact) + sAttr(quoteTotal(q)) + '>' +
    '<span class="m-qrow-top"><b>' + esc(c.name) + '</b><strong>' + money(quoteTotal(q)) + '</strong></span>' +
    '<span class="m-qrow-bot"><small>' + esc((inCustomer ? [q.number, q.docName ? site : ''] : [q.number, q.docName || site]).filter(Boolean).join(' · ')) + '</small>' + quoteChip(q) + '</span>' +
    '<span class="m-qrow-when">' + esc(when) + '</span></button>';
}

// ----------------------------------------------------------- work orders --
export const JOB_STATUS_COLORS: Readonly<Record<string, string>> = { order_materials: 'purple', materials_ordered: 'indigo', ready_to_schedule: 'amber', scheduled: 'blue', in_progress: 'blue', final_invoice: 'orange', ready_to_be_paid: 'amber', paid: 'green', complete: 'green', on_hold: 'gray', cancelled: 'red' };
export const JOB_STATUS_LABELS: Readonly<Record<string, string>> = { order_materials: 'Order Materials', materials_ordered: 'Materials Ordered', ready_to_schedule: 'Ready to Schedule', scheduled: 'Scheduled', in_progress: 'In Progress', final_invoice: 'Final Invoice', ready_to_be_paid: 'Ready to be Paid', paid: 'Paid', complete: 'Complete', on_hold: 'On Hold', cancelled: 'Cancelled' };
export const jobStatusLabel = (s: unknown): string => JOB_STATUS_LABELS[String(s)] || String(s || '—');
export function jobChip(j: Row): string {
  return '<span class="m-chip c-' + (JOB_STATUS_COLORS[j.status] || 'gray') + '">' + esc(jobStatusLabel(j.status)) + '</span>';
}
export const jobDone = (j: Row): boolean => j.status === 'paid' || j.status === 'complete' || j.status === 'cancelled';
export const jobLate = (j: Row): boolean => j.status === 'scheduled' && !!j.scheduledDate && j.scheduledDate < TODAY;
export function crewName(j: Row): string {
  if (!j.crew) return '';
  const c = data().contractors.find((x) => x && x.id === j.crew);
  return (c && c.name) || j.crew;
}
export function woWhen(j: Row): string {
  const crew = crewName(j);
  let when: string;
  if (j.status === 'paid' || j.status === 'complete') when = j.completedAt ? 'Completed ' + whenDay(j.completedAt) : 'Done';
  else if (j.status === 'cancelled') when = 'Cancelled';
  else if (j.scheduledDate) when = (jobLate(j) ? 'Overdue — was ' : 'Install ') + whenDay(j.scheduledDate);
  else when = 'Not scheduled';
  return when + (crew ? ' · ' + crew : '');
}
/** The app's woRow(). */
export function woRow(j: Row, inCustomer?: boolean): string {
  const site = streetOf(j.siteAddress);
  const title = inCustomer ? (j.docName || site || j.number) : (custName(j.customerId) || j.siteContact || 'No customer');
  const sub = inCustomer ? [title !== j.number ? j.number : '', j.docName ? site : ''] : [j.number, j.docName || site];
  return '<button type="button" class="m-qrow"' + go('work-order', j.id) + qAttr(j.number, custName(j.customerId), j.siteAddress, j.docName, j.siteContact) + '>' +
    '<span class="m-qrow-top"><b>' + esc(title) + '</b>' + jobChip(j) + '</span>' +
    '<span class="m-qrow-bot"><small>' + esc(sub.filter(Boolean).join(' · ')) + '</small></span>' +
    '<span class="m-qrow-when' + (jobLate(j) ? ' m-due' : '') + '">' + esc(woWhen(j)) + '</span></button>';
}

// -------------------------------------------------------------- invoices --
// payment-terms.js (the app's PaymentTerms, 2f5ba24): what an invoice asks for NOW.
const round2 = (n: unknown): number => Math.round((Number(n) || 0) * 100) / 100;
type TermRule = { kind: 'default' | 'immediate' | 'completion' } | { kind: 'net'; days: number };
function termRule(terms: unknown): TermRule {
  const s = String(terms == null ? '' : terms).toLowerCase().replace(/\s+/g, ' ').trim();
  if (!s) return { kind: 'default' };
  if (s.indexOf('due on receipt') >= 0 || s.indexOf('cash before delivery') >= 0) return { kind: 'immediate' };
  const m = s.match(/\bnet\s*(\d+)\b/);
  if (m) return { kind: 'net', days: Math.max(0, parseInt(m[1], 10)) };
  if (/\bnet\b/.test(s) && /\bcompletion\b/.test(s) && !/\d/.test(s)) return { kind: 'completion' };
  return { kind: 'default' };
}
function ptDateOnly(value: unknown): string {
  if (!value && value !== 0) return '';
  if (typeof value === 'string') {
    const day = value.match(/^(\d{4}-\d{2}-\d{2})(?:[T ]00:00:00(?:\.0+)?(?:Z|\+00(?::?00)?))?$/);
    if (day) return day[1];
  }
  const instant = new Date(value as string);
  if (isNaN(instant.getTime())) return '';
  const parts: Record<string, string> = {};
  new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant).forEach((p) => { parts[p.type] = p.value; });
  return parts.year + '-' + parts.month + '-' + parts.day;
}
function ptDayNumber(day: string): number | null {
  const m = String(day || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : null;
}
function ptAddDays(value: unknown, days: number): string {
  const n = ptDayNumber(ptDateOnly(value));
  if (n == null) return '';
  const d = new Date((n + days) * 86400000);
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}
export interface InvDue { grand: number; paid: number; bal: number; pct: number; deposit: number; dueNow: number; basis: string; termsDueNow: number; adjust: number; netDays: number | null; netDueDate: string; split: boolean }
/** PaymentTerms.forInvoice(inv, now) — the app's _invDue. */
export function invDue(inv: Row): InvDue {
  const grand = Number(inv.total) || 0;
  const paid = (Array.isArray(inv.payments) ? inv.payments : []).reduce((a: number, p: Row) => a + (Number(p && p.amount) || 0), 0);
  const bal = round2(grand - paid);
  const pctRaw = Number(inv.downPaymentPct);
  const pct = inv.downPaymentPct != null && inv.downPaymentPct !== '' && isFinite(pctRaw) ? Math.max(0, Math.min(100, pctRaw)) : 50;
  const rule = termRule(inv.paymentTerms);
  let target: number, basis: string, netDueDate = '';
  if (rule.kind === 'net' && inv.createdAt) netDueDate = ptAddDays(inv.createdAt, rule.days);
  if (inv.finalInvoice) { target = grand; basis = 'final'; }
  else if (rule.kind === 'immediate') { target = grand; basis = 'immediate'; }
  else if (rule.kind === 'completion') { target = 0; basis = 'completion'; }
  else if (rule.kind === 'net') {
    const from = ptDayNumber(ptDateOnly(inv.createdAt)), to = todayNum();
    const age = from == null ? null : to - from;
    if (age != null && age >= rule.days) { target = grand; basis = 'net-due'; } else { target = 0; basis = 'net-pending'; }
  } else { target = (grand * pct) / 100; basis = 'deposit'; }
  const termsDueNow = round2(Math.min(Math.max(target - paid, 0), Math.max(bal, 0)));
  let dueNow = termsDueNow, adjust = 0;
  const adjRaw = Number(inv.dueNowAdjust);
  if (!inv.finalInvoice && inv.dueNowAdjust != null && inv.dueNowAdjust !== '' && isFinite(adjRaw) && Math.abs(adjRaw) >= 0.005) {
    adjust = round2(adjRaw);
    dueNow = round2(Math.min(Math.max(round2(target) - round2(paid) - adjust, 0), Math.max(bal, 0)));
  }
  const due: InvDue = { grand, paid: round2(paid), bal, pct, deposit: round2(target), dueNow, basis, termsDueNow, adjust, netDays: rule.kind === 'net' ? rule.days : null, netDueDate, split: bal > 0.005 && dueNow < bal - 0.005 };
  if (inv.status === 'void') { due.dueNow = 0; due.bal = 0; due.split = false; due.basis = 'void'; due.adjust = 0; }
  return due;
}
/** PaymentTerms.note — "50% deposit — remaining $1,450.96 due upon completion". */
export function invDueNote(due: InvDue, terms: unknown): string {
  const t = String(terms == null ? '' : terms).trim();
  if (!due || due.basis === 'void') return '';
  if (due.bal <= 0.005) return 'Paid in full';
  const netOn = due.netDueDate ? fmtDate(due.netDueDate) : '';
  const remain = round2(due.bal - due.dueNow);
  if (due.adjust && due.basis !== 'final') {
    if (remain <= 0.005) return 'Balance due';
    const later = (due.basis === 'net-pending' || due.basis === 'net-due') && netOn ? 'due ' + netOn : 'due upon completion';
    return (due.dueNow < 0.005 && due.paid > 0.005 ? 'Deposit received — remaining ' : 'Remaining ') + money(remain) + ' ' + later;
  }
  if (due.basis === 'final') return 'Final invoice — full remaining balance';
  if (due.basis === 'immediate') return (t || 'Due on receipt') + ' — full balance due now';
  if (due.basis === 'net-due') return (t || 'Net ' + due.netDays) + ' — full balance due' + (netOn ? ' as of ' + netOn : '');
  if (due.basis === 'completion') return money(remain) + ' due upon completion';
  if (due.basis === 'net-pending') return (t || 'Net ' + due.netDays) + ' — ' + money(remain) + ' due ' + (netOn || 'in ' + due.netDays + ' days');
  const when = 'due upon completion';
  if (due.dueNow < 0.005) return (due.paid > 0.005 && due.pct > 0 ? 'Deposit received — remaining ' : '') + money(remain) + ' ' + when;
  if (due.pct >= 100) return 'Balance due';
  return due.pct + '% deposit' + (remain > 0.005 ? ' — remaining ' + money(remain) + ' ' + when : '');
}
export const invPaid = (i: Row): number => (i.payments || []).reduce((s: number, p: Row) => s + (Number(p.amount) || 0), 0);
export const invBalance = (i: Row): number => (i.status === 'void' ? 0 : Math.max(0, (Number(i.total) || 0) - invPaid(i)));
/** index.html _invDisplayStatus: read off the balance. */
export function invStatus(i: Row): string {
  if (!i) return 'unpaid';
  if (i.status === 'void') return 'void';
  const total = Number(i.total) || 0, paid = invPaid(i);
  if (total <= 0 && paid <= 0.005) return i.status || 'unpaid';
  if (paid >= total - 0.005) return 'paid';
  if (paid > 0.005) return 'deposit';
  return 'unpaid';
}
export function invLateFrom(i: Row): string {
  const due = invDue(i);
  if ((due.basis === 'net-due' || due.basis === 'net-pending') && due.netDueDate) return due.netDueDate;
  return i.dueDate ? ptDateOnly(i.dueDate) : '';
}
export function invLate(i: Row): boolean {
  if (!i || i.status === 'void') return false;
  const from = invLateFrom(i), due = invDue(i);
  return !!from && from < TODAY && due.dueNow > 0.005;
}
export function invDueText(i: Row): string {
  const d = invDue(i), bal = invBalance(i);
  if (!d.split) return money(bal) + ' due';
  return d.dueNow > 0.005 ? money(d.dueNow) + ' due now' : money(bal) + ' on completion';
}
export const IST: Readonly<Record<string, [string, string]>> = { unpaid: ['Unpaid', 'red'], deposit: ['Deposit', 'amber'], paid: ['Paid', 'green'], void: ['Void', 'gray'] };
export function invChip(i: Row): string {
  const s = IST[invStatus(i)] || [invStatus(i), 'gray'];
  return '<span class="m-chip c-' + s[1] + '">' + esc(s[0]) + '</span>';
}
export function invWhen(i: Row): { t: string; late?: boolean } {
  const s = invStatus(i);
  if (s === 'void') return { t: 'Void' };
  if (s === 'paid') return { t: 'Paid in full' };
  const late = invLate(i), d = late ? daysSince(invLateFrom(i)) : null;
  return { t: invDueText(i) + (i.dueDate ? (late ? ' · ' + d + ' day' + (d === 1 ? '' : 's') + ' overdue' : ' · Due ' + whenDay(i.dueDate)) : ''), late };
}
/** The app's invRow(). */
export function invRow(i: Row, inCustomer?: boolean): string {
  const site = streetOf(i.siteAddress);
  const title = inCustomer ? (i.docName || site || i.number) : (custName(i.customerId) || i.siteContact || 'No customer');
  const sub = inCustomer ? [title !== i.number ? i.number : '', i.docName ? site : ''] : [i.number, i.docName || site];
  const w = invWhen(i);
  const d = invDue(i);
  return '<button type="button" class="m-qrow"' + go('invoice', i.id) + qAttr(i.number, custName(i.customerId), i.siteAddress, i.docName, i.siteContact) +
    sAttr(i.status === 'void' ? 0 : Number(i.total) || 0, invBalance(i), d.split ? d.dueNow : invBalance(i)) + '>' +
    '<span class="m-qrow-top"><b>' + esc(title) + '</b><strong>' + money(i.total) + '</strong></span>' +
    '<span class="m-qrow-bot"><small>' + esc(sub.filter(Boolean).join(' · ')) + '</small>' + invChip(i) + '</span>' +
    '<span class="m-qrow-when' + (w.late ? ' m-due' : '') + '">' + esc(w.t) + '</span></button>';
}

// ----------------------------------------------------------------- notes --
/** index.html _noteByline: "Dec 15, 2026 · 3:05 PM · Dale Whitaker". */
export function noteByline(n: Row): string {
  if (!n || typeof n !== 'object') return '';
  const raw = String(n.date || n.createdAt || '').trim();
  let when = '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const p = raw.split('-').map(Number);
    when = new Date(Date.UTC(p[0], p[1] - 1, p[2], 12)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
  } else if (raw) {
    const t = new Date(raw);
    if (!isNaN(t.getTime())) when = t.toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric' }) + ' · ' + t.toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');
  }
  const own = String(n.userName || n.authorName || '').trim();
  return [when, own].filter(Boolean).join(' · ');
}
/** The app's notesSection(): the add box, the reminder button, the newest 12 notes. */
export function notesSection(kind: string, r: Row): string {
  const all: unknown[] = Array.isArray(r.notes) ? r.notes : typeof r.notes === 'string' && r.notes.trim() ? [r.notes] : [];
  const rows = all.map((n, i) => ({ n, i })).filter((x) => x.n != null && (typeof x.n !== 'object' || String((x.n as Row).text || (x.n as Row).title || '').trim())).reverse();
  // A list kept as notes (not one old text) gives each note its own ⏰ Remind / assign (index.html
  // _nrCtlHTML). None of the sample shop's notes carries a reminder yet, so none shows its chip.
  const editable = Array.isArray(r.notes);
  const list = rows.length ? '<ul class="m-notes">' + rows.slice(0, 12).map((x) => {
    const n = x.n as Row | string, obj = typeof n === 'object';
    const ref = (obj && (n as Row).id) || '#' + x.i;
    const text = obj ? [(n as Row).title, (n as Row).text].filter(Boolean).join(': ') : n;
    return '<li data-nr-note="' + esc(ref) + '"><p>' + esc(text) + '</p><small class="note-byline">' + esc(obj ? noteByline(n as Row) : '') + '</small>' +
      (editable ? '<div class="m-nr-row"><button type="button" class="nr-add"' + toast('In the app this reminds a teammate about this note, or gives it to them, with a due date.') + ' title="Remind someone about this note, or give it to someone">⏰ Remind / assign</button></div>' : '') + '</li>';
  }).join('') + '</ul>' : '';
  return section('Notes', '<div class="m-card"><div class="m-note-add"><textarea name="note" rows="1" placeholder="Add a note…" aria-label="Add a note"></textarea><button type="button" class="m-btn primary sm"' + toast('In the app Add saves the note on this ' + kind + ', with your name and the time.') + '>Add</button></div>' +
    '<div class="m-nr-add"><span class="nr-draft"><button type="button" class="nr-add"' + toast('In the app this sends the note to a teammate as a reminder, with a due date.') + ' title="Remind someone about this note, or give it to someone">⏰ Remind / assign</button></span></div>' + list + '</div>', { count: rows.length || null });
}
/** The app's filesSection() for a record with no files (the sample shop has none). */
export function filesSection(kind: string, r: Row): string {
  const files = (Array.isArray(r.files) ? r.files : []).filter(Boolean);
  const none = kind === 'lead' ? 'No files yet. Add photos of the space, plans or measurements.' : 'No files yet. Add contracts, tax exempt certificates, floor plans or photos.';
  const add = '<button type="button" class="m-add-line m-file-add"' + toast('In the app this adds photos, plans or documents from your phone to this ' + kind + '.') + '>' + ic('paperclip') + 'Add files</button>';
  const rows = files.map((f: Row) => '<div class="m-ct m-file"><span class="m-ct-txt"><b>' + esc(f.name || 'File') + '</b></span></div>').join('');
  return section('Files', '<div class="m-card m-files">' + (rows ? '<div class="m-list-plain">' + rows + '</div>' : '<p class="m-sub m-files-none">' + none + '</p>') + add + '</div>', { count: files.length || null });
}

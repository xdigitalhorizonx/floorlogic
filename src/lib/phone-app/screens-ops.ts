// Operations tab: Inventory (+ stock page), Orders (+ purchase order sheet); and the bell.
// Port of mobile.js 2f5ba24: scrInventory, scrStock, scrOrders, poCard/poOpen, opsHint, bellRows/M.bell,
// with the desktop helpers they call in index.html (_iuIndex, _iuStockOf, _iuPOs, _iuSales,
// _generateAllNotifs/getNotifications).
//
// What differs, on purpose:
// - Receive, Mark ordered, Add to inventory and a color's stock sheet are the app's: here each says
//   what it does there;
// - the phone never loads the product catalog (index.html DEFERRED_TABLES, `if(window.LF_MOBILE)return`
//   in _loadProductCatalogDeferred), so stock is indexed from inventory alone, as on the phone; the
//   "Not stocked — product catalog" search under Inventory runs on the shop's server and is not drawn;
// - the category select shows a pre-drawn variant: each <option> names its screen in `data-key`.
import {
  TODAY, data, esc, ic, go, toast, pqAttr, sAttr, section, empty, kv, searchBox, segs, money, whenDay, fmtDate,
  getJob, getCustomer, getLead, invLate, invLateFrom, invDue, isLeadStale, type Row,
} from './html';
import { dateOnly } from '../logic/document-dates';
import { phoneWorld } from '../../data/phone-app/world';
import type { Screen, ScreenGroup, Screens, Sheet, Sheets } from './types';

// ----------------------------------------------------------------- clock --
const PT = 'America/Los_Angeles';
const PT_HOUR = new Intl.DateTimeFormat('en-US', { timeZone: PT, hour: 'numeric', hourCycle: 'h23' });
const PT_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: PT, year: 'numeric', month: '2-digit', day: '2-digit' });
const PT_TIME = new Intl.DateTimeFormat('en-US', { timeZone: PT, hour: 'numeric', minute: '2-digit' });
const PT_MONTH_DAY = new Intl.DateTimeFormat('en-US', { timeZone: PT, month: 'short', day: 'numeric' });
/** The phone's clock: 12:23 PM Pacific on the demo day (the clock the app's reference screens were taken at). */
const NOW_MS: number = (() => {
  const winter = Date.parse(TODAY + 'T12:23:00-08:00');
  return Number(PT_HOUR.format(winter)) === 12 ? winter : Date.parse(TODAY + 'T12:23:00-07:00');
})();
/** index.html daysBetween. */
function daysBetween(a: unknown, b: unknown): number {
  return Math.round((new Date(String(b)).getTime() - new Date(String(a)).getTime()) / 864e5);
}
function addDaysISO(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// --------------------------------------------------------------- numbers --
const n2 = (v: unknown): number => Math.round((Number(v) || 0) * 100) / 100;
const NUM = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
/** mobile.js num(): index.html fmtNum of the value rounded to cents. */
const num = (v: unknown): string => NUM.format(n2(v));
const iuNum = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
/** index.html _iuPlural. */
function iuPlural(n: number, u: string): string {
  if (!u || Math.abs(Number(n)) === 1 || /s$/i.test(u)) return u;
  return /(x|ch|sh)$/i.test(u) ? u + 'es' : u + 's';
}
/** "8 Cartons", but never "SqYds" or "Eaches": only plain word units take an s (mobile.js plural). */
function plural(n: number, unit: unknown): string {
  const u = String(unit || '');
  if (!/^[A-Z][a-z]+$/.test(u) || u === 'Each') return u;
  return iuPlural(n, u);
}

// ---------------------------------------------------------- stock index --
// index.html _iuBuild: one row per style, its colors under it, stock in the unit the desktop shows.
interface Color { matNum: string; name: string; cat: Row | null; inv: Row | null }
interface Stk { n: number; low: number; out: number; inN: number; one: boolean; avail: number; onHand: number; alloc: number; unit: string; cov: number; covUOM: string; rm: boolean; sf: boolean; sqft: number; sameUnit: boolean }
interface Style { key: string; name: string; vendor: string; category: string; colors: Color[]; hay: string[]; stk: Stk | null; trim: boolean }
interface StockIdx { list: Style[]; map: Map<string, Style>; byMat: Map<string, { s: Style; c: Color }> }
interface StockUnit { rm: boolean; unit: string; cov: number; covUOM: string }

const COLL = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
const iuCmp = (a: unknown, b: unknown): number => COLL.compare(String(a || ''), String(b || ''));
const matKey = (m: unknown): string => String(m == null ? '' : m).trim().toUpperCase();
const sgNorm = (v: unknown): string => String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' ');
const sgGroupKey = (r: Row): string => sgNorm(r.category) + '|' + sgNorm(r.vendor) + '|' + sgNorm(r.productName);
const isRM = (r: Row | null): boolean => !!(r && r.matNum && String(r.matNum).trim().toLowerCase().startsWith('rmat'));
const isTrimCat = (c: unknown): boolean => /trim|transition|mou?lding|nosing/i.test(String(c || ''));
const isSqftU = (u: unknown): boolean => /^(sq\.?\s*f(ee|oo)?t|sqft|sf|square\s*f(ee|oo)?t)$/i.test(String(u || '').trim());
const sqftFirst = (u: StockUnit | null): boolean => !!(u && !u.rm && u.cov > 0 && isSqftU(u.covUOM) && !isSqftU(u.unit));
const iuAvail = (i: Row | null): number => Math.max(0, (Number(i && i.onHand) || 0) - (Number(i && i.allocated) || 0));
/** index.html _piLowStockThresh. */
function lowThresh(item: Row | null): number {
  if (!item) return 50;
  if (item.lowStockEnabled === false) return 0;
  const t = Number(item.lowStockThreshold);
  if (Number.isFinite(t) && t >= 0) return t;
  return 50;
}
const GENERIC = /^(flooring|floor|floors|trim|trims|transition|transitions|molding|moulding|moldings|mouldings|accessory|accessories|n\/?a|none|-+)$/i;
function stripName(v: unknown, pn: string): string {
  const s = String(v == null ? '' : v).trim().replace(/\s+/g, ' ');
  if (!s || !pn) return s;
  const low = s.toLowerCase();
  if (low === pn) return '';
  if (low.startsWith(pn) && /^[\s\-–—:/|,]/.test(low.slice(pn.length))) return s.slice(pn.length).replace(/^[\s\-–—:/|,]+/, '').trim();
  return s;
}
/** index.html _iuColorName: a color's own name. */
function colorName(r: Row | null): string {
  if (!r) return '';
  const pn = sgNorm(r.productName);
  if (isTrimCat(r.category)) {
    const parts = [r.style, r.color].map((x) => stripName(x, pn)).filter((x) => x && !GENERIC.test(x));
    return parts.filter((x, i) => parts.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i).join(' / ');
  }
  const c = stripName(r.color, pn);
  if (c && !GENERIC.test(c)) return c;
  const parts = String(r.style == null ? '' : r.style).split(/\s+\/\s+/).map((x) => stripName(x, pn)).filter((x) => x && !GENERIC.test(x));
  return parts.length ? parts[parts.length - 1] : '';
}
/** index.html _iuStockUnit. */
function stockUnit(c: { inv: Row | null; cat: Row | null }): StockUnit | null {
  const i = c.inv, p = c.cat;
  if (!i) return null;
  const rm = isRM(i);
  const cov = rm ? 0 : (iuNum(i.coverage) || (p ? iuNum(p.coverage) : 0));
  const covUOM = rm ? '' : (i.coverageUOM || i.costUOM || (p && (p.coverageUOM || p.costUOM)) || '');
  return { rm, unit: rm ? 'SqYd' : (i.uom || ''), cov, covUOM };
}
/** index.html _iuStockOf. */
function stockOf(colors: Color[]): Stk | null {
  const st = colors.filter((c) => c.inv);
  if (!st.length) return null;
  const u = st.map((c) => stockUnit(c) as StockUnit);
  let low = 0, out = 0, inN = 0, avail = 0, onHand = 0, alloc = 0;
  st.forEach((c) => {
    const a = iuAvail(c.inv);
    if (a <= 0) out++; else { inN++; if (a < lowThresh(c.inv)) low++; }
    avail += a; onHand += iuNum(c.inv!.onHand); alloc += iuNum(c.inv!.allocated);
  });
  const allRM = u.every((x) => x.rm), noRM = u.every((x) => !x.rm);
  const one = (allRM || noRM) && u.every((x) => x.unit === u[0].unit && x.cov === u[0].cov && x.covUOM === u[0].covUOM);
  const sf = u.every(sqftFirst);
  const sqft = sf ? Math.round(st.reduce((t, c, j) => t + iuAvail(c.inv) * u[j].cov, 0)) : 0;
  return { n: st.length, low, out, inN, one, avail: n2(avail), onHand: n2(onHand), alloc: n2(alloc), unit: u[0].unit, cov: u[0].cov, covUOM: u[0].covUOM, rm: allRM, sf, sqft, sameUnit: u.every((x) => x.unit === u[0].unit) };
}
/** index.html _iuBuild. */
function buildIndex(pl: Row[], inv: Row[]): StockIdx {
  const map = new Map<string, Style>(), list: Style[] = [], byMat = new Map<string, { s: Style; c: Color }>();
  const add = (key: string, r: Row): Style => {
    let s = map.get(key);
    if (!s) {
      s = { key, name: String(r.productName || '').trim(), vendor: String(r.vendor || '').trim(), category: String(r.category || '').trim(), colors: [], hay: [], stk: null, trim: false };
      map.set(key, s); list.push(s);
    }
    return s;
  };
  for (const p of pl) {
    if (!p) continue;
    const s = add(sgNorm(p.productName) ? sgGroupKey(p) : '#pl:' + p.id, p);
    const c: Color = { matNum: p.matNum || '', name: colorName(p), cat: p, inv: null };
    s.colors.push(c);
    const m = matKey(p.matNum);
    if (m && !byMat.has(m)) byMat.set(m, { s, c });
  }
  for (const i of inv) {
    if (!i) continue;
    const m = matKey(i.matNum), hit = m ? byMat.get(m) : undefined;
    if (hit && !hit.c.inv) { hit.c.inv = i; continue; }
    const s = add(sgNorm(i.productName) ? sgGroupKey(i) : '#inv:' + i.id, i);
    const c: Color = { matNum: i.matNum || '', name: colorName(i), cat: null, inv: i };
    s.colors.push(c);
    if (m && !byMat.has(m)) byMat.set(m, { s, c });
  }
  for (const s of list) {
    if (!s.name) { const f = s.colors[0]; s.name = String((f.cat || f.inv || {}).productName || '').trim() || f.name || f.matNum || '(no name)'; }
    const hay: unknown[] = [s.name, s.vendor, s.category];
    for (const c of s.colors) {
      hay.push(c.matNum, c.name);
      for (const r of [c.cat, c.inv]) if (r) hay.push(r.sku, r.style, r.color, r.privateStyle, r.privateColor, r.description);
    }
    s.hay = hay.filter(Boolean).map(String);
    s.stk = stockOf(s.colors);
    s.trim = isTrimCat(s.category);
  }
  return { list, map, byMat };
}
let idxMemo: StockIdx | null = null;
/** mobile.js stockIndex(): the phone holds no catalog rows, so the index is the inventory's. */
function stockIndex(): StockIdx {
  return (idxMemo ??= buildIndex([], data().inventory || []));
}
const stockedStyles = (idx: StockIdx = stockIndex()): Style[] => idx.list.filter((s) => s.stk);
/** A style's id in the address: the mat # of its first stocked color, else its key (mobile.js styleId). */
function styleId(s: Style): string {
  const c = s.colors.find((x) => x.inv && x.matNum) || s.colors.find((x) => x.matNum);
  return c ? 'm:' + c.matNum : 'k:' + s.key;
}
const stockCls = (avail: number, lowAll: boolean): string => (avail <= 0 ? 'out' : lowAll ? 'low' : 'in');
/** A style's stock the way the desktop shows it (mobile.js stockFig). */
function stockFig(s: Style): { n: string; u: string; sub: string; cls: string } {
  const k = s.stk as Stk, cls = stockCls(k.avail, !!k.low && k.inN === k.low);
  if (k.sf) return { n: num(k.sqft), u: 'SqFt', sub: k.sameUnit ? num(k.avail) + ' ' + plural(k.avail, k.unit) : '', cls };
  if (!k.one) return { n: k.n + '', u: k.n === 1 ? 'color' : 'colors', sub: 'Mixed units', cls };
  const unit = plural(k.avail, k.unit);
  const sub = (!k.rm && !s.trim && k.cov && k.covUOM && k.covUOM !== k.unit) ? num(Math.round(k.avail * k.cov)) + ' ' + k.covUOM : '';
  return { n: num(k.avail), u: unit, sub, cls };
}
/** One stocked item: available, on hand and held, in its own unit (mobile.js itemFig). */
function itemFig(i: Row) {
  const u = stockUnit({ inv: i, cat: null }) as StockUnit, a = iuAvail(i), low = lowThresh(i);
  const cls = a <= 0 ? 'out' : a < low ? 'low' : 'in';
  const sqft = sqftFirst(u) ? Math.round(a * u.cov) : null;
  return { avail: n2(a), onHand: n2(i.onHand), held: n2(i.allocated), unit: u.unit, cls, sqft, low, rm: u.rm };
}
const lvlChip = (cls: string): string => (cls === 'out' ? '<span class="m-chip c-red">Out</span>' : cls === 'low' ? '<span class="m-chip c-amber">Low</span>' : '');
const stockFlags = (k: Stk): string => (k.low ? '<span class="m-chip c-amber">' + k.low + ' low</span>' : '') + (k.out ? '<span class="m-chip c-red">' + k.out + ' out</span>' : '');
function colorLabel(c: Partial<Color>): string {
  return c.name || (c.inv && (c.inv.style || c.inv.productName)) || c.matNum || 'Item';
}

// Search (the island's): the app searches on the All tab, and a list with no rows for what was
// typed shows its no-match note, written into data-q-text; the list's own empty note (data-q-idle)
// steps aside meanwhile.
const Q_TEXT = '<span data-q-text></span>';
const qEmpty = (html: string): string => '<div data-q-empty hidden>' + html + '</div>';
const idle = (html: string): string => html.replace(/^<([a-z0-9]+)/i, '<$1 data-q-idle');

// ============================================================== INVENTORY
const STOCK_TABS: ReadonlyArray<[string, string]> = [['all', 'All'], ['in', 'In stock'], ['low', 'Low'], ['out', 'Out']];
const STOCK_PASS: Record<string, (s: Style) => boolean> = {
  all: () => true,
  in: (s) => (s.stk as Stk).inN > 0,
  low: (s) => (s.stk as Stk).low > 0,
  out: (s) => (s.stk as Stk).out > 0,
};
/** Screen keys: "inventory", "inventory?f=low", "inventory?c=LVP", "inventory?c=LVP&f=low". */
const invBase = (cat: string): string => (cat ? 'inventory?c=' + encodeURIComponent(cat) : 'inventory');
const invKey = (f: string, cat: string): string => (f === 'all' ? invBase(cat) : invBase(cat) + (cat ? '&' : '?') + 'f=' + f);
function stockCats(stocked: Style[]): string[] {
  const seen = new Set<string>();
  stocked.forEach((s) => { if (s.category) seen.add(s.category); });
  return [...seen].sort((a, b) => a.localeCompare(b));
}
function opt(v: string, label: string, sel: boolean, key: string): string {
  return '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + ' data-key="' + esc(key) + '">' + esc(label) + '</option>';
}
function stockRow(s: Style): string {
  const f = stockFig(s), k = s.stk as Stk;
  const colorsTxt = k.n === 1 ? colorLabel(s.colors.find((c) => c.inv) || {}) : k.n + ' colors';
  return '<button type="button" class="m-qrow m-stk-row"' + go('stock', styleId(s)) + pqAttr(...s.hay) + sAttr(k.low, k.out) + '>' +
    '<span class="m-qrow-top"><b>' + esc(s.name) + '</b><strong class="m-lvl-' + f.cls + '">' + esc(f.n) + ' <small>' + esc(f.u) + '</small></strong></span>' +
    '<span class="m-qrow-bot"><small>' + esc([colorsTxt, s.vendor, s.category].filter(Boolean).join(' · ')) + '</small>' + stockFlags(k) + '</span>' +
    (f.sub ? '<span class="m-qrow-when">' + esc(f.sub) + ' available</span>' : '') + '</button>';
}
function stockListHtml(f: string, cat: string, stocked: Style[]): string {
  const list = stocked.filter((s) => !cat || s.category === cat).filter(STOCK_PASS[f] || STOCK_PASS.all)
    .sort((a, b) => iuCmp(a.name, b.name) || iuCmp(a.vendor, b.vendor));
  const cats = stockCats(stocked);
  const catSel = cats.length > 1 ? '<label class="m-stk-cat"><span class="m-sr">Category</span><select name="category" data-pick>' + opt('', 'All categories', !cat, invKey(f, '')) +
    cats.map((c) => opt(c, c, c === cat, invKey(f, c))).join('') + '</select></label>' : '';
  let low = 0, out = 0;
  list.forEach((s) => { low += (s.stk as Stk).low; out += (s.stk as Stk).out; });
  const sum = '<div class="m-stk-sum"><p class="m-sum" data-sum="stock">' + (list.length ? list.length + ' style' + (list.length === 1 ? '' : 's') + (low ? ' · ' + low + ' low' : '') + (out ? ' · <span class="m-due">' + out + ' out</span>' : '') : '&nbsp;') + '</p>' + catSel + '</div>';
  const none = cat || f !== 'all' ? empty('package', 'Nothing here', 'No stocked items match this filter.')
    : empty('package', 'Nothing stocked yet', 'Search the catalog above, or tap + to add a product.');
  // The app's no-match line goes on "The product catalog is searched below.": that search is the
  // shop's server's, and is not drawn here, so the line stops at the match.
  const noMatch = qEmpty(empty('search', 'Nothing stocked matches', 'Nothing on the shelf matches “' + Q_TEXT + '”.'));
  return sum + '<div class="m-list">' + (list.length ? list.map(stockRow).join('') : idle(none)) + noMatch + '</div>';
}
function inventoryScreen(f: string, cat: string, stocked: Style[]): Screen {
  const hits = stocked.filter((s) => !cat || s.category === cat);
  const tabs = segs(invBase(cat), f, STOCK_TABS.map(([k, label]) => ({ k, label, n: hits.filter(STOCK_PASS[k]).length })));
  return {
    title: 'Inventory',
    // One search for every category, as the app keeps one (ui.stockQ) when the category changes.
    body: '<div class="m-sticky">' + searchBox('inventory', 'Style, color, mat #, vendor…') + tabs + '</div><div>' + stockListHtml(f, cat, stocked) + '</div>',
    actions: '<button type="button" class="m-icbtn"' + toast('In the app this searches the product catalog and adds the product you pick to inventory.') + ' aria-label="Add a product to inventory">' + ic('plus') + '</button>',
    tab: 'ops',
  };
}

// ------------------------------------------------------------ style page
type JobPoLine = { kind: 'job'; p: Row; c: Color; date: string };
type PoLine = JobPoLine | { kind: 'stock'; po: Row; c: Color; date: string };
const poOpen = (x: PoLine): x is JobPoLine => x.kind === 'job' && (x.p.status === 'ordered' || x.p.status === 'pending');
/** index.html _iuPOs: work-order POs for the style's colors, then stock POs no job PO covers; newest first. */
function stylePOs(s: Style): PoLine[] {
  const by = new Map<string, Color>();
  s.colors.forEach((c) => { const m = matKey(c.matNum); if (m && !by.has(m)) by.set(m, c); });
  const out: PoLine[] = [], jobKeys = new Set<string>();
  for (const p of myPOs()) {
    const c = by.get(matKey(p.matNum));
    if (!c) continue;
    jobKeys.add((p.jobId || '') + '|' + (p.poNumber || p.number || ''));
    out.push({ kind: 'job', p, c, date: p.orderDate || p.createdAt || '' });
  }
  for (const c of s.colors) {
    if (!c.inv) continue;
    for (const po of (c.inv.pOs || []) as Row[]) {
      if (po.jobId && jobKeys.has(po.jobId + '|' + (po.poNumber || ''))) continue;
      out.push({ kind: 'stock', po, c, date: po.poDate || po.orderDate || '' });
    }
  }
  return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
/** index.html _iuSales: invoice material lines (void excluded), newest first. */
function styleSales(s: Style): Array<{ inv: Row; c: Color; qty: number; uom: string; date: string }> {
  const by = new Map<string, Color>();
  s.colors.forEach((c) => { const m = matKey(c.matNum); if (m && !by.has(m)) by.set(m, c); });
  const rows: Array<{ inv: Row; c: Color; qty: number; uom: string; date: string }> = [];
  for (const inv of data().invoices) {
    if (!inv || String(inv.status || '').toLowerCase() === 'void') continue;
    for (const m of (inv.materials || []) as Row[]) {
      if (!m || m.isBundle) continue;
      const c = by.get(matKey(m.matNum));
      if (!c) continue;
      const q = iuNum(m.quantity);
      if (q <= 0) continue;
      rows.push({ inv, c, qty: q, uom: m.costUOM || m.coverageUOM || m.purchaseUOM || '', date: dateOnly(inv.createdAt) || '' });
    }
  }
  return rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
function colorRow(c: Color): string {
  const pic = '<span class="m-stk-pic">' + ic('package') + '</span>';   // no color photos in the sample shop
  if (!c.inv) {
    return '<div class="m-qrow m-stk-c is-off"><span class="m-qrow-top">' + pic + '<b>' + esc(colorLabel(c)) + '</b><span class="m-chip c-gray">Not stocked</span></span>' +
      '<span class="m-qrow-bot"><small>' + esc(c.matNum || '') + '</small><button type="button" class="m-btn ghost sm"' + toast('In the app this adds ' + colorLabel(c) + ' to inventory.') + '>' + ic('plus') + 'Stock it</button></span></div>';
  }
  const f = itemFig(c.inv);
  const main = f.sqft != null ? num(f.sqft) + ' <small>SqFt</small>' : esc(num(f.avail)) + ' <small>' + esc(plural(f.avail, f.unit)) + '</small>';
  const sub = [c.matNum, f.sqft != null ? num(f.avail) + ' ' + plural(f.avail, f.unit) : '', f.held ? num(f.held) + ' held' : ''].filter(Boolean).join(' · ');
  return '<button type="button" class="m-qrow m-stk-c"' + toast('In the app this opens the stock of ' + colorLabel(c) + ', with Add stock and Count.') + '>' +
    '<span class="m-qrow-top">' + pic + '<b>' + esc(colorLabel(c)) + '</b><strong class="m-lvl-' + f.cls + '">' + main + '</strong></span>' +
    '<span class="m-qrow-bot"><small>' + esc(sub) + '</small>' + lvlChip(f.cls) + '</span></button>';
}
function histLine(x: PoLine): string {
  if (x.kind === 'job') {
    const p = x.p, st = p.status === 'received' ? 'Received ' + dayIn(p.receivedAt) : p.status === 'cancelled' ? 'Cancelled' : p.status;
    return '<button type="button" class="m-li" data-sheet="po/' + esc(p.id) + '"><span class="m-li-ic">' + ic('truck') + '</span><span class="m-li-txt"><b>' + esc((p.poNumber || p.number) + (p.jobNumber ? ' · ' + p.jobNumber : '')) + '</b><small>' +
      esc([colorLabel(x.c), st].filter(Boolean).join(' · ')) + '</small></span><strong>' + esc(num(p.qty) + (p.uom ? ' ' + p.uom : '')) + '</strong></button>';
  }
  const po = x.po, q = po.qtyOrdered != null ? po.qtyOrdered : (Number(po.onHand) || 0) + (Number(po.allocated) || 0);
  return '<button type="button" class="m-li"' + toast('In the app this offers Edit PO and Delete PO for ' + (po.poNumber || 'this stock PO') + '.') + '><span class="m-li-ic">' + ic('package') + '</span><span class="m-li-txt"><b>' + esc(po.poNumber || 'Stock PO') + '</b><small>' +
    esc([colorLabel(x.c), whenDay(po.poDate || po.orderDate), po.dyeLot ? 'Lot ' + po.dyeLot : ''].filter(Boolean).join(' · ')) + '</small></span><strong>' + esc(num(q) + ' ' + plural(Number(q), (x.c.inv && x.c.inv.uom) || '')) + '</strong></button>';
}
function stockScreen(s: Style, id: string, all: boolean): Screen {
  const stocked = s.colors.filter((c) => c.inv);
  const k = s.stk as Stk, f = stockFig(s);
  const hero = '<div class="m-stk-hero"><h1>' + esc(s.name) + '</h1><p>' + esc([s.vendor, s.category].filter(Boolean).join(' · ')) + '</p></div>';
  const stats = '<div class="m-stats m-stk-stats">' +
    '<div class="m-stat m-lvl-' + f.cls + '"><b>' + esc(f.n) + '</b><span>' + esc(f.u) + ' available</span></div>' +
    (k.one ? '<div class="m-stat"><b>' + esc(num(k.onHand)) + '</b><span>' + esc(plural(k.onHand, k.unit)) + ' on hand</span></div><div class="m-stat"><b>' + esc(num(k.alloc)) + '</b><span>Held for jobs</span></div>'
      : '<div class="m-stat"><b>' + (k.low || 0) + '</b><span>Low</span></div><div class="m-stat"><b>' + (k.out || 0) + '</b><span>Out</span></div>') + '</div>';
  const colors = section(stocked.length === 1 ? 'Stock' : 'Colors', '<div class="m-list">' + s.colors.map(colorRow).join('') + '</div>', { count: s.colors.length > 1 ? s.colors.length : null });
  const pos = stylePOs(s);
  const open = pos.filter(poOpen);
  const onOrder = open.length ? section('On order', '<div class="m-list">' + open.map((x) => poCard(x.p, true)).join('') + '</div>', { count: open.length }) : '';
  const hist = pos.filter((x) => !poOpen(x));
  // More than 8: "Show all" puts up the pre-drawn variant with every order (the app repaints in place).
  const histHtml = hist.length ? section('Purchase orders', '<div class="m-card m-flush">' + hist.slice(0, all ? 200 : 8).map(histLine).join('') + '</div>' +
    (hist.length > 8 && !all ? '<button type="button" class="m-btn ghost sm block" data-seg="' + esc('stock/' + id + ':all') + '">Show all ' + hist.length + '</button>' : ''), { count: hist.length }) : '';
  const sales = styleSales(s);
  const salesHtml = sales.length ? section('Sold on invoices', '<div class="m-card m-flush">' + sales.slice(0, 8).map((r) => {
    const cu = r.inv.customerId ? getCustomer(r.inv.customerId) : null;
    return '<button type="button" class="m-li"' + go('invoice', r.inv.id) + '><span class="m-li-ic">' + ic('receipt') + '</span><span class="m-li-txt"><b>' + esc((cu && cu.name) || r.inv.number || 'Invoice') + '</b><small>' +
      esc([r.inv.number, colorLabel(r.c), whenDay(r.date)].filter(Boolean).join(' · ')) + '</small></span><strong>' + esc(num(r.qty) + (r.uom ? ' ' + r.uom : '')) + '</strong></button>';
  }).join('') + '</div>', { count: sales.length }) : '';
  // Special prices (index.html _iuSpecials): no customer in the sample shop has one, so the section is never drawn.
  return { title: s.name, back: true, big: false, body: hero + stats + colors + onOrder + histHtml + salesHtml, tab: 'ops' };
}

// ================================================================= ORDERS
function myPOs(): Row[] {
  return (data().jobPOs || []).filter(Boolean);
}
const poLate = (p: Row): boolean => p.status === 'ordered' && !!p.estimatedDelivery && String(p.estimatedDelivery).slice(0, 10) < TODAY;
const PO_TABS: ReadonlyArray<[string, string]> = [['arriving', 'To receive'], ['pending', 'Not ordered'], ['received', 'Received'], ['all', 'All']];
const PO_PASS: Record<string, (p: Row) => boolean> = {
  arriving: (p) => p.status === 'ordered',
  pending: (p) => p.status === 'pending',
  received: (p) => p.status === 'received',
  all: () => true,
};
const ordersKey = (f: string): string => (f === 'arriving' ? 'orders' : 'orders?f=' + f);
function poCust(p: Row): string {
  const j = p.jobId ? getJob(p.jobId) : null, cu = j && j.customerId ? getCustomer(j.customerId) : null;
  return (cu && cu.name) || p.customerName || '';
}
/** "Due today", "Late — due yesterday": a relative day reads lower-case mid-line. */
function dayIn(d: unknown): string {
  const w = whenDay(d);
  return /^(Today|Tomorrow|Yesterday)$/.test(w) ? w.toLowerCase() : w;
}
const PO_CHIP: Record<string, [string, string]> = { pending: ['Not ordered', 'amber'], ordered: ['On the way', 'blue'], received: ['Received', 'green'], cancelled: ['Cancelled', 'gray'] };
const poName = (p: Row): string => (p.poNumber ? 'PO ' + p.poNumber : String(p.number || ''));
const receiveToast = (p: Row): string => toast('In the app this receives ' + poName(p) + ' into stock, held for ' + (p.jobNumber || 'its work order') + '.');
const orderedToast = (p: Row): string => toast('In the app this marks ' + poName(p) + ' ordered, and it moves to To receive.');
function poCard(p: Row, compact = false): string {
  const cu = poCust(p), late = poLate(p);
  const when = p.status === 'received' ? 'Received ' + dayIn(p.receivedAt)
    : p.status === 'ordered' ? (p.estimatedDelivery ? (late ? 'Late — due ' : 'Due ') + dayIn(p.estimatedDelivery) : 'Ordered' + (p.orderDate ? ' ' + dayIn(p.orderDate) : ''))
      : p.status === 'pending' ? 'Not ordered yet' : 'Cancelled';
  const chip = PO_CHIP[p.status] || [p.status || '—', 'gray'];
  const desc = [p.style, p.color].filter((x, i, a) => x && a.indexOf(x) === i && x !== p.productName).join(' · ');
  const act = p.status === 'ordered' ? '<button type="button" class="m-btn success m-po-go"' + receiveToast(p) + '>' + ic('package-check') + 'Receive</button>'
    : p.status === 'pending' ? '<button type="button" class="m-btn primary m-po-go"' + orderedToast(p) + '>' + ic('check') + 'Mark ordered</button>' : '';
  const meta = [poName(p), p.jobNumber, compact ? '' : cu].filter(Boolean).join(' · ');
  const name = p.productName || 'Material', qty = num(p.qty) + ' ' + plural(Number(p.qty), p.uom);
  // The app's card is a div that opens the order and holds the Receive button; here a button laid
  // over the card opens it, so the Receive button is not inside another control (same look).
  return '<div class="m-po' + (late ? ' is-late' : '') + '"' +
    (compact ? '' : pqAttr(p.number, p.poNumber, p.productName, p.matNum, p.style, p.color, p.vendor, p.jobNumber, p.customerName, cu) + sAttr(late ? 1 : 0)) + '>' +
    '<button type="button" class="pa-po-open" data-sheet="po/' + esc(p.id) + '" aria-label="' + esc([name, qty, desc, meta, when, act ? '' : chip[0]].filter(Boolean).join(', ')) + '"></button>' +
    '<div class="m-po-top"><b>' + esc(name) + '</b><strong>' + esc(num(p.qty)) + ' <small>' + esc(plural(Number(p.qty), p.uom)) + '</small></strong></div>' +
    (desc ? '<div class="m-po-desc">' + esc(desc) + '</div>' : '') +
    '<div class="m-po-meta">' + esc(meta) + '</div>' +
    '<div class="m-po-foot"><span class="m-po-when' + (late ? ' m-due' : '') + '">' + esc(when) + '</span>' + (act || '<span class="m-chip c-' + chip[1] + '">' + esc(chip[0]) + '</span>') + '</div></div>';
}
function poListHtml(f: string): string {
  const list = myPOs().filter(PO_PASS[f] || PO_PASS.all);
  const noMatch = qEmpty(empty('search', 'No matches', 'No order matches “' + Q_TEXT + '”.'));
  if (!list.length) {
    return '<div class="m-list">' + idle(f === 'arriving' ? empty('package-check', 'Nothing to receive', 'Materials ordered for work orders show up here until they arrive.')
      : f === 'pending' ? empty('truck', 'Nothing waiting', 'Orders that still need to be placed show up here.')
        : empty('truck', 'No orders yet', 'Orders are made from a work order’s Order Materials on the desktop.')) + noMatch + '</div>';
  }
  if (f === 'arriving') {
    // Soonest due first, grouped by vendor: one truck, one group.
    list.sort((a, b) => String(a.estimatedDelivery || '9999').localeCompare(String(b.estimatedDelivery || '9999')) || String(a.number).localeCompare(String(b.number)));
    const groups: Array<{ v: string; list: Row[] }> = [], by: Record<string, { v: string; list: Row[] }> = {};
    list.forEach((p) => { const v = String(p.vendor || '').trim() || 'No vendor'; if (!by[v]) { by[v] = { v, list: [] }; groups.push(by[v]); } by[v].list.push(p); });
    const late = list.filter(poLate).length;
    return '<p class="m-sum" data-sum="po-arr">' + list.length + ' to receive' + (late ? ' · <span class="m-due">' + late + ' late</span>' : '') + '</p>' + groups.map((g) =>
      '<section class="m-po-grp"><h2 class="m-sec-t">' + ic('truck') + esc(g.v) + '<span class="m-count">' + g.list.length + '</span>' +
      (g.list.length > 1 ? '<button type="button" class="m-btn ghost sm m-po-all"' + toast('In the app this receives all ' + g.list.length + ' orders from ' + g.v + ' into stock, each held for its work order.') + '>Receive all ' + g.list.length + '</button>' : '') + '</h2>' +
      '<div class="m-list">' + g.list.map((p) => poCard(p)).join('') + '</div></section>').join('') + noMatch;
  }
  list.sort((a, b) => {
    const ka = a.status === 'received' ? (a.receivedAt || '') : (a.orderDate || a.createdAt || ''), kb = b.status === 'received' ? (b.receivedAt || '') : (b.orderDate || b.createdAt || '');
    return String(kb).localeCompare(String(ka)) || String(b.number).localeCompare(String(a.number));
  });
  return '<p class="m-sum" data-sum="po">' + list.length + ' order' + (list.length === 1 ? '' : 's') + '</p><div class="m-list">' + list.map((p) => poCard(p)).join('') + noMatch + '</div>';
}
function ordersScreen(f: string): Screen {
  const all = myPOs();
  const tabs = segs('orders', f, PO_TABS.map(([k, label]) => ({ k, label, n: all.filter(PO_PASS[k]).length })));
  return {
    title: 'Orders',
    body: '<div class="m-sticky">' + searchBox('orders', 'PO #, vendor, product, WO #, customer…') + tabs + '</div><div>' + poListHtml(f) + '</div>',
    tab: 'ops',
  };
}
/** Everything about one order, and the way to its work order (mobile.js M.poOpen). */
function poSheet(p: Row): Sheet {
  const cu = poCust(p), chip = PO_CHIP[p.status] || [p.status, 'gray'];
  return {
    title: p.productName || 'Order',
    body: '<div class="m-po-sheet"><p class="m-po-st"><span class="m-chip c-' + chip[1] + '">' + esc(chip[0]) + '</span>' + (poLate(p) ? '<span class="m-chip c-red">Late</span>' : '') + '</p>' +
      '<div class="m-card m-kvs">' + kv('Material', p.productName) + kv('Style · color', [p.style, p.color].filter(Boolean).join(' · ')) + kv('Mat #', p.matNum) + kv('Quantity', num(p.qty) + (p.uom ? ' ' + p.uom : ''), { always: true }) +
      kv('Vendor', p.vendor) + kv('Vendor PO #', p.poNumber) + kv('Order', p.number) + kv('Work order', [p.jobNumber, cu].filter(Boolean).join(' · ')) +
      kv('Ordered', p.orderDate ? whenDay(p.orderDate) : '') + kv('Due', p.estimatedDelivery ? whenDay(p.estimatedDelivery) : '') + kv('Received', p.receivedAt ? whenDay(p.receivedAt) : '') + '</div>' +
      '<div class="m-btnrow wrap">' + (p.status === 'ordered' ? '<button type="button" class="m-btn success"' + receiveToast(p) + '>' + ic('package-check') + 'Receive</button>' : '') +
      (p.status === 'pending' ? '<button type="button" class="m-btn primary"' + orderedToast(p) + '>' + ic('check') + 'Mark ordered</button>' : '') +
      (p.jobId && getJob(p.jobId) ? '<button type="button" class="m-btn ghost"' + go('work-order', p.jobId) + '>' + ic('hammer') + 'Open work order</button>' : '') + '</div></div>',
  };
}

// ============================================================== the group
export function opsScreens(): ScreenGroup {
  const screens: Screens = {}, sheets: Sheets = {};
  const stocked = stockedStyles();
  // The category select only shows with two or more categories (mobile.js stockListHtml).
  const cats = stockCats(stocked);
  for (const cat of cats.length > 1 ? ['', ...cats] : ['']) {
    for (const [f] of STOCK_TABS) screens[invKey(f, cat)] = inventoryScreen(f, cat, stocked);
  }
  for (const s of stocked) {
    const id = styleId(s);
    screens['stock/' + id] = stockScreen(s, id, false);
    if (stylePOs(s).filter((x) => !poOpen(x)).length > 8) screens['stock/' + id + '?f=all'] = stockScreen(s, id, true);
  }
  for (const [f] of PO_TABS) screens[ordersKey(f)] = ordersScreen(f);
  for (const p of myPOs()) sheets['po/' + p.id] = poSheet(p);
  return { screens, sheets };
}

/** The one line under Inventory and Orders in the Operations menu (mobile.js opsHint). */
export function opsHint(name: 'inventory' | 'orders'): string {
  if (name === 'inventory') {
    const st = stockedStyles();
    if (!st.length) return 'Nothing stocked yet';
    let low = 0, out = 0;
    st.forEach((s) => { low += (s.stk as Stk).low; out += (s.stk as Stk).out; });
    return [low ? low + ' low' : '', out ? out + ' out' : '', st.length + ' style' + (st.length === 1 ? '' : 's')].filter(Boolean).join(' · ');
  }
  const on = myPOs().filter((p) => p.status === 'ordered'), late = on.filter(poLate).length;
  return on.length ? on.length + ' to receive' + (late ? ' · ' + late + ' late' : '') : 'Nothing on the way';
}

// ================================================================ the bell
// index.html _generateAllNotifs / getNotifications, for the signed-in user. Every type is on at its
// default ("Bell"), with its default look-ahead, unless the user's notification settings say otherwise.
interface Notif { id: string; priority: number; icon: string; title: string; sub: string; date: string; act: string; noteReminder?: boolean }
const LEAD_STATUS_LABELS: Record<string, string> = { new: 'New', site_survey_scheduled: 'Site Survey Scheduled', send_quote: 'Send Quote', follow_up: 'Follow-up', approved: 'Approved', lost: 'Lost', quote_sent: 'Send Quote' };
const LEAD_DAYS: Record<string, number | null> = {
  'lead-assigned': 7, 'lead-fu-overdue': null, 'lead-fu-today': null, 'lead-stale': null, 'quote-expired': null, 'quote-expiring': 7, 'quote-approved': 7,
  'job-overdue': null, 'job-today': null, 'job-needs-schedule': null, 'job-scheduled': 7, 'invoice-overdue': null, 'invoice-paid': 7,
  'sample-overdue': null, 'sample-duesoon': 2, task: null,
};
const WHOSE = new Set(['quote-approved', 'invoice-paid']);
const REP = '\u{1F9D1}‍\u{1F4BC}';   // 🧑‍💼, index.html _userLabel's mark for a sales rep
const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});
function prefs(): Row {
  return obj(data().preferences);
}
const notifPrefs = (): Row => obj(prefs().notificationPrefs);
const notifOn = (key: string): boolean => obj(notifPrefs().levels)[key] !== 'off';
function notifLeadDays(key: string): number {
  const n = parseInt(obj(notifPrefs().leadDays)[key], 10);
  return Number.isFinite(n) && n >= 0 && n <= 365 ? n : (LEAD_DAYS[key] ?? 0);
}
const notifWhose = (key: string): string | null => (WHOSE.has(key) ? (obj(notifPrefs().whose)[key] === 'mine' ? 'mine' : 'all') : null);
/** index.html _deriveSalesReps (the sample shop keeps no app_settings.system_sales_reps). */
function salesReps(): Row[] {
  return data().contractors
    .filter((t) => t && t.active !== false && /sales\s*rep|sales\s*person|^sales$|salesperson/.test(String(t.role || '').toLowerCase().trim()))
    .map((t) => ({ id: t.id, name: t.name || t.email || 'Sales Rep', email: t.email || '', userId: t.userId || '' }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}
/** index.html _userLabel (data.users, app_settings.system_users, is empty in the sample shop). */
function userLabel(uid: unknown): string {
  if (!uid) return 'Unassigned';
  if (uid === '@sales-rep-1') return 'Primary Sales Rep (auto)';
  if (uid === '@sales-rep-2') return 'Secondary Sales Rep (auto)';
  const pr = data().profiles.find((x) => x && x.id === uid);
  if (pr && (pr.name || pr.email)) return pr.name || pr.email;
  const rep = salesReps().find((r) => r.id === uid);
  if (rep) return REP + ' ' + rep.name;
  return 'Unassigned';
}
/** index.html _myRepIds: the reps that are the signed-in user. */
function myRepIds(): Set<string> {
  const me = phoneWorld().user.id;
  const myEmail = String((data().profiles.find((x) => x && x.id === me) || {}).email || '').trim().toLowerCase();
  const out = new Set<string>();
  salesReps().forEach((r) => {
    if (r.userId && r.userId === me) { out.add(r.id); return; }
    const re = String(r.email || '').trim().toLowerCase();
    if (re && myEmail && re === myEmail) out.add(r.id);
  });
  return out;
}
function staffName(uid: unknown): string {
  if (!uid) return 'someone';
  const pr = data().profiles.find((x) => x && x.id === uid);
  if (pr && (pr.name || pr.email)) return pr.name || pr.email;
  const n = userLabel(uid);
  return n && n !== 'Unassigned' && n !== 'User' ? n : 'someone';
}
/** index.html getTaskDueStatus, on the phone's clock. */
function taskDueStatus(t: Row): string {
  if (!t.dueDate) return 'none';
  const due = new Date(t.dueDate).getTime();
  if (due < NOW_MS) return 'overdue';
  const hr = (due - NOW_MS) / 3600000;
  if (hr < 24) return 'today';
  if (hr < 72) return 'soon';
  return 'scheduled';
}
/** index.html fmtTaskDue: "Today at 4:00 PM", "Dec 19 at 4:00 PM" (the phone reads Pacific time). */
function fmtTaskDue(t: Row): string {
  if (!t.dueDate) return 'No due date';
  const due = new Date(t.dueDate);
  if (isNaN(due.getTime())) return 'Invalid Date at Invalid Date';
  const day = PT_DAY.format(due), today = PT_DAY.format(NOW_MS);
  const time = PT_TIME.format(due).replace(/\s/g, ' ');
  if (day === today) return 'Today at ' + time;
  if (day === addDaysISO(today, 1)) return 'Tomorrow at ' + time;
  return PT_MONTH_DAY.format(due) + ' at ' + time;
}
/** Where an alert goes on the phone (mobile.js mNavigate); what it does in the app otherwise. */
const PHONE_ROUTE: Record<string, string> = { 'lead-detail': 'lead', 'customer-detail': 'customer', 'quote-detail': 'quote', 'job-detail': 'work-order', 'invoice-detail': 'invoice' };
const navTo = (view: string, id: unknown): string => go(PHONE_ROUTE[view], String(id));
const SAMPLES = toast('In the app this alert points to Sample checkouts, a page of the desktop app.');
const TASK_OPEN = toast('In the app this opens the task.');

function generateNotifs(): Notif[] {
  const d = data(), today = TODAY, notifs: Notif[] = [];
  const cleared = new Set<string>(Array.isArray(prefs().clearedNotifications) ? prefs().clearedNotifications : []);
  const s1 = (n: number): string => (n === 1 ? '' : 's');
  // The signed-in user is an admin: scopeRecords hands back every record.
  for (const l of d.leads) {
    if (!l || l.status === 'approved' || l.status === 'lost' || !l.followUpDate) continue;
    if (l.followUpDate < today) {
      if (!notifOn('lead-fu-overdue')) continue;
      const days = daysBetween(l.followUpDate, today);
      notifs.push({ id: 'lead-fu-overdue-' + l.id, priority: 1, icon: '📅', title: `Follow-up overdue: ${l.name}`, sub: `${days} day${s1(days)} past due · ${LEAD_STATUS_LABELS[l.status] || l.status}`, date: l.followUpDate, act: navTo('lead-detail', l.id) });
    } else if (l.followUpDate === today) {
      if (!notifOn('lead-fu-today')) continue;
      notifs.push({ id: 'lead-fu-today-' + l.id, priority: 2, icon: '📅', title: `Follow-up today: ${l.name}`, sub: `${LEAD_STATUS_LABELS[l.status] || l.status} · ${l.phone || '—'}`, date: today, act: navTo('lead-detail', l.id) });
    }
  }
  if (notifOn('lead-stale')) for (const l of d.leads) {
    if (!l || !isLeadStale(l)) continue;
    const days = daysBetween(l.stageChangedAt || l.createdAt || today, today);
    notifs.push({ id: 'lead-stale-' + l.id, priority: 3, icon: '⚠️', title: `Stale lead: ${l.name}`, sub: `${days} days in ${LEAD_STATUS_LABELS[l.status] || l.status} — no movement`, date: l.stageChangedAt || l.createdAt, act: navTo('lead-detail', l.id) });
  }
  for (const s of d.sampleCheckouts) {
    if (!s) continue;
    const status = s.returnedDate ? 'returned' : s.expectedReturn && s.expectedReturn < today ? 'overdue' : 'out';
    if (status === 'returned') continue;
    const who = s.leadId ? ((getLead(s.leadId) || {}).name || '') : (s.customerId ? ((getCustomer(s.customerId) || {}).name || '') : '');
    if (status === 'overdue') {
      if (!notifOn('sample-overdue')) continue;
      const days = daysBetween(s.expectedReturn, today);
      notifs.push({ id: 'sample-overdue-' + s.id, priority: 2, icon: '🎨', title: `Sample overdue: ${s.productName || 'sample'}`, sub: `${who || '—'} · ${days} day${s1(days)} past due`, date: s.expectedReturn, act: SAMPLES });
    } else if (s.expectedReturn) {
      if (!notifOn('sample-duesoon')) continue;
      const days = daysBetween(today, s.expectedReturn);
      if (days >= 0 && days <= notifLeadDays('sample-duesoon')) {
        const dueLabel = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
        notifs.push({ id: 'sample-duesoon-' + s.id, priority: 3, icon: '🎨', title: `Sample due ${dueLabel}: ${s.productName || 'sample'}`, sub: `${who || '—'} · expected back ${fmtDate(s.expectedReturn)}`, date: s.expectedReturn, act: SAMPLES });
      }
    }
  }
  // Past due = past the due date with money due NOW under the terms (index.html _invIsOverdue).
  if (notifOn('invoice-overdue')) for (const i of d.invoices) {
    if (!i || i.status === 'paid' || !invLate(i)) continue;
    const days = daysBetween(invLateFrom(i), today);
    const cu = getCustomer(i.customerId);
    notifs.push({ id: 'invoice-overdue-' + i.id, priority: 1, icon: '💰', title: `Invoice past due: ${i.number}`, sub: `${cu ? cu.name : '—'} · ${days} day${s1(days)} overdue · ${money(invDue(i).dueNow)} due`, date: i.dueDate, act: navTo('invoice-detail', i.id) });
  }
  const crewLabel = (id: unknown): string => (id ? ((d.contractors.find((c) => c.id === id) || {}).name || String(id)) : '⚠ no crew assigned');
  for (const j of d.jobs) {
    if (!j) continue;
    const cu = j.customerId ? getCustomer(j.customerId) : null;
    const cuName = cu ? cu.name : '';
    const addr = j.siteAddress || (cu && cu.address) || '';
    const primary = addr || cuName || j.number || 'Job';
    const subPrefix = (addr && cuName) ? `${cuName} · ${j.number}` : (addr ? j.number : (cuName ? j.number : ''));
    const sp = subPrefix ? subPrefix + ' · ' : '';
    const act = navTo('job-detail', j.id);
    if (j.status === 'scheduled' && j.scheduledDate && j.scheduledDate < today) {
      if (!notifOn('job-overdue')) continue;
      const days = daysBetween(j.scheduledDate, today);
      notifs.push({ id: 'job-overdue-' + j.id, priority: 1, icon: '🔨', title: `Job overdue: ${primary}`, sub: `${sp}scheduled ${days} day${s1(days)} ago — not yet complete`, date: j.scheduledDate, act });
      continue;
    }
    if (j.status === 'ready_to_schedule') {
      if (!notifOn('job-needs-schedule')) continue;
      notifs.push({ id: 'job-needs-schedule-' + j.id, priority: 2, icon: '🔨', title: `Schedule: ${primary}`, sub: `${sp}materials ready`, date: j.createdAt || today, act });
      continue;
    }
    if (j.status === 'scheduled' && j.scheduledDate === today) {
      if (!notifOn('job-today')) continue;
      notifs.push({ id: 'job-today-' + j.id, priority: 2, icon: '🔨', title: `Job today: ${primary}`, sub: `${sp}${crewLabel(j.crew)}`, date: today, act });
      continue;
    }
    if (['order_materials', 'materials_ordered', 'scheduled', 'in_progress'].includes(j.status) && j.scheduledDate && j.scheduledDate > today) {
      if (!notifOn('job-scheduled')) continue;
      const days = daysBetween(today, j.scheduledDate);
      if (days > notifLeadDays('job-scheduled')) continue;
      const dueLabel = days === 1 ? 'tomorrow' : `in ${days} day${s1(days)}`;
      notifs.push({ id: 'job-scheduled-' + j.id, priority: 3, icon: '🔨', title: `${primary} — ${dueLabel}`, sub: `${sp}${crewLabel(j.crew)}`, date: j.scheduledDate, act });
    }
  }
  for (const qq of d.quotes) {
    if (!qq || qq.status === 'approved' || qq.status === 'archived' || !qq.expirationDate) continue;
    const cu = getCustomer(qq.customerId);
    const cuName = cu ? cu.name : (qq.leadId ? ((getLead(qq.leadId) || {}).name || '') : '—');
    if (qq.expirationDate < today) {
      if (!notifOn('quote-expired')) continue;
      const days = daysBetween(qq.expirationDate, today);
      notifs.push({ id: 'quote-expired-' + qq.id, priority: 1, icon: '📝', title: `Quote expired: ${qq.number}`, sub: `${cuName} · ${days} day${s1(days)} past expiration · ${money(qq.total)}`, date: qq.expirationDate, act: navTo('quote-detail', qq.id) });
    } else {
      if (!notifOn('quote-expiring')) continue;
      const days = daysBetween(today, qq.expirationDate);
      if (days >= 0 && days <= notifLeadDays('quote-expiring')) {
        const dueLabel = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
        notifs.push({ id: 'quote-expiring-' + qq.id, priority: 2, icon: '📝', title: `Quote expiring ${dueLabel}: ${qq.number}`, sub: `${cuName} · expires ${fmtDate(qq.expirationDate)} · ${money(qq.total)}`, date: qq.expirationDate, act: navTo('quote-detail', qq.id) });
      }
    }
  }
  const me = phoneWorld().user.id;
  if (notifOn('task')) for (const t of d.tasks) {
    if (!t || t.status === 'completed') continue;
    // A note's reminder (kind 'note-reminder') and a job-attached task follow their own rules
    // (_nrBellItems, _jobTaskNotifyTargets); the sample shop has neither, so they are not ported.
    if (t.kind === 'note-reminder' || t.jobTask) continue;
    const dueStatus = taskDueStatus(t);
    const priority = dueStatus === 'overdue' ? 1 : (t.priority === 'high' ? 1 : (t.priority === 'medium' ? 2 : 3));
    const icon = dueStatus === 'overdue' ? '🔴' : (t.priority === 'high' ? '🔴' : (t.priority === 'medium' ? '🟡' : '✅'));
    const dueStr = t.dueDate ? fmtTaskDue(t) : 'No due date';
    let act = TASK_OPEN;
    if (t.linkType === 'quote' && t.linkId) act = navTo('quote-detail', t.linkId);
    else if (t.linkType === 'invoice' && t.linkId) act = navTo('invoice-detail', t.linkId);
    else if (t.linkType === 'lead' && t.linkId) act = navTo('lead-detail', t.linkId);
    else if (t.linkType === 'job' && t.linkId) act = navTo('job-detail', t.linkId);
    else if (t.linkType === 'customer' && t.linkId) act = navTo('customer-detail', t.linkId);
    let title = t.title, linked = '';
    if (t.linkType === 'job' && t.linkId) {
      const j = d.jobs.find((x) => x.id === t.linkId);
      if (j) { const cu = j.customerId ? getCustomer(j.customerId) : null; linked = j.siteAddress || (cu && cu.address) || (cu && cu.name) || j.number || ''; }
    } else if (t.linkType === 'customer' && t.linkId) {
      const cu = d.customers.find((c) => c.id === t.linkId);
      if (cu) linked = cu.address || cu.name || '';
    } else if (t.linkType === 'lead' && t.linkId) {
      const l = d.leads.find((x) => x.id === t.linkId);
      if (l) linked = l.address || l.name || '';
    }
    if (linked) {
      const core = String(title || '').replace(/\s+[—-]\s+WO-\d+\s+[—-]\s+.+$/, '').replace(/\s+[—-]\s+WO-\d+$/, '').replace(/\s+[—-]\s+INV-\d+$/, '').trim();
      title = core ? `${core} — ${linked}` : linked;
    }
    notifs.push({ id: 'task-' + t.id, priority, icon, title, sub: `${userLabel(t.assignedUserId)} · ${dueStr}${dueStatus === 'overdue' ? ' (OVERDUE)' : ''}`, date: t.dueDate || t.createdAt, act });
  }
  // Things that just happened, kept for the type's window and never about something you did yourself.
  const inWindow = (day: string, key: string): boolean => !!day && day <= today && daysBetween(day, today) <= notifLeadDays(key);
  const mine = myRepIds();
  const isMine = (r: Row | null): boolean => !!r && (mine.has(r.salesRepId) || mine.has(r.salesRepId2));
  const meEmail = String(phoneWorld().user.email || '').toLowerCase();
  if (notifOn('lead-assigned') && mine.size) for (const l of d.leads) {
    if (!l || !l.salesRepAssignedAt || !mine.has(l.salesRepId)) continue;
    if (l.status === 'approved' || l.status === 'lost') continue;
    if (me && l.salesRepAssignedBy === me) continue;
    const day = dateOnly(l.salesRepAssignedAt);
    if (!inWindow(day, 'lead-assigned')) continue;
    notifs.push({ id: 'lead-assigned-' + l.id, priority: 2, icon: '🙋', title: `Lead assigned to you: ${l.name || 'New lead'}`, sub: `${l.salesRepAssignedBy ? 'from ' + staffName(l.salesRepAssignedBy) : 'came in assigned to you'} · ${fmtDate(day)} · ${LEAD_STATUS_LABELS[l.status] || l.status}`, date: day, act: navTo('lead-detail', l.id) });
  }
  if (notifOn('quote-approved')) {
    const latest = new Map<string, Row>();
    d.quoteInteractions.forEach((r) => {
      if (!r || r.kind !== 'approved' || !r.quoteId) return;
      const pv = latest.get(r.quoteId);
      if (!pv || String(r.createdAt || '') > String(pv.createdAt || '')) latest.set(r.quoteId, r);
    });
    latest.forEach((r, qid) => {
      const q = d.quotes.find((x) => x && x.id === qid);
      if (!q || q.status !== 'approved') return;
      if (notifWhose('quote-approved') === 'mine' && !isMine(q)) return;
      const appBy = /^approved in the app by\s+(\S+)/i.exec(String(r.userAgent || ''));
      const byEmail = appBy ? appBy[1].toLowerCase() : '';
      if ((me && r.userId === me) || (meEmail && byEmail === meEmail)) return;
      const day = dateOnly(r.createdAt);
      if (!inWindow(day, 'quote-approved')) return;
      const staff = r.userId || appBy;
      const who = r.userId ? staffName(r.userId) : (appBy ? ((d.profiles.find((x) => String((x && x.email) || '').toLowerCase() === byEmail) || {}).name || byEmail) : '');
      const cu = q.customerId ? getCustomer(q.customerId) : null, cname = cu ? cu.name : (q.leadId ? ((getLead(q.leadId) || {}).name || '') : '');
      notifs.push({ id: 'quote-approved-' + r.id, priority: 2, icon: '🎉', title: `Quote approved: ${q.number}`, sub: `${cname ? cname + ' · ' : ''}${staff ? 'approved by ' + who + ' in the app' : 'approved by the customer online'} · ${money(q.total)}`, date: day, act: navTo('quote-detail', q.id) });
    });
  }
  if (notifOn('invoice-paid')) for (const i of d.invoices) {
    if (!i || i.status !== 'paid') continue;
    if (notifWhose('invoice-paid') === 'mine' && !isMine(i)) continue;
    const pays = ((i.payments || []) as Row[]).filter((p) => p && Number(p.amount) > 0 && p.date);
    if (!pays.length) continue;
    const last = pays.map((p) => ({ p, d: dateOnly(p.date) })).sort((a, b) => String(a.d).localeCompare(String(b.d)))[pays.length - 1];
    if (!inWindow(last.d, 'invoice-paid')) continue;
    if (me && last.p.by === me) continue;
    const cu = i.customerId ? getCustomer(i.customerId) : null;
    const how = last.p.stripePaymentIntentId ? 'paid online by card' : (last.p.by ? 'recorded by ' + staffName(last.p.by) : (last.p.method ? String(last.p.method).toLowerCase() : 'paid'));
    notifs.push({ id: 'invoice-paid-' + i.id + '-' + last.d, priority: 3, icon: '💵', title: `Invoice paid: ${i.number}`, sub: `${cu ? cu.name + ' · ' : ''}${money(i.total)} · ${how}`, date: last.d, act: navTo('invoice-detail', i.id) });
  }
  notifs.sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : String(a.date || '').localeCompare(String(b.date || ''))));
  return notifs.filter((n) => !cleared.has(n.id));
}
let notifMemo: Notif[] | null = null;
/** index.html getNotifications: less what the user dismissed or snoozed. */
function getNotifications(): Notif[] {
  if (notifMemo) return notifMemo;
  const dismissed = new Set<string>(Array.isArray(prefs().dismissedNotifications) ? prefs().dismissedNotifications : []);
  const snoozed = obj(prefs().snoozedNotifications);
  const snoozedNow = (id: string): boolean => !!snoozed[id] && new Date(snoozed[id]).getTime() > NOW_MS;
  return (notifMemo = generateNotifs().filter((n) => !dismissed.has(n.id) && !snoozedNow(n.id)));
}

/** How many notifications the bell counts (mobile.js bellCount). */
export function bellCount(): number {
  return getNotifications().length;
}

/** The Notifications sheet (mobile.js M.bell / bellRows): reminders first, then the bell's order. */
export function bellSheet(): Sheet {
  const all = getNotifications();
  const list = all.filter((n) => n.noteReminder).concat(all.filter((n) => !n.noteReminder));
  const rows = list.length ? '<ul class="m-bell-list">' + list.slice(0, 60).map((n) =>
    '<li class="m-bell-i' + (n.priority === 1 ? ' hot' : '') + (n.noteReminder ? ' nr' : '') + '"><button type="button" class="m-bell-go"' + n.act + '><span class="m-bell-ico" aria-hidden="true">' + n.icon + '</span>' +
    '<span class="m-bell-t"><b>' + esc(n.title) + '</b><small>' + esc(n.sub) + '</small></span></button></li>').join('') + '</ul>'
    : '<div class="m-empty m-bell-empty">' + ic('bell') + '<p>All caught up.</p></div>';
  return { title: 'Notifications', body: '<div>' + rows + '</div>' };
}

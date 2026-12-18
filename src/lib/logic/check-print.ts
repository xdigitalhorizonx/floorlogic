/**
 * The app's check-print.js (LFChecks), ported line for line: the one copy of the voucher-check
 * geometry. A US Letter sheet, check on top (0–3.5 in), two stubs (3.5–7 in, 7–10.5 in). Only the
 * date, payee, numeric amount, amount in words, the optional mailing block, the memo and, on each
 * stub, the jobs paid are printed. Never a routing/account number or MICR line, and never the check
 * number on the check panel (the stub header carries it as plain text).
 *
 * Coordinates are inches from the sheet's top-left; a field's (x, y) is the left edge and the top of
 * its line box (1.2 × fontPt tall, baseline 0.945 × fontPt down). The one-line fields shrink rather
 * than wrap, sized from Arial's advance widths. The site draws `sheetParts()` to scale for
 * 👁 Preview check; `render()` is the printed page, kept so the two cannot drift.
 */

export interface CheckPrintLine { label?: string; ref?: string; description?: string; amount: number }
export interface CheckPrintInput {
  checkNumber?: string;
  date?: string;
  payee?: string;
  payeeAddress?: string | string[];
  amount: number;
  memo?: string;
  lines?: CheckPrintLine[];
}
interface Pos { x: number; y: number }
interface Stub { top: number; height: number }
export interface CheckLayout {
  offsetX: number; offsetY: number;
  fields: { date: Pos; payee: Pos; amount: Pos; words: Pos; address: Pos; memo: Pos };
  stubs: Stub[];
  stubPadX: number; stubPadTop: number;
  fontPt: number; stubFontPt: number;
  showAddress: boolean; showStubCheckNumber: boolean; wordsPad: string;
}
type FieldName = keyof CheckLayout['fields'];

const SHEET_W = 8.5;
const CHECK_H = 3.5;
// Where each blank ENDS on the stock (x, inches): a field's width is this minus its x.
const RIGHT: Record<FieldName, number> = { date: 8.25, payee: 6.65, amount: 8.25, words: 7.6, address: 4.1, memo: 4.7 };
const LINE = 1.2;
const BASELINE = 0.945;
const ADDR_SCALE = 0.9;
const ADDR_LINE = 1.15;
const ADDR_MAX_LINES = 4;
const STUB_ROW = 1.4;
const STUB_GAP = 0.04;
const STUB_PAD_BOTTOM = 0.15;
const MIN_PT = 4;
const MIN_READABLE_PT = 6;

const DEFAULTS: CheckLayout = {
  offsetX: 0, offsetY: 0,
  fields: {
    date: { x: 7.0, y: 0.83 },
    payee: { x: 1.0, y: 1.33 },
    amount: { x: 7.0, y: 1.33 },
    words: { x: 0.5, y: 1.68 },
    address: { x: 1.0, y: 2.05 },
    // The memo sits a little above the stock's MEMO rule so its line, descenders included, ends
    // clear of the MICR band (the bottom 5/8 in, from 2.875 in) and below a four-line mailing block.
    memo: { x: 0.8, y: 2.66 },
  },
  stubs: [{ top: 3.5, height: 3.5 }, { top: 7.0, height: 3.5 }],
  stubPadX: 0.5, stubPadTop: 0.4,
  fontPt: 11, stubFontPt: 9.5,
  showAddress: true, showStubCheckNumber: true, wordsPad: '*',
};

export function defaultLayout(): CheckLayout { return JSON.parse(JSON.stringify(DEFAULTS)) as CheckLayout; }

// ── money and words ─────────────────────────────────────────────────────────

/** Whole cents, from one rounding, so dollars and cents never disagree ("and 100/100"). */
function centsOf(v: unknown): number {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

/** 69000 → "690.00" */
export function money(cents: number): string {
  const abs = Math.abs(cents);
  const c = abs % 100;
  const d = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (cents < 0 ? '-' : '') + d + '.' + (c < 10 ? '0' : '') + c;
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', ' thousand', ' million', ' billion', ' trillion'];

function under1000(n: number): string {
  const out: string[] = [];
  if (n >= 100) { out.push(ONES[Math.floor(n / 100)] + ' hundred'); n %= 100; }
  if (n >= 20) out.push(TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : ''));
  else if (n > 0) out.push(ONES[n]!);
  return out.join(' ');
}

function wordsOfCents(cents: number): string {
  let dollars = Math.floor(cents / 100);
  const c = cents % 100;
  const parts: string[] = [];
  for (let i = 0; dollars > 0; i++, dollars = Math.floor(dollars / 1000)) {
    if (dollars % 1000) parts.unshift(under1000(dollars % 1000) + SCALES[i]);
  }
  const text = parts.join(' ') || 'zero';
  return text.charAt(0).toUpperCase() + text.slice(1) + ' and ' + (c < 10 ? '0' : '') + c + '/100';
}

/** "Six hundred ninety and 00/100"; '' for a negative or unprintable amount. */
export function words(amount: number): string {
  const cents = centsOf(amount);
  if (!(cents >= 0) || Number(amount) < 0 || cents > Number.MAX_SAFE_INTEGER) return '';
  return wordsOfCents(cents);
}

// ── text ────────────────────────────────────────────────────────────────────

function str(v: unknown): string { return v === null || v === undefined ? '' : String(v).trim(); }
function esc(v: unknown): string {
  return String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
/** ISO day → MM/DD/YYYY, taken apart as text (a Date would slide it a day west of Greenwich). */
export function usDate(v: unknown): string {
  const m = str(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[2] + '/' + m[3] + '/' + m[1] : str(v);
}
function inch(n: number): string { return (Math.round(n * 10000) / 10000) + 'in'; }

// Advance widths of Arial / Helvetica / Liberation Sans, 1/1000 em, ASCII 32–126.
const ADV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015,
  667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611,
  278, 278, 278, 469, 556, 333,
  556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500,
  334, 260, 334, 584];
const ADV_OTHER = 700;

function emWidth(text: string): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i) - 32;
    w += c >= 0 && c < ADV.length ? ADV[c]! : ADV_OTHER;
  }
  return w / 1000;
}
/** The largest size, up to pt, at which text fits in widthIn (2% spare). */
function fitPt(text: string, widthIn: number, pt: number): number {
  const need = emWidth(text) * pt / 72 * 1.02;
  if (need <= widthIn) return pt;
  return Math.max(MIN_PT, Math.floor(pt * widthIn / need * 100) / 100);
}

// ── one check, made ready to print ──────────────────────────────────────────

function stubRowIn(L: CheckLayout): number { return L.stubFontPt * STUB_ROW / 72; }

/** How many job lines a stub holds (header, column heads and total take three rows). */
export function linesThatFit(L: CheckLayout = DEFAULTS): number {
  const row = stubRowIn(L);
  const room = Math.min(L.stubs[0]!.height, L.stubs[1]!.height) - L.stubPadTop - STUB_PAD_BOTTOM - STUB_GAP;
  return Math.max(0, Math.floor(room / row + 1e-9) - 3);
}

interface PLine { label: string; ref: string; description: string; cents: number }
interface Prepared {
  number: string; date: string; payee: string; memo: string; cents: number; words: string;
  address: string[]; lines: PLine[]; shown: PLine[]; more: number; other: number;
}

function widthOf(name: FieldName, pos: Pos): number { return Math.max(0.5, RIGHT[name] - pos.x); }

function prepare(c: CheckPrintInput, index: number, L: CheckLayout, fit: number, problems: string[]): Prepared {
  const p: Prepared = {
    number: str(c.checkNumber), date: usDate(c.date), payee: str(c.payee), memo: str(c.memo),
    cents: centsOf(c.amount), words: '', address: [], lines: [], shown: [], more: 0, other: 0,
  };
  const name = 'Check ' + (p.number || '#' + (index + 1) + ' in this run') + (p.payee ? ' (' + p.payee + ')' : '');
  if (!p.payee) problems.push(name + ': no payee name');
  else if (fitPt(p.payee, widthOf('payee', L.fields.payee), L.fontPt) < MIN_READABLE_PT) problems.push(name + ': the payee name is too long to print on one line');
  if (!(p.cents > 0)) problems.push(name + ': the amount must be more than zero');
  else if (p.cents > Number.MAX_SAFE_INTEGER) problems.push(name + ': the amount is too large to print');
  p.words = p.cents > 0 ? wordsOfCents(p.cents) : '';

  let addr = (Array.isArray(c.payeeAddress) ? c.payeeAddress : str(c.payeeAddress).split(/\r?\n/)).map(str).filter(Boolean);
  if (L.showAddress && addr.length) {
    if (addr[0]!.toLowerCase() !== p.payee.toLowerCase()) addr.unshift(p.payee);
    if (addr.length > ADDR_MAX_LINES) addr = addr.slice(0, ADDR_MAX_LINES - 1).concat(addr.slice(ADDR_MAX_LINES - 1).join(', '));
    p.address = addr;
  }

  p.lines = (c.lines || []).map((l) => ({ label: str(l.label), ref: str(l.ref), description: str(l.description), cents: centsOf(l.amount) || 0 }));
  const sum = p.lines.reduce((a, l) => a + l.cents, 0);
  if (p.lines.length && sum !== p.cents) p.other = p.cents - sum;

  const room = fit - (p.other ? 1 : 0);
  if (p.lines.length > room) {
    p.shown = p.lines.slice(0, Math.max(0, room - 1));
    p.more = p.lines.length - p.shown.length;
  } else {
    p.shown = p.lines;
  }
  return p;
}

// ── the check sheet ─────────────────────────────────────────────────────────

function at(pos: Pos): string { return 'left:' + inch(pos.x) + ';top:' + inch(pos.y); }

function fitted(name: FieldName, pos: Pos, text: string, pt: number, tail?: string): string {
  const w = widthOf(name, pos);
  return '<div class="f l" data-f="' + name + '" data-fit style="' + at(pos) + ';'
    + (tail === undefined ? 'max-width:' : 'width:') + inch(w) + ';font-size:' + fitPt(text, w, pt) + 'pt">'
    + '<span>' + esc(text) + '</span>' + (tail || '') + '</div>';
}

function wordsField(p: Prepared, L: CheckLayout): string {
  const pos = L.fields.words;
  const w = widthOf('words', pos);
  const pt = fitPt(p.words, w, L.fontPt);
  let tail = '';
  if (L.wordsPad) {
    const n = Math.floor((w * 72 / pt - emWidth(p.words)) / emWidth(L.wordsPad));
    tail = '<span class="pad">' + esc(new Array(Math.max(0, Math.min(400, n)) + 1).join(L.wordsPad)) + '</span>';
  }
  return fitted('words', pos, p.words, L.fontPt, tail);
}

function stubHtml(p: Prepared, L: CheckLayout, stub: Stub): string {
  const head = '<b>' + esc(p.payee) + '</b>' + (p.date ? ' \u00b7 ' + esc(p.date) : '')
    + (L.showStubCheckNumber && p.number ? ' \u00b7 Check ' + esc(p.number) : '');
  const rows = ['<div class="r hd"><div class="j">' + head + '</div><div class="a">$' + money(p.cents) + '</div></div>',
    '<div class="r th"><div class="j">Job</div><div class="w">WO</div><div class="d">Description</div><div class="a">Amount</div></div>'];
  p.shown.forEach((l) => {
    rows.push('<div class="r ln"><div class="j">' + esc(l.label) + '</div><div class="w">' + esc(l.ref)
      + '</div><div class="d">' + esc(l.description) + '</div><div class="a">' + money(l.cents) + '</div></div>');
  });
  if (p.more) {
    rows.push('<div class="r more"><div class="j">+ ' + p.more + ' more job' + (p.more === 1 ? '' : 's')
      + ' \u2014 see attached remittance</div></div>');
  }
  if (p.other) rows.push('<div class="r ln other"><div class="j">Other / unallocated</div><div class="a">' + money(p.other) + '</div></div>');
  rows.push('<div class="r tt"><div class="j">Total</div><div class="a">$' + money(p.cents) + '</div></div>');
  return '<div class="stub" style="left:' + inch(L.stubPadX) + ';top:' + inch(stub.top + L.stubPadTop)
    + ';width:' + inch(SHEET_W - 2 * L.stubPadX) + '">' + rows.join('') + '</div>';
}

function sheetHtml(p: Prepared, L: CheckLayout): string {
  const F = L.fields;
  const pt = L.fontPt;
  const out: string[] = [];
  out.push('<div class="f l" data-f="date" style="' + at(F.date) + ';max-width:' + inch(widthOf('date', F.date)) + '">' + esc(p.date) + '</div>');
  out.push(fitted('payee', F.payee, p.payee, pt));
  out.push(fitted('amount', F.amount, '**' + money(p.cents), pt));
  out.push(wordsField(p, L));
  if (p.address.length) {
    out.push('<div class="f addr" data-f="address" style="' + at(F.address) + ';width:' + inch(widthOf('address', F.address)) + '">'
      + p.address.map((line) => '<div class="l">' + esc(line) + '</div>').join('') + '</div>');
  }
  if (p.memo) out.push('<div class="f l memo" data-f="memo" style="' + at(F.memo) + ';max-width:' + inch(widthOf('memo', F.memo)) + '">' + esc(p.memo) + '</div>');
  L.stubs.forEach((stub) => { out.push(stubHtml(p, L, stub)); });
  return '<div class="sheet"><div class="ink" style="left:' + inch(L.offsetX) + ';top:' + inch(L.offsetY) + '">' + out.join('') + '</div></div>';
}

/** The remittance page, on plain paper, when the stub cannot hold every job. */
function remitHtml(p: Prepared, L: CheckLayout): string {
  const head = esc(p.payee) + (p.date ? ' \u00b7 ' + esc(p.date) : '')
    + (L.showStubCheckNumber && p.number ? ' \u00b7 Check ' + esc(p.number) : '') + ' \u00b7 $' + money(p.cents);
  const rows = p.lines.map((l) => '<tr><td>' + esc(l.label) + '</td><td>' + esc(l.ref) + '</td><td>' + esc(l.description) + '</td><td class="a">' + money(l.cents) + '</td></tr>');
  if (p.other) rows.push('<tr class="other"><td colspan="3">Other / unallocated</td><td class="a">' + money(p.other) + '</td></tr>');
  rows.push('<tr class="tt"><td colspan="3">Total</td><td class="a">$' + money(p.cents) + '</td></tr>');
  return '<div class="remit"><table>'
    + '<thead><tr class="sp"><td colspan="4"></td></tr>'
    + '<tr><th colspan="4" class="title">Remittance \u00b7 ' + head + '</th></tr>'
    + '<tr class="th"><th>Job</th><th>WO</th><th>Description</th><th class="a">Amount</th></tr></thead>'
    + '<tfoot><tr class="sp"><td colspan="4"></td></tr></tfoot>'
    + '<tbody>' + rows.join('') + '</tbody></table></div>';
}

function lineCss(selector: string, pt: number, line: number, baseline: number): string {
  const r = (n: number): string => Math.round(n * 100) / 100 + 'pt';
  return selector + '{font-size:' + r(pt) + ';height:' + r(pt * line) + '}'
    + selector + '::before{height:' + r(pt * baseline) + '}';
}

/** The page's own styles. `root` is the selector standing in for html/body (":host" in a shadow root). */
function css(L: CheckLayout, root = 'body'): string {
  const row = inch(stubRowIn(L));
  const addrPt = L.fontPt * ADDR_SCALE;
  return '@page{size:8.5in 11in;margin:0}'
    + 'html,body{margin:0;padding:0}'
    + root + '{font-family:Arial,Helvetica,"Liberation Sans",sans-serif;color:#000}'
    + '.sheet{position:relative;width:8.5in;height:11in;overflow:hidden;page-break-after:always;break-after:page}'
    + '.remit{page-break-after:always;break-after:page;padding:0 0.6in}'
    + '.sheet:last-child,.remit:last-child{page-break-after:auto;break-after:auto}'
    + '.ink{position:absolute;width:8.5in;height:11in}'
    + '.f{position:absolute}'
    + '.l{white-space:nowrap;overflow:hidden;line-height:0}.l::before{content:"";display:inline-block}'
    + lineCss('.f.l', L.fontPt, LINE, BASELINE)
    + lineCss('.addr .l', addrPt, ADDR_LINE, BASELINE - (LINE - ADDR_LINE))
    + '[data-f=amount],.a{font-variant-numeric:tabular-nums}'
    + '.addr .l,.memo{text-overflow:ellipsis}'
    + '.stub{position:absolute;font-size:' + L.stubFontPt + 'pt;line-height:1.25}'
    + '.r{display:flex;align-items:center;box-sizing:border-box;height:' + row + ';white-space:nowrap}'
    + '.r>div{min-width:0;overflow:hidden;text-overflow:ellipsis;padding-right:0.12in;box-sizing:border-box}'
    + '.r .j{flex:5 1 0}.r .w{flex:0 0 1.15in}.r .d{flex:6 1 0}.r .a{flex:0 0 1.1in;padding-right:0;text-align:right}'
    + '.hd{margin-bottom:' + inch(STUB_GAP) + '}.hd .a,.th,.tt{font-weight:bold}'
    + '.th{border-bottom:0.75pt solid #000}.tt{border-top:0.75pt solid #000}.more{font-style:italic}'
    + '.remit table{width:100%;border-collapse:collapse;font-size:10pt}'
    + '.remit thead{display:table-header-group}.remit tfoot{display:table-footer-group}'
    + '.remit tr{page-break-inside:avoid;break-inside:avoid}'
    + '.remit td,.remit th{text-align:left;vertical-align:top;padding:3pt 8pt 3pt 0}'
    + '.remit td:nth-child(2){white-space:nowrap}'
    + '.remit .a{text-align:right;padding-right:0;white-space:nowrap}'
    + '.remit .sp td{height:0.5in;padding:0}'
    + '.remit .title{font-size:12pt;padding-bottom:8pt}'
    + '.remit .th th{border-bottom:0.75pt solid #000}.remit .tt td{border-top:0.75pt solid #000;font-weight:bold}';
}

export interface CheckSheetParts { css: string; html: string; remittance: boolean }

/**
 * The checks as `render` lays them out, without the page around them: styles and sheets, for a
 * shadow root. Every check is vetted first; a problem throws, as printing does.
 */
export function sheetParts(checks: CheckPrintInput[], layout: CheckLayout = DEFAULTS, root = ':host'): CheckSheetParts {
  const L = layout;
  if (!checks.length) throw new Error('No checks to print.');
  const problems: string[] = [];
  const fit = linesThatFit(L);
  const ready = checks.map((c, i) => prepare(c, i, L, fit, problems));
  if (problems.length) throw new Error(problems.join('; ') + '.');
  const blocks: string[] = [];
  let remittance = false;
  ready.forEach((p) => {
    blocks.push(sheetHtml(p, L));
    if (p.more) { blocks.push(remitHtml(p, L)); remittance = true; }
  });
  return { css: css(L, root), html: blocks.join(''), remittance };
}

/** The printed page (LFChecks.render), title and all. */
export function render(checks: CheckPrintInput[], layout: CheckLayout = DEFAULTS, title = 'Checks'): string {
  const parts = sheetParts(checks, layout, 'body');
  return '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>' + esc(title) + '</title>'
    + '<style>' + parts.css + '</style></head><body>' + parts.html + '</body></html>';
}

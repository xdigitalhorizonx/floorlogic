import { describe, expect, it } from 'vitest';
import {
  approveQuote, builderMarginText, depositSplit, downPaymentDueLine, dueNowView, FIXED_LABOR_RULE, fixedLaborLineTotal, fixedLaborQty, fmtMoney,
  invoiceDueBasis, materialQtyFromInput, MONEY_RULES, MONEY_RULES_355EDA6, qtyExtra, shopTimeMs, sectionSubtotalPreTax, type QuoteLabor, type QuoteMaterial,
} from '../../src/lib/logic';
import {
  applyPrice, applyQty, applyTotal, customerTerms, downPaymentLine, initialState, lockedBannerText, mapTextRuns, phoneDates, quoteIcons, quoteTotals,
  renderSlots, richTagAction, safeRichStyle, sayFor, syncBundleCols, toggleCol, undoTitle, undoWhat, unlockedBannerText, LAB_QTY_PLACEHOLDER, validUntilOffer, type QmState,
} from '../../src/islands/quote-demo';
import { quoteSeed as seed, QT5981_NUMBER, QT5981_REP, QT5981_STREET, QT5981_TODAY } from '../../src/data/modules/quote';
import { chain, CHAIN_ADDRESS, CHAIN_REP, DEMO_TODAY, shop } from '../../src/data/sample-data';

// QT-5981 as the app computes it (offline render of landmark-flooring-app 355eda6, 2026-12-17): Grand
// Total $2,901.93, Sales Tax $93.67; approval makes WO-5981 (1 material, 3 labor) and IN-5981 (subtotal
// 2808.26, tax 93.67, total 2901.9300000000003, due 2027-01-17). The money rules follow the FIXED app
// (MONEY_RULES in src/lib/logic/money-rules.ts, provisional until that fix ships): one deposit rounding rule
// ($1,450.97 now, $1,450.96 on completion), margin without tax, a pre-tax section subtotal, a labor
// line typed 0 bills $0.

const fresh = (): QmState => initialState(seed);
const UI = (n = 0, r = 0) => ({ canUndo: n > 0, canRedo: r > 0, undoN: n, redoN: r, areasOpen: new Set<string>() });

/** The quote approved on the phone (locked), optionally converted to WO + IN. */
function lockedState(convert: boolean): QmState {
  const s = fresh();
  s.approval = { at: seed.approveDay };
  if (convert) {
    const t = toLines(s);
    s.converted = approveQuote(
      { number: QT5981_NUMBER, sections: [{ title: s.doc.title, kind: 'required', materials: t.materials, labors: t.labors }], taxRate: seed.quote.taxRate, taxExempt: false, paymentTerms: seed.quote.paymentTerms, downPaymentPct: 50,
        lead: { id: seed.lead.id, number: seed.lead.number, name: seed.lead.name, phone: seed.lead.phone, email: seed.lead.email, city: seed.lead.city, source: 'Phone', salesRepId: '', type: 'Retail' } },
      null, { job: 0, invoice: 0 }, seed.approveDay, FIXED_LABOR_RULE,
    );
  }
  return s;
}
function toLines(s: QmState) {
  const materials: QuoteMaterial[] = s.doc.materials.map((m) => ({ name: m.item, quantity: m.quantity, retailPrice: m.retailPrice, companyCost: m.companyCost, ...(m.style ? { style: m.style } : {}), ...(m.isBundle ? { isBundle: true } : {}), ...(m.bundleId ? { bundleId: m.bundleId } : {}) }));
  const labors: QuoteLabor[] = s.doc.labors.map((l) => ({ name: l.name, uom: l.uom, quantity: l.quantity, retailPrice: l.retailPrice, companyCost: l.companyCost, ...(l.bundleId ? { bundleId: l.bundleId } : {}) }));
  return { materials, labors };
}
const GB = 0; // Great Basin's index in materials (1 and 2 are the bundle headings)

describe('QT-5981 sample data', () => {
  it('is the app record: two bundle headings in materials, Great Basin under Materials, three labor lines under Labor', () => {
    const q = seed.quote;
    expect(q.number).toBe('QT-5981');
    expect(q.materials.filter((m) => m.isBundle).map((m) => [m.item, m.bundleId, m._order, m.areas])).toEqual([
      ['Materials', 'bndl-materials', 4, 'living room & bathroom'],
      ['Labor', 'bndl-labor', 6, 'living room & bathroom'],
    ]);
    const gb = q.materials[GB]!;
    expect([gb.item, gb.style, gb.matNum, gb.quantity, gb.retailPrice, gb.companyCost, gb.coveragePerUOM, gb.purchaseUOM, gb.coverageUOM, gb.bundleId]).toEqual(['Great Basin', 'Sand Mountain', 'MAT-0008', 334, 3.69, 1.21, 33.4, 'Carton', 'SqFt', 'bndl-materials']);
    expect(q.labors.map((l) => [l.name, l.uom, l.quantity, l.retailPrice, l.companyCost, l.bundleId])).toEqual([
      ['LVP installation', 'SqFt', 320, 3.69, 1.5, 'bndl-labor'],
      ['Remove and reinstall toilet', 'Each', 1, 75, 50, 'bndl-labor'],
      ['Tear out and dump floating floor', 'SqFt', 320, 1, 0.5, 'bndl-labor'],
    ]);
    expect([q.taxRate, q.taxCounty, q.paymentTerms, q.downPaymentPct, q.createdAt, q.expirationDate, q.salesRep]).toEqual([0.076, 'Carson City County', '50% Deposit / 50% on Completion', 50, '2026-12-17', '2027-01-16', QT5981_REP]);
    expect([seed.approveDay, new Date(seed.nowMs).toISOString().slice(0, 10)]).toEqual([QT5981_TODAY, QT5981_TODAY]);
  });

  it('keeps the public-site swaps: a .test e-mail and the Pinyon shop (with the app’s Website and License rows)', () => {
    expect(seed.lead.email).toBe('chuckmiller@example.test');
    expect(seed.lead.address).toBe(`${QT5981_STREET}, Carson City, Nevada 89701`);
    expect(seed.quote.siteAddress).toBe(seed.lead.address);
    expect(seed.shop).toEqual({ ...shop });
    expect([seed.shop.name, seed.shop.website, seed.shop.license]).toEqual(['Pinyon Flooring Co.', 'pinyon.test', 'NV #0074221']);
    expect(seed.lead.address).toBe('2085 East William Street, Carson City, Nevada 89701');
  });

  it('prints nothing of the real shop in any state (draft, approved, converted)', () => {
    const all = JSON.stringify(seed) + [fresh(), lockedState(false), lockedState(true)].map((s) => Object.values(renderSlots(seed, s)).join('')).join('');
    expect(all).not.toMatch(/landmark|\berick\b|\bAI\b|0088180|297-3236|Suite 10|landmarkflooringusa|chuckmiller123|gmail/i);
  });

  it('terms 7–9 are the app’s own preview text, cut at a whole word, with Pinyon’s name — nothing added', () => {
    const t = Object.fromEntries(seed.terms.map((x) => [x.id, x]));
    expect(t.t7!.body).toBe('<p>This Proposal constitutes the entire agreement. Pinyon Flooring Co. is not bound by any oral expression or representation made prior to, or …</p>');
    expect(t.t8!.body).toBe('<p>Refund &amp; Return Policy</p><p>This Refund &amp; Return Policy is incorporated into and made part of the Agreement between Pinyon Flooring Co. and the …</p>');
    expect(t.t9!.body).toBe('<p>“Customer-Supplied Materials” means any flooring, underlayment, adhesive, trim, transition, fastener, or other product furnished by Customer…</p>');
    // The builder previews them as the whole text (no second cut).
    const b = renderSlots(seed, fresh())['b-terms']!;
    expect(b).toContain('made prior to, or …</span>');
    expect(b).toContain('furnished by Customer…</span>');
  });
});

describe('QT-5981 money (the fixed app’s figures)', () => {
  it('totals: materials 1,232.46 + labor 1,575.80; tax 7.6% on materials only; total 2,901.93', () => {
    const t = quoteTotals(seed, fresh());
    expect([t.materials, t.labor, t.subtotal, t.tax, t.total]).toEqual([1232.46, 1575.8, 2808.26, 93.67, 2901.93]);
    expect(t.raw.tax).toBeCloseTo(93.66696, 9);
    expect(fmtMoney(t.raw.total)).toBe('$2,901.93');
    expect(t.taxLabel).toBe('Tax (7.6%)');
  });
  it('bundle headings carry no money, whatever their row says', () => {
    const s = fresh();
    for (const m of s.doc.materials) if (m.isBundle) { m.quantity = 0; m.retailPrice = 0; }
    expect(quoteTotals(seed, s).total).toBe(2901.93);
  });
  it('one deposit rule: the total to the cent, then 50% → $1,450.97 now, $1,450.96 on completion', () => {
    const t = quoteTotals(seed, fresh());
    expect(depositSplit(t.raw.total, 50)).toEqual({ total: 2901.93, pct: 50, deposit: 1450.97, remaining: 1450.96 });
    expect(downPaymentLine(t, 50)).toBe('→ $1,450.97 due upfront');
    expect(downPaymentLine(t, 0)).toBe('→ $0.00 due upfront');
    expect(downPaymentDueLine(2901.92696, 100)).toBe('→ $2,901.93 due upfront');
    expect(renderSlots(seed, fresh())['b-dep']).toContain('$1,450.97 due upfront');
  });
  it('SqFt snaps up to whole 33.4 SqFt cartons and re-totals', () => {
    expect(materialQtyFromInput(334, 33.4)).toBe(334);
    expect(materialQtyFromInput(320, 33.4)).toBe(334);
    expect(materialQtyFromInput(400, 33.4)).toBe(400.8);
    const s = fresh();
    s.doc.materials[GB]!.quantity = materialQtyFromInput(400, 33.4);
    const x = qtyExtra(s.doc.materials[GB] as never);
    expect(x && x.kind === 'cartons' ? x.hint.text : '').toBe('12 Cartons = 400.80 SqFt');
    const t = quoteTotals(seed, s);
    expect(fmtMoney(t.raw.materials)).toBe('$1,478.95');
    expect(fmtMoney(t.raw.tax)).toBe('$112.40');
    expect(fmtMoney(t.raw.total)).toBe('$3,167.15');
    expect(downPaymentLine(t, 50)).toBe('→ $1,583.58 due upfront');
  });
  it('labor edits change the total but never the tax', () => {
    const s = fresh();
    s.doc.labors[0]!.quantity = 400;
    const t = quoteTotals(seed, s);
    expect(fmtMoney(t.raw.labor)).toBe('$1,871.00');
    expect(fmtMoney(t.raw.tax)).toBe('$93.67');
    expect(fmtMoney(t.raw.total)).toBe('$3,197.13');
  });
  it('a labor line typed 0 bills $0; a blank one still bills 1 (fixed app)', () => {
    expect([fixedLaborQty({ quantity: 0 }), fixedLaborQty({ quantity: '' }), fixedLaborQty({ quantity: -2 })]).toEqual([0, 1, -2]);
    const s = fresh();
    s.doc.labors[1]!.quantity = 0;
    expect(fmtMoney(quoteTotals(seed, s).raw.labor)).toBe('$1,500.80');
    expect(renderSlots(seed, s)['b-sec']).toMatch(/id="qb-tot-lab-1"[^>]*value="0\.00"/);
    s.doc.labors[1]!.quantity = '';
    expect(fixedLaborLineTotal(s.doc.labors[1]!)).toBe(75);
    expect(fmtMoney(quoteTotals(seed, s).raw.labor)).toBe('$1,575.80');
  });
  it('margin without tax: 61.0% · $1,714.12 in the Grand Total panel', () => {
    const t = quoteTotals(seed, fresh());
    expect(builderMarginText(t)).toBe('61.0% · $1,714.12');
    expect(renderSlots(seed, fresh())['b-pop']).toContain('61.0% · $1,714.12');
    // What the app shows today (tax counted as profit) — kept only for the record.
    expect(`${t.appMargin.pct.toFixed(1)}% · ${fmtMoney(t.appMargin.profit)}`).toBe('62.3% · $1,807.79');
  });
  it('Section Totals: one pre-tax "<title> Subtotal" row ($2,808.26); tax shows once, in the TOTAL box', () => {
    const t = quoteTotals(seed, fresh());
    expect(sectionSubtotalPreTax(t.sections[0]!)).toBe(2808.26);
    const sec = renderSlots(seed, fresh())['b-sec']!;
    const st = sec.slice(sec.indexOf('qb-sectot-t'));
    expect(st).toContain('Materials &amp; Labor Subtotal</td><td class="qb-st-v num">$2,808.26');
    expect(st).not.toMatch(/Sales Tax|Tax \(/);
  });
});

describe('the shop’s number edits (the app’s setters)', () => {
  it('qty: blank stays blank, cartons snap up, the same cartons are no change, a negative is a credit', () => {
    const s = fresh();
    expect(applyQty(s.doc, 'mat:0', '320')).toBe(false); // 10 cartons = 334, already there
    expect(applyQty(s.doc, 'mat:0', '334')).toBe(false);
    expect(applyQty(s.doc, 'mat:0', '350')).toBe(true);
    expect(s.doc.materials[GB]!.quantity).toBe(367.4);
    expect(applyQty(s.doc, 'mat:0', '-2')).toBe(true);
    expect(s.doc.materials[GB]!.quantity).toBe(-2);
    expect(applyQty(s.doc, 'mat:0', '')).toBe(true);
    expect(s.doc.materials[GB]!.quantity).toBe('');
    expect(applyQty(s.doc, 'mat:0', 'x')).toBe(false);
    expect(applyQty(s.doc, 'lab:1', '-2')).toBe(true);
    expect(s.doc.labors[1]!.quantity).toBe(-2);
    expect(fmtMoney(quoteTotals(seed, s).raw.labor)).toBe('$1,350.80');
    expect(applyQty(s.doc, 'lab:9', '1')).toBe(false);
  });
  it('price: as typed (a negative is a credit); blank is $0; the same price is no change', () => {
    const s = fresh();
    expect(applyPrice(s.doc, 'lab:1', '75')).toBe(false);
    expect(applyPrice(s.doc, 'lab:1', '-75')).toBe(true);
    expect(s.doc.labors[1]!.retailPrice).toBe(-75);
    expect(applyPrice(s.doc, 'mat:0', '')).toBe(true);
    expect(s.doc.materials[GB]!.retailPrice).toBe(0);
  });
  it('total: the price follows when the line has a quantity above 0; otherwise nothing changes', () => {
    const s = fresh();
    expect(applyTotal(s.doc, 'mat:0', '500')).toBe(true);
    expect(s.doc.materials[GB]!.retailPrice).toBeCloseTo(500 / 334, 12);
    s.doc.materials[GB]!.quantity = '';
    const before = s.doc.materials[GB]!.retailPrice;
    expect(applyTotal(s.doc, 'mat:0', '900')).toBe(false);
    expect(s.doc.materials[GB]!.retailPrice).toBe(before);
    expect(applyTotal(s.doc, 'lab:1', '150')).toBe(true);
    expect(s.doc.labors[1]!.retailPrice).toBe(150);
    s.doc.labors[1]!.quantity = 0;
    expect(applyTotal(s.doc, 'lab:1', '300')).toBe(false);
    s.doc.labors[1]!.quantity = '';
    expect(applyTotal(s.doc, 'lab:1', '90')).toBe(true); // blank labor counts as 1
    expect(s.doc.labors[1]!.retailPrice).toBe(90);
  });
});

describe('the "in PDF" column pills', () => {
  it('a section column hides the same column in every bundle (_qbSyncBundleCols), keeping each bundle’s total setting', () => {
    const s = fresh();
    s.doc.materials[1]!.bundleCols!.footer = true;
    toggleCol(s.doc, 'price');
    expect(s.doc.cols.price).toBe(false);
    expect(s.doc.materials.filter((m) => m.isBundle).map((m) => [m.bundleCols!.price, m.bundleCols!.footer])).toEqual([[false, true], [false, false]]);
    const p = renderSlots(seed, s)['p-sec']!;
    expect(p).not.toContain('$3.69');
    expect(p).toContain('$1,232.46');
    toggleCol(s.doc, 'price');
    syncBundleCols(s.doc);
    expect(renderSlots(seed, s)['p-sec']).toContain('$3.69');
  });
  it('the pills stay live on a locked quote (spans in the app); paper inputs and buttons lock', () => {
    const sec = renderSlots(seed, lockedState(false))['b-sec']!;
    for (const c of ['desc', 'qty', 'price', 'total']) expect(sec).toMatch(new RegExp(`id="qm-col-${c}"(?![^>]*disabled)[^>]*>`));
    expect(sec).toMatch(/id="qm-sectot"(?![^>]*disabled)[^>]*>/);
    expect(sec).toMatch(/class="qb-info-btn"(?![^>]*disabled)/);
    expect(sec).toMatch(/id="qm-bnd-bndl-labor"[^>]*disabled/);
    expect(sec).toMatch(/id="qb-qty-mat-0"[^>]*disabled/);
    expect(sec).not.toContain('+ Add line item');
  });
});

describe('dates', () => {
  it('the phone prints q.html’s blanks: no Issued → blank; no Valid Until → Issued + 30 days', () => {
    expect(phoneDates({ createdAt: '2026-12-17', expirationDate: '2027-01-16' })).toEqual({ issued: 'Dec 17, 2026', validUntil: 'Jan 16, 2027' });
    expect(phoneDates({ createdAt: '2026-12-17', expirationDate: '' })).toEqual({ issued: 'Dec 17, 2026', validUntil: 'Jan 16, 2027' });
    expect(phoneDates({ createdAt: '', expirationDate: '2027-01-16' })).toEqual({ issued: '', validUntil: 'Jan 16, 2027' });
    expect(phoneDates({ createdAt: '', expirationDate: '' })).toEqual({ issued: '', validUntil: '' });
    const s = fresh();
    s.doc.createdAt = '';
    expect(renderSlots(seed, s)['p-dates']).toContain('ISSUED</span><span class="qq-r-val"></span>');
  });
  it('changing Issued offers Valid Until = Issued + 30 days, unless it already is (qbUpdateIssuedDate)', () => {
    expect(validUntilOffer('2026-12-20', '2027-01-16')).toEqual({ current: '2027-01-16', suggested: '2027-01-19' });
    expect(validUntilOffer('2026-12-17', '2027-01-16')).toBeNull();
    expect(validUntilOffer('2026-12-20', '')).toEqual({ current: '', suggested: '2027-01-19' });
    expect(validUntilOffer('', '2027-01-16')).toBeNull();
  });
});

describe('the header: Undo / Redo', () => {
  it('labelled buttons with the app’s tooltips and shortcuts; off when there is nothing to do', () => {
    const u0 = renderSlots(seed, fresh(), UI(0, 0))['b-undo']!;
    expect(u0).toMatch(/id="qm-undo"[^>]*disabled[^>]*title="Nothing to undo yet"[^>]*aria-keyshortcuts="Control\+Z"/);
    expect(u0).toMatch(/id="qm-redo"[^>]*disabled[^>]*title="Nothing to redo"/);
    expect(u0).toContain('<span class="hdr-undo-lbl">Undo</span>');
    expect(u0).toContain('<span class="hdr-undo-lbl">Redo</span>');
    const u2 = renderSlots(seed, fresh(), UI(2, 1))['b-undo']!;
    expect(u2).toMatch(/id="qm-undo"(?![^>]*disabled)[^>]*title="Undo the last change \(Ctrl\+Z\) — 2 to go back through"/);
    expect(undoTitle(1, 1)).toBe('Redo (Ctrl+Y) — put back what you just undid');
  });
  it('the undo toast names what changed (_undoWhat)', () => {
    const a = fresh().doc;
    const qty = fresh().doc; qty.materials[GB]!.quantity = 400.8;
    expect(undoWhat(a, qty)).toBe('a change to line items');
    const cols = fresh().doc; cols.cols.price = false;
    expect(undoWhat(a, cols)).toBe('a change to sections');
    const two = fresh().doc; two.labors[0]!.quantity = 1; two.docName = 'x';
    expect(undoWhat(a, two)).toBe('a change to line items and the name');
    const three = fresh().doc; three.labors[0]!.quantity = 1; three.docName = 'x'; three.downPct = 10;
    expect(undoWhat(a, three)).toBe('several changes');
    expect(undoWhat(a, fresh().doc)).toBe('a change');
  });
});

describe('the locked quote', () => {
  it('approved, nothing made yet: the fixed app’s banner words', () => {
    expect(lockedBannerText(false)).toBe('No work order or invoice has been made from it yet. 🔨 Create WO &amp; Invoice makes them from these line items. Click any section’s 🔒 icon to unlock and edit.');
    const b = renderSlots(seed, lockedState(false))['b-banner']!;
    expect(b).toContain('This quote is locked');
    expect(b).toContain('No work order or invoice has been made from it yet.');
    expect(b).not.toContain('qm-docs');
  });
  it('converted: the banner says so, and IN-5981 asks for the deposit by the one rounding rule', () => {
    expect(lockedBannerText(true)).toBe('The work order and invoice were made from these line items. Click any section’s 🔒 icon to unlock and edit — re-locking will submit a <strong>change order</strong> to the linked work order for review.');
    const s = lockedState(true);
    expect(invoiceDueBasis(s.converted!.invoice)).toBe(2901.93);
    const b = renderSlots(seed, s)['b-banner']!;
    expect(b).toContain('Due Now</span><b class="num">$1,450.97</b>');
    expect(b).toContain('50% deposit — remaining $1,450.96 due upon completion');
    expect(b).toContain('Created from QT-5981');
    expect(b).toContain('<span class="a-pill a-red">Unpaid</span>');
  });
});

describe('text stays text', () => {
  it('🔄 typed in a box stays in the box; only the builder’s own 🔄 labels become the icon (CODE-9)', () => {
    const s = lockedState(true);
    s.doc.siteAddressTitle = '🔄 Home';
    s.doc.materials[GB]!.item = '🔄 Great Basin';
    const out = renderSlots(seed, s);
    expect(out['b-site']).toContain('value="🔄 Home"');
    expect(out['b-site']!.match(/<input /g)!.length).toBe(4);
    expect(out['b-site']).toMatch(/data-say="property"[^>]*><svg/); // the property's "🔄 Change"
    expect(out['b-sec']).toContain('>🔄 Great Basin</textarea>');
    expect(mapTextRuns('<b title="x🔄">🔄</b><textarea>🔄</textarea>', (t) => t.replace(/🔄/g, 'R'))).toBe('<b title="x🔄">R</b><textarea>🔄</textarea>');
    expect(quoteIcons('<input value="🔄">')).toBe('<input value="🔄">');
  });
  it('the TOTAL box is a layout table (no fake caption row for assistive tech)', () => {
    const s = fresh();
    s.doc.showBreakdown = true;
    expect(renderSlots(seed, s)['b-total']).toMatch(/^<table class="qb-totbox" role="presentation"><tr><td colspan="2" class="qb-tb-sep">/);
  });
});

describe('Job Notes allow-list (paste, drop, the editor → the phone)', () => {
  it('keeps text formatting tags, unwraps links and unknown tags, drops active content with its text', () => {
    expect(['B', 'strong', 'EM', 'u', 'S', 'MARK', 'SPAN', 'BR', 'P', 'DIV', 'UL', 'OL', 'LI', 'H3'].map(richTagAction)).toEqual(Array(14).fill('keep'));
    expect(richTagAction('FONT')).toBe('span');
    expect(['SCRIPT', 'style', 'IFRAME', 'OBJECT', 'EMBED', 'svg', 'math', 'IMG', 'VIDEO', 'FORM', 'INPUT', 'TEXTAREA', 'TEMPLATE', 'BUTTON', 'LINK', 'META', 'BASE', 'NOSCRIPT'].map(richTagAction)).toEqual(Array(18).fill('drop'));
    expect(['A', 'TABLE', 'TD', 'X-EVIL', 'SECTION', 'IMAGE'].map(richTagAction)).toEqual(Array(6).fill('unwrap'));
  });
  it('style values must match strict patterns: anything with var(), url(), quotes, ; or ( outside a colour is dropped', () => {
    expect(safeRichStyle('font-size', '13px')).toBe('13px');
    expect(safeRichStyle('font-size', '13.5px')).toBe('13.5px');
    for (const bad of ['13em', '1000px', '2px', 'calc(1px)', '13px;color:red', 'var(--x)']) expect(safeRichStyle('font-size', bad)).toBe('');
    expect(safeRichStyle('background-color', 'rgb(254, 240, 138)')).toBe('rgb(254, 240, 138)');
    expect(safeRichStyle('background-color', 'rgba(0, 0, 0, 0)')).toBe('rgba(0, 0, 0, 0)');
    expect(safeRichStyle('color', '#1d4ed8')).toBe('#1d4ed8');
    for (const bad of ['rgb(var(--x, "\\"><img src=x onerror=alert(1)>"))', 'url(javascript:alert(1))', 'expression(alert(1))', 'red', 'rgb(1,2,3);x:y', 'rgb(1, 2, 3) url(x)']) {
      expect(safeRichStyle('color', bad)).toBe('');
      expect(safeRichStyle('background-color', bad)).toBe('');
    }
    expect(safeRichStyle('font-weight', 'bold')).toBe('bold');
    expect(safeRichStyle('font-weight', '700')).toBe('700');
    expect(safeRichStyle('font-weight', 'bold;x')).toBe('');
    expect(safeRichStyle('font-style', 'italic')).toBe('italic');
    expect(safeRichStyle('text-decoration-line', 'underline line-through')).toBe('underline line-through');
    expect(safeRichStyle('text-decoration-line', 'underline url(x)')).toBe('');
    expect(safeRichStyle('position', 'fixed')).toBe('');
    expect(safeRichStyle('background-image', 'url(x)')).toBe('');
  });
});

describe('toasts (one line each, honest about the demo)', () => {
  const s = fresh();
  it('Sales Rep 2, the bundle delete, PDF and the chat bubble say what the app does', () => {
    expect(sayFor('rep2', seed, s)).toBe('In the app this picks a second sales rep from your team — none is set on this sample.');
    expect(sayFor('bnd-delete', seed, s)).toBe('In the app this deletes the bundle and every line in it — it asks first.');
    expect(sayFor('pdf', seed, s)).toBe('PDF download is off in this demo.');
    expect(sayFor('chat', seed, s)).toMatch(/^Chat is off in this demo/);
    expect(sayFor('unapprove', seed, lockedState(false))).toBe('In the app an admin can take the approval back here — QT-5981 has no work order or invoice to remove yet.');
    expect(sayFor('unapprove', seed, lockedState(true))).toBe('In the app an admin can take the approval back here — its work order and invoice go to the Recycle Bin.');
  });
  it('every answer ends with a period', () => {
    const keys = ['back', 'customer', 'eye', 'version', 'share', 'save', 'settings', 'caspar', 'rep', 'rep2', 'terms-pick', 'view', 'change', 'property', 'bundle-all', 'add-bundle', 'section-menu', 'lock-off', 'lock-on', 'add-line', 'add-line:Labor', 'add-section', 'mat-info:0', 'lab-info:0', 'cost:mat:0', 'cost:lab:2', 'notes-add', 'wording', 'unapprove', 'pdf', 'chat', 'bnd-unbundle', 'bnd-desc', 'bnd-delete', 'nope'];
    for (const k of keys) expect(sayFor(k, seed, s), k).toMatch(/\.$/);
  });
});

describe('QT-5981 approval → WO-5981 + IN-5981', () => {
  const approved = () => lockedState(true).converted!;
  it('numbers come from the quote number; the toast is the app’s', () => {
    const r = approved();
    expect([r.workOrder.number, r.invoice.number]).toEqual(['WO-5981', 'IN-5981']);
    expect(r.toast).toBe('Quote QT-5981 approved! Work Order WO-5981 & Invoice IN-5981 created.');
  });
  it('the work order gets the lines without the bundle headings (_woFlattenLines)', () => {
    const r = approved();
    expect(r.workOrder.materials.map((c) => c.line.name)).toEqual(['Great Basin']);
    expect(r.workOrder.labors.map((c) => c.line.name)).toEqual(['LVP installation', 'Remove and reinstall toilet', 'Tear out and dump floating floor']);
    expect(r.workOrder.status).toBe('order_materials');
  });
  it('the invoice: 2,808.26 + 93.67 = 2,901.93 (stored in cents — fixed app), due the same day next month', () => {
    const r = approved();
    expect(r.invoice.lines.map((l) => l.desc)).toEqual(['Great Basin | Sand Mountain', 'LVP installation', 'Remove and reinstall toilet', 'Tear out and dump floating floor']);
    expect([r.invoice.subtotal, r.invoice.tax, r.invoice.total]).toEqual([2808.26, 93.67, 2901.93]);
    expect(r.invoice.raw.total).toBe(2901.93); // 355eda6 stored 2808.26 + 93.67 = 2901.9300000000003
    expect(r.invoice.dueDate).toBe('2027-01-17');
    expect(r.convertedLead?.customer.name).toBe('Chuck Miller');
  });
  it('the new invoice asks for $1,450.97 now and $1,450.96 on completion — the same split as the builder', () => {
    const inv = approved().invoice;
    const due = dueNowView({ total: invoiceDueBasis(inv), paid: 0, terms: inv.paymentTerms, downPaymentPct: 50, finalInvoice: false, createdAt: inv.createdAt }, seed.nowMs);
    expect(due.kind === 'due' ? [due.amount, due.sub] : due).toEqual(['$1,450.97', '50% deposit — remaining $1,450.96 due upon completion']);
    expect(depositSplit(inv.raw.total, 50).deposit).toBe(1450.97);
  });
});

describe('the customer page', () => {
  it('prints the terms get_quote_by_token sends: the enabled ones, else the shop’s default-on one', () => {
    expect(customerTerms(seed, []).map((t) => t.title)).toEqual(['Contract Agreement']);
    expect(customerTerms(seed, ['t1', 't4']).map((t) => t.title)).toEqual(['Floor Prep', 'No Subfloor Repairs']);
  });
  it('shows each bundle as its heading + itemised children, and the subtotal before tax', () => {
    const p = renderSlots(seed, fresh());
    expect(p['p-sec']).toContain('Materials — Areas: living room &amp; bathroom');
    expect(p['p-sec']).toContain('Labor — Areas: living room &amp; bathroom');
    expect(p['p-sec']).toMatch(/Great Basin<\/td><td class="qq-kid">Sand Mountain<\/td><td class="qq-kid qq-num">334<\/td><td class="qq-kid qq-num">SqFt<\/td><td class="qq-kid qq-num">\$3\.69<\/td><td class="qq-kid qq-num">\$1,232\.46/);
    expect(p['p-sec']).toContain('Materials &amp; Labor Subtotal</td><td class="num">$2,808.26');
    expect(p['p-bot']).toContain('Sales Tax</span><span class="num">$93.67');
    expect(p['p-bot']).toContain('TOTAL</span><span class="num">$2,901.93');
    // q.html in quote mode prints the payment terms, not a deposit amount.
    expect(Object.entries(p).filter(([k]) => k.startsWith('p-')).map(([, v]) => v).join('')).not.toMatch(/1,450\.9/);
  });
  it('a bundle shown with its total adds the "<name>: $x" line (bundleCols.footer)', () => {
    const s = fresh();
    s.doc.materials.find((m) => m.item === 'Labor')!.bundleCols!.footer = true;
    expect(renderSlots(seed, s)['p-sec']).toContain('Labor: $1,575.80');
  });
});

describe('wiring: one source for the story, one switch for the money', () => {
  it('the quote module reads the chain from sample-data', () => {
    expect(QT5981_STREET).toBe(CHAIN_ADDRESS.split(',')[0]);
    expect(QT5981_REP).toBe(CHAIN_REP.name);
    expect(QT5981_NUMBER).toBe(chain.quote.number);
    expect(QT5981_TODAY).toBe(DEMO_TODAY);
    expect(seed.approveDay).toBe(DEMO_TODAY);
    expect(new Date(seed.nowMs).toISOString().slice(0, 10)).toBe(DEMO_TODAY);
    expect(seed.nowMs).toBe(shopTimeMs(chain.times.converted));
  });
  it('MONEY_RULES_355EDA6 puts the quote builder back as well: 62.3% margin, 0 bills 1, a with-tax section subtotal', () => {
    const t = quoteTotals(seed, fresh());
    expect(builderMarginText(t, MONEY_RULES_355EDA6)).toBe('62.3% · $1,807.79');
    expect(builderMarginText(t, MONEY_RULES)).toBe('61.0% · $1,714.12');
    expect(fixedLaborQty({ quantity: 0 }, MONEY_RULES_355EDA6)).toBe(1);
    expect(fmtMoney(sectionSubtotalPreTax(t.sections[0]!, MONEY_RULES_355EDA6))).toBe('$2,901.93');
  });
});

describe('batch 3 (fixed app, quote-money-fixes ecb6e08)', () => {
  it('a blank labor quantity shows a grey "1" and bills once; typed 0 bills $0', () => {
    expect(LAB_QTY_PLACEHOLDER).toBe('1');
    const s = fresh();
    s.doc.labors[1]!.quantity = '';
    expect(renderSlots(seed, s)['b-sec']).toMatch(/id="qb-qty-lab-1"[^>]*value=""[^>]*placeholder="1"/);
    expect(fixedLaborLineTotal(s.doc.labors[1]!)).toBe(75);
    expect(renderSlots(seed, s)['b-sec']).toMatch(/id="qb-qty-mat-0"[^>]*placeholder="0"/);
  });
  it('unlocking an approved quote with no work order says no change order is made', () => {
    expect(unlockedBannerText(false)).toBe('Re-lock it when you are done (click any section’s 🔓 icon). No work order is linked yet, so no change order is made.');
    const s = fresh();
    s.approval = { at: seed.approveDay };
    expect(sayFor('lock-on', seed, s)).toContain('No work order is linked yet, so no change order is made.');
    expect(sayFor('lock-on', seed, lockedState(true))).toContain('makes a change order for the linked work order to review');
    expect(sayFor('lock-on', seed, lockedState(true))).not.toMatch(/generated/);
  });
});

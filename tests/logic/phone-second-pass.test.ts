// The phone's second pass: Caspar's start view and her own page, the three editors, the per-note
// Remind / assign, the bell's approval row and the sales reps list (mobile.js / caspar.js 2f5ba24).
import { describe, expect, it } from 'vitest';
import { phonePayload } from '../../src/lib/phone-app/render';
import { systemSalesReps } from '../../src/lib/phone-app/html';
import { mqTotals, sectionHtml } from '../../src/lib/phone-app/screens-projects';
import { phoneWorld } from '../../src/data/phone-app/world';
import { thread } from '../../src/data/sample-data';
import { fmtMoney } from '../../src/lib/logic';

const P = phonePayload();
const unesc = (s: string): string => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const textOf = (html: string): string => unesc(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
/** Each section header's total, in order (the <span> in .m-qsec-hd). */
const headTotals = (html: string): number[] => [...html.matchAll(/<div class="m-qsec-hd">[\s\S]*?<span>([^<]*)<\/span>/g)].map((m) => Number(unesc(m[1]!).replace(/[$,]/g, '')));
const ASKS = ['What do I have today?', 'Make an invoice for a work order', 'Send an invoice', 'Schedule an install', 'Who owes us money?'];

describe('Caspar', () => {
  it('opens on her start view, in the app’s words', () => {
    for (const html of [P.caspar, P.screens.caspar.m]) {
      const t = textOf(html);
      expect(html).toContain('data-view="start"');
      expect(t).toContain('Hi Dale, I’m Caspar.');
      expect(t).toContain('I’m your assistant in the app. Ask me to find something, change it or send it — or build a quote with me.');
      expect(t).toContain('Talk to Caspar Say what you need. I’ll ask questions and talk back.');
      expect(t).toContain('Scan a written quote Take a photo of a paper quote. I’ll read it and check the math.');
      expect(t).toContain('Rather type? Chat with Caspar instead');
      expect(t).toContain('Or tap one to start');
      for (const q of ASKS) expect(t).toContain(q);
      expect(t).toContain('Beta Quotes still open in the quote builder for you to check and save. Other changes save right away. Sending, payments, approvals and deletes always ask you first.');
      expect(t).not.toMatch(/\bAI\b/);
    }
    expect(P.caspar).toContain('class="csp csp-panel csp-sheet"');
    expect(P.screens.caspar.m).toContain('<div id="caspar-host" class="m-caspar"><div class="csp csp-mobile"');
    // "Rather type?" turns to the work view, at rest.
    expect(P.caspar).toContain('data-csp-type');
    expect(textOf(P.cspWork)).toContain('Ready when you are');
    expect(textOf(P.cspWork)).toContain('Start talking');
  });
  it('has her own page, lit on her tab, which “Build quote with Caspar” opens', () => {
    const s = P.screens.caspar;
    expect(s.t).toBe('csp');
    expect(textOf(s.m)).toContain('Caspar Beta · your assistant in the app');
    expect(P.tabs.csp).toMatch(/class="m-tab m-tab-csp on" data-caspar aria-label="Talk to Caspar" aria-current="page"/);
    expect(P.tabs.ops).not.toContain('m-tab-csp on');
    expect(P.sheets.create.body).toMatch(/data-tab="caspar"><svg[^]*?<b>Build quote with Caspar<\/b>/);
    expect(P.sheets.create.body).not.toContain('data-caspar');
  });
  it('has her round button for the screens without tabs', () => {
    expect(P.fab).toContain('id="m-csp-fab"');
    expect(P.fab).toContain('aria-label="Talk to Caspar"');
  });
});

describe('the editors', () => {
  const build = P.screens['build/qt-5981'], draft = P.screens['build/qt-330'];
  const inv = P.screens['inv-edit/in-5981'], wo = P.screens['wo-edit/wo-5981'];
  it('are drawn for QT-5981, QT-330, IN-5981 and WO-5981, docked and without tabs', () => {
    for (const s of [build, draft, inv, wo]) { expect(s).toBeTruthy(); expect(s.x).toBe(1); expect(s.b).toBe(1); expect(s.f).toContain('m-bld-bar'); }
    expect([build.n, draft.n, inv.n, wo.n]).toEqual(['Edit QT-5981', 'Edit QT-330', 'Edit IN-5981', 'Edit WO-5981']);
  });
  it('the builder: the approved-and-unlocked banner, the lines, the margin', () => {
    expect(textOf(build.m)).toContain('This quote is approved and unlocked. After you save, lock it again on the quote so the changes reach the work order.');
    // As the app's phone prints it: the margin to the whole percent, no dollars (mobile.js scrBuild).
    expect(textOf(build.m)).toContain('Cost $1,094.14 · Margin 61% ');
    expect(textOf(build.m)).not.toContain('61.0%');
    expect(textOf(build.m)).toContain('Show on the PDF');
    expect(textOf(build.m)).toContain('Line items 4');
    expect(textOf(build.f || '')).toContain('Total $2,901.93');
    expect(build.f).toContain('data-sheet="totals/qt-5981"');
    expect(textOf(draft.m)).not.toContain('approved and unlocked');
    expect(textOf(draft.m)).toContain('Lead · tap to change');
  });
  it('QT-330: the floor options carry the measured cartons, and the totals are the quote’s own', () => {
    const q = phoneWorld().data.quotes.find((r) => r.id === 'qt-330')!;
    const floor = q.materials.filter((m: { _section?: number }) => (m._section || 0) === 0);
    expect(floor.map((m: { quantity: number }) => m.quantity)).toEqual(thread.quote.sections[0]!.materials.map((m) => m.quantity));
    expect(floor.every((m: { quantity: number; totalPrice: number }) => m.quantity > 0 && m.totalPrice > 0)).toBe(true);
    expect(q.sections[0]).toMatchObject({ multipleChoice: true });
    const t = mqTotals(q);
    expect([t.subtotal, t.tax, t.total]).toEqual([thread.quote.totalsAtSend.subtotal, thread.quote.totalsAtSend.tax, thread.quote.totalsAtSend.total]);
    expect([q.subtotal, q.tax, q.total]).toEqual([t.subtotal, t.tax, t.total]);
    expect(textOf(draft.m)).toContain(`Cost ${fmtMoney(t.cost)} · Margin ${Math.round(((t.subtotal - t.cost) / t.subtotal) * 100)}% `);
    expect(textOf(draft.f || '')).toContain(`Total ${fmtMoney(t.total)}`);
    expect(textOf(draft.m)).not.toMatch(/\b0(\.00)? SqFt/);
  });
  it('QT-330: the "Customer picks one" header counts the live row only, not every option', () => {
    const q = phoneWorld().data.quotes.find((r) => r.id === 'qt-330')!;
    const floor = q.materials.filter((m: { _section?: number }) => (m._section || 0) === 0);
    expect(floor.length).toBe(3);
    // No pick yet: the shop's default, the section's first material (Good).
    expect(q.sections[0].chosenRowKey).toBeNull();
    const live = Math.round(floor[0].quantity * floor[0].retailPrice * 100) / 100;
    const every = Math.round(floor.reduce((a: number, m: { quantity: number; retailPrice: number }) => a + m.quantity * m.retailPrice, 0) * 100) / 100;
    expect(every).toBeGreaterThan(live);
    const t = mqTotals(q);
    for (const key of ['quote/qt-330', 'build/qt-330']) {
      const html = P.screens[key].m;
      expect(textOf(html)).toContain(`Customer picks one ${fmtMoney(live)}`);
      expect(textOf(html)).not.toContain(fmtMoney(every));
      // The required sections' headers add up to the subtotal; the optional stairs stay apart.
      const [floorHead, install, stairs] = headTotals(html);
      expect(floorHead).toBe(live);
      expect(Math.round((floorHead! + install!) * 100) / 100).toBe(t.subtotal);
      expect(stairs).toBe(t.optional);
    }
  });
  it('a "Customer picks one" header follows the pick, a bundle with its lines; other sections count every line', () => {
    const q = {
      taxRate: 0.076,
      sections: [{ title: 'Floor', multipleChoice: true, chosenRowKey: null as string | null }, { title: 'Install' }],
      materials: [
        { _section: 0, item: 'Option A', quantity: 10, retailPrice: 5, companyCost: 3 },
        { _section: 0, item: 'Option B', isBundle: true, bundleId: 'b1', quantity: 0, retailPrice: 0 },
        { _section: 0, item: 'B tile', bundleId: 'b1', quantity: 20, retailPrice: 6, companyCost: 4 },
        { _section: 1, item: 'Base', quantity: 100, retailPrice: 2, companyCost: 1 },
      ],
      labors: [
        { _section: 0, name: 'B install', bundleId: 'b1', quantity: 20, retailPrice: 3, companyCost: 2 },
        { _section: 1, name: 'Haul-off', quantity: 1, retailPrice: 50, companyCost: 30 },
      ],
    };
    const heads = (): number[] => q.sections.map((s, i) => headTotals(sectionHtml(q, s, i))[0]!);
    // No pick: the first material (Option A, 10 × $5).
    expect(heads()).toEqual([50, 250]);
    expect(mqTotals(q).subtotal).toBe(300);
    // The customer picks the bundle (mat-1): its tile and its labor count, Option A does not.
    q.sections[0]!.chosenRowKey = 'mat-1';
    expect(heads()).toEqual([180, 250]);
    expect(mqTotals(q).subtotal).toBe(430);
    q.sections[0]!.chosenRowKey = 'mat-0';
    expect(heads()).toEqual([50, 250]);
    // Not a Pick One section: every line counts, as before.
    q.sections[0] = { title: 'Floor', multipleChoice: false, chosenRowKey: null } as never;
    expect(heads()).toEqual([230, 250]);
  });
  it('QT-5981’s Edit asks to unlock first; QT-330’s opens the builder; IN-5981 and WO-5981 open theirs', () => {
    expect(P.screens['quote/qt-5981'].h).toContain('data-sheet="unlock/qt-5981"');
    expect(P.screens['quote/qt-5981'].m).toContain('data-sheet="unlock/qt-5981"');
    const sh = P.sheets['unlock/qt-5981'];
    expect(sh.title).toBe('QT-5981 is locked');
    expect(textOf(sh.body)).toContain('The work order and invoice were made from these lines. Unlock it to edit. When you lock it again, your saved changes go to the work order as a change order to review.');
    expect(sh.body).toMatch(/data-go="build\/qt-5981" data-toast="In the app[^"]*">Unlock and edit/);
    expect(P.screens['quote/qt-330'].m).toContain('data-go="build/qt-330"');
    expect(P.screens['invoice/in-5981'].m).toContain('data-go="inv-edit/in-5981"');
    expect(P.screens['work-order/wo-5981'].m).toContain('data-go="wo-edit/wo-5981"');
  });
  it('the invoice and work order editors', () => {
    expect(textOf(inv.m)).toContain('Balance');
    expect(textOf(inv.f || '')).toContain('Total $2,901.93');
    expect(textOf(wo.m)).toContain('Install list');
    expect(textOf(wo.f || '')).toContain('WO-5981 Not scheduled');
    expect(wo.m).toContain('<option value="" selected>Not assigned</option>');
  });
  it('a line opens its sheet (M.editLine): the line as saved, its total and what it costs the shop', () => {
    const keysOf = (html: string): string[] => [...html.matchAll(/<button type="button" class="m-li[^"]*" data-sheet="([^"]+)"/g)].map((m) => m[1]!);
    const keys: Record<string, string[]> = { 'qt-5981': keysOf(build.m), 'qt-330': keysOf(draft.m), 'in-5981': keysOf(inv.m) };
    expect(Object.values(keys).map((k) => k.length)).toEqual([4, 9, 4]);
    for (const [id, ks] of Object.entries(keys)) for (const k of ks) { expect(k.startsWith('line/' + id + '/')).toBe(true); expect(P.sheets[k]).toBeTruthy(); }
    for (const s of [build, draft, inv]) expect(s.m).not.toMatch(/class="m-li[^"]*" data-toast/);
    const text = (k: string): string => textOf(P.sheets[k]!.body);
    const costOf = (k: string): string => (/Cost (\$[\d,.]+ · Margin (\d+%|—))/.exec(text(k)) || [])[1] || '';
    // QT-5981's LVP, in its Materials bundle.
    const gb = P.sheets['line/qt-5981/m0']!;
    expect(gb.title).toBe('Material');
    expect(gb.body).toContain('<input name="name" value="Great Basin" readonly');
    expect(gb.body).toContain('>Sand Mountain</textarea>');
    expect(gb.body).toMatch(/name="qty"[^>]* value="334" readonly/);
    expect(gb.body).toMatch(/name="price"[^>]* value="3.69" readonly/);
    expect(gb.body).toContain('<option value="bndl-materials" selected>Materials</option>');
    expect(text('line/qt-5981/m0')).toContain("Where this line's work is. Its own Areas win over the bundle's. Quantity (SqFt) Price / SqFt Rounds up to full cartons of 33.4 SqFt. Line total $1,232.46 Cost $404.14 · Margin 67% Bundle");
    // Each line: quantity × the shop's cost, and (price − cost) ÷ price to the whole percent.
    expect(keys['qt-5981']!.map(costOf)).toEqual(['$404.14 · Margin 67%', '$480.00 · Margin 59%', '$50.00 · Margin 33%', '$160.00 · Margin 50%']);
    expect(keys['in-5981']!.map(costOf)).toEqual(keys['qt-5981']!.map(costOf));
    expect(keys['qt-330']!.map(costOf)).toEqual([
      '$2,540.06 · Margin 40%', '$2,699.60 · Margin 40%', '$4,210.71 · Margin 39%', '$169.20 · Margin 49%',
      '$1,231.20 · Margin 40%', '$364.80 · Margin 38%', '$248.39 · Margin 43%', '$40.59 · Margin 50%', '$130.00 · Margin 38%',
    ]);
    // The lines that count (the floor's default pick and the install; not the other picks or the
    // optional stairs) add up to the builder's Cost.
    const q330 = phoneWorld().data.quotes.find((r) => r.id === 'qt-330')!;
    const counted = ['line/qt-330/m0', 'line/qt-330/m3', 'line/qt-330/l0', 'line/qt-330/l1'].map((k) => Number(costOf(k).split(' ')[0]!.replace(/[$,]/g, '')));
    expect(fmtMoney(counted.reduce((a, b) => a + b, 0))).toBe(fmtMoney(mqTotals(q330).cost));
    // The carpet off the roll: its length and the roll's width, as the app's rolled lines have them.
    const cp = P.sheets['line/qt-330/m4']!;
    expect([...cp.body.matchAll(/name="(length-ft|length-in|width-ft|width-in|qty)"[^>]* value="([^"]*)"/g)].map((m) => m[1] + '=' + m[2])).toEqual(['length-ft=14', 'length-in=6', 'width-ft=12', 'width-in=', 'qty=19.33']);
    expect(text('line/qt-330/m4')).toContain('Roll width (ft) + inches Type SqYd or a length — the other fills in. Quantity (SqYd) Price / SqYd Line total $432.99');
    // A labor line: its own description, no bundle to pick on QT-330, and Remove names the quote.
    const st = P.sheets['line/qt-330/l2']!;
    expect(st.title).toBe('Labor');
    expect(st.body).toContain('>Per step</textarea>');
    expect(st.body).not.toContain('name="bundle"');
    expect(text('line/qt-330/l2')).toContain("Where this line's work is. Printed under the line on the customer copy.");
    expect(st.body).toContain('data-toast="In the app this removes Stair install from QT-330."');
    expect(P.sheets['line/in-5981/m0']!.body).toContain('data-toast="In the app this removes Great Basin from IN-5981."');
  });
  it('a line’s sheet changes nothing: its fields, picker and switch say what they do in the app; Done closes it', () => {
    const bodies = Object.entries(P.sheets).filter(([k]) => k.startsWith('line/')).map(([, s]) => s.body);
    expect(bodies.length).toBe(17);
    const html = bodies.join('');
    const fields = [...html.matchAll(/<(input|textarea)\b[^>]*>/g)].map((m) => m[0]);
    expect(fields.length).toBeGreaterThan(100);
    for (const f of fields) expect(f).toMatch(/^<input type="checkbox" name="hidden" data-toast="In the app| readonly data-toast="In the app/);
    const ro = [...html.matchAll(/data-ro-toast="([^"]*)"/g)].map((m) => unesc(m[1]!));
    expect(ro.length).toBe(8);
    expect(ro.filter((t) => !t.startsWith('In the app'))).toEqual([]);
    expect(html).not.toContain('<form');
    for (const b of bodies) expect(b).toContain('<button type="button" class="m-btn primary" data-close>');
  });
  it('change nothing: every field is read-only and says what it does in the app', () => {
    const html = [build, draft, inv, wo].map((s) => s.m + s.f).join('');
    const fields = [...html.matchAll(/<(input|textarea)\b[^>]*>/g)].map((m) => m[0]);
    expect(fields.length).toBeGreaterThan(20);
    for (const f of fields) expect(f).toMatch(/ readonly data-toast="In the app| disabled/);
    const ro = [...html.matchAll(/data-ro-toast="([^"]*)"/g)].map((m) => unesc(m[1]));
    expect(ro.length).toBeGreaterThan(5);
    expect(ro.filter((t) => !t.startsWith('In the app'))).toEqual([]);
    expect(html).not.toContain('contenteditable');
  });
});

describe('notes and the bell', () => {
  it('each note of a lead has its ⏰ Remind / assign', () => {
    const m = P.screens['lead/ld-16'].m;
    expect(m).toContain('<li data-nr-note="#1">');
    expect((m.match(/<div class="m-nr-row"><button type="button" class="nr-add"/g) || []).length).toBe(2);
  });
  it('QT-5981’s approval reads as the app’s customer-approval notification', () => {
    expect(P.sheets.bell.body).toContain('data-go="quote/qt-5981"><span class="m-bell-ico" aria-hidden="true">🎉</span><span class="m-bell-t"><b>Quote approved: QT-5981</b><small>Chuck Miller · approved by the customer online · $2,901.93</small>');
  });
  it('the sales reps come from the people whose role is sales rep (_deriveSalesReps)', () => {
    expect(systemSalesReps().map((r) => r.name)).toEqual(['Dale Whitaker', 'Jeff Bozos', 'Marisol Vega']);
  });
});

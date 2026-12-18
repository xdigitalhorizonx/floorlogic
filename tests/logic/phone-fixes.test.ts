// The phone in "On the road": the fixes of the December pass (reps list, one clock, the eye
// badge, QT-5981 from the shared chain, tab memory, the chip-row wheel, the calendar's
// announcement, the screens file's checks, one h1, field names, colours, the dates rule).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';
import { CAPTION, dayAnnouncement, navMemory, payloadProblem, sidewaysWheel } from '../../src/lib/phone-app/chrome';
import { NOW_MS, systemSalesReps } from '../../src/lib/phone-app/html';
import { payloadVersion, phonePayload, phoneShell } from '../../src/lib/phone-app/render';
import { freshPhoneWorld, phoneWorld } from '../../src/data/phone-app/world';
import { QT5981_ADDRESS, QT5981_LEAD, QT5981_MOMENTS, QT5981_QUOTE, QT5981_REP, shopTime } from '../../src/data/phone-app/qt5981';
import { chain, CHAIN_ADDRESS, CHAIN_REP } from '../../src/data/sample-data';
import { HOME_FAQ } from '../../src/data/faq';
import { loadPayload } from '../../src/islands/phone-app';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (f: string) => readFileSync(path.join(ROOT, f), 'utf8');
const P = phonePayload();
const W = phoneWorld();
const attr = (html: string, name: string) => [...html.matchAll(new RegExp(' ' + name + '="([^"]*)"', 'g'))].map((m) => m[1]);

describe('one reps list (the app fills data.systemSalesReps from the crew when Settings has none)', () => {
  it('is the active sales reps, each once, by name', () => {
    expect(systemSalesReps().map((r) => r.name)).toEqual(['Dale Whitaker', 'Jeff Bozos', 'Marisol Vega']);
    const ids = W.data.contractors.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("puts Dale's site surveys on the calendar's Mine", () => {
    const { mine, company } = P.calendar.days;
    const dale = W.data.leads.filter((l) => l.salesRepId === W.user.repId && l.siteSurveyDate).map((l) => String(l.siteSurveyDate).slice(0, 10));
    const shown = dale.filter((d) => company[d]);
    expect(shown.length).toBeGreaterThan(0);
    for (const d of shown) expect(mine[d], d).toBeTruthy();
  });
  it("finds a rep's leads and customers by the rep's name", () => {
    const marisol = (key: string) => attr(P.screens[key].m, 'data-q').filter((q) => q.includes('marisol vega')).length;
    const hers = (rows: Array<Record<string, unknown>>) => rows.filter((r) => r.salesRepId === 'ct-rep-2').length;
    expect(marisol('leads?f=all')).toBeGreaterThan(0);
    expect(marisol('customers')).toBe(hers(W.data.customers));
  });
});

describe('one clock: 12:23 PM in Carson City on Thu Dec 17 (chain.times.phoneClock)', () => {
  it('is the chain clock', () => {
    expect(chain.times.phoneClock).toBe('2026-12-17T12:23');
    expect(NOW_MS).toBe(Date.parse('2026-12-17T12:23:00-08:00'));
    expect(shopTime('2026-07-01T09:00')).toBe('2026-07-01T09:00:00-07:00');
  });
  it("QT-5981's badge: viewed twice, last at 11:40, 43 minutes before the clock", () => {
    const m = P.screens['quote/qt-5981'].m;
    expect(m).toContain('title="Customer last viewed Dec 17, 11:40 AM — click for the full history"');
    expect(m).toContain('<span class="doc-eye-lbl">Viewed 2×</span>');
    expect(m).toContain('<span class="doc-eye-when">43m ago</span>');
  });
});

describe('QT-5981 comes from the shared chain', () => {
  it('uses the chain constants', () => {
    expect(QT5981_ADDRESS).toBe(CHAIN_ADDRESS);
    expect(QT5981_REP).toBe(CHAIN_REP);
    expect(QT5981_LEAD.id).toBe(chain.lead.id);
    expect(QT5981_QUOTE.number).toBe(chain.quote.number);
    expect(QT5981_QUOTE.taxRate).toBe(chain.quote.taxRate);
    expect(QT5981_MOMENTS.viewedAt).toBe(shopTime(chain.times.viewed));
    expect(QT5981_MOMENTS.approvedAt).toBe(shopTime(chain.times.approved));
    expect(QT5981_MOMENTS.convertedOn).toBe(chain.dates.approved);
  });
  it('types none of its facts again', () => {
    const src = read('src/data/phone-app/qt5981.ts').replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, '');
    for (const lit of ['2085', 'William', 'Jeff', 'Bozos', 'Chuck', 'Great Basin', '3.69', '1.21', '0.076', 'Carson City County', "'2026-", '50% Deposit', 'QT-5981', 'LD-101']) expect(src, lit).not.toContain(lit);
  });
  it("the work order's lines come out of the chain's rows", () => {
    const q = W.data.quotes.find((x) => x.id === chain.quote.id)!;
    expect(q.materials.map((m: Record<string, unknown>) => m.item)).toEqual(chain.quote.rows.materials.map((m) => m.item));
    expect(q.labors.map((l: Record<string, unknown>) => [l.name, l.quantity, l.retailPrice])).toEqual(chain.quote.rows.labors.map((l) => [l.name, l.quantity, l.retailPrice]));
  });
});

describe('moving around (the island)', () => {
  it('a tab opens its list on the filter it was left on, and pages on it do not count', () => {
    const m = navMemory();
    const exists = (k: string) => k !== 'leads?f=gone';
    expect(m.tabTarget('leads', exists)).toBe('leads');
    m.shown('leads?f=follow_up', 1);
    m.shown('lead/ld-11', 2);
    expect(m.tabTarget('leads', exists)).toBe('leads?f=follow_up');
    m.shown('leads?f=gone', 1);
    expect(m.tabTarget('leads', exists)).toBe('leads');
    m.saveScroll('customers', 420);
    expect([m.scrollOf('customers'), m.scrollOf('quotes')]).toEqual([420, 0]);
  });
  it('a plain wheel moves a chip row while it can, then lets the page scroll', () => {
    expect(sidewaysWheel(0, 200, 0, 100)).toBe(100);
    expect(sidewaysWheel(150, 200, 0, 100)).toBe(200);
    expect(sidewaysWheel(200, 200, 0, 100)).toBeNull();
    expect(sidewaysWheel(0, 200, 0, -100)).toBeNull();
    expect(sidewaysWheel(50, 200, 0, -100)).toBe(0);
    expect(sidewaysWheel(50, 200, 80, 10)).toBeNull();
    expect(sidewaysWheel(0, 0, 0, 100)).toBeNull();
  });
  it('the calendar says the day, a pause, then what is on it', () => {
    expect(dayAnnouncement('Friday, Dec 18', 2)).toBe('Friday, Dec 18 · 2 items');
    expect(dayAnnouncement('Thursday, Dec 17 · Today', 1)).toBe('Thursday, Dec 17 · Today · 1 item');
    expect(dayAnnouncement('Sunday, Dec 20', null, 'Nothing scheduled')).toBe('Sunday, Dec 20 · Nothing scheduled');
  });
});

describe('the screens file', () => {
  it('passes its own check, and broken ones do not', () => {
    expect(payloadProblem(JSON.parse(JSON.stringify(P)))).toBe('');
    expect(payloadProblem(null)).not.toBe('');
    expect(payloadProblem({ ...P, screens: {} })).toBe('no calendar screen');
    const cut = JSON.parse(JSON.stringify(P));
    delete cut.screens['quote/qt-5981'].m;
    expect(payloadProblem(cut)).toBe('screen quote/qt-5981 is not whole');
    expect(payloadProblem({ ...P, today: '' })).toBe('no today');
  });
  it('is tried twice, the second time after a pause', async () => {
    const waits: number[] = [];
    let calls = 0;
    const flaky = async () => { calls++; if (calls === 1) throw new Error('dropped'); return P; };
    await expect(loadPayload('/x', flaky, async (ms) => { waits.push(ms); })).resolves.toBe(P);
    expect([calls, waits.length]).toEqual([2, 1]);
    expect(waits[0]).toBeGreaterThanOrEqual(1200);
    calls = 0;
    await expect(loadPayload('/x', async () => { calls++; throw new Error('down'); }, async () => {})).rejects.toThrow('down');
    expect(calls).toBe(2);
  });
  it('is asked for by its content hash, and the caption waits for the phone', () => {
    const page = read('src/components/site/OnTheRoad.astro');
    expect(payloadVersion()).toMatch(/^[0-9a-f]{12}$/);
    expect(page).toContain("'/phone-app/screens.json?v=' + payloadVersion()");
    expect(/<figcaption>[^]*?<\/figcaption>/.exec(page)![0]).not.toMatch(/Tap around/);
    expect(page).toMatch(/<noscript>\{CAPTION\.noscript\}<\/noscript>/);
    expect(page).toMatch(/import\('\.\.\/\.\.\/islands\/phone-app'\)[^;]*\.catch\(/s);
    expect(CAPTION.live).toBe('Tap around.');
    expect(page).toContain('Skip past the phone');
  });
});

describe('markup and colours', () => {
  const all = (v: unknown): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(all) : []);
  const html = [...all(P), ...all(phoneShell())].join('\n');
  it('has no h1 (the page keeps one); the app titles are h3.pa-h1 with the same look', () => {
    expect(html).not.toMatch(/<h1[\s>]/);
    const css = read('src/styles/phone-app.css');
    postcss.parse(css).walkRules((r) => { expect(r.selector).not.toMatch(/(^|[\s>+~,(])h1\b/); });
    expect(css).toContain('.pa .m-qhero h3:where(.pa-h1)');
  });
  it("the .pa root takes none of the app's page scroll rules (the page scrolls over the phone)", () => {
    postcss.parse(read('src/styles/phone-app.css')).walkRules((r) => {
      if (r.selectors.every((s) => /^\.pa(\.[\w-]+)*$/.test(s))) r.walkDecls((d) => { expect(d.prop, r.selector).not.toMatch(/^(overflow|overscroll-behavior)/); });
    });
  });
  it('names every field, and the avatar says whose it is', () => {
    const fields = [...html.matchAll(/<(input|textarea|select)\b[^>]*>/g)].map((m) => m[0]);
    expect(fields.length).toBeGreaterThan(0);
    for (const f of fields) expect(f).toMatch(/ name="[a-z-]+"/);
    expect(phoneShell().header).toContain('aria-label="DW, account and settings"');
  });
  it('the two colours that fell short are 4.5:1 now', () => {
    const site = read('src/styles/phone-app-site.css');
    const lum = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const brand = /--m-brand: (#[0-9a-f]{6})/.exec(site)![1], violet = /--csp-violet: (#[0-9a-f]{6})/.exec(site)![1];
    expect(ratio(brand, '#e6f1fb')).toBeGreaterThanOrEqual(4.5);
    expect(ratio(brand, '#f3f5f9')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('#ffffff', brand)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(violet, '#eef0ff')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the page around the phone', () => {
  it("the FAQ says what tile 1 says", () => {
    const tile = /title: 'FloorLogic on your phone', body: '([^']*)'/.exec(read('src/components/site/OnTheRoad.astro'))![1];
    const faq = HOME_FAQ.find((f) => /phones/.test(f.q))!.a;
    expect(tile.toLowerCase()).toContain('leads, customers and the full quote builder, plus work orders, invoices and stock.');
    expect(faq.toLowerCase()).toContain('leads, customers and the full quote builder, plus work orders, invoices and stock.');
  });
  it("the hero's phone has the app's tab bar today", () => {
    const hero = read('src/components/site/HeroCaspar.astro');
    const labels = [...hero.matchAll(/\{ icon: '[a-z-]+', label: '([^']*)'/g)].map((m) => m[1]);
    expect(labels).toEqual(['Operations', 'Clients', '', 'Projects', 'Caspar']);
    expect(hero).toContain('repeat(5, 1fr)');
  });
  it('the old phone screenshots are gone', () => {
    expect(existsSync(path.join(ROOT, 'public/img/app-phone-today-780.webp'))).toBe(false);
    expect(existsSync(path.join(ROOT, 'public/img/app-phone-today-1170.webp'))).toBe(false);
  });
});

// Installs, site surveys and deliveries never fall on a Sunday, Christmas or New Year's Day.
// KNOWN lists the ones the film harness's offsets (tools/export-fixture.mjs, outside the phone's
// files) still put there; a new one fails, and so does a known one once it is fixed (drop it).
const KNOWN = new Set([
  'install WO-318 2026-11-08',
  'install WO-322 2026-12-20',
  'install ce-3 2026-12-20',
  'survey LD-048 2026-12-13',
  'delivery JPO-1192 2026-12-13',
  'delivery WO-321 2026-12-13',
]);
function workDays(): string[] {
  const d = freshPhoneWorld().data, out: string[] = [];
  const day = (v: unknown) => String(v || '').slice(0, 10);
  const add = (kind: string, ref: unknown, v: unknown) => { if (/^\d{4}-\d{2}-\d{2}$/.test(day(v))) out.push(kind + ' ' + ref + ' ' + day(v)); };
  for (const j of d.jobs) {
    if (j.scheduledDate) for (let i = 0; i < Math.max(1, Number(j.durationDays) || 1); i++) {
      const t = new Date(day(j.scheduledDate) + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + i);
      add('install', j.number, t.toISOString());
    }
    (j.schedule || []).forEach((s: Record<string, unknown>) => add('install', j.number, s.date));
    (j.materials || []).forEach((m: Record<string, unknown>) => { add('delivery', j.number, m.estimatedDelivery); add('delivery', j.number, m.matReceivedAt); });
  }
  for (const e of d.calendarEvents) if (e.kind === 'job') add('install', e.id, e.date);
  for (const l of d.leads) add('survey', l.number, l.siteSurveyDate);
  for (const t of d.tasks) if (t.kind === 'measurement' || /^(Measurement|site survey\s*[—–-])/i.test(String(t.title || ''))) add('survey', t.id, t.dueDate);
  for (const p of d.jobPOs) { add('delivery', p.number, p.estimatedDelivery); add('delivery', p.number, p.receivedAt); }
  return [...new Set(out)];
}
describe('no installs, surveys or deliveries on a Sunday, Dec 25 or Jan 1', () => {
  const bad = workDays().filter((s) => { const ds = s.slice(-10); return new Date(ds + 'T12:00:00Z').getUTCDay() === 0 || /-(12-25|01-01)$/.test(ds); });
  it('has none but the known ones', () => { expect(bad.filter((b) => !KNOWN.has(b))).toEqual([]); });
  it('lists no known one that is already fixed', () => { expect([...KNOWN].filter((k) => !bad.includes(k))).toEqual([]); });
  it("QT-5981's own days are working days", () => {
    for (const [k, ds] of Object.entries(chain.dates)) {
      const dow = new Date(ds + 'T12:00:00Z').getUTCDay();
      expect([dow === 0 || dow === 6, /-(12-25|01-01)$/.test(ds)], k).toEqual([false, false]);
    }
  });
});

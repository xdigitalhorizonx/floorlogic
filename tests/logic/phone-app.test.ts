// The phone on the home page ("On the road", src/components/site/OnTheRoad.astro): the app's
// screens drawn at build time from Pinyon Flooring Co.'s sample shop (src/lib/phone-app,
// src/data/phone-app). These tests keep its data current, its money right, its words clean and
// every control honest: each one opens something that exists or says what the app would do.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { phoneWorld } from '../../src/data/phone-app/world';
import { DEMO_TODAY } from '../../src/data/sample-data';
import { computeDueNow, round2 } from '../../src/lib/logic';
import { phonePayload, phoneShell } from '../../src/lib/phone-app/render';
import { sitesSection } from '../../src/lib/phone-app/screens-clients';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const P = phonePayload();
const SHELL = phoneShell();

/** Every string in the payload (screens, sheets, menus, tabs, Caspar, calendar, icons). */
function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out));
  return out;
}
const ALL = [...strings(P), ...strings(SHELL)];
const TEXT = ALL.join('\n');
const unesc = (s: string): string => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** The values of one data attribute, wherever it appears. */
const attr = (name: string): string[] => [...TEXT.matchAll(new RegExp('\\s' + name + '="([^"]*)"', 'g'))].map((m) => unesc(m[1]));
const textOf = (html: string): string => unesc(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');

/** The screen a filter chip opens: its own screen, or the list itself when it opens on that filter. */
function segTarget(v: string): string | null {
  const i = v.lastIndexOf(':'), list = v.slice(0, i), k = v.slice(i + 1);
  const key = list + (list.includes('?') ? '&' : '?') + 'f=' + encodeURIComponent(k);
  if (P.screens[key]) return key;
  const own = P.screens[list];
  if (!own) return null;
  const chip = own.m.match(new RegExp('<button[^>]*data-seg="' + v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*>'));
  return chip && /aria-selected="true"/.test(chip[0]) ? list : null;
}

describe('the phone app on the home page', () => {
  it('world-rows.json is current (else run: node tools/phone-world.mjs)', () => {
    const fresh = execFileSync(process.execPath, ['--input-type=module', '-e',
      "import { phoneWorldJson } from './tools/phone-world.mjs'; process.stdout.write(phoneWorldJson());"],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const onDisk = readFileSync(path.join(ROOT, 'src/data/phone-app/world-rows.json'), 'utf8').replace(/\r\n/g, '\n');
    expect(fresh.length).toBeGreaterThan(1000);
    expect(fresh === onDisk, 'src/data/phone-app/world-rows.json is out of date').toBe(true);
  });

  it('is demo today, signed in as Dale Whitaker', () => {
    const w = phoneWorld();
    expect(P.today).toBe(DEMO_TODAY);
    expect(w.user.name).toBe('Dale Whitaker');
  });

  it("Chuck Miller's QT-5981 becomes WO-5981 and IN-5981 with the app's money", () => {
    const w = phoneWorld();
    const job = w.data.jobs.find((j) => j.id === w.chain.jobId);
    const inv = w.data.invoices.find((i) => i.id === w.chain.invoiceId);
    const quote = w.data.quotes.find((q) => q.id === w.chain.quoteId);
    expect(job?.number).toBe('WO-5981');
    expect(inv?.number).toBe('IN-5981');
    expect(quote?.number).toBe('QT-5981');
    expect(quote?.salesRep).toBe('Jeff Bozos');
    expect(quote?.siteAddress).toBe('2085 East William Street, Carson City, Nevada 89701');
    for (const doc of [quote, inv]) {
      expect(round2(Number(doc?.subtotal))).toBe(2808.26);
      expect(round2(Number(doc?.tax))).toBe(93.67);
      expect(round2(Number(doc?.total))).toBe(2901.93);
    }
    const due = computeDueNow({ total: inv?.total, payments: inv?.payments, down_payment_pct: inv?.downPaymentPct, payment_terms: inv?.paymentTerms, created_at: inv?.createdAt }, Date.parse(DEMO_TODAY + 'T20:00:00Z'));
    expect(due.dueNow).toBe(1450.97);
    // What the phone draws.
    const invText = textOf(P.screens['invoice/in-5981'].m);
    for (const s of ['Subtotal $2,808.26', '$93.67', '$2,901.93', 'Amount due now: $1,450.97']) expect(invText).toContain(s);
    const woText = textOf(P.screens['work-order/wo-5981'].m);
    expect(woText).toContain('QT-5981 Approved $2,901.93');
    expect(woText).toContain('IN-5981 Unpaid $1,450.97');
    const qText = textOf(P.screens['quote/qt-5981'].m);
    for (const s of ['Subtotal $2,808.26', '$93.67', 'Total $2,901.93', 'chuckmiller@example.test']) expect(qText + textOf(P.screens['customer/cu-ld-101'].m)).toContain(s);
  });

  it("Chuck Miller's page lists his site as the app does (mobile.js 2f5ba24 sitesSection)", () => {
    const m = P.screens['customer/cu-ld-101'].m;
    const at = (s: string): number => m.indexOf(s);
    expect(textOf(m)).toContain('Sites 1 Home Primary 2085 East William Street, Carson City, Nevada 89701');
    // After the contacts, before the work orders and invoices; directions say what they do.
    expect(at('>Sites<')).toBeGreaterThan(at('m-cbar'));
    expect(at('>Sites<')).toBeLessThan(at('>Work orders<'));
    expect(m).toContain('aria-label="Directions"');
    // A site's access details go under its address, as the app draws them (pre-line keeps the lines).
    const withAccess = sitesSection({ properties: [{ id: 'p1', label: 'Shop', address: '1 Main St', notes: 'Gate code 1234\nDog in yard', primary: true }, null] });
    expect(withAccess).toContain('<b>Shop <em>Primary</em></b><small>1 Main St</small><small class="m-site-acc">Access: Gate code 1234\nDog in yard</small>');
    expect(sitesSection({ properties: [] })).toBe('');
    expect(readFileSync(path.join(ROOT, 'src/styles/phone-app.css'), 'utf8')).toContain('.pa .m-ct-txt small.m-site-acc{white-space:pre-line}');
    // Sample leads have no saved sites yet, so their pages draw none (as the app's do).
    for (const [k, s] of Object.entries(P.screens)) if (k.startsWith('lead/')) expect(s.m).not.toContain('>Sites<');
  });

  it('shows the sample shop only: no real company, person or the word AI', () => {
    expect(TEXT).not.toMatch(/landmark/i);
    expect(TEXT).not.toMatch(/erick/i);
    expect(TEXT).not.toMatch(/\bA\.?I\b/);
    expect(TEXT).not.toMatch(/gmail\.com/i);
  });

  it('never links out, dials, texts or mails', () => {
    expect(TEXT).not.toMatch(/\b(tel|mailto|sms|callto|facetime):/i);
    expect(TEXT).not.toMatch(/<a\s[^>]*href=/i);
    expect(TEXT).not.toMatch(/<(iframe|script|object|embed)\b/i);
    // Pictures come from this site only (the FloorLogic logo); Caspar's box is the only form and sends nothing.
    expect([...TEXT.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]).filter((t) => !/\ssrc="\/[^/]/.test(t))).toEqual([]);
    expect([...TEXT.matchAll(/<form\b[^>]*>/g)].map((m) => m[0]).filter((t) => !/data-csp-compose/.test(t) || /\saction=/.test(t))).toEqual([]);
    // The only address in it is the SVG namespace.
    const urls = [...TEXT.matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0]);
    expect(urls.filter((u) => !u.startsWith('http://www.w3.org/'))).toEqual([]);
  });

  it('every control opens a screen, sheet, filter or menu that exists', () => {
    const go = attr('data-go'), sheet = attr('data-sheet'), seg = attr('data-seg'), key = attr('data-key'), menu = attr('data-menu');
    expect(go.length).toBeGreaterThan(200);
    expect(go.filter((g) => !P.screens[g])).toEqual([]);
    expect(key.filter((k) => !P.screens[k])).toEqual([]);
    expect(sheet.filter((s) => !P.sheets[s])).toEqual([]);
    expect(seg.filter((s) => !segTarget(s))).toEqual([]);
    expect(menu.filter((m) => !(m in P.menus))).toEqual([]);
    for (const m of Object.values(P.menus)) expect(m.items.filter((i) => !P.screens[i.route]).map((i) => i.route)).toEqual([]);
    expect(attr('data-cal').filter((c) => c.startsWith('pick:') && !/^pick:\d{4}-\d{2}-\d{2}$/.test(c))).toEqual([]);
  });

  it('every screen and sheet can be reached from the tabs', () => {
    const seen = new Set<string>(), sheets = new Set<string>(['create']);
    const todo: string[] = ['calendar', ...Object.values(P.menus).flatMap((m) => m.items.map((i) => i.route))];
    const follow = (html: string): void => {
      const a = (n: string) => [...html.matchAll(new RegExp('\\s' + n + '="([^"]*)"', 'g'))].map((m) => unesc(m[1]));
      todo.push(...a('data-go'), ...a('data-key'), ...a('data-tab'), ...a('data-seg').map((s) => segTarget(s) || ''));
      for (const s of a('data-sheet')) if (!sheets.has(s)) { sheets.add(s); follow(P.sheets[s]?.body || ''); }
    };
    follow(P.sheets.create.body + P.caspar + Object.values(P.tabs).join(''));
    while (todo.length) {
      const k = todo.pop() as string;
      if (!k || seen.has(k) || !P.screens[k]) continue;
      seen.add(k);
      follow(P.screens[k].h + P.screens[k].m + (P.screens[k].f || ''));
    }
    expect(Object.keys(P.screens).filter((k) => !seen.has(k))).toEqual([]);
    expect(Object.keys(P.sheets).filter((k) => !sheets.has(k))).toEqual([]);
  });

  it('every control that cannot work here says what it does in the app', () => {
    const toasts = attr('data-toast');
    expect(toasts.length).toBeGreaterThan(500);
    expect(toasts.filter((t) => !t.startsWith('In the app'))).toEqual([]);
    // The island's own (Caspar's box).
    const island = readFileSync(path.join(ROOT, 'src/islands/phone-app.ts'), 'utf8');
    const own = [...island.matchAll(/'(In the [^']*)'/g)].map((m) => m[1]);
    expect(own.length).toBeGreaterThan(1);
    expect(own.filter((t) => !t.startsWith('In the app'))).toEqual([]);
  });

  it('the first paint is the Calendar on demo today', () => {
    expect(SHELL.main).toBe(P.screens.calendar.m);
    expect(textOf(SHELL.main)).toContain('Thursday, December 17');
    expect(SHELL.sprite.length).toBeLessThan(P.sprite.length);
  });
});

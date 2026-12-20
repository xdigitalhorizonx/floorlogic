// Film the CURRENT FloorLogic app (app-export/: demo origin/main index.html / q.html) offline,
// scene by scene, for the ~53 s site video. The story is the site's Chuck Miller / QT-5981
// chain (src/data/sample-data.ts `chain`, exported into harness/fixture.json):
//   leads    Thu Dec 17, early: LD-101 Chuck Miller is the newest New lead; booking the site
//            survey in its side panel moves it to Site Survey Scheduled by itself
//   quote    QT-5981: section ⋮ → Show Job Area → 320 → Apply → whole cartons (334) → keep labor at 320
//   approve  11:40 AM: Chuck approves on his phone (q.html), one tap
//   convert  12:05 PM: the office presses "Create WO & Invoice" → WO-5981 + IN-5981
//   wo       Fri Dec 18: Order Materials → Ready to Schedule → Schedule Install (Dec 22–23, Ruben Ortiz)
//   pay      Mon Dec 28: IN-5981 → Take Payment → Check #2318 → Paid in Full
//   cost     Tue Dec 29: Job Costing for WO-5981
// Off camera the dataset's other thread runs through the same app first: QT-330 (the Prasads,
// LD-056) is approved on its customer link, converted, and its four materials ordered on Fri
// Dec 18 before Chuck's (so the app numbers Chuck's PO JPO-1197, as the site does); its install,
// final payment and payout are written from the dataset; WO-330 is a row of the costing list.
//
//   node capture/run.mjs [--scenes=leads,quote,...] [--dpr=2]   (scenes run in story order)
// Every click / tap / keystroke is a real input event in the real app. Between scenes, rows for
// things that happen OFF camera (link sent, deposit paid online, delivery, the installer's bill)
// are written into the offline store from the fixture's `story` (the dataset), only while no app
// tab is open. Every still passes the camera checks (capture/lib.mjs).
// Output: capture/stills/*.png + capture/manifest.json (read by comp/timeline.js).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../harness/server.mjs';
import { launchIsolated } from '../harness/browser.mjs';
import { stubSource } from '../harness/stub-source.mjs';
import { makeRecorder, settle, boxOf, byText, mustText, click, type } from './lib.mjs';
import { loadStory } from './dataset.mjs';
import { pacificMs } from '../../pacific-time.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=') || true]; }));
const FIXTURE = path.resolve(args.fixture || path.join(HERE, '..', 'harness', 'fixture.json'));
process.env.FL_FIXTURE = FIXTURE;
const FX = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
const DS = await loadStory();
const ALL = ['leads', 'quote', 'approve', 'convert', 'wo', 'pay', 'cost'];
const SCENES = String(args.scenes || ALL.join(',')).split(',');
const OUT = HERE;
fs.rmSync(path.join(OUT, 'stills'), { recursive: true, force: true });
const rec = makeRecorder(OUT);
const log = (...a) => console.log('[film]', ...a);
const PT = (iso, hm) => pacificMs(iso, hm); // Reno wall clock, PDT or PST by date
const SHOP_TZ = 'America/Los_Angeles';        // the harness's Chrome time zone (harness/browser.mjs)
const hmOf = (isoLocal) => String(isoLocal).slice(11, 16);
const money = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const CLK = FX.story.clock;                    // { day0, film, times, dates } — the dataset's story clock
const DAY = CLK.dates, TIMES = CLK.times, FILM = CLK.film;
const E = FX.expected;
// 1920×1080 CSS (a plain 1080p monitor). Stills at 2× so every camera zoom up to 2.0 stays at
// or below the captured pixels.
const DESK = { width: 1920, height: 1080, dpr: +(args.dpr || 2) };
// Chuck's phone: a 430-px-wide phone (Pro Max / Plus size), screen below a drawn status bar. At
// 390 px the customer page's items table (380 px wide) scrolls sideways and cuts off TOTAL; at 430
// it fits (measured: table 386 px in a 386 px box).
const PHONE = { width: 430, height: 885, dpr: 3, mobile: true };

const failures = [];
const check = (name, ok, detail) => { log((ok ? 'PASS ' : 'FAIL ') + name + (detail != null ? ' — ' + detail : '')); if (!ok) failures.push(name + (detail != null ? ' — ' + detail : '')); };
check('the fixture was built from the current dataset', DS.seedId === FX.seedId && DS.installStart === FX.story.install.start && DS.installEnd === FX.story.install.end
  && JSON.stringify(DS.dates) === JSON.stringify(DAY) && JSON.stringify(DS.times) === JSON.stringify(TIMES),
  `${DS.seedId} / ${FX.seedId}; install ${DS.installStart}–${DS.installEnd} vs ${FX.story.install.start}–${FX.story.install.end}`);

const srv = await startServer({ log: (e) => { if (!/favicon/.test(e.path || '')) log('server', JSON.stringify(e)); } });
const isoLogPath = path.join(OUT, 'isolation.jsonl');
fs.writeFileSync(isoLogPath, '');
const iso = await launchIsolated({ port: srv.port, freezeAt: PT(CLK.day0, FILM.leadsClock), logPath: isoLogPath, stubSource });

// What the app's coming money fix changes is kept out of every frame (comp/render.mjs fails on
// any of these boxes in frame):
//   quote / invoice   the totals card's margin row (tax will no longer count as profit) and the
//                     section totals (the per-section tax row goes, the subtotal turns pre-tax)
//   work order        the totals card (its tax and total will use the invoice's 7.6%)
// A still taken under an open dialog skips the card: the app blurs everything behind its dialogs.
const MONEY_FIX_DOC = [
  { text: 'Margin', closest: '.totals-row', why: 'margin row (changes with the money fix)' },
  { sel: '[id^="qb-sec-sub-"], [id^="ib-sec-sub-"]', closest: 'table', why: 'section totals (change with the money fix)' },
];
const MONEY_FIX_WO = [{ sel: '#_totalsRailPanel', why: 'work order totals card (tax + total change with the money fix)' }];
const UNDER_DIALOG = { keepOut: [] };

// ---------------------------------------------------------------- helpers --
let desk = null;
async function deskPage(clockMs) {
  if (!desk) desk = await iso.newPage({ ...DESK, clock: clockMs });
  else await iso.setClock(desk, clockMs);
  desk.removeAllListeners('dialog');
  desk.on('dialog', async (d) => { log('DIALOG', d.type(), JSON.stringify(d.message())); rec.note({ dialog: d.type(), message: d.message() }); await d.accept(); });
  return desk;
}
const db = (page, t) => page.evaluate((t) => window.__flStub.table(t), t);
const dbWrite = (page, t, rows) => page.evaluate((t, rows) => window.__flStub.write(t, rows), t, rows);
async function flush(page) { await page.evaluate(async () => { if (typeof _flushPendingSave === 'function') await _flushPendingSave(); }); await settle(page, 200); }
// Close the app in the desk tab (after saving) and open the bare store page. Off-camera writes
// only ever happen in this state, so no app tab holding older data can write over them.
async function park() {
  if (!desk) desk = await iso.newPage({ ...DESK });
  if (await desk.evaluate(() => typeof _flushPendingSave === 'function').catch(() => false)) await flush(desk);
  await desk.goto(`${iso.origin}/__harness/db.html`, { waitUntil: 'load' });
  await desk.waitForFunction(() => !!window.__flStub, { timeout: 10000 });
  return desk;
}
async function story(label, fn) { const p = await park(); await fn(p); log('story (off camera):', label); rec.note({ story: label }); }
// Always a FULL page load (a hash-only change would keep the running app's memory and clock).
async function openApp(page, hash) {
  if (page === desk) await park();
  await page.goto(`${iso.origin}/index.html${hash ? '#' + hash : ''}`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof currentView !== 'undefined' && document.querySelector('#content') && document.querySelector('#content').children.length > 0, { timeout: 20000 });
  await page.waitForFunction(() => typeof _productCatalogState === 'undefined' || _productCatalogState === 'ready' || _productCatalogState === 'failed', { timeout: 20000 });
  await settle(page, 600);
}
async function toastText(page) { return page.evaluate(() => [...document.querySelectorAll('#toast-container .toast')].map((t) => t.innerText.replace(/\s+/g, ' ').trim()).join(' | ')); }
// Park the real pointer where it hovers nothing (hover reveals Privacy-Mode blur, lifts cards).
async function parkPointer(page, x = 1300, y = 1060) { await page.mouse.move(x, y); await settle(page, 80); }

// Boxes (CSS px, viewport) of elements the camera should frame, recorded with each still.
async function focus(page, specs, doc = false) {
  await settle(page, 0);
  return page.evaluate((specs, doc) => {
    const out = {};
    const vis = (e) => !!(e && (e.offsetParent || getComputedStyle(e).position === 'fixed'));
    for (const [name, q] of Object.entries(specs)) {
      let el = null;
      if (q.sel) { const els = [...document.querySelectorAll(q.sel)].filter(vis); el = q.last ? els[els.length - 1] : els[q.nth || 0]; }
      if (q.text) {
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
        const want = q.text.toLowerCase();
        while ((n = w.nextNode())) { const t = n.textContent.replace(/\s+/g, ' ').trim().toLowerCase(); if ((q.exact ? t === want : t.includes(want)) && vis(n.parentElement) && (!q.within || n.parentElement.closest(q.within))) { el = n.parentElement; if (!q.last) break; } }
      }
      if (q.value) el = [...document.querySelectorAll('input')].find((i) => i.value === q.value && vis(i)) || null;
      // the smallest visible element whose text holds every string in q.contains
      if (q.contains) { const want = q.contains.map((x) => x.toLowerCase()); const root = q.within ? document.querySelector(q.within) : document.body; el = root ? [...root.querySelectorAll('*')].filter((e) => vis(e) && (q.maxY == null || e.getBoundingClientRect().top < q.maxY) && want.every((w) => (e.innerText || '').toLowerCase().includes(w))).sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return ra.width * ra.height - rb.width * rb.height; })[0] || null : null; }
      if (el && q.closest) el = el.closest(q.closest) || el;
      if (el) { const r = el.getBoundingClientRect(); out[name] = { x: r.x, y: r.y + (doc ? scrollY : 0), w: r.width, h: r.height }; }
    }
    return out;
  }, specs, doc);
}
async function contentTopOf(page, sel) { return page.evaluate((sel) => { const e = document.querySelector(sel); const c = document.getElementById('content'); if (!e || !c) return null; return e.getBoundingClientRect().top - c.getBoundingClientRect().top + c.scrollTop; }, sel); }
async function scrollContentTo(page, y) { await page.evaluate((y) => { document.getElementById('content').scrollTop = y; }, y); await settle(page, 150); }
// Date boxes. The app holds back Chrome's per-keystroke "change" events while someone types in a
// date box and sends ONE, with the finished date, when they leave the box (or press Enter); a day
// picked in the app's own calendar sends its change at once. watchChanges counts the changes that
// reach the box's own listeners (the app's onchange); committed() asserts exactly one, with the
// date asked for — called after the click that leaves the box.
async function watchChanges(page, sel) { await page.$eval(sel, (el) => { el.__flChanges = []; el.addEventListener('change', () => el.__flChanges.push(el.value)); }); }
const changesOf = (page, sel) => page.$eval(sel, (el) => el.__flChanges || []);
async function committed(page, sel, iso, label) {
  await settle(page, 80);
  const ch = await changesOf(page, sel);
  check(`${label}: one change reached the app, with ${iso}`, ch.length === 1 && ch[0] === iso, JSON.stringify(ch));
}

// Typing a whole date so it lands on the right YEAR whatever the computer's own clock says
// (Chrome's native calendar is never drawn headless, and a year segment filled by ArrowUp takes
// the computer's real year — not the story's, which crosses into 2027): click the box (the app
// opens the native calendar: Escape closes it), then year first (4 digits), the day, and the
// month LAST in one keystroke: ArrowDown on an empty month gives 12, '0'+digit gives 01–09
// (Oct / Nov would need two: refused). Asserted: the box reads the date asked for. The app's
// one change goes through when the next click leaves the box: check it with committed().
async function typeDate(page, sel, iso, label, { name, stillEach = true, stillOpts = {} } = {}) {
  const [y, m, d] = iso.split('-');
  const mm = +m;
  if (mm === 10 || mm === 11) throw new Error(`typeDate: ${iso} — October/November need two keystrokes on the month: not supported`);
  const h = await page.$(sel); if (!h) throw new Error('date box not found: ' + sel);
  const b = await boxOf(page, h);
  check(`${label}: the box starts empty`, (await page.$eval(sel, (el) => el.value)) === '', await page.$eval(sel, (el) => el.value));
  await watchChanges(page, sel);
  await click(rec, page, h, label, { x: b.x + Math.min(22, b.w * 0.18), y: b.y + b.h / 2 });
  await settle(page, 120);
  await page.keyboard.press('Escape');
  await settle(page, 80);
  const keys = ['ArrowRight', 'ArrowRight', ...y.split(''), 'ArrowLeft', ...d.split(''), 'ArrowLeft', 'ArrowLeft', ...(mm === 12 ? ['ArrowDown'] : ['0', String(mm)])];
  // stills where the box visibly changes: year typed, day typed (the month is the next still)
  const shotAfter = new Set([1 + y.length, 2 + y.length + d.length]);
  const shots = [];
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].length === 1) await page.keyboard.type(keys[i]); else await page.keyboard.press(keys[i]);
    if (stillEach && shotAfter.has(i)) shots.push(await rec.still(page, `${name}-${shots.length + 1}`, { typed: keys.slice(0, i + 1).join(' ') }, stillOpts));
  }
  await settle(page, 120);
  const value = await page.$eval(sel, (el) => el.value);
  check(`${label}: the box reads ${iso}`, value === iso, value);
  rec.action({ type: 'date', label, text: `${m}/${d}/${y}`, count: 1, keys: keys.length, shots });
  return shots;
}
// A day picked in the app's own calendar (the 📅 button beside the box): it opens on the box's
// date or on today's month (the app's clock), the arrows step months, a click on the day fills
// the box and sends its change at once. Asserted: the box reads `iso`, one change.
async function pickDate(page, id, iso, label, { name, focusSpecs = {} } = {}) {
  const [y, m, d] = iso.split('-').map(Number);
  await watchChanges(page, '#' + id);
  await click(rec, page, `button[onclick*="toggleDatePicker('${id}')"]`, label);
  await page.waitForSelector(`#date-picker-${id}.open`, { visible: true, timeout: 5000 });
  await settle(page, 200);
  for (let guard = 0; ; guard++) {
    const st = await page.evaluate((id) => { const s = _datePickerState[id]; return s && { y: s.viewYear, m: s.viewMonth + 1, mode: s.viewMode }; }, id);
    if (!st || st.mode !== 'day') throw new Error('calendar not in day view: ' + JSON.stringify(st));
    const diff = (y - st.y) * 12 + (m - st.m);
    if (!diff) break;
    if (guard > 24) throw new Error('calendar: could not reach ' + iso);
    const navs = await page.$$(`#date-picker-${id} .dp-header .dp-nav`);
    await click(rec, page, diff > 0 ? navs[navs.length - 1] : navs[0], diff > 0 ? 'Next month' : 'Previous month');
    await settle(page, 150);
  }
  const DAY = `#date-picker-${id} .dp-day[onclick*="selectDatePickerDay('${id}',${d})"]`;
  await rec.still(page, `${name}-cal`, { focus: await focus(page, { ...focusSpecs, cal: { sel: `#date-picker-${id}` }, day: { sel: DAY } }) });
  await click(rec, page, DAY, `${label}: ${d}`);
  await settle(page, 200);
  const value = await page.$eval('#' + id, (el) => el.value);
  check(`${label}: picked ${iso}`, value === iso, value);
  await committed(page, '#' + id, iso, label);
}
// A time box: click its hour, type e.g. 0800A (hh mm A/P). Asserted: the box reads HH:MM.
async function typeTime(page, sel, hhmm, label, { name, stillEach = false } = {}) {
  const h = await page.$(sel); if (!h) throw new Error('time box not found: ' + sel);
  const b = await boxOf(page, h);
  await click(rec, page, h, label, { x: b.x + Math.min(20, b.w * 0.15), y: b.y + b.h / 2 });
  await settle(page, 80);
  let [hh, mi] = hhmm.split(':').map(Number);
  const ap = hh >= 12 ? 'P' : 'A';
  const h12 = hh % 12 || 12;
  const keys = [...String(h12).padStart(2, '0').split(''), ...String(mi).padStart(2, '0').split(''), ap];
  await type(rec, page, keys.join(''), label, { stillEach, name, keys, shown: `${h12}:${String(mi).padStart(2, '0')} ${ap}M` });
  const value = await page.$eval(sel, (el) => el.value);
  check(`${label}: ${hhmm}`, value === hhmm, value);
}

// A native list (<select>) that has the keyboard, picked by typing the start of the option's
// words (Chrome's type-ahead; the list itself is never drawn headless). Real key events: the
// app's own input/change handlers run. Asserted: the list reads `value`, one change.
async function pickByTyping(page, sel, text, value, label) {
  await watchChanges(page, sel);
  const focused = await page.$eval(sel, (el) => document.activeElement === el);
  if (!focused) throw new Error(`pickByTyping: ${sel} does not have the keyboard`);
  await type(rec, page, text, label, { kind: 'keys', shown: text });
  await settle(page, 150);
  const v = await page.$eval(sel, (el) => el.value);
  check(`${label}: the list reads ${value}`, v === value, v);
  const ch = await changesOf(page, sel);
  check(`${label}: one change reached the app`, ch.length === 1 && ch[0] === value, JSON.stringify(ch));
}

// ------------------------------------------------------------- scene: leads (Pipeline board)
// The Pipeline board: one column per stage. A New card's "Schedule survey" opens the survey
// window (day + From / To); saving it moves the card to Site Survey Scheduled by itself
// (setLeadSurveyDate — the same rule the List View, the lead page and the phone use).
async function sceneLeads() {
  // The stats line (won / lost / win rate) stays out of frame in every still of this scene.
  const keepOut = [{ text: 'Active Leads', closest: 'div', why: 'leads stats line', required: true }, { text: 'Win Rate', closest: 'span,div', why: 'win rate', required: true }];
  rec.begin('leads', { kind: 'desktop', view: 'pipeline', css: { w: DESK.width, h: DESK.height }, dpr: DESK.dpr, day: CLK.day0, clock: FILM.leadsClock, keepOut });
  const page = await deskPage(PT(CLK.day0, FILM.leadsClock));
  await openApp(page, 'leads');
  // #leads opens on the List View: switch to the Pipeline board before the first still
  if (!(await page.$('.kanban'))) {
    const t = await byText(page, '#content button, #content [onclick]', '/^Pipeline\\b/');
    if (!t) throw new Error('leads: no Pipeline toggle');
    await t.click();
    await page.waitForSelector('.kanban', { timeout: 5000 });
    await settle(page, 500);
    rec.note({ offCamera: 'switched the Leads screen to its Pipeline board' });
  }
  const LEAD = E.lead;
  const CARD = `.kanban-card[ondragstart*="'${LEAD.id}'"]`;
  const onScreen = () => page.evaluate((CARD) => {
    const t = (e) => (e ? e.innerText.replace(/\s+/g, ' ').trim() : null);
    const card = document.querySelector(CARD);
    // header labels are drawn in capitals (CSS): compare in lower case
    const colOf = (el) => { const c = el && el.closest('.kanban-col'); return c ? t(c.querySelector('.kanban-header')).replace(/\s*\d+$/, '').toLowerCase() : null; };
    return {
      column: colOf(card),
      survey: t(card && card.querySelector('.kc-survey-row')),
      button: t(card && card.querySelector('.kc-actions .kc-survey-picker')),
      counts: Object.fromEntries([...document.querySelectorAll('.kanban-col')].map((c) => [t(c.querySelector('.kanban-header')).replace(/\s*\d+$/, '').toLowerCase(), Number(t(c.querySelector('.kanban-header .count')))])),
    };
  }, CARD);
  const colSel = (label) => ({ text: label, exact: true, within: '.kanban-header', closest: '.kanban-col' });
  const F = () => focus(page, {
    card: { sel: CARD }, survey: { sel: `${CARD} .kc-survey-picker` }, svRow: { sel: `${CARD} .kc-survey-row` },
    colNew: { sel: '.kanban-col', nth: 0 }, colSSS: { sel: '.kanban-col', nth: 1 }, board: { sel: '.kanban' },
    modal: { sel: '#modal' }, lsvDate: { sel: '#lsv-date' }, lsvStart: { sel: '#lsv-start' }, lsvEnd: { sel: '#lsv-end' }, lsvSave: { sel: '#lsv-save' },
    toast: { sel: '#toast-container .toast', last: true },
  });
  // Hovered cards lift: the real pointer rests over the empty top bar.
  const rest = () => parkPointer(page, 600, 26);
  await rest();
  const s0 = await onScreen();
  check('board: LD-101 is a New card with "Schedule survey"', s0.column === 'new' && /schedule survey/i.test(s0.button || ''), JSON.stringify(s0));
  await rec.still(page, 'board', { onScreen: s0, focus: await F() });
  await click(rec, page, `${CARD} .kc-survey-picker`, 'Schedule survey');
  await page.waitForSelector('#lsv-date', { visible: true, timeout: 5000 });
  await settle(page, 300);
  await rec.still(page, 'modal', { focus: await F() });
  const SV = FX.story.survey;
  await pickDate(page, 'lsv-date', SV.date, 'Survey day', { name: 'sday', focusSpecs: { modal: { sel: '#modal' } } });
  await rec.still(page, 'sday', { focus: await F() });
  await typeTime(page, '#lsv-start', SV.start, 'From');
  await rec.still(page, 'sfrom', { focus: await F() });
  await typeTime(page, '#lsv-end', SV.end, 'To');
  await rec.still(page, 'sto', { focus: await F() });
  await click(rec, page, '#lsv-save', 'Save survey');
  await page.waitForFunction((id) => { const l = (data.leads || []).find((x) => x.id === id); return l && l.status === 'site_survey_scheduled'; }, { timeout: 5000 }, LEAD.id);
  await settle(page, 350);
  await rest();
  const toast = await toastText(page);
  const s1 = await onScreen();
  await rec.still(page, 'moved', { toast, onScreen: s1, focus: await F() });
  check('board: survey toast', /Survey set for/.test(toast) && toast.includes(LEAD.name) && /Site Survey Scheduled/.test(toast), toast);
  check('board: the card moved itself to Site Survey Scheduled, the survey on it', s1.column === 'site survey scheduled' && /8.?8:45 AM/.test(s1.survey || ''), JSON.stringify(s1));
  check('board: New one less, Site Survey Scheduled one more', s1.counts['new'] === s0.counts['new'] - 1 && s1.counts['site survey scheduled'] === s0.counts['site survey scheduled'] + 1, `${JSON.stringify(s0.counts)} → ${JSON.stringify(s1.counts)}`);
  await flush(page);
  const l = (await db(page, 'leads')).find((x) => x.id === LEAD.id);
  check('board: lead stored as Site Survey Scheduled with the day and window', l && l.status === 'site_survey_scheduled' && String(l.site_survey_date || '').slice(0, 10) === SV.date && String(l.site_survey_start || '').slice(0, 5) === SV.start && String(l.site_survey_end || '').slice(0, 5) === SV.end, l && `${l.status} ${l.site_survey_date} ${l.site_survey_start}–${l.site_survey_end}`);
  const tasks = (await db(page, 'tasks')).filter((t) => /site survey/i.test(t.title || '') && (t.link_id === LEAD.id || t.linkId === LEAD.id));
  check('board: the app made the survey task', tasks.length >= 1, tasks.map((t) => t.title).join(', '));
}

// ------------------------------------------------------------- scene: quote builder
async function sceneQuote() {
  // Rows the app's coming money fix changes, never in frame: the builder's margin (it will
  // leave tax out) and the section totals (the per-section tax row goes, the subtotal turns pre-tax).
  const keepOut = MONEY_FIX_DOC;
  // Off camera, after the survey (FILM.quoteDrafted): the rep drafts QT-5981 from the dataset's
  // lines, the job-area lines still blank.
  // Off camera, after the survey: the Leads screen opens at FILM.quoteDrafted and the app moves
  // Chuck to Send Quote by itself (survey day reached: _runLeadAutoTransitions).
  {
    const p = await deskPage(PT(CLK.day0, FILM.quoteDrafted));
    await openApp(p, 'leads');
    await flush(p);
    const l = (await db(p, 'leads')).find((x) => x.id === E.lead.id);
    check('after the survey the app moved the lead to Send Quote itself', l && l.status === 'send_quote', l && l.status);
  }
  await story(`${E.quote.number} drafted after the survey (${FILM.quoteDrafted})`, async (p) => {
    const rows = await db(p, 'quotes');
    if (!rows.some((q) => q.id === FX.story.quoteDraft.id)) await dbWrite(p, 'quotes', [FX.story.quoteDraft, ...rows]);
  });
  rec.begin('quote', { kind: 'desktop', css: { w: DESK.width, h: DESK.height }, dpr: DESK.dpr, day: CLK.day0, clock: FILM.builderClock, keepOut });
  const page = await deskPage(PT(CLK.day0, FILM.builderClock));
  await openApp(page, `quote-builder?editId=${E.quote.id}`);
  // Put the section band right under the builder's sticky header.
  const top = await contentTopOf(page, '.qb-section-menu-btn');
  if (top == null) throw new Error('builder: no section menu');
  const scrollRef = Math.max(0, Math.round(top - 140));
  await scrollContentTo(page, scrollRef);
  const holdScroll = async (after) => {
    const now = await page.evaluate(() => document.getElementById('content').scrollTop);
    if (now !== scrollRef) { await scrollContentTo(page, scrollRef); rec.note({ scrollBack: { after, from: now, to: scrollRef } }); log(`scroll back after ${after}: ${now} → ${scrollRef}`); }
  };
  const menuBtn = async () => (await page.$$('.qb-section-menu-btn'))[0];
  const rows = () => page.evaluate(() => ({
    mats: (window._qb.materials || []).filter((m) => !m.isBundle).map((m) => ({ name: m.item || m.productName, qty: m.quantity })),
    labs: (window._qb.labors || []).map((l) => ({ name: l.name, qty: l.quantity })),
  }));
  const r0 = await rows();
  check('builder: QT-5981 drafted, job-area lines still blank', r0.mats.every((m) => m.qty === '' || m.qty == null) && r0.labs.filter((l) => l.qty === '' || l.qty == null).length === 2, JSON.stringify(r0));
  const F0 = { menu: { sel: '.qb-section-menu-btn' }, band: { sel: '.qb-section-menu-btn', closest: 'div' }, rail: { sel: '#_totalsRailPanel' }, hdr: { sel: '.qb-header-bar' } };
  await rec.still(page, 'builder', { focus: await focus(page, F0) });
  await click(rec, page, await menuBtn(), 'Section menu');
  await rec.still(page, 'menu', { focus: await focus(page, { item: { text: 'Show Job Area', exact: true, within: '.qb-row-menu' }, menuBox: { sel: '.qb-row-menu' } }) });
  await click(rec, page, await mustText(page, '.qb-row-menu button', 'Show Job Area'), 'Show Job Area');
  await settle(page, 250);
  await holdScroll('Show Job Area');
  const APPLY = `button[onclick="applyAreaQty('SqFt',0)"]`;
  await rec.still(page, 'jobarea', { focus: await focus(page, { area: { sel: '#qb-area-sqft-0' }, apply: { sel: APPLY }, areaRow: { sel: '#qb-area-sqft-0', closest: 'div' } }) });
  await click(rec, page, '#qb-area-sqft-0', 'Job area');
  await type(rec, page, String(E.jobArea), 'Job area', { stillEach: true, name: 'area' });
  await click(rec, page, APPLY, 'Apply');
  // the app opens "Round Labor Up?" 120 ms after Apply (materials went past the area: cartons)
  await page.waitForFunction(() => /Round Labor Up/i.test((document.getElementById('modal') || {}).innerText || ''), { timeout: 5000 });
  await settle(page, 300);
  await parkPointer(page);
  const toast = await toastText(page);
  const keepBtn = await mustText(page, '#modal button', `Keep labor at ${E.jobArea}`);
  await rec.still(page, 'roundup', { toast, focus: await focus(page, { modal: { sel: '#modal' }, keep: { text: `Keep labor at ${E.jobArea}`, within: '#modal', closest: 'button' }, toast: { sel: '#toast-container .toast', last: true } }) }, UNDER_DIALOG);
  check('quote: apply toast', toast.includes(E.applyToast), toast);
  await click(rec, page, keepBtn, `Keep labor at ${E.jobArea}`);
  await page.waitForFunction(() => !document.querySelector('#modal-overlay.active'), { timeout: 5000 });
  await settle(page, 350);
  await holdScroll('Keep labor');
  await parkPointer(page);
  const r1 = await rows();
  const want = E.rows;
  check('quote: lines = the dataset (cartons snapped, labor kept at the area)', JSON.stringify(r1.mats.map((m) => [m.name, Number(m.qty)])) === JSON.stringify(want.materials.map((m) => [m.name, m.qty])) && JSON.stringify(r1.labs.map((l) => [l.name, Number(l.qty)])) === JSON.stringify(want.labors.map((l) => [l.name, l.qty])), JSON.stringify(r1));
  const railTxt = await page.evaluate(() => { const p = document.getElementById('_totalsRailPanel'); return p ? p.innerText.replace(/\s+/g, ' ').trim() : ''; });
  check(`quote: QUOTE TOTAL card shows ${E.quote.taxLabel} and ${money(E.quote.total)}`, railTxt.includes(E.quote.taxLabel) && railTxt.includes(money(E.quote.total)), railTxt);
  await rec.still(page, 'applied', { railTxt, focus: await focus(page, { qtyMat: { sel: '#qb-qty-mat-0' }, rowMat: { sel: '#qb-qty-mat-0', closest: 'tr' }, hint: { sel: '#qb-qty-extra-mat-0' }, rail: { sel: '#_totalsRailPanel' }, gt: { text: 'GRAND TOTAL', within: '#_totalsRailPanel', closest: '.totals-row' }, tax: { text: E.quote.taxLabel, within: '#_totalsRailPanel', closest: '.totals-row' }, band: { sel: '.qb-section-menu-btn', closest: 'div' }, qtyLab0: { sel: '#qb-qty-lab-0' }, qtyLab2: { sel: '#qb-qty-lab-2' }, rowLab2: { sel: '#qb-qty-lab-2', closest: 'tr' }, areaInput: { sel: '[id^="qb-area-sqft-"]' } }) });

  // Off camera: Save; at chain.times.sent the quote is marked sent and its customer link made
  // (Share → Mark Sent, Share → Copy Customer Link).
  await page.click('.qb-header-bar button[onclick="saveQuoteDraft()"]');
  await settle(page, 600);
  const anyway = await byText(page, 'button', 'Save Anyway');
  if (anyway) { await anyway.click(); await settle(page, 500); }
  const saved = await page.waitForFunction((n) => [...document.querySelectorAll('#toast-container .toast')].some((t) => t.innerText.includes(n + ' saved')), { timeout: 8000 }, E.quote.number).then(() => true, () => false);
  check('quote: saved', saved, await toastText(page));
  await flush(page);
  // Share menu items are clicked by their exact labels only.
  const shareItem = async (label) => {
    await page.addStyleTag({ content: '.qb-header-bar .hdr-share-btn{display:inline-flex!important}' });   // off camera only
    await page.click('.qb-header-bar button[onclick^="openShareMenu"]');
    await settle(page, 300);
    const h = await page.evaluateHandle((label) => {
      const els = [...document.querySelectorAll('body *')].filter((e) => e.offsetParent !== null && (e.innerText || '').replace(/\s+/g, ' ').trim() === label);
      els.sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length);
      return els[0] || null;
    }, label);
    const el = h.asElement(); if (!el) throw new Error('share menu item not found: ' + label);
    await el.click();
    await settle(page, 500);
  };
  await deskPage(PT(CLK.day0, hmOf(TIMES.sent)));
  await openApp(page, `quote-builder?editId=${E.quote.id}`);
  await shareItem('Mark Sent');
  await openApp(page, `quote-builder?editId=${E.quote.id}`);
  await shareItem('Copy Customer Link');
  check('quote: link copied toast', (await toastText(page)).includes('Quote link copied'), await toastText(page));
  await flush(page);
  const q = (await db(page, 'quotes')).find((x) => x.number === E.quote.number);
  check('quote: stored as sent with a customer link', q.status === 'sent' && !!q.public_token, `${q.status} token=${!!q.public_token} total=${q.total}`);
  // the app stores the day a quote was sent (no time); the clock read chain.times.sent when it was marked
  check('quote: sent on the story\'s first day', String(q.sent_at || '').slice(0, 10) === CLK.day0, q.sent_at);
  check('quote: stored total = dataset', Math.abs(q.total - E.quote.total) < 0.005, q.total);
  rec.note({ story: 'saved, marked sent at ' + hmOf(TIMES.sent) + ', customer link made (off camera)' });
}

// ------------------------------------------------------------- scene: approve (phone)
async function sceneApprove() {
  await park();                                    // the office app is closed while the customer approves
  // Chuck opens the link at chain.times.viewed (the app logs the view) and approves at
  // chain.times.approved — the phone's clock is moved between the two (no reload).
  const page = await iso.newPage({ ...PHONE, clock: PT(CLK.day0, hmOf(TIMES.viewed)) });
  page.on('dialog', async (d) => { log('PHONE DIALOG', d.message()); await d.accept(); });
  const q = (await db(desk, 'quotes')).find((x) => x.number === E.quote.number);
  if (!q || !q.public_token) throw new Error(`${E.quote.number} has no customer link yet (run the quote scene first)`);
  await page.goto(`${iso.origin}/q.html?t=${q.public_token}`, { waitUntil: 'load' });
  await page.waitForSelector('#approve-btn', { timeout: 15000 });
  await settle(page, 300);
  rec.begin('approve', { kind: 'phone', css: { w: PHONE.width, h: PHONE.height }, dpr: PHONE.dpr, day: CLK.day0, clock: hmOf(TIMES.approved) });
  const tall = async (name, specs) => {
    const f = specs ? await focus(page, specs, true) : {};
    const hide = await page.addStyleTag({ content: '#dl-pdf{visibility:hidden!important}' });
    const file = await rec.still(page, name, { focus: f }, { fullPage: true });
    await hide.evaluate((el) => el.remove());
    return file;
  };
  // the fixed "Download PDF" button, captured once so the compositor keeps it fixed while scrolling
  const dl = await boxOf(page, '#dl-pdf').catch(() => null);
  if (dl) { const f = 'approve-dlpdf.png'; await page.screenshot({ path: path.join(OUT, 'stills', f), clip: { x: dl.x, y: dl.y, width: dl.w, height: dl.h } }); rec.note({ overlay: 'dlpdf', file: f, box: dl }); }
  const totalText = await page.evaluate(() => (document.body.innerText.match(/TOTAL\s*\$[\d,]+\.\d\d/g) || []).join(' | ').replace(/\s+/g, ' '));
  check('phone: the quote total = dataset', totalText.includes(money(E.quote.total)), totalText);
  await tall('tall-0', { header: { text: E.quote.number, exact: true }, total: { text: money(E.quote.total), exact: true, last: true }, approve: { sel: '#approve-btn' }, lines: { text: E.rows.materials[0].name, last: false } });
  const tapEl = async (sel, label) => {
    const h = await page.$(sel); if (!h) throw new Error('phone: missing ' + sel);
    // scroll so the target sits in the lower-middle of the screen, like a thumb would
    const docBox = await h.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top + window.scrollY, w: r.width, h: r.height }; });
    const targetScroll = Math.max(0, Math.round(docBox.y - PHONE.height * 0.55));
    await page.evaluate((y) => window.scrollTo(0, y), targetScroll);
    await settle(page, 150);
    const b = await boxOf(page, h);
    const x = b.x + b.w / 2, y = b.y + b.h / 2;
    await page.touchscreen.tap(x, y);
    const sy = await page.evaluate(() => window.scrollY);
    rec.action({ type: 'click', tap: true, label, x, y, box: b, scrollY: sy, docY: y + sy });
  };
  const ints0 = (await db(desk, 'quote_interactions')).filter((x) => x.quote_id === q.id).map((x) => x.kind);
  check('phone: opening the link logged a view', ints0.includes('view'), ints0.join(','));
  await iso.setClock(page, PT(CLK.day0, hmOf(TIMES.approved)));
  // q.html reloads 600 ms after the approval; the harness answers that reload after 1.6 s (a
  // real network takes a moment too), so the app's own toast can be photographed before it goes.
  await fetch(`${iso.origin}/__harness/delay-next?path=/q.html&ms=1600`);
  const reloaded = page.waitForNavigation({ waitUntil: 'load', timeout: 15000 }).catch(() => null);
  await tapEl('#approve-btn', 'Approve Quote');
  await page.waitForFunction(() => document.getElementById('toast') && document.getElementById('toast').classList.contains('show'), { timeout: 5000 });
  const ptoast = await page.evaluate(() => document.getElementById('toast').innerText.replace(/\s+/g, ' ').trim());
  await rec.still(page, 'toast', { viewport: true, toast: ptoast });
  check('phone: customer toast = dataset', ptoast.includes(E.customerToast), ptoast);
  await reloaded;
  // the reload is a new document: keep its clock at the approval time
  await page.waitForSelector('.approved-stamp', { timeout: 15000 });
  await settle(page, 300);
  const stampT = await page.$eval('.approved-stamp', (e) => getComputedStyle(e).transform);
  check('phone: APPROVED stamp is level', stampT === 'none' || /^matrix\(1, 0, 0, 1,/.test(stampT), stampT);
  await tall('tall-1-approved', { stamp: { sel: '.approved-stamp' }, done: { text: 'Quote Approved' }, header: { text: E.quote.number, exact: true }, total: { text: money(E.quote.total), exact: true, last: true } });
  const q2 = (await db(desk, 'quotes')).find((x) => x.number === E.quote.number);
  check('phone: quote approved in store at chain.times.approved', q2.status === 'approved' && Math.abs(Date.parse(q2.approved_at) - PT(CLK.day0, hmOf(TIMES.approved))) < 120000, `${q2.status} ${q2.approved_at}`);
  await page.close();
}

// ------------------------------------------------------------- scene: the office converts it
async function sceneConvert() {
  rec.begin('convert', { kind: 'desktop', css: { w: DESK.width, h: DESK.height }, dpr: DESK.dpr, day: CLK.day0, clock: hmOf(TIMES.converted), keepOut: MONEY_FIX_DOC,
    // The yellow "This quote is locked" banner sits under the header on every builder shot and its
    // words change with the money fix: it cannot be framed out (the button is above it), so it is
    // listed for the report instead.
    fixSensitive: ['the builder\'s "This quote is locked" banner (new text with the money fix)'] });
  const page = await deskPage(PT(CLK.day0, hmOf(TIMES.converted)));
  await openApp(page, `quote-builder?editId=${E.quote.id}`);
  await scrollContentTo(page, 0);
  const btnLabel = await page.$eval('#convert-approved-quote', (e) => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
  check('convert: the builder offers the button = dataset', btnLabel.includes(E.convertButton.replace(/^\S+\s/, '')), btnLabel);
  const F = { btn: { sel: '#convert-approved-quote' }, banner: { text: 'This quote is locked', closest: 'div' }, title: { sel: '.qb-header-bar' } };
  await rec.still(page, 'quote', { focus: await focus(page, F) });
  await click(rec, page, '#convert-approved-quote', 'Create WO & Invoice');
  await page.waitForSelector('#confirm-convert-quote', { visible: true, timeout: 5000 });
  await settle(page, 300);
  const dlg = await page.evaluate(() => (document.getElementById('modal') || {}).innerText.replace(/\s+/g, ' ').trim());
  check('convert: dialog = dataset', dlg.includes(E.convertDialog.title.replace(/^\S+\s/, '')) && dlg.includes(E.convertDialog.body), dlg);
  await rec.still(page, 'modal', { focus: await focus(page, { modal: { sel: '#modal' }, ok: { sel: '#confirm-convert-quote' } }) }, UNDER_DIALOG);
  await click(rec, page, '#confirm-convert-quote', 'Create Work Order & Invoice');
  await page.waitForFunction((n) => (data.jobs || []).some((j) => j.number === n), { timeout: 10000 }, E.workOrderNumber);
  await settle(page, 600);
  await parkPointer(page);
  const toast = await toastText(page);
  // The app's toast sits at the top right, above the totals card's margin row (kept out of frame):
  // the shot on it is tight, so this still is captured at 3x (same layout, more pixels).
  await page.setViewport({ width: DESK.width, height: DESK.height, deviceScaleFactor: Math.max(DESK.dpr, 3) });
  await settle(page, 400);
  await rec.still(page, 'done', { toast, view: await page.evaluate(() => currentView), focus: await focus(page, { toast: { sel: '#toast-container .toast', last: true }, title: { sel: '.qb-header-bar' }, rail: { sel: '#_totalsRailPanel' } }) });
  await page.setViewport({ width: DESK.width, height: DESK.height, deviceScaleFactor: DESK.dpr });
  check('convert: toast = dataset', toast.includes(E.approvalToast), toast);
  await flush(page);
  const job = (await db(page, 'jobs')).find((j) => j.number === E.workOrderNumber);
  const inv = (await db(page, 'invoices')).find((i) => i.number === E.invoiceNumber);
  check(`convert: ${E.workOrderNumber} created`, !!job, job && job.status);
  check(`convert: ${E.invoiceNumber} created`, !!inv, inv && `${inv.subtotal} + ${inv.tax} = ${inv.total}`);
  if (!job || !inv) throw new Error('conversion did not produce the work order / invoice');
  check(`${E.invoiceNumber} total = dataset`, Math.abs(inv.total - E.invoice.total) < 0.005, `${inv.total} vs ${E.invoice.total}`);
  const cu = (await db(page, 'customers')).find((c) => c.id === job.customer_id);
  check('convert: the lead became customer Chuck Miller', cu && cu.name === E.lead.name, cu && cu.name);
  if (E.property) { const props = (cu && cu.properties) || []; check(`convert: the site saved as the customer's "${E.property.name}" property`, props.some((p) => (p.name || p.label) === E.property.name), JSON.stringify(props.map((p) => p.name || p.label))); }
  Object.assign(rec.scene, { jobId: job.id, invoiceId: inv.id });
  await proveQuoteTimes(page);
}

// '09:05' → '9:05 AM': the dataset's wall clock as the app prints a time, by string arithmetic
// alone (no Date, no time zone), so a wrong shop offset cannot hide on both sides of a check.
const clock12 = (hm) => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (iso) => `${MON[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}, ${iso.slice(0, 4)}`;   // 'Dec 17, 2026'

// Proof shots (not in the cut): what the app itself prints for QT-5981's day, read off the builder
// at the convert clock in the shop's time zone (Chrome runs in SHOP_TZ) — the 📋 version menu's
// "Sent" version (saved when the office marked it sent) and the 👁 activity list (Chuck's view
// and approval, logged by the customer page). Stamps an hour off (a fixed -07:00 in December)
// fail these.
async function proveQuoteTimes(page) {
  const tz = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  check('on camera: the app runs in the shop\'s time zone', tz === SHOP_TZ, tz);
  await openApp(page, `quote-builder?editId=${E.quote.id}`);
  await scrollContentTo(page, 0);
  await parkPointer(page);
  // 📋 Current Version ▾ — the versions, newest first; the one marked Sent is the send.
  await page.click('.qb-header-bar .hdr-version-btn');
  await page.waitForSelector('#_hdrSettingsMenu', { visible: true, timeout: 5000 });
  const versions = await page.$$eval('#_hdrSettingsMenu button', (bs) => bs.map((b) => ({
    label: ((b.querySelector('span:not(.ico):not(.hdr-menu-badge)') || b).textContent || '').replace(/\s+/g, ' ').trim(),
    badge: ((b.querySelector('.hdr-menu-badge') || {}).textContent || '').trim(),          // (CSS shows it in capitals)
  })));
  await rec.still(page, 'proof-sent', { proof: true, versions, focus: await focus(page, { menu: { sel: '#_hdrSettingsMenu' }, btn: { sel: '.qb-header-bar .hdr-version-btn' } }) }, UNDER_DIALOG);
  const sentWant = `${dayLabel(CLK.day0)} · ${clock12(hmOf(TIMES.sent))}`;
  const sentRows = versions.filter((v) => v.badge === 'Sent');
  check(`on camera: ${E.quote.number} sent ${clock12(hmOf(TIMES.sent))} (📋 version menu: "${sentWant}" · Sent)`, sentRows.length === 1 && sentRows[0].label === sentWant, JSON.stringify(versions));
  await page.click('.qb-header-bar .hdr-version-btn');                    // the button toggles the menu shut
  await settle(page, 200);
  // 👁 activity — Chuck's view and approval with the times the app prints.
  await page.click(`.qb-header-bar button.doc-eye[data-doc-eye="quote:${E.quote.id}"]`);
  await page.waitForSelector('#doc-act-pop', { visible: true, timeout: 5000 });
  const pop = await page.$eval('#doc-act-pop', (p) => ({
    seen: ((p.querySelector('.doc-act-seen') || {}).innerText || '').replace(/\s+/g, ' ').trim(),
    days: [...p.querySelectorAll('.doc-act-day')].map((d) => d.textContent.trim()),         // (CSS shows it in capitals)
    rows: [...p.querySelectorAll('.doc-act-row')].map((r) => ({
      label: ((r.querySelector('.doc-act-lbl') || {}).innerText || '').trim(),
      sub: ((r.querySelector('.doc-act-sub') || {}).innerText || '').trim(),
      time: ((r.querySelector('.doc-act-time') || {}).innerText || '').trim(),
    })),
  }));
  await rec.still(page, 'proof-approved', { proof: true, activity: pop, focus: await focus(page, { pop: { sel: '#doc-act-pop' } }) }, UNDER_DIALOG);
  // Chuck's approval from the link ("by the customer online"). The app's conversion logs one more,
  // "Approved · in the app by <user>", at the convert time even though the quote was already
  // approved (index.html: approveQuote calls _logQuoteApproval unconditionally) — noted, not checked.
  const approvedRows = pop.rows.filter((r) => r.label === 'Approved' && /customer online/.test(r.sub));
  const inApp = pop.rows.filter((r) => r.label === 'Approved' && /^in the app/.test(r.sub));
  if (inApp.length) log(`NOTE the conversion logged its own approval too: ${inApp.map((r) => `"Approved · ${r.sub}" ${r.time}`).join(', ')} (convert clock ${clock12(hmOf(TIMES.converted))}). Not in the cut.`);
  // newest first; q.html logs a view on every load, so its reload after the approval adds one
  const viewedRows = pop.rows.filter((r) => r.label === 'Customer viewed');
  check(`on camera: ${E.quote.number} approved ${clock12(hmOf(TIMES.approved))} (👁 activity)`, approvedRows.length === 1 && approvedRows[0].time === clock12(hmOf(TIMES.approved)), JSON.stringify(pop.rows));
  check(`on camera: ${E.quote.number} first viewed ${clock12(hmOf(TIMES.viewed))} (👁 activity)`, viewedRows.length >= 1 && viewedRows[viewedRows.length - 1].time === clock12(hmOf(TIMES.viewed)), JSON.stringify(pop.rows));
  const firstWant = `First viewed ${dayLabel(CLK.day0).replace(/, \d{4}$/, '')}, ${clock12(hmOf(TIMES.viewed))}`;
  check(`on camera: 👁 "${firstWant}", all on ${dayLabel(CLK.day0)} ("Today")`, pop.seen.startsWith(firstWant) && pop.days.length === 1 && pop.days[0] === 'Today', `${pop.seen} · ${pop.days.join(', ')}`);
  await page.keyboard.press('Escape');                                    // the app closes the popover on Escape
  await settle(page, 200);
  check('proof popovers closed', await page.evaluate(() => !document.getElementById('doc-act-pop') && !document.getElementById('_hdrSettingsMenu')));
}

// ------------------------------------------------------------- the QT-330 thread (off camera)
// The dataset's other job runs beside Chuck's (export-fixture.mjs: story.thread330): Dev & Anjali
// Prasad's QT-330 → WO-330 / IN-330 → JPO-1193…1196. Its Fri Dec 18 comes before the office orders
// Chuck's materials (FILM.ordersClock), so the app numbers Chuck's PO JPO-1197, as the dataset
// does. The app makes the thread's documents itself: the customer page's approval call (the same
// RPC q.html sends: Smoked Hickory + the stairs), the builder's Create WO & Invoice and the Order
// Materials window, each at its film-only time (thread330.times). The rest are rows, as Chuck's
// off-camera steps are. Nothing here is filmed: no still, no recorded action (page.click, not
// click()), no sound.
const X3 = FX.story.thread330, E3 = X3.expect;
const T3 = (hm) => PT(X3.day, hm);
const lineRows = (j) => ({
  mats: (j.materials || []).filter((m) => !m.isBundle && (m.item || m.productName)).map((m) => [m.item || m.productName, Number(m.quantity)]),
  labs: (j.labors || []).map((l) => [l.name, Number(l.quantity)]),
});
async function thread330Dec18() {
  const TM = X3.times;
  // Thu Dec 17, after Chuck's conversion: Marisol measured QT-330 and sent it (rows).
  await story(`${E3.quote} measured and sent (${CLK.day0} ${TM.sent})`, async (p) => {
    const rows = await db(p, 'quotes');
    if (!rows.some((q) => q.id === X3.sent.id)) throw new Error(`${E3.quote} is not in the starting tables`);
    await dbWrite(p, 'quotes', rows.map((q) => (q.id === X3.sent.id ? X3.sent : q)));
  });
  // Fri Dec 18, 7:40: the Prasads approve on the customer page — its approval call, with their picks.
  await deskPage(T3(TM.approved));
  await story(`${E3.customer} approve ${E3.quote} online: ${X3.approval.picks.join(' + ')} (${X3.day} ${TM.approved})`, async (p) => {
    const r = await p.evaluate(async (a) => { const { data, error } = await window.supabase.createClient(location.origin, 'film-store').rpc('approve_quote_by_token', a); return { data, error: error ? String(error.message || error) : null }; }, { token: X3.approval.token, options: X3.approval.options });
    if (r.error || !r.data) throw new Error(`${E3.quote}: the approval call failed: ${r.error || 'no quote for the token'}`);
    const q = (await db(p, 'quotes')).find((x) => x.id === X3.sent.id);
    check(`thread: ${E3.quote} approved at ${TM.approved} with ${X3.approval.picks.join(' + ')}`, q.status === 'approved' && Math.abs(Date.parse(q.approved_at) - T3(TM.approved)) < 120000 && JSON.stringify(q.selected_options) === JSON.stringify(X3.approval.options), `${q.status} ${q.approved_at} ${JSON.stringify(q.selected_options)}`);
  });
  // 8:05: the office turns the approval into WO-330 + IN-330 in the builder (the app also makes
  // the lead a customer).
  let page = await deskPage(T3(TM.converted));
  await openApp(page, `quote-builder?editId=${X3.sent.id}`);
  await scrollContentTo(page, 0);
  await page.click('#convert-approved-quote');
  await page.waitForSelector('#confirm-convert-quote', { visible: true, timeout: 5000 });
  await settle(page, 300);
  await page.click('#confirm-convert-quote');
  await page.waitForFunction((n) => (data.jobs || []).some((j) => j.number === n), { timeout: 10000 }, E3.workOrder);
  await settle(page, 600);
  const toast = await toastText(page);
  await flush(page);
  check(`thread: convert toast = dataset ("${E3.approvalToast}")`, toast.includes(E3.approvalToast), toast);
  const job = (await db(page, 'jobs')).find((j) => j.number === E3.workOrder);
  const inv = (await db(page, 'invoices')).find((i) => i.number === E3.invoice);
  if (!job || !inv) throw new Error(`thread: the conversion did not make ${E3.workOrder} / ${E3.invoice}`);
  const M3 = E3.invoiceMoney;
  check(`thread: ${E3.invoice} = dataset (${money(M3.subtotal)} + ${money(M3.tax)} = ${money(M3.total)})`, Math.abs(inv.subtotal - M3.subtotal) < 0.005 && Math.abs(inv.tax - M3.tax) < 0.005 && Math.abs(inv.total - M3.total) < 0.005, `${inv.subtotal} + ${inv.tax} = ${inv.total}`);
  const rows = lineRows(job);
  check(`thread: ${E3.workOrder} lines = dataset (the picked floor, the stairs)`, JSON.stringify(rows.mats) === JSON.stringify(E3.woMaterials.map((m) => [m.name, m.qty])) && JSON.stringify(rows.labs) === JSON.stringify(E3.woLabors.map((l) => [l.name, l.qty])), JSON.stringify(rows));
  check(`thread: ${E3.workOrder} waits in Order Materials`, job.status === 'order_materials', job.status);
  const cu = (await db(page, 'customers')).find((c) => c.id === job.customer_id);
  check(`thread: ${E3.lead} became customer ${E3.customer} with a "${E3.property}" site`, cu && cu.name === E3.customer && (cu.properties || []).some((p) => (p.label || p.name) === E3.property), cu && `${cu.name} ${JSON.stringify((cu.properties || []).map((p) => p.label || p.name))}`);
  check(`thread: ${E3.lead} is no longer a lead`, !(await db(page, 'leads')).some((l) => l.number === E3.lead), '');
  // 8:20: the 50% deposit, paid online by card (rows).
  await story(`${E3.invoice}: deposit paid online by card (${X3.day} ${TM.deposit})`, async (p) => {
    const all = await db(p, 'invoices');
    await dbWrite(p, 'invoices', all.map((i) => (i.id !== inv.id ? i : { ...i, payments: [X3.deposit.payment], amount_paid: X3.deposit.amount_paid, status: X3.deposit.status })));
  });
  // 8:50: Order Materials on WO-330 — the office types each line's quantity and freight (the base
  // in whole 16 ft sticks, the supplier's freight on it), selects all, Finish.
  page = await deskPage(T3(TM.ordered));
  await openApp(page, `job-detail/${job.id}`);
  await page.click('button[onclick^="openOrderMaterialsModal"]');
  await page.waitForSelector('#modal-overlay.active', { timeout: 5000 });
  await settle(page, 300);
  const omLines = () => page.evaluate(() => ((window._omState || {}).lines || []).map((l, i) => ({ i, matNum: l.matNum, qty: Number(l.qty), freight: l.freight === '' ? 0 : Number(l.freight), locked: l.lockedState })));
  const fill = async (sel, value) => {
    await page.click(sel, { clickCount: 3 });
    await page.keyboard.type(String(value));
    await page.keyboard.press('Tab');                    // the box's change: the window redraws
    await settle(page, 200);
  };
  for (const want of X3.order.lines) {
    let L = (await omLines()).find((l) => l.matNum === want.matNum);
    if (!L || L.locked) throw new Error(`thread: Order Materials has no open line for ${want.matNum}: ${JSON.stringify(await omLines())}`);
    if (L.qty !== want.qty) await fill(`#modal input[onchange="_omUpdateLine(${L.i},'qty',+this.value)"]`, want.qty);
    if (Number(want.freight || 0) !== L.freight) await fill(`#modal input[onchange="_omUpdateLine(${L.i},'freight',this.value)"]`, want.freight);
    L = (await omLines()).find((l) => l.matNum === want.matNum);
    check(`thread: Order Materials ${want.matNum} reads ${want.qty} + freight ${money(want.freight || 0)}`, L.qty === want.qty && L.freight === Number(want.freight || 0), JSON.stringify(L));
  }
  await page.click('#modal input[type=checkbox][onchange^="_omToggleSelectAll"]');
  await settle(page, 250);
  await page.click('#modal .modal-footer button.btn-primary');
  await page.waitForFunction(() => !document.querySelector('#modal-overlay.active'), { timeout: 5000 });
  await settle(page, 400);
  const omToast = await toastText(page);
  await flush(page);
  const j2 = (await db(page, 'jobs')).find((j) => j.id === job.id);
  check(`thread: ${E3.workOrder} ordered → ${E3.orderedStatus}`, j2.status === E3.orderedStatus, `${j2.status} · ${omToast}`);
  const pos = (await db(page, 'job_pos')).filter((x) => x.job_id === job.id).sort((a, b) => String(a.number).localeCompare(String(b.number)));
  const got = pos.map((x) => [x.number, x.po_number, x.mat_num, Number(x.qty), Number(x.freight || 0)]);
  check(`thread: the app numbered ${E3.workOrder}'s POs ${E3.pos.map((x) => x.number).join(', ')} (= dataset)`, JSON.stringify(got) === JSON.stringify(E3.pos.map((x) => [x.number, x.poNumber, x.matNum, x.qty, Number(x.freight || 0)])), JSON.stringify(got));
  rec.note({ story: `thread ${E3.quote}: approved ${TM.approved}, converted ${TM.converted}, deposit ${TM.deposit}, ordered ${TM.ordered} (${X3.day})`, pos: got });
  return { jobId: job.id, invoiceId: inv.id };
}
// Dec 18–28, before the payment scene (rows, as Chuck's PO receipt is): WO-330 booked for Tanner
// (Dec 22–23), its POs in, installed; IN-330 ticked Final and paid in full by check — the work
// order reads Ready to be Paid; the strips and Tanner's labor costed (his labor unpaid until payday).
async function thread330Later() {
  const T = rec.manifest.thread330, LT = X3.later;
  await story(`${E3.workOrder}: ${LT.from}–${LT.to} — booked ${LT.job.scheduled_date} (${LT.job.duration_days} days), POs in ${LT.received}, installed, ${E3.invoice} paid in full: ${LT.job.status}`, async (p) => {
    const pos = await db(p, 'job_pos');
    await dbWrite(p, 'job_pos', pos.map((x) => (x.job_id !== T.jobId ? x : { ...x, status: 'received', received_at: LT.received })));
    const jobs = await db(p, 'jobs');
    await dbWrite(p, 'jobs', jobs.map((x) => (x.id !== T.jobId ? x : { ...x, ...LT.job, materials: (x.materials || []).map((m) => (m.isBundle ? m : { ...m, matReceivedAt: LT.received })) })));
    const invs = await db(p, 'invoices');
    await dbWrite(p, 'invoices', invs.map((x) => (x.id !== T.invoiceId ? x : { ...x, ...LT.invoice })));
    const jc = (await db(p, 'job_costs')).filter((c) => c.job_id !== T.jobId);
    await dbWrite(p, 'job_costs', jc.concat(LT.jobCosts.map((c) => ({ ...c, job_id: T.jobId }))));
  });
}

// ------------------------------------------------------------- scene: work order
async function sceneWO() {
  const { jobId, invoiceId } = rec.manifest.scenes.convert;
  // Off camera, Fri Dec 18 before 9:20: the QT-330 thread (its POs come before Chuck's).
  rec.manifest.thread330 = await thread330Dec18();
  // Off camera, Fri Dec 18 (dataset): Chuck pays the 50% deposit on the live invoice by card.
  await story(`deposit paid online by card (${DAY.deposit})`, async (p) => {
    const rows = await db(p, 'invoices');
    const inv = rows.find((i) => i.id === invoiceId);
    inv.payments = [FX.story.depositPayment]; inv.amount_paid = FX.story.depositPayment.amount; inv.status = 'deposit';
    await dbWrite(p, 'invoices', rows);
  });
  rec.begin('wo', { kind: 'desktop', css: { w: DESK.width, h: DESK.height }, dpr: DESK.dpr, day: DAY.ordered, clock: FILM.ordersClock, jobId, invoiceId, keepOut: MONEY_FIX_WO });
  const page = await deskPage(PT(DAY.ordered, FILM.ordersClock));
  await openApp(page, `job-detail/${jobId}`);
  const HB = { hdr: { sel: '.qb-header-bar' }, status: { text: 'Order Materials', within: '.qb-header-bar', last: true }, om: { sel: 'button[onclick^="openOrderMaterialsModal"]' } };
  // the paper's schedule fields (Start / End / Installer) and the header's status badge
  const WOF = (status) => ({ badge: { text: status, exact: true, within: '.qb-header-bar' }, wsStart: { sel: '#wo-sched-start' }, wsEnd: { sel: '#wo-sched-end' }, wsInst: { sel: 'select[onchange^="updateJobInstaller"]' }, wsGrid: { sel: '#wo-sched-start', closest: 'div[style*="grid-template-columns:78px"]' } });
  await rec.still(page, 'start', { focus: await focus(page, { ...HB, ...WOF('order materials') }) });
  await click(rec, page, 'button[onclick^="openOrderMaterialsModal"]', 'Order Materials');
  await page.waitForSelector('#modal-overlay.active', { timeout: 5000 });
  await settle(page, 300);
  const selAll = '#modal input[type=checkbox][onchange^="_omToggleSelectAll"]';
  await rec.still(page, 'om-modal', { focus: await focus(page, { modal: { sel: '#modal' }, selAll: { sel: selAll }, finish: { sel: '#modal .modal-footer button.btn-primary' } }) }, UNDER_DIALOG);
  const allChecked = await page.$eval(selAll, (e) => e.checked).catch(() => null);
  if (allChecked !== true) {
    await click(rec, page, selAll, 'Select all');
    await settle(page, 250);
    await rec.still(page, 'om-selected', { focus: await focus(page, { modal: { sel: '#modal' }, finish: { sel: '#modal .modal-footer button.btn-primary' } }) }, UNDER_DIALOG);
  }
  await click(rec, page, '#modal .modal-footer button.btn-primary', 'Finish');
  await page.waitForFunction(() => !document.querySelector('#modal-overlay.active'), { timeout: 5000 });
  await settle(page, 400);
  await parkPointer(page);
  const omToast = await toastText(page);
  await rec.still(page, 'ordered', { toast: omToast, focus: await focus(page, { toast: { sel: '#toast-container .toast', last: true }, hdr: { sel: '.qb-header-bar' }, si: { sel: 'button[onclick^="openScheduleJobModal"]' }, ...WOF('ready to schedule') }) });
  await flush(page);
  let j = (await db(page, 'jobs')).find((x) => x.id === jobId);
  check(`${E.workOrderNumber}: ordered → Ready to Schedule`, j.status === 'ready_to_schedule', j.status);
  check('Order Materials toast = dataset', omToast.includes(E.orderToast), omToast);
  const pos = (await db(page, 'job_pos')).filter((x) => x.job_id === jobId);
  check('Order Materials made the dataset PO', pos.length === FX.story.po.length && pos.every((x, i) => x.po_number === FX.story.po[i].poNumber && Number(x.qty) === FX.story.po[i].qty), pos.map((x) => `${x.number} ${x.po_number} ${x.mat_num} ${x.qty}`).join(', '));
  rec.note({ pos: pos.map((x) => ({ number: x.number, poNumber: x.po_number })), datasetPO: FX.story.po.map((x) => x.number) });
  // QT-330's four POs came first this morning (thread330Dec18): the app numbers Chuck's as the
  // dataset does. On camera in small type: the costing page's Recorded Costs list (chapter 6).
  check(`${E.workOrderNumber}: the app numbered its PO ${E.jpoNumber} (= dataset)`, pos.length === 1 && pos[0].number === E.jpoNumber, pos.map((x) => x.number).join(', '));

  // Same day (dataset: scheduled D+1): Schedule Install — start + end dates and the installer.
  await click(rec, page, 'button[onclick^="openScheduleJobModal"]', 'Schedule Install');
  await page.waitForSelector('#sched-date', { timeout: 5000 });
  await settle(page, 300);
  const SM = { modal: { sel: '#modal' }, start: { sel: '#sched-date' }, end: { sel: '#sched-end' }, span: { sel: '#sched-span' }, inst: { sel: '#sched-installer' }, ok: { sel: '#modal .modal-footer .btn-primary' } };
  await rec.still(page, 'si-modal', { focus: await focus(page, SM) }, UNDER_DIALOG);
  const IN = FX.story.install;
  const nDays = Math.round((Date.parse(IN.end) - Date.parse(IN.start)) / 864e5) + 1;
  await typeDate(page, '#sched-date', IN.start, 'Start date', { name: 'start', stillOpts: UNDER_DIALOG });
  await watchChanges(page, '#sched-end');
  // Tab out of the start box (month → day → year → End date): its one change goes through and
  // the app fills the end with the start (a new work order is a one-day job until told otherwise).
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
  rec.action({ type: 'keys', label: 'Tab to End date', keys: 3, count: 1 });
  await settle(page, 150);
  await committed(page, '#sched-date', IN.start, 'Start date');
  const endAuto = await page.$eval('#sched-end', (e) => e.value);
  check('schedule: the app filled the end with the start', endAuto === IN.start, endAuto);
  check('schedule: the End box has the keyboard', (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'sched-end');
  await rec.still(page, 'si-start', { endAuto, focus: await focus(page, SM) }, UNDER_DIALOG);
  if (IN.end !== endAuto) {
    // the dataset's install runs longer: retype the end's day (ArrowRight: month → day)
    if (IN.end.slice(0, 8) !== endAuto.slice(0, 8)) throw new Error(`schedule: end ${IN.end} is not in the start's month (${endAuto})`);
    await page.keyboard.press('ArrowRight');
    const dd = IN.end.slice(8, 10);
    await type(rec, page, dd, 'End date', { keys: dd.split(''), shown: dd, kind: 'date', stillEach: true, name: 'end', stillOpts: UNDER_DIALOG });
    await settle(page, 120);
    check(`End date: the box reads ${IN.end}`, (await page.$eval('#sched-end', (e) => e.value)) === IN.end, await page.$eval('#sched-end', (e) => e.value));
  }
  // Leaving the End box (the installer list) sends its one change: the app counts the days.
  await click(rec, page, '#sched-installer', 'Installer');
  if (IN.end !== endAuto) await committed(page, '#sched-end', IN.end, 'End date');
  await page.keyboard.press('Escape');                                         // the native list is never drawn headless
  await settle(page, 150);
  const span = await page.$eval('#sched-span', (e) => e.innerText.replace(/\s+/g, ' ').trim());
  check(`schedule: the app reads a ${nDays}-day install`, nDays === 1 ? /One-day install/.test(span) : span.includes(`${nDays}-day install`), span);
  await rec.still(page, 'si-end', { span, focus: await focus(page, SM) }, UNDER_DIALOG);
  // The installer list still has the keyboard: typing the first name picks it (the list's own
  // type-ahead), the app's change handler runs as for a click on the option.
  await pickByTyping(page, '#sched-installer', IN.installer.name.split(' ')[0], IN.installer.id, 'Pick ' + IN.installer.name);
  await rec.still(page, 'si-installer', { focus: await focus(page, SM) }, UNDER_DIALOG);
  await click(rec, page, '#modal .modal-footer .btn-primary', 'Schedule');
  await page.waitForFunction(() => !document.querySelector('#modal-overlay.active'), { timeout: 5000 });
  await settle(page, 400);
  await parkPointer(page);
  const siToast = await toastText(page);
  await rec.still(page, 'scheduled', { toast: siToast, focus: await focus(page, { toast: { sel: '#toast-container .toast', last: true }, hdr: { sel: '.qb-header-bar' }, ...WOF('scheduled') }) });
  await flush(page);
  j = (await db(page, 'jobs')).find((x) => x.id === jobId);
  check(`${E.workOrderNumber} scheduled: start, ${nDays} days, ${IN.installer.name}`, j.status === 'scheduled' && j.scheduled_date === IN.start && Number(j.duration_days) === nDays && j.crew === IN.installer.id, `${j.status} ${j.scheduled_date} ${j.duration_days}d crew=${j.crew}`);
  check('schedule toast = dataset', siToast.includes(E.scheduleToast), siToast);
}

// ------------------------------------------------------------- scene: payment
async function scenePay() {
  const { jobId, invoiceId } = rec.manifest.scenes.convert;
  // Off camera, Mon Dec 21 (dataset): the PO comes in. Receiving a PO also marks its work-order line in.
  const PO = FX.story.po;
  await story(`materials received (${PO.map((x) => x.receivedAt).join(', ')})`, async (p) => {
    const all = await db(p, 'job_pos');
    await dbWrite(p, 'job_pos', all.map((x) => {
      if (x.job_id !== jobId) return x;
      const d = PO.find((y) => y.poNumber === x.po_number) || PO[0];
      return { ...x, status: 'received', received_at: d.receivedAt };
    }));
    const jobs = await db(p, 'jobs');
    await dbWrite(p, 'jobs', jobs.map((x) => (x.id !== jobId ? x : { ...x, materials: (x.materials || []).map((m) => (m.isBundle ? m : { ...m, matReceivedAt: PO[0].receivedAt })) })));
  });
  // Off camera, the install's last day (dataset markedFinal): the office ticks Final on IN-5981.
  let page = await deskPage(PT(DAY.markedFinal, '16:30'));
  await openApp(page, `invoice-detail/${invoiceId}`);
  let inv = (await db(page, 'invoices')).find((i) => i.id === invoiceId);
  if (!inv.final_invoice) { const fin = await page.$('#ib-final-btn'); if (fin) { await fin.click(); await settle(page, 300); await flush(page); } inv = (await db(page, 'invoices')).find((i) => i.id === invoiceId); }
  check(`${E.invoiceNumber} marked final on ${DAY.markedFinal}`, !!inv.final_invoice, String(inv.final_invoice));
  // Off camera, the morning after the install (dataset completed): the app moves the work
  // order to Final Invoice by itself (_plAutoAdvanceSweep on load).
  page = await deskPage(PT(DAY.completed, FILM.finalClock));
  await openApp(page, `job-detail/${jobId}`);
  await flush(page);
  let j = (await db(page, 'jobs')).find((x) => x.id === jobId);
  check(`the app moved ${E.workOrderNumber} to Final Invoice on ${DAY.completed}`, j.status === 'final_invoice', j.status);
  rec.note({ story: `${E.invoiceNumber} ticked Final (${DAY.markedFinal}); the app moved ${E.workOrderNumber} to Final Invoice (${DAY.completed})` });
  await thread330Later();

  const BC = FX.story.balanceCheck;
  rec.begin('pay', { kind: 'desktop', css: { w: DESK.width, h: DESK.height }, dpr: DESK.dpr, day: BC.date, clock: FILM.payClock, keepOut: MONEY_FIX_DOC });
  page = await deskPage(PT(BC.date, FILM.payClock));
  await openApp(page, `invoice-detail/${invoiceId}`);
  await rec.still(page, 'start', { focus: await focus(page, { take: { sel: 'button[onclick^="openTakePaymentModal"]' }, hdr: { sel: '.qb-header-bar' }, rail: { sel: '#_totalsRailPanel' } }) });
  const take = (await page.$$('button[onclick^="openTakePaymentModal"]'))[0];
  if (!take) throw new Error('invoice: no Take Payment button');
  await click(rec, page, take, 'Take Payment');
  await page.waitForSelector('#pay-method', { timeout: 5000 });
  await settle(page, 300);
  const PM = { modal: { sel: '#modal' }, amt: { sel: '#pay-amt' }, method: { sel: '#pay-method' }, checkno: { sel: '#pay-checkno' }, ok: { sel: '#pay-confirm-btn' } };
  const m0 = await page.$eval('#pay-method', (el) => el.value);
  check('Take Payment opens on Cash, like the app', /^cash$/i.test(m0), m0);
  await rec.still(page, 'modal', { focus: await focus(page, PM) }, UNDER_DIALOG);
  const amt = await page.$eval('#pay-amt', (el) => el.value);
  check('Take Payment pre-fills the balance = dataset', Math.abs(Number(amt) - BC.amount) < 0.005, amt);
  await click(rec, page, '#pay-method', 'Method');
  await page.keyboard.press('Escape');                                         // the native list is never drawn headless
  await pickByTyping(page, '#pay-method', BC.method, BC.method, 'Pick ' + BC.method);
  await rec.still(page, 'check', { focus: await focus(page, PM) }, UNDER_DIALOG);
  await click(rec, page, '#pay-checkno', 'Check number');
  await type(rec, page, BC.checkNumber, 'Check number', { stillEach: true, name: 'checkno', stillOpts: UNDER_DIALOG });
  check('the amount is the one the app pre-filled', (await page.$eval('#pay-amt', (el) => el.value)) === amt, amt);
  await click(rec, page, '#pay-confirm-btn', 'Record Payment');
  await page.waitForFunction(() => !document.querySelector('#modal-overlay.active'), { timeout: 5000 });
  await settle(page, 400);
  await parkPointer(page);
  const toast = await toastText(page);
  await rec.still(page, 'paid', { toast, focus: await focus(page, { toast: { sel: '#toast-container .toast', last: true }, paid: { text: 'Paid in Full', within: '.qb-header-bar' }, hdr: { sel: '.qb-header-bar' }, badge: { text: 'PAID', exact: true, within: '.qb-header-bar' }, title: { text: 'Invoice', exact: true, within: '.qb-header-bar' }, paper: { sel: '#content .doc-paper' }, rail: { sel: '#_totalsRailPanel' } }) });
  check('payment toast', new RegExp(`Payment of \\$[\\d,]+\\.\\d\\d recorded on ${E.invoiceNumber}`).test(toast), toast);
  // Down to the document's own totals (TOTAL · Paid · BALANCE DUE). The film cuts there: on the
  // way down the page passes the section totals, which change with the money fix.
  const balY = await page.evaluate(() => {
    const c = document.getElementById('content');
    const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT); let n, best = null;
    while ((n = w.nextNode())) if (/^balance due$/i.test(n.textContent.trim()) && n.parentElement.offsetParent) { const y = n.parentElement.getBoundingClientRect().top - c.getBoundingClientRect().top + c.scrollTop; if (!best || y > best) best = y; }
    return best;
  });
  check('invoice: document totals found', balY != null && balY > 600, String(balY));
  await scrollContentTo(page, Math.max(0, Math.round(balY - 560)));
  const reached = await page.evaluate(() => document.getElementById('content').scrollTop);
  rec.note({ scrolled: 'down to the document totals (cut in the film)', to: reached });
  const doc = await page.evaluate(() => {
    const w = document.createTreeWalker(document.getElementById('content'), NodeFilter.SHOW_TEXT); let n; const out = [];
    while ((n = w.nextNode())) if (/^balance due$/i.test(n.textContent.trim()) && n.parentElement.offsetParent) { const tr = n.parentElement.closest('tr'); if (tr) out.push(tr.innerText.replace(/\s+/g, ' ').trim()); }
    return out;
  });
  // The closing shot is framed on the paper's totals at up to 2.4x: this still is captured at
  // 3x so that zoom stays at or below its pixels (the layout is the same; only density changes).
  await page.setViewport({ width: DESK.width, height: DESK.height, deviceScaleFactor: Math.max(DESK.dpr, 3) });
  await settle(page, 400);
  await rec.still(page, 'paid-balance', { scrollTop: reached, doc, focus: await focus(page, { bal: { text: 'Balance Due', exact: true, last: true, within: '#content', closest: 'tr' }, total: { text: 'TOTAL', exact: true, last: true, within: '#content', closest: 'tr' }, paidRow: { text: 'Paid', exact: true, last: true, within: '#content', closest: 'tr' }, table: { text: 'Balance Due', exact: true, last: true, within: '#content', closest: 'table' }, paper: { sel: '#content .doc-paper' }, rail: { sel: '#_totalsRailPanel' } }) });
  await page.setViewport({ width: DESK.width, height: DESK.height, deviceScaleFactor: DESK.dpr });
  check('invoice: the document reads BALANCE DUE $0.00', doc.some((t) => /BALANCE DUE \$0\.00/i.test(t)), JSON.stringify(doc));
  await flush(page);
  inv = (await db(page, 'invoices')).find((i) => i.id === invoiceId);
  const paidSum = (inv.payments || []).reduce((a, p) => a + Number(p.amount || 0), 0);
  check(`${E.invoiceNumber} paid in full`, inv.status === 'paid' && Math.abs(paidSum - E.invoice.total) < 0.005, `${inv.status} ${paidSum.toFixed(2)} in ${inv.payments.length} payments`);
  const chk = (inv.payments || []).find((p) => /check/i.test(p.method || ''));
  check('the balance is stored as check #' + BC.checkNumber + ' on ' + BC.date, chk && String(chk.checkNumber || chk.check_number || '') === BC.checkNumber && String(chk.date || '').slice(0, 10) === BC.date, JSON.stringify(chk));
}

// ------------------------------------------------------------- scene: job costing
async function sceneCost() {
  const { jobId } = rec.manifest.scenes.convert;
  const costs = FX.story.jobCosts.map((c) => ({ ...c, job_id: jobId, job_number: E.workOrderNumber }));
  // Off camera, Tue Dec 29 (dataset payout): Ruben's labor is recorded and paid out.
  await story(`installer labor recorded + paid (${DAY.payout})`, async (p) => {
    const jc = (await db(p, 'job_costs')).filter((c) => c.job_id !== jobId);
    await dbWrite(p, 'job_costs', jc.concat(costs));
  });
  // Off camera, the same morning (X3.times.payout, before the costing): Tanner is paid for WO-330
  // and the office marks WO-330 Paid (rows). Its rep's commission is still to pay.
  const T330 = rec.manifest.thread330, PO3 = X3.payout;
  await story(`${E3.workOrder}: the installer paid out, the job marked Paid (${PO3.day} ${X3.times.payout})`, async (p) => {
    const jobs = await db(p, 'jobs');
    await dbWrite(p, 'jobs', jobs.map((x) => (x.id !== T330.jobId ? x : { ...x, ...PO3.job })));
    const jc = (await db(p, 'job_costs')).filter((c) => c.job_id !== T330.jobId);
    await dbWrite(p, 'job_costs', jc.concat(PO3.jobCosts.map((c) => ({ ...c, job_id: T330.jobId }))));
  });
  rec.begin('cost', { kind: 'desktop', css: { w: DESK.width, h: DESK.height }, dpr: DESK.dpr, day: DAY.payout, clock: FILM.costClock });
  const page = await deskPage(PT(DAY.payout, FILM.costClock));
  await openApp(page, 'job-costing');
  // The job table as the list shows it (header + every row's cells), for the checks below.
  const table = await page.evaluate((num) => {
    const cells = (tr) => [...tr.children].map((c) => c.innerText.replace(/\s+/g, ' ').trim());
    // Each row's WO number is its own text node (the job cell glues it to "1 cost": "WO-59811 cost"
    // in innerText), so rows are keyed by that node, and the table is the one holding `num`'s row.
    const wo = (tr) => { const w = document.createTreeWalker(tr, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const t = n.textContent.trim(); if (/^WO-\d+$/.test(t)) return t; } return null; };
    const tr = [...document.querySelectorAll('#content tbody tr')].find((r) => r.offsetParent && wo(r) === num);
    const t = tr && tr.closest('table');
    return t ? { head: cells(t.querySelector('thead tr') || t.querySelector('tr')), rows: [...t.querySelectorAll('tbody tr')].map((r) => ({ wo: wo(r), cells: cells(r) })) } : null;
  }, E.workOrderNumber);
  // owed: the "who is owed" strip, filters: the search + filter card below it (the film frames the
  // list from just under the strip, so the shot is the job table, not the shop-wide totals).
  await rec.still(page, 'list', { table, focus: await focus(page, { row: { text: E.workOrderNumber, exact: true, within: '#content', closest: 'tr' }, row330: { text: E3.workOrder, exact: true, within: '#content', closest: 'tr' }, owed: { sel: '#jc-owed-strip' }, filters: { contains: ['Labor owed', 'Job Total is what the customer is charged'], within: '#content' } }) });
  // WO-330's row (on camera in the list): the site's job-costing figures for WO-330. The app sums
  // each PO at qty × cost unrounded (3,214.0675), the dataset rounds each PO to the cent first
  // (3,214.06): a cent apart on materials, actual and variance — reported, both values logged.
  {
    const r = table && table.rows.find((x) => x.wo === E3.workOrder);
    const txt = r ? r.cells.join(' | ') : '';
    const amounts = txt.match(/\$[\d,]+\.\d\d/g) || [];                     // every dollar figure in the row
    const has = (n) => amounts.includes(money(n));
    const near = (n) => [-0.01, 0.01].map((d) => Math.round((n + d) * 100) / 100).find(has);
    check(`costing list: ${E3.workOrder} is listed`, !!r, table ? JSON.stringify(table.rows.map((x) => x.wo)) : 'no costing table found');
    for (const [k, v] of Object.entries(E3.costing)) {
      if (has(v)) { check(`costing list: ${E3.workOrder} ${k} ${money(v)} (= dataset)`, true); continue; }
      const n = near(v);
      check(`costing list: ${E3.workOrder} ${k} within a cent of the dataset's ${money(v)}`, n != null, txt);
      if (n != null) log(`NOTE ${E3.workOrder} ${k}: the app shows ${money(n)}, the dataset says ${money(v)} — the app sums each PO at qty × cost unrounded`);
    }
    rec.note({ row330: txt, head: table && table.head });
  }
  const row = await page.evaluateHandle((num) => {
    const w = document.createTreeWalker(document.getElementById('content'), NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) { if (n.textContent.trim() === num && n.parentElement.offsetParent) { let el = n.parentElement; while (el && el.tagName !== 'TR' && !el.hasAttribute('onclick')) el = el.parentElement; return el; } }
    return null;
  }, E.workOrderNumber);
  if (!row.asElement()) throw new Error('job costing list: no row for ' + E.workOrderNumber);
  await click(rec, page, row.asElement(), `Open ${E.workOrderNumber} costing`, { dx: 0.18 });
  await page.waitForFunction(() => currentView === 'job-costing-detail', { timeout: 5000 });
  await settle(page, 500);
  await parkPointer(page);
  const strip = await page.evaluate(() => {
    const w = document.createTreeWalker(document.getElementById('content'), NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) if (/^revenue$/i.test(n.textContent.trim()) && n.parentElement.offsetParent) { let el = n.parentElement; while (el && !/sales tax/i.test(el.innerText)) el = el.parentElement; return el ? el.innerText.replace(/\s+/g, ' ').trim() : ''; }
    return '';
  });
  await rec.still(page, 'detail', { strip, focus: await focus(page, { strip: { contains: ['Revenue', 'Estimated', 'Actual', 'Variance', 'Margin', 'Profit', 'Sales Tax'], within: '#content' }, revCell: { contains: ['Revenue', 'invoiced'], within: '#content', maxY: 320 }, marginCell: { contains: ['Margin', 'before commission'], within: '#content', maxY: 320 }, profitCell: { contains: ['Profit', 'after commission'], within: '#content', maxY: 320 }, taxCell: { contains: ['Sales Tax', 'invoiced'], within: '#content', maxY: 320 }, title: { text: 'Job Costing', within: '#content' }, evsa: { text: 'Estimate vs Actual', within: '#content' }, profit: { text: 'Job Profit', within: '#content' }, h1: { sel: '#content h1' }, markPaid: { text: 'Mark Paid', exact: true, within: '#content', closest: 'button' }, woBtn: { text: 'Work Order', exact: true, within: '#content', closest: 'button' }, recorded: { text: 'Recorded Costs', within: '#content' } }) });
  const JC = E.jobCosting;
  check('costing: revenue = dataset', strip.includes(money(JC.revenue)), money(JC.revenue));
  check('costing: estimate = dataset', strip.includes(money(JC.estimate)), money(JC.estimate));
  check('costing: actual = dataset', strip.includes(money(JC.actual)), money(JC.actual));
  check('costing: variance = dataset', strip.includes(JC.variance), JC.variance);
  check('costing: profit = dataset', strip.includes(money(JC.profit)), money(JC.profit));
  check('costing: margin = dataset', strip.includes(JC.margin.toFixed(1) + '%'), JC.margin.toFixed(1) + '%');
  check('costing: margin before commission, profit after', /before commission/i.test(strip) && /after commission/i.test(strip), strip);
  rec.note({ strip });
}

const SCENE_FNS = { leads: sceneLeads, quote: sceneQuote, approve: sceneApprove, convert: sceneConvert, wo: sceneWO, pay: scenePay, cost: sceneCost };
try {
  const p0 = await park();
  await p0.evaluate(() => window.__flStub.reseed());              // every run starts from the fixture
  for (const s of SCENES) {
    if (!SCENE_FNS[s]) throw new Error('unknown scene ' + s);
    log('=== scene', s);
    await SCENE_FNS[s]();
    rec.save();
  }
} catch (e) {
  failures.push('EXCEPTION ' + e.message);
  log('ERROR', e.stack);
  if (desk) await desk.screenshot({ path: path.join(OUT, 'error.png') }).catch(() => {});
} finally {
  // the dataset values the captions quote (checked on camera above)
  rec.manifest.expected = E;
  rec.manifest.story = { clock: CLK, installer: FX.story.install.installer.name, installStart: FX.story.install.start, installEnd: FX.story.install.end, balanceCheck: FX.story.balanceCheck, jobArea: E.jobArea, survey: FX.story.survey };
  rec.manifest.isolation = { attempts: iso.isoLog.length, forbidden: iso.forbiddenAttempts().length, unanswered: iso.unansweredAttempts().length, answered: [...new Set(iso.isoLog.filter((e) => e.kind === 'answered-locally').map((e) => e.with))] };
  rec.manifest.pageErrors = iso.pageErrors;
  rec.manifest.failures = failures;
  rec.manifest.stub = await (async () => { try { const p = await park(); return { unknown: await p.evaluate(() => window.__flStub.unknown) }; } catch (_) { return null; } })();
  rec.save();
  await iso.browser.close();
  srv.server.close();
}
if (rec.manifest.stub && rec.manifest.stub.unknown && rec.manifest.stub.unknown.length) { log('UNIMPLEMENTED STUB CALLS', JSON.stringify(rec.manifest.stub.unknown)); process.exitCode = 1; }
try { iso.assertClean(); log('ISOLATION OK —', iso.isoLog.filter((e) => e.kind === 'answered-locally').length, 'answered locally, 0 unanswered'); }
catch (e) { log(e.message); process.exitCode = 2; }
if (iso.pageErrors.length) { log('PAGE ERRORS', JSON.stringify(iso.pageErrors)); process.exitCode = process.exitCode || 1; }
if (failures.length) { log('FAILURES:\n  ' + failures.join('\n  ')); process.exitCode = process.exitCode || 1; }
else log('ALL CHECKS PASSED —', Object.values(rec.manifest.scenes).reduce((n, s) => n + s.steps.filter((x) => x.kind === 'still').length, 0), 'stills');

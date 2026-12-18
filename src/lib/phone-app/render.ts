// The phone app on the home page, drawn at build time: the shell (header, bottom tabs, menus,
// the + sheet), the Calendar start screen, and every other screen from the three tab groups.
// Port of mobile.js 2f5ba24 (render, tabsHtml, popMenu items, createMenu, calItems, scrCalendar).
//
// The page gets the shell and the Calendar inline (phoneShell); everything else is one static
// JSON file (src/pages/phone-app/screens.json.ts, phonePayload) the island fetches when the
// section comes near.
import {
  TODAY, activeLeads, crewName, data, esc, getCustomer, ic, iconSprite, initials, streetOf,
  fmtSurveyWindow, systemSalesReps, toast, go, type Row,
} from './html';
import { createHash } from 'node:crypto';
import { phoneWorld } from '../../data/phone-app/world';
import type { Screen, Screens, Sheet, Sheets, TabKey } from './types';
import { clientHint, clientScreens } from './screens-clients';
import { projectHint, projectScreens } from './screens-projects';
import { editorScreens } from './screens-editors';
import { bellCount, bellSheet, opsHint, opsScreens } from './screens-ops';
import { casparFab, casparPanel, casparScreenBody, casparWork } from './caspar';
import { menuHtml, sheetHtml } from './chrome';
import { calendarMain, levels, type CalDay, type CalendarData, type Scope } from './view';

// ------------------------------------------------------------------ shell --
/** The FloorLogic lockup stands in for the shop's own logo (the app shows the shop's). */
const BRAND = '<span class="m-brand"><img src="/brand/floorlogic-lockup-horizontal.svg" alt="FloorLogic" width="126" height="22"></span>';

function myName(): string {
  return phoneWorld().user.name;
}
function bellBtn(): string {
  const n = bellCount();
  return '<button type="button" class="m-icbtn m-bell" data-sheet="bell" aria-label="Notifications' + (n ? ', ' + n + ' new' : '') + '">' + ic('bell') + '<span class="m-bell-n"' + (n ? '' : ' hidden') + '>' + (n > 99 ? '99+' : n) + '</span></button>';
}
/** The header row for a screen (mobile.js render). */
export function headerHtml(s: { title: string; back?: boolean; actions?: string }): string {
  return '<div class="m-hd-row">' +
    (s.back ? '<button type="button" class="m-icbtn m-back" data-back aria-label="Back">' + ic('chevron-left') + '</button>' : BRAND) +
    '<div class="m-hd-title">' + esc(s.title || '') + '</div>' +
    '<div class="m-hd-act">' + (s.actions || '') + bellBtn() + (s.back ? '' : '<button type="button" class="m-avatar"' + go('more') + ' aria-label="' + esc(initials(myName())) + ', account and settings">' + esc(initials(myName())) + '</button>') + '</div>' +
    '</div>';
}
/** What goes in the screen's main area: the big title, then the body (mobile.js render). */
export function mainHtml(s: Screen): string {
  return levels((s.big !== false ? '<h1 class="m-big">' + esc(s.title || '') + (s.bigSub ? '<span>' + s.bigSub + '</span>' : '') + '</h1>' : '') + (s.body || ''));
}
/** The bottom tabs (mobile.js tabsHtml). `on` lights the tab of the screen showing. */
export function tabsHtml(on: TabKey): string {
  const newLeads = activeLeads().filter((l) => l.status === 'new').length;
  const menuTab = (key: TabKey, cls: string, icon: string, label: string, extra = '') =>
    '<button type="button" class="m-tab ' + cls + (on === key ? ' on' : '') + '" data-menu="' + key + '" aria-haspopup="menu" aria-expanded="false"' + (on === key ? ' aria-current="page"' : '') + '>' + ic(icon) + '<span>' + label + ic('chevron-up', 'm-tab-caret') + '</span>' + extra + '</button>';
  return menuTab('ops', 'm-tab-ops', 'warehouse', 'Operations') +
    menuTab('cli', 'm-tab-cli', 'users', 'Clients', newLeads ? '<b class="m-badge">' + newLeads + '</b>' : '') +
    '<button type="button" class="m-tab m-tab-new" data-sheet="create" aria-label="Create new">' + ic('plus') + '</button>' +
    menuTab('proj', 'm-tab-proj', 'folder', 'Projects') +
    // Lit on her own page (and while her sheet is up: the island adds that).
    '<button type="button" class="m-tab m-tab-csp' + (on === 'csp' ? ' on' : '') + '" data-caspar aria-label="Talk to Caspar"' + (on === 'csp' ? ' aria-current="page"' : '') + '>' + ic('sparkles') + '<span>Caspar</span></button>';
}

// ------------------------------------------------------------------ menus --
export interface MenuItem { route: string; html: string }
export interface Menu { title: string; items: MenuItem[] }
function menuItem(route: string, icon: string, label: string, sub: string): MenuItem {
  return { route, html: ic(icon) + '<span><b>' + esc(label) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>' };
}
export type MenuKey = Exclude<TabKey, '' | 'csp'>;
function menus(): Record<MenuKey, Menu> {
  const n = (calItems(TODAY, TODAY, 'company')[TODAY] || []).length;
  return {
    ops: { title: 'Operations', items: [
      menuItem('inventory', 'package', 'Inventory', opsHint('inventory')),
      menuItem('orders', 'truck', 'Orders', opsHint('orders')),
      menuItem('calendar', 'calendar', 'Calendar', n ? n + ' on today' : 'Nothing on today'),
    ] },
    cli: { title: 'Clients', items: [
      menuItem('calls', 'phone', 'Calls', clientHint('calls')),
      menuItem('leads', 'inbox', 'Leads', clientHint('leads')),
      menuItem('customers', 'users', 'Customers', clientHint('customers')),
    ] },
    proj: { title: 'Projects', items: [
      menuItem('quotes', 'file-text', 'Quotes', projectHint('quotes')),
      menuItem('work-orders', 'hammer', 'Work orders', projectHint('work-orders')),
      menuItem('invoices', 'receipt', 'Invoices', projectHint('invoices')),
    ] },
  };
}

// --------------------------------------------------------------- + sheet --
/** mobile.js actionSheet() markup. */
export function actionSheetBody(items: Array<{ icon: string; label: string; sub?: string; primary?: boolean; attrs: string }>): string {
  return '<div class="m-actions">' + items.map((it) => '<button type="button" class="m-act' + (it.primary ? ' primary' : '') + '"' + it.attrs + '>' + ic(it.icon) + '<span><b>' + esc(it.label) + '</b>' + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</span></button>').join('') + '</div>';
}
function createSheet(): Sheet {
  return {
    title: 'Create',
    body: actionSheetBody([
      { icon: 'user-plus', label: 'New lead', sub: 'Someone who called or asked for an estimate', primary: true, attrs: toast('In the app this opens a new lead: name, phone, address and what they need.') },
      { icon: 'file-plus', label: 'New quote', sub: 'For a customer or a lead', attrs: toast('In the app this starts a quote: pick the customer or lead, then build it.') },
      { icon: 'users', label: 'New customer', attrs: toast('In the app this opens a new customer: name, phone, email and address.') },
      // M.tab('caspar'): her own page, a fresh start on her tab.
      { icon: 'sparkles', label: 'Build quote with Caspar', sub: 'Talk it through, type it, or scan a written quote', attrs: ' data-tab="caspar"' },
    ]),
  };
}

// --------------------------------------------------------------- calendar --
const CAL_KINDS: Readonly<Record<string, { label: string; icon: string }>> = {
  install: { label: 'Install', icon: 'hammer' },
  measure: { label: 'Site survey', icon: 'ruler' },
  event: { label: 'Event', icon: 'calendar' },
  google: { label: 'Google', icon: 'calendar' },
};
const CAL_ORDER = ['install', 'measure', 'event', 'google'] as const;
interface CalItem { kind: string; time: string; title: string; sub: string; attrs: string }

function addDaysISO(ds: string, n: number): string {
  const d = new Date(Date.UTC(+ds.slice(0, 4), +ds.slice(5, 7) - 1, +ds.slice(8, 10) + n));
  return d.toISOString().slice(0, 10);
}
/** '14:30' → '2:30 PM' */
function hm12(t: unknown): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
  if (!m) return '';
  let h = +m[1];
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return h + ':' + m[2] + ' ' + ap;
}
/** A date-time → '9:00 AM' (Reno time); a bare date → ''. */
function timeOf(v: unknown): string {
  const s = String(v || '');
  if (!/T\d{2}:\d{2}/.test(s)) return '';
  const d = new Date(s);
  return isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' });
}
function calRank(it: CalItem): number {
  if (it.kind === 'install') return -2;
  if (it.time === 'All day') return -1;
  const m = /^(\d{1,2}):(\d{2})\s*([AP]M)/i.exec(it.time || '');
  if (!m) return 2000;
  return ((+m[1] % 12) + (/p/i.test(m[3]) ? 12 : 0)) * 60 + +m[2];
}
/** index.html _gcalRepUser: the login behind a rep (by the rep record, else the slot's email). */
function repUser(repId: unknown, slotEmail?: unknown): string {
  const d = data();
  const byEmail = (e: unknown) => { const p = d.profiles.find((x) => x && x.active !== false && String(x.email || '').toLowerCase() === String(e || '').toLowerCase()); return p ? String(p.id) : ''; };
  if (repId) {
    const rep = systemSalesReps().find((r: Row) => r && r.id === repId);
    if (rep) {
      if (rep.userId && d.profiles.some((p) => p.id === rep.userId)) return rep.userId;
      const v = byEmail(rep.email);
      if (v) return v;
    }
  }
  return slotEmail ? byEmail(slotEmail) : '';
}
const SITE_SURVEY_TASK_RE = /^site survey\s*[—–-]/i;
function isSiteSurveyTask(t: Row): boolean {
  const s = typeof t.title === 'string' ? t.title : '';
  return t.kind === 'measurement' || s.indexOf('Measurement') === 0 || SITE_SURVEY_TASK_RE.test(s);
}
function laDay(v: unknown): string {
  const s = String(v || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (isNaN(d.getTime())) return s.slice(0, 10);
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
}
/** Every calendar item on the days first..last, keyed 'YYYY-MM-DD' (mobile.js calItems). */
export function calItems(first: string, last: string, scope: Scope): Record<string, CalItem[]> {
  const d = data(), me = phoneWorld().user.id, mine = scope === 'mine';
  const map: Record<string, CalItem[]> = {};
  const put = (ds: string, it: CalItem) => { if (ds && ds >= first && ds <= last) (map[ds] = map[ds] || []).push(it); };
  const jobs = mine ? d.jobs.filter((j) => repUser(j.salesRepId, j.salesRepEmail) === me || repUser(j.salesRepId2, j.salesRepEmail2) === me) : d.jobs;
  jobs.forEach((j) => {
    if (!j || typeof j.scheduledDate !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(j.scheduledDate)) return;
    const start = j.scheduledDate.slice(0, 10), dur = Math.max(1, Number(j.durationDays) || 1);
    if (start > last || addDaysISO(start, dur - 1) < first) return;
    const cu = j.customerId ? getCustomer(j.customerId) : null, street = streetOf(j.siteAddress), crew = crewName(j);
    for (let i = 0; i < dur && i < 62; i++) {
      put(addDaysISO(start, i), {
        kind: 'install', time: dur > 1 ? 'Day ' + (i + 1) + '/' + dur : 'All day',
        title: street || (cu && cu.name) || j.number || 'Install',
        sub: [street && cu ? cu.name : '', j.number, crew].filter(Boolean).join(' · '),
        attrs: go('work-order', j.id),
      });
    }
  });
  const ownsLead = (l: Row | undefined) => !!l && !!l.salesRepId && repUser(l.salesRepId) === me;
  d.tasks.forEach((t) => {
    if (!t || t.status === 'completed' || !t.dueDate || !isSiteSurveyTask(t)) return;
    if (mine) {
      const a = t.assignedUserId;
      const owns = a ? (d.profiles.some((p) => p.id === a) ? a === me : repUser(a) === me) : t.linkType === 'lead' && ownsLead(d.leads.find((l) => l.id === t.linkId));
      if (!owns) return;
    }
    const list = t.linkType === 'lead' ? d.leads : t.linkType === 'customer' ? d.customers : [];
    const who = t.linkId ? list.find((x) => x && x.id === t.linkId) || null : null;
    const street = streetOf(who && who.address);
    put(laDay(t.dueDate), {
      kind: 'measure', time: timeOf(t.dueDate),
      title: street || (who && who.name) || String(t.title || '').replace(/^(?:Measurement|Site Survey)\s*[—–-]\s*/i, '').trim() || 'Site survey',
      sub: ['Site survey', street && who ? who.name : ''].filter(Boolean).join(' · '),
      attrs: who ? go(t.linkType === 'lead' ? 'lead' : 'customer', who.id) : toast('In the app this opens the site survey.'),
    });
  });
  d.leads.filter((l) => l && l.siteSurveyDate && (!mine || ownsLead(l))).forEach((l) => {
    const street = streetOf(l.address);
    put(String(l.siteSurveyDate).slice(0, 10), {
      kind: 'measure', time: hm12(l.siteSurveyStart),
      title: street || l.name || 'Site survey',
      sub: ['Site survey', fmtSurveyWindow(l.siteSurveyStart, l.siteSurveyEnd) || 'time not set', street ? l.name : ''].filter(Boolean).join(' · '),
      attrs: go('lead', l.id),
    });
  });
  d.calendarEvents.filter((e) => e && (!mine || (!!e.createdByUserId && e.createdByUserId === me))).forEach((e) => {
    put(String(e.date || '').slice(0, 10), {
      kind: 'event', time: hm12(e.startTime),
      title: e.title || 'Event',
      sub: [e.endTime ? 'Until ' + hm12(e.endTime) : '', e.location].filter(Boolean).join(' · '),
      attrs: toast('In the app this opens the event: ' + (e.title || 'Event') + '.'),
    });
  });
  Object.keys(map).forEach((k) => map[k].sort((a, b) => calRank(a) - calRank(b)));
  return map;
}
function agendaRow(it: CalItem): string {
  const k = CAL_KINDS[it.kind] || CAL_KINDS.event;
  return '<button type="button" class="m-ag k-' + it.kind + '"' + it.attrs + '>' +
    '<span class="m-ag-time">' + esc(it.time || '') + '</span>' +
    '<span class="m-ag-body"><b>' + esc(it.title) + '</b>' + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</span>' +
    '<span class="m-ag-kind" title="' + esc(k.label) + '">' + ic(k.icon) + '</span></button>';
}
function calendarData(): CalendarData {
  const days = { company: {}, mine: {} } as Record<Scope, Record<string, CalDay>>;
  for (const scope of ['company', 'mine'] as const) {
    const all = calItems('2000-01-01', '2100-12-31', scope);
    for (const [ds, list] of Object.entries(all)) {
      days[scope][ds] = { k: CAL_ORDER.filter((k) => list.some((it) => it.kind === k)), n: list.length, rows: list.map(agendaRow).join(''), first: list[0].title };
    }
  }
  return {
    today: TODAY,
    scope: 'company',
    days,
    add: '<div class="m-cal-add">' +
      '<button type="button" class="m-btn ghost"' + toast('In the app this adds an event to the calendar on this day.') + '>' + ic('plus') + 'Event</button>' +
      '<button type="button" class="m-btn ghost"' + toast('In the app this books a site survey for a lead or customer on this day.') + '>' + ic('ruler') + 'Site Survey</button>' +
      '<button type="button" class="m-btn ghost"' + toast('In the app this schedules an install from a work order on this day.') + '>' + ic('hammer') + 'Install</button></div>',
    icons: { prev: ic('chevron-left'), next: ic('chevron-right'), cal: ic('calendar') },
  };
}

// --------------------------------------------------------------- assembly --
/** One screen as the island shows it. */
export interface PayloadScreen {
  /** Header row (HTML). */
  h: string;
  /** Main area (HTML). */
  m: string;
  /** The tab it lights. */
  t: TabKey;
  /** Its title, for the screen-change announcement. */
  n: string;
  /** 1 when the header has Back. */
  b?: 1;
  /** What is docked at the bottom (an editor's Total and Save bar). */
  f?: string;
  /** 1: no bottom tabs (Caspar's round button stands in). */
  x?: 1;
}
export interface PhonePayload {
  today: string;
  screens: Record<string, PayloadScreen>;
  sheets: Record<string, Sheet>;
  menus: Record<MenuKey, Menu>;
  tabs: Record<string, string>;
  calendar: CalendarData;
  /** The Caspar sheet's inside (mobile.js cdBuild + Caspar.mount): her start view. */
  caspar: string;
  /** Her work view (caspar.js workHtml at rest), for "Rather type? Chat with Caspar instead". */
  cspWork: string;
  /** Her round button (mobile.js cdBuild), shown on screens without the bottom tabs. */
  fab: string;
  /** ic('check', 'm-pop-ck'): the mark on the menu choice you are on. */
  check: string;
  /** ic('x'): a sheet's Close. */
  close: string;
  /** Every icon the screens use (<svg> of <symbol>s). */
  sprite: string;
}

let built: PhonePayload | null = null;
/** Everything the phone shows, drawn once per build. */
export function phonePayload(): PhonePayload {
  if (built) return built;
  const cal = calendarData();
  const all: Screens = {};
  const sheets: Sheets = { create: createSheet(), bell: bellSheet() };
  for (const g of [clientScreens(), projectScreens(), editorScreens(), opsScreens()]) {
    Object.assign(all, g.screens);
    Object.assign(sheets, g.sheets);
  }
  // mobile.js scrCaspar.
  all.caspar = { title: 'Caspar', bigSub: 'Beta · your assistant in the app', body: casparScreenBody(myName()), tab: 'csp' };
  const screens: Record<string, PayloadScreen> = {
    calendar: { h: headerHtml({ title: 'Calendar' }), m: calendarMain(cal, TODAY.slice(0, 7), TODAY, 'company'), t: 'ops', n: 'Calendar' },
  };
  for (const [k, s] of Object.entries(all)) {
    screens[k] = { h: headerHtml(s), m: mainHtml(s), t: s.tab, n: s.title, ...(s.back ? { b: 1 as const } : {}), ...(s.footer ? { f: levels(s.footer) } : {}), ...(s.noTabs ? { x: 1 as const } : {}) };
  }
  for (const s of Object.values(sheets)) s.body = levels(s.body);
  const tabs: Record<string, string> = {};
  for (const t of ['ops', 'cli', 'proj', 'csp', ''] as TabKey[]) tabs[t] = tabsHtml(t);
  const caspar = levels(casparPanel(myName()));
  const check = ic('check', 'm-pop-ck');
  const close = ic('x');
  const m = menus();
  built = { today: TODAY, screens, sheets, menus: m, tabs, calendar: cal, caspar, cspWork: levels(casparWork()), fab: casparFab(), check, close, sprite: iconSprite() };
  return built;
}

/** Only the <symbol>s a piece of markup uses (the page's first paint). */
function spriteFor(html: string): string {
  const names = new Set([...html.matchAll(/#pa-i-([a-z0-9-]+)/g)].map((m) => m[1]));
  const full = phonePayload().sprite;
  const symbols = [...full.matchAll(/<symbol id="pa-i-([a-z0-9-]+)"[\s\S]*?<\/symbol>/g)].filter((m) => names.has(m[1])).map((m) => m[0]);
  return full.replace(/(<svg[^>]*>)[\s\S]*(<\/svg>)$/, '$1' + symbols.join('') + '$2');
}

/** The phone as the page first draws it: the Calendar, its header and the tabs. */
/** A short hash of the screens file, put on its URL (screens.json?v=…), so a browser or CDN that
 *  kept an older build's file can never hand it to this build's page. */
export function payloadVersion(): string {
  return createHash('sha256').update(JSON.stringify(phonePayload())).digest('hex').slice(0, 12);
}

export function phoneShell(): { header: string; main: string; tabs: string; sprite: string } {
  const p = phonePayload();
  const s = p.screens.calendar;
  const tabs = p.tabs[s.t];
  return { header: s.h, main: s.m, tabs, sprite: spriteFor(s.h + s.m + tabs) };
}

/** Every piece of markup the phone can show, for tools/phone-css.mjs (which CSS rules to keep). */
export function phoneMarkupForCss(): string {
  return phoneTreeForCss();
}

/**
 * Every state the phone can be in, drawn at once as ONE tree, the way the page and the island nest
 * it: the page's screen box and shell (OnTheRoad.astro), every header, every screen's main area,
 * every tab row (menus open and shut), every sheet and menu as the island wraps them (chrome.ts),
 * a toast, Caspar's sheet, and the calendar states the island draws. tools/phone-css.mjs keeps a
 * CSS rule only if it can match something in this tree, so it must hold everything that can be
 * on the screen. (The app's state classes all sit on .pa together: that only ever keeps more.)
 */
export function phoneTreeForCss(): string {
  const p = phonePayload();
  const cal = p.calendar;
  // Every sheet as the island wraps it, and one drawn full height too (chrome.ts sheetHtml can).
  const sheetList = Object.values(p.sheets);
  const sheets = [...sheetList, { ...sheetList[0], full: true }].map((s) => '<div class="m-sheet-wrap in out">' + sheetHtml(s, p.close) + '</div>').join('');
  const menus = Object.values(p.menus).map((m) => '<div class="m-sheet-wrap m-pop-wrap in out">' + menuHtml(m.title, m.items, m.items[0]?.route || '', p.check) + '</div>').join('');
  const days = Object.values(cal.days).flatMap((sc) => Object.values(sc).map((d) => '<div class="m-agenda">' + d.rows + '</div>')).join('');
  const tabs = Object.values(p.tabs).map((t) => t + t.replace(/aria-expanded="false"/g, 'aria-expanded="true"')).join('');
  return '<div class="road-device"><div class="pa-screen">' +
    '<div class="pa m-sheet-open m-has-foot m-no-tabs" id="m-app" data-pa="" data-m-csp-fab="1" inert="">' + p.sprite +
    '<header class="m-hd m-hd-scrolled" id="m-hd">' + Object.values(p.screens).map((s) => s.h).join('') + '</header>' +
    '<div class="m-main" id="m-main" tabindex="-1">' + Object.values(p.screens).map((s) => s.m).join('') +
      // Calendar states the island draws: other days (empty, "Next: …"), Mine, a month with no today.
      calendarMain(cal, '2027-01', '2027-01-05', 'mine') + calendarMain(cal, '2026-12', '2026-12-30', 'company') + days +
      // A site's access details (sitesSection): the sample shop's sites have none yet, but a site
      // that does must still look like the app's.
      '<div class="m-ct"><span class="m-ct-txt"><b></b><small></small><small class="m-site-acc"></small></span></div>' +
    '</div>' +
    '<div class="m-foot" id="m-foot">' + Object.values(p.screens).map((s) => s.f || '').join('') + '</div>' +
    '<nav class="m-tabs" id="m-tabs">' + tabs + '</nav>' +
    '<div id="m-layer">' + sheets + menus + '</div>' +
    '<div class="toast-container" id="toast-container"><div class="toast info removing"><span></span><span></span></div></div>' +
    '<section id="m-csp-sheet" class="open" role="dialog">' + p.caspar + '<div class="csp csp-panel csp-sheet csp-mobile">' + p.cspWork + '</div></section>' + p.fab.replace(' hidden', '') +
    '<p class="sr-only" data-pa-live=""></p>' +
    '</div></div></div>';
}

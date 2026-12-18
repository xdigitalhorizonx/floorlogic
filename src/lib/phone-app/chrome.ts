// The phone's moving parts that the island draws in the browser (a sheet, a tab's menu) and the
// page-level strings it shows. One copy, used by the island and by the build (render.ts hands the
// same markup to tools/phone-css.mjs, so the CSS kept for them is the CSS they need).
// No data access here: everything comes in as arguments.
import type { Sheet } from './types';

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/** A bottom sheet (mobile.js sheet()): scrim, grab handle, title row with Close, body. */
export function sheetHtml(s: Sheet, close: string): string {
  return '<div class="m-scrim"></div><section class="m-sheet' + (s.full ? ' m-sheet-full' : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(s.title || 'Panel') + '">' +
    '<div class="m-grab" aria-hidden="true"></div>' +
    (s.title ? '<header class="m-sh-hd"><h2 aria-level="4">' + esc(s.title) + '</h2><button type="button" class="m-icbtn" data-close aria-label="Close">' + close + '</button></header>' : '') +
    '<div class="m-sh-body">' + s.body + '</div></section>';
}

export interface MenuItemHtml { route: string; html: string }
/** A tab's menu (mobile.js popMenu): one radio choice per screen, the one you are on ticked. */
export function menuHtml(title: string, items: MenuItemHtml[], current: string, check: string): string {
  return '<div class="m-scrim m-pop-scrim"></div><div class="m-pop" role="menu" aria-label="' + esc(title) + '">' + items.map((it) => {
    const on = it.route === current;
    return '<button type="button" role="menuitemradio" aria-checked="' + on + '" class="m-pop-i' + (on ? ' on' : '') + '" data-key="' + esc(it.route) + '">' + it.html + (on ? check : '') + '</button>';
  }).join('') + '</div>';
}

/** The words under the phone: what it is, and "Tap around." only once it answers taps. */
export const CAPTION = {
  still: 'The phone app, with sample data.',
  live: 'Tap around.',
  failed: 'The rest of its screens did not load, so it shows the Calendar only.',
  noscript: 'Turn on JavaScript to tap around it.',
} as const;

/** Why a fetched /phone-app/screens.json can't run the phone ('' when it can). The island swaps
 *  nothing in until this says yes, so a stale, cut-off or wrong file leaves the still Calendar. */
export function payloadProblem(x: unknown): string {
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const str = (v: unknown) => typeof v === 'string';
  if (!obj(x)) return 'not an object';
  if (!str(x.today) || !/^\d{4}-\d{2}-\d{2}$/.test(x.today as string)) return 'no today';
  for (const k of ['caspar', 'cspWork', 'fab', 'check', 'close', 'sprite']) if (!str(x[k])) return 'no ' + k;
  for (const k of ['screens', 'sheets', 'menus', 'tabs', 'calendar']) if (!obj(x[k])) return 'no ' + k;
  const screens = x.screens as Record<string, unknown>, tabs = x.tabs as Record<string, unknown>;
  if (!screens.calendar) return 'no calendar screen';
  for (const [key, s] of Object.entries(screens)) {
    if (!obj(s) || !str(s.h) || !str(s.m) || !str(s.n) || !str(s.t)) return 'screen ' + key + ' is not whole';
    if (!str(tabs[s.t as string])) return 'screen ' + key + ' has no tab row';
  }
  for (const [key, s] of Object.entries(x.sheets as Record<string, unknown>)) if (!obj(s) || !str(s.body)) return 'sheet ' + key + ' is not whole';
  for (const [key, m] of Object.entries(x.menus as Record<string, unknown>)) {
    if (!obj(m) || !str(m.title) || !Array.isArray(m.items) || !m.items.every((it) => obj(it) && str(it.route) && str(it.html))) return 'menu ' + key + ' is not whole';
  }
  return '';
}

/** A mouse wheel over a row of filter chips that scrolls sideways: where the row's scrollLeft goes
 *  (null when the row can't move that way, so the wheel scrolls the page as usual). Only a wheel
 *  that turns up and down counts; a sideways one (a trackpad) the browser already handles. */
export function sidewaysWheel(left: number, max: number, dx: number, dy: number): number | null {
  if (max <= 1 || Math.abs(dy) <= Math.abs(dx)) return null;
  const to = Math.max(0, Math.min(max, left + dy));
  return Math.abs(to - left) < 0.5 ? null : to;
}

/** What the live region says for the day picked in the calendar: the day as the agenda heading
 *  shows it, then what is on it ("Friday, Dec 18 · 2 items"), or the empty day's own words. */
export function dayAnnouncement(day: string, n: number | null, empty = ''): string {
  const d = day.trim(), rest = n != null && n > 0 ? n + ' item' + (n === 1 ? '' : 's') : empty.trim();
  return d && rest ? d + ' · ' + rest : d || rest;
}

/** What the phone remembers as you move around (the app's tab memory): where each screen was
 *  scrolled to, and the filter each list was last on, so a tab opens its list as you left it. */
export function navMemory() {
  const list: Record<string, string> = {}, scroll: Record<string, number> = {};
  const base = (key: string) => key.split(/[/?]/)[0];
  return {
    /** A screen was shown; `depth` 1 means it is the bottom of its tab (a list, not a page on it). */
    shown(key: string, depth: number): void { if (depth === 1) list[base(key)] = key; },
    /** The screen a tab opens: its list on the filter you left it on (if that screen exists). */
    tabTarget(name: string, exists: (key: string) => boolean): string { const k = list[name]; return k && exists(k) ? k : name; },
    saveScroll(key: string, y: number): void { scroll[key] = y; },
    scrollOf(key: string): number { return scroll[key] || 0; },
  };
}

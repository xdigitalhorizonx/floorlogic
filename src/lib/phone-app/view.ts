// The calendar screen, drawn the same way at build time and in the browser (the island moves
// between months, days and Mine / Company). Port of mobile.js 2f5ba24 scrCalendar. No data
// access here: everything comes in a CalendarData the build makes (render.ts calendarData).

export type Scope = 'company' | 'mine';
export interface CalDay {
  /** The kinds of item on the day, in dot order (install, measure, event, google). */
  k: string[];
  n: number;
  /** The day's agenda rows (HTML). */
  rows: string;
  /** The first item's title, for "Next: Fri, Dec 18 · …". */
  first: string;
}
export interface CalendarData {
  today: string;
  scope: Scope;
  days: Record<Scope, Record<string, CalDay>>;
  /** The "Event · Site Survey · Install" row under the agenda. */
  add: string;
  /** Icon markup: previous / next month, and the calendar icon of the empty day. */
  icons: { prev: string; next: string; cal: string };
}

export function esc(s: unknown): string {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}
/**
 * The phone sits inside a page section (h2) beside its tiles (h3): its screen title reads as a
 * level-3 heading and everything under it as level 4, so the page's outline stays in order on
 * every screen. The page keeps one h1 (the hero's): the app's h1 is drawn as an h3 marked
 * `pa-h1`, and tools/phone-css.mjs points the app's h1 rules at it, so it looks the same. The
 * app's own h2 / h3 are kept for its CSS.
 */
export function levels(html: string): string {
  return html.replace(/<h([23])(?=[\s>])/g, '<h$1 aria-level="4"')
    .replace(/<h1(\s[^>]*)?>/g, (_m, attrs: string | undefined) => {
      const a = attrs || '';
      return /\sclass="/.test(a) ? '<h3' + a.replace(/\sclass="/, ' class="pa-h1 ') + '>' : '<h3 class="pa-h1"' + a + '>';
    })
    .replace(/<\/h1>/g, '</h3>');
}
export function addDaysISO(ds: string, n: number): string {
  const d = new Date(Date.UTC(+ds.slice(0, 4), +ds.slice(5, 7) - 1, +ds.slice(8, 10) + n));
  return d.toISOString().slice(0, 10);
}
const monthLabel = (y: number, m: number): string => new Date(Date.UTC(y, m, 1, 12)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const dayLabel = (ds: string, weekday: 'long' | 'short' = 'long'): string => new Date(ds + 'T12:00:00Z').toLocaleDateString('en-US', { weekday, month: 'short', day: 'numeric', timeZone: 'UTC' });

/** The month after (or before) 'YYYY-MM'. */
export function shiftMonth(month: string, by: number): string {
  const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/** What goes in the screen's <main> for a month, a picked day and a scope. */
export function calendarMain(cal: CalendarData, month: string, sel: string, scope: Scope): string {
  const today = cal.today, y = +month.slice(0, 4), mo = +month.slice(5, 7) - 1;
  const first = month + '-01', last = new Date(Date.UTC(y, mo + 1, 0)).toISOString().slice(0, 10);
  const days = cal.days[scope];
  const mine = scope === 'mine';
  // The app marks the grid up as role=grid with gridcells and no rows; here it is a labelled
  // group of buttons, which is what it is (and what a screen reader can use).
  let grid = '<div class="m-cal-wk" aria-hidden="true">' + ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => '<span>' + d + '</span>').join('') + '</div><div class="m-cal-grid" role="group" aria-label="' + esc(monthLabel(y, mo)) + '">';
  for (let b = 0; b < new Date(Date.UTC(y, mo, 1)).getUTCDay(); b++) grid += '<span class="m-cal-pad"></span>';
  for (let ds = first; ds <= last; ds = addDaysISO(ds, 1)) {
    const day = days[ds];
    const n = day ? day.n : 0;
    grid += '<button type="button" class="m-cal-d' + (ds === today ? ' is-today' : '') + (ds === sel ? ' on' : '') + (ds < today ? ' is-past' : '') + '" data-cal="pick:' + ds + '" aria-pressed="' + (ds === sel) + '" aria-label="' + esc(dayLabel(ds) + (n ? ', ' + n + ' item' + (n === 1 ? '' : 's') : ', nothing scheduled')) + '">' +
      '<span class="m-cal-n">' + +ds.slice(8, 10) + '</span><span class="m-cal-dots">' + (day ? day.k.map((k) => '<i class="k-' + k + '"></i>').join('') : '') + '</span></button>';
  }
  grid += '</div>';
  const onToday = sel === today;
  const bar = '<div class="m-cal-bar">' +
    '<button type="button" class="m-icbtn" data-cal="nav:-1" aria-label="Previous month">' + cal.icons.prev + '</button>' +
    '<div class="m-cal-month">' + esc(monthLabel(y, mo)) + '</div>' +
    '<button type="button" class="m-icbtn" data-cal="nav:1" aria-label="Next month">' + cal.icons.next + '</button>' +
    '<button type="button" class="m-cal-today' + (onToday ? ' off' : '') + '" data-cal="today"' + (onToday ? ' disabled' : '') + '>Today</button></div>' +
    '<div class="m-cal-scope" role="group" aria-label="Whose calendar">' +
    '<button type="button" class="' + (mine ? 'on' : '') + '" aria-pressed="' + mine + '" data-cal="scope:mine">Mine</button>' +
    '<button type="button" class="' + (!mine ? 'on' : '') + '" aria-pressed="' + !mine + '" data-cal="scope:company">Company</button></div>';
  const day = days[sel];
  let agenda: string;
  if (day) agenda = '<div class="m-agenda">' + day.rows + '</div>';
  else {
    const horizon = addDaysISO(sel, 60);
    const nextDs = Object.keys(days).filter((k) => k > sel && k <= horizon).sort()[0];
    const nextBtn = nextDs ? '<button type="button" class="m-btn ghost" data-cal="pick:' + nextDs + '">' + cal.icons.cal + 'Next: ' + esc(dayLabel(nextDs, 'short')) + ' · ' + esc(days[nextDs].first) + '</button>' : '';
    const title = mine ? 'Nothing of yours this day' : 'Nothing scheduled';
    agenda = '<div class="m-empty">' + cal.icons.cal + '<h3>' + esc(title) + '</h3>' + (nextDs ? '' : '<p>Nothing in the next two months either.</p>') + nextBtn + '</div>';
  }
  const count = day ? day.n : null;
  const secTitle = esc(dayLabel(sel)) + (sel === today ? ' · Today' : '');
  const bigSub = esc(new Date(today + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }));
  return levels('<h1 class="m-big">Calendar<span>' + bigSub + '</span></h1>' +
    '<div class="m-cal">' + bar + grid + '</div>' +
    '<section class="m-sec m-cal-day"><h2 class="m-sec-t">' + secTitle + (count != null ? '<span class="m-count">' + count + '</span>' : '') + '</h2>' + agenda + cal.add + '</section>');
}

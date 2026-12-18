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

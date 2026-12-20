// Site motion (owner, 2026-12-19: "tasteful motion used where it makes sense").
// Motion here explains or guides: blocks rise in once, in reading order, as they come into view;
// the tape-measure edges pull out; a changed price or a new tab panel eases in so the eye finds it.
// Nothing is hidden by CSS alone. With no JS, no IntersectionObserver, prefers-reduced-motion, or a
// block that is already on screen at load, every block shows exactly as authored. Only opacity and
// translate move (composited, no layout shift), each once, 0.2-0.6 s, ease-out, never a loop.
// The app's own screens (the try-it modules and the phones) keep only the app's own motion.

const EASE = 'cubic-bezier(.22, 1, .36, 1)'; // tokens.css --ease-out

/** True when the visitor asked for less motion. */
export const calm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Fade-and-rise for something that just appeared after a click (a tab panel, a changed price). */
export function easeIn(el: Element, { delay = 0, rise = 6, duration = 240 } = {}): void {
  if (calm() || typeof el.animate !== 'function') return;
  el.animate([{ opacity: 0, translate: `0 ${rise}px` }, { opacity: 1, translate: '0 0' }], { duration, delay, easing: EASE, fill: 'backwards' });
}

// Lateral entries ("toward the phone") only where the tiles flank the phone; stacked, they rise.
const SIDE = '(min-width: 981px)';

function rise(el: HTMLElement, delay: number): void {
  const from = el.dataset.rvFrom;
  const start = from && matchMedia(SIDE).matches ? (from === 'left' ? '-20px 0' : '20px 0') : '0 16px';
  el.removeAttribute('data-rv');
  // Asked for less motion since the page opened: just show it.
  if (calm() || typeof el.animate !== 'function') return;
  el.animate([{ opacity: 0, translate: start }, { opacity: 1, translate: '0 0' }], { duration: 560, delay, easing: EASE, fill: 'backwards' });
}

/**
 * `.reveal` rises in as one block; `.reveal-seq` lets each of its children rise in turn (a section
 * head's eyebrow, title and lead; the video chapters; the comparison rows). `data-rv-from="left|right"`
 * slides a block in from that side instead. Blocks that arrive together stagger in reading order.
 * `[data-tape]` sections pull their tape-measure edge out (grounds.css) as they arrive.
 */
function initReveals(): void {
  if (!('IntersectionObserver' in window) || calm()) return;
  const units: HTMLElement[] = [];
  document.querySelectorAll<HTMLElement>('.reveal, .reveal-seq').forEach((el) => {
    if (el.classList.contains('reveal-seq')) units.push(...(Array.from(el.children) as HTMLElement[]));
    else units.push(el);
  });
  const tapes = document.querySelectorAll<HTMLElement>('[data-tape]');
  // The observer's first report sorts each block, from the layout the page paints anyway (no forced
  // layout at load): a block that is on screen or above stays as it is; one still wholly below the
  // window is parked, and rises the first time it comes into view.
  const sorted = new WeakSet<Element>();
  const io = new IntersectionObserver((entries) => {
    const arriving: IntersectionObserverEntry[] = [];
    for (const e of entries) {
      const el = e.target as HTMLElement;
      if (!sorted.has(el)) {
        sorted.add(el);
        if (e.boundingClientRect.top <= window.innerHeight) io.unobserve(el);
        else if ('tape' in el.dataset) el.setAttribute('data-tape', 'wait');
        else el.setAttribute('data-rv', '');
      } else if (e.isIntersecting) arriving.push(e);
    }
    arriving.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left);
    let i = 0;
    for (const e of arriving) {
      const el = e.target as HTMLElement;
      io.unobserve(el);
      if (el.dataset.tape === 'wait') el.setAttribute('data-tape', calm() ? '' : 'go');
      else rise(el, Math.min(i++, 5) * 70);
    }
  }, { rootMargin: '0px 0px -10% 0px' });
  units.forEach((el) => io.observe(el));
  tapes.forEach((el) => io.observe(el));
}

/** Monthly ↔ yearly: the prices that just changed ease in, left to right. */
function initPriceSwap(): void {
  document.addEventListener('change', (e) => {
    const input = e.target as HTMLElement | null;
    if (!input?.matches?.('.billing input')) return;
    input.closest('.plans')?.querySelectorAll('.tier-price').forEach((p, i) => easeIn(p, { delay: i * 40, duration: 260 }));
  });
}

export function initMotion(): void {
  initReveals();
  initPriceSwap();
}

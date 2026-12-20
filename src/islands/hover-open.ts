/**
 * "Hover or click": a header total whose breakdown opens while a mouse rests on it and closes a
 * moment after the mouse leaves; a click pins it open (or closes it), as touch and keyboard use it.
 * `zone` wraps the button and its popover, so moving from one to the other keeps it open.
 */
export interface HoverOpenCtx {
  zone: HTMLElement;
  button: HTMLElement;
  isOpen: () => boolean;
  /** Open without moving focus (hover) — the click handler keeps its own focus rules. */
  open: () => void;
  close: () => void;
  /** ms to wait after the mouse leaves before closing (crosses the gap to the popover). */
  delay?: number;
}

export function hoverOpen(ctx: HoverOpenCtx): { pinned: () => boolean; onClick: () => 'pin' | 'toggle'; reset: () => void } {
  let byHover = false;
  let timer: ReturnType<typeof setTimeout> | 0 = 0;
  const cancel = (): void => { if (timer) { clearTimeout(timer); timer = 0; } };
  const mouse = (e: PointerEvent): boolean => e.pointerType === 'mouse';
  ctx.button.addEventListener('pointerenter', (e) => {
    if (!mouse(e)) return;
    cancel();
    if (!ctx.isOpen()) { byHover = true; ctx.open(); }
  });
  ctx.zone.addEventListener('pointerenter', (e) => { if (mouse(e)) cancel(); });
  ctx.zone.addEventListener('pointerleave', (e) => {
    if (!mouse(e) || !byHover) return;
    cancel();
    timer = setTimeout(() => { timer = 0; if (byHover && ctx.isOpen()) { byHover = false; ctx.close(); } }, ctx.delay ?? 250);
  });
  return {
    pinned: () => ctx.isOpen() && !byHover,
    /** Call from the button's click: a click on a hover-opened breakdown pins it instead of closing it. */
    onClick: () => {
      cancel();
      if (byHover && ctx.isOpen()) { byHover = false; return 'pin'; }
      byHover = false;
      return 'toggle';
    },
    reset: () => { cancel(); byHover = false; },
  };
}

/**
 * m1: the header GRAND TOTAL (work order) and Due button (invoice) open their breakdown on hover,
 * close a moment after the mouse leaves, and a click pins a hover-opened breakdown.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hoverOpen } from '../../src/islands/hover-open';

function ptr(type: string, pointerType = 'mouse'): Event {
  const e = new Event(type);
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  return e;
}

function setup() {
  const zone = new EventTarget() as unknown as HTMLElement;
  const button = new EventTarget() as unknown as HTMLElement;
  let open = false;
  const h = hoverOpen({ zone, button, isOpen: () => open, open: () => { open = true; }, close: () => { open = false; } });
  const click = (): void => { if (h.onClick() === 'toggle') open = !open; };
  return { zone, button, h, click, get open() { return open; } };
}

afterEach(() => { vi.useRealTimers(); });

describe('hover or click', () => {
  it('a resting mouse opens it; leaving closes it after the delay; coming back in time keeps it', () => {
    vi.useFakeTimers();
    const t = setup();
    t.button.dispatchEvent(ptr('pointerenter'));
    expect(t.open).toBe(true);
    t.zone.dispatchEvent(ptr('pointerleave'));
    vi.advanceTimersByTime(100);
    t.zone.dispatchEvent(ptr('pointerenter'));
    vi.advanceTimersByTime(500);
    expect(t.open).toBe(true);
    t.zone.dispatchEvent(ptr('pointerleave'));
    vi.advanceTimersByTime(300);
    expect(t.open).toBe(false);
  });
  it('a click on a hover-opened breakdown pins it: leaving no longer closes it; a second click closes', () => {
    vi.useFakeTimers();
    const t = setup();
    t.button.dispatchEvent(ptr('pointerenter'));
    t.click();
    expect(t.open).toBe(true);
    expect(t.h.pinned()).toBe(true);
    t.zone.dispatchEvent(ptr('pointerleave'));
    vi.advanceTimersByTime(1000);
    expect(t.open).toBe(true);
    t.click();
    expect(t.open).toBe(false);
  });
  it('touch and pen do not open on "hover"; a tap toggles', () => {
    const t = setup();
    t.button.dispatchEvent(ptr('pointerenter', 'touch'));
    expect(t.open).toBe(false);
    t.click();
    expect(t.open).toBe(true);
    t.click();
    expect(t.open).toBe(false);
  });
});

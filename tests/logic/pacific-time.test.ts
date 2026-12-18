import { describe, expect, it } from 'vitest';
import { pacificMs, pacificOffset, pacificStamp } from '../../tools/pacific-time.mjs';

describe('Reno wall clock to an instant (tools/pacific-time.mjs)', () => {
  it('summer dates use PDT, winter dates use PST', () => {
    expect(pacificOffset('2026-10-14', '10:20')).toBe('-07:00');
    expect(pacificOffset('2026-12-17', '11:40')).toBe('-08:00');
    expect(pacificStamp('2026-12-17', '09:05')).toBe('2026-12-17T09:05:00-08:00');
  });
  it('the change-over days: Nov 1 and Mar 14, 2027', () => {
    expect(pacificOffset('2026-11-01', '00:30')).toBe('-07:00'); // before 2 AM, still PDT
    expect(pacificOffset('2026-11-01', '12:00')).toBe('-08:00');
    expect(pacificOffset('2027-03-14', '12:00')).toBe('-07:00');
  });
  it('QT-5981: sent 9:05, viewed 11:32, approved 11:40 on Thu, Dec 17, 2026 (Reno time)', () => {
    const show = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' });
    expect(['09:05', '11:32', '11:40'].map((hm) => show(pacificMs('2026-12-17', hm)))).toEqual(['9:05 AM', '11:32 AM', '11:40 AM']);
  });
});

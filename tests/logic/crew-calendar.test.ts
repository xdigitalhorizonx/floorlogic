// One crew, one job a day. Across the whole story — the shop's own jobs (the rows the film
// harness seeds: tools/export-fixture.mjs), the Prasads' WO-330 and Chuck Miller's WO-5981 —
// no installer is booked on two jobs the same day, and no install lands on a Sunday, Christmas
// Eve, Christmas Day or New Year's Day.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { chain, thread } from '../../src/data/sample-data';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

type Booking = { job: string; crew: string; days: string[] };

const span = (from: string, count: number): string[] =>
  Array.from({ length: Math.max(1, count) }, (_, i) => {
    const t = new Date(from.slice(0, 10) + 'T12:00:00Z');
    t.setUTCDate(t.getUTCDate() + i);
    return t.toISOString().slice(0, 10);
  });
const daysBetween = (start: string, end: string) => span(start, Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1);

/** The shop's scheduled jobs as the film harness seeds them (crew, first day, number of days). */
function shopJobs(): Array<{ number: string; crew: string; scheduled_date: string; duration_days: number }> {
  const json = execFileSync(process.execPath, ['--input-type=module', '-e',
    "import { filmFixture } from './tools/export-fixture.mjs';" +
    'const jobs = filmFixture().tables.jobs.filter((j) => j.scheduled_date && j.crew)' +
    '.map((j) => ({ number: j.number, crew: j.crew, scheduled_date: j.scheduled_date, duration_days: Number(j.duration_days) || 1 }));' +
    'process.stdout.write(JSON.stringify(jobs));'],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(json);
}

function bookings(): Booking[] {
  const story = [thread.workOrder, chain.workOrder].map((w) => ({
    job: w.number, crew: w.installerId, days: daysBetween(w.scheduledDate, w.scheduledEndDate),
  }));
  const own = new Set(story.map((b) => b.job));
  const shop = shopJobs().filter((j) => !own.has(j.number))
    .map((j) => ({ job: j.number, crew: j.crew, days: span(j.scheduled_date, j.duration_days) }));
  return [...shop, ...story];
}

describe('the crews\' calendar', () => {
  const all = bookings();

  it('covers the story\'s two installs and the shop\'s booked jobs', () => {
    const jobs = all.map((b) => b.job);
    expect(jobs).toContain('WO-330');
    expect(jobs).toContain('WO-5981');
    expect(all.length).toBeGreaterThan(5);
  });

  it('books no installer on two jobs the same day', () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const b of all) for (const d of b.days) {
      const key = b.crew + ' ' + d;
      const other = seen.get(key);
      if (other && other !== b.job) clashes.push(`${key}: ${other} + ${b.job}`);
      else seen.set(key, b.job);
    }
    expect(clashes).toEqual([]);
  });

  it('puts no install on a Sunday, Dec 24, Dec 25 or Jan 1', () => {
    const bad = all.flatMap((b) => b.days
      .filter((d) => new Date(d + 'T12:00:00Z').getUTCDay() === 0 || /-(12-24|12-25|01-01)$/.test(d))
      .map((d) => `${b.job} ${d}`));
    expect(bad).toEqual([]);
  });

  it('keeps WO-330 with Tanner Cole on Tue–Wed Dec 22–23, while Ruben Ortiz installs WO-5981', () => {
    expect([thread.workOrder.installerId, thread.workOrder.scheduledDate, thread.workOrder.scheduledEndDate]).toEqual(['ct-ins-2', '2026-12-22', '2026-12-23']);
    expect([chain.workOrder.installerId, chain.workOrder.scheduledDate, chain.workOrder.scheduledEndDate]).toEqual(['ct-ins-1', '2026-12-22', '2026-12-23']);
  });
});

import { describe, expect, it } from 'vitest';
import {
  addCalendarDays, addDays, addMonths, dateOnly, daysBetween, documentValidUntil, invoiceDueDate, localDateOnly, QUOTE_VALID_DAYS, docNumberSuffix, fmtDate, fmtMoney, fmtNum, fmtQty, fmtSignedMoney, fmtVarianceMoney, formatDocNumber, isoDay, num, round2,
} from '../../src/lib/logic';

describe('money', () => {
  it('num() is the app’s Number(v)||0', () => {
    expect([num(''), num(null), num(undefined), num('abc'), num('12.5'), num(3)]).toEqual([0, 0, 0, 0, 12.5, 3]);
  });

  it.each([
    [927.03, 927.03],
    [4217.9865, 4217.99],
    [432.992, 432.99],
    [1.005, 1], // 1.005 is 1.00499… in binary — same as the app
    [0.125, 0.13],
    [-2.5, -2.5],
  ])('round2(%s) = %s', (n, want) => expect(round2(n)).toBe(want));

  it('fmtMoney matches the app’s fmt$ shape', () => {
    expect(fmtMoney(8624.696)).toBe('$8,624.70');
    expect(fmtMoney(0)).toBe('$0.00');
    expect(fmtMoney(null)).toBe('$0.00');
    expect(fmtMoney('1234.5')).toBe('$1,234.50');
    expect(fmtMoney(-12.5)).toBe('$-12.50');
  });

  it('fmtSignedMoney uses — under half a cent and a real minus sign', () => {
    expect(fmtSignedMoney(0.004)).toBe('—');
    expect(fmtSignedMoney(56.27)).toBe('+$56.27');
    expect(fmtSignedMoney(-36)).toBe('−$36.00');
  });

  it('fmtVarianceMoney: "+$x" / "−$x", and zero is a plain $0.00, never −$0.00', () => {
    expect(fmtVarianceMoney(0)).toBe('$0.00');
    expect(fmtVarianceMoney(-0)).toBe('$0.00');
    expect(fmtVarianceMoney(-0.004)).toBe('$0.00');
    expect(fmtVarianceMoney(0.004)).toBe('$0.00');
    expect(fmtVarianceMoney(404.14 - 404.14000000000004)).toBe('$0.00');
    expect(fmtVarianceMoney(56.27)).toBe('+$56.27');
    expect(fmtVarianceMoney(-36)).toBe('−$36.00');
  });

  it('fmtQty / fmtNum', () => {
    expect([fmtQty(''), fmtQty(null), fmtQty('x'), fmtQty(912), fmtQty(927.03)]).toEqual(['', '', '', '912.00', '927.03']);
    expect([fmtNum(912), fmtNum(1234.5), fmtNum(19.333)]).toEqual(['912', '1,234.5', '19.33']);
  });

  it('document numbers pad to 3 digits', () => {
    expect([formatDocNumber('WO-', 7), formatDocNumber('IN-', 325), formatDocNumber('PO-', 1193)]).toEqual(['WO-007', 'IN-325', 'PO-1193']);
    expect(docNumberSuffix('QT-330')).toBe(330);
    expect(Number.isNaN(docNumberSuffix('QT-'))).toBe(true);
  });
});

describe('dates', () => {
  it('addDays rolls months and years', () => {
    expect(addDays('2026-10-14', 1)).toBe('2026-10-15');
    expect(addDays('2026-10-14', 30)).toBe('2026-11-13');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('nope', 1)).toBe('');
  });

  it('daysBetween on date-only strings is exact', () => {
    expect(daysBetween('2026-10-06', '2026-10-14')).toBe(8);
    expect(daysBetween('2026-10-14', '2026-10-14')).toBe(0);
    expect(daysBetween('2026-10-15', '2026-10-14')).toBe(-1);
  });

  it('fmtDate matches en-US toLocaleDateString for date-only input', () => {
    for (const iso of ['2026-10-16', '2026-01-01', '2027-02-28', '2026-12-31', '2026-07-04']) {
      const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
      const viaLocale = new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      expect(fmtDate(iso)).toBe(viaLocale);
    }
    expect(fmtDate('2026-10-16')).toBe('Oct 16, 2026');
    expect(fmtDate('')).toBe('—');
    expect(fmtDate(null)).toBe('—');
  });

  it('isoDay formats a local date', () => {
    expect(isoDay(new Date(2026, 9, 14))).toBe('2026-10-14');
  });
});

describe('document dates (DocumentDates, new)', () => {
  it('dateOnly keeps a bare day and a UTC-midnight timestamp; other instants use the Pacific calendar', () => {
    expect(dateOnly('2026-10-13')).toBe('2026-10-13');
    expect(dateOnly('2026-10-13T00:00:00Z')).toBe('2026-10-13');
    expect(dateOnly('2026-10-13T00:00:00+00:00')).toBe('2026-10-13');
    expect(dateOnly('2026-10-14T03:30:00Z')).toBe('2026-10-13'); // 8:30 pm Pacific the evening before
    expect(dateOnly('')).toBe('');
    expect(dateOnly('junk')).toBe('');
  });
  it('invoice due date = same day next month, clamped; quotes are valid 30 days', () => {
    expect(invoiceDueDate('2026-10-13')).toBe('2026-11-13');
    expect(invoiceDueDate('2026-01-31')).toBe('2026-02-28');
    expect(invoiceDueDate('2028-01-31')).toBe('2028-02-29');
    expect(addMonths('2026-12-31', 2)).toBe('2027-02-28');
    expect(addCalendarDays('2026-10-13T00:00:00Z', 30)).toBe('2026-11-12');
    expect(QUOTE_VALID_DAYS).toBe(30);
    expect(documentValidUntil({ createdAt: '2026-10-13' }, true)).toBe('2026-11-13');
    expect(documentValidUntil({ createdAt: '2026-10-13' }, false)).toBe('2026-11-12');
    expect(documentValidUntil({ createdAt: '2026-10-13', expirationDate: '2026-12-01T00:00:00Z' }, true)).toBe('2026-12-01');
  });
  it('localDateOnly is the app’s _dateOnly: bare days pass through', () => {
    expect(localDateOnly('2026-10-13')).toBe('2026-10-13');
    expect(localDateOnly('')).toBe('');
    expect(localDateOnly('nope')).toBe('');
    expect(localDateOnly(new Date(2026, 9, 14, 23, 0).toISOString())).toBe('2026-10-14');
  });
});

describe('weekday dates', () => {
  it('fmtWeekdayShort: "Wed, Oct 21" on any host', async () => {
    const { fmtWeekdayShort } = await import('../../src/lib/logic');
    expect(fmtWeekdayShort('2026-10-21')).toBe('Wed, Oct 21');
    expect(fmtWeekdayShort('2026-10-15')).toBe('Thu, Oct 15');
    expect(fmtWeekdayShort('2026-11-01')).toBe('Sun, Nov 1');
    expect(fmtWeekdayShort('')).toBe('');
    expect(fmtWeekdayShort('soon')).toBe('');
  });
  it('statusBarTime: a phone status bar\'s "12:23" from shop wall-clock time', async () => {
    const { statusBarTime } = await import('../../src/lib/logic');
    expect(['2026-12-17T12:23', '2026-12-17T09:05', '2026-12-17T00:10', '2026-12-17T13:05', '2026-12-17T23:59'].map(statusBarTime)).toEqual(['12:23', '9:05', '12:10', '1:05', '11:59']);
    expect(statusBarTime('2026-12-17')).toBe('');
    expect(statusBarTime(null)).toBe('');
  });
});

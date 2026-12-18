import { describe, it, expect } from 'vitest';
import { amountInWords, checkPreview, checkStars, checkDate, stubLineText } from '../../src/lib/logic/check-preview';
import { checkPreviewHTML } from '../../src/islands/payout-window';
import { chain, installers } from '../../src/data/sample-data';
import { costingData } from '../../src/data/modules/costing';

const ruben = installers.find((i) => i.id === chain.workOrder.installerId)!;
const payout = chain.jobCosts.entries[0]!;

describe('👁 Preview check — the payout to Ruben Ortiz', () => {
  const input = {
    number: String(payout.checkNumber), payee: ruben.name, personName: ruben.name, amount: chain.jobCosts.laborOwed,
    date: chain.dates.payout, memo: '', lines: [{ kind: 'labor' as const, jobNumber: chain.workOrder.number, amount: chain.jobCosts.laborOwed }],
  };

  it('is check No. 2215 for $690.00 to Ruben Ortiz, dated 12/29/2026, with one stub line', () => {
    expect(ruben.name).toBe('Ruben Ortiz');
    const p = checkPreview(input);
    expect(p.strip).toEqual({ number: 'No. 2215', payee: 'Ruben Ortiz', amount: '$690.00', lines: '1 stub line' });
    expect(p.date).toBe('12/29/2026');
    expect(p.stars).toBe('**690.00');
    expect(p.words).toBe('Six hundred ninety and 00/100');
    expect(p.stubLines).toEqual([{ text: 'WO-5981 Labor — Ruben Ortiz', amount: '690.00' }]);
    expect(p.stubTotal).toBe('690.00');
  });

  it('draws the check and two matching stubs', () => {
    const html = checkPreviewHTML(input, 't');
    expect(html.match(/class="pw-stub"/g)).toHaveLength(2);
    expect(html.match(/WO-5981 Labor — Ruben Ortiz/g)!.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain('**690.00');
    expect(html).toContain('Six hundred ninety and 00/100');
    expect(html).toContain('nothing is recorded');
  });

  it('writes amounts in words the way a check does', () => {
    expect(amountInWords(0)).toBe('Zero and 00/100');
    expect(amountInWords(0.5)).toBe('Zero and 50/100');
    expect(amountInWords(1)).toBe('One and 00/100');
    expect(amountInWords(15)).toBe('Fifteen and 00/100');
    expect(amountInWords(21.07)).toBe('Twenty-one and 07/100');
    expect(amountInWords(100)).toBe('One hundred and 00/100');
    expect(amountInWords(1450.96)).toBe('One thousand four hundred fifty and 96/100');
    expect(amountInWords(2901.93)).toBe('Two thousand nine hundred one and 93/100');
    expect(amountInWords(1000000)).toBe('One million and 00/100');
    expect(checkStars(1450.96)).toBe('**1,450.96');
    expect(checkDate('')).toBe('');
  });

  it('uses the payment’s own descriptions and falls back to the person’s name', () => {
    expect(stubLineText({ kind: 'labor', jobNumber: 'WO-5981', description: 'Labor — Ruben Ortiz', amount: 1 }, 'Ruben Ortiz')).toBe('WO-5981 Labor — Ruben Ortiz');
    expect(stubLineText({ kind: 'other', description: 'Fuel', amount: 1 }, 'Ruben Ortiz')).toBe('Fuel');
    expect(checkPreview({ ...input, payee: '  ', number: '' }).strip).toMatchObject({ number: 'No check # yet', payee: 'Ruben Ortiz' });
  });

  it('is shown in Know the profit as recorded by the signed-in admin', () => {
    expect(costingData.user).toBe('Dale Whitaker');
  });
});

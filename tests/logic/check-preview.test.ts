import { describe, it, expect } from 'vitest';
import { amountInWords, checkPane, checkStars, checkDate, stubLineText, NO_NUMBER_NOTE } from '../../src/lib/logic/check-preview';
import { render, linesThatFit, words, sheetParts } from '../../src/lib/logic/check-print';
import { checkPaneHTML } from '../../src/islands/payout-window';
import { chain, installers } from '../../src/data/sample-data';
import { costingData } from '../../src/data/modules/costing';

const ruben = installers.find((i) => i.id === chain.workOrder.installerId)!;
const payout = chain.jobCosts.entries[0]!;

describe('👁 Preview check — the payout to Ruben Ortiz', () => {
  const input = {
    number: String(payout.checkNumber), payee: ruben.name, personName: ruben.name, amount: chain.jobCosts.laborOwed,
    date: chain.dates.payout, memo: '',
    lines: [{ kind: 'labor' as const, label: chain.site.address, jobNumber: chain.workOrder.number, amount: chain.jobCosts.laborOwed }],
  };

  it('shows the app’s facts: Check no. 2215, Pay to Ruben Ortiz, $690.00, 1 line on the stub', () => {
    expect(ruben.name).toBe('Ruben Ortiz');
    const v = checkPane(input, { unsaved: true, onFile: false });
    expect(v.facts).toEqual({ number: '2215', payee: 'Ruben Ortiz', amount: '$690.00', stub: '1 line' });
    expect(v.sub).toBe('What prints if it is recorded now, to scale. Nothing is recorded or saved.');
    expect(v.words).toBe('Six hundred ninety and 00/100');
    expect(v.missing).toEqual([]);
    expect(v.notes).toEqual([]);
    expect(checkPane(input, { unsaved: false, onFile: true }).sub).toBe('What prints for this payment, to scale.');
  });

  it('draws check-print.js’s sheet: no check number on the check, the stub carries it', () => {
    const { html } = checkPane(input, { unsaved: true, onFile: false }).sheet!;
    expect(html).toContain('>12/29/2026<');
    expect(html).toContain('<span>Ruben Ortiz</span>');
    expect(html).toContain('<span>**690.00</span>');
    expect(html).toContain('<span>Six hundred ninety and 00/100</span><span class="pad">*');
    // Two stubs, each: "Ruben Ortiz · 12/29/2026 · Check 2215", Job | WO | Description | Amount, the job, Total.
    expect(html.match(/class="stub"/g)).toHaveLength(2);
    expect(html.match(/<b>Ruben Ortiz<\/b> · 12\/29\/2026 · Check 2215/g)).toHaveLength(2);
    expect(html.match(/<div class="j">Job<\/div><div class="w">WO<\/div><div class="d">Description<\/div><div class="a">Amount<\/div>/g)).toHaveLength(2);
    expect(html).toContain(`<div class="j">${chain.site.address}</div><div class="w">WO-5981</div><div class="d">Labor — Ruben Ortiz</div><div class="a">690.00</div>`);
    expect(html.match(/<div class="j">Total<\/div><div class="a">\$690\.00<\/div>/g)).toHaveLength(2);
    // The check panel itself never prints the number.
    const panel = html.slice(0, html.indexOf('class="stub"'));
    expect(panel).not.toContain('2215');
  });

  it('is the printed page’s own geometry (LFChecks.render)', () => {
    const page = render([{ checkNumber: '2215', date: '2026-12-29', payee: 'Ruben Ortiz', amount: 690, lines: [] }]);
    expect(page).toContain('@page{size:8.5in 11in;margin:0}');
    expect(page).toContain('data-f="date" style="left:7in;top:0.83in;max-width:1.25in"');
    expect(page).toContain('data-f="payee" data-fit style="left:1in;top:1.33in;max-width:5.65in;font-size:11pt"');
    expect(page).toContain('data-f="words" data-fit style="left:0.5in;top:1.68in;width:7.1in;font-size:11pt"');
    expect(linesThatFit()).toBe(12);
    expect(() => sheetParts([{ payee: '', amount: 0 }])).toThrow('Check #1 in this run: no payee name; Check #1 in this run: the amount must be more than zero.');
  });

  it('keeps the memo line clear of the MICR band (the bottom 5/8 in, from 2.875 in)', () => {
    const page = render([{ checkNumber: '2215', date: '2026-12-29', payee: 'Ruben Ortiz', amount: 690, memo: 'December install', lines: [] }]);
    const top = Number(/data-f="memo" style="left:[\d.]+in;top:([\d.]+)in/.exec(page)![1]);
    // One 11 pt line, 1.2 line height: its box ends above the band.
    expect(top + (11 * 1.2) / 72).toBeLessThan(2.875);
  });

  it('says what the app says about a missing or reused number, and what is still needed', () => {
    expect(checkPane({ ...input, number: '' }, { unsaved: true, onFile: false }).notes).toEqual([NO_NUMBER_NOTE]);
    const dup = checkPane(input, { unsaved: true, onFile: false, taken: { amount: 450, personName: 'Ruben Ortiz', payDate: '2026-11-20', status: 'paid' } });
    expect(dup.notes[0]).toBe('Check 2215 is already on file — $450.00 to Ruben Ortiz on Nov 20, 2026. Recording it asks before using the same number again.');
    const none = checkPane({ ...input, amount: 0, lines: [] }, { unsaved: true, onFile: false });
    expect(none.missing).toEqual(['An amount above zero — tick a job or type an amount.']);
    expect(none.sheet).toBeNull();
    expect(checkPaneHTML(none, true)).toContain('<strong>The check cannot be drawn yet.</strong> It still needs:');
  });

  it('lays out the pane like the app: back buttons, facts, the stock guide and the to-scale stage', () => {
    const html = checkPaneHTML(checkPane(input, { unsaved: true, onFile: false }), true);
    expect(html.match(/data-pw-back>← Back to payment</g)).toHaveLength(2);
    expect(html).toContain('<strong>👁 Check preview</strong>');
    expect(html).toContain('<em>Check no.</em><b>2215</b>');
    expect(html).toContain('<em>On the stub</em><b>1 line</b>');
    expect(html).toContain('Show typical check stock');
    expect(html).toContain('🔍 Actual size');
    expect(html.match(/<span>Stub<\/span>/g)).toHaveLength(2);
    expect(checkPaneHTML(checkPane(input, { unsaved: false, onFile: true }), false)).not.toContain('data-pw-back');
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
    expect(words(-1)).toBe('');
    expect(checkStars(1450.96)).toBe('**1,450.96');
    expect(checkDate('')).toBe('');
  });

  it('uses the payment’s own descriptions and falls back to the person’s name', () => {
    expect(stubLineText({ kind: 'labor', jobNumber: 'WO-5981', description: 'Labor — Ruben Ortiz', amount: 1 }, 'Ruben Ortiz')).toBe('Labor — Ruben Ortiz');
    expect(stubLineText({ kind: 'labor', jobNumber: 'WO-5981', amount: 1 }, 'Ruben Ortiz')).toBe('Labor — Ruben Ortiz');
    expect(stubLineText({ kind: 'other', description: 'Fuel', amount: 1 }, 'Ruben Ortiz')).toBe('Fuel');
    expect(checkPane({ ...input, payee: '  ', number: '' }, { unsaved: true, onFile: false }).facts).toMatchObject({ number: '—', payee: 'Ruben Ortiz' });
  });

  it('is shown in Know the profit as recorded by the signed-in admin', () => {
    expect(costingData.user).toBe('Dale Whitaker');
  });
});

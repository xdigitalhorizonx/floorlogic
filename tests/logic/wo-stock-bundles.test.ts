/**
 * Stock that follows a work order's stage, bundle areas on work-order lines, and the work-order
 * page's cost totals — the app at 355eda6 (see src/lib/logic/wo-stock.ts, bundles.ts, wo-page.ts).
 */
import { describe, expect, it } from 'vitest';
import {
  bundleAreasOf, bundleGroups, invHeldMap, invRecomputeHeld, receivePO, stockAvailable, woAllocateFromInventory, woConsumeStock, woCostTotals,
  woFlattenLines, woReholdStock, woReleaseStock, woStockForStage, withoutBundleRows, JC_STAGE_DONE,
  type StockBook, type StockItem, type StockRow,
} from '../../src/lib/logic';

const item = (over: Partial<StockItem> = {}): StockItem => ({ id: 'iv-1', matNum: 'MAT-1', productName: 'Plank', uom: 'Carton', coverage: 33.4, onHand: 0, allocated: 0, available: 0, ...over });
const row = (over: Partial<StockRow> = {}): StockRow => ({ matNum: 'MAT-1', item: 'Plank', quantity: 334, coveragePerUOM: 33.4, purchaseUOM: 'Carton', ...over });
const bookOf = (inv: StockItem, rows: StockRow[], status = 'order_materials'): StockBook => ({ inventory: [inv], jobs: [{ id: 'wo-1', number: 'WO-1', status, materials: rows }] });

describe('a work-order PO arriving (_jpoReceive)', () => {
  it('holds the stock for its line: Allocated goes up, On Hand does not', () => {
    const b = bookOf(item(), [row({ poCreated: true, poNumber: 'WO-1-1' })]);
    const r = receivePO(b, { jobId: 'wo-1', matNum: 'MAT-1', poNumber: 'WO-1-1', qty: 334 }, '2026-12-22');
    expect(r).toEqual({ held: 10, free: false, createdItem: false });
    expect(b.inventory[0]).toMatchObject({ onHand: 0, allocated: 10, available: 0 });
    expect(b.jobs[0]!.materials[0]).toMatchObject({ allocatedFromInventory: true, invId: 'iv-1', allocatedQty: 10, matReceivedAt: '2026-12-22' });
    expect(invHeldMap(b).get(b.inventory[0]!)).toBe(10);
  });
  it('with no line to hold it, the stock lands on hand, free', () => {
    const b = bookOf(item(), []);
    expect(receivePO(b, { jobId: 'wo-1', matNum: 'MAT-1', poNumber: 'WO-1-1', qty: 334 }, '2026-12-22')).toEqual({ held: 0, free: true, createdItem: false });
    expect(b.inventory[0]).toMatchObject({ onHand: 10, allocated: 0, available: 10 });
  });
  it('makes the stock item from its catalog row when it is not stocked yet', () => {
    const b: StockBook = { inventory: [], jobs: [{ id: 'wo-1', number: 'WO-1', status: 'ready_to_schedule', materials: [row({ poCreated: true, poNumber: 'WO-1-1' })] }] };
    expect(receivePO(b, { jobId: 'wo-1', matNum: 'MAT-1', poNumber: 'WO-1-1', qty: 334 }, '2026-12-22', item()).createdItem).toBe(true);
    expect(b.inventory).toHaveLength(1);
  });
});

describe('the stage moves the stock (_woStockForStage)', () => {
  const received = () => {
    const b = bookOf(item(), [row({ poCreated: true, poNumber: 'WO-1-1' })], 'in_progress');
    receivePO(b, { jobId: 'wo-1', matNum: 'MAT-1', poNumber: 'WO-1-1', qty: 334 }, '2026-12-22');
    return b;
  };
  it('install complete (Final Invoice …) uses it: on hand and held go down, the row is stamped', () => {
    expect([...JC_STAGE_DONE]).toEqual(['final_invoice', 'ready_to_be_paid', 'paid', 'complete']);
    const b = received();
    const j = b.jobs[0]!;
    j.status = 'final_invoice';
    const out = woStockForStage(b, j, 'in_progress', '2026-12-26');
    expect(out.used).toEqual([{ name: 'Plank', qty: 10, uom: 'Carton', matNum: 'MAT-1' }]);
    expect(b.inventory[0]).toMatchObject({ onHand: 0, allocated: 0, available: 0 });
    expect(j.materials[0]!.materialsConsumedAt).toBe('2026-12-26');
    // a second move uses nothing more
    j.status = 'ready_to_be_paid';
    expect(woStockForStage(b, j, 'final_invoice', '2026-12-27').used).toEqual([]);
  });
  it('stock on hand is used from on hand', () => {
    const b = bookOf(item({ onHand: 25, available: 25 }), [row()], 'in_progress');
    woAllocateFromInventory(b, b.jobs[0]!);
    expect(b.inventory[0]).toMatchObject({ onHand: 25, allocated: 10, available: 15 });
    woConsumeStock(b, b.jobs[0]!, '2026-12-26');
    expect(b.inventory[0]).toMatchObject({ onHand: 15, allocated: 0, available: 15 });
    expect(stockAvailable(b.inventory[0])).toBe(15);
  });
  it('at creation, a line holds stock only when enough is free (_woAllocateFromInventory)', () => {
    const b = bookOf(item({ onHand: 9, available: 9 }), [row()]);
    woAllocateFromInventory(b, b.jobs[0]!);
    expect(b.jobs[0]!.materials[0]!.allocatedFromInventory).toBeUndefined();
    expect(b.inventory[0]!.allocated).toBe(0);
  });
  it('cancelled gives it back and remembers; un-cancelled holds it again where it is still free', () => {
    const b = bookOf(item({ onHand: 25, available: 25 }), [row()], 'scheduled');
    const j = b.jobs[0]!;
    woAllocateFromInventory(b, j);
    j.status = 'cancelled';
    const out = woStockForStage(b, j, 'scheduled', '2026-12-20');
    expect(out.released).toEqual([{ name: 'Plank', qty: 10, uom: 'Carton', matNum: 'MAT-1' }]);
    expect(b.inventory[0]).toMatchObject({ allocated: 0, available: 25 });
    expect(j.materials[0]!.stockReleased).toMatchObject({ invId: 'iv-1', qty: 10, why: 'cancelled' });
    j.status = 'scheduled';
    expect(woStockForStage(b, j, 'cancelled', '2026-12-21').held).toEqual([{ name: 'Plank', qty: 10, uom: 'Carton', matNum: 'MAT-1' }]);
    expect(b.inventory[0]).toMatchObject({ allocated: 10, available: 15 });
    expect(j.materials[0]!.stockReleased).toBeUndefined();
  });
  it('re-holding is capped at what is free; release + rehold directly', () => {
    const b: StockBook = {
      inventory: [item({ onHand: 12, available: 12 })],
      jobs: [
        { id: 'a', number: 'A', status: 'scheduled', materials: [row()] },
        { id: 'b', number: 'B', status: 'scheduled', materials: [row({ quantity: 167 })] },
      ],
    };
    woAllocateFromInventory(b, b.jobs[0]!);
    woReleaseStock(b, b.jobs[0]!, 'cancelled', '2026-12-20');
    woAllocateFromInventory(b, b.jobs[1]!); // 5 cartons
    expect(woReholdStock(b, b.jobs[0]!)).toEqual([{ name: 'Plank', qty: 7, uom: 'Carton', matNum: 'MAT-1' }]);
    expect(invRecomputeHeld(b)).toBe(0);
    expect(b.inventory[0]).toMatchObject({ allocated: 12, available: 0 });
  });
});

describe('bundles', () => {
  const mats = [
    { item: 'Great Basin', bundleId: 'bm', _order: 5, quantity: 334 },
    { item: 'Materials', bundleId: 'bm', isBundle: true, areas: 'living room & bathroom', _order: 4 },
    { item: 'Labor', bundleId: 'bl', isBundle: true, areas: ' living room & bathroom ', _order: 6 },
  ];
  const labs = [
    { name: 'LVP installation', bundleId: 'bl', _order: 7 },
    { name: 'Remove and reinstall toilet', bundleId: 'bl', areas: 'bathroom', _order: 8 },
  ];
  it('areas come from the header rows in the materials list', () => {
    expect(bundleAreasOf(mats)).toEqual({ bm: 'living room & bathroom', bl: 'living room & bathroom' });
  });
  it('a work order gets plain lines with their bundle areas; a line keeps its own', () => {
    const wo = woFlattenLines(mats, labs);
    expect(wo.materials).toEqual([{ item: 'Great Basin', _order: 5, quantity: 334, areas: 'living room & bathroom' }]);
    expect(wo.labors).toEqual([
      { name: 'LVP installation', _order: 7, areas: 'living room & bathroom' },
      { name: 'Remove and reinstall toilet', _order: 8, areas: 'bathroom' },
    ]);
    expect(mats[0]).not.toHaveProperty('areas'); // the quote's rows are not changed
  });
  it('money never counts a header row; groups follow the builder order', () => {
    expect(withoutBundleRows(mats).map((m) => m.item)).toEqual(['Great Basin']);
    const g = bundleGroups(mats, labs, (h) => h.item);
    expect(g.groups.map((x) => [x.name, x.areas, x.materials.length, x.labors.length])).toEqual([
      ['Materials', 'living room & bathroom', 1, 0],
      ['Labor', 'living room & bathroom', 0, 2],
    ]);
    expect(g.loose).toEqual({ materials: [], labors: [] });
  });
});

describe('work-order page totals (cost basis)', () => {
  it('WO-5981: $404.14 + $690.00 + 7.6% of materials = $1,124.85', () => {
    const t = woCostTotals([{ quantity: 334, companyCost: 1.21 }], [{ quantity: 320, companyCost: 1.5 }, { quantity: 1, companyCost: 50 }, { quantity: 320, companyCost: 0.5 }], { taxRate: 0.076 });
    expect(t.materials).toBeCloseTo(404.14, 10);
    expect(t.labor).toBe(690);
    expect(t.subtotal).toBeCloseTo(1094.14, 10);
    expect(t.tax).toBeCloseTo(30.71464, 10); // unrounded, as the app keeps it
    expect(t.total).toBeCloseTo(1124.8546399999998, 10); // golden: renderJobDetail
  });
  it('labor typed 0 costs $0 (fixed app; 355eda6 counted 1), blank counts 1; exempt is 0%; no rate is 7.6%', () => {
    expect(woCostTotals([], [{ quantity: 0, companyCost: 50 }]).labor).toBe(0);
    expect(woCostTotals([], [{ quantity: '', companyCost: 50 }]).labor).toBe(50);
    expect(woCostTotals([{ quantity: 10, companyCost: 2 }], [], { taxRate: 0.08, taxExempt: true }).tax).toBe(0);
    expect(woCostTotals([{ quantity: 10, companyCost: 2 }], []).taxRate).toBe(0.076);
  });
});

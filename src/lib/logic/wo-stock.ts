/**
 * A work order's stock follows its stage — the app at 355eda6 (owner, 2026-12-16: "Fix and
 * correct"), ported from index.html: `_woRowHolds`, `_woJobHolds`, `_invHeldMap`,
 * `_invRecomputeHeld`, `_woSetAlloc`, `_woReleaseMat`, `_woConsumeStock`, `_woReleaseStock`,
 * `_woReholdStock`, `_woStockForStage`, `_woAllocateFromInventory` and the stock half of
 * `_jpoReceive` (a work-order PO arriving).
 *
 * Stock a work order holds lives on its rows (allocatedFromInventory, allocatedQty, invId,
 * materialsConsumedAt once used) and as the item's Allocated count, worked out from the rows:
 *   - receiving a work-order PO holds the stock for that work order's line (Allocated goes up,
 *     On Hand does not — the app counts it against the job, not the shelf);
 *   - at or past install-complete (Final Invoice, Ready to be Paid, Paid, Complete) it is used:
 *     on hand and held go down and the row is stamped used;
 *   - cancelled, it is given back; un-cancelled, it is held again where it is still free.
 *
 * Like the app these functions change the records they are given (the app's `data`): pass a
 * copy when the original must stay as it was. Quantities are in purchase units (cartons).
 */
import { coverageUnits } from './cartons';
import type { ISODate } from './dates';

export interface StockItem {
  id: string;
  matNum: string;
  productName?: string;
  vendor?: string;
  /** Purchase unit the stock is counted in ("Carton"). */
  uom?: string;
  /** Coverage per purchase unit (33.4 SqFt a carton); 0 when not sold by coverage. */
  coverage?: number;
  coverageUOM?: string;
  onHand: number;
  allocated: number;
  /** Kept by some items: on hand − allocated. */
  available?: number | null;
  remainingStock?: number | null;
}

export interface StockRow {
  matNum?: string;
  item?: string;
  productName?: string;
  quantity?: number | string | null;
  coveragePerUOM?: number | null;
  purchaseUOM?: string;
  costUOM?: string;
  poNumber?: string;
  poCreated?: boolean;
  allocatedFromInventory?: boolean;
  invId?: string;
  allocatedQty?: number;
  allocManual?: boolean;
  matReceivedAt?: ISODate;
  materialsConsumedAt?: ISODate;
  stockReleased?: { invId: string; qty: number; why: string; at: ISODate };
}

export interface StockJob {
  id: string;
  number: string;
  status: string;
  materials: StockRow[];
}

/** The app's `data.inventory` + `data.jobs`, as far as stock goes. */
export interface StockBook {
  inventory: StockItem[];
  jobs: StockJob[];
}

export interface StockMove {
  name: string;
  qty: number;
  uom: string;
  matNum: string;
}

/** Install-complete and after: the stages at which a work order's stock is used (`_JC_STAGE_DONE`). */
export const JC_STAGE_DONE = ['final_invoice', 'ready_to_be_paid', 'paid', 'complete'] as const;

const r2 = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;

function syncAvail(inv: StockItem): void {
  if (inv.available != null) inv.available = Math.max(0, (Number(inv.onHand) || 0) - (Number(inv.allocated) || 0));
  if (inv.remainingStock != null) inv.remainingStock = inv.available ?? null;
}

/** A row holding stock right now. */
export function woRowHolds(m: StockRow | null | undefined): boolean {
  return !!m && !!m.allocatedFromInventory && !m.materialsConsumedAt;
}
/** A work order that can hold stock (not cancelled). */
export function woJobHolds(j: Pick<StockJob, 'status'> | null | undefined): boolean {
  return !!j && j.status !== 'cancelled';
}

/** The item a row holds or would hold: its invId, else its matNum (`_woHoldInv` / `_woMatInv`). */
export function woHoldInv(book: StockBook, m: StockRow | null | undefined): StockItem | null {
  if (!m) return null;
  return (m.invId && book.inventory.find((x) => x.id === m.invId)) || (m.matNum && book.inventory.find((x) => x.matNum === m.matNum)) || null;
}

/** What live work orders hold of each item — this IS the Allocated count (`_invHeldMap`). */
export function invHeldMap(book: StockBook): Map<StockItem, number> {
  const byId = new Map<string, StockItem>();
  const byNum = new Map<string, StockItem>();
  const out = new Map<StockItem, number>();
  book.inventory.forEach((i) => {
    if (i.id != null && !byId.has(i.id)) byId.set(i.id, i);
    if (i.matNum && !byNum.has(i.matNum)) byNum.set(i.matNum, i);
  });
  book.jobs.forEach((j) => {
    if (!woJobHolds(j)) return;
    j.materials.forEach((m) => {
      if (!woRowHolds(m)) return;
      const inv = (m.invId && byId.get(m.invId)) || (m.matNum && byNum.get(m.matNum)) || null;
      if (inv) out.set(inv, (out.get(inv) || 0) + (Number(m.allocatedQty) || 0));
    });
  });
  return out;
}

/** Sets every item's Allocated (and Available) to what the work orders hold; returns how many changed. */
export function invRecomputeHeld(book: StockBook): number {
  const held = invHeldMap(book);
  let n = 0;
  book.inventory.forEach((inv) => {
    const h = r2(held.get(inv) || 0);
    const avail = Math.max(0, r2((Number(inv.onHand) || 0) - h));
    let ch = false;
    if (r2(inv.allocated) !== h) { inv.allocated = h; ch = true; }
    if (inv.available != null && r2(inv.available) !== avail) { inv.available = avail; ch = true; }
    if (inv.remainingStock != null && r2(inv.remainingStock) !== avail) { inv.remainingStock = avail; ch = true; }
    if (ch) n++;
  });
  return n;
}

function otherMatAlloc(book: StockBook, inv: StockItem, except: StockRow): number {
  let sum = 0;
  book.jobs.forEach((j) => {
    if (!woJobHolds(j)) return;
    j.materials.forEach((x) => {
      if (x === except || !woRowHolds(x)) return;
      if (woHoldInv(book, x) === inv) sum += Number(x.allocatedQty) || 0;
    });
  });
  return sum;
}

/** Holds `target` whole purchase units for a row, capped at what is free (`_woSetAlloc`). */
export function woSetAlloc(book: StockBook, m: StockRow, target: number, manual = false): number {
  const inv = m.matNum ? (book.inventory.find((x) => x.id === m.invId) || book.inventory.find((x) => x.matNum === m.matNum)) : null;
  if (!inv) return 0;
  const other = otherMatAlloc(book, inv, m);
  const maxGive = Math.max(0, (Number(inv.onHand) || 0) - other);
  const give = Math.max(0, Math.min(Math.round(Number(target) || 0), maxGive));
  if (give > 0) { m.allocatedFromInventory = true; m.invId = inv.id; m.allocatedQty = give; }
  else { m.allocatedFromInventory = false; delete m.invId; m.allocatedQty = 0; }
  if (manual) m.allocManual = true;
  inv.allocated = other + give;
  syncAvail(inv);
  return give;
}

/** At creation: rows whose item has enough free stock hold it (`_woAllocateFromInventory`). */
export function woAllocateFromInventory(book: StockBook, job: StockJob): void {
  job.materials.forEach((m) => {
    if (!m.matNum || m.allocatedFromInventory) return;
    const inv = book.inventory.find((x) => x.matNum === m.matNum);
    if (!inv) return;
    const need = coverageUnits(m.quantity ?? 0, m.coveragePerUOM || inv.coverage || 0);
    if (need <= 0) return;
    const free = Math.max(0, (Number(inv.onHand) || 0) - (Number(inv.allocated) || 0));
    if (free >= need) {
      inv.allocated = (Number(inv.allocated) || 0) + need;
      syncAvail(inv);
      m.allocatedFromInventory = true; m.invId = inv.id; m.allocatedQty = need;
    }
  });
}

export interface ReceivedPO {
  jobId: string;
  matNum: string;
  poNumber: string;
  /** In the PO's unit (SqFt for coverage goods). */
  qty: number;
}

/**
 * A work-order PO arriving (`_jpoReceive`, stock half): the matching line is ticked received
 * and holds the stock (Allocated goes up by the PO's quantity in purchase units); with no line
 * to hold it, the stock lands on hand, free. `item` is the stock item to use when the book has
 * none for the PO's product yet (the app makes one from its catalog row).
 */
export function receivePO(book: StockBook, po: ReceivedPO, today: ISODate, item?: StockItem): { held: number; free: boolean; createdItem: boolean } {
  const job = book.jobs.find((j) => j.id === po.jobId) ?? null;
  if (job) {
    job.materials.forEach((m) => {
      if (m.matReceivedAt || m.allocatedFromInventory) return;
      if (po.matNum && m.matNum && String(po.matNum) === String(m.matNum)) m.matReceivedAt = today;
    });
  }
  let inv = po.matNum ? book.inventory.find((x) => x.matNum === po.matNum) ?? null : null;
  let createdItem = false;
  if (!inv && item) { inv = item; book.inventory.push(inv); createdItem = true; }
  if (!inv || !(po.qty > 0)) return { held: 0, free: false, createdItem };
  const units = coverageUnits(po.qty, inv.coverage || 0);
  const row = job?.materials.find((m) => !m.materialsConsumedAt && m.matNum === po.matNum && (m.poNumber === po.poNumber || (m.poCreated && !m.allocatedFromInventory)));
  if (row) {
    inv.allocated = (Number(inv.allocated) || 0) + units;
    row.allocatedFromInventory = true; row.invId = inv.id; row.allocatedQty = units;
    syncAvail(inv);
    return { held: units, free: false, createdItem };
  }
  inv.onHand = (Number(inv.onHand) || 0) + units;
  syncAvail(inv);
  return { held: 0, free: true, createdItem };
}

/** Used up: each held, unused row comes off on hand and held and is stamped (`_woConsumeStock`). */
export function woConsumeStock(book: StockBook, job: StockJob, today: ISODate): StockMove[] {
  const used: StockMove[] = [];
  job.materials.forEach((m) => {
    if (!woRowHolds(m)) return;
    const inv = woHoldInv(book, m);
    if (!inv) return;
    const consumed = Number(m.allocatedQty) || coverageUnits(m.quantity ?? 0, m.coveragePerUOM ?? 0) || 0;
    if (consumed <= 0) return;
    inv.onHand = Math.max(0, (Number(inv.onHand) || 0) - consumed);
    inv.allocated = Math.max(0, (Number(inv.allocated) || 0) - consumed);
    syncAvail(inv);
    m.materialsConsumedAt = today;
    used.push({ name: m.item || m.productName || inv.productName || 'material', qty: consumed, uom: inv.uom || m.purchaseUOM || m.costUOM || 'units', matNum: m.matNum || inv.matNum || '' });
  });
  if (used.length) invRecomputeHeld(book);
  return used;
}

function heldOf(book: StockBook, m: StockRow): StockMove | null {
  if (!m.allocatedFromInventory || m.materialsConsumedAt) return null;
  const qty = Number(m.allocatedQty) || 0;
  if (qty <= 0) return null;
  const it = woHoldInv(book, m);
  return { name: m.item || m.productName || it?.productName || 'material', qty, uom: it?.uom || m.purchaseUOM || m.costUOM || 'units', matNum: m.matNum || '' };
}

/** Given back: each held, unused row is released and remembers what it held (`_woReleaseStock`). */
export function woReleaseStock(book: StockBook, job: StockJob, why: string, today: ISODate): StockMove[] {
  const out: StockMove[] = [];
  let any = false;
  job.materials.forEach((m) => {
    if (!woRowHolds(m)) return;
    const held = heldOf(book, m);
    const inv = woHoldInv(book, m);
    if (held && inv) { m.stockReleased = { invId: inv.id, qty: held.qty, why: why || '', at: today }; out.push(held); }
    // _woReleaseMat
    const relInv = woHoldInv(book, m);
    const qty = Number(m.allocatedQty) || 0;
    if (relInv && qty > 0) { relInv.allocated = Math.max(0, (Number(relInv.allocated) || 0) - qty); syncAvail(relInv); }
    m.allocatedFromInventory = false; delete m.invId; m.allocatedQty = 0;
    any = true;
  });
  if (any) invRecomputeHeld(book);
  return out;
}

/** Held again where the stock is still free (`_woReholdStock`). */
export function woReholdStock(book: StockBook, job: StockJob): StockMove[] {
  const out: StockMove[] = [];
  let any = false;
  job.materials.forEach((m) => {
    if (m.materialsConsumedAt) return;
    const r = m.stockReleased;
    if (r && !m.allocatedFromInventory) {
      delete m.stockReleased; any = true;
      if (r.invId && book.inventory.some((x) => x.id === r.invId)) m.invId = r.invId;
      woSetAlloc(book, m, Number(r.qty) || 0, false);
    } else if (m.allocatedFromInventory) {
      if (r) delete m.stockReleased;
      any = true;
      woSetAlloc(book, m, Number(m.allocatedQty) || 0, false);
    } else return;
    const held = heldOf(book, m);
    if (held) out.push(held);
  });
  if (any) invRecomputeHeld(book);
  return out;
}

/** The one call after a work order's status changes (`_woStockForStage`); `from` = the status it had. */
export function woStockForStage(book: StockBook, job: StockJob, from: string, today: ISODate): { used: StockMove[]; released: StockMove[]; held: StockMove[] } {
  const out = { used: [] as StockMove[], released: [] as StockMove[], held: [] as StockMove[] };
  if (job.status === from) return out;
  if (job.status === 'cancelled') { out.released = woReleaseStock(book, job, 'cancelled', today); return out; }
  if (from === 'cancelled') out.held = woReholdStock(book, job);
  if ((JC_STAGE_DONE as readonly string[]).includes(job.status)) out.used = woConsumeStock(book, job, today);
  return out;
}

/** "Available: 0 Carton" under a work-order line (on hand − allocated, in the item's unit). */
export function stockAvailable(inv: Pick<StockItem, 'onHand' | 'allocated'> | null | undefined): number {
  if (!inv) return 0;
  return Math.max(0, r2((Number(inv.onHand) || 0) - (Number(inv.allocated) || 0)));
}

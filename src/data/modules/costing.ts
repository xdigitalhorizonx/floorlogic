/**
 * "Know the profit" module data — WO-5981's Job Costing page on the morning Ruben Ortiz is paid
 * out (the chain's payout day, Tue Dec 29): IN-5981 was paid in full on Mon Dec 28 (deposit by card,
 * balance by check), so the work order waits at Ready to be Paid with one PO on the books and no
 * labor recorded yet — the payout is what the visitor records. Every figure is the dataset's
 * (src/data/sample-data.ts → `chain`).
 */
import { chain, installers, products, supplies, thread } from '../sample-data';
import type { WoStatus } from '../../lib/logic';
import world from '../phone-app/world-rows.json';
import type { JcmData } from '../../islands/job-costing';

const wo = chain.workOrder;
const inv = chain.invoice;
const crew = installers.find((i) => i.id === wo.installerId)!;

// The stage the work order sat at before the payout closed it (Ready to be Paid since Mon Dec 28).
const paidAt = wo.history.findIndex((h) => h.status === 'paid');
const before = wo.history[paidAt - 1]!;

// What is already on file company-wide, so the app's numbering carries on from it: the job-cost
// numbers are the QT-330 thread's (JC-015, JC-016 → the payout becomes JC-017, as `chain` says);
// no payment to a person is on file yet (→ PAY-0001).
const costNumbers = thread.jobCosts.entries.map((e) => e.number ?? '');
const datasetChecks = thread.jobCosts.entries
  .filter((e) => /check/i.test(String(e.method ?? '')))
  .map((e) => String((e as { checkNumber?: string }).checkNumber ?? ''))
  .filter(Boolean);

/**
 * The three icons the page needs that the shared emoji map (app-icons.ts) lacks, drawn exactly as
 * the app's icons.js does: 🖨 → printer, ▸ → caret-right-sm (filled), ○ → dot-outline.
 */
const appIcon = (d: string, filled = false): string => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="1em" height="1em" '
  + (filled ? 'fill="currentColor" stroke="none"' : 'fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"')
  + ` class="lf-icon" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;

export const costingData: JcmData = {
  wo: wo.number,
  quote: chain.quote.number,
  customer: wo.customerName,
  address: chain.address,
  status: before.status as WoStatus,
  today: chain.dates.payout,
  scheduledDate: wo.scheduledDate,
  rep: { name: chain.rep.name, rate: chain.rep.commissionRate },
  installer: { id: crew.id, name: crew.name },
  // Who is signed in to the shop (the phone world's session): "Recorded … by Dale Whitaker".
  user: world.session.name,
  people: installers.map((i) => ({ id: i.id, name: i.name })),
  vendors: [...new Set([...products.map((p) => p.vendor), ...chain.jobCosts.pos.map((p) => p.vendor)])].sort((a, b) => a.localeCompare(b)),
  supplies: supplies.map((x) => ({ id: x.id, name: x.name, unitCost: x.unitCost, uom: x.uom })),
  materials: wo.materials.map((m) => ({ name: m.item, quantity: m.quantity, companyCost: m.companyCost, retailPrice: m.retailPrice })),
  labors: wo.labors.map((l) => ({ name: l.name, quantity: l.quantity, companyCost: l.companyCost, retailPrice: l.retailPrice })),
  invoice: {
    number: inv.number, subtotal: inv.subtotal, tax: inv.tax, total: inv.total, status: inv.status,
    payments: inv.payments.map((p) => ({ amount: p.amount, method: p.method, date: p.date })),
  },
  pos: chain.jobCosts.pos.map((p) => ({
    id: p.id, number: p.number, poNumber: p.poNumber, productName: p.productName, style: p.style, color: '',
    vendor: p.vendor, uom: p.uom, qty: p.qty, cost: p.cost, totalCost: p.totalCost, freight: p.freight, status: p.status, orderDate: p.orderDate,
  })),
  // Nothing recorded against WO-5981 yet (chain.jobCosts.beforePayout: no costs).
  costs: [],
  register: { costNumbers, checkNumbers: [...datasetChecks, ...chain.jobCosts.checksOnFile], paymentNumbers: [] },
  icons: {
    printer: appIcon('M6 9V3h12v6M4 9h16a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-3v-3H6v3H3a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2zM6 14h12v7H6z'),
    caret: appIcon('M10 7 14 12l-4 5z', true),
    dotOutline: appIcon('M8 12a4 4 0 1 0 8 0 4 4 0 0 0-8 0z'),
  },
};

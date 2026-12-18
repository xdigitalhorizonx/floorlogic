/**
 * "Run the install" module data — WO-5981 exactly as the `chain` story in src/data/sample-data.ts
 * made it (QT-5981 approved and converted on demo today, Thu Dec 17 2026), plus the few things the
 * app's work-order page shows that the story keeps elsewhere: the shop block, the rep and installer
 * lists, the job tasks the conversion fires, and the line icons the site's icon set lacks.
 * Every number and date comes from `chain` (built by src/lib/logic); nothing is typed in here.
 */
import { chain, installers, reps, shop } from '../sample-data';
import { docNumberSuffix } from '../../lib/logic';
import { addDays } from '../../lib/logic/dates';
import type { WomData } from '../../lib/logic/wo-module';

const wo = chain.workOrder;
const inv = chain.invoice;
type ChainPay = (typeof inv.payments)[number];
// The card deposit Chuck paid on the live link (the balance is the visitor's to take: Take Payment).
const deposit = inv.payments.find((p): p is Extract<ChainPay, { cardBrand: string }> => 'cardBrand' in p)!;
const payout = chain.jobCosts.entries[0]!;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]!.toUpperCase()).slice(0, 2).join('');
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);

/**
 * The app's default task templates that fire when a quote with materials is approved
 * (`DEFAULT_TASK_TEMPLATES`: trigger quote-approved / quote-approved-with-materials), in the
 * app's list order; each is due its `defaultDueDays` after approval at 11:59 PM and is titled
 * "<name> — <WO> — <customer>".
 */
const TASK_TEMPLATES: ReadonlyArray<{ name: string; days: number }> = [
  { name: 'Order Materials', days: 3 },
  { name: 'Schedule Job', days: 5 },
  { name: 'Create Work Order', days: 5 },
  { name: 'Confirm Measurements', days: 2 },
];

/** Line icons from the app's icons.js (Landmark Icon Set v1) that app-icons.ts does not carry. */
const svg = (inner: string, paint: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="1em" height="1em"${paint} class="lf-icon" aria-hidden="true" focusable="false">${inner}</svg>`;
const STROKE = ' fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"';
const ICONS: WomData['icons'] = {
  play: svg('<path d="M7 4v16l13-8z"/>', ' fill="currentColor" stroke="none"'),
  caret: svg('<path d="M10 7 14 12l-4 5z"/>', ' fill="currentColor" stroke="none"'),
  printer: svg('<path d="M6 9V3h12v6M4 9h16a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-3v-3H6v3H3a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2zM6 14h12v7H6z"/>', STROKE),
  // The header's settings gear (renderJobDetail, inline SVG, 1.6 stroke).
  gear: '<svg class="gear" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><circle cx="12" cy="12" r="3"/></svg>',
  // The header's Undo / Redo arrows (16px, 2 stroke).
  undo: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  redo: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>',
};

export const workOrderData: WomData = {
  wo: wo.number,
  jobId: wo.id,
  quote: chain.numbers.quote,
  customer: { name: chain.lead.name, initials: initials(chain.lead.name), phone: chain.lead.phone, email: chain.lead.email },
  site: { ...chain.site },
  property: { ...chain.property },
  docName: wo.docName,
  shop: { name: shop.name, address: shop.address, city: shop.city, phone: shop.phone, website: shop.website, license: shop.license },
  rep: { id: chain.rep.id, name: chain.rep.name },
  reps: reps.map((r) => ({ id: r.id, name: r.name })).sort(byName),
  installers: installers.filter((p) => p.trade === 'Installer').map((p) => ({ id: p.id, name: p.name, trade: p.trade })).sort(byName),
  storyInstaller: chain.installer.id,
  issued: wo.createdAt,
  jobNotes: wo.jobNotes,
  materials: wo.materials.map((m) => ({
    item: m.item, style: m.style, matNum: m.matNum, vendor: chain.product.matNum === m.matNum ? chain.product.vendor : '', category: m.category,
    quantity: m.quantity, companyCost: m.companyCost, retailPrice: m.retailPrice, coverageUOM: m.coverageUOM, purchaseUOM: m.purchaseUOM,
    coveragePerUOM: m.coveragePerUOM, areas: m.areas ?? '',
  })),
  labors: wo.labors.map((l) => ({ name: l.name, description: l.description, uom: l.uom, quantity: l.quantity, companyCost: l.companyCost, retailPrice: l.retailPrice, areas: l.areas ?? '' })),
  costTotals: { ...wo.costTotals },
  invoice: {
    number: inv.number,
    total: inv.total,
    screenTotal: inv.screenTotal,
    subtotal: inv.subtotal,
    tax: inv.tax,
    taxRate: inv.taxRate,
    paymentTerms: inv.paymentTerms,
    downPaymentPct: inv.downPaymentPct,
    createdAt: inv.createdAt,
    deposit: { amount: deposit.amount, method: deposit.method!, date: deposit.date!, cardBrand: deposit.cardBrand, cardLast4: deposit.cardLast4, note: deposit.note },
  },
  payout: { amount: chain.jobCosts.laborOwed, method: payout.method, checkNumber: payout.checkNumber },
  stockItem: chain.stockItem(),
  // Finish numbers the PO after the last one in the system (the story's PO is the next one).
  poCounter: docNumberSuffix(chain.numbers.po) - 1,
  dates: { ...chain.dates },
  tasks: TASK_TEMPLATES.map((t) => ({ title: `${t.name} — ${wo.number} — ${chain.lead.name}`, due: addDays(chain.dates.approved, t.days) })),
  taskFor: chain.rep.name,
  jobTaxRate: null,
  icons: ICONS,
  start: wo.history[0]!.status,
};

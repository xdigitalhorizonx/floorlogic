/**
 * "Get paid" module data — IN-5981 exactly as src/data/sample-data.ts made it (`chain.invoice`:
 * Chuck Miller's QT-5981, approved and converted on DEMO_TODAY). The module opens on the invoice
 * right after the convert, nothing paid; the visitor takes the deposit and the balance.
 *
 * Everything is read off `chain`, `shop` and `reps` — no hand-typed money or dates. The bundle
 * rows keep the quote's order (`_order`); money never counts a bundle header. Money follows the
 * fixed app (src/lib/logic/money-rules.ts, provisional): one switch per rule.
 */
import { chain, reps, shop } from '../sample-data';
import { DEFAULT_PAYMENT_TERMS, addDays, laborBillQty, materialLineTotal, num, statusBarTime, withoutBundleRows } from '../../lib/logic';
import type { IvmBundle, IvmData, IvmLine, IvmTerm } from '../../lib/logic/invoice-module';

const inv = chain.invoice;
const lead = chain.lead;
const stock = chain.stockItem();

/** "Chuck Miller" → "CM" (the header avatar). */
const initials = (name: string): string => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');

type Row = (typeof inv.rows.materials)[number] | (typeof inv.rows.labors)[number];
const ordered = [...inv.rows.materials, ...inv.rows.labors].sort((a, b) => a._order - b._order) as Row[];
const bundles: IvmBundle[] = ordered.filter((r) => r.isBundle).map((h) => {
  const name = 'item' in h ? h.item : h.name;
  const lines: IvmLine[] = [];
  for (const r of withoutBundleRows(ordered)) {
    if (r.bundleId !== h.bundleId) continue;
    if ('item' in r) {
      lines.push({
        kind: 'mat', name: r.item, desc: r.style, qty: num(r.quantity), uom: r.coverageUOM || r.purchaseUOM, rate: num(r.retailPrice),
        cost: num(r.companyCost), amount: materialLineTotal(r), available: r.matNum === stock.matNum ? `Available: ${stock.available} ${stock.uom}` : undefined,
      });
    } else {
      // money-rules.ts `laborZeroQty`: the quantity a labor line bills (and costs) at.
      const qty = laborBillQty(r.quantity);
      lines.push({ kind: 'lab', name: r.name, desc: r.description, qty, uom: r.uom, rate: num(r.retailPrice), cost: num(r.companyCost), amount: qty * num(r.retailPrice) });
    }
  }
  return { name, areas: h.areas ?? '', lines };
});
const all = bundles.flatMap((b) => b.lines);
const sum = (k: 'mat' | 'lab', f: (l: IvmLine) => number) => all.filter((l) => l.kind === k).reduce((a, l) => a + f(l), 0);

/**
 * The invoice's Terms & Conditions checklist — the app's defaults (`getDefaultInvoiceTerms`,
 * 355eda6): the first three on, Disputes and Collection off.
 */
const tcs: IvmTerm[] = [
  { id: 'it-payment', title: 'Payment Terms', defaultOn: true, body: 'Payment is due per the terms stated above. We accept check, credit card, and ACH transfer. Please reference the invoice number on all payments.' },
  { id: 'it-late', title: 'Late Payment', defaultOn: true, body: 'Invoices unpaid past the due date may be subject to a late fee of 1.5% per month (18% APR) on the outstanding balance.' },
  { id: 'it-warranty', title: 'Warranty', defaultOn: true, body: 'Workmanship is warranted for one (1) year from the date of completion. Manufacturer warranties on materials are passed through to the customer and are subject to the terms set by the manufacturer.' },
  { id: 'it-disputes', title: 'Disputes', defaultOn: false, body: 'Any dispute regarding this invoice must be submitted in writing within 10 business days of the invoice date. Payment of undisputed portions is still due per the original terms.' },
  { id: 'it-collection', title: 'Collection', defaultOn: false, body: 'Accounts referred for collection are subject to reasonable collection costs and attorney fees in addition to the outstanding balance.' },
];

const deposit = inv.payments[0]! as (typeof inv.payments)[0] & { cardBrand: string; cardLast4: string };
const balance = inv.payments[1]! as (typeof inv.payments)[1] & { checkNumber: string };
const rep = reps.find((r) => r.id === inv.salesRepId)!;

export const invoiceData: IvmData = {
  id: inv.id,
  number: inv.number,
  customer: lead.name,
  initials: initials(lead.name),
  phone: lead.phone,
  email: lead.email,
  address: lead.address,
  site: { label: chain.site.label, contact: chain.site.contact, address: chain.site.address, address2: chain.site.address2 },
  docName: inv.docName,
  rep: inv.salesRepId,
  rep2: '',
  // The rep selects list the shop's reps by name, as the app's dropdown does.
  reps: [...reps].sort((a, b) => a.name.localeCompare(b.name)).map((r) => ({ id: r.id, name: r.name, email: r.email })),
  shop: { name: shop.name, address: shop.address, city: shop.city, phone: shop.phone, email: shop.email, website: shop.website, license: shop.license },
  createdAt: inv.createdAt,
  dueDate: inv.dueDate,
  materials: sum('mat', (l) => l.amount),
  labor: sum('lab', (l) => l.amount),
  materialsCost: sum('mat', (l) => l.qty * l.cost),
  laborCost: sum('lab', (l) => l.qty * l.cost),
  taxRate: inv.taxRate,
  taxCounty: inv.taxCounty,
  total: inv.total,
  storedTotal: inv.raw.total,
  recomputedTotal: inv.recomputedTotal,
  terms: inv.paymentTerms,
  pct: inv.downPaymentPct,
  // Exactly the app's six System List defaults (systemPaymentTerms) — nothing added.
  termsOptions: [...DEFAULT_PAYMENT_TERMS],
  sectionTitle: inv.sectionTitle,
  bundles,
  jobNotes: inv.jobNotes,
  tcs,
  // The task the convert makes ("Follow Up on Payment", due 30 days out, for the rep).
  task: { title: `Follow Up on Payment — ${inv.number} — ${lead.name}`, due: addDays(inv.createdAt, 30), owner: rep.name },
  card: { method: deposit.method!, brand: deposit.cardBrand, last4: deposit.cardLast4 },
  days: { deposit: chain.days.deposit, final: chain.days.markedFinal, balance: chain.days.balance },
  checkNumber: balance.checkNumber,
};

/** Chuck's phone's status bar: the story's phone clock on Dec 17, after the 12:05 PM conversion (`chain.times`). */
export const IVM_PHONE_TIME = statusBarTime(chain.times.phoneClock);

/** The app's own line icons the shared set lacks (index.html at 355eda6: header gear, Undo, Redo). */
export const IVM_SVG = {
  gear: '<svg class="ivm-gear" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"></path><circle cx="12" cy="12" r="3"></circle></svg>',
  undo: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 14 4 9l5-5"></path><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"></path></svg>',
  /** The Bill To box's "Change" button (the app's refresh line icon). */
  refresh: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="lf-icon" aria-hidden="true" focusable="false"><path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"/></svg>',
  /** Pinyon's lockup (the shop's logo on the paper and the live invoice), 150 × 40. */
  logo: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 40" role="img" aria-label="Pinyon Flooring Co." focusable="false"><rect x="18.2" y="25" width="3.6" height="9" rx="1.4" fill="#7a5a3a"/><path d="M20 3.5c5.4 4.8 10.2 9.6 10.2 15.3 0 4-2.9 6.7-6.6 6.7h-7.2c-3.7 0-6.6-2.7-6.6-6.7C9.8 13.1 14.6 8.3 20 3.5z" fill="#3f6b4f"/><path d="M20 12.2c3.9 3.4 7 6.6 7 10.3 0 2.6-1.9 4.3-4.3 4.3h-5.4c-2.4 0-4.3-1.7-4.3-4.3 0-3.7 3.1-6.9 7-10.3z" fill="#5a8a68"/><path d="M5 36.5h30" stroke="#c4a87c" stroke-width="2.2" stroke-linecap="round"/><text x="44" y="22" font-family="Georgia, \'Times New Roman\', serif" font-weight="800" font-size="21" fill="#24382c">Pinyon</text><text x="45" y="34" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="8.5" letter-spacing="1.36" fill="#6b5a44">FLOORING CO.</text></svg>',
  redo: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m15 14 5-5-5-5"></path><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"></path></svg>',
} as const;

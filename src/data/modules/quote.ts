/**
 * "Quote a job" module data — QT-5981, the quote the owner wrote in the app for this section
 * (2026-12-17): lead LD-101 Chuck Miller, one "Materials & Labor" section holding two bundles.
 * Every line, price, cost, date and setting below is copied from the app's own record of that
 * quote; the customer and the costs are made up (owner). Two things are swapped for the public
 * site, each on purpose:
 *   - the e-mail (the quote's address may belong to a real stranger) → a `.test` address;
 *   - the shop on the paper and the customer page → the site's fictional Pinyon Flooring Co.
 * The 9 quote terms are the shop's System Lists entries, in the app's words, with the shop's name
 * swapped for Pinyon's. Terms 1–6 are whole in the builder's 140-character preview. The full text
 * of 7–9 is in no file we can read (not the app's code, the site's history or the screenshots), so
 * they stop where the app's preview stops — at the last whole word, with "…" — nothing is added.
 */
import type { QmSeed } from '../../islands/quote-demo';
import { shop, chain, CHAIN_ADDRESS, CHAIN_REP, DEMO_TODAY } from '../sample-data';
import { shopTimeMs } from '../../lib/logic';

/** `_custInitials`: the first letters of the first and last words (the other modules use it too). */
export function initialsOf(name: string): string {
  const w = name.trim().split(/\s+/);
  return w.length === 1 ? w[0]!.slice(0, 2).toUpperCase() : (w[0]![0]! + w[w.length - 1]![0]!).toUpperCase();
}

/*
 * The facts the owner may still change live once, in sample-data.ts (the chain every module reads):
 * the street (CHAIN_ADDRESS), the rep (CHAIN_REP), the demo's "today" (DEMO_TODAY, the day Chuck
 * approves and the office converts) and the story's clock (chain.times). The names below only
 * re-export them for this module and its tests; the quote number is the chain's, and WO-5981 and
 * IN-5981 follow from its digits (the app's rule, approveQuote at 355eda6).
 */
export const QT5981_STREET = CHAIN_ADDRESS.split(',')[0]!;
export const QT5981_REP = CHAIN_REP.name;
export const QT5981_NUMBER = chain.quote.number;
export const QT5981_TODAY = DEMO_TODAY;
const SITE_ADDRESS = CHAIN_ADDRESS;

const BUNDLE_COLS = { qty: true, desc: true, price: true, total: true, footer: false } as const;

export const quoteSeed: QmSeed = {
  quote: {
    number: QT5981_NUMBER,
    createdAt: DEMO_TODAY,
    expirationDate: chain.quote.expirationDate,
    taxRate: 0.076,
    taxCounty: 'Carson City County',
    taxExempt: false,
    paymentTerms: '50% Deposit / 50% on Completion',
    downPaymentPct: 50,
    siteAddressTitle: chain.site.label,
    siteAddress: SITE_ADDRESS,
    siteAddress2: '',
    siteContact: chain.site.contact,
    docName: SITE_ADDRESS,
    jobNotes: 'Customer to move furniture prior to installation.',
    salesRep: QT5981_REP,
    salesRepEmail: '',
    salesRep2: '',
    versionsCount: 3,
    showBreakdown: false,
    enabledTerms: [],
    section: { title: 'Materials & Labor', cols: { desc: true, qty: true, price: true, total: true }, hideSecTotals: false },
    // The app's flat lists, in the app's own order (`_order` sorts the rows). Bundle heading rows
    // (`isBundle`) live in materials even for the labor bundle and carry no money.
    materials: [
      { item: 'Great Basin', style: 'Sand Mountain', matNum: 'MAT-0008', category: 'LVP', bundleId: 'bndl-materials', _order: 5,
        quantity: 334, retailPrice: 3.69, companyCost: 1.21, coverageUOM: 'SqFt', purchaseUOM: 'Carton', coveragePerUOM: 33.4 },
      { item: 'Materials', isBundle: true, bundleId: 'bndl-materials', areas: 'living room & bathroom', bundleCols: { ...BUNDLE_COLS }, description: '', _order: 4,
        quantity: 0, retailPrice: 0, companyCost: 0 },
      { item: 'Labor', isBundle: true, bundleId: 'bndl-labor', areas: 'living room & bathroom', bundleCols: { ...BUNDLE_COLS }, description: '', _order: 6,
        quantity: 0, retailPrice: 0, companyCost: 0 },
    ],
    labors: [
      { name: 'LVP installation', uom: 'SqFt', bundleId: 'bndl-labor', _order: 7, quantity: 320, retailPrice: 3.69, companyCost: 1.5 },
      { name: 'Remove and reinstall toilet', uom: 'Each', bundleId: 'bndl-labor', _order: 8, quantity: 1, retailPrice: 75, companyCost: 50 },
      { name: 'Tear out and dump floating floor', uom: 'SqFt', bundleId: 'bndl-labor', _order: 9, quantity: 320, retailPrice: 1, companyCost: 0.5 },
    ],
  },
  lead: {
    id: chain.lead.id, number: chain.lead.number, name: chain.lead.name, initials: initialsOf(chain.lead.name), type: chain.lead.type,
    phone: chain.lead.phone, email: chain.lead.email, address: SITE_ADDRESS, city: 'Carson City, NV',
  },
  // The site's fictional shop (sample-data.ts) on the paper and the customer page.
  shop: { name: shop.name, address: shop.address, city: shop.city, phone: shop.phone, email: shop.email, website: shop.website, license: shop.license },
  // Stock on hand for the quote's catalog item: the builder prints "Available: 0 Carton".
  stock: { 'MAT-0008': { available: 0, uom: 'Carton' } },
  // The app's unit list (data.systemCostUOMs default) for the Qty / UOM selects.
  uoms: ['Roll', 'Each', 'Box', 'Carton', 'Bag', 'Tube', 'SqYd', 'SqFt', 'Linear Ft'],
  terms: [
    { id: 't1', title: 'Floor Prep', body: '<p>Any additional floor prep will be billed at an hourly rate of $125 per man hour plus materials.</p>' },
    { id: 't2', title: 'No Furniture Moving', body: '<p>No furniture moving by us included.</p>' },
    { id: 't3', title: 'No Tear Out/Dump of Glued Down Carpet or Underlayment', body: '<p>No tear out or dump of any glued down carpet or underlayment by us included.</p>' },
    { id: 't4', title: 'No Subfloor Repairs', body: '<p>No subfloor repairs by us included in bid.</p>' },
    { id: 't5', title: 'No Moving or Replacement of Any Fixtures or Appliances', body: '<p>No removal, moving, or replacement of any fixtures appliances, or equipment by us included.</p>' },
    { id: 't6', title: 'Floors to be Ready to Go', body: '<p>All floors to be clean, dry, scraped, swept, level, and ready to go.</p>' },
    // 7–9: the app's preview text only (see the note at the top).
    { id: 't7', title: 'Contract Agreement', defaultOn: true, body: '<p>This Proposal constitutes the entire agreement. Pinyon Flooring Co. is not bound by any oral expression or representation made prior to, or …</p>' },
    { id: 't8', title: 'Receipt terms', body: '<p>Refund &amp; Return Policy</p><p>This Refund &amp; Return Policy is incorporated into and made part of the Agreement between Pinyon Flooring Co. and the …</p>' },
    { id: 't9', title: 'Customer Supplied Materials - No Warranty', body: '<p>“Customer-Supplied Materials” means any flooring, underlayment, adhesive, trim, transition, fastener, or other product furnished by Customer…</p>' },
  ],
  // The customer approves the day the quote is issued; the office converts it the same day, at the
  // story's time (chain.times.converted, 12:05 PM shop time).
  approveDay: DEMO_TODAY,
  nowMs: shopTimeMs(chain.times.converted),
};

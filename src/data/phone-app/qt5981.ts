// Chuck Miller's quote QT-5981, as the phone app on the home page holds it on demo today
// (Thursday, December 17, 2026): the customer approved it on their phone and the office
// converted it that day, so LD-101 is now a customer and WO-5981 / IN-5981 exist.
//
// Every fact comes from the shared QT-5981 chain in src/data/sample-data.ts (CHAIN_ADDRESS,
// CHAIN_REP, the quote's rows, terms and tax, and the story clock chain.days / chain.times),
// so the phone, the quote module and the desk modules can never disagree. What is here is only
// how the app stores those facts (its field names, its bundle columns, the labor ids the real
// quote carries). Every money figure, the work-order and invoice numbers and the customer the
// lead becomes are derived in world.ts through src/lib/logic, never typed.
import { chain, CHAIN_ADDRESS, CHAIN_REP, type ChainLaborRow, type ChainMaterialRow } from '../sample-data';

const SHOP_TZ = 'America/Los_Angeles';
const SHOP_HM = new Intl.DateTimeFormat('en-US', { timeZone: SHOP_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** A shop wall-clock time ("2026-12-17T11:40", Carson City) as an ISO instant with its offset. */
export function shopTime(wall: string): string {
  for (const off of ['-08:00', '-07:00']) {
    const iso = wall + ':00' + off;
    if (SHOP_HM.format(Date.parse(iso)) === wall.slice(11, 16)) return iso;
  }
  return wall + ':00-08:00';
}

/** The job site, exactly as on the quote. */
export const QT5981_ADDRESS = CHAIN_ADDRESS;

/** The quote's rep, exactly as on the quote; a sample rep of Pinyon's like Dale and Marisol. */
export const QT5981_REP = CHAIN_REP;

/** LD-101 as it stood before the approval converted it. */
export const QT5981_LEAD = {
  ...chain.lead,
  city: CHAIN_ADDRESS.split(', ')[1] ?? '',
  source: '',
  createdAt: chain.quote.createdAt,
};

/** The story's first day on the shop's clock (chain.times): sent, opened twice on Chuck's phone
 *  (11:32, then again at 11:40, when he approved it), converted; the phone reads 12:23 PM. */
export const QT5981_MOMENTS = {
  createdAt: chain.quote.createdAt + 'T00:00:00+00:00',
  sentAt: shopTime(chain.times.sent),
  viewedAt: shopTime(chain.times.viewed),
  reviewedAt: shopTime(chain.times.approved),
  approvedAt: shopTime(chain.times.approved),
  /** The office converts it the same day: the work order and invoice are dated that day. */
  convertedOn: chain.dates.approved,
  phoneClock: shopTime(chain.times.phoneClock),
};

/** The labor ids the real quote's lines carry, in line order. */
const LABOR_IDS: Readonly<Record<number, string>> = { 7: 'lab1777150865402', 8: 'lab1779089542393', 9: 'lab1783542685858' };
/** The columns a bundle shows on the quote (the real quote's). */
const BUNDLE_COLS = { qty: true, desc: true, price: true, total: true, footer: false } as const;

/** The quote's materials and bundle headers as the app stores them (totals derived). */
export const QT5981_MATERIALS = chain.quote.rows.materials.map((m: ChainMaterialRow) => m.isBundle
  ? {
    item: m.item, areas: m.areas ?? '', color: '', style: '', _order: m._order, matNum: '', _section: 0, bundleId: m.bundleId, isBundle: true,
    poNumber: '', quantity: 0, _descLine: '- ' + m.item, bundleCols: { ...BUNDLE_COLS }, companyCost: 0, description: '', productName: m.item,
    purchaseUOM: '', retailPrice: 0, coveragePerUOM: 0,
  }
  : {
    item: m.item, color: '', style: m.style, _order: m._order, matNum: m.matNum, _section: 0, bundleId: m.bundleId, category: m.category,
    poNumber: '', quantity: m.quantity, _descLine: '- ' + m.item + (m.style ? ' | ' + m.style : ''), rollWidth: '', rollLength: '',
    companyCost: m.companyCost, coverageUOM: m.coverageUOM, purchaseUOM: m.purchaseUOM, retailPrice: m.retailPrice,
    coveragePerUOM: m.coveragePerUOM, customPriceApplied: false,
  });

export const QT5981_LABORS = chain.quote.rows.labors.map((l: ChainLaborRow) => ({
  uom: l.uom, name: l.name, _order: l._order, hidden: false, laborId: LABOR_IDS[l._order] ?? '', _section: 0, bundleId: l.bundleId,
  quantity: l.quantity, _descLine: '- ' + l.name, companyCost: l.companyCost, description: l.description, retailPrice: l.retailPrice,
}));

/** The quote's own fields (everything but money, which world.ts derives). */
export const QT5981_QUOTE = {
  id: chain.quote.id,
  number: chain.quote.number,
  projectType: chain.quote.projectType,
  siteAddressTitle: chain.site.label,
  siteAddress: chain.site.address,
  siteAddress2: chain.site.address2,
  siteContact: chain.site.contact,
  jobDescription: chain.quote.jobNotes,
  materialsDescription: '',
  laborDescription: '',
  docName: chain.quote.docName,
  paymentTerms: chain.quote.paymentTerms,
  taxRate: chain.quote.taxRate,
  taxCounty: chain.quote.taxCounty,
  taxExempt: chain.quote.taxExempt,
  taxExemptNumber: '',
  downPaymentPct: chain.quote.downPaymentPct,
  enabledTerms: [] as string[],
  rooms: [] as string[],
  showBreakdown: false,
  selectedOptions: null,
  editUnlocked: false,
  expirationDate: chain.quote.expirationDate,
  lineItemsHeader: chain.quote.sectionTitle,
  sections: [{ cols: { qty: true, desc: true, price: true, total: true }, title: chain.quote.sectionTitle }],
  salesRep2: '',
  salesRepEmail2: '',
};

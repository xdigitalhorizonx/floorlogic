// Chuck Miller's quote QT-5981, as the phone app on the home page holds it on demo today
// (Thursday, December 17, 2026): the customer approved it on their phone and the office
// converted it that day, so LD-101 is now a customer and WO-5981 / IN-5981 exist.
//
// Facts come from the QT-5981 story (the owner's real quote, field for field) — the address
// and the rep stay EXACTLY as on the quote (owner, 2026-12-17). Every money figure, the
// work-order and invoice numbers and the customer the lead becomes are derived in world.ts
// through src/lib/logic (the app's own rules), never typed here.
//
// When the shared QT-5981 chain lands in src/data/sample-data.ts, point world.ts at it and
// delete this file; everything else reads the chain through world.ts.

/** The job site, exactly as on the quote. */
export const QT5981_ADDRESS = '2085 East William Street, Carson City, Nevada 89701';

/** The quote's rep, exactly as on the quote; a sample rep of Pinyon's like Dale and Marisol. */
export const QT5981_REP = {
  id: 'ct-rep-3',
  name: 'Jeff Bozos',
  initials: 'JB',
  email: 'jeff@pinyon.test',
  /** Sample value: the same 8 % the other sample reps have. */
  commissionRate: 8,
} as const;

/** LD-101 as it stood before the approval converted it. */
export const QT5981_LEAD = {
  id: 'ld-101',
  number: 'LD-101',
  name: 'Chuck Miller',
  phone: '(775) 123-1234',
  /** Shown instead of the customer's real address. */
  email: 'chuckmiller@example.test',
  type: 'Retail',
  city: 'Carson City',
  source: '',
  address: QT5981_ADDRESS,
  createdAt: '2026-12-17',
} as const;

/**
 * Times of day are not on the quote; the dates are (issued and approved 12/17/2026).
 * Sample values, listed in the hand-off report.
 */
export const QT5981_MOMENTS = {
  createdAt: '2026-12-17T00:00:00+00:00',
  sentAt: '2026-12-17T09:05:00-08:00',
  viewedAt: '2026-12-17T11:32:00-08:00',
  approvedAt: '2026-12-17T11:40:00-08:00',
  /** The office converts it the same day: the work order and invoice are dated today. */
  convertedOn: '2026-12-17',
} as const;

/** One material, two bundles and three labor lines, as the quote stores them (totals derived). */
export const QT5981_MATERIALS = [
  { item: 'Great Basin', color: '', style: 'Sand Mountain', _order: 5, matNum: 'MAT-0008', _section: 0, bundleId: 'bndl-materials', category: 'LVP', poNumber: '', quantity: 334, _descLine: '- Great Basin | Sand Mountain', rollWidth: '', rollLength: '', companyCost: 1.21, coverageUOM: 'SqFt', purchaseUOM: 'Carton', retailPrice: 3.69, coveragePerUOM: 33.4, customPriceApplied: false },
  { item: 'Materials', areas: 'living room & bathroom', color: '', style: '', _order: 4, matNum: '', _section: 0, bundleId: 'bndl-materials', isBundle: true, poNumber: '', quantity: 0, _descLine: '- Materials', bundleCols: { qty: true, desc: true, price: true, total: true, footer: false }, companyCost: 0, description: '', productName: 'Materials', purchaseUOM: '', retailPrice: 0, coveragePerUOM: 0 },
  { item: 'Labor', areas: 'living room & bathroom', color: '', style: '', _order: 6, matNum: '', _section: 0, bundleId: 'bndl-labor', isBundle: true, poNumber: '', quantity: 0, _descLine: '- Labor', bundleCols: { qty: true, desc: true, price: true, total: true, footer: false }, companyCost: 0, description: '', productName: 'Labor', purchaseUOM: '', retailPrice: 0, coveragePerUOM: 0 },
] as const;

export const QT5981_LABORS = [
  { uom: 'SqFt', name: 'LVP installation', _order: 7, hidden: false, laborId: 'lab1777150865402', _section: 0, bundleId: 'bndl-labor', quantity: 320, _descLine: '- LVP installation', companyCost: 1.5, description: '', retailPrice: 3.69 },
  { uom: 'Each', name: 'Remove and reinstall toilet', _order: 8, hidden: false, laborId: 'lab1779089542393', _section: 0, bundleId: 'bndl-labor', quantity: 1, _descLine: '- Remove and reinstall toilet', companyCost: 50, description: '', retailPrice: 75 },
  { uom: 'SqFt', name: 'Tear out and dump floating floor', _order: 9, hidden: false, laborId: 'lab1783542685858', _section: 0, bundleId: 'bndl-labor', quantity: 320, _descLine: '- Tear out and dump floating floor', companyCost: 0.5, description: '', retailPrice: 1 },
] as const;

/** The quote's own fields (everything but money, which world.ts derives). */
export const QT5981_QUOTE = {
  id: 'qt-5981',
  number: 'QT-5981',
  projectType: 'Material and Labor',
  siteAddressTitle: 'Residence',
  siteAddress: QT5981_ADDRESS,
  siteAddress2: '',
  siteContact: 'Chuck Miller',
  /** The quote stores rich text ("…installation.&nbsp;"); the story's words, without the HTML space. */
  jobDescription: 'Customer to move furniture prior to installation.',
  materialsDescription: '',
  laborDescription: '',
  docName: QT5981_ADDRESS,
  paymentTerms: '50% Deposit / 50% on Completion',
  taxRate: 0.076,
  taxCounty: 'Carson City County',
  taxExempt: false,
  taxExemptNumber: '',
  downPaymentPct: 50,
  enabledTerms: [] as string[],
  rooms: [] as string[],
  showBreakdown: false,
  selectedOptions: null,
  editUnlocked: false,
  expirationDate: '2027-01-16',
  lineItemsHeader: 'Materials & Labor',
  sections: [{ cols: { qty: true, desc: true, price: true, total: true }, title: 'Materials & Labor' }],
  salesRep2: '',
  salesRepEmail2: '',
} as const;

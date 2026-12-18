// The shop the phone on the home page shows: Pinyon Flooring Co. on demo today, signed in as
// Dale Whitaker. Build-time only — the page ships the rendered HTML, never this data.
//
// - The working shop: world-rows.json (written by `node tools/phone-world.mjs` from the film
//   harness's rows, tools/export-fixture.mjs), mapped to the app's record shape the way the app
//   reads its database (`_fromApi`: snake_case → camelCase, plus the app's few renamed columns).
// - Chuck Miller's QT-5981 (qt5981.ts), approved by the customer and converted today. The work
//   order, the invoice, every money figure and the customer the lead becomes come from
//   src/lib/logic — the app's own rules (approveQuote, which also converts the lead through
//   convertLeadOnQuoteApproval; computeQuoteTotals).
import rows from './world-rows.json';
import { DEMO_TODAY, thread } from '../sample-data';
import {
  approveQuote,
  computeQuoteTotals,
  laborLineCost,
  laborLineTotal,
  materialLineCost,
  materialLineTotal,
  round2,
  type QuoteSection,
} from '../../lib/logic';
import {
  QT5981_ADDRESS,
  QT5981_LABORS,
  QT5981_LEAD,
  QT5981_MATERIALS,
  QT5981_MOMENTS,
  QT5981_QUOTE,
  QT5981_REP,
} from './qt5981';

/**
 * An app record. The app keeps its records as plain JavaScript objects with many optional
 * fields; the phone's screens are a port of that JavaScript and read them the same way.
 */
export type Row = Record<string, any>;

export interface PhoneData {
  leads: Row[];
  customers: Row[];
  quotes: Row[];
  jobs: Row[];
  invoices: Row[];
  contractors: Row[];
  profiles: Row[];
  tasks: Row[];
  calendarEvents: Row[];
  inventory: Row[];
  productList: Row[];
  jobPOs: Row[];
  sampleCheckouts: Row[];
  quoteInteractions: Row[];
  settings: Row;
  preferences: Row;
}

export interface PhoneWorld {
  /** Demo today, YYYY-MM-DD. Every "Today", "in 3 days" and "2d ago" is counted from it. */
  today: string;
  /** The signed-in user (a sample rep with an admin login). */
  user: { id: string; name: string; email: string; repId: string };
  data: PhoneData;
  /** The Chuck Miller chain's record ids, for tests and for the screens that start there. */
  chain: { leadId: string; customerId: string; propertyId: string; quoteId: string; jobId: string; invoiceId: string };
}

// ------------------------------------------------------------ row mapping --
// main index.html FIELD_OVERRIDES_OUT, reversed (the app's `_fromApi`).
const RENAMED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  leads: { access_notes: 'sqFt' },
  customers: { customer_type: 'type' },
  quotes: { sales_rep_name: 'salesRep', sales_rep_name_2: 'salesRep2', sales_rep_id_2: 'salesRepId2', sales_rep_email_2: 'salesRepEmail2' },
  invoices: { sales_rep_name: 'salesRep', sales_rep_name_2: 'salesRep2', sales_rep_id_2: 'salesRepId2', sales_rep_email_2: 'salesRepEmail2' },
  jobs: { sales_rep_name: 'salesRep', sales_rep_name_2: 'salesRep2', sales_rep_id_2: 'salesRepId2', sales_rep_email_2: 'salesRepEmail2' },
  inventory: { cost_uom: 'costUOM', coverage_uom: 'coverageUOM', cut_cost_per_sqyd: 'cutCostPerSqYd', roll_cost_per_sqyd: 'rollCostPerSqYd' },
  productList: { cut_cost_per_sqyd: 'cutCostPerSqYd', roll_cost_per_sqyd: 'rollCostPerSqYd', cost_uom: 'costUOM', coverage_uom: 'coverageUOM', purchase_uom: 'purchaseUOM' },
};

const camel = (s: string): string => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

/** The app's `_fromApi`: one database row as the app holds it. */
export function fromApi(row: Row, entity: string): Row {
  const over = RENAMED[entity] || {};
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) out[over[k] || camel(k)] = v;
  return out;
}

type Tables = typeof rows.tables;
const table = (name: keyof Tables, entity: string): Row[] => (rows.tables[name] as Row[]).map((r) => fromApi(r, entity));

// ------------------------------------------------------- the QT-5981 chain --
/** The quote's lines in the shape src/lib/logic adds up (one section, bundles left out). */
function logicSections(): QuoteSection[] {
  return QT5981_QUOTE.sections.map((s, i) => ({
    title: s.title,
    kind: 'required',
    materials: QT5981_MATERIALS.filter((m) => m._section === i && !('isBundle' in m && m.isBundle)).map((m) => ({
      name: m.item,
      matNum: m.matNum,
      style: m.style,
      quantity: m.quantity,
      retailPrice: m.retailPrice,
      companyCost: m.companyCost,
      purchaseUOM: m.purchaseUOM,
      coverageUOM: 'coverageUOM' in m ? m.coverageUOM : '',
      coveragePerUOM: m.coveragePerUOM,
    })),
    labors: QT5981_LABORS.filter((l) => l._section === i).map((l) => ({
      name: l.name,
      description: l.description,
      uom: l.uom,
      quantity: l.quantity,
      retailPrice: l.retailPrice,
      companyCost: l.companyCost,
    })),
  }));
}

/** Quote lines as the app stores them: each with its line total and cost. */
function quoteMaterials(): Row[] {
  return QT5981_MATERIALS.map((m) => ({ ...m, totalPrice: materialLineTotal(m), totalCost: materialLineCost(m) }));
}
function quoteLabors(): Row[] {
  return QT5981_LABORS.map((l) => ({ ...l, totalPrice: laborLineTotal(l), totalCost: laborLineCost(l) }));
}

function applyChain(data: PhoneData): PhoneWorld['chain'] {
  const ids = { leadId: QT5981_LEAD.id, quoteId: QT5981_QUOTE.id, jobId: 'wo-5981', invoiceId: 'in-5981' };

  // The rep on the quote is one of Pinyon's sample reps (in the rows already, from the same chain).
  if (!data.contractors.some((c) => c.id === QT5981_REP.id)) data.contractors.push({ id: QT5981_REP.id, name: QT5981_REP.name, email: QT5981_REP.email, phone: '', role: 'Sales Rep', trade: '', active: true, commissionRate: QT5981_REP.commissionRate });

  const sections = logicSections();
  const totals = computeQuoteTotals({ sections, taxRate: QT5981_QUOTE.taxRate, taxExempt: QT5981_QUOTE.taxExempt });
  const approved = approveQuote(
    {
      sections,
      taxRate: QT5981_QUOTE.taxRate,
      taxExempt: QT5981_QUOTE.taxExempt,
      number: QT5981_QUOTE.number,
      paymentTerms: QT5981_QUOTE.paymentTerms,
      downPaymentPct: QT5981_QUOTE.downPaymentPct,
      salesRepId: QT5981_REP.id,
      lead: { ...QT5981_LEAD, type: 'Retail', salesRepId: QT5981_REP.id },
    },
    null,
    { job: 0, invoice: 0 },
    QT5981_MOMENTS.convertedOn,
  );

  // The lead becomes a customer with the job site as its first property (the app's
  // _convertLeadToCustomer); the lead leaves the pipeline.
  const conv = approved.convertedLead!.customer;
  const propertyId = 'pr-' + conv.id + '-1';
  data.customers.push({
    id: conv.id, type: conv.type, name: conv.name, phone: conv.phone, email: conv.email, altPhone: '', altEmail: '',
    address: QT5981_LEAD.address, source: conv.source, salesRepId: conv.salesRepId, taxExempt: false, taxExemptNumber: '',
    customerSince: conv.customerSince, contacts: [], notes: [], files: [], convertedFromLeadId: conv.convertedFromLeadId,
    properties: [{ id: propertyId, label: conv.propertyLabel, address: QT5981_ADDRESS, contactId: '', notes: '', primary: true }],
  });
  data.leads = data.leads.filter((l) => l.id !== QT5981_LEAD.id);

  const shared = {
    customerId: conv.id, contactId: '', propertyId, docName: QT5981_QUOTE.docName,
    siteAddress: QT5981_QUOTE.siteAddress, siteAddress2: QT5981_QUOTE.siteAddress2, siteAddressTitle: QT5981_QUOTE.siteAddressTitle,
    siteContact: QT5981_QUOTE.siteContact, jobDescription: QT5981_QUOTE.jobDescription,
    materialsDescription: QT5981_QUOTE.materialsDescription, laborDescription: QT5981_QUOTE.laborDescription,
    salesRep: QT5981_REP.name, salesRepEmail: QT5981_REP.email, salesRepId: QT5981_REP.id, salesRep2: '', salesRepEmail2: '', salesRepId2: '',
  };
  const materials = quoteMaterials();
  const labors = quoteLabors();
  const areasOf = (bundleId: unknown): string => String((materials.find((m) => m.isBundle && m.bundleId === bundleId) || {}).areas || '');

  data.quotes.push({
    ...QT5981_QUOTE, ...shared, leadId: null, status: 'approved', materials, labors,
    sections: QT5981_QUOTE.sections.map((s) => ({ ...s, cols: { ...s.cols } })),
    subtotal: totals.subtotal, tax: totals.tax, total: totals.total,
    notes: [], versions: [], publicToken: '', createdAt: QT5981_MOMENTS.createdAt, sentAt: QT5981_MOMENTS.sentAt, approvedAt: QT5981_MOMENTS.approvedAt,
  });
  // The work order carries the lines to install (not the bundle headers), each with its bundle's areas.
  data.jobs.push({
    ...shared, id: ids.jobId, number: approved.workOrder.number, quoteId: QT5981_QUOTE.id, status: approved.workOrder.status,
    projectType: QT5981_QUOTE.projectType, taxRate: QT5981_QUOTE.taxRate, taxCounty: QT5981_QUOTE.taxCounty,
    materials: materials.filter((m) => !m.isBundle).map(({ bundleId, ...m }) => ({ ...m, areas: areasOf(bundleId) })),
    labors: labors.map(({ bundleId, ...l }) => ({ ...l, areas: areasOf(bundleId) })),
    scheduledDate: '', crew: '', notes: [], schedule: [], payments: [], createdAt: approved.workOrder.createdAt, startedAt: null, completedAt: null, accessDetails: '',
  });
  data.invoices.push({
    ...shared, id: ids.invoiceId, number: approved.invoice.number, jobId: ids.jobId, quoteId: QT5981_QUOTE.id, status: approved.invoice.status,
    lineItems: approved.invoice.lines, lineItemsHeader: QT5981_QUOTE.lineItemsHeader, materials, labors,
    sections: QT5981_QUOTE.sections.map((s) => ({ ...s, cols: { ...s.cols } })),
    // The app stores the invoice total unrounded (subtotal + tax); deposits are figured from it.
    subtotal: approved.invoice.subtotal, tax: approved.invoice.tax, total: approved.invoice.raw.total,
    payments: [], createdAt: approved.invoice.createdAt, dueDate: approved.invoice.dueDate,
    paymentTerms: approved.invoice.paymentTerms, projectType: QT5981_QUOTE.projectType, taxRate: approved.invoice.taxRate,
    taxCounty: QT5981_QUOTE.taxCounty, taxExempt: false, taxExemptNumber: '', downPaymentPct: approved.invoice.downPaymentPct, notes: [],
  });
  // The customer opened the live quote on their phone, opened it again later and approved it there.
  data.quoteInteractions.push(
    { id: 'qint-qt-5981-view', quoteId: QT5981_QUOTE.id, kind: 'view', userAgent: 'Mobile Safari', createdAt: QT5981_MOMENTS.viewedAt },
    { id: 'qint-qt-5981-view-2', quoteId: QT5981_QUOTE.id, kind: 'view', userAgent: 'Mobile Safari', createdAt: QT5981_MOMENTS.reviewedAt },
    { id: 'qint-qt-5981-approved', quoteId: QT5981_QUOTE.id, kind: 'approved', userAgent: 'Mobile Safari', createdAt: QT5981_MOMENTS.approvedAt },
  );
  return { ...ids, customerId: conv.id, propertyId };
}

// ------------------------------------------------------ QT-330, measured --
/**
 * The film's rows hold QT-330 the moment before the floor is measured (its three floor options
 * with no quantity, for "apply job area" on camera). The phone shows the shop at midday, after
 * Marisol's site survey (912 SqFt): the floor section is the dataset's Pick One — Good / Better /
 * Best snapped to whole cartons — and the stored totals are the quote's own (default pick, the
 * optional stairs not added), as `thread.quote` has them.
 */
function measureQt330(data: PhoneData): void {
  const q = data.quotes.find((r) => r.id === thread.quote.id);
  if (!q) return;
  const floor = thread.quote.sections[0]!;
  let n = 0;
  q.materials = (q.materials as Row[]).map((m) => {
    if ((m._section || 0) !== 0) return m;
    const src = floor.materials[n++];
    if (!src || src.matNum !== m.matNum) return m;
    const qty = Number(src.quantity) || 0;
    return { ...m, quantity: src.quantity, totalPrice: round2(qty * m.retailPrice), totalCost: round2(qty * m.companyCost) };
  });
  q.sections = (q.sections as Row[]).map((s, i) => (i === 0 && floor.kind === 'pickOne' ? { ...s, multipleChoice: true, chosenRowKey: floor.chosenRowKey ?? null } : s));
  const t = thread.quote.totalsAtSend;
  q.subtotal = t.subtotal;
  q.tax = t.tax;
  q.total = t.total;
}

// ------------------------------------------------------------------ world --
function buildWorld(): PhoneWorld {
  const data: PhoneData = {
    leads: table('leads', 'leads'),
    customers: table('customers', 'customers'),
    quotes: table('quotes', 'quotes'),
    jobs: table('jobs', 'jobs'),
    invoices: table('invoices', 'invoices'),
    contractors: table('contractors', 'contractors'),
    profiles: table('profiles', 'profiles'),
    tasks: table('tasks', 'tasks'),
    calendarEvents: table('calendar_events', 'calendarEvents'),
    inventory: table('inventory_items', 'inventory'),
    productList: table('product_catalog', 'productList'),
    jobPOs: table('job_pos', 'jobPOs'),
    sampleCheckouts: table('sample_checkouts', 'sampleCheckouts'),
    quoteInteractions: table('quote_interactions', 'quoteInteractions'),
    settings: fromApi((rows.tables.app_settings as Row[])[0] || {}, 'appSettings'),
    preferences: fromApi((rows.tables.user_preferences as Row[])[0] || {}, 'userPreferences'),
  };
  measureQt330(data);
  const chain = applyChain(data);
  const rep = data.contractors.find((c) => c.userId === rows.session.id);
  return {
    today: DEMO_TODAY,
    user: { id: rows.session.id, name: rows.session.name, email: rows.session.email, repId: rep ? String(rep.id) : '' },
    data,
    chain,
  };
}

let cached: PhoneWorld | null = null;
/** The phone's world, built once per build. Callers must not change it. */
export function phoneWorld(): PhoneWorld {
  return (cached ??= buildWorld());
}

/** Rebuilt from scratch (tests). */
export function freshPhoneWorld(): PhoneWorld {
  return buildWorld();
}

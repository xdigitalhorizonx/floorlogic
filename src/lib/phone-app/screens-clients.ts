// Clients tab: Calls, Leads (+ lead page), Customers (+ customer page), and Account (avatar).
// Port of mobile.js 2f5ba24: scrCalls, scrLeads, scrLead, scrCustomers, scrCustomer, scrMore.
//
// Same markup, classes, wording and order as the app. What differs, on purpose:
// - the sample shop has no call records, so Calls is the app's "loaded, no calls" state;
// - forms and confirmations (new / edit lead, site survey, follow-up date, Mark lost, Delete)
//   are one-line toasts saying what the app does there; the Text menu is a real sheet;
// - Account has no "Google review" card (its link and wording are the real shop's);
// - search boxes filter the pre-drawn rows: each list ends with a hidden no-match state
//   (`data-q-empty`, the typed text goes in `data-q-text`); a list's own empty state carries
//   `data-q-idle` so it can step aside while a search is showing.
import {
  activeLeads, ago, avatar, callToast, data, dayNum, empty, esc, filesSection, firstName, fmtDate, go, ic,
  invPaid, isCustomerCompany, kv, leadRow, customerRow, moneyShort, myCustomers, myLeads, myQuotes,
  notesSection, PIPE, quoteRow, quoteTotal, repName, searchBox, section, segs, stage, stageChip, surveyWhen,
  toast, todayNum, whenDay, woRow, invRow, custName, type Row,
  addr1,
} from './html';
import { phoneWorld } from '../../data/phone-app/world';
import type { Screen, ScreenGroup, Screens, Sheets } from './types';

// ---------------------------------------------------------------- helpers --
const digits = (s: unknown): string => String(s || '').replace(/[^\d+]/g, '');
/** Put an attribute on the first tag of a piece of markup. */
function withAttr(html: string, attr: string): string {
  return html.replace(/^<([a-z0-9]+)/i, '<$1 ' + attr);
}
/** The list's own empty state: hidden while a search shows its matches. */
const idle = (html: string): string => withAttr(html, 'data-q-idle');
/** The app's no-search-hit state, for when nothing in the list matches what was typed. */
function noMatch(lead: string): string {
  return '<div data-q-empty hidden>' + empty('search', 'No matches', lead + ' “<span data-q-text></span>”.') + '</div>';
}
/** mobile.js actionSheet() markup (the sheet's title is the island's). */
function actionSheet(items: Array<{ icon: string; label: string; sub?: string; primary?: boolean; danger?: boolean; attrs: string }>): string {
  return '<div class="m-actions">' + items.map((it) =>
    '<button type="button" class="m-act' + (it.danger ? ' danger' : '') + (it.primary ? ' primary' : '') + '"' + it.attrs + '>' + (it.icon ? ic(it.icon) : '') +
    '<span><b>' + esc(it.label) + '</b>' + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</span></button>').join('') + '</div>';
}
const textKey = (kind: string, id: string, alt?: boolean): string => 'text/' + kind + '/' + id + (alt ? '/alt' : '');

const NEW_LEAD = toast('In the app this opens a new lead: name, phone, address and what they need.');
const NEW_CUSTOMER = toast('In the app this opens a new customer: name, phone, email and address.');
const quoteFor = (name: string): string => toast('In the app this starts a new quote for ' + name + '.');
const directions = (where: string): string => toast('In the app this opens directions to ' + where + ' in your maps app.');
const emailTo = (name: string, alt?: boolean): string => toast('In the app this starts an email to ' + name + (alt ? ' at the alternate email' : '') + '.');

/** mobile.js contactBar(): Call · Text · Email · Directions. Text opens the text menu sheet. */
function contactBar(o: { phone: unknown; email: unknown; address: unknown; entity: string; id: string; name: string }): string {
  const name = String(o.name || '').trim() || 'them';
  const on = (attrs: string, icon: string, label: string) => '<button type="button" class="m-cbtn"' + attrs + '>' + ic(icon) + '<span>' + label + '</span></button>';
  const off = (icon: string, label: string) => '<span class="m-cbtn off" aria-disabled="true">' + ic(icon) + '<span>' + label + '</span></span>';
  const where = String(o.address || '').trim();
  return '<div class="m-cbar">' +
    (digits(o.phone) ? on(callToast(name), 'phone', 'Call') : off('phone', 'Call')) +
    (o.phone ? on(' data-sheet="' + esc(textKey(o.entity, o.id)) + '"', 'message-square', 'Text') : off('message-square', 'Text')) +
    (o.email ? on(emailTo(name), 'mail', 'Email') : off('mail', 'Email')) +
    (where ? on(directions(where), 'navigation', 'Directions') : off('navigation', 'Directions')) +
    '</div>';
}
/** mobile.js altContactCard(): the second phone and email, under the contact bar. */
function altContactCard(kind: string, r: Row): string {
  let rows = '';
  if (digits(r.altPhone)) rows += '<div class="m-ct m-alt"><span class="m-ct-txt"><small>Alternate phone</small><b>' + esc(r.altPhone) + '</b></span>' +
    '<button type="button" class="m-icbtn"' + callToast(r.name, 'alternate phone') + ' aria-label="Call ' + esc(r.name) + ' on the alternate phone">' + ic('phone') + '</button>' +
    '<button type="button" class="m-icbtn" data-sheet="' + esc(textKey(kind, r.id, true)) + '" aria-label="Text ' + esc(r.name) + ' on the alternate phone">' + ic('message-square') + '</button></div>';
  if (String(r.altEmail || '').trim()) rows += '<div class="m-ct m-alt"><span class="m-ct-txt"><small>Alternate email</small><b>' + esc(r.altEmail) + '</b></span>' +
    '<button type="button" class="m-icbtn"' + emailTo(r.name, true) + ' aria-label="Email ' + esc(r.name) + ' at the alternate email">' + ic('mail') + '</button></div>';
  return rows ? '<div class="m-card m-list-plain m-alts">' + rows + '</div>' : '';
}
/** mobile.js sitesSection(): a lead's or customer's saved sites, each with its access details. */
export function sitesSection(rec: Row): string {
  const props: Row[] = ((rec && rec.properties) || []).filter(Boolean);
  return props.length ? section('Sites', '<div class="m-card m-list-plain">' + props.map((p) => {
    const a = addr1(p.address, p.address2);
    return '<div class="m-ct"><span class="m-ct-txt"><b>' + esc(p.label || 'Site') + (p.primary ? ' <em>Primary</em>' : '') + '</b><small>' + esc(a) + '</small>' +
      (p.notes ? '<small class="m-site-acc">Access: ' + esc(p.notes) + '</small>' : '') + '</span>' +
      (a ? '<button type="button" class="m-icbtn"' + directions(a) + ' aria-label="Directions">' + ic('navigation') + '</button>' : '') + '</div>';
  }).join('') + '</div>', { count: props.length }) : '';
}
/** mobile.js contactRow(): one of a lead's or customer's contacts. */
function contactRow(ct: Row): string {
  return '<div class="m-ct"><span class="m-ct-txt"><b>' + esc(ct.name || '—') + (ct.primary ? ' <em>Primary</em>' : '') + '</b><small>' + esc([ct.title, ct.phone, ct.email].filter(Boolean).join(' · ')) + '</small></span>' +
    (digits(ct.phone) ? '<button type="button" class="m-icbtn"' + callToast(ct.name) + ' aria-label="Call ' + esc(ct.name) + '">' + ic('phone') + '</button>' : '') +
    (ct.email ? '<button type="button" class="m-icbtn"' + emailTo(ct.name || 'them') + ' aria-label="Email ' + esc(ct.name) + '">' + ic('mail') + '</button>' : '') + '</div>';
}
/** mobile.js commsSection() after loadComms(): the sample shop has no calls or texts. */
function commsSection(r: Row): string {
  if (!r.phone && !r.altPhone) return '';
  return section('Calls &amp; texts', '<div class="m-card"><p class="m-sub">No calls or texts with this number yet.</p></div>');
}
/** M.textMenu: text from the shop's line (saved on the record) or from this phone. */
function textSheets(kind: string, r: Row, sheets: Sheets): void {
  const name = String(r.name || '').trim() || 'them';
  const add = (alt: boolean) => {
    const num = alt ? r.altPhone : r.phone;
    if (!num) return;
    sheets[textKey(kind, r.id, alt)] = {
      title: 'Text ' + firstName(r.name) + (alt ? ' · alternate phone' : ''),
      body: actionSheet([
        { icon: 'building-2', label: 'From the Pinyon line', sub: 'Saved to this ' + kind + "'s texts" + (alt ? ' · ' + num : ''), attrs: toast('In the app this texts ' + name + ' from the Pinyon line, and the text is saved on this ' + kind + '.') },
        { icon: 'message-square', label: 'From my phone', sub: 'Opens your Messages app' + (alt ? ' · ' + num : ''), attrs: toast('In the app this opens your Messages app to text ' + name + '.') },
      ]),
    };
  };
  add(false);
  add(true);
}

// ------------------------------------------------------------------ calls --
const CALL_FILTERS: ReadonlyArray<[string, string]> = [['all', 'All calls'], ['callback', 'To call back'], ['voicemail', 'Voicemails'], ['new', 'Not in system']];
/** The call log, as _cwModel reads it. The sample shop has no call records. */
const CALL_ROWS: Row[] = [];
function callModel() {
  return { rows: CALL_ROWS, missedOpen: 0, missedCallers: 0, vmNew: 0 };
}
/** mobile.js scrCalls() for one filter. */
function callsScreen(f: string): Screen {
  const m = callModel();
  // The two counters at the top; a tap shows them, a second tap goes back to every call.
  const tile = (key: string, filter: string, n: number, icon: string, one: string, many: string, sub: string, calm: string) => {
    const hot = n > 0, sel = f === filter;
    return '<button type="button" class="m-calls-alert ' + key + (hot ? ' on' : '') + (sel ? ' sel' : '') + '" data-seg="calls:' + (sel && filter !== 'all' ? 'all' : filter) + '" aria-pressed="' + sel + '">' +
      '<span class="m-calls-alert-top">' + ic(hot ? icon : 'circle-check') + '<b>' + n + '</b></span>' +
      '<span class="m-calls-alert-t"><strong>' + (n === 1 ? one : many) + '</strong><small>' + esc(hot ? sub : calm) + '</small></span></button>';
  };
  const alerts = '<div class="m-calls-alerts">' +
    tile('missed', 'callback', m.missedOpen, 'phone-missed', 'Missed call', 'Missed calls', m.missedCallers < m.missedOpen ? 'from ' + m.missedCallers + ' caller' + (m.missedCallers === 1 ? '' : 's') : 'not called back yet', 'Every missed call was returned') +
    tile('vm', 'voicemail', m.vmNew, 'voicemail', 'New voicemail', 'New voicemails', 'not opened yet', 'No new voicemails') + '</div>';
  // _cwFilterRows over no rows: every filter counts 0.
  const tabs = segs('calls', f, CALL_FILTERS.map(([k, label]) => ({ k, label, n: m.rows.length })));
  const none: Record<string, [string, string]> = {
    all: ['No calls yet', 'Calls to and from the business lines show up here.'],
    callback: ['All caught up', 'Nobody is waiting on a call back.'],
    voicemail: ['No voicemails', 'No voicemails yet.'],
    new: ['Everyone is on file', 'Every caller here is already in the system.'],
  };
  const list = idle(empty(f === 'callback' || f === 'voicemail' ? 'circle-check' : 'phone', none[f][0], none[f][1]));
  return {
    title: 'Calls',
    body: alerts + '<div class="m-sticky">' + searchBox('calls', 'Name, number or what it was about…') + tabs + '</div>' +
      '<div class="m-list m-calls">' + list + noMatch('No call matches') + '</div>',
    actions: '<button type="button" class="m-icbtn"' + toast('In the app this checks for new calls and voicemails.') + ' aria-label="Check for new calls">' + ic('refresh-cw') + '</button>',
    tab: 'cli',
  };
}

// ------------------------------------------------------------------ leads --
const LEAD_TABS: ReadonlyArray<[string, string]> = [['active', 'Active'], ['new', 'New'], ['site_survey_scheduled', 'Survey'], ['send_quote', 'Quote'], ['follow_up', 'Follow-up'], ['lost', 'Lost'], ['all', 'All']];
function leadTab(l: Row, k: string): boolean {
  const s = l.status === 'quote_sent' ? 'send_quote' : l.status;
  return k === 'all' || (k === 'active' ? s !== 'approved' && s !== 'lost' : s === k);
}
/** mobile.js scrLeads() + leadListHtml() for one tab. */
function leadsScreen(f: string): Screen {
  const pool = myLeads();
  const tabs = segs('leads', f, LEAD_TABS.map(([k, label]) => ({ k, label, n: pool.filter((l) => leadTab(l, k)).length })));
  const list = pool.filter((l) => leadTab(l, f)).sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || String(b.number || '').localeCompare(String(a.number || ''), 'en', { numeric: true }));
  const rows = list.length ? list.map((l) => leadRow(l)).join('')
    : idle(empty('inbox', 'No leads here', 'New leads from the website, calls and walk-ins land here.', '<button type="button" class="m-btn primary"' + NEW_LEAD + '>' + ic('user-plus') + 'Add a lead</button>'));
  return {
    title: 'Leads',
    body: '<div class="m-sticky">' + searchBox('leads', 'Name, phone, email, address…') + tabs + '</div>' +
      '<div class="m-list">' + rows + noMatch('Nothing matches') + '</div>',
    actions: '<button type="button" class="m-icbtn"' + NEW_LEAD + ' aria-label="New lead">' + ic('user-plus') + '</button>',
    tab: 'cli',
  };
}
function nextCard(icon: string, title: string, text: string, buttons: string, cls?: string): string {
  return '<div class="m-next' + (cls ? ' ' + cls : '') + '"><div class="m-next-hd">' + ic(icon) + '<div><small>Next step</small><b>' + esc(title) + '</b></div></div><p>' + text + '</p><div class="m-btnrow">' + buttons + '</div></div>';
}
/** What a tap on a step of the stage ribbon does (M.leadStage). */
function stageAttr(l: Row, s: string): string {
  const name = String(l.name || 'the lead');
  if (s === 'site_survey_scheduled') return surveyToast(l);
  if (l.status === s || (l.status === 'quote_sent' && s === 'send_quote')) return toast('In the app this is the stage ' + name + ' is in now.');
  if (s === 'new' && l.siteSurveyDate && l.status === 'site_survey_scheduled') return toast('In the app this moves ' + name + ' back to New and clears the planned survey.');
  return toast('In the app this moves ' + name + ' to ' + stage(s).label + '.');
}
const surveyToast = (l: Row): string => toast('In the app this sets the site survey for ' + l.name + ': a day and a time window.');
/** mobile.js scrLead(). */
function leadScreen(l: Row): Screen {
  const st = stage(l.status);
  const tnum = todayNum();
  const name = String(l.name || '');
  const quotes = data().quotes.filter((q) => q && q.leadId === l.id);
  // Pipeline ribbon — tap a step to move the lead there.
  const curIdx = PIPE.indexOf(l.status === 'quote_sent' ? 'send_quote' : l.status);
  let ribbon = '<div class="m-pipe" role="group" aria-label="Stage">' + PIPE.map((s, i) => {
    const cls = i < curIdx ? 'done' : i === curIdx ? 'on' : '';
    return '<button type="button" class="m-pipe-s ' + cls + ' c-' + stage(s).color + '"' + stageAttr(l, s) + (i === curIdx ? ' aria-current="step"' : '') + '><i></i><span>' + esc(stage(s).short) + '</span></button>';
  }).join('') + '</div>';
  if (l.status === 'lost' || l.status === 'approved') {
    ribbon = '<div class="m-banner c-' + st.color + '">' + ic(l.status === 'lost' ? 'circle-x' : 'circle-check') + '<span>This lead is <b>' + esc(st.label.toLowerCase()) + '</b>.</span>' +
      (l.status === 'lost' ? '<button type="button" class="m-link"' + toast('In the app this moves ' + name + ' back to New.') + '>Reopen</button>' : '') + '</div>';
  }

  // The one thing to do next, by stage.
  let next = '';
  if (l.status === 'new') {
    next = nextCard('calendar', 'Schedule the site survey', l.siteSurveyDate ? 'Planned ' + esc(surveyWhen(l)) : 'Call ' + esc(firstName(name)) + ' and pick a day and time to measure.',
      '<button type="button" class="m-btn primary"' + surveyToast(l) + '>' + ic('calendar') + 'Pick day &amp; time</button>' +
      (digits(l.phone) ? '<button type="button" class="m-btn ghost"' + callToast(name) + '>' + ic('phone') + 'Call</button>' : ''));
  } else if (l.status === 'site_survey_scheduled') {
    const sd = dayNum(l.siteSurveyDate);
    const dd = l.siteSurveyDate && sd != null ? sd - tnum : null;
    next = nextCard('calendar-check', l.siteSurveyDate ? 'Site survey ' + surveyWhen(l) : 'Site survey — no date',
      dd != null && dd < 0 ? 'That date has passed. Done measuring? Start the quote.' : (l.address ? esc(addr1(l.address, l.address2)) : 'No address on file yet.'),
      '<button type="button" class="m-btn primary"' + quoteFor(name) + '>' + ic('file-plus') + 'Start quote</button>' +
      '<button type="button" class="m-btn ghost"' + surveyToast(l) + '>' + ic('calendar') + 'Reschedule</button>');
  } else if (l.status === 'send_quote' || l.status === 'quote_sent') {
    const drafts = quotes.filter((q) => q.status === 'draft');
    next = nextCard('ruler', drafts.length ? 'Finish and send the quote' : 'Build the quote',
      drafts.length ? esc(drafts[0].number) + ' is a draft — send it when it is ready.' : 'Survey is done. Put the numbers together.',
      drafts.length ? '<button type="button" class="m-btn primary"' + go('quote', drafts[0].id) + '>' + ic('send') + 'Open ' + esc(drafts[0].number) + '</button>'
        : '<button type="button" class="m-btn primary"' + quoteFor(name) + '>' + ic('file-plus') + 'Build quote</button>');
  } else if (l.status === 'follow_up') {
    const fu = l.followUpDate;
    const late = !!fu && (dayNum(fu) as number) <= tnum;
    next = nextCard('clock', fu ? (late ? 'Follow up — due ' + whenDay(fu) : 'Follow up ' + whenDay(fu)) : 'Follow up', 'Check in on the quote and answer questions.',
      (digits(l.phone) ? '<button type="button" class="m-btn primary"' + callToast(name) + '>' + ic('phone') + 'Call now</button>' : '') +
      '<button type="button" class="m-btn ghost"' + toast('In the app this sets the day to follow up with ' + name + '.') + '>' + ic('calendar') + (fu ? 'Change date' : 'Set date') + '</button>', late ? 'late' : '');
  }

  const referrer = l.source === 'Referral' && l.referredByCustomerId ? custName(l.referredByCustomerId) : '';
  const info = '<div class="m-card m-kvs">' +
    kv('Phone', l.phone) + kv('Alternate phone', l.altPhone) + kv('Email', l.email) + kv('Alternate email', l.altEmail) + kv('Address', addr1(l.address, l.address2)) +
    kv('Access details', l.sqFt) + kv('Project', l.projectType) + kv('Type', l.type) +
    kv('Source', l.source ? l.source + (referrer ? ' · referred by ' + referrer : '') : '') + kv('Sales rep', repName(l.salesRepId) || 'Unassigned', { always: true }) +
    kv('Tax exempt', l.taxExempt ? 'Yes' + (l.taxExemptNumber ? ' · ' + l.taxExemptNumber : '') : '') +
    kv('Lead #', l.number) + kv('Created', l.createdAt ? whenDay(l.createdAt) + ' (' + ago(l.createdAt) + ')' : '') +
    '</div>';
  const contacts = (l.contacts || []).length ? section('Contacts', '<div class="m-card m-list-plain">' + l.contacts.map(contactRow).join('') + '</div>') : '';
  const qhtml = section('Quotes', quotes.length ? '<div class="m-list">' + quotes.map((q) => quoteRow(q)).join('') + '</div>' : '<p class="m-sub m-pad">No quotes yet.</p>', {
    count: quotes.length || null,
    more: '<button type="button" class="m-link"' + quoteFor(name) + '>' + ic('plus') + 'New</button>',
  });
  const body =
    '<div class="m-hero">' + avatar(name, st.color) + '<div><h1>' + esc(name) + '</h1><p>' + stageChip(l.status) + '<span>' + esc([l.number, l.source].filter(Boolean).join(' · ')) + '</span></p></div></div>' +
    contactBar({ phone: l.phone, email: l.email, address: addr1(l.address, l.address2), entity: 'lead', id: l.id, name }) +
    altContactCard('lead', l) +
    ribbon + next + info + contacts + sitesSection(l) + qhtml +
    notesSection('lead', l) +
    filesSection('lead', l) +
    commsSection(l) +
    '<div class="m-danger-zone">' +
    (l.status !== 'lost' && l.status !== 'approved' ? '<button type="button" class="m-btn ghost"' + toast('In the app this asks to confirm, then moves ' + name + ' to Lost (you can reopen it later).') + '>' + ic('circle-x') + 'Mark lost</button>' : '') +
    '<button type="button" class="m-btn ghost danger"' + toast('In the app this asks to confirm, then moves ' + name + ' to the Recycle Bin for 30 days.') + '>' + ic('trash-2') + 'Delete lead</button></div>';
  return {
    title: name || 'Lead', back: true, big: false, body,
    actions: '<button type="button" class="m-icbtn m-share-btn"' + toast('In the app this shares a link to this lead, or emails the lead to a teammate.') + ' aria-label="Share lead">' + ic('share-2') + '</button>' +
      '<button type="button" class="m-icbtn"' + toast('In the app this opens the lead to edit: contact details, address, project, source, rep and survey.') + ' aria-label="Edit lead">' + ic('pencil') + '</button>',
    tab: 'cli',
  };
}

// -------------------------------------------------------------- customers --
/** mobile.js scrCustomers() + custListHtml(). */
function customersScreen(): Screen {
  const list = myCustomers().slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'en', { sensitivity: 'base' }));
  const openCounts: Record<string, number> = {};
  myQuotes().forEach((q) => { if (q.customerId && (q.status === 'sent' || q.status === 'draft')) openCounts[q.customerId] = (openCounts[q.customerId] || 0) + 1; });
  let html = '', letter = '';
  list.forEach((cu) => {
    let L = (String(cu.name || '#').trim()[0] || '#').toUpperCase();
    if (!/[A-Z]/.test(L)) L = '#';
    if (L !== letter) { letter = L; html += '<div class="m-letter">' + L + '</div>'; }
    html += customerRow(cu, openCounts);
  });
  if (!list.length) html = idle(empty('users', 'No customers yet', 'Customers appear here once a lead is won or you add one.'));
  return {
    title: 'Customers',
    body: '<div class="m-sticky">' + searchBox('customers', 'Name, phone, email, address, contact…') + '</div><div class="m-list">' + html + noMatch('Nothing matches') + '</div>',
    actions: '<button type="button" class="m-icbtn"' + NEW_CUSTOMER + ' aria-label="New customer">' + ic('user-plus') + '</button>',
    tab: 'cli',
  };
}
/** mobile.js scrCustomer(). */
function customerScreen(cu: Row): Screen {
  const d = data();
  const name = String(cu.name || '');
  const quotes = d.quotes.filter((q) => q && q.customerId === cu.id && q.status !== 'archived').sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const jobs = d.jobs.filter((j) => j && j.customerId === cu.id).sort((a, b) => String(b.createdAt || b.number || '').localeCompare(String(a.createdAt || a.number || '')));
  const invs = d.invoices.filter((i) => i && i.customerId === cu.id && i.status !== 'void');
  const balance = invs.reduce((s, i) => s + Math.max(0, (Number(i.total) || 0) - invPaid(i)), 0);
  const lifetime = invs.reduce((s, i) => s + invPaid(i), 0);
  const openQ = quotes.filter((q) => q.status === 'sent' || q.status === 'draft');
  const company = isCustomerCompany(cu);
  const money3 = '<div class="m-stats sm">' +
    '<div class="m-stat"><b>' + moneyShort(openQ.reduce((s, q) => s + quoteTotal(q), 0)) + '</b><span>' + openQ.length + ' open quote' + (openQ.length === 1 ? '' : 's') + '</span></div>' +
    '<div class="m-stat' + (balance > 0.005 ? ' due' : '') + '"><b>' + moneyShort(balance) + '</b><span>Balance due</span></div>' +
    '<div class="m-stat"><b>' + moneyShort(lifetime) + '</b><span>Paid to date</span></div></div>';
  const sites = sitesSection(cu);
  const jobsHtml = jobs.length ? section('Work orders', '<div class="m-list">' + jobs.slice(0, 10).map((j) => woRow(j, true)).join('') + '</div>', { count: jobs.length }) : '';
  const invHtml = invs.length ? section('Invoices', '<div class="m-list">' + invs.slice().sort((a, b) => String(b.number || '').localeCompare(String(a.number || ''))).slice(0, 10).map((i) => invRow(i, true)).join('') + '</div>', { count: invs.length }) : '';
  const body =
    '<div class="m-hero">' + avatar(name, company ? 'indigo' : 'teal') + '<div><h1>' + esc(name) + '</h1><p><span class="m-chip c-' + (company ? 'indigo' : 'teal') + '">' + esc(cu.type || 'Retail') + '</span><span>' + esc(cu.customerSince ? 'Since ' + fmtDate(cu.customerSince) : '') + '</span></p></div></div>' +
    contactBar({ phone: cu.phone, email: cu.email, address: addr1(cu.address, cu.address2), entity: 'customer', id: cu.id, name }) +
    altContactCard('customer', cu) +
    money3 +
    '<button type="button" class="m-btn primary block"' + quoteFor(name) + '>' + ic('file-plus') + 'New quote</button>' +
    section('Quotes', quotes.length ? '<div class="m-list">' + quotes.map((q) => quoteRow(q, '', true)).join('') + '</div>' : '<p class="m-sub m-pad">No quotes yet.</p>', { count: quotes.length || null }) +
    sites + ((cu.contacts || []).length ? section('Contacts', '<div class="m-card m-list-plain">' + cu.contacts.map(contactRow).join('') + '</div>', { count: cu.contacts.length }) : '') +
    jobsHtml + invHtml +
    '<div class="m-card m-kvs">' + kv('Phone', cu.phone) + kv('Alternate phone', cu.altPhone) + kv('Email', cu.email) + kv('Alternate email', cu.altEmail) + kv('Billing address', addr1(cu.address, cu.address2)) +
    kv('Sales rep', repName(cu.salesRepId) || 'Unassigned', { always: true }) + kv('Payment terms', cu.defaultPaymentTerms) + kv('Tax exempt', cu.taxExempt ? 'Yes' + (cu.taxExemptNumber ? ' · ' + cu.taxExemptNumber : '') : '') + kv('Source', cu.source) + '</div>' +
    notesSection('customer', cu) + filesSection('customer', cu) + commsSection(cu);
  return {
    title: name || 'Customer', back: true, big: false, body,
    actions: '<button type="button" class="m-icbtn m-share-btn"' + toast('In the app this shares ' + (name || 'the customer') + '’s contact details and a map link from your phone.') + ' aria-label="Share customer">' + ic('share-2') + '</button>' +
      '<button type="button" class="m-icbtn"' + toast('In the app this opens the customer to edit: type, contact details, address, rep and payment terms.') + ' aria-label="Edit customer">' + ic('pencil') + '</button>',
    tab: 'cli',
  };
}

// ---------------------------------------------------------------- account --
/** mobile.js scrMore(), without the Google review card (that card is the real shop's). */
function moreScreen(): Screen {
  const u = phoneWorld().user;
  const mode = 'light';
  const themes: Record<string, string> = {
    light: 'In the app this switches the app to light mode, the one showing now.',
    dark: 'In the app this switches the app to dark mode.',
    auto: 'In the app this switches the app to follow your phone’s light or dark setting.',
  };
  const themeBtn = (m: string, label: string, icon: string) => '<button type="button" class="m-seg' + (mode === m ? ' on' : '') + '"' + toast(themes[m]) + '>' + ic(icon) + label + '</button>';
  const act = (icon: string, label: string, sub: string, msg: string, cls = '') =>
    '<button type="button" class="m-act' + cls + '"' + toast(msg) + '>' + ic(icon) + '<span><b>' + esc(label) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span></button>';
  const body =
    '<div class="m-hero">' + avatar(u.name, 'blue') + '<div><h1>' + esc(u.name) + '</h1><p><span>' + esc(u.email || '') + '</span></p></div></div>' +
    section('Appearance', '<div class="m-segs">' + themeBtn('light', 'Light', 'sun') + themeBtn('dark', 'Dark', 'moon') + themeBtn('auto', 'Auto', 'sun-moon') + '</div>') +
    section('', '<div class="m-actions">' +
      act('monitor', 'Full desktop app', 'Jobs, invoices, inventory, settings', 'In the app this opens the full desktop app: jobs, invoices, inventory and settings.') +
      act('refresh-cw', 'Reload data', 'Pull the latest from the office', 'In the app this reloads the latest data from the office.') +
      act('plus', 'Add to home screen', 'Opens like an app, full screen', 'In the app this adds the app to your home screen, so it opens full screen like an app.') +
      act('triangle-alert', 'Report a problem', 'Bugs & ideas go to the office list', 'In the app this sends a bug or an idea to the office list.') +
      act('log-out', 'Sign out', '', 'In the app this signs you out on this phone.', ' danger') + '</div>');
  return { title: 'Account', back: true, body, tab: '' };
}

// --------------------------------------------------------------- assembly --
export function clientScreens(): ScreenGroup {
  const screens: Screens = {};
  const sheets: Sheets = {};
  for (const [k] of CALL_FILTERS) screens[k === 'all' ? 'calls' : 'calls?f=' + k] = callsScreen(k);
  for (const [k] of LEAD_TABS) screens[k === 'active' ? 'leads' : 'leads?f=' + k] = leadsScreen(k);
  for (const l of data().leads) {
    if (!l || !l.id) continue;
    screens['lead/' + l.id] = leadScreen(l);
    textSheets('lead', l, sheets);
  }
  screens.customers = customersScreen();
  for (const cu of data().customers) {
    if (!cu || !cu.id) continue;
    screens['customer/' + cu.id] = customerScreen(cu);
    textSheets('customer', cu, sheets);
  }
  screens.more = moreScreen();
  return { screens, sheets };
}

/** The one line under each Clients menu choice (mobile.js clientHint). */
export function clientHint(name: 'calls' | 'leads' | 'customers'): string {
  if (name === 'calls') {
    const cm = callModel();
    const cb = [cm.missedOpen ? cm.missedOpen + ' to call back' : '', cm.vmNew ? cm.vmNew + ' new voicemail' + (cm.vmNew === 1 ? '' : 's') : ''].filter(Boolean);
    return cb.join(' · ') || 'Nobody waiting on a call back';
  }
  if (name === 'leads') {
    const a = activeLeads(), n = a.filter((l) => l.status === 'new').length;
    return [n ? n + ' new' : '', a.length + ' open'].filter(Boolean).join(' · ');
  }
  const c = myCustomers().length;
  return c + ' customer' + (c === 1 ? '' : 's');
}

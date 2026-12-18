/**
 * The app's installer payout window (openTechPaymentModal / _tpayRowHTML / saveTechPayment), shared
 * by "Run the install" (the work order's 💰 Mark as Paid…) and "Know the profit" (Job Costing), so
 * both open the same window. Each module supplies its own job, rows and what Record Payment does.
 *
 * Also the read-only "👁 Preview check" pane the payout, the payment window and its ✏️ Edit details
 * offer for a Check: the check to scale with its two stubs. It records nothing and uses no number;
 * "← Back to payment" returns to the window as it was.
 */
import { fmtMoney, fmtDate, round2 } from '../lib/logic';
import type { ISODate, WoStatus } from '../lib/logic';
import { PAY_METHODS, CHECK_HINT, isCheckMethod } from '../lib/logic/costing-module';
import type { CmPaySpecLine } from '../lib/logic/costing-module';
import { checkPreview } from '../lib/logic/check-preview';
import type { CheckInput, CheckLineInput } from '../lib/logic/check-preview';

const esc = (v: unknown): string => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// ------------------------------------------------------- 👁 Preview check --

/** The preview pane's markup: the strip, the check to scale, then the two stubs. */
export function checkPreviewHTML(c: CheckInput, titleId: string): string {
  const p = checkPreview(c);
  const stubRows = p.stubLines.map((l) => `<tr><td>${esc(l.text)}</td><td class="num">${esc(l.amount)}</td></tr>`).join('');
  const stub = (whose: string): string => `<div class="pw-stub" role="group" aria-label="${whose}">`
    + `<div class="pw-stub-h"><span>${esc(p.payee)}</span><span>${esc(p.date)}</span><span>${p.number ? `No. ${esc(p.number)}` : ''}</span></div>`
    + `<table class="pw-stub-t"><tbody>${stubRows}</tbody><tfoot><tr><td>Total</td><td class="num">${esc(p.stubTotal)}</td></tr></tfoot></table></div>`;
  return `<h5 class="pw-prev-h" id="${titleId}-prev">👁 Preview check <span>read-only — nothing is recorded and no check number is used</span></h5>`
    + `<div class="pw-strip"><b>${esc(p.strip.number)}</b><span>${esc(p.strip.payee)}</span><b class="num">${esc(p.strip.amount)}</b><span>${esc(p.strip.lines)}</span></div>`
    + '<div class="pw-sheet" role="img" aria-roledescription="check preview" '
    + `aria-label="${esc(`Check ${p.number ? 'number ' + p.number + ', ' : ''}dated ${p.date}, pay to the order of ${p.payee}, ${p.stars.replace(/\*/g, '')} dollars: ${p.words}. Two stubs: ${p.stubLines.map((l) => `${l.text} ${l.amount}`).join('; ')}.`)}">`
    + '<div class="pw-check" aria-hidden="true">'
    + `<div class="pw-ck-no">${p.number ? esc(p.number) : ''}</div>`
    + `<div class="pw-ck-date"><span>Date</span><b>${esc(p.date)}</b></div>`
    + `<div class="pw-ck-pay"><span>Pay to the<br>order of</span><b>${esc(p.payee)}</b></div>`
    + `<div class="pw-ck-amt">$ <b>${esc(p.stars)}</b></div>`
    + `<div class="pw-ck-words"><b>${esc(p.words)}</b><span>Dollars</span></div>`
    + `<div class="pw-ck-memo"><span>Memo</span><b>${esc(p.memo)}</b></div>`
    + '<div class="pw-ck-sig"><span>Authorized signature</span></div>'
    + '</div>'
    + `<div class="pw-stubs" aria-hidden="true">${stub('Payee’s stub')}${stub('Shop’s stub')}</div>`
    + '</div>';
}

/**
 * Swap a window to the preview pane and back. The window's own body and footer stay in place
 * (hidden), so nothing typed is lost; Back restores them and puts focus on the Preview button.
 */
export function showCheckPreview(box: HTMLElement, c: CheckInput, titleId: string, back: HTMLElement | null, ic: (h: string) => string = (h) => h): void {
  const own = Array.from(box.children).filter((el): el is HTMLElement => el instanceof HTMLElement && (el.classList.contains('a-dlg-b') || el.classList.contains('a-dlg-f')));
  own.forEach((el) => { el.hidden = true; });
  box.insertAdjacentHTML('beforeend', `<div class="a-dlg-b pw-prev" data-pw-prev>${ic(checkPreviewHTML(c, titleId))}</div>`
    + '<div class="a-dlg-f" data-pw-prev><button type="button" class="a-btn a-outline" data-pw-back>← Back to payment</button></div>');
  const backBtn = box.querySelector<HTMLButtonElement>('[data-pw-back]')!;
  backBtn.focus({ preventScroll: true });
  backBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    box.querySelectorAll('[data-pw-prev]').forEach((el) => el.remove());
    own.forEach((el) => { el.hidden = false; });
    back?.focus({ preventScroll: true });
  }, { once: true });
}

// -------------------------------------------------------- the payout window --

export interface PayoutRowSeed {
  amount: number;
  /** "est. $690.00" / "recorded" under the row's amount. */
  estText: string;
  costIds: string[];
  ticked: boolean;
  /** This work order, opened from its own Mark as Paid… */
  pre: boolean;
  note: string;
}
export interface PayoutSpec {
  date: ISODate;
  method: string;
  ref: string;
  payee: string;
  memo: string;
  notes: string;
  lines: CmPaySpecLine[];
}
export interface PayoutWindowCtx {
  /** Opens the host's modal with this markup; returns the window's box (`.a-dlg`). */
  openModal(html: string, o: { width: number; focus: string }): HTMLElement;
  /** The id of the window's title (the dialog's aria-labelledby). */
  titleId: string;
  ic(html: string): string;
  pill(status: WoStatus): string;
  toast(msg: string, kind?: 'info' | 'success' | 'warning' | 'error'): void;
  alertAsk(msg: string): Promise<unknown>;
  confirmAsk(msg: string): Promise<boolean>;
  /** The buttons that only work inside FloorLogic (Save draft, Record & Print Check). */
  soon(key: 'draft' | 'printRecord'): void;
  person: { id: string; name: string };
  job: { number: string; address: string; customer: string; status: WoStatus; scheduledDate: ISODate | '' };
  owed: number;
  /** The next check number after the last on file ('' = none on file). */
  suggested: string;
  payee: string;
  today: ISODate;
  rows: PayoutRowSeed[];
  /** Labor on this job closes it (Ready to be Paid, or opened from its own Mark as Paid…). */
  closesJob: boolean;
  /** The duplicate check-number confirm, or null. */
  checkTaken(method: string, ref: string): string | null;
  /** Record it. An error message keeps the window open; null = recorded (the host closes the window). */
  record(spec: PayoutSpec): string | null | Promise<string | null>;
}

interface TpRow {
  key: string; kind: 'labor' | 'other'; job: boolean; amount: number; estText: string; costIds: string[];
  ticked: boolean; pre: boolean; removable: boolean; title: string; extra: string; description: string;
}

export function openPayoutWindow(ctx: PayoutWindowCtx): HTMLElement {
  const { person, job } = ctx;
  const T = ctx.titleId;
  const owed = ctx.owed;
  const tpRows: TpRow[] = ctx.rows.map((r, i) => ({
    key: 'l' + i, kind: 'labor', job: true, amount: r.amount, estText: r.estText, costIds: r.costIds, ticked: r.ticked,
    pre: r.pre, removable: false, title: '', extra: r.note, description: '',
  }));
  let autoRef = '';
  let seq = 0;
  let picked = false;
  const rowHtml = (r: TpRow): string => {
    const headHtml = r.job
      ? `<strong>📍 ${esc(job.address)}</strong><span class="jcm-mono">${esc(job.number)}</span>${ctx.pill(job.status)}${r.pre ? '<span class="jcm-thiswo">▸ THIS WO</span>' : ''}`
      : `<strong>${esc(r.title || 'Not tied to a job')}</strong>`;
    const sub = r.job ? [job.customer, r.extra, job.scheduledDate ? 'Scheduled ' + fmtDate(job.scheduledDate) : ''].filter(Boolean).join(' · ') : r.extra;
    const label = r.job ? job.number : (r.title || 'this line');
    return `<div class="jcm-tp-row${r.pre ? ' is-pre' : ''}" data-tp-row="${r.key}">`
      + `<label class="jcm-tp-lab"><input type="checkbox" data-tp-tick${r.ticked ? ' checked' : ''}><span class="jcm-tp-txt"><span class="jcm-tp-head">${headHtml}</span>${sub ? `<span class="jcm-tp-sub">${esc(sub)}</span>` : ''}</span></label>`
      + `<div class="jcm-tp-amt"><span class="jcm-tp-cur"><span aria-hidden="true">$</span><input type="number" class="a-input num" step="0.01" min="0" data-tp-rowamt value="${r.amount.toFixed(2)}" aria-label="Amount for ${esc(label)}">`
      + (r.removable ? '<button type="button" class="a-btn a-outline a-btn-sm jcm-tp-x" data-tp-remove title="Remove this line" aria-label="Remove this line">✕</button>' : '')
      + '</span>'
      + (r.estText ? `<span class="jcm-tp-est" data-est="${r.amount}">${esc(r.estText)}</span>` : '')
      + '</div></div>';
  };
  const has = tpRows.length > 0;
  const html = `<div class="a-dlg-h"><h4 id="${T}">💵 Add Payment — ${esc(person.name)}</h4><button type="button" class="a-x" data-close aria-label="Close">✕</button></div>`
    + '<div class="a-dlg-b pw">'
    + '<div class="jcm-tp-strip"><div><div class="jcm-tp-k" title="What is recorded against each job in Job Costing, and the work order\'s quoted labor where nothing is recorded yet — the actual payout is whatever you type on each row">Est. Labor Owed</div>'
    + `<div class="jcm-tp-big num">${fmtMoney(owed)}</div></div>`
    + '<div class="jcm-tp-selw"><div class="jcm-tp-k">Selected</div><div class="jcm-tp-big num jcm-green" data-tp-sel>$0.00</div></div></div>'
    + `<div class="a-row2"><div class="a-field"><label class="a-flabel" for="${T}-amt">Amount <span class="a-req">*</span></label>`
    + `<span class="jcm-money"><span aria-hidden="true">$</span><input id="${T}-amt" class="a-input num" type="number" step="0.01" min="0.01" placeholder="0.00" value="${owed.toFixed(2)}" data-tp-amt aria-describedby="${T}-amth"></span>`
    + `<span class="a-help" id="${T}-amth" data-tp-amth hidden>The total of the rows ticked below — change a row to change it.</span></div>`
    + `<div class="a-field"><label class="a-flabel" for="${T}-method">Method</label><select id="${T}-method" class="a-select" data-tp-method>${PAY_METHODS.map((m) => `<option>${esc(m)}</option>`).join('')}</select></div></div>`
    + `<div class="a-row2"><div class="a-field"><label class="a-flabel" for="${T}-date">Date</label><input id="${T}-date" class="a-input" type="date" value="${esc(ctx.today)}" data-tp-date></div>`
    + `<div class="a-field"><label class="a-flabel" for="${T}-ref">Check # / Reference</label><input id="${T}-ref" class="a-input" placeholder="Optional" autocomplete="off" data-tp-ref aria-describedby="${T}-refh">`
    + `<span class="a-help" id="${T}-refh" data-tp-refh hidden>${esc(CHECK_HINT)}</span></div></div>`
    + '<div class="jcm-tp-for">'
    + (has
      ? `<div class="jcm-tp-forh"><span class="a-flabel" id="${T}-forl">What is this paying for? <span class="jcm-tp-forsub">(labor closes a work order that is at Ready to be Paid; commission clears the sign-off and leaves the work order alone)</span></span>`
        + '<span class="jcm-tp-all"><button type="button" class="a-btn a-outline a-btn-sm" data-tp-all>Select all</button><button type="button" class="a-btn a-outline a-btn-sm" data-tp-clear>Clear</button></span></div>'
      : '<div class="jcm-tp-none" data-tp-none>Nothing outstanding — no labor recorded or quoted on an open work order, and no commissions signed off. Sign one off on a job\'s <strong>Job Costing</strong> screen or in Accounting → Commissions. Payment will be recorded as general, unless you add a job below.</div>')
    + `<div class="jcm-tp-jobs" role="group" aria-label="What this payment covers" data-tp-jobs${has ? '' : ' hidden'}>`
    + (has ? `<div class="jcm-tp-lh">🔨 Labor — assigned work orders${owed <= 0.005 ? ' (nothing outstanding)' : ''}</div>${tpRows.map(rowHtml).join('')}` : '')
    + '<div data-tp-extra></div></div>'
    + '<div class="jcm-tp-add"><span class="jcm-tp-q"><span class="jcm-tp-qi" aria-hidden="true">🔍</span>'
    + `<input type="search" class="a-input" data-tp-q placeholder="Another job: street, WO # or customer" title="Another job this payment covers. Leave it empty for money not tied to a job." role="combobox" aria-autocomplete="list" aria-controls="${T}-list" aria-expanded="false" aria-label="Another job this payment covers" autocomplete="off"></span>`
    + '<input class="a-input jcm-tp-desc" data-tp-desc placeholder="What for (optional)" aria-label="What for (optional)" autocomplete="off">'
    + '<input type="number" class="a-input num jcm-tp-addamt" step="0.01" min="0" data-tp-addamt placeholder="0.00" aria-label="Amount for the added line">'
    + '<button type="button" class="a-btn a-outline a-btn-sm" data-tp-add>+ Add line</button></div>'
    + `<div class="jcm-tp-list" id="${T}-list" role="listbox" aria-label="Matching jobs" data-tp-list hidden></div></div>`
    + `<div class="a-row2"><div class="a-field"><label class="a-flabel" for="${T}-payee">Pay to the order of</label>`
    + `<input id="${T}-payee" class="a-input" value="${esc(ctx.payee)}" placeholder="${esc(person.name)}" data-tp-payee aria-describedby="${T}-payeeh" autocomplete="off">`
    + `<span class="a-help" id="${T}-payeeh">Printed on the check — change it if they are paid under a business name.</span></div>`
    + `<div class="a-field"><label class="a-flabel" for="${T}-memo">Memo</label><input id="${T}-memo" class="a-input" maxlength="60" placeholder="Prints on the check (optional)" data-tp-memo aria-describedby="${T}-memoh" autocomplete="off">`
    + `<span class="a-help" id="${T}-memoh">Can show through a window envelope — nothing private.</span></div></div>`
    + `<div class="a-field"><label class="a-flabel" for="${T}-notes">Notes</label><textarea id="${T}-notes" class="a-input" rows="2" placeholder="Payment period, job reference, etc." data-tp-notes></textarea></div>`
    + '</div>'
    + '<div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-close>Cancel</button>'
    + '<button type="button" class="a-btn a-outline" data-pw-soon="draft" title="Keep it to finish later — nothing is paid, no check number is used">📝 Save draft</button>'
    + '<button type="button" class="a-btn a-outline" data-tp-preview title="See the check and its stubs — nothing is recorded">👁 Preview check</button>'
    + '<button type="button" class="a-btn a-outline" data-tp-print data-pw-soon="printRecord" title="Record it, then open the check to print">🖨️ Record &amp; Print Check</button>'
    + '<button type="button" class="a-btn a-primary" data-tp-save>💾 Record Payment</button></div>';
  const box = ctx.openModal(html, { width: 640, focus: '[data-tp-amt]' });
  const g = <E extends HTMLElement = HTMLElement>(sel: string): E => box.querySelector<E>(sel)!;
  const amtIn = g<HTMLInputElement>('[data-tp-amt]');
  const methodSel = g<HTMLSelectElement>('[data-tp-method]');
  const refIn = g<HTMLInputElement>('[data-tp-ref]');
  const qIn = g<HTMLInputElement>('[data-tp-q]');
  const list = g('[data-tp-list]');
  const descIn = g<HTMLInputElement>('[data-tp-desc]');
  const addAmt = g<HTMLInputElement>('[data-tp-addamt]');

  const updateTotals = (): void => {
    let t = 0;
    let n = 0;
    box.querySelectorAll<HTMLElement>('[data-tp-row]').forEach((el) => {
      const v = round2(parseFloat(el.querySelector<HTMLInputElement>('[data-tp-rowamt]')!.value) || 0);
      if (el.querySelector<HTMLInputElement>('[data-tp-tick]')!.checked) { t += v; n++; }
      const est = el.querySelector<HTMLElement>('.jcm-tp-est');
      if (est) est.classList.toggle('is-off', Math.abs(v - Number(est.dataset.est)) > 0.005);
    });
    t = round2(t);
    g('[data-tp-sel]').textContent = fmtMoney(t);
    // With no row ticked the Amount is the visitor's own (a general payment).
    if (n > 0) amtIn.value = t > 0 ? t.toFixed(2) : '';
    else if (amtIn.readOnly) amtIn.value = '';
    amtIn.readOnly = n > 0;
    amtIn.classList.toggle('is-ro', n > 0);
    g('[data-tp-amth]').hidden = !(n > 0);
  };
  const methodChanged = (): void => {
    const check = isCheckMethod(methodSel.value);
    if (check && !refIn.value && ctx.suggested) { refIn.value = ctx.suggested; autoRef = ctx.suggested; }
    else if (!check && autoRef && refIn.value === autoRef) refIn.value = '';
    refIn.placeholder = check ? 'The number on the check' : 'Optional';
    g('[data-tp-refh]').hidden = !(check && !!ctx.suggested);
    g('[data-tp-print]').hidden = !check;
    g('[data-tp-preview]').hidden = !check;
  };

  // The job picker (`_ppJobSearch`): the one job in the sample, matched on street, WO # or customer.
  let active = -1;
  const closeList = (): void => { list.hidden = true; list.innerHTML = ''; qIn.setAttribute('aria-expanded', 'false'); qIn.removeAttribute('aria-activedescendant'); active = -1; };
  const openList = (): void => {
    const v = qIn.value.trim();
    if (!v) { closeList(); return; }
    const toks = v.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = `${job.address} ${job.number} ${job.customer}`.toLowerCase();
    if (job.status !== 'cancelled' && toks.every((t) => hay.includes(t))) {
      active = 0;
      list.innerHTML = ctx.ic(`<div role="option" id="${T}-opt0" class="jcm-tp-opt is-active" aria-selected="true" data-tp-opt><span class="jcm-tp-head"><strong>📍 ${esc(job.address)}</strong><span class="jcm-mono">${esc(job.number)}</span>${ctx.pill(job.status)}</span>`
        + `<span class="jcm-tp-sub">${esc(job.customer)}${job.scheduledDate ? ' · Scheduled ' + fmtDate(job.scheduledDate) : ''}</span></div>`);
      qIn.setAttribute('aria-activedescendant', `${T}-opt0`);
    } else {
      active = -1;
      list.innerHTML = `<div class="jcm-tp-nomatch" role="option" aria-disabled="true" aria-selected="false">No open job matches “${esc(v)}”. Try part of the street, the WO number or the customer's name.</div>`;
      qIn.removeAttribute('aria-activedescendant');
    }
    list.hidden = false;
    qIn.setAttribute('aria-expanded', 'true');
  };
  const choose = (): void => { qIn.value = `${job.address} · ${job.number}`; picked = true; closeList(); addAmt.focus(); };
  qIn.addEventListener('input', () => { picked = false; openList(); });
  qIn.addEventListener('keydown', (e) => {
    const open = !list.hidden;
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); closeList(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) openList(); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (open && active >= 0) choose(); }
  });
  qIn.addEventListener('blur', () => { window.setTimeout(() => { if (document.activeElement !== qIn) closeList(); }, 180); });
  list.addEventListener('mousedown', (e) => { if ((e.target as HTMLElement).closest('[data-tp-opt]')) { e.preventDefault(); choose(); } });

  const addRow = (r: TpRow): void => {
    tpRows.push(r);
    g('[data-tp-extra]').insertAdjacentHTML('beforeend', ctx.ic(rowHtml(r)));
  };
  const addLine = (): void => {
    const qv = qIn.value.trim();
    const desc = descIn.value.trim();
    const amt = round2(parseFloat(addAmt.value) || 0);
    if (!picked && qv) { ctx.toast('Pick the job from the list — or clear the search box for money not tied to a job', 'error'); openList(); qIn.focus(); return; }
    if (!(amt > 0)) { ctx.toast('Enter the amount for this line', 'error'); addAmt.focus(); return; }
    if (picked) {
      const listed = tpRows.find((r) => r.job);
      const el = listed ? box.querySelector<HTMLElement>(`[data-tp-row="${listed.key}"]`) : null;
      if (el) {
        el.querySelector<HTMLInputElement>('[data-tp-tick]')!.checked = true;
        el.querySelector<HTMLInputElement>('[data-tp-rowamt]')!.value = amt.toFixed(2);
        ctx.toast('That job was already listed — it is ticked with this amount', 'info');
      } else {
        addRow({ key: 'x' + (++seq), kind: 'labor', job: true, amount: amt, estText: 'added', costIds: [], ticked: true, pre: false, removable: true, title: desc || 'Not tied to a job', extra: desc || 'Added to this payment', description: desc });
      }
    } else {
      addRow({ key: 'x' + (++seq), kind: 'other', job: false, amount: amt, estText: '', costIds: [], ticked: true, pre: false, removable: true, title: desc || 'Not tied to a job', extra: 'Not tied to a job', description: desc || 'Payment' });
    }
    g('[data-tp-jobs]').hidden = false;
    const none = box.querySelector<HTMLElement>('[data-tp-none]');
    if (none) none.hidden = true;
    qIn.value = ''; descIn.value = ''; addAmt.value = ''; picked = false;
    updateTotals();
    qIn.focus();
  };
  addAmt.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addLine(); } });

  /** The ticked lines as the payment would hold them; a bare Amount is a general payment. */
  const ticked = (): CmPaySpecLine[] => {
    const lines: CmPaySpecLine[] = [];
    for (const r of tpRows) {
      const el = box.querySelector<HTMLElement>(`[data-tp-row="${r.key}"]`);
      if (!el || !el.querySelector<HTMLInputElement>('[data-tp-tick]')!.checked) continue;
      const amount = round2(parseFloat(el.querySelector<HTMLInputElement>('[data-tp-rowamt]')!.value) || 0);
      if (!(amount > 0)) continue;
      if (r.kind === 'labor') lines.push({ kind: 'labor', amount, costIds: r.costIds, close: ctx.closesJob, ...(r.description ? { description: r.description } : {}) });
      else lines.push({ kind: 'other', amount, description: r.description || 'Payment' });
    }
    return lines;
  };
  const generalAmount = (): number => round2(parseFloat(amtIn.value) || 0);

  const preview = (): void => {
    let lines: CheckLineInput[] = ticked().map((l) => (l.kind === 'labor'
      ? { kind: 'labor', jobNumber: job.number, amount: l.amount, ...(l.description ? { description: l.description } : {}) }
      : { kind: 'other', amount: l.amount, description: l.description }));
    if (!lines.length && generalAmount() > 0) lines = [{ kind: 'other', amount: generalAmount(), description: 'General payment' }];
    const total = round2(lines.reduce((s, l) => s + l.amount, 0));
    if (!(total > 0)) { ctx.toast('Enter an amount to preview the check', 'error'); amtIn.focus(); return; }
    showCheckPreview(box, {
      number: refIn.value.trim(), payee: g<HTMLInputElement>('[data-tp-payee]').value, personName: person.name, amount: total,
      date: (g<HTMLInputElement>('[data-tp-date]').value || ctx.today) as ISODate, memo: g<HTMLInputElement>('[data-tp-memo]').value, lines,
    }, T, g('[data-tp-preview]'), ctx.ic);
  };

  let saving = false;
  const save = async (): Promise<void> => {
    if (saving) return;
    const lines = ticked();
    if (!lines.length) {
      const amt = generalAmount();
      if (!(amt > 0)) { await ctx.alertAsk('Enter a valid amount'); amtIn.focus(); return; }
      lines.push({ kind: 'other', amount: amt, description: 'General payment' });
    }
    const method = methodSel.value;
    const ref = refIn.value.trim();
    const dup = ctx.checkTaken(method, ref);
    if (dup && !(await ctx.confirmAsk(dup))) return;
    saving = true;
    const err = await ctx.record({
      date: (g<HTMLInputElement>('[data-tp-date]').value || ctx.today) as ISODate, method, ref,
      payee: g<HTMLInputElement>('[data-tp-payee]').value, memo: g<HTMLInputElement>('[data-tp-memo]').value, notes: g<HTMLTextAreaElement>('[data-tp-notes]').value, lines,
    });
    saving = false;
    if (err) ctx.toast(err, 'error');
  };

  box.addEventListener('change', (e) => {
    const t = e.target as HTMLElement;
    if (t.matches('[data-tp-tick]')) updateTotals();
    else if (t.matches('[data-tp-method]')) methodChanged();
  });
  box.addEventListener('input', (e) => { if ((e.target as HTMLElement).matches('[data-tp-rowamt]')) updateTotals(); });
  box.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-tp-all]') || t.closest('[data-tp-clear]')) {
      const on = !!t.closest('[data-tp-all]');
      box.querySelectorAll<HTMLInputElement>('[data-tp-tick]').forEach((c) => { if (!c.disabled) c.checked = on; });
      updateTotals();
      if (!on) amtIn.focus();
      return;
    }
    const rm = t.closest<HTMLElement>('[data-tp-remove]');
    if (rm) {
      const el = rm.closest<HTMLElement>('[data-tp-row]')!;
      const i = tpRows.findIndex((r) => r.key === el.dataset.tpRow);
      if (i >= 0) tpRows.splice(i, 1);
      el.remove();
      updateTotals();
      qIn.focus();
      return;
    }
    const soon = t.closest<HTMLElement>('[data-pw-soon]');
    if (soon) { ctx.soon(soon.dataset.pwSoon as 'draft' | 'printRecord'); return; }
    if (t.closest('[data-tp-add]')) { addLine(); return; }
    if (t.closest('[data-tp-preview]')) { preview(); return; }
    if (t.closest('[data-tp-save]')) void save();
  });
  updateTotals();
  methodChanged();
  return box;
}

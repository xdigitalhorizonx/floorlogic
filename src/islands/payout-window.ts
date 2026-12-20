/**
 * The app's installer payout window (openTechPaymentModal / _tpayRowHTML / saveTechPayment), shared
 * by "Run the install" (the work order's 💰 Mark as Paid…) and "Know the profit" (Job Costing), so
 * both open the same window. Each module supplies its own job, rows and what Record Payment does.
 *
 * Also the read-only "👁 Check preview" (the app's _ckpPaneHTML / _ckpToggle / openPpCheckPreview):
 * check-print.js's own sheet (src/lib/logic/check-print.ts) drawn to scale, for a Check. It records
 * nothing and takes no number; "← Back to payment" returns to the window as it was.
 */
import { fmtMoney, fmtDate, round2 } from '../lib/logic';
import type { ISODate, WoStatus } from '../lib/logic';
import { PAY_METHODS, CHECK_HINT, isCheckMethod } from '../lib/logic/costing-module';
import { linesThatFit } from '../lib/logic/check-print';
import type { CmPaySpecLine } from '../lib/logic/costing-module';
import { checkPane, checkFigure, checkStars, checkDate, stubNote } from '../lib/logic/check-preview';
import type { CheckPaneModel, CheckLineInput, CheckOnFile } from '../lib/logic/check-preview';

const esc = (v: unknown): string => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// ------------------------------------------------------- 👁 Preview check --

/** The typical-stock guide is a reading aid, not a setting: remembered while the page is open. */
let stockOn = true;
let zoomOn = false;
const PAD = 14;

/** `_ckStockSvg`: where a standard voucher check's own lines usually are (1/100 in). Never printed. */
function stockSvg(): string {
  const t = (x: number, y: number, s: string, a?: string): string => `<text x="${x}" y="${y}"${a ? ` text-anchor="${a}"` : ''}>${s}</text>`;
  return '<svg viewBox="0 0 850 1100" aria-hidden="true" focusable="false">'
    + '<defs><pattern id="pw-ck-hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0v9" stroke="#0d9488" stroke-width="1.4" stroke-opacity=".22"/></pattern></defs>'
    + '<rect x="0" y="287.5" width="850" height="62.5" fill="url(#pw-ck-hatch)"/>'
    + '<g fill="none" stroke="#0d9488" stroke-opacity=".8" stroke-width="1.1"><path d="M695 105H815M88 152H668M45 187H762M65 282H462M488 274H815"/><rect x="690" y="127" width="128" height="29" rx="2"/></g>'
    + '<path d="M0 287.5H850" stroke="#0d9488" stroke-opacity=".55" stroke-dasharray="4 3"/>'
    + '<g><rect x="90" y="200" width="320" height="80" rx="8" fill="none" stroke="#0d9488" stroke-opacity=".5" stroke-dasharray="6 4"/><g fill="#0f766e" fill-opacity=".75" font-family="Arial,Helvetica,sans-serif" font-size="7" font-weight="700" letter-spacing=".5">' + t(402, 275, 'ENVELOPE WINDOW', 'end') + '</g></g>'
    + '<g fill="#0f766e" font-family="Arial,Helvetica,sans-serif" font-size="8" font-weight="700" letter-spacing=".4">'
    + t(689, 104, 'DATE', 'end') + t(84, 140, 'PAY TO THE', 'end') + t(84, 151, 'ORDER OF', 'end') + t(767, 186, 'DOLLARS') + t(62, 281, 'MEMO', 'end')
    + '<text x="677" y="153" font-size="15">$</text>'
    + '<text x="651" y="284" text-anchor="middle" font-size="6.5">AUTHORIZED SIGNATURE</text>'
    + '<text x="425" y="324" text-anchor="middle" font-size="8.5" fill-opacity=".85">MICR LINE: THE BANK\'S NUMBERS ARE ALREADY PRINTED HERE. KEEP CLEAR.</text>'
    + '</g></svg><div class="pw-ckp-stock-tag">Typical check stock: yours may differ</div>';
}

/** What the sheet says, for a screen reader (the drawing itself is hidden from it). */
function sheetLabel(v: CheckPaneModel): string {
  const d = v.data;
  const stub = d.lines.map((l) => [l.label, l.ref, l.description, checkFigure(l.amount)].filter(Boolean).join(' ')).join('; ');
  return `The check as it prints: dated ${checkDate(d.date as ISODate | '')}, pay to the order of ${d.payee}, ${checkStars(d.amount)}, ${v.words} dollars${d.memo ? ', memo ' + d.memo : ''}. `
    + `Each stub: ${d.payee}${d.date ? ', ' + checkDate(d.date as ISODate | '') : ''}${d.checkNumber ? ', check ' + d.checkNumber : ''}${stub ? '; ' + stub : ''}; total ${checkFigure(d.amount)}.`;
}

/** The preview's own markup (`_ckpPaneHTML`). `back`: it sits in the payment's window, with ← Back to payment. */
export function checkPaneHTML(v: CheckPaneModel, back: boolean): string {
  const backBtn = back ? '<button type="button" class="a-btn a-outline a-btn-sm" data-pw-back>← Back to payment</button>' : '';
  const head = `<div class="pw-ckp-top">${backBtn}<div class="pw-ckp-t"><strong>👁 Check preview</strong><span>${esc(v.sub)}</span></div></div>`;
  const f = v.facts;
  const facts = `<div class="pw-ckp-facts"><span><em>Check no.</em><b>${esc(f.number)}</b></span><span><em>Pay to</em><b>${esc(f.payee)}</b></span><span><em>Amount</em><b>${esc(f.amount)}</b></span><span><em>On the stub</em><b>${esc(f.stub)}</b></span></div>`;
  const notes = v.notes.map((n) => `<div class="pw-ckp-note">${esc(n)}</div>`).join('');
  if (v.missing.length || !v.sheet) {
    return head + facts + notes + `<div class="pw-ckp-miss"><strong>The check cannot be drawn yet.</strong> It still needs:<ul>${v.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>`;
  }
  const foot = back ? '<div class="pw-ckp-foot"><button type="button" class="a-btn a-outline a-btn-sm" data-pw-back>← Back to payment</button></div>' : '';
  const page2 = v.fit > 0 && v.data.lines.length > v.fit ? '<div class="pw-ckp-perf" style="top:calc(var(--ck-s,96px)*11)"><span>Page 2 · plain paper</span></div>' : '';
  return head + facts + notes
    + '<div class="pw-ckp-bar"><label class="pw-ckp-tg" title="Where a standard voucher check\'s own lines usually are. Shown here only; never printed.">'
    + `<input type="checkbox" data-pw-stock${stockOn ? ' checked' : ''}><span class="pw-ckp-sw" aria-hidden="true"></span>Show typical check stock</label>`
    + '<button type="button" class="a-btn a-outline a-btn-sm" data-pw-zoom hidden>🔍 Actual size</button></div>'
    + '<div class="pw-ckp-stage" data-pw-stage>'
    + `<div class="pw-ckp-paper" data-pw-paper role="img" aria-label="${esc(sheetLabel(v))}">`
    + '<div class="pw-ckp-ink" data-pw-ink aria-hidden="true"></div>'
    + `<div class="pw-ckp-stock" data-pw-stockw${stockOn ? '' : ' hidden'}>${stockSvg()}</div>`
    + '<div class="pw-ckp-perf" style="top:calc(var(--ck-s,96px)*3.5)"><span>Stub</span></div><div class="pw-ckp-perf" style="top:calc(var(--ck-s,96px)*7)"><span>Stub</span></div>'
    + page2 + '</div></div>' + foot;
}

/**
 * Put check-print.js's own sheet on the paper (in a shadow root, so its styles stay its own), at the
 * scale the window allows: never past actual size (96 px to the inch), in whole quarter pixels per
 * inch (`_ckpFit`). Returns a stop function for the resize watcher.
 */
export function paintCheckPane(pane: HTMLElement, v: CheckPaneModel, ic: (h: string) => string = (h) => h): () => void {
  const ink = pane.querySelector<HTMLElement>('[data-pw-ink]');
  const stage = pane.querySelector<HTMLElement>('[data-pw-stage]');
  const paper = pane.querySelector<HTMLElement>('[data-pw-paper]');
  if (!ink || !stage || !paper || !v.sheet) return () => {};
  const sr = ink.shadowRoot ?? ink.attachShadow({ mode: 'open' });
  sr.innerHTML = `<style>${v.sheet.css}</style>${v.sheet.html}`;
  const zoom = pane.querySelector<HTMLButtonElement>('[data-pw-zoom]');
  const fit = (): void => {
    if (!stage.clientWidth) return;
    const fitS = Math.max(24, Math.min(96, Math.floor((stage.clientWidth - 2 * PAD) / 8.5 * 4) / 4));
    const s = zoomOn ? 96 : fitS;
    const k = s / 96;
    const h = Math.max(1056, Math.ceil(ink.scrollHeight));
    paper.style.setProperty('--ck-s', `${s}px`);
    paper.style.setProperty('--ckp-k', String(k));
    paper.style.width = `${8.5 * s}px`;
    paper.style.height = `${Math.ceil(h * k)}px`;
    stage.classList.toggle('is-zoom', zoomOn);
    if (zoom) { zoom.hidden = fitS >= 96; zoom.innerHTML = ic(zoomOn ? '🔍 Fit to screen' : '🔍 Actual size'); }
  };
  fit();
  zoom?.addEventListener('click', (e) => { e.stopPropagation(); zoomOn = !zoomOn; fit(); });
  pane.querySelector<HTMLInputElement>('[data-pw-stock]')?.addEventListener('change', (e) => {
    stockOn = (e.target as HTMLInputElement).checked;
    const w = pane.querySelector<HTMLElement>('[data-pw-stockw]');
    if (w) w.hidden = !stockOn;
  });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
  ro?.observe(stage);
  return () => ro?.disconnect();
}

/**
 * Inside the payout window or ✏️ Edit details (`_ckpToggle`): the form steps aside for the check —
 * hidden, not closed, so ← Back to payment finds every tick and amount as it was, and the footer's
 * buttons record exactly what was previewed. `btn` (the 👁 Preview check button) reads
 * "← Back to payment" while the check is up; pressing it again closes the preview.
 */
export function showCheckPreview(box: HTMLElement, v: CheckPaneModel, btn: HTMLElement | null, ic: (h: string) => string = (h) => h): void {
  const open = box.querySelector<HTMLElement>('[data-pw-prev]');
  if (open) { (open as HTMLElement & { _close?: () => void })._close?.(); return; }
  const form = Array.from(box.children).find((el): el is HTMLElement => el instanceof HTMLElement && el.classList.contains('a-dlg-b'));
  if (!form) return;
  const at = form.scrollTop;
  form.hidden = true;
  form.insertAdjacentHTML('afterend', `<div class="a-dlg-b pw-ckp" data-pw-prev>${ic(checkPaneHTML(v, true))}</div>`);
  const pane = box.querySelector<HTMLElement>('[data-pw-prev]')! as HTMLElement & { _close?: () => void };
  const label = btn?.innerHTML ?? '';
  const tip = btn?.title ?? '';
  if (btn) { btn.textContent = '← Back to payment'; btn.title = 'Back to the payment — everything in it is as you left it'; }
  const stop = paintCheckPane(pane, v, ic);
  const close = (): void => {
    stop();
    pane.remove();
    form.hidden = false;
    form.scrollTop = at;
    if (btn) { btn.innerHTML = label; btn.title = tip; }
    if (btn && btn.offsetParent !== null) btn.focus({ preventScroll: true });
    else form.querySelector<HTMLElement>('input,select,textarea,button')?.focus({ preventScroll: true });
  };
  pane._close = close;
  pane.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-pw-back]')) { e.stopPropagation(); close(); } });
  pane.scrollTop = 0;
  pane.querySelector<HTMLElement>('[data-pw-back]')?.focus({ preventScroll: true });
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
  /** Another check payment already under this number, for the preview's note (`_ppCheckTaken`). */
  checkOnFile(ref: string): CheckOnFile | null;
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
      ? `<span class="a-flabel" id="${T}-forl">What is this paying for? <span class="jcm-tp-forsub">(labor closes a work order that is at Ready to be Paid; commission clears the sign-off and leaves the work order alone)</span></span>`
        + '<div class="jcm-tp-selrow"><button type="button" class="a-btn a-outline a-btn-sm" data-tp-all>Select all</button><button type="button" class="a-btn a-outline a-btn-sm" data-tp-clear>Clear</button></div>'
      : '<div class="jcm-tp-none" data-tp-none>Nothing outstanding — no labor recorded or quoted on an open work order, and no commissions signed off. Sign one off on a job\'s <strong>Job Costing</strong> screen or in Accounting → Commissions. Payment will be recorded as general, unless you add a job below.</div>')
    + `<div class="jcm-tp-jobs" role="group" aria-label="What this payment covers" data-tp-jobs${has ? '' : ' hidden'}>`
    + (has ? `<div class="jcm-tp-lh">🔨 Labor — assigned work orders${owed <= 0.005 ? ' (nothing outstanding)' : ''}</div>${tpRows.map(rowHtml).join('')}` : '')
    + '<div data-tp-extra></div></div>'
    + '<div class="jcm-tp-add"><span class="jcm-tp-q"><span class="jcm-tp-qi" aria-hidden="true">🔍</span>'
    + `<input type="search" class="a-input" data-tp-q placeholder="Another job: street, WO # or customer" title="Another job this payment covers. Leave it empty for money not tied to a job." role="combobox" aria-autocomplete="list" aria-controls="${T}-list" aria-expanded="false" aria-label="Another job this payment covers" autocomplete="off"></span>`
    + '<input class="a-input jcm-tp-desc" data-tp-desc placeholder="What for (optional)" aria-label="What for (optional)" autocomplete="off">'
    + '<input type="number" class="a-input num jcm-tp-addamt" step="0.01" min="0" data-tp-addamt placeholder="0.00" aria-label="Amount for the added line">'
    + '<button type="button" class="a-btn a-outline a-btn-sm" data-tp-add>+ Add line</button></div>'
    + `<div class="jcm-tp-list" id="${T}-list" role="listbox" aria-label="Matching jobs" data-tp-list hidden></div>`
    + '<div class="pw-stubhint" data-tp-stubhint hidden></div></div>'
    + `<div class="a-row2"><div class="a-field"><label class="a-flabel" for="${T}-payee">Pay to the order of</label>`
    + `<input id="${T}-payee" class="a-input" value="${esc(ctx.payee)}" placeholder="${esc(person.name)}" data-tp-payee aria-describedby="${T}-payeeh" autocomplete="off">`
    + `<span class="a-help" id="${T}-payeeh">Printed on the check — change it if they are paid under a business name.</span></div>`
    + `<div class="a-field"><label class="a-flabel" for="${T}-memo">Memo</label><input id="${T}-memo" class="a-input" maxlength="60" placeholder="Prints on the check (optional)" data-tp-memo aria-describedby="${T}-memoh" autocomplete="off">`
    + `<span class="a-help" id="${T}-memoh">Can show through a window envelope — nothing private.</span></div></div>`
    + '<div class="pw-ckp-row" data-tp-ckp><button type="button" class="a-btn a-outline a-btn-sm" data-tp-preview>👁 Preview check</button><span class="pw-ckp-hint">See it exactly as it prints, to scale — nothing is recorded.</span></div>'
    + `<div class="a-field"><label class="a-flabel" for="${T}-notes">Notes</label><textarea id="${T}-notes" class="a-input" rows="2" placeholder="Payment period, job reference, etc." data-tp-notes></textarea></div>`
    + '</div>'
    + '<div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-close>Cancel</button>'
    + '<button type="button" class="a-btn a-outline" data-pw-soon="draft" title="Keep it to finish later — nothing is paid, no check number is used">📝 Save draft</button>'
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
    // A payment is the sum of what it paid for: while anything is ticked the Amount follows the
    // rows and cannot be typed over. With nothing ticked it is a plain amount again (a general payment).
    amtIn.value = t > 0 ? t.toFixed(2) : '';
    amtIn.readOnly = n > 0;
    amtIn.classList.toggle('is-ro', n > 0);
    g('[data-tp-amth]').hidden = !(n > 0);
    stubHint(n);
  };
  /** `_tpayStubHint`: past what a stub holds, the check prints with a second page listing every job. */
  const stubHint = (n: number): void => {
    const el = g('[data-tp-stubhint]');
    const fit = linesThatFit();
    const over = isCheckMethod(methodSel.value) && fit > 0 && n > fit;
    el.hidden = !over;
    el.textContent = over ? stubNote(n, fit) : '';
  };
  const methodChanged = (): void => {
    const check = isCheckMethod(methodSel.value);
    if (check && !refIn.value && ctx.suggested) { refIn.value = ctx.suggested; autoRef = ctx.suggested; }
    else if (!check && autoRef && refIn.value === autoRef) refIn.value = '';
    refIn.placeholder = check ? 'The number on the check' : 'Optional';
    g('[data-tp-refh]').hidden = !(check && !!ctx.suggested);
    g('[data-tp-print]').hidden = !check;
    g('[data-tp-ckp]').hidden = !check;
    stubHint(box.querySelectorAll('[data-tp-tick]:checked').length);
  };

  // The job picker (`_ppJobSearch`): the one job in the sample, matched on street, WO # or customer.
  let active = -1;
  const closeList = (): void => { list.hidden = true; list.innerHTML = ''; qIn.setAttribute('aria-expanded', 'false'); qIn.removeAttribute('aria-activedescendant'); active = -1; };
  const openList = (): void => {
    if (picked) { closeList(); return; }
    const v = qIn.value.trim();
    const toks = v.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = `${job.address} ${job.number} ${job.customer}`.toLowerCase();
    if (job.status !== 'cancelled' && toks.every((t) => hay.includes(t))) {
      // An empty box lists the open jobs with none picked yet; typing picks the first match.
      active = v ? 0 : -1;
      list.innerHTML = ctx.ic(`<div role="option" id="${T}-opt0" class="jcm-tp-opt${active === 0 ? ' is-active' : ''}" aria-selected="${active === 0}" data-tp-opt><span class="jcm-tp-head"><strong>📍 ${esc(job.address)}</strong><span class="jcm-mono">${esc(job.number)}</span>${ctx.pill(job.status)}</span>`
        + `<span class="jcm-tp-sub">${esc(job.customer)}${job.scheduledDate ? ' · Scheduled ' + fmtDate(job.scheduledDate) : ''}</span></div>`);
      if (active === 0) qIn.setAttribute('aria-activedescendant', `${T}-opt0`);
      else qIn.removeAttribute('aria-activedescendant');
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
  qIn.addEventListener('focus', openList);
  qIn.addEventListener('keydown', (e) => {
    const open = !list.hidden;
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); closeList(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) { openList(); return; }
      const opt = list.querySelector<HTMLElement>('[data-tp-opt]');
      if (opt) { active = 0; opt.classList.add('is-active'); opt.setAttribute('aria-selected', 'true'); qIn.setAttribute('aria-activedescendant', `${T}-opt0`); }
      return;
    }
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

  /** `tpayPreviewCheck`: the check for what is in the window now, read the way Record Payment reads it. */
  const preview = (): void => {
    let lines: CheckLineInput[] = ticked().map((l) => (l.kind === 'labor'
      ? { kind: 'labor', label: job.address, jobNumber: job.number, amount: l.amount, ...(l.description ? { description: l.description } : {}) }
      : { kind: 'other', amount: l.amount, description: l.description }));
    if (!lines.length && generalAmount() > 0) lines = [{ kind: 'other', amount: generalAmount(), description: 'General payment' }];
    const total = round2(lines.reduce((s, l) => s + l.amount, 0));
    const ref = refIn.value.trim();
    const v = checkPane({
      number: ref, payee: g<HTMLInputElement>('[data-tp-payee]').value, personName: person.name, amount: total,
      date: (g<HTMLInputElement>('[data-tp-date]').value || ctx.today) as ISODate, memo: g<HTMLInputElement>('[data-tp-memo]').value, lines,
    }, { unsaved: true, onFile: false, taken: ref ? ctx.checkOnFile(ref) : null });
    showCheckPreview(box, v, g('[data-tp-preview]'), ctx.ic);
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

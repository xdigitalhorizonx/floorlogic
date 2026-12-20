/**
 * "Get paid" — IN-5981 on the app's invoice screen (355eda6 renderInvoiceBuilder) beside Chuck
 * Miller's live invoice (q.html) on his phone. The header's 💰 Take Payment, ☐ Final Invoice, 💾 Save,
 * Due Now box and 💳 Card payments switch; the paper's Sales Rep and Payment Terms selects, totals
 * down to DUE NOW, "✎ Change amount due now", Terms & Conditions and Down Payment %; the Invoice
 * Tasks and Payments cards — and the customer's PAYMENT card, where the deposit is paid by card.
 *
 * Every figure comes from src/lib/logic/invoice-module.ts (which asks payment-terms.ts). Builder
 * edits (terms, %, reps, T&C) show on the screen at once and reach the live invoice on 💾 Save;
 * Final, Card payments, due-now changes and payments are stored at once — as in the app. No card
 * is charged and nothing is saved or sent: the phone's card form is the app's, minus Stripe.
 */
import gsap from 'gsap';
import { fmtMoney, fmtDate, fmtNum, fmtWeekdayShort, canTakePayment, paymentTypeLabel, paymentCardLine, paymentRecordedToast, RECORD_PAYMENT_METHODS, ENTER_VALID_AMOUNT, round2, paymentAmount, CARD_CHARGE_NOTE } from '../lib/logic';
import type { ISODate } from '../lib/logic';
import {
  IVM_MAX_AGE, ivmStepAge, ivmPayStep, ivmOverpayRefusal, ivmInitialState, ivmToday, ivmPaid, ivmBalNow, ivmStatus, ivmStatusLabel, ivmPillClass, ivmDirty, ivmHeadDue, ivmBreakdown,
  ivmPaperDue, ivmUpfront, ivmTermPreview, ivmTakeView, ivmSetDueNow, ivmDueNowToast, ivmDue, ivmPhonePay, ivmPhoneTotals, ivmPhoneReps,
  ivmPayMethod, ivmTaskDue, ivmPhoneText, finalToast, cardToast, cardTitle, savedToast, DUE_NOW_EMPTY, DUE_NOW_FINAL_TOAST,
  type IvmData, type IvmState, type IvmPay,
} from '../lib/logic/invoice-module';
import { withAppIcons } from '../data/modules/app-icons';
import { appToaster } from '../data/modules/app-toast';
import { hoverOpen } from './hover-open';

export function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** The demo clock line: "Thu, Dec 17, 2026 · invoice 0 days old". */
export function ivmClockText(d: IvmData, s: IvmState): string {
  const t = ivmToday(d, s);
  return `${fmtWeekdayShort(t)}, ${t.slice(0, 4)} · invoice ${s.age} day${s.age === 1 ? '' : 's'} old`;
}

// ---------------------------------------------------------------- office --

/** The header's totals button (`_ibDueBtnInner`). */
export function renderIvmHeadDue(d: IvmData, s: IvmState): string {
  const v = ivmHeadDue(d, s);
  return `<span class="ivm-due-cap">${v.cap}</span>`
    + `<span class="ivm-due-val num is-${v.tone}${v.big ? ' is-big' : ''}">${v.amount}<span class="ivm-due-caret" aria-hidden="true">▾</span></span>`
    + `<span class="ivm-due-sub num">${esc(v.sub)}</span>`;
}

/** 💰 Take Payment while more than half a cent is owed, else "✅ Paid in Full". */
export function renderIvmAct(d: IvmData, s: IvmState): string {
  return canTakePayment(ivmBalNow(d, s))
    ? '<button type="button" class="a-btn a-success a-btn-sm ivm-take" data-ivm-take>💰 Take Payment</button>'
    : '<span class="ivm-paidtext" data-ivm-paidtext tabindex="-1">✅ Paid in Full</span>';
}

/** The totals breakdown (the docked totals panel is not swept for icons: plain emoji). */
export function renderIvmBreak(d: IvmData, s: IvmState): string {
  return '<div class="ivm-break-h">Invoice Total</div><div class="ivm-break-b">' + ivmBreakdown(d, s).map((r) => r.divider
    ? '<hr class="ivm-break-sep">'
    : `<div class="ivm-break-r${r.highlight ? ' is-hl' : ''}${r.tone ? ` t-${r.tone}` : ''}"><span class="ivm-break-l">${esc(r.label)}</span><span class="ivm-break-v num">${esc(r.value)}</span></div>`).join('') + '</div>';
}

/** The paper's rows under TOTAL (`_ibDueRowsHTML` + `_ibDueAdjRowHTML`). */
export function renderIvmDueRows(d: IvmData, s: IvmState): string {
  const v = ivmPaperDue(d, s);
  let h = `<tr class="ivm-t-paid"><td>Paid</td><td class="num">${v.paid}</td></tr>`;
  if (v.split) {
    h += `<tr class="ivm-t-bal"><td>Balance</td><td class="num">${v.bal}</td></tr>`
      + `<tr class="ivm-t-due${v.owe ? ' is-owe' : ''}"><td>DUE NOW</td><td class="num">${v.dueNow}</td></tr>`
      + `<tr class="ivm-t-note"><td colspan="2">${esc(v.note)}</td></tr>`;
  } else {
    h += `<tr class="ivm-t-due${v.owe ? ' is-owe' : ' is-clear'}"><td>BALANCE DUE</td><td class="num">${v.bal}</td></tr>`;
  }
  if (v.showAdj) {
    h += '<tr class="ivm-t-adj"><td colspan="2">'
      + (v.adjTag ? `<span class="ivm-adjtag">${esc(v.adjTag)}</span>` : '')
      + '<button type="button" class="ivm-adjbtn" data-ivm-dnbtn title="Change what this invoice asks for now. The balance stays the same; the rest is due on the final invoice.">✎ Change amount due now</button></td></tr>';
  }
  return h;
}

/** The Terms & Conditions checklist rows (`_invTermsChecklistHTML`). */
export function renderIvmTerms(d: IvmData, s: IvmState): string {
  return d.tcs.map((t, i) => {
    const on = !!s.b.tc[i];
    return `<label class="ivm-tc-row${on ? ' is-on' : ''}"><input type="checkbox" class="ivm-tc-cb" data-tc="${i}"${on ? ' checked' : ''}>`
      + `<span class="ivm-tc-txt"><span class="ivm-tc-top"><span class="ivm-tc-n" aria-hidden="true">${i + 1}</span><strong>${esc(t.title)}</strong>${t.defaultOn ? '<span class="a-pill a-gray ivm-tc-def">Default On</span>' : ''}</span>`
      + `<span class="ivm-tc-prev">${esc(ivmTermPreview(t.body))}</span></span></label>`;
  }).join('');
}

/** ✅ Invoice Tasks: the follow-up the convert made. */
export function renderIvmTask(d: IvmData, s: IvmState): string {
  const due = ivmTaskDue(d, s);
  const head = '<div class="ivm-task-h"><span class="ivm-task-ic" aria-hidden="true">✅</span><h5 class="ivm-task-t" id="ivm-task-h">Invoice Tasks</h5>'
    + `<span class="ivm-task-c">${s.taskDone ? 0 : 1} pending · ${s.taskDone ? 1 : 0} done</span></div>`;
  if (s.taskDone) {
    return head + `<details class="ivm-task-done"><summary>Show 1 completed</summary><div class="ivm-task-drow">✓ ${esc(d.task.title)}</div></details>`;
  }
  return head + `<div class="ivm-task-row is-${due.status}"><button type="button" class="a-btn a-success a-btn-sm ivm-task-ok" data-ivm-taskdone title="Mark complete" aria-label="Mark complete: ${esc(d.task.title)}">✓</button>`
    + `<div class="ivm-task-main"><div class="ivm-task-title">${esc(d.task.title)}</div><div class="ivm-task-sub">${esc(due.text)} · For: 🧑‍💼 ${esc(d.task.owner)}</div></div>`
    + '<button type="button" class="a-btn a-outline a-btn-sm ivm-task-open" data-ivm-say="In the app, Open shows the task with its notes and history.">Open</button></div>';
}

/** 💳 Payments card (`paymentsHTML`): card and check numbers in grey, "Paid to date". */
export function renderIvmPays(d: IvmData, s: IvmState): string {
  const take = canTakePayment(ivmBalNow(d, s)) ? '<button type="button" class="a-btn a-success a-btn-sm" data-ivm-take>💰 Take Payment</button>' : '';
  const head = `<div class="ivm-pays-h"><h5 id="ivm-pays-h">💳 Payments</h5>${take}</div>`;
  if (!s.payments.length) return head + '<p class="ivm-nopay">No payments recorded yet.</p>';
  const rows = s.payments.map((p) => {
    const m = ivmPayMethod(p);
    return `<tr><td>${fmtDate(p.date)}</td><td>${esc(m.method)}${m.card ? `<span class="ivm-pm-card"> · ${esc(m.card)}</span>` : ''}${m.check ? `<span class="ivm-pm-chk">${esc(m.check)}</span>` : ''}</td><td class="r num ivm-green">${fmtMoney(p.amount)}</td></tr>`;
  }).join('');
  return head + '<div class="ivm-ptwrap"><table class="ivm-ptable" aria-labelledby="ivm-pays-h"><thead><tr><th scope="col">Date</th><th scope="col">Method</th><th scope="col" class="r">Amount</th></tr></thead>'
    + `<tbody>${rows}<tr class="ivm-ptd"><td colspan="2">Paid to date</td><td class="r num ivm-green">${fmtMoney(ivmPaid(s))}</td></tr></tbody></table></div>`;
}

// ------------------------------------------------------------- the phone --

export type IvmPhase = 'ssr' | 'ready' | 'processing' | 'done';

/** SALES REP(S) under the shop's details — the saved reps. */
export function renderIvmPhoneRep(d: IvmData, s: IvmState): string {
  const v = ivmPhoneReps(d, s);
  if (!v.reps.length) return '';
  const one = (r: { name: string; email: string }) => `<div class="ivm-q-rep-n">${esc(r.name)}</div><span class="ivm-q-rep-e">${esc(r.email)}</span>`;
  return `<div class="ivm-q-rep"><div class="ivm-q-rep-l">${v.label}</div>${one(v.reps[0]!)}${v.reps[1] ? `<div class="ivm-q-rep2">${one(v.reps[1])}</div>` : ''}</div>`;
}

/** Job notes + PAYMENT TERMS, and the totals down to DUE NOW (q `.bot`). */
export function renderIvmPhoneBot(d: IvmData, s: IvmState): string {
  const t = ivmPhoneTotals(d, s);
  const terms = s.saved.terms.trim() ? `<div class="ivm-q-pterms"><span class="ivm-q-lbl">PAYMENT TERMS</span>${esc(s.saved.terms)}</div>` : '';
  const rows = t.split
    ? `<div class="ivm-q-row"><span>Balance</span><span>${t.bal}</span></div><div class="ivm-q-row ivm-q-grand"><span>DUE NOW</span><span>${t.dueNow}</span></div><div class="ivm-q-row ivm-q-dnote"><span>${esc(t.note)}</span></div>`
    : `<div class="ivm-q-row ivm-q-grand"><span>BALANCE DUE</span><span>${t.bal}</span></div>`;
  return `<div class="ivm-q-jd"><div class="ivm-q-jdh">JOB NOTES</div><div class="ivm-q-jdb">${esc(d.jobNotes)}</div>${terms}</div>`
    + `<div class="ivm-q-totals"><div class="ivm-q-row"><span>Sales Tax</span><span>${t.tax}</span></div><div class="ivm-q-row ivm-q-grand"><span>TOTAL</span><span>${t.total}</span></div>`
    + `<div class="ivm-q-row"><span>Amount Paid</span><span>${t.paid}</span></div>${rows}</div>`;
}

/**
 * The PAYMENT card. 'ssr' is q.html's first paint (the page's own due, "Loading secure card form…");
 * from 'ready' on, the card form is up and — as in the app once the server replies — the amount
 * and button show what the card is charged (the stored total's due).
 */
export function renderIvmPhonePay(d: IvmData, s: IvmState, phase: IvmPhase, paidAmt = 0): string {
  const head = '<div class="ivm-q-payh">PAYMENT</div>';
  if (phase === 'done') {
    return head + `<div class="ivm-q-pay-done" data-ivm-paybox tabindex="-1"><div class="ivm-q-big">✓ Payment received — thank you!</div><div class="ivm-q-metax">${fmtMoney(paidAmt)} by card. This page will refresh shortly.</div></div>`;
  }
  const v = ivmPhonePay(d, s);
  if (v.kind === 'done') return head + '<div class="ivm-q-pay-done" data-ivm-paybox tabindex="-1"><div class="ivm-q-big">✓ Paid in Full</div><div class="ivm-q-metax">Thank you — no balance remains on this invoice.</div></div>';
  if (v.kind === 'none') return head + `<div class="ivm-q-pay-none" data-ivm-paybox tabindex="-1">No payment is due right now.<br>The remaining balance of <strong>${v.bal}</strong> ${esc(v.when)}.</div>`;
  if (v.kind === 'cardoff') return head + `<div class="ivm-q-pay-none" data-ivm-paybox tabindex="-1"><strong>${v.dueNow}</strong> is due now.<br>Online card payment isn’t available for this invoice — please contact us to pay at ${esc(d.shop.phone)}.</div>`;
  const live = phase !== 'ssr';
  const amt = live ? fmtMoney(v.charge) : v.dueNow;
  const el = live
    ? `<div class="ivm-q-el-demo">Stripe’s secure card form opens here in the app. This demo pays with a sample card, ${esc(cardLine(d))} — no card is charged.</div>`
    : '<div class="ivm-q-el-load">Loading secure card form…</div>';
  const btn = phase === 'processing' ? 'Processing…' : `💳 Pay ${amt} by Card`;
  return head + `<div class="ivm-q-pay-card" data-ivm-paybox tabindex="-1"><div class="ivm-q-due-row"><span class="ivm-q-due-lbl">Due Now</span><span class="ivm-q-due-amt">${amt}</span></div>`
    + `<div class="ivm-q-due-sub">${esc(v.note)}</div><div class="ivm-q-el">${el}</div>`
    + `<button type="button" class="ivm-q-pay-btn" data-ivm-paybtn${live && phase === 'ready' ? '' : ' disabled'}${phase === 'processing' ? ' aria-busy="true"' : ''}>${btn}</button>`
    + '<div class="ivm-q-pay-note">🔒 Secure card payment powered by Stripe</div></div>';
}

const cardLine = (d: IvmData): string => paymentCardLine({ cardBrand: d.card.brand, cardLast4: d.card.last4 });

/** PAYMENTS on the live invoice: "Credit Card (Online) · Visa ••••4242", "Check #2318". */
export function renderIvmPhonePays(s: IvmState): string {
  const ps = s.payments.filter((p) => p.amount !== 0);
  if (!ps.length) return '';
  return '<div class="ivm-q-sh" id="ivm-q-pays-h">PAYMENTS</div><div class="ivm-q-ltwrap"><table class="ivm-q-lt" aria-labelledby="ivm-q-pays-h"><thead><tr><th scope="col">Date</th><th scope="col">Type</th><th scope="col" class="num">Amount</th></tr></thead><tbody>'
    + ps.map((p) => `<tr><td>${esc(fmtDate(p.date))}</td><td>${esc(paymentTypeLabel(p))}</td><td class="num">${fmtMoney(p.amount)}</td></tr>`).join('')
    + '</tbody></table></div>';
}

/** One phone line for the lines table (q `__qRenderSec`, bundles as bold "Name — Areas: …" rows). */
export function renderIvmPhoneLines(d: IvmData): string {
  return d.bundles.map((b) => `<tr class="ivm-q-bnd"><td>${esc(b.name)}${b.areas ? ` — Areas: ${esc(b.areas)}` : ''}</td><td></td><td></td><td></td><td></td><td></td></tr>`
    + b.lines.map((l) => `<tr class="ivm-q-ln"><td>${esc(l.name)}</td><td>${esc(l.desc)}</td><td class="num">${esc(fmtNum(l.qty))}</td><td class="num">${esc(l.uom)}</td><td class="num">${fmtMoney(l.rate)}</td><td class="num">${fmtMoney(l.amount)}</td></tr>`).join('')).join('');
}

// ------------------------------------------------------------- the island --

const TASK_DONE = 'Done: IN-5981 is paid in full — deposit by card, balance by check.';

export function initInvoiceModules(): void {
  document.querySelectorAll<HTMLElement>('[data-ivm]').forEach(initOne);
}

function initOne(root: HTMLElement): void {
  if (root.dataset.ivmReady) return;
  root.dataset.ivmReady = '1';
  const dataEl = root.querySelector('[data-ivm-data]');
  if (!dataEl) return;
  const d = JSON.parse(dataEl.textContent || '{}') as IvmData;
  let s = ivmInitialState(d);

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const pill = $('[data-ivm-pill]');
  const act = $('[data-ivm-act]');
  const finalBtn = $<HTMLButtonElement>('[data-ivm-final]');
  const dueBtn = $<HTMLButtonElement>('[data-ivm-duebtn]');
  const brk = $('[data-ivm-break]');
  const cardBtn = $<HTMLButtonElement>('[data-ivm-card]');
  const saveBtn = $<HTMLButtonElement>('[data-ivm-save]');
  const rep = $<HTMLSelectElement>('[data-ivm-rep]');
  const rep2 = $<HTMLSelectElement>('[data-ivm-rep2]');
  const terms = $<HTMLSelectElement>('[data-ivm-terms]');
  const dueRows = $('[data-ivm-duerows]');
  const tcBox = $('[data-ivm-tc]');
  const pct = $<HTMLInputElement>('[data-ivm-pct]');
  const upfront = $('[data-ivm-upfront]');
  const taskBox = $('[data-ivm-task]');
  const pays = $('[data-ivm-pays]');
  const age = $<HTMLInputElement>('[data-ivm-age]');
  const clock = $('[data-ivm-clock]');
  const pRep = $('[data-ivm-prep]');
  const pBot = $('[data-ivm-pbot]');
  const pPay = $('[data-ivm-ppay]');
  const pPays = $('[data-ivm-ppays]');
  const phoneScroll = $('[data-ivm-pscroll]');
  const phoneScreen = $('[data-ivm-pscreen]');
  const liveCap = $('[data-ivm-livecap]');
  const unsaved = $('[data-ivm-unsaved]');
  const qToast = $('[data-ivm-qtoast]');
  const body = $('[data-ivm-body]');
  const dlg = $<HTMLDialogElement>('[data-ivm-dlg]');
  const toastEl = $('[data-ivm-toast]');
  const live = $('[data-ivm-live]');
  const task = $('[data-task]');
  const reset = $<HTMLButtonElement>('[data-ivm-reset]');
  const taskText = task.textContent || '';

  // The live invoice: 'ready' once the card form is up; a card payment shows its thank-you until
  // the page refreshes (4 s, q.html), drawn from the state it loaded with.
  let phase: IvmPhase = 'ready';
  let phoneState: IvmState | null = null;
  let paidAmt = 0;
  let payTimer = 0;
  let refreshTimer = 0;

  const fx = { smooth: false, open: (_el: Element) => {}, flash: (_el: Element | null) => {} };
  gsap.matchMedia().add({ motion: '(prefers-reduced-motion: no-preference)', reduce: '(prefers-reduced-motion: reduce)' }, (ctx) => {
    const { motion } = ctx.conditions as { motion: boolean };
    fx.smooth = motion;
    if (!motion) { fx.open = () => {}; fx.flash = () => {}; return; }
    fx.open = (box) => { gsap.fromTo(box, { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' }); };
    fx.flash = (el) => { if (el) gsap.fromTo(el, { backgroundColor: 'rgba(0,116,211,.16)' }, { backgroundColor: 'rgba(0,116,211,0)', duration: 0.9, ease: 'power1.out', clearProps: 'backgroundColor' }); };
  });

  const toast = appToaster(toastEl, dlg);
  let liveTimer = 0;
  function announce(msg: string): void {
    window.clearTimeout(liveTimer);
    live.textContent = '';
    liveTimer = window.setTimeout(() => { live.textContent = msg; }, 80);
  }
  // q.html's own toast (dark pill, top centre of the page) for the phone's Download PDF.
  let qTimer = 0;
  function phoneToast(msg: string): void {
    window.clearTimeout(qTimer);
    qToast.textContent = msg;
    qToast.classList.add('is-on');
    qTimer = window.setTimeout(() => qToast.classList.remove('is-on'), 3000);
    announce(msg);
  }

  /** Scroll the phone's own screen (never the page) so `first` … `last` is in view. */
  function phoneReveal(first: Element | null, last: Element | null = first): void {
    if (!first || !last) return;
    const sc = phoneScroll;
    const origin = sc.getBoundingClientRect().top - sc.scrollTop;
    const top = first.getBoundingClientRect().top - origin;
    const h = last.getBoundingClientRect().bottom - origin - top;
    const cur = sc.scrollTop;
    const vh = sc.clientHeight;
    let target = cur;
    if (top < cur + 8 || h > vh - 24) target = top - 12;
    else if (top + h > cur + vh - 8) target = top + h - vh + 12;
    target = Math.max(0, Math.min(target, sc.scrollHeight - vh));
    if (Math.abs(target - cur) > 2) sc.scrollTo({ top: target, behavior: fx.smooth ? 'smooth' : 'auto' });
  }

  const phoneOf = (): IvmState => phoneState ?? s;
  /** What the PAYMENT card says, as one key — so a change can be shown. */
  const payKey = (): string => `${phase}|${JSON.stringify(ivmPhonePay(d, phoneOf()))}`;
  function showPayChange(): void {
    const box = pPay.querySelector('[data-ivm-paybox]');
    phoneReveal(pPay.querySelector('.ivm-q-payh'), box);
    fx.flash(box);
    liveCap.classList.remove('is-sync');
    void liveCap.offsetWidth;
    liveCap.classList.add('is-sync');
  }

  function renderPhone(): void {
    const ps = phoneOf();
    const focusedPay = pPay.contains(document.activeElement);
    pRep.innerHTML = renderIvmPhoneRep(d, ps);
    pBot.innerHTML = renderIvmPhoneBot(d, ps);
    pPay.innerHTML = renderIvmPhonePay(d, ps, phase, paidAmt);
    pPays.innerHTML = renderIvmPhonePays(ps);
    if (focusedPay) {
      const btn = pPay.querySelector<HTMLButtonElement>('[data-ivm-paybtn]');
      (btn && !btn.disabled ? btn : pPay.querySelector<HTMLElement>('[data-ivm-paybox]'))?.focus({ preventScroll: true });
    }
  }

  function render(): void {
    const st = ivmStatus(d, s);
    pill.className = `${ivmPillClass(st)} ivm-pill`;
    pill.textContent = ivmStatusLabel(st);
    const hadTake = act.contains(document.activeElement);
    act.innerHTML = withAppIcons(renderIvmAct(d, s));
    if (hadTake) act.querySelector<HTMLElement>('[data-ivm-take], [data-ivm-paidtext]')?.focus({ preventScroll: true });
    dueBtn.innerHTML = withAppIcons(renderIvmHeadDue(d, s));
    if (!brk.hidden) brk.innerHTML = renderIvmBreak(d, s);
    finalBtn.classList.toggle('is-final', s.final);
    finalBtn.setAttribute('aria-pressed', String(s.final));
    finalBtn.textContent = `${s.final ? '☑' : '☐'} Final Invoice`;
    cardBtn.classList.toggle('card-off', s.cardOff);
    cardBtn.setAttribute('aria-checked', String(!s.cardOff));
    cardBtn.title = cardTitle(s.cardOff);
    if (rep.value !== s.b.rep) rep.value = s.b.rep;
    if (rep2.value !== s.b.rep2) rep2.value = s.b.rep2;
    if (terms.value !== s.b.terms) terms.value = s.b.terms;
    const dnFocused = dueRows.contains(document.activeElement);
    dueRows.innerHTML = withAppIcons(renderIvmDueRows(d, s));
    if (dnFocused) dueRows.querySelector<HTMLElement>('[data-ivm-dnbtn]')?.focus({ preventScroll: true });
    tcBox.querySelectorAll<HTMLInputElement>('[data-tc]').forEach((cb) => {
      const on = !!s.b.tc[Number(cb.dataset.tc)];
      cb.checked = on;
      cb.closest('.ivm-tc-row')?.classList.toggle('is-on', on);
    });
    if (document.activeElement !== pct && Number(pct.value) !== s.b.pct) pct.value = String(s.b.pct);
    upfront.innerHTML = withAppIcons(esc(ivmUpfront(d, s)));
    const taskFocus = taskBox.contains(document.activeElement);
    const openDone = !!taskBox.querySelector('details[open]');
    taskBox.innerHTML = withAppIcons(renderIvmTask(d, s));
    if (openDone) taskBox.querySelector('details')?.setAttribute('open', '');
    if (taskFocus) taskBox.querySelector<HTMLElement>('summary, [data-ivm-taskdone]')?.focus({ preventScroll: true });
    const payFocus = pays.contains(document.activeElement);
    pays.innerHTML = withAppIcons(renderIvmPays(d, s));
    if (payFocus) (pays.querySelector<HTMLElement>('[data-ivm-take]') ?? act.querySelector<HTMLElement>('[data-ivm-take], [data-ivm-paidtext]'))?.focus({ preventScroll: true });
    if (Number(age.value) !== s.age) age.value = String(s.age);
    clock.textContent = ivmClockText(d, s);
    age.setAttribute('aria-valuetext', ivmClockText(d, s));
    unsaved.hidden = !ivmDirty(s);
    renderPhone();
    reset.hidden = !(s.payments.length || s.final || s.cardOff || s.adjust != null || s.age || s.versions || ivmDirty(s) || s.taskDone);
    const paid = st === 'paid';
    task.classList.toggle('is-done', paid);
    task.textContent = paid ? TASK_DONE : taskText;
  }

  /** Re-render; when what the customer is asked for changed, show it on the phone; tell screen readers. */
  let viewTimer = 0;
  function changed(prefix = '', speakPhone = true): void {
    const before = payKey();
    render();
    if (payKey() !== before) showPayChange();
    window.clearTimeout(viewTimer);
    viewTimer = window.setTimeout(() => announce(`${prefix}${speakPhone ? ivmPhoneText(d, phoneOf()) : ''}`), 350);
  }
  const screenText = (): string => {
    const v = ivmHeadDue(d, s);
    return `Invoice screen: ${v.cap} ${v.amount}, ${v.sub}. `;
  };

  /** Move the demo clock to a step's story day (never back); returns words for the announcement. */
  function toStepDay(step: 'deposit' | 'final' | 'balance'): string {
    const age = ivmStepAge(d, s, step);
    if (age === s.age) return '';
    const from = ivmToday(d, s);
    s.age = age;
    return `Demo clock moved ${fmtWeekdayShort(from)} → ${fmtWeekdayShort(ivmToday(d, s))}. `;
  }

  // ---- header ----
  finalBtn.addEventListener('click', () => {
    const moved = s.final ? '' : toStepDay('final');
    s.final = !s.final;
    const msg = finalToast(d.number, s.final);
    changed(`${moved}${msg}. `);
    toast(msg);
  });
  cardBtn.addEventListener('click', () => {
    s.cardOff = !s.cardOff;
    const msg = cardToast(d.number, s.cardOff);
    changed(`${msg}. `);
    toast(msg);
  });
  saveBtn.addEventListener('click', () => {
    // saveInvoiceVersion: flush the builder's edits, then snapshot a version (the last 3 kept).
    s.saved = { ...s.b, tc: [...s.b.tc] };
    s.versions = Math.min(3, s.versions + 1);
    const msg = savedToast(s.versions);
    changed(`${msg}. `);
    toast(msg);
  });
  let dueHover: ReturnType<typeof hoverOpen> | null = null;
  function setBreak(open: boolean): void {
    if (!open) dueHover?.reset();
    brk.hidden = !open;
    dueBtn.setAttribute('aria-expanded', String(open));
    if (open) brk.innerHTML = renderIvmBreak(d, s);
  }
  // Opens on hover too (the WO's GRAND TOTAL works the same way); a click pins or closes it.
  dueHover = hoverOpen({ zone: dueBtn.parentElement!, button: dueBtn, isOpen: () => !brk.hidden, open: () => setBreak(true), close: () => setBreak(false) });
  dueBtn.addEventListener('click', () => { if (dueHover?.onClick() !== 'pin') setBreak(brk.hidden); });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !brk.hidden && !dlg.open) { setBreak(false); dueBtn.focus({ preventScroll: true }); }
  });
  document.addEventListener('pointerdown', (e) => {
    if (brk.hidden) return;
    const t = e.target as Node;
    if (!brk.contains(t) && !dueBtn.contains(t)) setBreak(false);
  });

  // ---- builder edits (the screen follows at once; the live invoice on Save) ----
  terms.addEventListener('change', () => {
    s.b.terms = terms.value;
    changed(`Payment terms ${s.b.terms || 'cleared'} — not saved yet. ${screenText()}`, false);
  });
  pct.addEventListener('change', () => {
    // ibSetDownPayment stores +value (blank → 0); the field's own range is 0–100.
    const n = Number(pct.value);
    s.b.pct = Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
    pct.value = String(s.b.pct);
    changed(`Down payment ${s.b.pct}% — not saved yet. ${ivmUpfront(d, s).replace('→ ', '')}. ${screenText()}`, false);
  });
  rep.addEventListener('change', () => { s.b.rep = rep.value; changed('Sales rep changed — not saved yet. ', false); });
  rep2.addEventListener('change', () => { s.b.rep2 = rep2.value; changed('Sales rep 2 changed — not saved yet. ', false); });
  tcBox.addEventListener('change', (e) => {
    const cb = (e.target as HTMLElement).closest<HTMLInputElement>('[data-tc]');
    if (!cb) return;
    s.b.tc[Number(cb.dataset.tc)] = cb.checked;
    changed(`${d.tcs[Number(cb.dataset.tc)]!.title} ${cb.checked ? 'on' : 'off'} the PDF — not saved yet.`, false);
  });
  age.addEventListener('input', () => {
    s.age = Math.max(0, Math.min(IVM_MAX_AGE, Math.round(Number(age.value) || 0)));
    changed(`${ivmClockText(d, s)}. ${screenText()}`);
  });

  // ---- clicks: Take Payment, due now, task, honest notes ----
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const say = t.closest<HTMLElement>('[data-ivm-say]');
    if (say && root.contains(say)) {
      const msg = say.dataset.ivmSay!;
      if (say.closest('[data-ivm-pscreen]')) phoneToast(msg);
      else { toast(msg, 'info'); announce(msg); }
      return;
    }
    if (t.closest('[data-ivm-take]')) { openTakePayment(); return; }
    if (t.closest('[data-ivm-dnbtn]')) { openDueNow(); return; }
    if (t.closest('[data-ivm-taskdone]')) {
      s.taskDone = true;
      const msg = `✅ Task completed: ${d.task.title}`;
      render();
      taskBox.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true });
      toast(msg);
      announce(msg);
      return;
    }
    const payBtn = t.closest<HTMLButtonElement>('[data-ivm-paybtn]');
    if (payBtn && !payBtn.disabled) payByCard();
  });

  // The job-notes toolbar: one tab stop, arrows move (role=toolbar).
  root.querySelectorAll<HTMLElement>('[role="toolbar"]').forEach((bar) => {
    bar.addEventListener('keydown', (e) => {
      const k = e.key;
      if (k !== 'ArrowRight' && k !== 'ArrowLeft' && k !== 'Home' && k !== 'End') return;
      const items = Array.from(bar.querySelectorAll<HTMLElement>('button'));
      const cur = items.indexOf(document.activeElement as HTMLElement);
      if (cur < 0) return;
      e.preventDefault();
      const next = k === 'Home' ? 0 : k === 'End' ? items.length - 1 : (cur + (k === 'ArrowRight' ? 1 : items.length - 1)) % items.length;
      items.forEach((b, i) => { b.tabIndex = i === next ? 0 : -1; });
      items[next]!.focus();
    });
  });

  // ---- the customer pays the deposit (or the balance) by card on the live invoice ----
  function payByCard(): void {
    if (ivmPhonePay(d, s).kind !== 'card' || phase !== 'ready') return;
    // The customer pays on the story's day for this payment (the deposit Fri, the balance Mon).
    const moved = toStepDay(ivmPayStep(s));
    if (moved) { render(); announce(moved); }
    const v = ivmPhonePay(d, s);
    if (v.kind !== 'card') return;
    phase = 'processing';
    renderPhone();
    pPay.querySelector<HTMLElement>('[data-ivm-paybox]')?.focus({ preventScroll: true });
    announce('Processing the card payment…');
    payTimer = window.setTimeout(() => {
      // The charge is the server's (the stored total); the webhook writes the payment row.
      // Re-read what is owed now: never charge past the balance (Take Payment is held while this runs).
      const now = ivmPhonePay(d, s);
      const charge = now.kind === 'card' ? Math.min(v.charge, Math.max(0, ivmBalNow(d, s))) : 0;
      if (!(charge > 0)) { phase = 'ready'; changed('Nothing is due on the live invoice any more — the card was not charged. '); return; }
      const before = { ...s, payments: [...s.payments] };
      const pay: IvmPay = { amount: round2(charge), method: d.card.method, date: ivmToday(d, s), cardBrand: d.card.brand, cardLast4: d.card.last4 };
      s.payments.push(pay);
      paidAmt = pay.amount;
      phoneState = before;
      phase = 'done';
      render();
      pPay.querySelector<HTMLElement>('[data-ivm-paybox]')?.focus({ preventScroll: true });
      fx.flash(dueBtn);
      fx.flash(pays);
      const hd = ivmHeadDue(d, s);
      announce(`Payment received — ${d.customer} paid ${fmtMoney(pay.amount)} by card (${cardLine(d)}). On the invoice screen: ${ivmStatusLabel(ivmStatus(d, s))}, ${hd.cap} ${hd.amount}, ${hd.sub}.`);
      refreshTimer = window.setTimeout(() => {
        // q.html reloads 4 s after a payment: the page now reads the new balance.
        phoneState = null;
        phase = 'ready';
        changed('The live invoice refreshed. ');
      }, 4000);
    }, 900);
  }

  // ---- dialogs: Take Payment and Amount due now (native modal <dialog> inside the .app) ----
  let opener: HTMLElement | null = null;
  function closeModal(focusEl?: HTMLElement | null): void {
    if (!dlg.open) return;
    dlg.close();
    dlg.innerHTML = '';
    const back = focusEl ?? (opener && opener.isConnected ? opener : null)
      ?? root.querySelector<HTMLElement>('[data-ivm-dnbtn]') ?? root.querySelector<HTMLElement>('[data-ivm-take], [data-ivm-paidtext]');
    back?.focus({ preventScroll: true });
    opener = null;
  }
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeModal(); });
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) closeModal(); });
  function openDlg(html: string, labelId: string, width: string): HTMLElement {
    const active = document.activeElement as HTMLElement | null;
    opener = active && root.contains(active) ? active : null;
    setBreak(false);
    dlg.setAttribute('aria-labelledby', labelId);
    dlg.style.setProperty('--dlg-w', width);
    dlg.innerHTML = `<div class="a-dlg">${withAppIcons(html)}</div>`;
    dlg.showModal();
    const box = dlg.querySelector<HTMLElement>('.a-dlg')!;
    fx.open(box);
    return box;
  }

  function openTakePayment(): void {
    // The step's story day first (the deposit Fri Dec 18; the balance by check Mon Dec 28).
    const moved = toStepDay(ivmPayStep(s));
    if (moved) { render(); announce(moved); }
    const v = ivmTakeView(d, s);
    const methods = RECORD_PAYMENT_METHODS.map((m) => `<option>${m}</option>`).join('');
    const box = openDlg(`
      <div class="a-dlg-h"><h4 id="ivm-tp-h">💰 Take Payment — ${esc(d.number)}</h4><button type="button" class="a-x" data-close aria-label="Close">✕</button></div>
      <div class="a-dlg-b">
        <div class="ivm-tp-strip"><div class="ivm-tp-strip-t"><div><strong>Due now: <span class="num" data-tp-due>${fmtMoney(v.dueNow)}</span></strong> <span class="ivm-tp-dot">·</span> Balance <span class="num">${fmtMoney(v.bal)}</span></div><div class="ivm-tp-note">${esc(v.note)}</div></div>${v.split ? `<div class="ivm-tp-quick"><button type="button" class="a-btn a-outline a-btn-sm" data-tp-set="${v.dueNow}">Due now</button><button type="button" class="a-btn a-outline a-btn-sm" data-tp-set="${v.bal}">Full balance</button></div>` : ''}</div>
        <div class="a-tabs ivm-tp-tabs" role="tablist" aria-label="How the payment is taken"><button type="button" class="a-tab ivm-tp-tab" role="tab" id="ivm-tab-rec" aria-selected="true" aria-controls="ivm-pane-rec" data-tp-tab="rec">📝 Record Payment</button><button type="button" class="a-tab ivm-tp-tab" role="tab" id="ivm-tab-card" aria-selected="false" aria-controls="ivm-pane-card" data-tp-tab="card" tabindex="-1">💳 Charge Card</button></div>
        <div id="ivm-pane-rec" role="tabpanel" aria-labelledby="ivm-tab-rec" class="ivm-tp-pane">
        <div class="a-field"><label for="ivm-tp-amt">Amount</label><input class="a-input num" id="ivm-tp-amt" type="number" step="0.01" min="0" max="${Math.max(0, v.bal).toFixed(2)}" inputmode="decimal" value="${v.amount.toFixed(2)}" aria-describedby="ivm-tp-err"><p class="ivm-tp-err" id="ivm-tp-err" role="alert" hidden></p></div>
        <div class="a-field"><label for="ivm-tp-method">Method</label><select class="a-select" id="ivm-tp-method">${methods}</select></div>
        <div class="a-field" data-tp-chk hidden><label for="ivm-tp-chk">Check #</label><input class="a-input" id="ivm-tp-chk" type="text" placeholder="e.g. 1042" autocomplete="off"></div>
        <div class="a-field"><label for="ivm-tp-date">Date</label><input class="a-input" id="ivm-tp-date" type="date" value="${ivmToday(d, s)}"></div>
        </div>
        <div id="ivm-pane-card" role="tabpanel" aria-labelledby="ivm-tab-card" class="ivm-tp-pane" hidden>
          <div class="ivm-tp-cardrow"><div class="ivm-tp-cardcol"><label class="a-label" for="ivm-tp-camt">Amount</label><span class="ivm-tp-camt"><span aria-hidden="true">$</span><input class="a-input num" id="ivm-tp-camt" type="number" step="0.01" min="0.50" inputmode="decimal" value="${Math.max(0.5, v.amount).toFixed(2)}"></span></div>
          <div class="ivm-tp-cardcol"><span class="a-label">Customer</span><div class="ivm-tp-cname">${esc(d.customer)}</div>${d.email ? `<div class="ivm-tp-cmail">${esc(d.email)}</div>` : ''}</div></div>
          <div class="ivm-tp-cardbox"><p>${esc(CARD_CHARGE_NOTE)}</p></div>
        </div>
      </div>
      <div class="a-dlg-f"><button type="button" class="a-btn a-outline" data-close>Cancel</button><button type="button" class="a-btn a-primary" data-tp-save>Record Payment</button></div>`, 'ivm-tp-h', '560px');
    const amtIn = box.querySelector<HTMLInputElement>('#ivm-tp-amt')!;
    const method = box.querySelector<HTMLSelectElement>('#ivm-tp-method')!;
    const chkRow = box.querySelector<HTMLElement>('[data-tp-chk]')!;
    const saveBtn = box.querySelector<HTMLButtonElement>('[data-tp-save]')!;
    const errEl = box.querySelector<HTMLElement>('#ivm-tp-err')!;
    amtIn.addEventListener('input', () => { if (!errEl.hidden) { errEl.hidden = true; errEl.textContent = ''; amtIn.removeAttribute('aria-invalid'); } });
    amtIn.focus({ preventScroll: true });
    amtIn.select();
    // payToggleCheckNo: the Check # field shows only for a check.
    method.addEventListener('change', () => { chkRow.hidden = method.value !== 'Check'; });
    const tabs = Array.from(box.querySelectorAll<HTMLButtonElement>('[data-tp-tab]'));
    const setTab = (k: string, focus = false): void => {
      tabs.forEach((t) => { const on = t.dataset.tpTab === k; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; if (on && focus) t.focus(); });
      box.querySelector<HTMLElement>('#ivm-pane-rec')!.hidden = k !== 'rec';
      box.querySelector<HTMLElement>('#ivm-pane-card')!.hidden = k !== 'card';
      saveBtn.innerHTML = withAppIcons(k === 'rec' ? 'Record Payment' : '💳 Charge Card');
      saveBtn.disabled = k !== 'rec';
    };
    box.querySelector('[role="tablist"]')!.addEventListener('keydown', (e) => {
      const k = (e as KeyboardEvent).key;
      if (k === 'ArrowRight' || k === 'ArrowLeft') { e.preventDefault(); const cur = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true'); setTab(tabs[(cur + 1) % 2]!.dataset.tpTab!, true); }
    });
    box.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      if (b.matches('[data-close]')) { closeModal(); return; }
      if (b.matches('[data-tp-tab]')) { setTab(b.dataset.tpTab!); return; }
      if (b.matches('[data-tp-set]')) {
        // _takePaySetAmt: rounded, never below zero; the card's amount never below $0.50.
        const n = Math.max(0, round2(Number(b.dataset.tpSet)));
        amtIn.value = n.toFixed(2);
        box.querySelector<HTMLInputElement>('#ivm-tp-camt')!.value = Math.max(0.5, n).toFixed(2);
        amtIn.focus();
        return;
      }
      if (!b.matches('[data-tp-save]')) return;
      const warn = (msg: string): void => { toast(msg, 'warning'); announce(msg); amtIn.focus(); };
      // A card payment still going through on the live invoice: wait for it, then the balance is re-read.
      if (phase === 'processing') { warn('A card payment is going through on the live invoice — wait a moment, then try again.'); return; }
      // recordPayment: rounded to the cent first; nothing or ≤ 0 is refused.
      const amt = paymentAmount(amtIn.value);
      if (amt === null) { warn(ENTER_VALID_AMOUNT); return; }
      const over = ivmOverpayRefusal(d, s, amt);
      if (over) { errEl.textContent = over; errEl.hidden = false; amtIn.setAttribute('aria-invalid', 'true'); amtIn.focus(); amtIn.select(); return; }
      const chk = box.querySelector<HTMLInputElement>('#ivm-tp-chk')!.value.trim();
      const day = box.querySelector<HTMLInputElement>('#ivm-tp-date')!.value as ISODate;
      const pay: IvmPay = { amount: amt, method: method.value, date: day || ivmToday(d, s) };
      if (pay.method === 'Check' && chk) pay.checkNumber = chk;
      const before = payKey();
      s.payments.push(pay);
      const st = ivmStatus(d, s);
      render();
      if (payKey() !== before) showPayChange();
      closeModal(root.querySelector<HTMLElement>(st === 'paid' ? '[data-ivm-paidtext]' : '[data-ivm-take]'));
      const msg = paymentRecordedToast(pay.amount, d.number);
      toast(msg);
      const hd = ivmHeadDue(d, s);
      announce(`${msg}. ${ivmStatusLabel(st)}: ${hd.cap} ${hd.amount}, ${hd.sub}. ${ivmPhoneText(d, phoneOf())}`);
    });
    amtIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveBtn.click(); } });
  }

  function openDueNow(): void {
    // openDueNowModal: a Final invoice always asks the whole balance.
    if (s.final) { toast(DUE_NOW_FINAL_TOAST, 'warning'); announce(DUE_NOW_FINAL_TOAST); return; }
    const due = ivmDue(d, s);
    const box = openDlg(`
      <div class="a-dlg-h"><h4 id="ivm-dn-h">Amount due now</h4><button type="button" class="a-x" data-close aria-label="Close">✕</button></div>
      <div class="a-dlg-b">
        <p class="ivm-dn-line">${esc(d.number)} · the terms ask for <strong>${fmtMoney(due.termsDueNow)}</strong> now · balance <strong>${fmtMoney(due.bal)}</strong></p>
        <div class="a-field"><label for="ivm-dn-amt">Due now</label><input class="a-input num" id="ivm-dn-amt" type="number" step="0.01" min="0" max="${Math.max(0, due.bal).toFixed(2)}" inputmode="decimal" value="${due.dueNow.toFixed(2)}" aria-describedby="ivm-dn-help ivm-dn-err"></div>
        <p class="ivm-dn-help" id="ivm-dn-help">The balance stays ${fmtMoney(due.bal)}. What is not due now is due on the final invoice.</p>
        <p class="ivm-dn-err" id="ivm-dn-err" role="alert" hidden></p>
      </div>
      <div class="a-dlg-f ivm-dn-f">${due.adjust ? `<button type="button" class="a-btn a-outline" data-dn-reset>Follow the terms (${fmtMoney(due.termsDueNow)})</button>` : '<span></span>'}<div class="ivm-dn-fr"><button type="button" class="a-btn a-outline" data-close>Cancel</button><button type="button" class="a-btn a-primary" data-dn-save>Save</button></div></div>`, 'ivm-dn-h', '440px');
    const amtIn = box.querySelector<HTMLInputElement>('#ivm-dn-amt')!;
    const err = box.querySelector<HTMLElement>('#ivm-dn-err')!;
    amtIn.focus({ preventScroll: true });
    amtIn.select();
    const save = (resetTerms: boolean) => {
      const v = resetTerms ? null : amtIn.value.trim();
      if (!resetTerms && v === '') { err.textContent = DUE_NOW_EMPTY; err.hidden = false; amtIn.focus(); return; }
      const r = ivmSetDueNow(d, s, v);
      if ('error' in r) { err.textContent = r.error; err.hidden = false; amtIn.focus(); return; }
      const before = payKey();
      s.adjust = r.adjust;
      render();
      if (payKey() !== before) showPayChange();
      closeModal();
      const msg = ivmDueNowToast(d.number, r);
      toast(msg);
      announce(`${msg}. ${ivmPhoneText(d, phoneOf())}`);
    };
    box.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      if (b.matches('[data-close]')) closeModal();
      else if (b.matches('[data-dn-save]')) save(false);
      else if (b.matches('[data-dn-reset]')) save(true);
    });
    amtIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(false); } });
  }

  reset.addEventListener('click', () => {
    window.clearTimeout(payTimer);
    window.clearTimeout(refreshTimer);
    closeModal(age);
    setBreak(false);
    s = ivmInitialState(d);
    phase = 'ready';
    phoneState = null;
    paidAmt = 0;
    render();
    phoneScroll.scrollTop = 0;
    body.scrollTop = 0;
    announce(`Started over. ${screenText()}${ivmPhoneText(d, s)}`);
    age.focus({ preventScroll: true });
  });

  // The customer's page is laid out at a 390 px phone viewport (the reference renders') and zoomed
  // to the drawn screen — CSS zoom below 1 re-lays the text out at size, it is never scaled up.
  const fitPhone = () => {
    const w = phoneScroll.clientWidth;
    if (w > 0) phoneScreen.style.setProperty('--ivm-qz', String(Math.min(1, Math.floor((w / 390) * 10000) / 10000)));
  };
  fitPhone();
  if ('ResizeObserver' in window) new ResizeObserver(fitPhone).observe(phoneScroll);

  render();
  root.classList.add('is-live');
}

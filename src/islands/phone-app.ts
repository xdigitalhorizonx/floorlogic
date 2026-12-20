// The live phone in "On the road": the FloorLogic phone app, run on the build's sample shop.
// The page draws the Calendar; this takes over when the section comes near, fetches every other
// screen (/phone-app/screens.json, drawn at build time from the app's own code) and does what the
// app does with them: the tab menus, the + sheet, Back, filters, search, the calendar, Caspar.
// Anything that would save, send, call or leave the page says what it does in the app instead.
// Behaviour follows mobile.js 2f5ba24 (M.go / M.tab / M.back, popMenu, sheet, searchTab, toast).
import { calendarMain, shiftMonth, type Scope } from '../lib/phone-app/view';
import { CAPTION, dayAnnouncement, menuHtml, navMemory, payloadProblem, sheetHtml, sidewaysWheel } from '../lib/phone-app/chrome';
import type { PhonePayload } from '../lib/phone-app/render';

/** Back from a page opened straight from a tab goes to its list (mobile.js M.back). */
const PARENT: Readonly<Record<string, string>> = { lead: 'leads', customer: 'customers', quote: 'quotes', 'work-order': 'work-orders', invoice: 'invoices', stock: 'inventory', more: 'calendar' };
/** The menu choice a screen belongs to (the tick in the tab's menu). */
const MENU_OF: Readonly<Record<string, string>> = { lead: 'leads', customer: 'customers', quote: 'quotes', 'work-order': 'work-orders', invoice: 'invoices', stock: 'inventory' };
/** index.html _gsAbbr: a street word typed short finds it written long, and back. */
const GS_ABBR: Readonly<Record<string, string>> = { st: 'street', str: 'street', ave: 'avenue', av: 'avenue', rd: 'road', roa: 'road', dr: 'drive', drv: 'drive', dri: 'drive', ln: 'lane', lan: 'lane', ct: 'court', crt: 'court', cir: 'circle', circ: 'circle', blvd: 'boulevard', blv: 'boulevard', boul: 'boulevard', pkwy: 'parkway', pky: 'parkway', hwy: 'highway', pl: 'place', pla: 'place', ter: 'terrace', terr: 'terrace', trl: 'trail', sq: 'square', wy: 'way', n: 'north', s: 'south', e: 'east', w: 'west', ne: 'northeast', nw: 'northwest', se: 'southeast', sw: 'southwest', apt: 'unit', ste: 'unit', suite: 'unit', bldg: 'building', fl: 'floor', rm: 'room' };
const ACT = '[data-go],[data-toast],[data-seg],[data-sheet],[data-menu],[data-caspar],[data-tab],[data-close],[data-back],[data-cal],[data-csp-close],[data-csp-side],[data-csp-type],.m-scrim,.m-pop-i';
// (a[href] only: the icons' <use href> are not stops.)
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const MONEY = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n: number) => '$' + MONEY.format(n);
const baseName = (key: string) => key.split(/[/?]/)[0];
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const shown = (el: HTMLElement) => el.getClientRects().length > 0;

// ------------------------------------------------------------------ search --
/** index.html _searchHit (leads, customers, calls, quotes, work orders, invoices): every word typed
 *  is in some field; street words count short or long; digits find a phone however it's written. */
function recordHit(q: string, dq: string): boolean {
  const toks: Array<[string, string]> = [];
  q.toLowerCase().split(/\s+/).forEach((ch) => {
    const w = ch.split(/[^a-z0-9]+/).filter(Boolean);
    if (!w.length) return;
    if (ch.includes('&') && w.length > 1) toks.push([w.join(' '), w.map((x) => GS_ABBR[x] || x).join(' ')]);
    else w.forEach((x) => toks.push([x, GS_ABBR[x] || x]));
  });
  if (!toks.length) return false;
  const fields = dq.split('|');
  const qs = q.trim(), qd = qs.replace(/\D/g, '');
  if (qd.length >= 3 && /^[\d\s().+-]+$/.test(qs) && fields.some((f) => f[0] === '#' && f.includes(qd))) return true;
  const tokIn = (norm: string, t: string) => (t.length === 1 || t.includes(' ') ? (' ' + norm).includes(' ' + t) : norm.includes(t));
  return toks.every((t) => fields.some((f) => f[0] !== '#' && (tokIn(f, t[0]) || tokIn(f, t[1]))));
}
/** index.html _qbQueryHit (stock, purchase orders): every word is in the text, or typed solid
 *  where the code has spaces or dashes ("af04" finds "AF 04"). */
function productHit(q: string, hay: string): boolean {
  const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!toks.length) return false;
  return toks.every((t) => {
    if (hay.includes(t)) return true;
    const s = t.replace(/-/g, '');
    return s.length >= 2 && !/[^a-z0-9]/.test(s) && new RegExp('(?:^|[^a-z0-9])' + s.split('').join('[ -]*')).test(hay);
  });
}
const rowHit = (q: string, el: HTMLElement) => (el.dataset.pq != null ? productHit(q, el.dataset.pq) : recordHit(q, el.dataset.q || ''));

/** The line over a list, added up again over what a search found (the app redraws it so). */
function sumLine(kind: string, rows: HTMLElement[]): string {
  const n = rows.length, pl = n === 1 ? '' : 's';
  const s = (k: number) => rows.reduce((t, r) => t + (Number((r.dataset.s || '').split(',')[k]) || 0), 0);
  if (kind === 'quote') return n + ' quote' + pl + ' · ' + money(s(0));
  if (kind === 'wo') return n + ' work order' + pl;
  if (kind === 'inv') {
    const due = s(1), now = s(2);
    return n + ' invoice' + pl + ' · ' + money(s(0)) + (due > 0.005 ? ' · <span class="m-due">' + money(now) + ' due now</span>' + (Math.abs(due - now) > 0.005 ? ' · ' + money(due) + ' owed' : '') : '');
  }
  if (kind === 'stock') return n ? n + ' style' + pl + (s(0) ? ' · ' + s(0) + ' low' : '') + (s(1) ? ' · <span class="m-due">' + s(1) + ' out</span>' : '') : '&nbsp;';
  if (kind === 'po-arr') return n + ' to receive' + (s(0) ? ' · <span class="m-due">' + s(0) + ' late</span>' : '');
  return n + ' order' + pl;
}

/** Put a fresh copy of a screen in place around one live element (the search box), so typing
 *  keeps its focus and keyboard: everything else at each level of its ancestry is swapped. */
function morphAround(oldRoot: HTMLElement, fresh: DocumentFragment, keep: Element, keepNew: Element): boolean {
  const chain = (n: Node, top: Node) => { const out: Node[] = []; for (let x: Node | null = n; x && x !== top; x = x.parentNode) out.unshift(x); return out; };
  const a = chain(keep, oldRoot), b = chain(keepNew, fresh);
  if (a.length !== b.length || a[0].parentNode !== oldRoot) return false;
  let op: Node = oldRoot, np: Node = fresh;
  for (let i = 0; i < a.length; i++) {
    const oc = a[i], nc = b[i];
    [...op.childNodes].forEach((c) => { if (c !== oc) op.removeChild(c); });
    const kids = [...np.childNodes], at = kids.indexOf(nc as ChildNode);
    kids.slice(0, at).forEach((c) => op.insertBefore(c, oc));
    kids.slice(at + 1).forEach((c) => op.appendChild(c));
    if (i < a.length - 1 && oc instanceof Element && nc instanceof Element) {
      [...oc.attributes].forEach((x) => { if (!nc.hasAttribute(x.name)) oc.removeAttribute(x.name); });
      [...nc.attributes].forEach((x) => oc.setAttribute(x.name, x.value));
    }
    op = oc; np = nc;
  }
  return true;
}

interface Layer { el: HTMLElement; opener: HTMLElement | null; menu?: HTMLElement }

/** One try at the screens: the whole file in the right shape, or a rejection (a hang ends at 15 s). */
async function fetchPayload(url: string): Promise<PhonePayload> {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? window.setTimeout(() => ctl.abort(), 15000) : 0;
  try {
    const r = await fetch(url, ctl ? { signal: ctl.signal } : undefined);
    if (!r.ok) throw new Error('phone app: ' + r.status);
    const x: unknown = await r.json();
    const why = payloadProblem(x);
    if (why) throw new Error('phone app: ' + why);
    return x as PhonePayload;
  } finally {
    clearTimeout(timer);
  }
}
const pause = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });
/** The screens, tried a second time after a pause (a dropped connection, a deploy mid-swap). */
export async function loadPayload(url: string, get: (url: string) => Promise<PhonePayload> = fetchPayload, wait: (ms: number) => Promise<unknown> = pause): Promise<PhonePayload> {
  try {
    return await get(url);
  } catch {
    await wait(1200 + Math.round(Math.random() * 800));
    return get(url);
  }
}
/** The words under the phone: "Tap around." once it answers taps, the truth when it can't. */
export function setCaption(root: Element, state: 'live' | 'failed'): void {
  const el = root.closest('figure')?.querySelector<HTMLElement>('[data-pa-cap]');
  if (el) el.textContent = CAPTION[state];
}

export function initPhoneApp(): void {
  const root = document.querySelector<HTMLElement>('[data-pa]');
  if (!root || root.dataset.paOn) return;
  root.dataset.paOn = '1';
  loadPayload(root.dataset.pa || '/phone-app/screens.json')
    .then((p) => { run(root, p); setCaption(root, 'live'); })
    // No screens: the phone stays the still Calendar it was drawn as, and says so.
    .catch(() => { root.dataset.paOn = ''; setCaption(root, 'failed'); });
}

function run(root: HTMLElement, p: PhonePayload): void {
  const q = <T extends HTMLElement = HTMLElement>(sel: string, from: ParentNode = root) => from.querySelector<T>(sel);
  const screenBox = root.parentElement as HTMLElement;
  const hd = q('#m-hd')!, main = q('#m-main')!, foot = q('#m-foot')!, tabs = q('#m-tabs')!, layer = q('#m-layer')!, toasts = q('#toast-container')!, live = q('[data-pa-live]')!;
  // Caspar's round button (mobile.js cdBuild), for the screens without the bottom tabs.
  root.insertAdjacentHTML('beforeend', p.fab);
  const fab = q<HTMLButtonElement>('#m-csp-fab')!;
  const sprite = q('.pa-sprite');
  if (sprite) { sprite.insertAdjacentHTML('afterend', p.sprite); sprite.remove(); }

  let stack: string[] = ['calendar'];
  /** Where each screen was scrolled to (back to a page, back to a tab), and the filter each list
   *  was last on (a tab opens its list as you left it). */
  const mem = navMemory();
  const remember = (key: string) => mem.shown(key, stack.length);
  const cal = { month: p.today.slice(0, 7), sel: p.today, scope: 'company' as Scope };
  const layers: Layer[] = [];
  let csp: HTMLElement | null = null, cspOpener: HTMLElement | null = null;
  /** Caspar's view, shared by her sheet and her page as in caspar.js (one page, two homes):
   *  'start' until "Rather type?" turns her to 'work'. */
  let cspView: 'start' | 'work' = 'start';
  /** The words in each list's search box, and the filter that was on before typing began. */
  const searchQ: Record<string, string> = {}, tabBefore: Record<string, string> = {};
  const top = () => stack[stack.length - 1];
  const searchBox = () => q<HTMLInputElement>('input[data-search]', main);

  // ------------------------------------------------------------ messages --
  let liveT = 0;
  function say(msg: string): void {
    live.textContent = '';
    clearTimeout(liveT);
    liveT = window.setTimeout(() => { live.textContent = msg; }, 60);
  }
  function toast(msg: string): void {
    while (toasts.children.length > 1) toasts.firstElementChild!.remove();
    const t = document.createElement('div');
    t.className = 'toast info';
    t.innerHTML = '<span>ℹ️</span><span></span>';
    (t.lastElementChild as HTMLElement).textContent = msg;
    toasts.appendChild(t);
    say(msg);
    // The app shows a toast for 3 s; these say more, so they stay long enough to read.
    window.setTimeout(() => { t.classList.add('removing'); window.setTimeout(() => t.remove(), calm() ? 0 : 300); }, Math.min(7000, 2500 + msg.length * 35));
  }

  // --------------------------------------------------------------- screens --
  function paint(key: string, scroll: number): void {
    const s = p.screens[key];
    hd.innerHTML = s.h;
    main.innerHTML = key === 'calendar' ? calendarMain(p.calendar, cal.month, cal.sel, cal.scope) : s.m;
    tabs.innerHTML = p.tabs[s.t];
    // An editor docks its Total and Save at the bottom and hides the tabs (mobile.js render).
    foot.innerHTML = s.f || '';
    root.classList.toggle('m-has-foot', !!s.f);
    root.classList.toggle('m-no-tabs', !!s.x);
    if (key === 'caspar') cspHome(q<HTMLElement>('.csp', main));
    paintCaspar();
    main.scrollTop = scroll;
    hd.classList.toggle('m-hd-scrolled', main.scrollTop > 28);
    const box = searchBox();
    if (box) {
      box.value = searchQ[box.dataset.search || ''] || '';
      if (box.value.trim()) filter(box.value);
    }
  }
  /** Show a screen. push: M.go. tab: M.tab (a fresh start). back: history back. replace: the same
   *  place in history (a filter). */
  function show(key: string, how: 'push' | 'tab' | 'back' | 'replace'): void {
    if (!p.screens[key]) return;
    mem.saveScroll(top(), main.scrollTop);
    closeAll();
    if (how === 'push') stack.push(key);
    else if (how === 'tab') stack = [key];
    else if (how === 'back') stack.pop();
    else stack[stack.length - 1] = key;
    remember(key);
    paint(key, how === 'push' ? 0 : how === 'replace' ? main.scrollTop : mem.scrollOf(key));
    if (how !== 'replace') {
      say(p.screens[key].n);
      main.focus({ preventScroll: true });
    }
  }
  /** The list you are on, picked again: back to its top, as it is (filter and search kept). */
  const onList = (name: string) => stack.length === 1 && baseName(top()) === name;
  function tab(name: string): void {
    if (onList(name)) { closeAll(); main.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' }); return; }
    show(mem.tabTarget(name, (k) => !!p.screens[k]), 'tab');
  }
  function back(): void {
    if (stack.length > 1) show(stack[stack.length - 2], 'back');
    else tab(PARENT[baseName(top())] || 'calendar');
  }
  /** "list:k" names a filter; the list's own key is the filter it opens on. */
  function segKey(v: string): string {
    const i = v.lastIndexOf(':'), list = v.slice(0, i), k = v.slice(i + 1);
    const key = list + (list.includes('?') ? '&' : '?') + 'f=' + encodeURIComponent(k);
    return p.screens[key] ? key : list;
  }
  /** Another of the same list's screens (a filter, a category), keeping the search box live. */
  function swapList(key: string): void {
    const box = searchBox(), label = box && box.closest('.m-search');
    const t = document.createElement('template');
    t.innerHTML = p.screens[key].m;
    const fresh = t.content, freshLabel = fresh.querySelector('.m-search');
    if (!label || !freshLabel || !morphAround(main, fresh, label, freshLabel)) { show(key, 'replace'); return; }
    stack[stack.length - 1] = key;
    remember(key);
  }

  // ---------------------------------------------------------------- search --
  const rowsCache: Record<string, HTMLElement[]> = {};
  function rowsOf(key: string): HTMLElement[] {
    if (!rowsCache[key]) {
      const t = document.createElement('template');
      t.innerHTML = p.screens[key].m;
      rowsCache[key] = [...t.content.querySelectorAll<HTMLElement>('[data-q],[data-pq]')];
    }
    return rowsCache[key];
  }
  /** Show only the rows the words find, and say so the way the app's list does. */
  function filter(words: string): void {
    const w = words.trim();
    const rows = [...main.querySelectorAll<HTMLElement>('[data-q],[data-pq]')];
    const hits = rows.filter((r) => { const ok = !w || rowHit(w, r); r.hidden = !ok; return ok; });
    main.querySelectorAll<HTMLElement>('.m-letter').forEach((l) => {
      let n = l.nextElementSibling as HTMLElement | null, any = false;
      while (n && !n.classList.contains('m-letter')) { if (n.matches('[data-q],[data-pq]') && !n.hidden) any = true; n = n.nextElementSibling as HTMLElement | null; }
      l.hidden = !!w && !any;
    });
    main.querySelectorAll<HTMLElement>('.m-po-grp').forEach((g) => {
      const all = [...g.querySelectorAll<HTMLElement>('[data-pq]')], vis = all.filter((r) => !r.hidden).length;
      g.hidden = !!w && !vis;
      const c = q('.m-count', g);
      if (c) c.textContent = String(w ? vis : all.length);
    });
    const sum = q('.m-sum[data-sum]', main);
    if (sum) {
      if (sum.dataset.was == null) sum.dataset.was = sum.innerHTML;
      sum.innerHTML = w ? sumLine(sum.dataset.sum || '', hits) : sum.dataset.was;
      sum.hidden = !!w && !hits.length && sum.dataset.sum !== 'stock';
    }
    main.querySelectorAll<HTMLElement>('[data-q-idle]').forEach((e) => { e.hidden = !!w; });
    main.querySelectorAll<HTMLElement>('[data-q-empty]').forEach((e) => { e.hidden = !w || hits.length > 0; });
    main.querySelectorAll<HTMLElement>('[data-q-text]').forEach((e) => { e.textContent = w; });
    // The filter chips count what the words find under each (mobile.js tabRow over the hits).
    main.querySelectorAll<HTMLElement>('.m-seg[data-seg]').forEach((b) => {
      const i = q('i', b);
      if (!i) return;
      const all = rowsOf(segKey(b.dataset.seg || ''));
      i.textContent = String(w ? all.filter((r) => rowHit(w, r)).length : all.length);
    });
  }
  function onSearch(box: HTMLInputElement): void {
    const list = box.dataset.search || '';
    const was = (searchQ[list] || '').trim(), now = box.value.trim();
    searchQ[list] = box.value;
    // mobile.js searchTab: the first letter moves the list to All; emptying the box puts back
    // the filter you were on.
    const allSeg = q<HTMLElement>('.m-seg[data-seg$=":all"]', main);
    if (!was && now && allSeg && !allSeg.classList.contains('on')) {
      tabBefore[list] = top();
      swapList(segKey(allSeg.dataset.seg || ''));
    } else if (was && !now && tabBefore[list]) {
      const k = tabBefore[list];
      delete tabBefore[list];
      swapList(k);
    }
    filter(box.value);
  }

  // ------------------------------------------------------- sheets and menus --
  function addLayer(wrap: HTMLElement, opener: HTMLElement | null, menu?: HTMLElement): void {
    layer.appendChild(wrap);
    layers.push({ el: wrap, opener, menu });
    root.classList.add('m-sheet-open');
    requestAnimationFrame(() => wrap.classList.add('in'));
  }
  function closeLayer(l: Layer, refocus = true): void {
    const i = layers.indexOf(l);
    if (i < 0) return;
    layers.splice(i, 1);
    l.el.classList.remove('in');
    l.el.classList.add('out');
    if (calm()) l.el.remove();
    else window.setTimeout(() => l.el.remove(), 220);
    if (l.menu) l.menu.setAttribute('aria-expanded', 'false');
    if (!layers.length) root.classList.remove('m-sheet-open');
    if (refocus && l.opener && l.opener.isConnected) l.opener.focus({ preventScroll: true });
  }
  function closeAll(): void {
    while (layers.length) closeLayer(layers[layers.length - 1], false);
    closeCaspar(false);
  }
  function openSheet(key: string, opener: HTMLElement | null): void {
    const s = p.sheets[key];
    if (!s) return;
    const wrap = document.createElement('div');
    wrap.className = 'm-sheet-wrap';
    wrap.innerHTML = sheetHtml(s, p.close);
    addLayer(wrap, opener);
    say(s.title || '');
    const body = q('.m-sh-body', wrap);
    const first = (body && [...body.querySelectorAll<HTMLElement>(FOCUSABLE)][0]) || q<HTMLElement>('[data-close]', wrap);
    first?.focus({ preventScroll: true });
  }
  function openMenu(btn: HTMLElement): void {
    const m = p.menus[btn.dataset.menu as keyof PhonePayload['menus']];
    if (!m) return;
    const cur = MENU_OF[baseName(top())] || baseName(top());
    const wrap = document.createElement('div');
    wrap.className = 'm-sheet-wrap m-pop-wrap';
    wrap.innerHTML = menuHtml(m.title, m.items, cur, p.check);
    const pop = q('.m-pop', wrap)!;
    // Over its tab, kept inside the screen (mobile.js popMenu, measured in the phone's screen).
    const sr = screenBox.getBoundingClientRect(), r = btn.getBoundingClientRect();
    const w = Math.min(280, sr.width - 24), mid = r.left - sr.left + r.width / 2;
    const left = Math.max(12, Math.min(sr.width - w - 12, mid - w / 2));
    pop.style.width = w + 'px';
    pop.style.left = left + 'px';
    pop.style.bottom = sr.height - (r.top - sr.top) + 8 + 'px';
    pop.style.setProperty('--m-pop-x', mid - left + 'px');
    btn.setAttribute('aria-expanded', 'true');
    addLayer(wrap, btn, btn);
    (q<HTMLElement>('.m-pop-i.on', wrap) || q<HTMLElement>('.m-pop-i', wrap))!.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- Caspar --
  /** Her page in one of its homes, in the view she is in (caspar.js paint), with its orbs drawn. */
  function cspHome(el: HTMLElement | null): void {
    if (!el) return;
    if (cspView === 'work' && el.dataset.view !== 'work') { el.innerHTML = p.cspWork; el.dataset.view = 'work'; }
    el.querySelectorAll<HTMLCanvasElement>('canvas.csp-orb').forEach(drawOrb);
  }
  /** mobile.js cdPaint: her tab is lit on her page and while her sheet is up; her round button
   *  shows on a screen with no tabs while the sheet is down, just above what is docked there. */
  function paintCaspar(): void {
    const key = top(), s = p.screens[key];
    const tb = q('.m-tab-csp', tabs);
    if (tb) tb.classList.toggle('on', key === 'caspar' || !!csp);
    const up = !!s && !!s.x && key !== 'caspar' && !csp;
    fab.hidden = !up;
    root.setAttribute('data-m-csp-fab', up ? '1' : '0');
    fab.setAttribute('aria-label', baseName(key) === 'build' ? 'Work on this quote with Caspar' : 'Talk to Caspar');
    if (up) fab.style.bottom = (foot.offsetHeight || 0) + 14 + 'px';
  }
  /** "Rather type? Chat with Caspar instead": the work view, and the keyboard in the message box. */
  function cspType(btn: HTMLElement): void {
    cspView = 'work';
    const el = btn.closest<HTMLElement>('.csp');
    if (!el) return;
    cspHome(el);
    q<HTMLInputElement>('.csp-compose input', el)?.focus({ preventScroll: true });
  }
  /** caspar.js drawOrb as it first draws the orb, before anyone talks (idle, no voice level). */
  function drawOrb(cv: HTMLCanvasElement): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1), size = cv.clientWidth || 120;
    if (cv.width !== Math.round(size * dpr)) cv.width = cv.height = Math.round(size * dpr);
    const g = cv.getContext('2d');
    if (!g) return;
    const w = cv.width, c = w / 2, R = w * 0.3, hue = [0, 116, 211], t = calm() ? 0 : 0.016;
    g.clearRect(0, 0, w, w);
    const halo = g.createRadialGradient(c, c, R * 0.6, c, c, R * 1.7);
    halo.addColorStop(0, 'rgba(' + hue + ',0.28)');
    halo.addColorStop(1, 'rgba(' + hue + ',0)');
    g.fillStyle = halo;
    g.beginPath();
    g.arc(c, c, R * 1.7, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      const wob = Math.sin(a * 3 + t * 1.3) * 0.035 + Math.sin(a * 5 - t * 1.9) * 0.025 + Math.sin(a * 2 + t * 0.7) * 0.03;
      const rr = R * (1 + wob * 0.6), x = c + Math.cos(a) * rr, y = c + Math.sin(a) * rr;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    const body = g.createRadialGradient(c - R * 0.35, c - R * 0.4, R * 0.1, c, c, R * 1.25);
    body.addColorStop(0, 'rgba(255,255,255,0.95)');
    body.addColorStop(0.35, 'rgba(' + hue + ',0.85)');
    body.addColorStop(1, 'rgba(' + hue.map((v) => Math.round(v * 0.55)) + ',1)');
    g.fillStyle = body;
    g.fill();
  }
  function openCaspar(opener: HTMLElement | null): void {
    if (csp) return;
    csp = document.createElement('section');
    csp.id = 'm-csp-sheet';
    csp.className = 'open';
    csp.setAttribute('role', 'dialog');
    csp.setAttribute('aria-label', 'Caspar');
    csp.innerHTML = p.caspar;
    root.appendChild(csp);
    cspHome(q<HTMLElement>('.csp', csp));
    cspOpener = opener;
    paintCaspar();
    say('Caspar');
    (q<HTMLElement>('.csp-choice', csp) || q<HTMLElement>('.csp-btn.primary', csp) || q<HTMLElement>(FOCUSABLE, csp))?.focus({ preventScroll: true });
  }
  function closeCaspar(refocus = true): void {
    if (!csp) return;
    csp.remove();
    csp = null;
    paintCaspar();
    if (refocus && cspOpener && cspOpener.isConnected) cspOpener.focus({ preventScroll: true });
  }

  // -------------------------------------------------------------- calendar --
  function calendarAct(v: string): void {
    const c = v.indexOf(':'), act = c < 0 ? v : v.slice(0, c), arg = c < 0 ? '' : v.slice(c + 1);
    if (act === 'pick') { cal.sel = arg; cal.month = arg.slice(0, 7); }
    // mobile.js M.calNav: another month opens on its 1st (on today in this month).
    else if (act === 'nav') { cal.month = shiftMonth(cal.month, Number(arg)); cal.sel = cal.month === p.today.slice(0, 7) ? p.today : cal.month + '-01'; }
    else if (act === 'today') { cal.sel = p.today; cal.month = p.today.slice(0, 7); }
    else if (act === 'scope') cal.scope = arg === 'mine' ? 'mine' : 'company';
    const y = main.scrollTop;
    main.innerHTML = calendarMain(p.calendar, cal.month, cal.sel, cal.scope);
    main.scrollTop = y;
    // The keyboard stays on the control used (the day picked, the arrow, the switch).
    const again = act === 'pick' ? q<HTMLButtonElement>('[data-cal="pick:' + cal.sel + '"]', main) : q<HTMLButtonElement>('[data-cal="' + v + '"]', main);
    (again && !again.disabled ? again : q<HTMLElement>('.m-cal-d.on', main))?.focus({ preventScroll: true });
    if (act === 'scope') { say(cal.scope === 'mine' ? 'Mine' : 'Company'); return; }
    // The day, a pause, then what is on it: "Friday, Dec 18 · 2 items" (the heading's count is a
    // bare number that would read as part of the date).
    const head = q('.m-cal-day .m-sec-t', main), count = head && q('.m-count', head);
    const dayText = head ? [...head.childNodes].filter((n) => n !== count).map((n) => n.textContent).join('') : '';
    say(dayAnnouncement(dayText, count ? Number(count.textContent) : null, q('.m-cal-day .m-empty h3', main)?.textContent || ''));
  }

  // ---------------------------------------------------------------- events --
  root.addEventListener('click', (e) => {
    const t = (e.target as Element).closest<HTMLElement>(ACT);
    if (!t || !root.contains(t)) return;
    const d = t.dataset;
    const wrap = t.closest<HTMLElement>('.m-sheet-wrap');
    const inLayer = wrap ? layers.find((l) => l.el === wrap) : undefined;
    if (t.classList.contains('m-scrim') || d.close != null) { if (inLayer) closeLayer(inLayer); return; }
    if (t.classList.contains('m-pop-i')) {
      // The choice you are already on keeps the keyboard on its tab; another opens its screen.
      const key = d.key || 'calendar';
      if (inLayer) closeLayer(inLayer, onList(key));
      tab(key);
      return;
    }
    if (d.back != null) { back(); return; }
    if (d.menu) { openMenu(t); return; }
    if (d.cal) { calendarAct(d.cal); return; }
    if (d.seg) {
      // A filter picked while searching stays picked when the box is emptied (mobile.js).
      const box = searchBox();
      if (box) delete tabBefore[box.dataset.search || ''];
      swapList(segKey(d.seg));
      q<HTMLElement>('[data-seg="' + d.seg + '"]', main)?.focus({ preventScroll: true });
      return;
    }
    if (d.cspClose != null) { closeCaspar(); return; }
    if (d.cspType != null) { cspType(t); return; }
    // M.tab('caspar'): her own page, a fresh start on her tab (the + sheet's "Build quote with Caspar").
    if (d.tab) { closeAll(); tab(d.tab); return; }
    if (d.cspSide != null) {
      const panel = t.closest<HTMLElement>('.csp-panel'), open = panel?.dataset.side !== 'open';
      if (panel) panel.dataset.side = open ? 'open' : '';
      t.setAttribute('aria-expanded', String(open));
      const em = q('em', t);
      if (em) em.textContent = open ? 'Hide' : 'Show';
      return;
    }
    if (d.caspar != null) {
      // M.casparTab: on her own page she is the screen already (back to its top).
      if (top() === 'caspar') { closeAll(); main.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' }); return; }
      // Her round button on the quote builder hands her the quote, on her own page (M.toCaspar).
      if (t === fab && baseName(top()) === 'build') { toast('In the app this hands Caspar the quote, unsaved changes and all, on her own page; “Back to the quote builder” brings it back with her changes.'); return; }
      const opener = inLayer ? inLayer.opener : t;
      closeAll();
      openCaspar(opener);
      return;
    }
    // A step the app takes before it opens the screen (unlocking a quote) says so as it opens.
    if (d.go) { show(d.go, 'push'); if (d.toast) toast(d.toast); return; }
    if (d.sheet) { openSheet(d.sheet, t); return; }
    if (d.toast) {
      // A switch that would change the record stays as it is; the toast says what it does.
      if (t instanceof HTMLInputElement) e.preventDefault();
      // A choice in an action sheet closes the sheet first (mobile.js actionSheet); the keyboard
      // goes back to the button that opened it.
      if (inLayer && t.closest('.m-actions')) closeLayer(inLayer);
      toast(d.toast);
    }
  });
  root.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    const topLayer = layers[layers.length - 1];
    if (e.key === 'Escape') {
      if (topLayer) { e.preventDefault(); closeLayer(topLayer); return; }
      if (csp) { e.preventDefault(); closeCaspar(); return; }
      if (p.screens[top()].b && !t.matches('input,textarea,select')) { e.preventDefault(); back(); }
      return;
    }
    // Cards that are not <button>s (an invoice's amount due now) answer Enter and Space.
    if ((e.key === 'Enter' || e.key === ' ') && t.getAttribute('role') === 'button' && t.tagName !== 'BUTTON') { e.preventDefault(); t.click(); return; }
    // Menus: the arrows move between the choices.
    if (topLayer && topLayer.menu && /^(ArrowDown|ArrowUp|Home|End)$/.test(e.key)) {
      const items = [...topLayer.el.querySelectorAll<HTMLElement>('.m-pop-i')];
      const i = items.indexOf(document.activeElement as HTMLElement);
      const n = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      e.preventDefault();
      items[n].focus();
      return;
    }
    // A sheet or Caspar keeps the keyboard inside it, as a dialog does; Tab leaves a menu.
    if (e.key === 'Tab') {
      if (topLayer && topLayer.menu) { e.preventDefault(); closeLayer(topLayer); return; }
      const box = topLayer ? topLayer.el : csp;
      if (!box) return;
      const f = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(shown);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  root.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.matches('input[data-search]')) onSearch(t);
  });
  root.addEventListener('change', (e) => {
    const t = e.target as HTMLSelectElement;
    // An editor's picker: the choice goes back, and the toast says what it does in the app.
    if (t.matches('select[data-ro-toast]')) {
      [...t.options].forEach((o) => { o.selected = o.defaultSelected; });
      toast(t.dataset.roToast || '');
      return;
    }
    if (!t.matches('select[data-pick]')) return;
    const key = t.selectedOptions[0]?.dataset.key;
    if (!key || !p.screens[key]) return;
    swapList(key);
    const box = searchBox();
    if (box && box.value.trim()) filter(box.value);
    q<HTMLElement>('select[data-pick]', main)?.focus({ preventScroll: true });
  });
  root.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target as HTMLElement;
    if (!form.matches('[data-csp-compose]')) return;
    const input = q<HTMLInputElement>('input', form);
    toast(input && input.value.trim() ? 'In the app Caspar reads this and answers from the shop’s own records.' : 'In the app you type or talk to Caspar here.');
  });
  // A plain mouse wheel over a row of filter chips moves the row while it can move, then the page.
  root.addEventListener('wheel', (e) => {
    if (e.ctrlKey) return;
    const row = (e.target as Element).closest<HTMLElement>('.m-segs');
    if (!row) return;
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? row.clientWidth : 1;
    const to = sidewaysWheel(row.scrollLeft, row.scrollWidth - row.clientWidth, e.deltaX * k, e.deltaY * k);
    if (to == null) return;
    e.preventDefault();
    row.scrollLeft = to;
  }, { passive: false });
  main.addEventListener('scroll', () => { hd.classList.toggle('m-hd-scrolled', main.scrollTop > 28); }, { passive: true });
  // Swipe the month left or right (mobile.js scrCalendar).
  let x0: number | null = null, y0 = 0;
  main.addEventListener('touchstart', (e) => { const g = (e.target as Element).closest('.m-cal-grid'); x0 = g ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; }, { passive: true });
  main.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const c = e.changedTouches[0], dx = c.clientX - x0, dy = c.clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) calendarAct('nav:' + (dx < 0 ? 1 : -1));
  }, { passive: true });

  root.removeAttribute('inert');
  root.dataset.paReady = '1';
}

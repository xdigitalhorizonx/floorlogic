/* The cut: the Chuck Miller / QT-5981 story on today's app (capture/run.mjs films it).
 * Every still and every click / tap position comes from capture/manifest.json; captions quote the
 * dataset values run.mjs checked on camera (manifest.expected / .story); the action chips count the
 * recorded actions shown so far. Nothing here invents an action that did not happen: every
 * recorded click and tap is drawn exactly once (engine.js cue(), FL.checkAllDrawn), and each one
 * puts a click or tap sound on its press frame (window.__SFX -> out/timeline.json -> audio/mix.py).
 *
 * Times below are AUTHORED seconds (the cut of 2026-12-17, 42.4 s of content). The owner asked for
 * the clicking 20% slower (2026-12-19): PACE lays the authored clock on the film's clock (engine.js
 * pace(): cursor travel, holds, typing gaps, scrolls, camera moves and rings stretch; the app's own
 * animations — still cross-fades, the page reload, the click / tap press — keep their real
 * durations). Each scene keeps its own factor so its cross-fade still starts 0.38 s before its
 * chapter's whole second and has settled by it (src/data/video.ts seeks to those seconds): every
 * knot below is a scene start (authored → film), the last one the end card's start, after which
 * the clock runs 1:1 (the end card keeps its length). The content end (50.53 s) is where take-1's
 * final hit can land with whole bars only (audio/fit_music.py: three bars repeated, no stretch);
 * the film's length comes from the song fitted to the cut (window.__FIT), so the song's own ending
 * lands on the end card.
 *
 * Keep-out boxes (money-fix rows, "$-0.00", ...) are recorded with each still; guard() below checks
 * every framing against them while the cut is built (the frame QA in render.mjs checks every
 * rendered frame). A camera move keeps a box out of frame when both of its framings keep it out on
 * the same side: each window edge moves one way only during a move. */
(function () {
  'use strict';
  const { tl, Desktop, Phone, Caption, E, W, H, cues } = FL;
  // Scene starts, authored → film (factor per scene): leads 1.26, quote 1.14, approve 1.17,
  // work order 1.17, get paid 1.20, costing 1.24 — 1.19 over the content, every one within 6% of 1.2.
  const PACE = [[0, 0], [7.62, 9.62], [14.62, 17.62], [20.62, 24.62], [32.62, 38.62], [37.62, 44.62], [42.4, 50.53]];
  FL.pace(PACE);
  const filmT = FL.at;                                // authored seconds → film seconds
  const M = window.__MANIFEST;
  const SC = M.scenes;
  for (const id of ['leads', 'quote', 'approve', 'convert', 'wo', 'pay', 'cost']) if (!SC[id]) throw new Error('manifest has no scene ' + id + ' (run capture/run.mjs for every scene)');
  FL.tagActions(M);
  const st = (sc, name) => { const s = SC[sc].steps.find((x) => x.kind === 'still' && x.name === name); if (!s) throw new Error('no still ' + sc + '/' + name); return s; };
  const acts = (sc) => SC[sc].steps.filter((x) => x.kind === 'action');
  const act = (sc, label, type) => { const a = acts(sc).find((x) => (label instanceof RegExp ? label.test(x.label) : x.label === label) && (!type || x.type === type)); if (!a) throw new Error('no action ' + sc + '/' + label + (type ? ' (' + type + ')' : '')); return a; };
  const need = (o, keys, what) => { for (const k of keys) if (!o || o[k] == null) throw new Error(what + ': no "' + k + '" recorded (re-run capture/run.mjs)'); return o; };
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  // The caption's action chip: built from the recorded actions shown so far, never typed in.
  const ctr = (o) => [o.click ? plural(o.click, o.tap ? 'tap' : 'click', o.tap ? 'taps' : 'clicks') : '', o.dates ? plural(o.dates, 'date', 'dates') : '', o.typed && o.typed.length ? 'typed ' + o.typed.join(', ') : ''].filter(Boolean).join(' · ');
  const day = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const longDay = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const money = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const css = { w: 1920, h: 1080 };
  const X = M.expected, Y = M.story;
  if (!X || !Y) throw new Error('manifest has no expected/story values (re-run capture/run.mjs)');
  const lead = need(X.lead, ['name', 'number'], 'expected.lead');

  // ---------------------------------------------------------------- framing
  // A framing is the css rectangle the camera shows: top-left (x0, y0) and zoom z (window 1920/z wide).
  const at = (x0, y0, z) => ({ cx: x0 + W / 2 / z, cy: y0 + H / 2 / z, z });
  const around = (b, z) => ({ cx: b.x + b.w / 2, cy: b.y + b.h / 2, z });
  const union = (...bs) => { const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y)); return { x: x0, y: y0, w: Math.max(...bs.map((b) => b.x + b.w)) - x0, h: Math.max(...bs.map((b) => b.y + b.h)) - y0 }; };
  const view = (D, f) => { const s = D.camState(f.cx, f.cy, f.z); return { x0: -s.x / f.z, y0: -s.y / f.z, x1: (W - s.x) / f.z, y1: (H - s.y) / f.z }; };
  const KOM = 6.5;                       // frame QA keeps 6 css px of still around each box (+ slack)
  const sides = (v, k) => [k.x + k.w + KOM <= v.x0 && 'L', k.x - KOM >= v.x1 && 'R', k.y + k.h + KOM <= v.y0 && 'T', k.y - KOM >= v.y1 && 'B'].filter(Boolean);
  // Every keep-out box of `stills` stays out of every framing in `fs`, on one common side.
  function guard(what, D, stills, fs) {
    const vs = fs.map((f) => view(D, f));
    for (const s of stills) for (const k of s.keepOut || []) {
      const common = vs.map((v) => sides(v, k)).reduce((a, b) => a.filter((x) => b.includes(x)));
      if (!common.length) throw new Error(`${what}: keep-out "${k.why}" of ${s.file} would be in frame (${vs.map((v) => `[${Math.round(v.x0)}..${Math.round(v.x1)} × ${Math.round(v.y0)}..${Math.round(v.y1)}]`).join(' → ')})`);
    }
  }
  const SHOTS = [];                      // key moments, for QA probes (comp/render.mjs --keyframes)
  const shot = (t, what) => SHOTS.push({ t: Math.round(filmT(t) * 30) / 30, what });   // (film seconds)

  // ================================================== 1 · LEADS (0 – 7.62), Thu Dec 17, 7:35
  // The Pipeline board: Chuck Miller's New card → Schedule survey → day, From, To → Save; the
  // app moves the card to Site Survey Scheduled. The board's stats line (won · win rate) stays
  // out of frame (keep-out boxes): every shot's top edge is below it.
  const T1 = 0;
  const L = new Desktop({ css });
  const lb = st('leads', 'board'), lmod = st('leads', 'modal'), lcal = st('leads', 'sday-cal'), lday = st('leads', 'sday'), lfrom = st('leads', 'sfrom'), lto = st('leads', 'sto'), lmv = st('leads', 'moved');
  need(lb.focus, ['board', 'card'], 'leads/board'); need(lmod.focus, ['modal'], 'leads/modal'); need(lcal.focus, ['cal'], 'leads/sday-cal'); need(lmv.focus, ['card', 'svRow'], 'leads/moved');
  const aSched = act('leads', 'Schedule survey'), aDay = act('leads', 'Survey day'), aD17 = act('leads', /^Survey day: /), aFrom = act('leads', 'From', 'click'), aTo = act('leads', 'To', 'click'), aSave = act('leads', 'Save survey');
  const tyFrom = act('leads', 'From', 'type'), tyTo = act('leads', 'To', 'type');
  const c0 = need(lb.onScreen, ['counts'], 'leads/board').counts, c1 = need(lmv.onScreen, ['counts', 'survey'], 'leads/moved').counts;
  const svChip = lmv.onScreen.survey;                                       // the card's survey line after Save
  const koTop = Math.max(...lb.keepOut.map((k) => k.y + k.h));
  // wide: the whole board, its top edge just under the stats line
  const WB = (() => { const y0 = koTop + 10, z = H / (css.h - y0), b = lb.focus.board; return at(b.x + b.w / 2 - W / 2 / z, y0, z); })();
  // close: the survey dialog with its day picker, at 2×
  const MZ = around(union(lmod.focus.modal, lcal.focus.cal), 2);
  guard('leads wide', L, [lb, lmv], [WB]); guard('leads close', L, [lmod, lcal, lday, lfrom, lto, lmv], [MZ]);
  guard('leads in', L, [lb, lmod], [WB, MZ]); guard('leads out', L, [lmv], [MZ, WB]);
  const cap1 = new Caption({ num: '01', label: 'Leads', date: day(SC.leads.day), text: 'Pick a survey date —<br>the lead moves itself',
    describe: `On the Leads pipeline board, new lead ${lead.name} is in the New column. Schedule survey: ${longDay(Y.survey.date)}, from ${tyFrom.text} to ${tyTo.text}. Saved, the app moves the card to Site Survey Scheduled (${svChip}) — New ${c0.new} → ${c1.new}, Site Survey Scheduled ${c0['site survey scheduled']} → ${c1['site survey scheduled']}.` });
  let n1 = 0; const typed1 = [];
  const c1click = (t, a, still, fade) => { t = L.click(t, a); n1 += 1; cap1.count(t, ctr({ click: n1, typed: typed1 })); if (still) L.still(t + 0.03, still, fade == null ? 0.12 : fade); return t; };
  L.still(T1, lb, 0);
  gsap.set(L.layer, { opacity: 1 });                                        // the first frame is the real board
  L.camera(T1, 0, WB);
  shot(0.2, 'leads: the board');
  cap1.inAt(T1 + 0.3);
  L.cursorIn(T1 + 0.45, aSched.x + 170, aSched.y + 210);
  L.move(T1 + 0.5, 0.52, aSched.x, aSched.y);
  c1click(T1 + 1.08, aSched, lmod, 0.14);
  L.camera(T1 + 1.2, 0.7, MZ);                                              // in to the survey dialog
  L.move(T1 + 1.3, 0.52, aDay.x, aDay.y); c1click(T1 + 1.9, aDay, lcal, 0.1);
  L.move(T1 + 2.0, 0.36, aD17.x, aD17.y); c1click(T1 + 2.45, aD17, lday, 0.1);
  L.move(T1 + 2.55, 0.42, aFrom.x, aFrom.y); c1click(T1 + 3.05, aFrom, null);
  L.still(T1 + 3.22, lfrom, 0.2); typed1.push(tyFrom.text); cap1.count(T1 + 3.34, ctr({ click: n1, typed: typed1 }));
  shot(T1 + 3.4, 'leads: From typed');
  L.move(T1 + 3.48, 0.38, aTo.x, aTo.y); c1click(T1 + 3.95, aTo, null);
  L.still(T1 + 4.12, lto, 0.2); typed1.push(tyTo.text); cap1.count(T1 + 4.24, ctr({ click: n1, typed: typed1 }));
  L.move(T1 + 4.36, 0.42, aSave.x, aSave.y); c1click(T1 + 4.88, aSave, lmv, 0.18);
  L.move(T1 + 5.0, 0.5, aSave.x + 150, aSave.y + 190);
  L.cursorOut(T1 + 5.3);
  L.camera(T1 + 5.02, 0.8, WB);                                             // back out: the card moved columns
  L.ring(T1 + 5.75, lmv.focus.card, 1.2, 6);
  shot(T1 + 6.3, 'leads: the card moved');
  cap1.outAt(T1 + 7.0);

  // ================================================== 2 · QUOTE (7.62 – 14.62), Thu Dec 17, 8:55
  // QT-5981: Section menu → Show Job Area → 320 → Apply → the app rounds the floor up to whole
  // cartons and asks about labor → Keep labor at 320. The totals card (margin row) and the section
  // totals change with the money fix: every shot ends left of the card and above the totals.
  const T2 = 7.62;
  const Q = new Desktop({ css });
  const qb = st('quote', 'builder'), qm = st('quote', 'menu'), qj = st('quote', 'jobarea'), qr = st('quote', 'roundup'), qap = st('quote', 'applied');
  const qArea = ['area-1', 'area-2', 'area-3'].map((n) => st('quote', n));
  need(qb.focus, ['hdr', 'band'], 'quote/builder'); need(qr.focus, ['modal'], 'quote/roundup'); need(qap.focus, ['qtyMat', 'hint', 'qtyLab0', 'qtyLab2', 'areaInput'], 'quote/applied');
  const aMenu = act('quote', 'Section menu'), aSja = act('quote', 'Show Job Area'), aArea = act('quote', 'Job area', 'click'), tyArea = act('quote', 'Job area', 'type'), aApply = act('quote', 'Apply'), aKeep = act('quote', /^Keep labor/);
  const qRight = Math.min(...qb.keepOut.filter((k) => k.x > css.w / 2).map((k) => k.x)) - 10;   // left of the totals card
  const QA = at(qb.focus.hdr.x, 0, W / (qRight - qb.focus.hdr.x));                         // the page: header + section + its menu
  const bandR = qb.focus.band.x + qb.focus.band.w + 15;                                    // the Job Area bar, its section tabs whole
  const QB = at(Math.min(qRight, bandR) - W / 2, qb.focus.band.y - 11, 2);
  const QC = around(qr.focus.modal, 2);                                                    // "Round labor up?"
  const QD = (() => { const f = qap.focus, y0 = f.areaInput.y - 8, y1 = f.qtyLab2.y + f.qtyLab2.h + 10, z = Math.min(2, H / (y1 - y0)); return at(qRight - W / z, y0, z); })();
  guard('quote A', Q, [qb, qm, qj], [QA]); guard('quote A→B', Q, [qj], [QA, QB]); guard('quote B', Q, [qj, ...qArea, qr], [QB]);
  guard('quote B→C', Q, [qr], [QB, QC]); guard('quote C→D', Q, [qap], [QC, QD]); guard('quote D', Q, [qap], [QD]);
  const cap2 = new Caption({ num: '02', label: 'Quote', date: day(SC.quote.day), text: 'Type the area — whole<br>cartons figured for you',
    describe: `In quote ${X.quote.number} the Job Area bar is opened and ${tyArea.text} sq ft is applied ("${X.applyToast}"). ${X.cartons.name} comes in cartons of ${X.cartons.coverage} sq ft, so the floor rounds up to ${X.cartons.cartons} cartons = ${X.cartons.qty} sq ft; the app asks before rounding labor, and labor stays at ${tyArea.text} sq ft.` });
  let n2 = 0; const typed2 = [];
  const c2 = (t, a, still, fade) => { t = Q.click(t, a); n2 += 1; cap2.count(t, ctr({ click: n2, typed: typed2 })); if (still) Q.still(t + 0.03, still, fade == null ? 0.12 : fade); return t; };
  Q.still(T2, qb, 0);
  Q.camera(T2, 0, QA);
  Q.show(T2, 0.35); L.hide(T2 + 0.35, 0.01);
  cap2.inAt(T2 + 0.38);
  Q.cursorIn(T2 + 0.5, aMenu.x - 160, aMenu.y + 220);
  Q.move(T2 + 0.55, 0.45, aMenu.x, aMenu.y); c2(T2 + 1.08, aMenu, qm);
  shot(T2 + 1.3, 'quote: section menu');
  Q.move(T2 + 1.2, 0.32, aSja.x, aSja.y); c2(T2 + 1.58, aSja, qj);
  Q.camera(T2 + 1.66, 0.6, QB);                                             // the Job Area bar
  Q.move(T2 + 1.72, 0.45, aArea.x, aArea.y); c2(T2 + 2.25, aArea, null);
  qArea.forEach((s, i) => Q.still(T2 + 2.36 + i * 0.12, s, 0));
  typed2.push(tyArea.text); cap2.count(T2 + 2.62, ctr({ click: n2, typed: typed2 }));
  shot(T2 + 2.7, 'quote: 320 typed');
  Q.move(T2 + 2.66, 0.3, aApply.x, aApply.y); c2(T2 + 3.02, aApply, qr, 0.14);
  Q.camera(T2 + 3.1, 0.6, QC);                                              // the app asks: round labor up?
  shot(T2 + 3.6, 'quote: round labor up?');
  Q.move(T2 + 3.2, 0.48, aKeep.x, aKeep.y); c2(T2 + 3.78, aKeep, qap, 0.14);
  Q.camera(T2 + 3.92, 0.7, QD);                                             // 320 → 10 cartons; labor stays 320
  Q.move(T2 + 3.96, 0.5, aKeep.x + 140, aKeep.y + 160);
  Q.cursorOut(T2 + 4.3);
  const fq = qap.focus;
  Q.ring(T2 + 4.6, union(fq.qtyMat, fq.hint), 1.1, 5);
  shot(T2 + 5.0, 'quote: 10 cartons');
  Q.ring(T2 + 5.6, fq.qtyLab0, 0.95, 5);
  Q.ring(T2 + 5.6, fq.qtyLab2, 0.95, 5);
  cap2.outAt(T2 + 6.6);

  // ================================================== 3 · CUSTOMER APPROVES (14.62 – 20.62), 11:40
  // Chuck's phone: the quote link (QT-5981, the total) → Approve Quote → the app's toast → the page
  // reloads approved and locked → the APPROVED stamp at the top.
  const T3 = 14.62;
  const ap = SC.approve;
  const t0s = st('approve', 'tall-0'), tst = st('approve', 'toast'), t1s = st('approve', 'tall-1-approved');
  need(t0s.focus, ['total'], 'approve/tall-0'); need(t1s.focus, ['stamp', 'done'], 'approve/tall-1-approved');
  const aApprove = act('approve', 'Approve Quote');
  const dl = ap.steps.find((x) => x.kind === 'note' && x.overlay === 'dlpdf');
  const clock12 = (hm) => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')}`; };
  const PH = new Phone({ cssW: ap.css.w, viewH: ap.css.h, barH: 47, x: 1190, y: 70, time: clock12(ap.clock), barBg: '#eef0f4', pageBg: '#eef0f4' });
  const taxPct = (X.quote.taxLabel.match(/([\d.]+%)/) || [])[1];
  if (!taxPct) throw new Error('expected.quote.taxLabel has no rate: ' + X.quote.taxLabel);
  const cap3 = new Caption({ num: '03', label: 'Customer approves', date: day(ap.day), text: 'Approved from<br>their phone', big: true,
    describe: `On a phone, ${lead.name} opens the quote link: ${X.quote.number}, total ${money(X.quote.total)} with ${taxPct} tax. Approve Quote is tapped ("${X.customerToast}"); the page reloads approved and locked, stamped APPROVED, ${new Date(ap.day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}.` });
  PH.tall(T3, t0s, 0);
  if (dl) PH.fixedImg({ file: dl.file, css: { w: dl.box.w, h: dl.box.h }, dpr: ap.dpr, keepOut: [] }, dl.box);   // the page's fixed "Download PDF" button
  PH.scrollTo(T3, 0, 0);
  Q.hide(T3 - 0.1, 0.3);
  PH.show(T3 + 0.05, 0.35);
  tl.fromTo(PH.body, { y: 90 }, { y: 0, duration: FL.dur(T3 + 0.05, 0.8), ease: 'flOut', immediateRender: false }, filmT(T3 + 0.05));
  cap3.inAt(T3 + 0.35);
  PH.zoomTo(T3 + 0.5, 0.9, 1.12, PH.centre, PH.centre.x, PH.centre.y + 6);
  const sTot = Math.max(0, Math.round(t0s.focus.total.y - 470));            // TOTAL in the lower middle
  PH.scrollTo(T3 + 0.85, 0.8, sTot);
  const ft = t0s.focus.total;
  PH.ring(T3 + 1.6, { x: ft.x, y: ft.y - sTot, w: ft.w, h: ft.h }, 0.75, 7);
  shot(T3 + 1.9, 'phone: the total');
  PH.scrollTo(T3 + 2.2, 0.7, aApprove.scrollY);
  const tTap = PH.tapAt(T3 + 3.05, aApprove.x, aApprove.y, aApprove);
  cap3.count(tTap, ctr({ click: 1, tap: true }));
  PH.viewport(tTap + 0.05, tst, 0.08, T3 + 3.62);                            // the app's own toast
  shot(T3 + 3.3, 'phone: the toast');
  const flash = E('div', '', PH.page, { position: 'absolute', inset: '0', background: '#fff', opacity: 0, zIndex: '60' });   // the page reloads
  tl.to(flash, { opacity: 1, duration: 0.08, ease: 'none' }, filmT(T3 + 3.55));          // (the app's reload: real time)
  tl.to(flash, { opacity: 0, duration: 0.3, ease: 'none' }, filmT(T3 + 3.66));
  // q.html reloads itself after the approval (location.reload); the browser keeps the scroll
  // position, so the approved page comes back where the Approve button was.
  const sRe = Math.min(aApprove.scrollY, t1s.css.h - ap.css.h);
  PH.tall(T3 + 3.62, t1s, 0.01);
  PH.scrollTo(T3 + 3.62, 0, sRe);
  const fdn = t1s.focus.done;
  if (!(fdn.y - sRe > 0 && fdn.y + fdn.h - sRe < ap.css.h)) throw new Error('phone: "Quote Approved" is not on screen after the reload');
  PH.ring(T3 + 3.85, { x: fdn.x, y: fdn.y - sRe, w: fdn.w, h: fdn.h }, 0.7, 10);
  shot(T3 + 4.2, 'phone: Quote Approved');
  PH.scrollTo(T3 + 4.55, 0.65, 0);
  const stp = t1s.focus.stamp;                                               // level (run.mjs checks it)
  PH.zoomTo(T3 + 4.65, 0.85, 1.34, PH.at(stp.x + stp.w / 2, stp.y + stp.h / 2), PH.centre.x, 330);
  const POSTER = T3 + 5.55;                                                  // the APPROVED stamp + its caption
  shot(POSTER, 'phone: APPROVED (poster)');
  cap3.outAt(T3 + 5.72);

  // ================================================== 4 · WORK ORDER & INVOICE (20.62 – 32.62)
  // 4a, Thu Dec 17 12:05: the office turns the approval into WO-5981 + IN-5981. The quote's totals
  // card (margin row) stays out: shots end left of it, or above its margin row.
  const T4 = 20.62;
  const CV = new Desktop({ css });
  const cq = st('convert', 'quote'), cmd = st('convert', 'modal'), cdn = st('convert', 'done');
  need(cq.focus, ['btn', 'title'], 'convert/quote'); need(cmd.focus, ['modal'], 'convert/modal'); need(cdn.focus, ['toast'], 'convert/done');
  const aConv = act('convert', 'Create WO & Invoice'), aOk = act('convert', 'Create Work Order & Invoice');
  const cRight = Math.min(...cq.keepOut.filter((k) => k.x > css.w / 2).map((k) => k.x)) - 10;
  const SIDEBAR = cq.focus.title.x;                                          // the content's left edge
  const DOC = (right) => { const z = W / (right - SIDEBAR); return at(SIDEBAR, 0, z); };   // header + paper top
  const CD = DOC(cRight);
  const CM = around(cmd.focus.modal, 1.8);
  // The app's toast sits over the totals card, just above its margin row: the toast shot is the
  // strip from the header's top edge down to just above that row (no top bar, no cut badge).
  const mRow = cdn.keepOut.filter((k) => k.x > css.w / 2).reduce((a, k) => (k.y < a.y ? k : a));    // the margin row
  const tY0 = cdn.focus.title.y + 1, tY1 = mRow.y - 7;
  const zT = Math.min(cdn.dpr, H / (tY1 - tY0));
  const CT1 = at(mRow.x - 7 - W / zT, tY0, zT);                               // leg 1: zoom in, right edge still left of the card
  const CT2 = at(css.w - W / zT, tY0, zT);                                    // leg 2: pan right to the toast
  guard('convert doc', CV, [cq], [CD]); guard('convert doc→modal', CV, [cq, cmd], [CD, CM]);
  guard('convert modal', CV, [cmd, cdn], [CM]); guard('convert leg 1', CV, [cdn], [CM, CT1]); guard('convert leg 2', CV, [cdn], [CT1, CT2]);
  { const v = view(CV, CT2), t0 = cdn.focus.toast; if (!(t0.x >= v.x0 && t0.y + t0.h <= v.y1)) throw new Error('convert: the toast does not fit above the margin row'); }
  const cap4a = new Caption({ num: '04', label: 'Work order', date: day(SC.convert.day), text: 'One click makes the work<br>order and invoice',
    describe: `In the office, approved quote ${X.quote.number} shows Create WO & Invoice. After a confirm, the app creates work order ${X.workOrderNumber} and invoice ${X.invoiceNumber} and turns the lead into a customer ("${X.approvalToast}").` });
  CV.still(T4, cq, 0);
  CV.camera(T4, 0, CD);
  CV.show(T4, 0.35); PH.hide(T4, 0.3);
  cap4a.inAt(T4 + 0.38);
  shot(T4 + 0.7, 'convert: the approved quote');
  CV.cursorIn(T4 + 0.48, aConv.x + 150, aConv.y + 230);
  CV.move(T4 + 0.52, 0.42, aConv.x, aConv.y);
  let t = CV.click(T4 + 1.0, aConv); cap4a.count(t, ctr({ click: 1 }));
  CV.still(t + 0.03, cmd, 0.14);
  CV.camera(T4 + 1.1, 0.55, CM);
  CV.move(T4 + 1.2, 0.42, aOk.x, aOk.y);
  t = CV.click(T4 + 1.7, aOk); cap4a.count(t, ctr({ click: 2 }));
  CV.still(t + 0.03, cdn, 0.14);
  CV.move(T4 + 1.82, 0.4, aOk.x + 60, aOk.y + 170);
  CV.cursorOut(T4 + 2.05);
  CV.camera(T4 + 1.9, 0.5, CT1, 'power2.in');                                 // the app's toast, read up close
  CV.camera(T4 + 2.4, 0.55, CT2, 'power2.out');
  CV.ring(T4 + 2.85, cdn.focus.toast, 0.5, 4);
  shot(T4 + 3.05, 'convert: WO-5981 & IN-5981 created');
  cap4a.outAt(T4 + 3.28, true);

  // 4b, Fri Dec 18 9:20: WO-5981 — Order Materials → select all → Finish (Ready to Schedule) →
  // Schedule Install: Tue Dec 22 → Wed Dec 23, Ruben Ortiz → Scheduled. The work order totals card
  // changes with the money fix: every shot ends left of it. The order dialog is wider than that, so
  // the page behind it (dimmed) is shown on one layer and the page after it on a second (WO2).
  const T4b = T4 + 3.5;
  const WO = new Desktop({ css }), WO2 = new Desktop({ css });
  const w0 = st('wo', 'start'), wom = st('wo', 'om-modal'), wos = st('wo', 'om-selected'), word = st('wo', 'ordered'), wsi = st('wo', 'si-modal');
  const wS = ['start-1', 'start-2'].map((n) => st('wo', n)), wss = st('wo', 'si-start'), wE = ['end-1', 'end-2'].map((n) => st('wo', n)), wse = st('wo', 'si-end'), wsr = st('wo', 'si-installer'), wsc = st('wo', 'scheduled');
  need(word.focus, ['badge'], 'wo/ordered'); need(wom.focus, ['modal'], 'wo/om-modal'); need(wsi.focus, ['modal'], 'wo/si-modal'); need(wsc.focus, ['badge', 'wsGrid'], 'wo/scheduled');
  const aOM = act('wo', 'Order Materials'), aSel = act('wo', 'Select all'), aFin = act('wo', 'Finish'), aSI = act('wo', 'Schedule Install'), aSD = act('wo', 'Start date', 'click'), aIns = act('wo', 'Installer'), aSch = act('wo', 'Schedule');
  const kRuben = act('wo', /^Pick /, 'keys');
  const wRight = Math.min(...w0.keepOut.map((k) => k.x)) - 10;
  const WD = DOC(Math.min(wRight, cRight));
  const WOM = around(wom.focus.modal, Math.min(2, W / (wom.focus.modal.w + 40), H / (wom.focus.modal.h + 60)));
  const WSI = around(wsi.focus.modal, 1.8);
  // after Schedule: back to the document framing (a closer one would cut the notes card in half:
  // these stills are 2x, so the closest framing left of the totals card is 960 css px wide)
  const WSC = WD;
  guard('wo doc', WO, [w0], [WD]); guard('wo order dialog', WO, [wom, wos], [WOM]);
  guard('wo2 doc', WO2, [word], [WD]); guard('wo2 doc→install', WO2, [word, wsi], [WD, WSI]);
  guard('wo2 install', WO2, [wsi, ...wS, wss, ...wE, wse, wsr, wsc], [WSI]); guard('wo2 scheduled', WO2, [wsc], [WSI, WSC]);
  const span = (wse.span || '').replace(/^\S+\s/, '');
  if (!/install/.test(span)) throw new Error('wo/si-end: no install span recorded (' + wse.span + ')');
  const cap4b = new Caption({ num: '04', label: 'Work order', date: day(SC.wo.day), text: 'Order the materials,<br>book the install',
    describe: `The next morning, work order ${X.workOrderNumber}: Order Materials, select all, Finish — the purchase order is marked ordered and the work order moves to Ready to Schedule. Schedule Install: start ${longDay(Y.installStart)}, end ${longDay(Y.installEnd)} (${span}), installer ${Y.installer} — Scheduled.` });
  let n4 = 0, d4 = 0; const typed4 = [];
  const chip4 = (t) => cap4b.count(t, ctr({ click: n4, dates: d4, typed: typed4 }));
  const c4 = (D, t, a, still, fade) => { t = D.click(t, a); n4 += 1; chip4(t); if (still) D.still(t + 0.03, still, fade == null ? 0.12 : fade); return t; };
  WO.still(T4b, w0, 0);
  WO.camera(T4b, 0, WD);
  WO.show(T4b, 0.3); CV.hide(T4b + 0.3, 0.01);
  cap4b.inAt(T4b + 0.05, true);
  WO.cursorIn(T4b + 0.3, aOM.x + 160, aOM.y + 220);
  WO.move(T4b + 0.34, 0.4, aOM.x, aOM.y); c4(WO, T4b + 0.78, aOM, wom, 0.12);
  WO.camera(T4b + 0.98, 0.5, WOM);                                           // the order dialog (the page behind is gone)
  WO.move(T4b + 1.0, 0.42, aSel.x, aSel.y); c4(WO, T4b + 1.48, aSel, wos, 0.1);
  shot(T4b + 1.7, 'wo: order dialog');
  WO.move(T4b + 1.58, 0.42, aFin.x, aFin.y);
  const tFin = c4(WO, T4b + 2.06, aFin, null);
  // the work order after Finish, on its own layer at the document framing
  WO2.still(tFin + 0.03, word, 0);
  WO2.camera(tFin + 0.03, 0, WD);
  WO2.show(tFin + 0.03, 0.25); WO.hide(tFin + 0.3, 0.01);
  WO2.cursorIn(tFin + 0.05, aFin.x, aFin.y);                                  // (off frame: it comes in from the corner)
  WO2.ring(tFin + 0.3, word.focus.badge, 0.75, 4);                           // READY TO SCHEDULE
  shot(tFin + 0.6, 'wo: ready to schedule');
  WO2.move(tFin + 0.28, 0.5, aSI.x, aSI.y); c4(WO2, tFin + 0.86, aSI, wsi, 0.12);
  const tSI = tFin + 0.86;
  WO2.camera(tSI + 0.08, 0.55, WSI);
  WO2.move(tSI + 0.14, 0.38, aSD.x, aSD.y); c4(WO2, tSI + 0.58, aSD, null);
  wS.forEach((s, i) => WO2.still(tSI + 0.7 + i * 0.16, s, 0));
  WO2.still(tSI + 1.06, wss, 0.08); d4 = 1; chip4(tSI + 1.06);               // Tab: the end date (auto = start)
  wE.forEach((s, i) => WO2.still(tSI + 1.3 + i * 0.14, s, 0)); d4 = 2; chip4(tSI + 1.44);
  shot(tSI + 1.5, 'wo: end date typed');
  WO2.move(tSI + 1.5, 0.32, aIns.x, aIns.y); c4(WO2, tSI + 1.88, aIns, wse, 0.1);   // leaving End: "2-day install"
  WO2.still(tSI + 2.12, wsr, 0.1); typed4.push(kRuben.text); chip4(tSI + 2.12);   // type-ahead: Ruben Ortiz
  shot(tSI + 2.2, 'wo: installer picked');
  WO2.move(tSI + 2.2, 0.36, aSch.x, aSch.y); c4(WO2, tSI + 2.62, aSch, wsc, 0.14);
  WO2.move(tSI + 2.75, 0.5, aSch.x + 120, aSch.y + 170);
  WO2.cursorOut(tSI + 3.0);
  WO2.camera(tSI + 2.78, 0.6, WSC);                                           // SCHEDULED, Dec 22 → 23, Ruben Ortiz
  WO2.ring(tSI + 3.45, wsc.focus.badge, 0.9, 4);
  WO2.ring(tSI + 3.65, wsc.focus.wsGrid, 1.1, 6);
  shot(tSI + 4.0, 'wo: scheduled');
  const T5 = 32.62;
  if (tSI + 3.65 + 1.1 + 0.3 > T5 + 0.3) throw new Error('chapter 4 runs into chapter 5');
  cap4b.outAt(T5 - 0.5);

  // ================================================== 5 · GET PAID (32.62 – 37.62), Mon Dec 28
  // IN-5981: Take Payment (the balance is filled in) → Check → #2318 → Record Payment → Paid in Full,
  // then the document's own BALANCE DUE $0.00 (a cut down the page, on a second layer at 3×). The
  // totals card ("$-0.00", margin) and the section totals stay out of frame.
  const PY = new Desktop({ css }), PY2 = new Desktop({ css });
  const p0 = st('pay', 'start'), pmd = st('pay', 'modal'), pck = st('pay', 'check'), pN = ['checkno-1', 'checkno-2', 'checkno-3', 'checkno-4'].map((n) => st('pay', n)), ppd = st('pay', 'paid'), ppb = st('pay', 'paid-balance');
  need(pck.focus, ['modal'], 'pay/check'); need(ppd.focus, ['paid', 'badge'], 'pay/paid'); need(ppb.focus, ['bal', 'table'], 'pay/paid-balance');
  const aTP = act('pay', 'Take Payment'), aMeth = act('pay', 'Method'), kCheck = act('pay', /^Pick /, 'keys'), aCN = act('pay', 'Check number', 'click'), tyCN = act('pay', 'Check number', 'type'), aRec = act('pay', 'Record Payment');
  const pRight = Math.min(...ppd.keepOut.filter((k) => k.x > css.w / 2).map((k) => k.x)) - 10;
  const PD = DOC(pRight);
  const PM = (() => { const m = union(pmd.focus.modal, pck.focus.modal), z = Math.min(2, H / (m.h + 40)), x0 = Math.min(m.x - 40, pRight - W / z); return at(x0, m.y + m.h / 2 - H / 2 / z, z); })();
  const PH1 = PD;                                                              // ✓ Paid in Full · PAID (a 2x still: closer would cut the notes card)
  const PB = (() => { const b = ppb.focus.bal, tb = ppb.focus.table, z = Math.min(ppb.dpr * 0.75, W / (pRight - tb.x + 18)); return at(pRight - W / z, b.y + b.h / 2 - H / 2 / z, z); })();
  guard('pay doc', PY, [p0], [PD]); guard('pay doc→dialog', PY, [p0, pmd], [PD, PM]);
  guard('pay dialog', PY, [pmd, pck, ...pN, ppd], [PM]); guard('pay paid', PY, [ppd], [PM, PH1]); guard('pay balance', PY2, [ppb], [PB]);
  const cap5 = new Caption({ num: '05', label: 'Get paid', date: day(SC.pay.day), text: 'Balance paid by check —<br>recorded in a few clicks',
    describe: `On invoice ${X.invoiceNumber}: Take Payment fills in the ${money(Y.balanceCheck.amount)} balance; method Check, check number ${tyCN.text}, Record Payment. Paid in Full — the invoice reads Balance Due $0.00.` });
  let n5 = 0; const typed5 = [];
  const c5 = (t, a, still, fade) => { t = PY.click(t, a); n5 += 1; cap5.count(t, ctr({ click: n5, typed: typed5 })); if (still) PY.still(t + 0.03, still, fade == null ? 0.12 : fade); return t; };
  PY.still(T5, p0, 0);
  PY.camera(T5, 0, PD);
  PY.show(T5, 0.35); WO2.hide(T5 + 0.35, 0.01);
  cap5.inAt(T5 + 0.38);
  PY.cursorIn(T5 + 0.45, aTP.x + 150, aTP.y + 220);
  PY.move(T5 + 0.5, 0.36, aTP.x, aTP.y); c5(T5 + 0.9, aTP, pmd);
  PY.camera(T5 + 0.98, 0.5, PM);
  PY.move(T5 + 1.04, 0.3, aMeth.x, aMeth.y); c5(T5 + 1.38, aMeth, null);
  PY.still(T5 + 1.6, pck, 0.1); typed5.push(kCheck.text); cap5.count(T5 + 1.6, ctr({ click: n5, typed: typed5 }));   // type-ahead: Check
  PY.move(T5 + 1.66, 0.28, aCN.x, aCN.y); c5(T5 + 1.98, aCN, null);
  pN.forEach((s, i) => PY.still(T5 + 2.08 + i * 0.1, s, 0));
  typed5.push(tyCN.text); cap5.count(T5 + 2.4, ctr({ click: n5, typed: typed5 }));
  shot(T5 + 2.45, 'pay: check #2318');
  PY.move(T5 + 2.46, 0.32, aRec.x, aRec.y); c5(T5 + 2.84, aRec, ppd);
  PY.move(T5 + 2.95, 0.45, aRec.x + 120, aRec.y + 160);
  PY.cursorOut(T5 + 3.15);
  PY.camera(T5 + 2.95, 0.5, PH1);                                            // ✓ Paid in Full · PAID
  PY.ring(T5 + 3.4, ppd.focus.paid, 0.6, 4);
  PY.ring(T5 + 3.4, ppd.focus.badge, 0.6, 4);
  shot(T5 + 3.6, 'pay: paid in full');
  // down the page (a cut): BALANCE DUE $0.00
  PY2.still(T5 + 3.9, ppb, 0);
  PY2.camera(T5 + 3.9, 0, PB);
  PY2.show(T5 + 3.9, 0.3); PY.hide(T5 + 4.2, 0.01);
  PY2.ring(T5 + 4.22, ppb.focus.bal, 0.55, 4);
  shot(T5 + 4.5, 'pay: balance due $0.00');
  cap5.outAt(T5 + 4.6);

  // ================================================== 6 · JOB COSTING (37.62 – 42.4), Tue Dec 29
  // The job table (framed from just under the shop-wide "who is owed" strip) → WO-5981's costing:
  // estimate vs actual, margin before commission, profit after.
  const T6 = 37.62;
  const C = new Desktop({ css });
  const cl = st('cost', 'list'), cdt = st('cost', 'detail');
  need(cl.focus, ['row', 'owed'], 'cost/list'); need(cdt.focus, ['strip', 'marginCell', 'profitCell', 'h1'], 'cost/detail');
  const aRow = act('cost', /^Open .* costing$/);
  const CL = (() => { const y0 = cl.focus.owed.y + cl.focus.owed.h + 8, z = H / (css.h - y0); return at(cl.focus.row.x - 12, y0, z); })();
  if (cl.focus.filters && !(view(C, CL).y0 < cl.focus.filters.y)) throw new Error('cost list: the framing cuts the filter card');
  const fd = cdt.focus;
  // the whole costing page, edge to edge (both cards whole: at 2x, any closer framing cuts one)
  const CDT = (() => { const x0 = fd.strip.x - 12, x1 = fd.strip.x + fd.strip.w + 12, z = W / (x1 - x0); return at(x0, fd.h1.y - 40, z); })();
  guard('cost list', C, [cl], [CL]); guard('cost detail', C, [cdt], [CL, CDT]);
  const stripText = () => {
    const n = SC.cost.steps.find((x) => x.kind === 'note' && x.strip); const s = n ? n.strip : '';
    const g = (k) => { const m = s.match(new RegExp(k + ' ([^ ]+)', 'i')); if (!m) throw new Error('costing strip: no ' + k + ' in "' + s + '"'); return m[1]; };
    return `revenue ${g('Revenue')}, estimated cost ${g('Estimated')}, actual ${g('Actual')} (${g('Variance')} over), margin ${g('Margin')} before commission, profit ${g('Profit')} after commission`;
  };
  const cap6 = new Caption({ num: '06', label: 'Job costing', date: day(SC.cost.day), text: 'Estimate vs actual, margin<br>and profit — ready when the job is',
    describe: `Job costing for ${X.workOrderNumber}: ${stripText()}.` });
  C.still(T6, cl, 0);
  C.camera(T6, 0, CL);
  C.show(T6, 0.35); PY2.hide(T6 + 0.35, 0.01);
  cap6.inAt(T6 + 0.38);
  C.cursorIn(T6 + 0.45, aRow.x + 140, aRow.y + 180);
  C.move(T6 + 0.5, 0.42, aRow.x, aRow.y);
  shot(T6 + 0.8, 'costing: the job list');
  t = C.click(T6 + 0.98, aRow); cap6.count(t, ctr({ click: 1 }));
  C.still(t + 0.03, cdt, 0.16);
  C.camera(T6 + 1.08, 0.85, CDT);                                            // the metric strip, header to Mark Paid
  C.move(T6 + 1.1, 0.5, aRow.x + 120, aRow.y + 150);
  C.cursorOut(T6 + 1.35);
  const mc = fd.marginCell, pc = fd.profitCell;
  C.ring(T6 + 1.95, union(mc, pc), 1.6, 7);
  shot(T6 + 2.6, 'costing: margin + profit');
  cap6.outAt(T6 + 4.3);

  // ================================================== END CARD (42.4 – the song's end)
  const TE = 42.4, CARD = { min: 2.4, max: 3.0 };
  const TEF = filmT(TE);                                                          // the end card's start, film seconds
  if (Math.abs(TEF - PACE[PACE.length - 1][1]) > 1e-9 || PACE[PACE.length - 1][0] !== TE) throw new Error('PACE must end on the end card (' + TE + ')');
  const fit = window.__FIT;
  // the fit's length is a whole number of frames (`frames`; its `duration` is rounded to 6 decimals,
  // so 1603 frames read 53.433333 there): the film lasts exactly frames / fps
  const fitDur = fit && Number.isInteger(fit.frames) ? fit.frames / fit.fps : NaN;
  const FIT_OK = !!(fit && fit.fps === FL.FPS && Math.abs(fit.duration - fitDur) < 1e-5 && Math.abs(fit.contentEnd - TEF) < 1e-6 && fitDur >= TEF + CARD.min - 1e-6 && fitDur <= TEF + CARD.max + 1e-6);
  const DUR = FIT_OK ? fitDur : TEF + 2.9;                                     // provisional until audio/fit_music.py has run
  document.getElementById('end-logo').src = '/brand/floorlogic-lockup-horizontal-reversed.svg';
  tl.to('#end', { opacity: 1, duration: 0.45, ease: 'none' }, filmT(TE));
  tl.fromTo('#end .logo', { opacity: 0, y: 18, scale: 0.97 }, { opacity: 1, y: 0, scale: 1, duration: 0.6, ease: 'flOut', immediateRender: false }, filmT(TE + 0.2));
  tl.fromTo('#end h1', { opacity: 0, y: 22 }, { opacity: 1, y: 0, duration: 0.6, ease: 'flOut', immediateRender: false }, filmT(TE + 0.4));
  tl.fromTo('#end p.sub', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.55, ease: 'flOut', immediateRender: false }, filmT(TE + 0.6));
  tl.fromTo('#end .url', { opacity: 0, y: 14, scale: 0.98 }, { opacity: 1, y: 0, scale: 1, duration: 0.55, ease: 'flOut', immediateRender: false }, filmT(TE + 0.8));
  gsap.set(['#end .logo', '#end h1', '#end p.sub', '#end .url'], { opacity: 0 });
  C.hide(TE + 0.45, 0.01);
  if (cap6.cue.end > TEF + 0.01) throw new Error('chapter 6 caption runs into the end card');
  tl.to({}, { duration: 0.01 }, DUR - 0.01);                                   // (DUR is film seconds)
  shot(TE + 1.6, 'end card');
  cues.push({ num: '', label: 'End', text: 'FloorLogic. Start your free 14-day trial. No credit card · No setup fee. floorlogic.vercel.app', describe: '', start: TEF, end: DUR, count: '' });

  const sfxCount = FL.checkAllDrawn(M);                                       // every recorded click / tap is on screen once
  // chapter seek points: each scene's film start + 0.38 s, a whole second (checked)
  const chap = (t) => { if (!t) return 0; const f = filmT(t) + 0.38; if (Math.abs(f - Math.round(f)) > 1e-6) throw new Error('scene at ' + t + ' starts ' + filmT(t).toFixed(3) + ' s: not 0.38 s before a whole second'); return Math.round(f); };
  window.__CHAPTERS = [
    { at: chap(T1), label: 'Leads move themselves', detail: 'Pick a survey date' },
    { at: chap(T2), label: 'Quote the job', detail: 'Cartons counted for you' },
    { at: chap(T3), label: 'Customer approves', detail: 'On their phone' },
    { at: chap(T4), label: 'Work order & invoice', detail: 'One click, then schedule' },
    { at: chap(T5), label: 'Get paid', detail: 'Balance hits $0' },
    { at: chap(T6), label: 'Know the profit', detail: 'Before and after commission' },
  ];
  window.__CUES = cues;
  window.__POSTER = filmT(POSTER);
  window.__SFX = FL.sfx;                       // [{ t, kind: 'click'|'tap', label, scene }] on press frames (film seconds)
  window.__CONTENT_END = TEF;
  window.__CARD = CARD;
  window.__FIT_OK = FIT_OK;
  window.__DUR = DUR;
  window.__SHOTS = SHOTS;
  window.__PACE = PACE;
  window.__TIMES = { T1: filmT(T1), T2: filmT(T2), T3: filmT(T3), T4: filmT(T4), T4b: filmT(T4b), T5: filmT(T5), T6: filmT(T6), TE: TEF, sfx: sfxCount };
})();

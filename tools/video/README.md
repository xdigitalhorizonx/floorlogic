# Demo video tools

Films the FloorLogic app fully offline and renders the 53-second site video with its soundtrack
(`public/video/floorlogic-demo.*`). Nothing here touches a database; the only network step is
`git fetch` in the demo repo (step 0 below).

## Hard rules
- Never point this at landmarkflooring.app, floorlogicdemo.vercel.app or any Supabase project.
- The app runs on 127.0.0.1 against an in-memory Supabase stand-in (`harness/sb-stub.js`).
- Three network locks (DNS, request interception, block list). A run fails on any request to a
  forbidden host AND on any outside request that no local answer covers (see Isolation).
- Headless Chrome only, always `--mute-audio`; ports 4480–4488 (`harness/ports.mjs`; 4489 is the
  dead proxy). Stop only processes these scripts start.
- **Nothing is ever played aloud on this PC** (no speakers, no browser playback with sound). The
  soundtrack is proven by analysis only: ffmpeg ebur128 / astats / silencedetect, a spectrogram
  PNG, and a table of every sound's onset vs its action time (`audio/verify.py`).
- **The song's license**: never commit or hand out the raw track. It is read by path only
  (`FL_MUSIC`, default `audio/config.py` → `C:/dev/floorlogic-music/take-1.wav`); everything
  derived from it goes to `out/` (gitignored). The mixed video may be published.
- Fictional data only; the "never on camera" list below stays hidden; every still is checked.
- Nothing tilted (owner, 2026-10-14): no drag ghost, the APPROVED stamp is levelled (see harness).
- Never on camera in the film: the word "AI" (Caspar is "Caspar"), "Landmark", "Erick", the 855
  number, the real license number, "Casper" — plus everything in the list below.
- Nothing soft: no camera zoom may draw a still larger than its captured pixels (checked per frame).

## Setup
1. `npm install` in this folder (puppeteer-core only; uses your installed Chrome).
2. Python 3.12 with numpy + scipy; ffmpeg/ffprobe on PATH (libx264, libvpx-vp9, aac, libopus).
3. The app: `node export-app.mjs [--fetch]` writes the demo repo's `origin/main` into `app-export/`
   with `git show` (never a checkout; `--fetch` updates `origin/main` only) + `app-export/EXPORT.json`
   (commit, date, subject, a sha1 per file). `FL_APP_DIR` can point the harness elsewhere.
4. The story: `node ../export-fixture.mjs --out=harness/fixture.json` (see Fixture). `film.mjs`
   runs both exports itself.

## Film the site video (end to end)
From this folder (Git Bash: also `MSYS_NO_PATHCONV=1`):

    node film.mjs              # git fetch the demo repo, export, film, mix, encode, publish
    node film.mjs --no-fetch   # export the demo repo's current origin/main
    node film.mjs --no-export  # keep app-export/ as it is

It stops at the first failure (about 15 minutes in all). Each step's pass line:
0. `export-app.mjs --fetch` — `EXPORT OK — origin/main = <sha> …` and what changed since the last export.
1. `../export-fixture.mjs` — `wrote …/harness/fixture.json`.
2. `harness/smoke.mjs` + `harness/qsmoke.mjs` — `SMOKE OK`, `QSMOKE OK`, `ISOLATION OK` each.
3. `capture/run.mjs` — films the app with real clicks / taps / keys into `capture/stills/` +
   `capture/manifest.json`; every still passes the camera checks and every on-screen value is
   compared with the dataset (PASS lines); ends `ISOLATION OK` + `ALL CHECKS PASSED — 47 stills`.
4. `comp/timeline-json.mjs` — builds the cut and writes its sound cues: `TIMELINE OK — 25 clicks + 1 taps …`
   → `out/timeline.json` (`{fps, contentEnd, minCard, maxCard, events:[{t, kind, label, action}]}`).
5. `audio/fit_music.py --max-stretch 0` — fits the song to the cut by whole bars, never stretched
   (see Soundtrack) → `out/music-fit.wav/.json`.
6. `comp/render.mjs --fps=30` — `frames/f#####.png` with the frame QA on every frame (`FRAME QA OK —
   1603 frames …`; `out/frame-qa.json`) + `out/film-meta.json`. Refuses to run if `out/timeline.json`
   no longer matches the cut or the song is not fitted to it. Dev aids (never overwrite the film's
   files): `--check-only` (QA every frame, no screenshots), `--keyframes` (the cut's key moments →
   `out/keyframes/`), `--only=12.5,20` (probe stills).
7. `audio/mix.py` — `out/mix.wav` (24-bit, exactly the film's length) + `out/sfx-placed.json`.
8. `comp/encode.mjs` — `public/video/floorlogic-demo.mp4` (x264 slow, tune animation, CRF 25.5
   stepping up 0.5 until the file fits 9 MB, never past 28; yuv420p, faststart; AAC-LC 48 kHz
   stereo 160 kbps), `.webm` (VP9 two-pass CRF 36; Opus 48 kHz
   stereo 128 kbps constrained VBR — plain VBR spends ~160 kbps on this song), `-poster.jpg` (the poster frame, best JPEG under 160 KB), `out/contact-sheet.png`,
   `out/film-probe.txt`. `ENCODE OK` needs exactly one audio stream per file with those specs, the
   cut's length, MP4 ≤ 9 MB = 9e6 bytes (the site's player has `preload="none"`), faststart.
9. `audio/verify.py` — `out/audio-report.md/.json` + `out/audio-spectrogram.png`; exit 0 = every gate passed.
10. `comp/publish-meta.mjs` — `public/video/floorlogic-demo.vtt` (one cue per burned-in caption: its
    words, what happens, the action count) and `src/data/video.ts` (chapters, the length in whole
    seconds, the cut's date). `--dry` prints both.

`capture/screens.mjs` (reference screenshots) still targets the October story and does not run on
the December fixture; `harness/devshot.mjs` makes quick screenshots of any route into `out/dev/`.

## The film (cut of 2026-12-19, 53.4 s, 6 chapters + end card)
The Chuck Miller story of the site's try-it modules (`src/data/sample-data.ts`): lead LD-101 →
quote QT-5981 → WO-5981 / IN-5981, installer Ruben Ortiz, rep Jeff Bozos. Filmed on the demo's
`origin/main` 14ea638 (= landmark-flooring-app 2f5ba24, 2026-12-19). Times are film seconds; the
cut is authored on the Dec 17 clock (42.4 s of content) and paced 1.19× (see Pacing).

| Time | Chapter (site chip) | What is filmed (all real input in the current app) | Caption · chip |
|---|---|---|---|
| 0.0–9.6 | 0:00 Leads move themselves | Thu Dec 17, 7:35. Leads → Pipeline board, the whole board under its stats line: Chuck Miller (LD-101, New) → Schedule survey → day 17 → From 8:00 AM → To 8:45 AM → Save: the app moves the card to Site Survey Scheduled (New 4 → 3, Site Survey Scheduled 3 → 4) | 01 Pick a survey date — the lead moves itself · 6 clicks · typed 8:00 AM, 8:45 AM |
| 9.6–17.6 | 0:10 Quote the job | 8:55. QT-5981 draft: Section menu → Show Job Area → 320 → Apply → the app rounds Great Basin up to 10 cartons = 334 sq ft and asks about labor → Keep labor at 320 | 02 Type the area — whole cartons figured for you · 5 clicks · typed 320 |
| 17.6–24.6 | 0:18 Customer approves | 11:40. q.html on a 430 px phone: QT-5981, TOTAL $2,901.93 → Approve Quote (tap) → the app's toast → the page reloads approved and locked → the APPROVED stamp (poster frame) | 03 Approved from their phone · 1 tap |
| 24.6–28.7 | 0:25 Work order & invoice | 12:05. The office: Create WO & Invoice → the app's confirm → the toast "Quote QT-5981 approved! Work Order WO-5981 & Invoice IN-5981 created." | 04 One click makes the work order and invoice · 2 clicks |
| 28.7–38.6 | (same) | Fri Dec 18, 9:20. WO-5981: Order Materials → Select all → Finish (Ready to Schedule) → Schedule Install: start 12/22/2026, end 23, Ruben (type-ahead) → Scheduled | 04 Order the materials, book the install · 7 clicks · 2 dates · typed Ruben |
| 38.6–44.6 | 0:39 Get paid | Mon Dec 28, 11:20. IN-5981: Take Payment (balance $1,450.96 filled in) → Check (type-ahead) → #2318 → Record Payment → ✓ Paid in Full · PAID → the paper's BALANCE DUE $0.00 (a cut) | 05 Balance paid by check — recorded in a few clicks · 4 clicks · typed Check, 2318 |
| 44.6–50.5 | 0:45 Know the profit | Tue Dec 29, 10:00. Job Costing list (the Prasads' WO-330 among the rows above) → WO-5981: revenue $2,808.26, estimate $1,094.14, actual $1,136.52 (+$42.38: the deposit's card fee), margin 59.5% before commission, profit $1,538.00 after | 06 Estimate vs actual, margin and profit — ready when the job is · 1 click |
| 50.5–53.4 | — | end card: logo, "Start your free 14-day trial", "No credit card · No setup fee", floorlogic.vercel.app; the song's last hit at 50.59 s | — |

Story clock (America/Los_Angeles, `story.clock` in the fixture): Thu Dec 17 — survey booked 7:35
(film-only times: board 7:35, survey 8:00–8:45), quote drafted 8:50 / builder 8:55, sent 9:05, first
viewed 11:32, approved 11:40, converted 12:05. Fri Dec 18 deposit paid online + materials ordered
(9:20). Mon Dec 21 PO received; Tue Dec 22 – Wed Dec 23 install (Ruben Ortiz); Thu Dec 24 the app
moves the WO to Final Invoice by itself; Mon Dec 28 balance by check #2318; Tue Dec 29 Ruben's
payout and the costing. Off camera, between scenes, rows are written from the dataset into the
offline store while no app tab is open (`capture/dataset.mjs`): the quote's draft / Save / Mark Sent
/ customer link, the deposit, the PO's receipt, the installer's bill. The capture proves the times
on camera: the quote's version menu (Sent 9:05 AM) and its 👁 activity (first viewed 11:32 AM,
approved 11:40 AM) — off-cut stills `convert-05/06-proof-*`.

The dataset's other thread runs first, off camera, through the same app (`story.thread330` in the
fixture; film-only times): QT-330 (Dev & Anjali Prasad, LD-056) is sent Thu Dec 17 4:40 PM; on Fri
Dec 18 the customer approves it on its link at 7:40 (the stand-in's `approve_quote_by_token`, as
q.html calls it: Summit XL Rigid Core — Smoked Hickory + Stairs — carpet), the office converts it at
8:05 (WO-330 / IN-330, LD-056 → customer with a "Home" site), the deposit lands at 8:20, and at 8:50
Order Materials orders its four lines (the app numbers them JPO-1193…1196) — so at 9:20 Chuck's
PO is JPO-1197, as on the site. Its receipt, the Dec 22–23 install (Tanner Cole), the final payment (Dec 28) and
Tanner's payout + Mark Paid (Tue Dec 29, 9:30) are written from the dataset. Every value is checked
(PASS `thread:` lines); WO-330 is a row of the costing list on camera.

How it is built:
- **Stills**: desktop 1920×1080 CSS @2× (the conversion toast and BALANCE DUE stills @3×), the phone
  430×885 @3× under a drawn status bar. Typing is a still per key.
- **Camera** (`comp/engine.js`, `comp/timeline.js`): zoom ≤ each still's pixel density, every
  framing computed from the boxes measured in the manifest. Document screens share one framing
  (content left edge to just left of the totals card, top bar in), so their cross-fades line up;
  close-ups end on whole elements (no half cards: a 2× still allows 960 css px at most).
- **Keep-out boxes** (recorded with each still): any `$-0.00` text (automatic), the Leads stats
  line, and everything the money fix changes: the builder's margin row and section totals, the
  work order's totals card, the invoice's totals card. `timeline.js` checks every framing and move
  against them while the cut is built (a move keeps a box out when both framings keep it out on
  the same side: each window edge moves one way only), and the frame QA checks every frame.
- **Counts** in the caption chips come only from the actions the capture recorded; every recorded
  click and tap is drawn exactly once (`FL.checkAllDrawn`).
- **Pacing** (owner, 2026-12-19: "the clicking 20% slower"): `timeline.js` is authored on the Dec 17
  clock and `PACE` lays it on the film's clock, one knot per scene start (`FL.pace`, `comp/engine.js`):
  leads 1.26×, quote 1.14×, approve 1.17×, work order 1.17×, get paid 1.20×, costing 1.24× (1.19×
  over the content). Cursor travel, the holds before and after each click, typing gaps, scrolls,
  camera moves and rings stretch; the app's own changes (still cross-fades, q.html's reload, the
  click / tap press, caption entrances) keep their real durations. Nothing is time-stretched: every
  frame is drawn at its film time from the captured stills. Each chapter still starts on a whole
  second (checked), and the end card keeps its length (the clock runs 1:1 after the last knot).
- **Captions / chapters**: `comp/timeline.js` (texts; the `.vtt` descriptions quote the manifest's
  values) → `out/film-meta.json` → `publish-meta.mjs`. The site reads the length and the cut's date
  from `src/data/video.ts`: `VideoSection.astro` (heading "Fifty-three seconds.", the poster pill
  "0:53 · captions on", the label), the footer and hero "Watch the 53-second demo" links, and the
  schema.org VideoObject (`src/lib/schema.ts`: name, duration, uploadDate).

## Soundtrack (`audio/`)
- **The song** (`fit_music.py`): beat grid (take-1: 118 BPM, bar 2.034 s); the film ends where the
  song ends, with its final hit on the end card: `contentEnd` 50.53 s, card 2.4–3.0 s. Whole bars
  are cut (a cut that is too long) or repeated (a film longer than the song) only where the song
  repeats (chroma + spectrum similarity), each splice an equal-power 40 ms crossfade ending 5 ms
  before the bar line. `film.mjs` allows no time-stretch (`--max-stretch 0`); the script alone
  allows ≤ 3 % when no bar count fits. Take-1 today: bars 6–8 repeated (at 20.08 s back to
  13.98 s, similarity 0.929), no stretch, final hit 50.593 s, 53.433 s = 1603 frames, card 2.90 s.
  Pick another take with `FL_MUSIC=…/take-2.wav node film.mjs`.
- **Sounds** (`mix.py`): `sfx/click.wav` on every desktop click, `sfx/tap.wav` on every phone tap, at
  the press frame from `out/timeline.json`; no typing sounds. Both are synthesized by
  `make_sfx.py` (seeded: the same bytes every run) — no third-party samples.
- **Levels**: integrated −16 LUFS ±1, true peak ≤ −1.5 dBTP in the WAV, the MP4 and the WebM (the
  WAV aims at −2.5 for codec overshoot), no clipping, no silence before the end card.
- **Proof** (`verify.py`): streams (exactly one; AAC-LC / Opus / 24-bit PCM; 48 kHz stereo;
  bitrates), length within a frame of the picture, loudness / peaks (ffmpeg ebur128 + astats),
  silencedetect, and every click / tap found in the mix by a matched filter within one frame of
  its action — table in `out/audio-report.md`.

## Harness-side measures the film relies on (all documented in code, none changes app logic)
- `transformQ` levels q.html's APPROVED stamp (the app turns it −8°, −4° under 760 px).
- `/__harness/delay-next?path=/q.html&ms=1600`: q.html reloads 600 ms after Approve; the harness
  answers that one reload after 1.6 s (a real network takes a moment too) so the app's own
  "Quote approved! Thank you." toast can be photographed. The cut shows the reloaded page where the
  tap left it (a reload keeps the scroll position).
- Times: `tools/pacific-time.mjs` (`pacificStamp` / `pacificMs`) turns a Reno wall-clock time into
  an instant with that date's offset (PST in December); the harness runs Chrome in
  America/Los_Angeles and the capture checks the app's own clock readings against the story.
- Dates are typed, never picked from Chrome's calendar (not drawn headless): click the box, Escape,
  then the YEAR first (4 digits — ArrowUp on the year would fill the computer's own year, and the
  story crosses into 2027), the day, and the month last in one keystroke (ArrowDown on an empty
  month = 12, `0`+digit = 01–09; October / November are refused). Each box is asserted to read the
  date and to send the app exactly one change. Schedule Install: Tab ×3 from the start date to the
  End box (the app fills it with the start), ArrowRight, the day "23"; leaving the box (the
  Installer click) sends its one change.
- Selects are picked by typing (the list's own type-ahead: "Ruben", "Check"); the native list is
  never drawn headless.

## Found in the app while filming (reported; worked around by framing only)
- The money fix (pending in landmark-flooring-app, as the site lead describes it): margin without
  tax (61.0% · $1,714.12; today the builder shows 62.3% · $1,807.79), due now $1,450.97 on every
  screen, a pre-tax "Materials & Labor Subtotal" with no per-section tax row, work order totals
  that match the header ($1,124.85), new locked-banner text. The margin rows, section totals and
  totals cards are keep-outs. Shots that may still look different after the fix: the builder's
  yellow "This quote is locked" banner (convert chapter; today it says the WO and invoice "were
  generated" before they are), the phone page's subtotal / tax / total block, the payment
  dialog's "Due now" line and the invoice's totals rows. Re-film (`node film.mjs`) once the demo
  carries the fix.
- After the full payment the invoice's totals card reads **$-0.00**; the paper's BALANCE DUE row
  reads $0.00 (filmed); the card is a keep-out.
- The builder's TOTAL boxes truncate 4-digit amounts ("1232.4…"); a draft's labor lines at qty 0
  show their unit price as the total.
- q.html at 430 px wraps the bundle header one word per line; at 390 px the page overflows (the
  film uses 430).
- The PO's estimated delivery is Jan 1, 2027 (two weeks out) for a Dec 22–23 install. Chuck's PO
  is JPO-1197, as in the dataset (the QT-330 thread orders JPO-1193…1196 first); it is on camera in
  small type in the costing page's Recorded Costs list (chapter 6).
- WO-330's costing row (on camera in the list) reads materials $3,214.07, actual $5,072.93,
  variance +$189.14; the dataset says $3,214.06 / $5,072.92 / +$189.13. The app sums each PO at
  qty × cost unrounded (3,214.0675), the dataset rounds each PO to the cent first. The capture
  logs it (NOTE) and accepts exactly that cent.
- Schedule Install reads "One-day install" until the End box is left (~0.4 s on camera).
- Converting logs a second "Approved · in the app" at 12:05 PM; q.html's reload after approving
  logs a second customer view.
- Job Costing's list shows "$0.00 Labor Owed" beside the strip "$1,550.00 of labor is owed to 2
  people" (the film frames the job table below both).

## Dataset notes (not the app; nothing on camera shows them)
- Check #2318 pays both the Prasads' balance (Dec 26) and Chuck's (Dec 28).
- Ruben Ortiz is booked twice on Tue Dec 22: WO-322 (Mon–Tue Dec 21–22, moved there in
  v3-install-phone-fixes) and Chuck's WO-5981 (Dec 22–23).
- WO-330 is installed Thu Dec 24 – Fri Dec 25 (Christmas Day).

## What the harness serves (`harness/server.mjs`)
- `/`, `/index.html` and `/mobile` → the exported index.html (the app switches to the phone app on
  `location.pathname`, like the demo's `/mobile` rewrite); `/q.html`, `/l.html`; the app's own
  scripts and styles from `app-export/` (icons, mobile, caspar + its tools, document-dates,
  payment-terms, record-ids, check-print). `c.html` is exported but not served (not filmed).
- Our own `config.js`: dummy anon key; `SUPABASE_URL` = `<origin>/__supabase-offline`, so the app's
  direct edge-function calls (quote e-mail/SMS, "quote approved" notice) hit this server → 503.
- `/api/*` → 503. Logo/favicons → the new FloorLogic brand files in `public/`.
- Page tweaks in `transformIndex` / `transformQ`, each count-asserted (a run fails if the app no
  longer matches): CRLF → LF; the documents' logo (`LOGO_DATA_URI`) → the on-white lockup; the
  sidebar's old mark + wordmark → one reversed lockup image; the e-mail composer's live-demo logo
  URL → `/logo.png`; the "never on camera" style; q.html's APPROVED stamp levelled.
- `/__harness/db.html` (the bare store page for off-camera writes) and `/__harness/delay-next`.

## Never on camera (`NEVER_ON_CAMERA_INDEX` / `_Q` in server.mjs)
Hidden: the old "Casper" assistant bubble, bug button, reminder pop-ups, Take Payment's Charge
Card tab, every Share menu (quote / WO / invoice / lead — "Erick button", e-mail, SMS, links),
quote Email/SMS buttons, Settings → Users e-mail button, the Dialpad Call Log card + its nav badge,
the phone app's Text button (texts go out over Dialpad), the "open the phone app" banner, the
sync-trouble banner, q.html's chat bubble. `tel:` / `mailto:` / maps links stay (fictional data).
Every still is checked: no banned words (Landmark, Erick, Foundation, the 855 number, the real
license number, Casper, "Charge Card", Dialpad — and for the film also "AI"), none of the hidden
controls visible, every phone number on screen fictional (555-01xx / 555-05xx, and exactly
Chuck's (775) 123-1234), every e-mail `.test` (Chuck: chuckmiller@example.test), no old logo
image, nothing tilted. The captions and the `.vtt` are checked for the same words.

## Isolation (`harness/browser.mjs`)
- Answered locally (never forwarded): supabase-js → the stand-in; Google Fonts → local Inter;
  `js.stripe.com/v3` → an inert script (card payments are off camera); the Open-Meteo weather
  fetch → 503 (the app shows no weather; no invented forecast).
- Anything else from outside is refused AND fails `assertClean()`; supabase / landmark /
  floorlogicdemo / vercel.app / openai / dialpad hosts fail even if only attempted.
- The stand-in answers new tables with empty results; anything it cannot do lands in
  `__flStub.unknown`, which must stay `[]` (the film run checks it at the end).

## Fixture (`tools/export-fixture.mjs` → `harness/fixture.json`)
- One source of truth: everything is read from the site dataset (`src/data/sample-data.ts`) and
  figured with `src/lib/logic` — no hand-typed numbers.
- `buildFixture().tables`: the shop (Pinyon Flooring Co.) and its supporting cast. The phone world
  (`tools/phone-world.mjs` → `src/data/phone-app/world-rows.json`) reads these same tables, so the
  film's own rows live apart: `story.start` (LD-101 and the chain's stock item), which the CLI's
  `filmFixture()` seeds into the tables (LD-101 first among the leads).
- `story`: the clock (`day0`, film-only times, the chain's times and dates), the quote's draft and
  sent rows, the deposit, the PO, the install, the survey, the balance check, the job costs.
- `expected`: the values the app must show on camera; the capture asserts every one, and the
  captions' descriptions quote them from the manifest.
- If `src/` is mid-edit, the export (and `capture/dataset.mjs`) can fail to import; re-run once it builds.

## Notes on the current app
- `#leads` opens the List View; the film uses the Pipeline board (`#leads?leadView=pipeline`): the
  card's Schedule survey opens the survey window (day, From, To); saving moves a New lead to Site
  Survey Scheduled. A lead can't be dragged to Approved ("Approve the lead's quote…").
- Approved quotes are NOT converted on load: press `#convert-approved-quote` ("Create WO &
  Invoice") then `#confirm-convert-quote` on the quote; the site becomes the customer's "Home"
  property.
- Order Materials for every line moves the WO straight to Ready to Schedule; PO numbers are
  `JPO-####` (the app's).
- Schedule Install is one window (start + end date + installer); the end date follows the start
  (one-day) until changed; saving dates + installer makes it Scheduled.
- The day after the install ends the app moves the WO to Final Invoice by itself; a paid-in-full
  invoice moves it to Ready to be Paid.
- Take Payment opens on Cash with the balance filled in.

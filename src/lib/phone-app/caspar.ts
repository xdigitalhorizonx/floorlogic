// Caspar, the way the app brings her up (mobile.js M.casparTab / scrCaspar, with her page from
// caspar.js at 2f5ba24): the sheet over any screen, and her own page. Both open on her start
// view, as the app does before anything is said; "Rather type?" turns to the work view.
// Talking, scanning and sending are the app's; here each says what it does there.
import { esc, toast } from './html';

const svg = (paths: string, size?: number, stroke = '2') =>
  '<svg' + (size ? '' : ' class="csp-ic"') + ' viewBox="0 0 24 24"' + (size ? ' width="' + size + '" height="' + size + '"' : '') + ' fill="none" stroke="currentColor" stroke-width="' + stroke + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
const SPARK = '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"></path>';
const DOWN = '<path d="M6 9l6 6 6-6"></path>';
const X = '<path d="M18 6 6 18M6 6l12 12"></path>';
const MIC = '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" x2="12" y1="19" y2="22"></line>';
const CAMERA = '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"></path><circle cx="12" cy="13" r="3"></circle>';
const CLIP = '<path d="m16 6-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551"></path>';
const SEND = '<path d="m22 2-7 20-4-9-9-4Z"></path><path d="M22 2 11 13"></path>';
const CHEVRON = '<path d="m6 9 6 6 6-6"></path>';

const KEYBOARD = '<rect width="20" height="16" x="2" y="4" rx="2"></rect><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"></path>';

/** The person signed in (the sample shop's rep). */
const firstName = (s: string): string => String(s || '').trim().split(/\s+/)[0] || '';

const ASKS = ['What do I have today?', 'Make an invoice for a work order', 'Send an invoice', 'Schedule an install', 'Who owes us money?'];
const askToast = (q: string) => toast('In the app Caspar answers “' + q + '” from the shop’s own records.');
const TALK = 'In the app Caspar starts listening here: say what you need, and she asks questions and talks back.';
const SCAN = 'In the app this takes a photo of a paper quote; Caspar reads it, checks the math and fills in the quote builder.';

/** Where she is drawn: the sheet over a screen (opts mobile + panel) or her own page (opts mobile). */
export type CasparHome = 'sheet' | 'page';
const rootClass = (home: CasparHome) => (home === 'sheet' ? 'csp csp-panel csp-sheet' : 'csp csp-mobile');

/** caspar.js startHtml (with the shop's tools loaded): the greeting, two choices, typing, five asks, the Beta line. */
export function casparStart(name: string): string {
  const first = firstName(name);
  return '<section class="csp-start"><canvas class="csp-orb csp-orb-lg" aria-hidden="true"></canvas>' +
    '<h2>' + (first ? 'Hi ' + esc(first) + ', I’m Caspar.' : 'Hi, I’m Caspar.') + '</h2>' +
    '<p class="csp-lede">I’m your assistant in the app. Ask me to find something, change it or send it — or build a quote with me.</p>' +
    '<div class="csp-choices">' +
    '<button type="button" class="csp-choice" data-act="talk"' + toast(TALK) + '>' + svg(MIC) + '<b>Talk to Caspar</b><small>Say what you need. I’ll ask questions and talk back.</small></button>' +
    '<button type="button" class="csp-choice" data-act="scan"' + toast(SCAN) + '>' + svg(CAMERA) + '<b>Scan a written quote</b><small>Take a photo of a paper quote. I’ll read it and check the math.</small></button>' +
    '</div>' +
    '<button type="button" class="csp-link" data-act="type" data-csp-type>' + svg(KEYBOARD) + 'Rather type? Chat with Caspar instead</button>' +
    '<div class="csp-try"><h3>Or tap one to start</h3><div class="csp-asks">' + ASKS.map((q) => '<button type="button" class="csp-ask" data-act="ask"' + askToast(q) + '>' + esc(q) + '</button>').join('') + '</div></div>' +
    '<p class="csp-fine"><span class="csp-beta">Beta</span> Quotes still open in the quote builder for you to check and save. Other changes save right away. Sending, payments, approvals and deletes always ask you first.</p>' +
    '</section>';
}

/** caspar.js workHtml at rest (nothing said yet), with paintIdle's "Nothing in hand yet". */
export function casparWork(): string {
  return '<div class="csp-work">' +
    '<section class="csp-talk"><div class="csp-bar"><canvas class="csp-orb" aria-hidden="true"></canvas><div class="csp-who"><b>Caspar <span class="csp-beta">Beta</span></b><span class="csp-status">Ready when you are</span></div></div>' +
    '<div class="csp-controls"><button type="button" class="csp-btn primary" data-act="talk"' + toast(TALK) + '>' + svg(MIC) + '<span>Start talking</span></button>' +
    '<button type="button" class="csp-btn" data-act="scan"' + toast(SCAN) + '>' + svg(CAMERA) + '<span>Scan a quote</span></button></div>' +
    '<div class="csp-log" role="log" aria-label="Conversation with Caspar"></div>' +
    '<form class="csp-compose" data-csp-compose><div class="csp-att"></div><button type="button" class="csp-clip" data-act="chat-attach" aria-label="Add files or pictures" title="Add files or pictures"' + toast('In the app this hands Caspar files or pictures to work from.') + '>' + svg(CLIP) + '</button>' +
    '<input type="text" name="message" placeholder="Type a message to start…" aria-label="Message Caspar" autocomplete="off" enterkeyhint="send"><button type="submit" class="csp-send" aria-label="Send">' + svg(SEND) + '</button></form></section>' +
    '<div class="csp-side"><div class="csp-confirm-slot"></div><button type="button" class="csp-side-toggle" data-act="side" data-csp-side aria-expanded="false">' + svg(CHEVRON) + '<span>Things you can ask</span><em>Show</em></button>' +
    '<div class="csp-side-body"><div class="csp-record-slot"></div><div class="csp-idle"><div class="csp-idle-in">' + svg(SPARK) + '<h3>Nothing in hand yet</h3><p>Ask about a quote, work order, invoice, customer or lead and it shows up here. Or tap one:</p>' +
    '<div class="csp-asks">' + ASKS.map((q) => '<button type="button" class="csp-ask" data-act="ask"' + askToast(q) + '>' + esc(q) + '</button>').join('') + '</div></div></div></div></div></div>';
}

/** Her page in one of its homes, on its first view (C.mount: nothing said yet → the start view). */
export function casparRoot(home: CasparHome, name: string): string {
  return '<div class="' + rootClass(home) + '" data-view="start" data-voice="off" data-speaking="" data-side="">' + casparStart(name) + '</div>';
}

/** The sheet's inner markup: header, then her page (mobile.js cdBuild + Caspar.mount). */
export function casparPanel(name: string): string {
  return '<header class="m-csp-hd"><strong>' + svg(SPARK, 18, '2.2') + 'Caspar<span>Beta</span></strong>' +
    '<button type="button" class="m-csp-hb" data-csp-close aria-label="Put Caspar down and look at the screen">' + svg(DOWN, 24, '2.2') + '</button>' +
    '<button type="button" class="m-csp-hb" data-csp-close aria-label="Close Caspar (hangs up)">' + svg(X, 22, '2.2') + '</button></header>' +
    '<div id="m-csp-host">' + casparRoot('sheet', name) + '</div>';
}

/** mobile.js scrCaspar: her own page (the Caspar tab, and "Build quote with Caspar"). */
export function casparScreenBody(name: string): string {
  return '<div id="caspar-host" class="m-caspar">' + casparRoot('page', name) + '</div>';
}

/** cdBuild's round button, for screens without the bottom tabs (the editors). */
export function casparFab(): string {
  return '<button type="button" id="m-csp-fab" data-caspar aria-label="Talk to Caspar" hidden>' + svg(SPARK, 24, '2.2') + '<span>Caspar</span></button>';
}

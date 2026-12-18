// Caspar's sheet, the way the app brings her up over any screen (mobile.js M.casparTab, with
// her panel from caspar.js at 2f5ba24), at rest: not listening, nothing in hand yet.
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
const RESET = '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path>';

const ASKS = ['What do I have today?', 'Make an invoice for a work order', 'Send an invoice', 'Schedule an install', 'Who owes us money?'];

/** The sheet's inner markup: header, then her panel. */
export function casparPanel(): string {
  return '<header class="m-csp-hd"><strong>' + svg(SPARK, 18, '2.2') + 'Caspar<span>Beta</span></strong>' +
    '<button type="button" class="m-csp-hb" data-csp-close aria-label="Put Caspar down and look at the screen">' + svg(DOWN, 24, '2.2') + '</button>' +
    '<button type="button" class="m-csp-hb" data-csp-close aria-label="Close Caspar (hangs up)">' + svg(X, 22, '2.2') + '</button></header>' +
    '<div id="m-csp-host"><div class="csp csp-panel csp-sheet" data-view="work" data-voice="off" data-speaking="" data-side=""><div class="csp-work">' +
    '<section class="csp-talk"><div class="csp-bar"><canvas class="csp-orb" aria-hidden="true" width="88" height="88"></canvas><div class="csp-who"><b>Caspar <span class="csp-beta">Beta</span></b><span class="csp-status">Not listening</span></div></div>' +
    '<div class="csp-controls"><button type="button" class="csp-btn primary"' + toast('In the app Caspar listens here: talk the job through and she fills in the quote for you to check.') + '>' + svg(MIC) + '<span>Talk to Caspar</span></button>' +
    '<button type="button" class="csp-btn"' + toast('In the app this takes a photo of a paper quote sheet, and Caspar fills in the quote builder from it.') + '>' + svg(CAMERA) + '<span>Scan a quote</span></button></div>' +
    '<div class="csp-log" role="log" aria-label="Conversation with Caspar"></div>' +
    '<form class="csp-compose" data-csp-compose><div class="csp-att"></div><button type="button" class="csp-clip" aria-label="Add files or pictures" title="Add files or pictures"' + toast('In the app this hands Caspar files or pictures to work from.') + '>' + svg(CLIP) + '</button>' +
    '<input type="text" name="message" placeholder="Type a message to start…" aria-label="Message Caspar" autocomplete="off" enterkeyhint="send"><button type="submit" class="csp-send" aria-label="Send">' + svg(SEND) + '</button></form></section>' +
    '<div class="csp-side"><div class="csp-confirm-slot"></div><button type="button" class="csp-side-toggle" data-csp-side aria-expanded="false">' + svg(CHEVRON) + '<span>Things you can ask</span><em>Show</em></button>' +
    '<div class="csp-side-body"><div class="csp-record-slot"></div><div class="csp-idle"><div class="csp-idle-in">' + svg(SPARK) + '<h3>Nothing in hand yet</h3><p>Ask about a quote, work order, invoice, customer or lead and it shows up here. Or tap one:</p>' +
    '<div class="csp-asks">' + ASKS.map((q) => '<button type="button" class="csp-ask"' + toast('In the app Caspar answers “' + q + '” from the shop’s own records.') + '>' + esc(q) + '</button>').join('') + '</div></div></div>' +
    '<div class="csp-side-actions"><button type="button" class="csp-btn ghost"' + toast('In the app this clears the conversation and starts fresh.') + '>' + svg(RESET) + '<span>Start over</span></button></div></div></div></div></div></div>';
}

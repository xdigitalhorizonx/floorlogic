// The cut's sound cues for the audio pipeline: builds the compositor timeline (comp/timeline.js)
// in headless Chrome and writes out/timeline.json, the contract audio/fit_music.py, mix.py and
// verify.py read:
//   { fps, contentEnd, minCard, maxCard, events: [{ t, kind: 'click'|'tap', label, action }] }
// t is the press frame of every drawn click / tap (seconds, on a frame); contentEnd is where the
// end card starts; the song is fitted so its final hit lands there and the card lasts minCard-maxCard.
//   node comp/timeline-json.mjs            (comp/render.mjs refuses to render if this file is stale)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startCompServer } from './serve.mjs';
import { launchIsolated } from '../harness/browser.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TIMELINE_JSON = path.join(HERE, '..', 'out', 'timeline.json');

// The contract as the page states it (shared with render.mjs's staleness check).
export async function timelineContract(page) {
  return page.evaluate(() => ({
    fps: window.FL.FPS,
    contentEnd: window.__CONTENT_END,
    minCard: window.__CARD.min,
    maxCard: window.__CARD.max,
    events: window.__SFX.map((e) => ({ t: e.t, kind: e.kind, label: e.label, action: e.scene + '/' + e.label })),
  }));
}

export function sameContract(a, b) {
  if (!a || !b || a.fps !== b.fps || a.contentEnd !== b.contentEnd || a.minCard !== b.minCard || a.maxCard !== b.maxCard) return false;
  if (a.events.length !== b.events.length) return false;
  return a.events.every((e, i) => Math.abs(e.t - b.events[i].t) < 1e-6 && e.kind === b.events[i].kind && e.label === b.events[i].label);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const srv = await startCompServer();
  const iso = await launchIsolated({ port: srv.port, freezeAt: 0, logPath: path.join(HERE, '..', 'out', 'isolation-timeline.jsonl'), stubSource: () => '' });
  let out = null, crashed = null;
  try {
    const page = await iso.newPage({ width: 1920, height: 1080, dpr: 1 });
    await page.goto(`${iso.origin}/comp/index.html`, { waitUntil: 'load' });
    await page.evaluate(() => window.__ready());
    if (iso.pageErrors.length) throw new Error('the compositor page threw (timeline did not build): ' + JSON.stringify(iso.pageErrors));
    out = await timelineContract(page);
    iso.assertClean();
  } catch (e) { crashed = e; } finally { await iso.browser.close(); srv.server.close(); }
  if (crashed) { console.log('TIMELINE FAILED: ' + crashed.message); process.exit(1); }
  const bad = out.events.filter((e) => Math.abs(e.t * out.fps - Math.round(e.t * out.fps)) > 1e-6 || !['click', 'tap'].includes(e.kind));
  if (bad.length) { console.log('TIMELINE FAILED: events off a frame or of an unknown kind: ' + JSON.stringify(bad)); process.exit(1); }
  fs.mkdirSync(path.dirname(TIMELINE_JSON), { recursive: true });
  fs.writeFileSync(TIMELINE_JSON, JSON.stringify(out, null, 1) + '\n');
  const n = (k) => out.events.filter((e) => e.kind === k).length;
  console.log(`TIMELINE OK — ${n('click')} clicks + ${n('tap')} taps, end card at ${out.contentEnd}s (card ${out.minCard}–${out.maxCard}s) → ${path.relative(process.cwd(), TIMELINE_JSON)}`);
}

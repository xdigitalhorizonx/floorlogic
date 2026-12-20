// The whole film, end to end, in one command (see README "Film the site video"):
//   node tools/video/film.mjs                 re-export the app from the demo repo (git fetch), then film
//   node tools/video/film.mjs --no-fetch      export the demo repo's current origin/main (no fetch)
//   node tools/video/film.mjs --no-export     keep app-export/ as it is
//  0. export-app.mjs [--fetch]                the current app from the demo repo → app-export/ (+ EXPORT.json)
//  1. ../export-fixture.mjs                   the shop + the Chuck Miller story from the dataset → harness/fixture.json
//  2. harness/smoke.mjs + harness/qsmoke.mjs  the offline app boots (desktop + customer page)
//  3. capture/run.mjs                         films the app → capture/stills + manifest (every value checked)
//  4. comp/timeline-json.mjs                  the cut's click / tap cues → out/timeline.json
//  5. audio/fit_music.py --max-stretch 0      whole bars cut or repeated so the song ends on the end card, never stretched → out/music-fit.*
//  6. comp/render.mjs --fps=30                frames/ with per-frame QA (out/frame-qa.json)
//  7. audio/mix.py                            song + a click / tap on every press frame, -16 LUFS → out/mix.wav
//  8. comp/encode.mjs                         MP4 + WebM (with the mix) + poster → public/video, contact sheet
//  9. audio/verify.py                         loudness, peaks, streams, click / tap timing → out/audio-report.md
// 10. comp/publish-meta.mjs                   captions (.vtt) + chapters (src/data/video.ts)
// Stops at the first step that fails. The song is read from FL_MUSIC (default: audio/config.py);
// Python is `python` unless PYTHON is set. Everything after step 0 runs on 127.0.0.1 only.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const flags = new Set(process.argv.slice(2));
const PY = process.env.PYTHON || 'python';
const node = (script, ...args) => [process.execPath, [path.join(HERE, script), ...args]];
const py = (script, ...args) => [PY, [path.join(HERE, script), ...args]];
const pub = (f) => path.join(ROOT, 'public', 'video', f);
const steps = [
  ...(flags.has('--no-export') ? [] : [node('export-app.mjs', ...(flags.has('--no-fetch') ? [] : ['--fetch']))]),
  node('../export-fixture.mjs', '--out=' + path.join(HERE, 'harness', 'fixture.json')),
  node('harness/smoke.mjs'), node('harness/qsmoke.mjs'),
  node('capture/run.mjs'),
  node('comp/timeline-json.mjs'),
  py('audio/fit_music.py', '--timeline', path.join(HERE, 'out', 'timeline.json'), '--max-stretch', '0'),
  node('comp/render.mjs', '--fps=30'),
  py('audio/mix.py', '--timeline', path.join(HERE, 'out', 'timeline.json')),
  node('comp/encode.mjs'),
  py('audio/verify.py', '--mp4', pub('floorlogic-demo.mp4'), '--webm', pub('floorlogic-demo.webm'), '--wav', path.join(HERE, 'out', 'mix.wav')),
  node('comp/publish-meta.mjs'),
];
const t0 = Date.now();
for (const [cmd, args] of steps) {
  const name = path.relative(HERE, args[0]).replace(/\\/g, '/');
  const short = (a) => a.split(HERE + path.sep).join('').split(ROOT + path.sep).join('').replace(/\\/g, '/');
  console.log(`\n=== ${name} ${args.slice(1).map(short).join(' ')}`);
  const r = spawnSync(cmd, args, { cwd: HERE, stdio: 'inherit', env: process.env });
  if (r.error) { console.log(`\nFILM STOPPED: ${name} did not start (${r.error.message})`); process.exit(1); }
  if (r.status !== 0) { console.log(`\nFILM STOPPED: ${name} exited ${r.status}`); process.exit(r.status || 1); }
}
console.log(`\nFILM DONE in ${Math.round((Date.now() - t0) / 1000)} s — public/video/floorlogic-demo.{mp4,webm,-poster.jpg,vtt} + src/data/video.ts (reports: tools/video/out/)`);

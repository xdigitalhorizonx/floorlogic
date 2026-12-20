// Encode the rendered frames and the soundtrack into the site's video files, the poster and a QA
// contact sheet.
//   node comp/encode.mjs
// Reads frames/f#####.png (comp/render.mjs), out/film-meta.json (fps, length, poster time) and
// out/mix.wav (audio/mix.py: the fitted song + a click / tap on every press frame, -16 LUFS).
// Writes public/video/floorlogic-demo.mp4 (H.264 + AAC-LC 48 kHz stereo ~160 kbps, faststart),
// floorlogic-demo.webm (VP9 two-pass + Opus 48 kHz stereo ~128 kbps), floorlogic-demo-poster.jpg,
// and out/contact-sheet.png (12 evenly spaced frames of the encoded MP4) + out/film-probe.txt.
// Fails unless each video has exactly one video stream (1920×1080, 30 fps) and exactly one audio
// stream (MP4: AAC-LC, WebM: Opus; 48 kHz; stereo), lasts the cut's length, the MP4 is at most
// 9 MB (9e6 bytes) and faststart, and the poster at most 160 KB. (The site's player has
// preload="none".) The MP4 starts at CRF 25.5 and steps up 0.5 until it fits, like the poster's
// JPEG quality; it never goes past CRF 28 (then it fails: re-cut, don't smear).
// The mix's loudness, peaks and click/tap timing are checked by audio/verify.py afterwards.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VIDEO = path.resolve(HERE, '..');
const PUB = path.resolve(VIDEO, '..', '..', 'public', 'video');
const FRAMES = path.join(VIDEO, 'frames');
const OUT = path.join(VIDEO, 'out');
const MIX = path.join(OUT, 'mix.wav');
const MP4_MAX = 9e6, POSTER_MAX = 160e3, CRF0 = 25.5, CRF_MAX = 28;
const meta = JSON.parse(fs.readFileSync(path.join(OUT, 'film-meta.json'), 'utf8'));
const FPS = meta.fps || 30;
const nFrames = fs.readdirSync(FRAMES).filter((f) => /^f\d{5}\.png$/.test(f)).length;
if (nFrames !== Math.round(meta.duration * FPS)) throw new Error(`frames/ holds ${nFrames} frames; the cut needs ${Math.round(meta.duration * FPS)} (run comp/render.mjs first)`);
const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' });
const probeJson = (f) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size,bit_rate:stream=index,codec_type,codec_name,profile,width,height,r_frame_rate,pix_fmt,sample_rate,channels,channel_layout,bit_rate,duration', '-of', 'json', f], { encoding: 'utf8' }));
const probeText = (f) => { const p = probeJson(f); return [`format: duration=${p.format.duration} size=${p.format.size} bit_rate=${p.format.bit_rate}`, ...p.streams.map((s) => `stream ${s.index}: ${Object.entries(s).filter(([k]) => k !== 'index').map(([k, v]) => `${k}=${v}`).join(' ')}`)].join('\n'); };

// the soundtrack must be the mix of THIS cut: exactly as long as the picture
if (!fs.existsSync(MIX)) throw new Error('out/mix.wav is missing (run audio/fit_music.py and audio/mix.py first)');
const mixInfo = probeJson(MIX).streams.find((s) => s.codec_type === 'audio');
const mixDur = +probeJson(MIX).format.duration;
if (!mixInfo || +mixInfo.sample_rate !== 48000 || +mixInfo.channels !== 2) throw new Error(`out/mix.wav is not 48 kHz stereo: ${JSON.stringify(mixInfo)}`);
if (!(Math.abs(mixDur - meta.duration) < 0.5 / FPS)) throw new Error(`out/mix.wav lasts ${mixDur}s, the cut ${meta.duration}s (re-run the audio steps for this cut)`);

const vin = ['-framerate', String(FPS), '-i', path.join(FRAMES, 'f%05d.png')];
const ain = ['-i', MIX];
const map = ['-map', '0:v:0', '-map', '1:a:0'];
const vtags = ['-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
const mp4 = path.join(PUB, 'floorlogic-demo.mp4'), webm = path.join(PUB, 'floorlogic-demo.webm'), poster = path.join(PUB, 'floorlogic-demo-poster.jpg');

let crf = CRF0;
for (;;) {
  console.log(`MP4 (x264 slow, tune animation, CRF ${crf}, faststart + AAC-LC 160k)…`);
  ff([...vin, ...ain, ...map, '-c:v', 'libx264', '-preset', 'slow', '-tune', 'animation', '-crf', String(crf), ...vtags,
    '-c:a', 'aac', '-profile:a', 'aac_low', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', mp4]);
  const size = fs.statSync(mp4).size;
  if (size <= MP4_MAX || crf + 0.5 > CRF_MAX) break;
  console.log(`  ${size} bytes > ${MP4_MAX}: one step up`);
  crf += 0.5;
}
console.log('WebM (VP9 two-pass, CRF 36 + Opus 128k constrained VBR)…');
const vp9 = ['-c:v', 'libvpx-vp9', '-crf', '36', '-b:v', '0', '-row-mt', '1', '-tile-columns', '2', '-auto-alt-ref', '1', '-lag-in-frames', '25'];
const passlog = path.join(OUT, 'vp9log');
ff([...vin, ...vp9, ...vtags, '-an', '-pass', '1', '-passlogfile', passlog, '-f', 'null', '-']);
ff([...vin, ...ain, ...map, ...vp9, ...vtags, '-c:a', 'libopus', '-b:a', '128k', '-vbr', 'constrained', '-ar', '48000', '-ac', '2', '-pass', '2', '-passlogfile', passlog, webm]);

// Poster: the timeline's poster frame, JPEG, the best quality that fits 160 KB.
const pf = path.join(FRAMES, `f${String(Math.round(meta.poster * FPS)).padStart(5, '0')}.png`);
let q = 3;
do { ff(['-i', pf, '-q:v', String(q), poster]); } while (fs.statSync(poster).size > POSTER_MAX && ++q <= 12);

// Contact sheet: 12 evenly spaced frames of the encoded MP4, time-stamped.
const sheetDir = path.join(OUT, 'sheet');
fs.rmSync(sheetDir, { recursive: true, force: true });
fs.mkdirSync(sheetDir, { recursive: true });
const font = 'C\\:/Windows/Fonts/segoeuib.ttf';
for (let i = 0; i < 12; i++) {
  const t = ((i + 0.5) * meta.duration / 12).toFixed(2);
  ff(['-ss', t, '-i', mp4, '-frames:v', '1', '-vf', `scale=640:360,drawtext=fontfile='${font}':text='${t}s':x=10:y=h-34:fontsize=22:fontcolor=white:box=1:boxcolor=0x02315Bcc:boxborderw=6`, path.join(sheetDir, `c_${String(i).padStart(2, '0')}.png`)]);
}
ff(['-i', path.join(sheetDir, 'c_%02d.png'), '-vf', 'tile=4x3:padding=8:margin=8:color=0xF3F8FD', '-frames:v', '1', path.join(OUT, 'contact-sheet.png')]);

// Checks + a probe report.
const report = [mp4, webm, poster].map((f) => `== ${path.basename(f)} (${fs.statSync(f).size} bytes)\n${probeText(f)}`).join('\n');
fs.writeFileSync(path.join(OUT, 'film-probe.txt'), report);
const problems = [];
if (fs.statSync(mp4).size > MP4_MAX) problems.push(`MP4 is ${fs.statSync(mp4).size} bytes (> 9 MB = 9e6 bytes, even at CRF ${crf})`);
if (fs.statSync(poster).size > POSTER_MAX) problems.push(`poster is ${fs.statSync(poster).size} bytes (> 160 KB)`);
const AUDIO = { 'floorlogic-demo.mp4': { codec: 'aac', profile: 'LC' }, 'floorlogic-demo.webm': { codec: 'opus' } };
for (const f of [mp4, webm]) {
  const name = path.basename(f), p = probeJson(f);
  const vs = p.streams.filter((s) => s.codec_type === 'video'), as = p.streams.filter((s) => s.codec_type === 'audio');
  if (vs.length !== 1) problems.push(`${name} has ${vs.length} video streams (want 1)`);
  if (as.length !== 1) problems.push(`${name} has ${as.length} audio streams (want exactly 1)`);
  const v = vs[0] || {}, a = as[0] || {}, want = AUDIO[name];
  if (v.width !== 1920 || v.height !== 1080) problems.push(`${name} is not 1920×1080`);
  if (v.r_frame_rate !== '30/1') problems.push(`${name} is not 30 fps (${v.r_frame_rate})`);
  if (a.codec_name !== want.codec) problems.push(`${name} audio is ${a.codec_name}, not ${want.codec}`);
  if (want.profile && a.profile !== want.profile) problems.push(`${name} audio profile is ${a.profile}, not AAC ${want.profile}`);
  if (+a.sample_rate !== 48000) problems.push(`${name} audio is ${a.sample_rate} Hz, not 48000`);
  if (+a.channels !== 2) problems.push(`${name} audio has ${a.channels} channels, not 2`);
  const d = +p.format.duration;
  if (!(Math.abs(d - meta.duration) < 0.05)) problems.push(`${name} lasts ${d}s, the cut ${meta.duration}s`);
}
const buf = fs.readFileSync(mp4);
const moov = buf.subarray(0, 4096).indexOf('moov'), mdat = buf.indexOf('mdat');
if (!(moov > 0 && moov < mdat)) problems.push('MP4 is not faststart (moov must come before mdat)');
console.log(report);
if (problems.length) { console.log('ENCODE CHECKS FAILED:\n  ' + problems.join('\n  ')); process.exit(1); }
console.log(`ENCODE OK — MP4 ${(fs.statSync(mp4).size / 1e6).toFixed(2)} MB (CRF ${crf}, cap 9 MB), WebM ${(fs.statSync(webm).size / 1e6).toFixed(2)} MB, one AAC-LC / Opus 48 kHz stereo track each, poster q${q} (${Math.round(fs.statSync(poster).size / 1000)} KB), contact sheet ${path.join(OUT, 'contact-sheet.png')}`);

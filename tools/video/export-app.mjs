// Export the CURRENT app from the demo repo into app-export/ (read only: `git show`, never a
// checkout, never a write to that repo's working tree).
//   node export-app.mjs [--fetch] [--repo=C:/dev/floorlogicdemo] [--ref=origin/main]
// --fetch runs `git fetch origin` there first (updates origin/main only). Writes every file the
// harness serves (harness/server.mjs) and app-export/EXPORT.json: the commit, its date and
// subject, and a sha1 per file. Prints what changed since the last export.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=') || true]; }));
const REPO = path.resolve(args.repo || process.env.FL_DEMO_REPO || 'C:/dev/floorlogicdemo');
const REF = args.ref || 'origin/main';
const OUT = path.join(HERE, 'app-export');
// demo repo path → name in app-export/ (index.html and q.html keep the names the harness reads)
const FILES = {
  'index.html': 'demo-main-index.html', 'q.html': 'demo-main-q.html', 'c.html': 'c.html', 'l.html': 'l.html',
  'icons.js': 'icons.js', 'mobile.js': 'mobile.js', 'mobile.css': 'mobile.css', 'caspar.js': 'caspar.js', 'caspar.css': 'caspar.css',
  'document-dates.js': 'document-dates.js', 'payment-terms.js': 'payment-terms.js', 'record-ids.js': 'record-ids.js', 'check-print.js': 'check-print.js',
  'caspar-tools.js': 'caspar-tools.js', 'caspar-tools-bank.js': 'caspar-tools-bank.js', 'caspar-tools-calls.js': 'caspar-tools-calls.js',
  'caspar-tools-docs.js': 'caspar-tools-docs.js', 'caspar-tools-find.js': 'caspar-tools-find.js', 'caspar-tools-send.js': 'caspar-tools-send.js',
  'caspar-tools-stock.js': 'caspar-tools-stock.js',
};
const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { maxBuffer: 64 * 1024 * 1024 });
const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');

if (args.fetch) { console.log(`git fetch origin (${REPO})`); git('fetch', 'origin'); }
const commit = git('rev-parse', REF).toString().trim();
const [date, subject] = git('log', '-1', '--format=%cI%n%s', commit).toString().trim().split('\n');
const before = fs.existsSync(path.join(OUT, 'EXPORT.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'EXPORT.json'), 'utf8')) : null;
fs.mkdirSync(OUT, { recursive: true });
const files = {};
for (const [src, dst] of Object.entries(FILES)) {
  const buf = git('show', `${commit}:${src}`);
  fs.writeFileSync(path.join(OUT, dst), buf);
  files[dst] = sha1(buf);
}
const stamp = { repo: REPO.replace(/\\/g, '/'), ref: REF, commit, date, subject, exportedAt: new Date().toISOString(), files };
fs.writeFileSync(path.join(OUT, 'EXPORT.json'), JSON.stringify(stamp, null, 1));
const changed = before ? Object.keys(files).filter((f) => before.files[f] !== files[f]) : Object.keys(files);
console.log(`EXPORT OK — ${REF} = ${commit.slice(0, 7)} (${date}) "${subject}"`);
console.log(before ? `changed since the last export (${String(before.commit).slice(0, 7)}): ${changed.length ? changed.join(', ') : 'nothing'}` : 'first export');

// The film's story facts read straight from the site dataset (src/data/sample-data.ts, the
// `chain` export: Chuck Miller / QT-5981) — never typed in by hand here. The capture compares
// them with the fixture it was given, so a fixture built from an older dataset is refused
// (re-run `node tools/export-fixture.mjs --out=tools/video/harness/fixture.json`).
// Same TypeScript resolve hook as tools/export-fixture.mjs (Node 24 type stripping).
import { register } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const HOOK = `
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
export async function resolve(spec, ctx, next) {
  if ((spec.startsWith('./') || spec.startsWith('../')) && ctx.parentURL && ctx.parentURL.endsWith('.ts') && !/\.[cm]?[jt]s$/.test(spec)) {
    for (const cand of [spec + '.ts', spec + '/index.ts']) {
      const u = new URL(cand, ctx.parentURL);
      if (fs.existsSync(fileURLToPath(u))) return next(u.href, ctx);
    }
  }
  return next(spec, ctx);
}`;

export async function loadStory() {
  const file = path.join(ROOT, 'src', 'data', 'sample-data.ts');
  if (!fs.existsSync(file)) throw new Error('dataset not found: ' + file);
  register('data:text/javascript,' + encodeURIComponent(HOOK), import.meta.url);
  const S = await import(pathToFileURL(file).href);
  const C = S.chain;
  if (!C || !C.dates || !C.times || !C.numbers) throw new Error('dataset: no `chain` story (dates, times, numbers)');
  return {
    seedId: `sample-data@${S.DEMO_TODAY}`,
    demoToday: S.DEMO_TODAY,
    dates: C.dates,
    times: C.times,
    numbers: C.numbers,
    installStart: C.workOrder.scheduledDate,
    installEnd: C.workOrder.scheduledEndDate,
    total: C.quote.totals.total,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await loadStory(), null, 1));
}

#!/usr/bin/env node
// The working shop behind the phone on the home page ("On the road").
//
// Writes src/data/phone-app/world-rows.json: the film harness's rows (tools/export-fixture.mjs
// buildFixture().tables, the shop as it stands on DEMO_TODAY) for the tables the phone app
// reads. src/data/phone-app/world.ts maps them to the app's record shape and adds the
// Chuck Miller / QT-5981 chain. Nothing here talks to a database or the network.
//
//   node tools/phone-world.mjs           rewrite the JSON (after changing src/data/sample-data.ts)
//   tests/logic/phone-app.test.ts        fails when the JSON is out of date
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFixture } from './export-fixture.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WORLD_FILE = path.join(ROOT, 'src/data/phone-app/world-rows.json');

/** The tables the phone app reads, in the app's database row shape. */
export const PHONE_TABLES = [
  'app_settings', 'user_preferences', 'profiles', 'contractors', 'leads', 'customers', 'quotes', 'jobs', 'invoices', 'job_pos',
  'tasks', 'calendar_events', 'inventory_items', 'product_catalog', 'sample_checkouts', 'quote_interactions',
];

export function phoneWorldRows() {
  const f = buildFixture();
  const tables = {};
  for (const t of PHONE_TABLES) tables[t] = f.tables[t] || [];
  return { seedId: f.seedId, demoToday: f.demoToday, session: f.session, tables };
}

/** Stable text: one row per line, so a change in sample data reads as a small diff. */
export function phoneWorldJson(w = phoneWorldRows()) {
  const head = { seedId: w.seedId, demoToday: w.demoToday, session: w.session };
  const parts = Object.entries(w.tables).map(([t, rows]) => `    ${JSON.stringify(t)}: [${rows.length ? '\n' + rows.map((r) => '      ' + JSON.stringify(r)).join(',\n') + '\n    ' : ''}]`);
  return '{\n' + Object.entries(head).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n') + '\n  "tables": {\n' + parts.join(',\n') + '\n  }\n}\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(WORLD_FILE, phoneWorldJson());
  console.log('wrote ' + path.relative(ROOT, WORLD_FILE));
}

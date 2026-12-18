// Writes src/styles/phone-app.css: the phone app's own CSS, for the live phone on the home page
// ("On the road"). Read-only from the app's repo, at one commit:
//   - index.html's <style> blocks (the desktop's global rules, which the app's /mobile page also
//     loads), mobile.css and caspar.css;
//   - only the rules that can match the phone's markup (every screen, sheet and menu the site
//     draws, src/lib/phone-app/render.ts), light theme only;
//   - scoped under .pa (the phone's screen): the app's html / body / #m-app become .pa itself;
//   - the screen is a size container, so the app's viewport units and width media queries
//     become container units and container queries, and its position:fixed layers stay inside.
//
//   node tools/phone-css.mjs --app C:\dev\landmark-flooring-app --rev 2f5ba24
//
// Needs postcss and css-what, which come with Astro (Vite); nothing is installed for it.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const postcss = require('postcss');
const { parse: parseSel, stringify: stringifySel } = require('css-what');
const { createServer } = require('vite');

const OUT = path.join(ROOT, 'src/styles/phone-app.css');
const args = Object.fromEntries(process.argv.slice(2).join(' ').split(/\s*--/).filter(Boolean).map((a) => { const i = a.indexOf(' '); return i < 0 ? [a, ''] : [a.slice(0, i), a.slice(i + 1).trim()]; }));
if (!args.app || !args.rev) { console.error('usage: node tools/phone-css.mjs --app <path to the app repo> --rev <commit>'); process.exit(2); }
const show = (file) => execFileSync('git', ['-C', args.app, 'show', args.rev + ':' + file], { encoding: 'utf8', maxBuffer: 64 << 20 });

// ------------------------------------------------------------- the markup --
const server = await createServer({ root: ROOT, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } });
let markup;
try {
  const mod = await server.ssrLoadModule('/src/lib/phone-app/render.ts');
  markup = mod.phoneMarkupForCss();
} finally { await server.close(); }

const used = { cls: new Set(), id: new Set(), tag: new Set() };
markup.replace(/<([a-z][a-z0-9-]*)/gi, (m, t) => { used.tag.add(t.toLowerCase()); return m; });
markup.replace(/\sclass="([^"]*)"/g, (m, c) => { c.split(/\s+/).filter(Boolean).forEach((x) => used.cls.add(x)); return m; });
markup.replace(/\sid="([^"]*)"/g, (m, c) => { used.id.add(c); return m; });

// ------------------------------------------------------------- selectors --
// What stands for the app's document: <html class="lf-m …">, <body> and #m-app. Classes the app
// puts on <html> or #m-app are put on .pa by the island.
const ROOT_CLASSES = new Set(['lf-m', 'm-sheet-open', 'm-has-foot', 'm-no-tabs']);
const isRootToken = (t) => (t.type === 'tag' && (t.name === 'html' || t.name === 'body')) || (t.type === 'pseudo' && t.name === 'root') ||
  (t.type === 'attribute' && t.name === 'id' && t.value === 'm-app') || (t.type === 'attribute' && t.name === 'class' && t.action === 'element' && ROOT_CLASSES.has(t.value));
const isCombinator = (t) => ['descendant', 'child', 'sibling', 'adjacent', 'column-combinator'].includes(t.type);
const NESTED = new Set(['not', 'is', 'where', 'has', 'matches']);

/** Can this compound match something the phone draws? Classes/ids/tags must all be used. */
function compoundOk(tokens) {
  for (const t of tokens) {
    if (t.type === 'tag' && !used.tag.has(t.name)) return false;
    if (t.type === 'attribute' && t.name === 'class' && t.action === 'element' && !used.cls.has(t.value)) return false;
    if (t.type === 'attribute' && t.name === 'id' && t.action === 'equals' && !used.id.has(t.value)) return false;
    if (t.type === 'attribute' && t.name === 'data-theme') return false;
    if (t.type === 'pseudo' && (t.name === 'is' || t.name === 'where' || t.name === 'matches') && Array.isArray(t.data) && !t.data.some((alt) => splitCompounds(alt).every((c) => compoundOk(c.tokens)))) return false;
  }
  return true;
}
function splitCompounds(tokens) {
  const out = [{ comb: null, tokens: [] }];
  for (const t of tokens) {
    if (isCombinator(t)) out.push({ comb: t, tokens: [] });
    else out[out.length - 1].tokens.push(t);
  }
  return out;
}
const hasDark = (tokens) => tokens.some((t) => (t.type === 'attribute' && t.name === 'data-theme') || (t.type === 'pseudo' && Array.isArray(t.data) && t.data.some(hasDark)));

/** One selector of the app → the phone's, or null when it cannot match there. */
function scopeSelector(tokens) {
  if (hasDark(tokens)) return null;
  const comps = splitCompounds(tokens);
  // The leading compounds that are the app's document (html, body, #m-app, html.lf-m …).
  let n = 0;
  while (n < comps.length && comps[n].tokens.length && comps[n].tokens.every((t) => isRootToken(t) || t.type === 'pseudo' || t.type === 'pseudo-element' || (t.type === 'attribute' && t.name !== 'class' && t.name !== 'id'))
    && comps[n].tokens.some(isRootToken)) n++;
  const rootTokens = comps.slice(0, n).flatMap((c) => c.tokens);
  const rest = comps.slice(n);
  if (!rest.every((c) => compoundOk(c.tokens))) return null;
  // The root: .pa, the app's state classes, and its pseudo-classes (:has(...) etc.). Extra .pa
  // stand in for what html / body / #m-app added to the selector's weight.
  let weight = 0, state = [], pseudos = [];
  for (const t of rootTokens) {
    if (t.type === 'tag') weight += 1;
    else if (t.type === 'attribute' && t.name === 'id') weight += 2;
    else if (t.type === 'attribute' && t.name === 'class') { weight += 1; if (t.value !== 'lf-m') state.push(t.value); }
    else if (t.type === 'pseudo' && t.name !== 'root') pseudos.push(t);
    else if (t.type === 'pseudo-element') return null; // html::before etc.
    else if (t.type === 'attribute') return null;
  }
  const root = '.pa' + '.pa'.repeat(Math.min(3, weight)) + state.map((c) => '.' + c).join('') + (pseudos.length ? stringifySel([pseudos]) : '');
  if (!rest.length) return root;
  const tail = stringifySel([rest.flatMap((c, i) => (i === 0 ? c.tokens : [c.comb, ...c.tokens]))]);
  const first = rest[0];
  // After html/body/#m-app: "html .x" → ".pa .x"; "#m-app>.x" → ".pa>.x".
  const comb = n === 0 ? ' ' : comps[n].comb.type === 'child' ? '>' : comps[n].comb.type === 'adjacent' ? '+' : comps[n].comb.type === 'sibling' ? '~' : ' ';
  void first;
  return root + comb + tail;
}

// ----------------------------------------------------------------- media --
const PHONE_MIN = 300, PHONE_MAX = 430;
/** @media params → { kind: 'drop' | 'keep' | 'container', params } */
function mediaFor(params) {
  const p = params.toLowerCase().replace(/\s+/g, ' ').trim();
  if (/\bprint\b/.test(p) || /prefers-color-scheme:\s*dark/.test(p)) return { kind: 'drop' };
  const widths = [...p.matchAll(/\((min|max)-width:\s*([\d.]+)px\)/g)];
  if (!widths.length) return { kind: 'keep', params };
  if (/,/.test(p)) return { kind: 'keep', params }; // lists: none in the app's phone rules
  for (const [, mm, v] of widths) if (mm === 'min' && +v > PHONE_MAX) return { kind: 'drop' };
  const other = p.replace(/(and\s+)?\((min|max)-width:\s*[\d.]+px\)(\s+and)?/g, '').replace(/^\s*(only\s+)?screen\s*(and)?/, '').trim();
  return { kind: 'container', params: widths.map((w) => w[0]).join(' and '), other };
}

// ------------------------------------------------------------------ build --
function styleBlocks(html) {
  const head = html.slice(0, html.indexOf('</head>'));
  return [...head.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
}
const sources = [
  ...styleBlocks(show('index.html')).map((css, i) => ({ name: 'index.html <style> #' + (i + 1), css })),
  { name: 'mobile.css', css: show('mobile.css') },
  { name: 'caspar.css', css: show('caspar.css') },
];

const out = postcss.root();
const keyframes = new Map();
const VH = /(-?[\d.]+)(d|s|l)?(vh|vw|vmin|vmax)\b/g;
const unitTo = { vh: 'cqh', vw: 'cqw', vmin: 'cqmin', vmax: 'cqmax' };

function keepRule(rule) {
  let sel;
  try { sel = parseSel(rule.selector); } catch { return null; }
  const kept = [...new Set(sel.map(scopeSelector).filter(Boolean))];
  if (!kept.length) return null;
  const r = rule.clone({ selector: kept.join(',') });
  r.walkDecls((d) => { d.value = d.value.replace(VH, (m, n, _x, u) => n + unitTo[u]); });
  return r;
}
function addRules(container, target) {
  container.each((node) => {
    if (node.type === 'rule') { const r = keepRule(node); if (r) target.append(r); return; }
    if (node.type !== 'atrule') return;
    const name = node.name.toLowerCase();
    if (name === 'keyframes' || name === '-webkit-keyframes') { if (name === 'keyframes') keyframes.set(node.params.trim(), node.clone()); return; }
    if (name === 'media') {
      const m = mediaFor(node.params);
      if (m.kind === 'drop') return;
      const inner = postcss.root();
      addRules(node, inner);
      if (!inner.nodes.length) return;
      if (m.kind === 'keep') { const a = postcss.atRule({ name: 'media', params: node.params }); a.append(inner.nodes); target.append(a); return; }
      const c = postcss.atRule({ name: 'container', params: 'pa ' + m.params });
      c.append(inner.nodes);
      if (m.other) { const a = postcss.atRule({ name: 'media', params: m.other }); a.append(c); target.append(a); } else target.append(c);
      return;
    }
    if (name === 'supports') { const inner = postcss.root(); addRules(node, inner); if (inner.nodes.length) { const a = postcss.atRule({ name: 'supports', params: node.params }); a.append(inner.nodes); target.append(a); } }
    // @font-face, @import, @page, @charset: not the phone's.
  });
}
for (const s of sources) {
  const root = postcss.parse(s.css, { from: s.name });
  const part = postcss.root();
  addRules(root, part);
  if (!part.nodes.length) continue;
  out.append(postcss.comment({ text: ' ' + s.name + ' ' }));
  out.append(part.nodes);
}

// Custom properties: keep only what the kept rules read (and what those read).
const defs = new Map(); // name → [decl]
out.walkDecls((d) => { if (d.prop.startsWith('--')) (defs.get(d.prop) || defs.set(d.prop, []).get(d.prop)).push(d); });
const need = new Set();
const readVars = (v) => [...v.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]);
out.walkDecls((d) => { if (!d.prop.startsWith('--')) readVars(d.value).forEach((v) => need.add(v)); });
for (let grew = true; grew;) {
  grew = false;
  for (const v of [...need]) for (const d of defs.get(v) || []) for (const w of readVars(d.value)) if (!need.has(w)) { need.add(w); grew = true; }
}
// Custom properties set inline by the screens (style="--x:…") count as read.
markup.replace(/style="([^"]*)"/g, (m, st) => { st.replace(/(--[\w-]+)\s*:/g, (mm, v) => { need.add(v); return mm; }); return m; });
out.walkDecls((d) => { if (d.prop.startsWith('--') && !need.has(d.prop)) d.remove(); });

// Keyframes: only the ones used, renamed so they never meet the site's.
const usedAnims = new Set();
out.walkDecls(/^(-webkit-)?animation(-name)?$/, (d) => {
  for (const name of keyframes.keys()) {
    const re = new RegExp('(^|[\\s,])' + name.replace(/[-]/g, '\\-') + '(?=$|[\\s,])', 'g');
    if (re.test(d.value)) { usedAnims.add(name); d.value = d.value.replace(re, '$1pa-' + name); }
  }
});
for (const name of [...usedAnims].sort()) { const k = keyframes.get(name).clone({ params: 'pa-' + name }); out.append(k); }

// A -webkit- copy written after the plain property (backdrop-filter, then -webkit-backdrop-filter)
// makes the site's CSS minifier keep only the -webkit- one, which Chrome ignores: put it first.
out.walkDecls((d) => {
  if (!d.prop.startsWith('-webkit-')) return;
  const plain = d.prop.slice(8);
  let prev = d.prev();
  while (prev && !(prev.type === 'decl' && prev.prop === plain)) prev = prev.prev();
  if (prev) { prev.before(d.clone()); d.remove(); }
});

// Empty rules and empty at-rules go.
out.walkRules((r) => { if (!r.nodes || !r.nodes.length) r.remove(); });
out.walkAtRules((a) => { if (a.nodes && !a.nodes.length) a.remove(); });
for (let again = true; again;) { again = false; out.walkAtRules((a) => { if (a.nodes && !a.nodes.length) { a.remove(); again = true; } }); }
out.walkComments((c) => { const nx = c.next(); if (!nx || nx.type === 'comment') c.remove(); });

out.raws.semicolon = true;
const css = out.toString().replace(/\n{3,}/g, '\n\n');
const header = `/* GENERATED by tools/phone-css.mjs — do not edit by hand.
   The FloorLogic phone app's own CSS (app commit ${args.rev}: index.html <style>, mobile.css,
   caspar.css), only the rules the home page's phone can use, light theme, scoped under .pa. */
`;
fs.writeFileSync(OUT, header + css.trim() + '\n');
console.log('wrote', path.relative(ROOT, OUT), (Buffer.byteLength(header + css) / 1024).toFixed(1) + ' KB', '·', used.cls.size, 'classes in the markup');

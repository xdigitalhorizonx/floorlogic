// Writes src/styles/phone-app.css: the phone app's own CSS, for the live phone on the home page
// ("On the road"). Read-only from the app's repo, at one commit:
//   - index.html's <style> blocks (the desktop's global rules, which the app's /mobile page also
//     loads), mobile.css and caspar.css;
//   - only the rules that can match the phone's markup (every screen, sheet and menu the site
//     draws, src/lib/phone-app/render.ts phoneTreeForCss), light theme only;
//   - scoped under .pa (the phone's screen): the app's html / body / #m-app become .pa itself;
//   - the screen is a size container, so the app's viewport units and width media queries
//     become container units and container queries, and its position:fixed layers stay inside.
// Then the site's own passes (sitePasses below), which also run alone with --refresh:
//   - the app's document (html / body / #m-app, now .pa) does not clip or stop scrolling: on a
//     phone that is the viewport, here it is a box in a page that must scroll on past it;
//   - the app's h1 is drawn as h3.pa-h1 (the page keeps one h1), so its h1 rules point there;
//   - a rule is kept only if it can match an element of the phone's whole tree, read with state
//     (hover, focus, :not, …) and the attributes the island changes left out, so it only ever
//     keeps more than a real screen needs;
//   - custom properties and @keyframes nobody reads go.
//
//   node tools/phone-css.mjs --app C:\dev\landmark-flooring-app --rev 2f5ba24   from the app
//   node tools/phone-css.mjs --refresh      the site's passes again on the file as it is (after a
//                                           change to the markup; no app repo needed)
//
// Needs postcss, css-what and css-select, which come with Astro (Vite); nothing is installed for it.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const postcss = require('postcss');
const { parse: parseSel, stringify: stringifySel } = require('css-what');
const { selectOne } = require('css-select');
const { createServer } = require('vite');

const OUT = path.join(ROOT, 'src/styles/phone-app.css');
const args = Object.fromEntries(process.argv.slice(2).join(' ').split(/\s*--/).filter(Boolean).map((a) => { const i = a.indexOf(' '); return i < 0 ? [a, ''] : [a.slice(0, i), a.slice(i + 1).trim()]; }));
const REFRESH = 'refresh' in args;
if (!REFRESH && (!args.app || !args.rev)) { console.error('usage: node tools/phone-css.mjs --app <path to the app repo> --rev <commit>\n       node tools/phone-css.mjs --refresh'); process.exit(2); }
const show = (file) => execFileSync('git', ['-C', args.app, 'show', args.rev + ':' + file], { encoding: 'utf8', maxBuffer: 64 << 20 });

// ------------------------------------------------------------- the markup --
const server = await createServer({ root: ROOT, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } });
let markup;
try {
  const mod = await server.ssrLoadModule('/src/lib/phone-app/render.ts');
  markup = mod.phoneTreeForCss();
} finally { await server.close(); }

const used = { cls: new Set(), id: new Set(), tag: new Set() };
markup.replace(/<([a-z][a-z0-9-]*)/gi, (m, t) => { used.tag.add(t.toLowerCase()); return m; });
markup.replace(/\sclass="([^"]*)"/g, (m, c) => { c.split(/\s+/).filter(Boolean).forEach((x) => used.cls.add(x)); return m; });
markup.replace(/\sid="([^"]*)"/g, (m, c) => { used.id.add(c); return m; });
// The app's h1 is drawn as h3.pa-h1 (view.ts levels): its h1 rules count as used, and the site's
// pass 2 below points them at h3:where(.pa-h1).
if (used.cls.has('pa-h1')) used.tag.add('h1');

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
    // The app marks <html> while Caspar's round button is up; the island marks .pa the same way.
    else if (t.type === 'attribute' && t.name === 'data-m-csp-fab') pseudos.push(t);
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
let rev = args.rev;
if (REFRESH) {
  // The file as it is: already scoped, so only the site's passes run again.
  const cur = fs.readFileSync(OUT, 'utf8');
  rev = (/app commit (\w+)/.exec(cur) || [])[1];
  if (!rev) throw new Error('phone-css: ' + path.relative(ROOT, OUT) + ' has no "app commit" in its header');
  out.append(postcss.parse(cur.replace(/^\/\* GENERATED[\s\S]*?\*\/\s*/, ''), { from: OUT }).nodes);
} else {
  const sources = [
    ...styleBlocks(show('index.html')).map((css, i) => ({ name: 'index.html <style> #' + (i + 1), css })),
    { name: 'mobile.css', css: show('mobile.css') },
    { name: 'caspar.css', css: show('caspar.css') },
  ];
  for (const s of sources) {
    const root = postcss.parse(s.css, { from: s.name });
    const part = postcss.root();
    addRules(root, part);
    if (!part.nodes.length) continue;
    out.append(postcss.comment({ text: ' ' + s.name + ' ' }));
    out.append(part.nodes);
  }
  // Keyframes: renamed so they never meet the site's (the unused ones go in sitePasses).
  const usedAnims = new Set();
  out.walkDecls(/^(-webkit-)?animation(-name)?$/, (d) => {
    for (const name of keyframes.keys()) {
      const re = new RegExp('(^|[\\s,])' + name.replace(/[-]/g, '\\-') + '(?=$|[\\s,])', 'g');
      if (re.test(d.value)) { usedAnims.add(name); d.value = d.value.replace(re, '$1pa-' + name); }
    }
  });
  for (const name of [...usedAnims].sort()) { const k = keyframes.get(name).clone({ params: 'pa-' + name }); out.append(k); }
}

const stats = sitePasses(out);

out.raws.semicolon = true;
const css = out.toString().replace(/\n{3,}/g, '\n\n');
const header = `/* GENERATED by tools/phone-css.mjs — do not edit by hand.
   The FloorLogic phone app's own CSS (app commit ${rev}: index.html <style>, mobile.css,
   caspar.css), only the rules the home page's phone can use, light theme, scoped under .pa. */
`;
fs.writeFileSync(OUT, header + css.trim() + '\n');
console.log('wrote', path.relative(ROOT, OUT), (Buffer.byteLength(header + css) / 1024).toFixed(1) + ' KB', '·', used.cls.size, 'classes in the markup', '·',
  stats.scroll + ' scroll declarations freed', '·', stats.h1 + ' h1 selectors moved', '·', stats.dropped + ' selectors that match nothing dropped');
if (args.report) fs.writeFileSync(args.report, '# dropped: a class or id the phone never draws\n' + stats.droppedList.join('\n') + '\n\n# kept, but nothing in today\'s sample shop matches them\n' + stats.idle.join('\n') + '\n');

// ============================================================ the site's passes
function sitePasses(root) {
  const stats = { scroll: 0, h1: 0, dropped: 0, droppedList: [], idle: [] };

  // 1. The app's document is the phone's viewport, which never scrolls: html / body / #m-app clip
  //    and stop scroll chaining (overflow:hidden; overscroll-behavior:none). Here that box sits in
  //    a page: a wheel or swipe over the phone must carry on to the page once the phone's own list
  //    is at its end, so a rule that is only the document (.pa…) neither clips nor stops scrolling.
  //    (The screen box, .pa-screen, clips; it is not a scroll container.)
  const ROOT_ONLY = /^\.pa(\.[\w-]+)*$/;
  const SCROLL = /^(overflow(-x|-y)?|overscroll-behavior(-x|-y|-inline|-block)?)$/;
  root.walkRules((r) => {
    if (!r.selectors.every((x) => ROOT_ONLY.test(x.trim()))) return;
    r.walkDecls(SCROLL, (d) => { d.remove(); stats.scroll++; });
  });

  // 2. The page keeps one h1 (the hero's): the phone draws the app's h1 as h3.pa-h1 (view.ts
  //    levels), and :where() keeps each rule's weight what it was.
  root.walkRules((r) => {
    let sel;
    try { sel = parseSel(r.selector); } catch { return; }
    let n = 0;
    const walk = (list) => list.forEach((tokens) => {
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (t.type === 'tag' && t.name === 'h1') { tokens.splice(i, 1, { type: 'tag', name: 'h3', namespace: null }, { type: 'pseudo', name: 'where', data: [[{ type: 'attribute', name: 'class', action: 'element', value: 'pa-h1', namespace: null, ignoreCase: 'quirks' }]] }); n++; i++; }
        else if (t.type === 'pseudo' && Array.isArray(t.data)) walk(t.data);
      }
    });
    walk(sel);
    if (n) { r.selector = sel.map((x) => stringifySel([x])).join(','); stats.h1 += n; }
  });

  // 3. Rules for classes and ids the phone never draws. Every class and id in a selector must be
  //    somewhere in the phone's tree (screens, sheets, menus, the island's states, the page's
  //    frame); tags, attributes, pseudo-classes and states are kept whatever they are, and so is
  //    a selector whose classes are all drawn but never together today (that is the sample data,
  //    which can change). The ones that match nothing in today's tree are listed with --report.
  const tree = parseTree(markup);
  const drawn = { cls: new Set(), id: new Set() };
  (function collect(n) { for (const c of n.children) { (c.attribs.class || '').split(/\s+/).filter(Boolean).forEach((x) => drawn.cls.add(x)); if (c.attribs.id) drawn.id.add(c.attribs.id); collect(c); } })(tree.doc);
  const tokensDrawn = (list) => list.every((tokens) => tokens.every((t) => {
    if (t.type === 'attribute' && t.name === 'class' && t.action === 'element') return drawn.cls.has(t.value);
    if (t.type === 'attribute' && t.name === 'id' && t.action === 'equals') return drawn.id.has(t.value);
    // :not(.x) and :has(.x) hold whether or not .x is drawn; :is / :where need one alternative.
    if (t.type === 'pseudo' && (t.name === 'is' || t.name === 'where' || t.name === 'matches') && Array.isArray(t.data)) return t.data.some((alt) => tokensDrawn([alt]));
    return true;
  }));
  const DYNAMIC_ATTR = new Set(['hidden', 'disabled', 'checked', 'value', 'open', 'inert', 'style', 'aria-expanded', 'aria-checked', 'aria-pressed', 'aria-selected', 'aria-current', 'aria-hidden', 'data-side', 'data-view', 'data-voice', 'data-speaking', 'data-state', 'data-pa-on', 'data-pa-ready']);
  /** The selector with every state left out (pseudo-classes but :is/:where, pseudo-elements, the
   *  attributes the island or the app changes): it only ever matches MORE than the real one. */
  function relax(tokens) {
    const COMB = ['descendant', 'child', 'sibling', 'adjacent'];
    const kept = [];
    for (const t of tokens) {
      if (t.type === 'pseudo-element') continue;
      if (t.type === 'pseudo') { if ((t.name === 'is' || t.name === 'where' || t.name === 'matches') && Array.isArray(t.data)) kept.push({ ...t, data: t.data.map(relax) }); continue; }
      if (t.type === 'attribute' && DYNAMIC_ATTR.has(t.name)) continue;
      kept.push(t);
    }
    const fixed = [];
    for (const t of kept) {
      if (COMB.includes(t.type) && (!fixed.length || COMB.includes(fixed[fixed.length - 1].type))) fixed.push({ type: 'universal', namespace: null });
      fixed.push(t);
    }
    if (!fixed.length || COMB.includes(fixed[fixed.length - 1].type)) fixed.push({ type: 'universal', namespace: null });
    return fixed;
  }
  const matchesToday = (one) => {
    try { return !!selectOne(stringifySel(parseSel(one).map(relax)), tree.doc, { adapter: tree.adapter, xmlMode: false }); } catch { return true; }
  };
  root.walkRules((r) => {
    if (r.parent && r.parent.type === 'atrule' && /keyframes$/i.test(r.parent.name)) return;
    const keep = r.selectors.filter((x) => {
      let sel;
      try { sel = parseSel(x); } catch { return true; }
      if (tokensDrawn(sel)) { if (!matchesToday(x)) stats.idle.push(x); return true; }
      stats.dropped++; stats.droppedList.push(x);
      return false;
    });
    if (!keep.length) r.remove();
    else if (keep.length !== r.selectors.length) r.selector = keep.join(',');
  });

  // 4. Custom properties: keep only what the kept rules read (and what those read).
  const defs = new Map(); // name → [decl]
  root.walkDecls((d) => { if (d.prop.startsWith('--')) (defs.get(d.prop) || defs.set(d.prop, []).get(d.prop)).push(d); });
  const need = new Set();
  const readVars = (v) => [...v.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]);
  root.walkDecls((d) => { if (!d.prop.startsWith('--')) readVars(d.value).forEach((v) => need.add(v)); });
  for (let grew = true; grew;) {
    grew = false;
    for (const v of [...need]) for (const d of defs.get(v) || []) for (const w of readVars(d.value)) if (!need.has(w)) { need.add(w); grew = true; }
  }
  // Custom properties set inline by the screens (style="--x:…") count as read.
  markup.replace(/style="([^"]*)"/g, (m, st) => { st.replace(/(--[\w-]+)\s*:/g, (mm, v) => { need.add(v); return mm; }); return m; });
  root.walkDecls((d) => { if (d.prop.startsWith('--') && !need.has(d.prop)) d.remove(); });

  // 5. @keyframes no kept rule runs.
  const running = new Set();
  root.walkDecls(/^(-webkit-)?animation(-name)?$/, (d) => { d.value.split(/[\s,]+/).forEach((w) => running.add(w)); });
  root.walkAtRules(/^(-webkit-)?keyframes$/i, (a) => { if (!running.has(a.params.trim())) a.remove(); });

  // 6. A -webkit- copy written after the plain property (backdrop-filter, then
  //    -webkit-backdrop-filter) makes the site's CSS minifier keep only the -webkit- one, which
  //    Chrome ignores: put it first.
  root.walkDecls((d) => {
    if (!d.prop.startsWith('-webkit-')) return;
    const plain = d.prop.slice(8);
    let prev = d.prev();
    while (prev && !(prev.type === 'decl' && prev.prop === plain)) prev = prev.prev();
    if (prev) { prev.before(d.clone()); d.remove(); }
  });

  // 7. Empty rules and empty at-rules go; a comment with nothing after it goes.
  root.walkRules((r) => { if (!r.nodes || !r.nodes.length) r.remove(); });
  for (let again = true; again;) { again = false; root.walkAtRules((a) => { if (a.nodes && !a.nodes.length) { a.remove(); again = true; } }); }
  root.walkComments((c) => { const nx = c.next(); if (!nx || nx.type === 'comment') c.remove(); });
  return stats;
}

/**
 * The phone's tree from its markup (machine-written, so strict: every tag closes, or is void),
 * with a css-select adapter over it. Throws on markup that does not nest, rather than guess.
 */
function parseTree(html) {
  const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
  const doc = { type: 'root', name: '#root', attribs: {}, children: [], parent: null };
  let cur = doc;
  const re = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[0].startsWith('<!--')) continue;
    if (m[1]) {
      const name = m[1].toLowerCase();
      if (cur.name !== name) throw new Error('phone-css: </' + name + '> closes <' + cur.name + '> near …' + html.slice(Math.max(0, m.index - 120), m.index + 20));
      cur = cur.parent;
      continue;
    }
    const name = m[2].toLowerCase();
    const attribs = {};
    for (const a of m[3].matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attribs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? '';
    const el = { type: 'tag', name, attribs, children: [], parent: cur };
    cur.children.push(el);
    if (!VOID.has(name) && !m[4]) cur = el;
  }
  if (cur !== doc) throw new Error('phone-css: <' + cur.name + '> never closes');
  const isTag = (n) => n.type === 'tag';
  const all = (nodes, test, out = []) => { for (const n of nodes) { if (isTag(n) && test(n)) out.push(n); all(n.children, test, out); } return out; };
  const one = (test, nodes) => { for (const n of nodes) { if (isTag(n) && test(n)) return n; const f = one(test, n.children); if (f) return f; } return null; };
  const adapter = {
    isTag,
    getAttributeValue: (e, n) => e.attribs[n],
    hasAttrib: (e, n) => Object.prototype.hasOwnProperty.call(e.attribs, n),
    getChildren: (n) => n.children,
    getName: (e) => e.name,
    getParent: (n) => (n.parent && n.parent.type === 'tag' ? n.parent : n.parent || null),
    getSiblings: (n) => (n.parent ? n.parent.children : [n]),
    prevElementSibling: (n) => { const sib = n.parent ? n.parent.children : []; const i = sib.indexOf(n); return i > 0 ? sib[i - 1] : null; },
    getText: () => '',
    removeSubsets: (nodes) => nodes.filter((n, i) => { for (let p = n.parent; p; p = p.parent) if (nodes.includes(p)) return false; return nodes.indexOf(n) === i; }),
    existsOne: (test, elems) => !!one(test, elems),
    findAll: (test, nodes) => all(nodes, test),
    findOne: (test, elems) => one(test, elems),
    equals: (a, b) => a === b,
  };
  return { doc, adapter };
}

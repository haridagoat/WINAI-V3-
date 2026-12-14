#!/usr/bin/env node
// Checks every colour pairing the design allows (design/DESIGN.md, "Colour rules") in both themes of design/tokens.css.
// WCAG AA: 4.5:1 for text, 3:1 for UI shapes (meter fills, focus ring, selected underline).
// Usage: node design/contrast.js          -> table, exit 1 on any failure
//        node design/contrast.js --md     -> the same table as Markdown (pasted into DESIGN.md)
const fs = require('fs');
const path = require('path');

const css = fs.readFileSync(path.join(__dirname, 'tokens.css'), 'utf8');
function block(selectorRe) {
  const m = css.match(new RegExp(selectorRe + '\\s*\\{([\\s\\S]*?)\\n\\}'));
  if (!m) throw new Error('theme block not found: ' + selectorRe);
  const vars = {};
  for (const [, k, v] of m[1].matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)) vars[k] = v.toLowerCase();
  return vars;
}
const themes = {
  live: block(':root, \\[data-brand="live"\\]'),
  navy: block('\\[data-brand="navy"\\]'),
};

const lin = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = hex => { const n = parseInt(hex.slice(1), 16); return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// [foreground, background, minimum, what it is]
const surfaces = ['bg', 'surface-1', 'surface-2'];
const pairs = [];
for (const s of [...surfaces, 'surface-3']) for (const t of ['text', 'text-2']) pairs.push([t, s, 4.5, 'text']);
for (const s of surfaces) pairs.push(['text-3', s, 4.5, 'tertiary text (never on surface-3)']);
for (const c of ['accent', 'over', 'under', 'pos', 'neg', 'warn']) {
  for (const s of surfaces) pairs.push([c, s, 4.5, `${c} as text`]);
  if (c !== 'accent') pairs.push([c, `${c}-soft`, 4.5, `${c} text on its soft fill (chips, badges)`]);
  pairs.push(['text', c === 'accent' ? 'accent-soft' : `${c}-soft`, 4.5, `primary text on ${c}-soft`]);
}
pairs.push(['accent', 'accent-soft', 4.5, 'accent text on accent-soft (PLAY badge)']);
pairs.push(['text-on-accent', 'accent', 4.5, 'primary button label']);
for (const c of ['conf-low', 'conf-fair', 'conf-good', 'conf-high']) pairs.push([c, 'surface-3', 3, 'meter fill on its track']);
for (const c of ['over', 'under']) pairs.push([c, 'surface-3', 3, 'edge bar on its track']);
pairs.push(['focus', 'bg', 3, 'focus ring']);
pairs.push(['focus', 'surface-1', 3, 'focus ring on a card']);
pairs.push(['accent', 'bg', 3, 'selected tab underline']);

const md = process.argv.includes('--md');
let failed = 0;
const rows = [];
for (const [fg, bg, min, what] of pairs) {
  const cells = [];
  for (const [name, v] of Object.entries(themes)) {
    if (!v[fg] || !v[bg]) throw new Error(`${name}: missing --${fg} or --${bg}`);
    const r = ratio(v[fg], v[bg]);
    if (r < min) failed++;
    cells.push(`${r.toFixed(2)}${r < min ? ' FAIL' : ''}`);
  }
  rows.push([`--${fg}`, `--${bg}`, `${min}:1`, ...cells, what]);
}
if (md) {
  console.log('| Foreground | Background | Needs | Live | Navy | Used for |');
  console.log('|---|---|---|---|---|---|');
  for (const r of rows) console.log(`| \`${r[0]}\` | \`${r[1]}\` | ${r[2]} | ${r[3]} | ${r[4]} | ${r[5]} |`);
} else {
  for (const r of rows) console.log(r.map((c, i) => String(c).padEnd([16, 14, 6, 10, 10, 0][i])).join(' '));
  console.log(failed ? `\n${failed} pairing(s) below WCAG AA` : `\nAll ${rows.length * 2} pairings pass WCAG AA`);
}
process.exit(failed ? 1 : 0);

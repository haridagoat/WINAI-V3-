// The NBA pick card (public/pickcard.js) and how the page uses it (PLAN item 8): what it shows, that it escapes everything from the server,
// its loading / empty / error states, the colour contrast of every new text colour pair, and the page wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const PC = require('../public/pickcard.js');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

const pick = (over = {}) => ({
  schemaVersion: 1, league: 'nba', player: 'Jalen Brunson', propType: 'points', line: 26.5, book: 'DraftKings', direction: 'UNDER',
  projection: 24.1, edge: -2.4, confidence: 58, confVersion: 3, reliability: 71, play: true, playReason: '2 strong factors for UNDER (hit, season), EV 1.2%.',
  realEdge: { expectedValue: 0.012 },
  factors: [{ id: 'hit', label: 'Stays under 7 of 10', favors: 'under', weight: 0.6, value: null, source: 'signal' }, { id: 'drv_pace_environment', label: 'pace environment', favors: 'over', weight: null, value: 0.8, source: 'driver' }, { id: 'season', label: 'Season average 23.8', favors: 'under', weight: 0.7, value: null, source: 'signal' }],
  risk_flags: [{ id: 'thin_sample', label: 'Small sample', severity: 'low' }, { id: 'far_from_line', label: 'Far from the market', severity: 'high' }],
  ...over,
});

test('the card shows the call, line and projection as the hero, edge, EV, price, confidence as a chance with its level, and the PLAY badge', () => {
  const h = PC.render(pick({ realEdge: { expectedValue: 0.012, price: -110 } }));
  assert.match(h, /pc-call pc-dir-under"><span aria-hidden="true">↓<\/span> UNDER 26\.5 PTS/); assert.match(h, /pc-price">−110 DraftKings/); assert.match(h, /pc-badge pc-play">PLAY/);
  assert.match(h, /<div class="pc-hero"><span>Line<\/span><b>26\.5<\/b><\/div>/); assert.match(h, /<span>Projection<\/span><b>24\.1<\/b>/);
  assert.match(h, /pc-edge pc-strong-under"[^>]*><span>Edge<\/span><i aria-hidden="true">↓<\/i><b>−2\.4<\/b>/); assert.match(h, /EV at price<\/span><b class="pc-pos">\+1\.2%/);
  assert.match(h, /role="meter" aria-label="Chance to win, 58\.0 percent, good"[^>]*aria-valuenow="58"/); assert.match(h, /<b>58\.0%<\/b><span class="pc-lv">Good<\/span>/);
  assert.match(h, /aria-label="Line 26\.5, projection 24\.1"/);
  assert.ok(h.indexOf('pc-hero') < h.indexOf('pc-scale') && h.indexOf('pc-scale') < h.indexOf('pc-meter') && h.indexOf('pc-meter') < h.indexOf('pc-chips') && h.indexOf('pc-chips') < h.indexOf('pc-why'), 'numbers, bar, chance, reasons, write-up');
});

test('line and projection always carry one decimal; confidence levels follow the /api/clv bands', () => {
  assert.match(PC.render(pick({ line: 3, projection: 3.4 })), /<span>Line<\/span><b>3\.0<\/b>/);
  const lv = c => PC.confidenceOf(pick({ confidence: c })).level;
  assert.deepEqual([lv(49.4), lv(50), lv(54.4), lv(55), lv(59.4), lv(60), lv(83)], ['low', 'fair', 'fair', 'good', 'good', 'high', 'high']);
});

test('edge on five steps from the side and the PLAY flag only: strong for a PLAY, lean otherwise, neutral with no call or a 0.0 edge', () => {
  assert.equal(PC.edgeTone(pick()), 'under'); assert.equal(PC.edgeTone(pick({ direction: 'OVER' })), 'over');
  assert.equal(PC.edgeTone(pick({ play: false })), 'neutral'); assert.equal(PC.edgeTone(pick({ play: null })), 'neutral');
  assert.equal(PC.edgeStep(pick(), -2.4), 'strong-under'); assert.equal(PC.edgeStep(pick({ direction: 'OVER' }), 2), 'strong-over');
  assert.equal(PC.edgeStep(pick({ play: false }), -2.4), 'lean-under'); assert.equal(PC.edgeStep(pick({ direction: 'OVER', play: null }), 1), 'lean-over');
  assert.equal(PC.edgeStep(pick({ direction: null }), 1), 'neutral'); assert.equal(PC.edgeStep(pick(), 0.04), 'neutral');
  const lean = PC.render(pick({ play: false }));
  assert.match(lean, /pc-edge pc-lean-under/); assert.doesNotMatch(lean, /pc-badge/, 'not a PLAY: no badge, its absence says it');
  assert.match(PC.render(pick({ edge: 0, projection: 26.5 })), /pc-edge pc-neutral"[^>]*><span>Edge<\/span><b>/, 'neutral has no arrow');
});

test('an older pick (confVersion 2) shows its score as a score, never as a chance', () => {
  const c = PC.confidenceOf(pick({ confidence: 74.3, confVersion: 2 }));
  assert.deepEqual(c, { value: 74.3, isChance: false, label: 'Confidence score', level: null });
  const h = PC.render(pick({ confidence: 74.3, confVersion: 2 }));
  assert.match(h, /Confidence score<\/span>[\s\S]*?<b>74\.3<\/b><\/div>/, 'a score: no %, no level word'); assert.match(h, /pc-fill pc-lv-fair/); assert.doesNotMatch(h, /<b>74(\.3)?%<\/b>/);
  assert.equal(PC.confidenceOf(pick({ confidence: null })), null);
});

test('factor chips: for the call first and marked, then against; risks sorted high to low; the reason collapsed', () => {
  const h = PC.render(pick());
  const forA = h.indexOf('Stays under 7 of 10'), forB = h.indexOf('Season average 23.8'), against = h.indexOf('Game pace');
  assert.ok(forA > 0 && forB > 0 && against > forB, 'for chips before against chips');
  assert.match(h, /pc-chip pc-for"><span class="pc-chip-mark" aria-hidden="true">✓<\/span><span class="pc-sr">For the pick: <\/span><span class="pc-dot" aria-hidden="true"><\/span>Stays under 7 of 10<span class="pc-sr"> \(strong\)<\/span>/);
  assert.match(h, /pc-chip pc-against">.*Game pace \+0\.8 proj/);
  assert.ok(h.indexOf('Far from the market') < h.indexOf('Small sample'), 'high severity first');
  assert.match(h, /<details class="pc-why"><summary>Why this pick<\/summary>/); assert.doesNotMatch(h, /<details[^>]* open/, 'collapsed by default');
  assert.match(PC.render(pick({ factors: [] })), /No strong factors either way/);
});

test('driver factors read in plain words; an unknown one keeps its label in sentence case; more than three a side fold away', () => {
  assert.equal(PC.factorLabel({ id: 'drv_game_context_total_spread_rest', label: 'game context (total/spread/rest)', source: 'driver' }), 'Game script');
  assert.equal(PC.factorLabel({ id: 'drv_h2h_blend_4_games', label: 'H2H blend (4 games)', source: 'driver' }), 'Head-to-head history');
  assert.equal(PC.factorLabel({ id: 'drv_something_new', label: 'something new', source: 'driver' }), 'Something new');
  assert.equal(PC.factorLabel({ id: 'hit', label: 'Stays under 7 of 10', source: 'signal' }), 'Stays under 7 of 10');
  const many = Array.from({ length: 5 }, (_, i) => ({ id: 'f' + i, label: 'Under reason ' + i, favors: 'under', weight: 0.3 }));
  const h = PC.render(pick({ factors: many }));
  assert.match(h, /<details class="pc-morechips"><summary>\+2 more<\/summary>/); assert.ok(h.indexOf('Under reason 2') < h.indexOf('pc-morechips') && h.indexOf('Under reason 3') > h.indexOf('pc-morechips'));
});

test('the 4c narrative is shown when present, marked when it is the auto-generated fallback', () => {
  const h = PC.render(pick({ narrative: { status: 'fallback', summary: 'Under looks better.', for: ['Usually stays under'], against: ['Fast pace'], watch: 'His minutes' } }));
  assert.match(h, /Under looks better\./); assert.match(h, /<li>Usually stays under<\/li>/); assert.match(h, /Auto-generated from the factors above/);
  assert.doesNotMatch(PC.render(pick({ narrative: { status: 'ok', summary: 'x' } })), /Auto-generated/);
});

test('everything from the server is escaped', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const h = PC.render(pick({ player: evil, book: evil, playReason: evil, factors: [{ label: evil, favors: 'under', weight: 0.9 }], risk_flags: [{ label: evil, severity: '"><script>' }] }), { showPlayer: true });
  assert.doesNotMatch(h, /<img|<script/); assert.match(h, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(h, /pc-sev-low/, 'an unknown severity becomes a safe class');
});

test('missing numbers never break the card; no projection says so', () => {
  assert.equal(PC.render(null), '');
  const h = PC.render({ direction: 'OVER', line: 20.5 });
  assert.match(h, /No projection for this line/); assert.match(h, /<b>–<\/b>/);
  const sc = PC.scale(20.5, 24); assert.ok(sc.line > 0 && sc.line < sc.proj && sc.proj < 100);
});

test('loading, empty and error states (the error names the source and offers Try again only when it can help)', () => {
  assert.match(PC.loading(), /role="status"/); assert.match(PC.loading('Ranking picks'), /Ranking picks…<\/p>/, 'loading says what is loading'); assert.match(PC.empty(), /No NBA lines posted yet for today\./);
  const e = PC.error({ message: 'ESPN is not answering.', code: 'feed_unavailable', retryable: true, source: 'espn' }, 'data-retry="x"');
  assert.match(e, /role="alert"/); assert.match(e, /Source: ESPN/); assert.match(e, /Try again/);
  assert.doesNotMatch(PC.error({ message: 'No such player.', code: 'name_not_found', retryable: false }, 'data-retry="x"'), /Try again/);
});

// WCAG AA: 4.5:1 for normal text. Every text colour the card uses, on every background it sits on.
const hex = h => h.replace('#', '').match(/../g).map(x => parseInt(x, 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const lum = h => { const [r, g, b] = hex(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// The colours live in public/tokens.css (theme A, the :root block); index.html's older names point at them with var(), followed here.
const tokens = fs.readFileSync(path.join(__dirname, '..', 'public', 'tokens.css'), 'utf8');
const liveAt = tokens.indexOf(':root, [data-brand="live"]'), liveBlock = tokens.slice(liveAt, tokens.indexOf('[data-brand="navy"]', liveAt));
const rootBlock = html.slice(html.indexOf(':root {'), html.indexOf('}', html.indexOf(':root {')));
function cssVar(name, seen = 0) {
  if (seen > 5) throw new Error(`alias loop at --${name}`);
  const m = rootBlock.match(new RegExp(`--${name}:\\s*([^;]+);`)) || liveBlock.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!m) throw new Error(`--${name} is not defined`);
  const val = m[1].trim(), alias = val.match(/^var\(--([\w-]+)\)$/);
  return alias ? cssVar(alias[1], seen + 1) : val;
}
test('the served tokens are the design tokens, and the page loads them before its own styles', () => {
  assert.equal(tokens, fs.readFileSync(path.join(__dirname, '..', 'design', 'tokens.css'), 'utf8'), 'public/tokens.css must be a copy of design/tokens.css');
  assert.ok(html.indexOf('<link rel="stylesheet" href="/tokens.css">') > 0 && html.indexOf('<link rel="stylesheet" href="/tokens.css">') < html.indexOf('<style>'));
});
test('every new text colour pair meets WCAG AA (4.5:1)', () => {
  const v = name => { const h = cssVar(name); assert.match(h, /^#[0-9a-fA-F]{6}$/, `--${name} resolves to ${h}`); return h; };
  const pairs = [['text', 'surface'], ['text', 'surface2'], ['text', 'pos-bg'], ['text', 'neg-bg'], ['text', 'neg-wash'], ['green', 'surface2'], ['green', 'pos-bg'], ['red', 'surface2'], ['red', 'neg-bg'],
    ['muted', 'surface'], ['muted', 'surface2'], ['muted2', 'surface'], ['muted2', 'surface2'], ['muted2', 'neg-wash']];
  for (const [fg, bg] of pairs) assert.ok(ratio(v(fg), v(bg)) >= 4.5, `${fg} on ${bg}: ${ratio(v(fg), v(bg)).toFixed(2)}:1`);
});

test('page: the card is loaded, drawn first in the NBA analyzer overview only, and offered on Board rows and Top 3 cards', () => {
  assert.match(html, /<script src="\/pickcard\.js"><\/script>/);
  assert.match(html, /const pickCardHtml = league === 'nba' && ctx && ctx\.pick && window\.PickCard \?/);
  assert.match(html, /const overviewTab = `\n    \$\{pickCardHtml\}/);
  assert.match(html, /data-card="\$\{idx\}" aria-expanded="false"/); assert.match(html, /function tdToggleCard\(btn\)/);
  assert.match(html, /const why = e\.target\.closest\('\[data-card\]'\); if \(why\) return tdToggleCard\(why\);/);
  assert.match(html, /'No NBA lines posted yet for today\.'/);
});

test('page: errors from the server keep their code, retry hint and source, and each code reads as what it is', () => {
  const src = html.match(/function describeError\(err\) \{[\s\S]*?\n\}\n/)[0];
  const f = new Function('navigator', src + '; return describeError;')({ onLine: true });
  assert.deepEqual(f({ status: 502, code: 'ai_key_refused', retryable: false, message: "AI write-ups are offline: the site's AI key was refused. The numbers above are unaffected." }),
    { title: 'The write-up is unavailable', detail: "AI write-ups are offline: the site's AI key was refused. The numbers above are unaffected.", retry: false });
  assert.equal(f({ status: 503, code: 'ai_overloaded', retryable: true, message: 'x' }).retry, true);
  assert.deepEqual(f({ status: 404, code: 'name_not_found', retryable: false, message: 'No player named "Zz" was found.' }), { title: 'Player not found', detail: 'No player named "Zz" was found.', retry: false });
  const feed = f({ status: 502, code: 'feed_unavailable', retryable: true, source: 'espn', message: 'ESPN is not answering. Try again in a moment.' });
  assert.equal(feed.title, 'A data source is not answering'); assert.match(feed.detail, /ESPN/); assert.equal(feed.retry, true);
  assert.equal((html.match(/err\.retryable = e\.retryable; err\.source = e\.source;/g) || []).length, 2, 'both fetch helpers keep the fields');
  assert.match(html, /if \(ev\.error\) \{ const err = new Error\(ev\.error\); err\.code = ev\.code; err\.retryable = ev\.retryable; err\.source = ev\.source; throw err; \}/);
});

test('page: v3 confidence is labelled a chance; the old score keeps its "not the chance of winning" note', () => {
  const grab = name => html.match(new RegExp(`const ${name} = [^\\n]*`))[0];
  const f = new Function('escapeHtml', `${grab('isChanceConf')}\n${grab('confLabel')}\n${grab('confTitle')}\nreturn { confLabel, confTitle };`)(s => s);
  assert.equal(f.confLabel({ confVersion: 3 }), 'Chance to win'); assert.equal(f.confLabel({ confVersion: 2 }), 'Confidence'); assert.equal(f.confLabel(null), 'Confidence');
  assert.match(f.confTitle({ confVersion: 2 }), /not the chance of winning/); assert.match(f.confTitle({ confVersion: 3 }), /chance that this side wins/);
});

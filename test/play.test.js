// factors[], risk_flags[] and the PLAY call (lib/play.js), and how the server attaches them to NBA picks only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const play = require('../lib/play');
const params = require('../lib/params');

const fact = (favors, id, w, title = id) => ({ favors, id, w, title, text: '' });
const RULE = { minStrong: 2, strongWeight: 0.5, minEv: -0.04, maxHighRisk: 0, countIds: ['hit', 'season', 'min', 'b2b'] };

test('factors come from side signals and projection drivers; reliability risks are not factors', () => {
  const f = play.factorsFrom({ facts: [fact('under', 'hit', 0.6, 'Stays under 8 of 10'), fact('risk', 'swing', 0.7), fact('over', 'form', 0.05)], drivers: [{ label: 'pace environment', value: -0.8 }, { label: 'tiny', value: 0.02 }] });
  assert.deepEqual(f.map(x => x.id), ['hit', 'drv_pace_environment']);
  assert.equal(f[0].favors, 'under'); assert.equal(f[0].weight, 0.6); assert.equal(f[0].source, 'signal');
  assert.equal(f[1].favors, 'under'); assert.equal(f[1].value, -0.8); assert.equal(f[1].weight, null);
});

test('risk flags: severity from the fact weight, a fact against the call, volatile minutes and thin markets', () => {
  const flags = play.riskFlagsFrom({ facts: [fact('risk', 'market', 0.9), fact('risk', 'swing', 0.8), fact('under', 'b2b', 0.6), fact('risk', 'coverage', 0.5)], side: 'over', bookCount: 2, minutesStability: 'VOLATILE' });
  const by = Object.fromEntries(flags.map(f => [f.id, f.severity]));
  assert.deepEqual(by, { far_from_line: 'high', wide_swings: 'medium', back_to_back: 'high', missing_data: 'low', minutes_volatile: 'medium', low_book_count: 'medium' });
  assert.deepEqual(play.riskFlagsFrom({ facts: [fact('under', 'b2b', 0.6)], side: 'under' }), [], 'a back-to-back that supports the call is not a risk to it');
  assert.equal(play.riskFlagsFrom({ bookCount: 0 })[0].id, 'no_market');
});

test('PLAY needs two strong counted factors for the side, no high risk, and EV at or above the bar', () => {
  const factors = play.factorsFrom({ facts: [fact('under', 'hit', 0.6), fact('under', 'season', 0.7), fact('under', 'def', 0.9), fact('over', 'min', 0.8)] });
  assert.equal(play.decidePlay({ side: 'under', factors, riskFlags: [], ev: -0.02 }, RULE).play, true);
  assert.match(play.decidePlay({ side: 'under', factors, riskFlags: [], ev: -0.05 }, RULE).reason, /under the -4\.0% bar/);
  assert.equal(play.decidePlay({ side: 'under', factors, riskFlags: [{ id: 'far_from_line', label: 'Far from the market', severity: 'high' }], ev: 0.05 }, RULE).play, false);
  assert.equal(play.decidePlay({ side: 'over', factors, riskFlags: [], ev: 0.05 }, RULE).play, false, 'only one strong factor for the over');
  const onlyUncounted = play.factorsFrom({ facts: [fact('under', 'def', 0.9), fact('under', 'pace', 0.6), fact('under', 'hit', 0.6)] });
  assert.equal(play.decidePlay({ side: 'under', factors: onlyUncounted, riskFlags: [], ev: 0.05 }, RULE).play, false, 'defense and pace were not in the backtest, so they do not count');
  assert.equal(play.decidePlay({ side: 'under', factors, riskFlags: [], ev: null }, RULE).play, false);
});

test('the PLAY settings load from params with safe ranges', () => {
  params.load();
  const p = params.get().play;
  assert.equal(p.minStrong, 2); assert.equal(p.strongWeight, 0.5); assert.equal(p.minEv, -0.04); assert.deepEqual(p.countIds, ['hit', 'season', 'min', 'b2b']);
});

test('server: only NBA rows get the PLAY fields, and PLAY picks are logged even outside the top three', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /const pick = league === 'nba' && best \? nbaPickFields\(/);
  assert.match(src, /const plays = league === 'nba' \? \(results \|\| \[\]\)\.filter\(r => r && r\.play === true/);
  assert.match(src, /pick: \(\(\) => \{/, 'the NBA analyzer returns the pick object');
  const wnbaRoute = src.slice(src.indexOf("app.get('/api/wnba/prop-context'"), src.indexOf("app.get('/api/prop-context'"));
  assert.ok(!/nbaPickFields|pick: \(\(\)/.test(wnbaRoute), 'the WNBA analyzer is untouched');
});

test('confidence v3 is the called side chance as 0-100, and nothing for a missing or impossible chance', () => {
  assert.equal(play.confidenceFromChance(0.574), 57);
  assert.equal(play.confidenceFromChance(null), null);
  assert.equal(play.confidenceFromChance(1.2), null);
  assert.equal(play.CONFIDENCE_V3, 3);
});

test('NBA Top 3: PLAYs rank first, then confidence; without playsFirst the order is unchanged', () => {
  const picksLib = require('../lib/picks');
  const row = (player, confidence, isPlay) => ({ player, propType: 'points', direction: 'OVER', confidence, play: isPlay, realEdge: { expectedValue: -0.02 } });
  const rows = [row('A', 70, false), row('B', 55, true), row('C', 65, false), row('D', 52, true)];
  assert.deepEqual(picksLib.mostConfident(rows, 3, { playsFirst: true }).map(r => r.player), ['B', 'D', 'A']);
  assert.deepEqual(picksLib.mostConfident(rows, 3).map(r => r.player), ['A', 'C', 'B']);
});

test('server: NBA rows carry confidence v3 with the old score as reliability; WNBA keeps the old score', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /if \(pick\) Object\.assign\(pick, \{ confidence: conf3 \?\? projection\.confidence, confVersion: conf3 != null \? playLib\.CONFIDENCE_V3/);
  assert.match(src, /picksLib\.mostConfident\(results, 10, \{ playsFirst: league === 'nba' \}\)/);
  assert.match(src, /confVersion: r\.confVersion \?\? CONFIDENCE_FORMULA_VERSION/);
});

// The projection/pick schema is locked at the end of Phase 4a (MODEL.md, "Locked schema"). The UI (4d) and the narrative (4c) read these names; changing
// one means a new schemaVersion and an update to MODEL.md, not an edit to this test.
test('locked NBA pick schema v1: field names and shapes', () => {
  const f = (favors, id, w) => ({ favors, id, w, title: id, text: '' });
  const out = play.pickFields({ signals: { facts: [f('under', 'hit', 0.6), f('under', 'season', 0.7), f('risk', 'swing', 0.8)] }, drivers: [{ label: 'pace', value: -0.5 }], side: 'under', ev: 0.01, bookCount: 5, minutesStability: 'STABLE', rule: play.DEFAULT_RULE });
  assert.deepEqual(Object.keys(out).sort(), ['factors', 'play', 'playReason', 'risk_flags']);
  for (const x of out.factors) assert.deepEqual(Object.keys(x).sort(), ['favors', 'id', 'label', 'source', 'value', 'weight']);
  for (const x of out.risk_flags) { assert.deepEqual(Object.keys(x).sort(), ['id', 'label', 'severity']); assert.ok(['low', 'medium', 'high'].includes(x.severity)); }
  assert.equal(typeof out.play, 'boolean'); assert.equal(typeof out.playReason, 'string');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /return \{ schemaVersion: 1, \.\.\.playLib\.pickFields\(/);
  assert.match(src, /reliability: rawProjection\.confidence, reliabilityBreakdown: rawProjection\.confidenceBreakdown \|\| null/);
});

test('server: NBA Board rows carry the locked pick fields; WNBA rows (no schemaVersion) carry none', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const board = src.slice(src.indexOf("app.get('/api/prop-board'"), src.indexOf("app.get('/api/prop-board'") + 4000);
  assert.match(board, /\.\.\.\(r\.schemaVersion \? \{ schemaVersion: r\.schemaVersion, confVersion: r\.confVersion \?\? null, reliability: r\.reliability \?\? null, play: r\.play \?\? null, playReason: r\.playReason \?\? null, factors: r\.factors \|\| \[\], risk_flags: r\.risk_flags \|\| \[\], narrativeSig: r\.narrativeSig \?\? null \} : \{\}\)/);
});

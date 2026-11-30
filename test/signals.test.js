// The "For this pick / Against this pick" signals and the agreement score (public/signals.js), the server recording it on every auto-logged pick,
// and the reader that reports win rate by agreement (lib/signalrecord.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const S = require('../public/signals.js');
const { agreementRecord } = require('../lib/signalrecord');
const { extract } = require('./helpers/extract');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

const base = { propType: 'points', line: 25.5, projection: 24.5, edge: -1, league: 'nba', opp: 'Celtics', totalTeams: 30 };
const g = pts => ({ pts, reb: 5, ast: 4 });

test('an UNDER pick whose plain evidence says Over is reported as a conflict, and those signals are listed as "against"', () => {
  // the model says 24.5 against a 25.5 line, but he cleared it 8 of 10, averages 28 for the season and faces the 29th-ranked defense
  const r = S.collectSignals({ ...base, vals10: [30, 28, 31, 27, 29, 26, 24, 33, 22, 30].map(v => v), season: 28, ranks: { defRating: 29 } });
  assert.equal(r.side, 'under');
  assert.deepEqual(r.key.map(f => f.id), []);                                   // nothing supports the Under
  assert.deepEqual(r.risk.map(f => f.id).sort(), ['def', 'history', 'hit', 'season']);   // the three Over signals, plus the model sitting well below recent form
  assert.ok(['hit', 'season', 'def'].every(id => r.agreement.against.includes(id)));
  assert.equal(r.agreement.label, 'conflict');
  assert.ok(r.agreement.againstW > r.agreement.forW);
});

test('the same evidence behind an OVER pick agrees', () => {
  const r = S.collectSignals({ ...base, edge: 1.5, projection: 27, vals10: [30, 28, 31, 27, 29, 26, 24, 33, 22, 30], season: 28, ranks: { defRating: 29 } });
  assert.equal(r.side, 'over');
  assert.equal(r.agreement.label, 'agree');
  assert.ok(r.agreement.for.includes('hit'));
  assert.deepEqual(r.agreement.against, []);
});

test('agreement labels: few, agree, mixed, conflict', () => {
  const f = (favors, id, w) => ({ favors, id, w });
  assert.equal(S.agreementOf([f('under', 'a', 0.2)], 'under').label, 'few');                                    // total under 0.3
  assert.equal(S.agreementOf([f('under', 'a', 0.6), f('over', 'b', 0.2)], 'under').label, 'agree');            // against < half of for
  assert.equal(S.agreementOf([f('under', 'a', 0.6), f('over', 'b', 0.4)], 'under').label, 'mixed');            // against >= half of for
  assert.equal(S.agreementOf([f('under', 'a', 0.4), f('over', 'b', 0.6)], 'under').label, 'conflict');         // against outweighs for
  assert.equal(S.agreementOf([f('under', 'a', 0.5), f('risk', 'r', 1), f('over', 'b', 0.05)], 'under').label, 'agree');   // reliability risks and feather-weight signals are not counted
});

test('weights and wording did not change when the rules moved into one shared file', () => {
  const r = S.collectSignals({ ...base, edge: 1, projection: 26.5, vals10: [30, 30, 30, 30, 30, 30, 20, 20, 20, 20], season: 28.2, ranks: { pace: 1 }, spread: 12, isB2B: true, form: 'COLD' });
  const by = Object.fromEntries(r.facts.map(f => [f.id, f]));
  assert.equal(by.hit.title, 'Clears the line 6 of 10'); assert.equal(by.hit.favors, 'over'); assert.equal(+by.hit.w.toFixed(3), 0.2);
  assert.equal(by.season.favors, 'over');
  assert.equal(+by.season.w.toFixed(3), +(Math.abs((28.2 - 25.5) / 25.5) * 6).toFixed(3));
  assert.equal(by.pace.title, 'Fast pace'); assert.equal(by.pace.w, 0.5);
  assert.equal(by.script.title, 'Blowout risk'); assert.equal(+by.script.w.toFixed(3), 0.5);
  assert.equal(by.b2b.w, 0.6); assert.equal(by.form.w, 0.3);
  assert.equal(S.EV_TRUST_LIMIT, 15);
  assert.ok(/const EV_TRUST_LIMIT = 15;/.test(html), 'the page and the shared file must use the same limit');
});

test('a missing or empty input never throws', () => {
  const r = S.collectSignals({ propType: 'rebounds', line: 8.5, projection: 8.5, edge: 0 });
  assert.equal(r.side, 'over'); assert.deepEqual(r.facts, []); assert.equal(r.agreement.label, 'few');
});

test('the page uses the shared file and shows the agreement beside the recommendation', () => {
  assert.ok(/<script src="\/signals\.js"><\/script>/.test(html));
  assert.ok(/WinSignals\.collectSignals\(/.test(html));
  assert.ok(!/const add = \(favors, id, title, text, w\)/.test(html), 'the signal rules must live only in public/signals.js');
  assert.ok(/\$\{v2Agreement\(facts, ctx, propType, line, projection\)\}/.test(html));
  assert.ok(/<h3 class="v2-label g">For this pick<\/h3>/.test(html) && /<h3 class="v2-label r">Against this pick<\/h3>/.test(html));
  assert.ok(/Signals conflict/.test(html) && /Mixed signals/.test(html) && /Signals agree/.test(html));
  const fn = html.slice(html.indexOf('function v2Agreement('), html.indexOf('function v2Sidebar('));
  assert.ok(/escapeHtml\(String\(d\.label\)\)/.test(fn) && /escapeHtml\(String\(line\)\)/.test(fn), 'text from the analysis is escaped');
});

test('the server records the agreement with every auto-logged pick, and a failure never stops a pick being logged', () => {
  assert.ok(/signals: r\.signals \?\? null,/.test(server));
  assert.ok(/signals,\s*\n\s*scan,/.test(server));
  const { signalAgreementFor } = extract({ functions: ['signalAgreementFor'], globals: { signalsLib: S, isFinite } });
  const cand = { propType: 'points', line: 25.5, book: 'DK', consensusLine: 25.5, bookCount: 5 };
  const stats = { last10Games: [30, 28, 31, 27, 29, 26, 24, 33, 22, 30].map(g), last5Games: [30, 28, 31, 27, 29].map(g), seasonAvg: { pts: 28, reb: 5, ast: 4 }, form: 'HOT' };
  const out = signalAgreementFor({ league: 'nba', cand, playerStats: stats, rawProjection: { projection: 24.5, drivers: [] }, gameContext: { spread: 2 }, oppRanks: { defRating: 29 }, line: 25.5, edge: -1, ev: 0.05, totalTeams: 30 });
  assert.equal(JSON.parse(JSON.stringify(out)).label, 'conflict');
  assert.equal(signalAgreementFor({ league: 'nba', cand, playerStats: stats, rawProjection: { projection: 24.5 }, line: 25.5, edge: null }), null);     // no edge, nothing to score
  assert.equal(signalAgreementFor({ league: 'nba', cand, playerStats: { last10Games: 'oops' }, rawProjection: { projection: 24.5 }, line: 25.5, edge: -1 }), null);   // bad data: no score, no throw
  assert.ok(/signalCtx: \{ playerStats, gameContext, h2hStats: null, oppRanks: nbaOppRanksFor/.test(server));
  assert.ok(/signalCtx: \{ playerStats, gameContext, h2hStats, oppRanks: getWNBARanksFromFields/.test(server));
});

test('the reader reports win rate by agreement and says when there are not enough graded picks', () => {
  const pick = (label, result, extra = {}) => ({ source: 'auto', result, signals: { label }, ...extra });
  const entries = [pick('agree', 'WIN'), pick('agree', 'WIN'), pick('agree', 'LOSS'), pick('conflict', 'LOSS'),
    pick('agree', 'WIN', { superseded: true }), pick('agree', 'PUSH'), pick('agree', null), { source: 'auto', result: 'WIN' }, { source: 'manual', result: 'WIN', signals: { label: 'agree' } }];
  const r = agreementRecord(entries);
  assert.equal(r.gradedAutoPicks, 5); assert.equal(r.withScore, 4); assert.equal(r.withoutScore, 1);
  assert.deepEqual(r.byLabel.agree, { graded: 3, wins: 2, winRate: 66.7, enough: false });
  assert.equal(r.byLabel.conflict.winRate, 0); assert.equal(r.byLabel.mixed.winRate, null);
  assert.ok(/not enough yet/.test(r.verdict));
  const many = Array.from({ length: 300 }, (_, i) => pick(['agree', 'mixed', 'conflict'][i % 3], i % 2 ? 'WIN' : 'LOSS'));
  assert.ok(/enough picks/.test(agreementRecord(many).verdict));
  assert.ok(/app\.get\('\/api\/admin\/signal-agreement', requireAdmin/.test(server));
});

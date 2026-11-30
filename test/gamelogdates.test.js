// The game log chart: every bar's date on the x-axis and the final score in the hover tooltip. The live site uses the ESPN game log, whose dates read
// "Nov 22, 2026"; the chart only understood "2026-11-22" and drew "—" under every bar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const E = require('../lib/espngames');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

const grab = (from, to) => html.slice(html.indexOf(from), html.indexOf(to));
const code = [
  "const GL_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];",
  grab('function glChron(arr)', 'function glFmt('),
].join('\n');
const ctx = vm.createContext({ Date, String, Number, isFinite, Array, Object });
vm.runInContext(code + '\n;this.x = { glChron, glDateParts, glISO, glMD, glLongDate, glScore, glSpansSeasons };', ctx);
const X = ctx.x, plain = o => JSON.parse(JSON.stringify(o));

test('dates are read from both formats the game logs use', () => {
  assert.deepEqual(plain(X.glDateParts({ date: '2026-11-22' })), { y: 2026, m: 11, d: 22 });
  assert.deepEqual(plain(X.glDateParts({ date: '2026-11-22T00:00:00' })), { y: 2026, m: 11, d: 22 });
  assert.deepEqual(plain(X.glDateParts({ date: 'Nov 07, 2026' })), { y: 2026, m: 11, d: 7 });
  assert.deepEqual(plain(X.glDateParts({ date: 'NOV 07, 2026' })), { y: 2026, m: 11, d: 7 });   // nba.com writes it in capitals
  assert.equal(X.glDateParts({ date: 'N/A' }), null);
  assert.equal(X.glDateParts({}), null);
  assert.equal(X.glDateParts({ date: 'Foo 07, 2026' }), null);
});

test('the x-axis label is the date, with the year only when the games reach across seasons', () => {
  assert.equal(X.glMD({ date: 'Nov 07, 2026' }), '11/7');
  assert.equal(X.glMD({ date: '2026-11-22' }), '11/22');
  assert.equal(X.glMD({ date: 'Mar 02, 2025' }, true), '3/2/25');
  assert.equal(X.glMD({ date: 'N/A' }), '—');
  assert.equal(X.glLongDate({ date: 'Nov 07, 2026' }), 'Nov 7');
  assert.equal(X.glLongDate({ date: 'Nov 07, 2026' }, true), 'Nov 7, 2026');
  assert.equal(X.glSpansSeasons([{ date: 'Nov 07, 2026' }, { date: 'Nov 20, 2026' }]), false);
  assert.equal(X.glSpansSeasons([{ date: 'Mar 02, 2025' }, { date: 'Nov 20, 2026' }]), true);
});

test('games are put in date order whichever way the dates are written; undated ones keep the old newest-first reversal', () => {
  const games = [{ date: 'Nov 20, 2026' }, { date: 'Nov 07, 2026' }, { date: 'Mar 02, 2026' }];     // newest first, as the server sends them
  assert.deepEqual(plain(X.glChron(games)).map(g => g.date), ['Mar 02, 2026', 'Nov 07, 2026', 'Nov 20, 2026']);
  assert.deepEqual(plain(X.glChron([{ date: '2026-11-20' }, { date: '2026-11-07' }])).map(g => g.date), ['2026-11-07', '2026-11-20']);
  assert.deepEqual(plain(X.glChron([{ date: 'N/A', n: 2 }, { date: 'N/A', n: 1 }])).map(g => g.n), [1, 2]);
});

test('the score reads from the player\'s team first, and falls back to the result alone', () => {
  assert.equal(X.glScore({ teamScore: 118, oppScore: 105, wl: 'W' }), 'W 118–105');
  assert.equal(X.glScore({ teamScore: 105, oppScore: 118, wl: 'L' }), 'L 105–118');
  assert.equal(X.glScore({ teamScore: 99, oppScore: 101 }), 'L 99–101');     // no result given: worked out from the score
  assert.equal(X.glScore({ wl: 'W' }), 'W');
  assert.equal(X.glScore({ teamScore: '110', oppScore: '100', wl: 'W' }), 'W 110–100');
  assert.equal(X.glScore({}), '');
  assert.equal(X.glScore({ teamScore: null, oppScore: 100 }), '');
});

test('the hover tooltip shows the final score and the x-axis uses the shared date label', () => {
  assert.ok(/const score = glScore\(g\);/.test(html));
  assert.ok(/\(score \? `<div class="gl2-ts">Final <b>\$\{escapeHtml\(score\)\}<\/b><\/div>` : ''\)/.test(html), 'the score is escaped and only shown when known');
  assert.ok(/\$\{glMD\(g, spans\)\}/.test(html));
  assert.ok(!/match\(\/\^\\d\{4\}-\(\\d\{2\}\)-\(\\d\{2\}\)\/\)/.test(grab('function glMD', 'function glFmt(')), 'the axis must not go back to an ISO-only parser');
});

test('ESPN games carry the final score from the player\'s side, and the server passes it on to the page', () => {
  const NAMES = ['minutes', 'fieldGoalsMade-fieldGoalsAttempted', 'threePointFieldGoalsMade-threePointFieldGoalsAttempted', 'freeThrowsMade-freeThrowsAttempted', 'totalRebounds', 'assists', 'points'];
  const stats = ['30', '8-20', '2-5', '1-1', '5', '4', '20'];
  const meta = (atVs, home, away, extra = {}) => ({ atVs, gameDate: '2026-11-20T01:00:00.000+00:00', gameResult: 'W', homeTeamScore: home, awayTeamScore: away, opponent: { displayName: 'Houston Rockets', abbreviation: 'HOU' }, ...extra });
  const parse = events => E.parseGameLog({ names: NAMES, events, seasonTypes: [{ displayName: '2026-27 Regular Season', categories: [{ events: Object.keys(events).map(id => ({ eventId: id, stats })) }] }] }, { teamAbbr: 'den' }).regular;
  const away = parse({ a: meta('@', '118', '105') })[0];
  assert.deepEqual([away.teamScore, away.oppScore], [105, 118], 'away: the player\'s team is the away side');
  const home = parse({ h: meta('vs', '118', '105') })[0];
  assert.deepEqual([home.teamScore, home.oppScore], [118, 105]);
  const none = parse({ n: meta('vs', undefined, undefined) })[0];
  assert.ok(!('teamScore' in none) && !('oppScore' in none), 'no score from ESPN: nothing is invented');
  const m = server.slice(server.indexOf('last5Games: last5.map'), server.indexOf('gamesAnalyzed: bridgeData.games.length'));
  assert.equal((m.match(/wl: g\.wl, teamScore: g\.teamScore, oppScore: g\.oppScore/g) || []).length, 3, 'last 5, last 10 and the 20-game log all pass the score along');
});

// The walk-forward replay (lib/replay.js): only games before the day count, last season tops up a short season, names match across feeds.
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../lib/replay');

const row = (season, date, gameId, team, opp, home, pts, extra = {}) => ({ PLAYER_ID: 1, PLAYER_NAME: 'Nikola Jokić', TEAM_ID: team === 'DEN' ? 10 : 20, TEAM_ABBREVIATION: team, GAME_ID: gameId, GAME_DATE: date, MATCHUP: home ? `${team} vs. ${opp}` : `${team} @ ${opp}`, WL: 'W', MIN: 34, PTS: pts, REB: 12, AST: 9, STL: 1, BLK: 1, TOV: 3, FGM: 10, FGA: 18, FG3M: 1, FG3A: 3, FTM: 4, FTA: 5, PLUS_MINUS: 5, ...extra });
const opp = (season, date, gameId, pts) => ({ PLAYER_ID: 2, PLAYER_NAME: 'Opp Guy', TEAM_ID: 20, TEAM_ABBREVIATION: 'LAL', GAME_ID: gameId, GAME_DATE: date, MATCHUP: 'LAL @ DEN', WL: 'L', MIN: 30, PTS: pts, REB: 1, AST: 1, STL: 0, BLK: 0, TOV: 0, FGM: 1, FGA: 1, FG3M: 0, FG3A: 0, FTM: 0, FTA: 0, PLUS_MINUS: -5 });

function logs() {
  const prev = [], cur = [];
  for (let i = 0; i < 30; i++) prev.push(row('2025-26', `2026-03-${String(i + 1).padStart(2, '0')}`, `P${i}`, 'DEN', 'LAL', true, 20));
  for (let i = 0; i < 6; i++) { const d = `2026-11-${String(i + 1).padStart(2, '0')}`; cur.push(row('2026-27', d, `C${i}`, 'DEN', 'LAL', true, 30)); cur.push(opp('2026-27', d, `C${i}`, i === 2 ? 5 : 25)); }
  return R.indexLogs({ '2025-26': prev, '2026-27': cur });
}

test('names match across accents, punctuation and suffixes', () => {
  assert.equal(R.normName('Nikola Jokić'), R.normName('Nikola Jokic'));
  assert.equal(R.normName("Jaren Jackson Jr."), R.normName('Jaren Jackson'));
  assert.equal(R.normName("De'Aaron Fox"), R.normName('De Aaron Fox'));
});

test('the prior weight matches season_blend.py', () => {
  assert.equal(R.priorWeight(0), 1); assert.equal(R.priorWeight(1), 0.45); assert.equal(R.priorWeight(5), 0.25); assert.equal(R.priorWeight(10), 0.15);
  assert.equal(R.priorWeight(40), 0.1); assert.equal(R.priorWeight(82), 0.05);
});

test('stats as of a day use only earlier games, top up with last season, and blend the season average', () => {
  const L = logs(), p = L.players.get(R.normName('Nikola Jokic'));
  const ps = R.playerStatsAsOf(p, '2026-11-05', '2026-27');
  assert.equal(ps.last10Games.length, 10);
  assert.deepEqual(ps.last10Games.slice(0, 4).map(g => g.pts), [30, 30, 30, 30], 'the four games before Nov 5, newest first');
  assert.equal(ps.last10Games[4].pts, 20, 'then last season');
  assert.ok(ps.last10Games.every(g => g.date < '2026-11-05'));
  const w = R.priorWeight(4);
  assert.equal(ps.seasonAvg.pts, Math.round(((1 - w) * 30 + w * 20) * 10) / 10);
  assert.equal(ps.seasonGames, 4 + Math.round(30 * w));
  assert.equal(ps.last10Games.find(g => g.date === '2026-11-03')._blowout, true, 'a 25-point margin is a blowout');
  assert.equal(R.playerStatsAsOf(p, '2026-03-02', '2026-27'), null, 'fewer than three earlier games');
});

test('books stored on a scan row turn back into the shape the assessment reads', () => {
  assert.deepEqual(R.booksFromScan([['dk', 20.5, -110, -110], ['fd', 21.5, 105, null], ['x', null, -110, -110]]), { dk: { Over: { point: 20.5, price: -110 }, Under: { point: 20.5, price: -110 } }, fd: { Over: { point: 21.5, price: 105 } } });
});

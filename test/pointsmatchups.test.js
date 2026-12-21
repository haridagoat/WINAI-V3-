// The Matchups ranking (lib/pointsmatchups.js): Pts+Reb+Ast and the role-size weight.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const pm = require('../lib/pointsmatchups');
const norm = require('../lib/gametrack').norm;

const team = (pts, reb, ast) => ({ gp: 25, G: { pts, reb, ast }, F: { pts, reb, ast }, C: { pts, reb, ast } });
const dvpData = { windows: { season: { 'Alpha Aces': team(50, 12, 13), 'Beta Bees': team(44, 10, 11), 'Gamma Goats': team(47, 15, 9), 'Delta Dogs': team(46, 11, 12) } } };
// newest first; every game the same so the trends are flat and only the role differs
const logs = (n, pts, reb, ast, min = 30) => Array.from({ length: n }, (_, i) => ({ date: `2026-12-${String(20 - i).padStart(2, '0')}`, min, pts, reb, ast }));
const build = (players, stat) => {
  const byName = new Map(players.map(p => [norm(p.name), p.logs]));
  const rosters = new Map([['Alpha Aces', players.filter(p => p.team === 'Alpha Aces').map(p => ({ name: p.name, position: 'G', status: 'Active' }))],
    ['Beta Bees', players.filter(p => p.team === 'Beta Bees').map(p => ({ name: p.name, position: 'G', status: 'Active' }))]]);
  return pm.buildPointsMatchups({ games: [['Alpha Aces', 'Beta Bees']], rosters, gameLogs: { byName }, dvpData, stat, today: '2026-12-21', limit: 10 });
};

test('Pts+Reb+Ast adds the three parts, in the game logs and in what each defense allows', () => {
  const t = pm.defenseTable(dvpData, 'pra');
  const alpha = t.G.teams.find(x => x.name === 'Alpha Aces');
  assert.equal(alpha.raw, 75, 'Alpha allows 50 + 12 + 13 to guards');
  const out = build([{ name: 'Al Ace', team: 'Beta Bees', logs: logs(12, 20, 6, 5) }], 'pra');
  const r = out.rows[0];
  assert.equal(out.stat, 'pra');
  assert.equal(r.scoring.season, 31); assert.equal(r.scoring.last5, 31);
  assert.deepEqual(r.split, { pts: 20, reb: 6, ast: 5 });
  assert.equal(r.zones, null, 'zone strength is for points only');
  assert.ok(pm.STATS.pra.minAvg === 15 && pm.STATS.pra.w.streak === 0, 'PRA: 15+ a game, no streak in the ranking (lab, Dec 21)');
});

test('with the same matchup and trends, the bigger role ranks higher, for every stat', () => {
  for (const stat of ['pts', 'reb', 'ast', 'pra']) {
    const out = build([
      { name: 'Small Role', team: 'Beta Bees', logs: logs(12, 9, 3.5, 2.5, 24) },
      { name: 'Big Star', team: 'Beta Bees', logs: logs(12, 27, 9, 7, 24) },
    ], stat);
    assert.equal(out.rows.length, 2, stat);
    assert.equal(out.rows[0].player, 'Big Star', `${stat}: the star should be first`);
    assert.ok(out.rows[0].score > out.rows[1].score, stat);
    assert.equal(out.rows[0].pct.role, 100); assert.equal(out.rows[1].pct.role, 0);
    assert.ok(pm.STATS[stat].w.role > 0, `${stat} has a role weight`);
  }
  assert.equal(pm.STATS.reb.w.role, 1, 'rebounds: full role weight (it cost nothing in the lab)');
  assert.equal(pm.STATS.pts.w.role, 0.5); assert.equal(pm.STATS.ast.w.role, 0.5);
});

test('the server route and the page both accept Pts+Reb+Ast', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /\['reb', 'ast', 'pra'\]\.includes\(req\.query\.stat\)/);
  assert.match(server, /pra: 'pra' \}\[stat\]/, 'lines come from the scan\'s pra prop');
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(html, /data-pms="pra"/);
  assert.match(html, /\['pts', 'reb', 'ast', 'pra'\]\.includes\(v\)/);
});

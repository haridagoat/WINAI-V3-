// The projection settings in lib/params.js (projection.*, nbaCall.scale): at their defaults nothing changes, they move NBA projections only, and WNBA
// projections stay the same whatever they are set to.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const params = require('../lib/params');
const { create } = require('../lib/projection');
const { extract } = require('./helpers/extract');

const FB = extract({ consts: ['LEAGUE_BASELINES_FALLBACK', 'LEAGUE_FOUR_FACTORS_FALLBACK'] });
const P = create({ getBiasTable: () => ({}), gameDateISO: g => (g && g.date) || null,
  getLeagueBaselines: lg => ({ ...FB.LEAGUE_BASELINES_FALLBACK[lg] }), getLeagueFourFactors: lg => ({ ...FB.LEAGUE_FOUR_FACTORS_FALLBACK[lg], rebPct: 0.5 }),
  injuryAbsenceCache: {}, loadDvp: () => null, loadNBAStats: () => null });

// A player whose last games run well above his season average, with volatile minutes and a hot streak, so every setting has something to move.
function player() {
  const games = Array.from({ length: 10 }, (_, i) => ({ date: `2026-11-${String(20 - i).padStart(2, '0')}`, min: i % 2 ? 24 : 36, pts: 28 - i, reb: 8, ast: 5, fg3m: 2, fga: 18, fta: 5, tov: 2, stl: 1, blk: 1 }));
  return { player: { position: 'F' }, averages: { pts: 24, reb: 8, ast: 5, min: 30, fg3m: 2, fga: 18, fta: 5, tov: 2, stl: 1, blk: 1 }, seasonAvg: { pts: 18, reb: 7, ast: 4, min: 30 },
    last10Games: games, last5Games: games.slice(0, 5), seasonGames: 20, form: 'HOT', minutesStability: 'VOLATILE', minutesTrend: 'STABLE', last5Avg: { pts: 26, min: 30 } };
}
const proj = league => P.buildProjection(player(), { league, h2hStats: null }, 'points')?.projection;
function withParams(over, fn) {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'winai-pp-')), 'p.json');
  fs.writeFileSync(f, JSON.stringify(over));
  try { params.load(f); return fn(); } finally { params.load(); fs.rmSync(path.dirname(f), { recursive: true, force: true }); }
}

test('the projection settings default to the values the code used before', () => {
  params.load();
  assert.deepEqual(params.get().projection, { shrinkK: 8, h2hPerGame: 0.12, h2hMaxWeight: 0.45, formNudge: 0.04, volatileMult: 0.97 });
  assert.equal(params.get().nbaCall.scale, 1);
});

test('changing them moves NBA projections and leaves WNBA projections exactly as they were', () => {
  params.load();
  const nba0 = proj('nba'), wnba0 = proj('wnba');
  assert.ok(nba0 > 0 && wnba0 > 0);
  withParams({ projection: { shrinkK: 50, formNudge: 0, volatileMult: 1 } }, () => {
    assert.notEqual(proj('nba'), nba0);
    assert.equal(proj('wnba'), wnba0);
  });
});

test('out-of-range settings fall back to the defaults, not trusted', () => {
  withParams({ projection: { shrinkK: 9999 }, nbaCall: { scale: 0.1 } }, () => {
    assert.equal(params.get().projection.shrinkK, 8);
    assert.equal(params.get().nbaCall.scale, 1);
  });
});

test('server: the call scale applies to NBA paths only', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /const s = league === 'nba' \? Number\(modelParams\.get\(\)\.nbaCall\?\.scale\) : 1;/);
  const wnbaRoute = src.slice(src.indexOf("app.get('/api/wnba/prop-context'"), src.indexOf("app.get('/api/prop-context'"));
  assert.match(wnbaRoute, /buildLiveMarket\(mathProjection, propLines, propType \|\| 'points'\);/, 'the WNBA analyzer names no league, so it gets scale 1');
});

#!/usr/bin/env node
// Walk-forward replay backtest. Re-projects every graded NBA scan prop as of the morning of its game (lib/replay.js rebuilds the player's log
// from league game logs, games before that day only), runs the live pick assessment from server.js on the real books stored with the prop,
// and grades the result against the real stat. A model change is judged by running it through here next to the current model, on the same rows.
//
//   python3 scripts/backtest/fetch_replay_logs.py            (once: lab_data/replay_players_<season>.json)
//   node scripts/backtest/replay.js --db /path/to/winai.db [--variants] [--json out.json]
//
// The database is copied to a temp folder and the copy is read. The bias table and calibration are the ones stored in that database (the
// latest fit, so they have seen these rows: the same for every variant, so comparisons stay fair, but absolute numbers are in-sample).
const fs = require('fs'), os = require('os'), path = require('path');
const { DatabaseSync } = require('node:sqlite');
const replay = require('../../lib/replay');
const baseline = require('../../lib/baseline');
const market = require('../../lib/market');
const params = require('../../lib/params');
const calibration = require('../../lib/calibration');
const { create } = require('../../lib/projection');
const { extract } = require('../../test/helpers/extract');

const ROOT = path.join(__dirname, '..', '..');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };

function loadDb(dbPath) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'winai-replay-')), copy = path.join(tmp, 'winai.db');
  fs.copyFileSync(dbPath, copy);
  try {
    const db = new DatabaseSync(copy);
    const scanRows = db.prepare("SELECT date, player, prop_type, data, actual FROM scan_props WHERE league = 'nba' AND actual IS NOT NULL").all().map(r => ({ ...r, data: JSON.parse(r.data) }));
    const bias = (() => { try { return JSON.parse(db.prepare("SELECT value FROM meta WHERE key = 'bias:model'").get().value).table || {}; } catch (_) { return {}; } })();
    const cal = (() => { try { return JSON.parse(db.prepare('SELECT model FROM calibration ORDER BY id DESC LIMIT 1').get().model); } catch (_) { return null; } })();
    db.close();
    return { scanRows, bias, cal };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

function loadLogs() {
  const dir = path.join(ROOT, 'lab_data'), bySeason = {};
  for (const f of fs.readdirSync(dir)) { const m = f.match(/^replay_players_(\d{4}-\d{2})\.json$/); if (m) bySeason[m[1]] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
  const seasons = Object.keys(bySeason).sort();
  if (!seasons.length) throw new Error('No lab_data/replay_players_*.json. Run: python3 scripts/backtest/fetch_replay_logs.py');
  return { logs: replay.indexLogs(bySeason), currentSeason: seasons[seasons.length - 1] };
}

// The pick assessment exactly as server.js has it, with this database's calibration.
function makeAssess(cal, P) {
  return extract({
    functions: ['americanToDecimal', 'calcKellyStake', 'assessProp', 'buildRealEdge'], consts: ['pct1', 'round3'],
    globals: { market, modelParams: params, calibrationModel: cal, calibrate: p => calibration.apply(cal, p), calcOverUnderProbability: P.calcOverUnderProbability, calcEdgeScore: P.calcEdgeScore },
  });
}

// One pass over the rows. `variant` may change the projection (projection: fn(proj, ctx) -> proj), the parameters (paramsFile), or add a rule
// applied after the assessment (after: fn(row) -> row). Returns the graded rows.
function run({ data, logs, currentSeason, variant = {} }) {
  params.load(variant.paramsFile || undefined);
  const FB = extract({ consts: ['LEAGUE_BASELINES_FALLBACK', 'LEAGUE_FOUR_FACTORS_FALLBACK'] });   // no stat files as of past days: league averages, as the server uses when they are missing
  const P = create({ getBiasTable: () => data.bias, gameDateISO: g => (g && g.date) || null,
    getLeagueBaselines: () => ({ ...FB.LEAGUE_BASELINES_FALLBACK.nba }), getLeagueFourFactors: () => ({ ...FB.LEAGUE_FOUR_FACTORS_FALLBACK.nba, rebPct: 0.5 }),
    injuryAbsenceCache: new Proxy({}, { get: () => undefined }), loadDvp: () => null, loadNBAStats: () => null });
  const S = makeAssess(data.cal, P);
  const out = [], skipped = {};
  const skip = why => { skipped[why] = (skipped[why] || 0) + 1; };
  for (const r of data.scanRows) {
    const d = r.data || {}, books = replay.booksFromScan(d.books);
    if (!Object.keys(books).length) { skip('no books stored'); continue; }
    const pl = logs.players.get(replay.normName(r.player));
    if (!pl) { skip('player not in nba.com logs'); continue; }
    const game = replay.gameOn(pl, r.date);
    if (!game) { skip('no game that day in nba.com logs'); continue; }
    if (replay.statOf(game, r.prop_type) !== Number(r.actual)) { skip('stored stat differs from nba.com'); continue; }
    const ps = replay.playerStatsAsOf(pl, r.date, currentSeason);
    if (!ps) { skip('fewer than 3 earlier games'); continue; }
    const ctx = { league: 'nba', h2hStats: variant.h2h ? replay.h2hAsOf(pl, r.date, game.oppAbbr) : null, gameContext: null, playerRoster: null, nbaPlayerStats: [], playerPlaytypes: {}, oppDefPlaytypes: {}, dataAvailable: {} };
    let proj = P.buildProjection(ps, ctx, r.prop_type);
    if (!proj) { skip('no projection'); continue; }
    if (variant.projection) proj = variant.projection(proj, { ps, ctx, propType: r.prop_type, P });
    const a = S.assessProp({ propType: r.prop_type, rawProjection: proj.projection, sd: proj.stdDev, books });
    if (!a || !a.best) { skip('no assessment'); continue; }
    const call = a.best, actual = Number(r.actual);
    let row = {
      date: r.date, player: r.player, propType: r.prop_type, actual, gameKey: `${r.date}|${[game.team, game.oppAbbr].sort().join('-')}`, consensus: market.consensusLineOf(books), proj: proj.projection, sd: proj.stdDev,
      storedProj: typeof d.modelProjection === 'number' ? d.modelProjection : null, reliability: proj.confidence, reliabilityBreakdown: proj.confidenceBreakdown,
      side: call.side, line: call.line, price: call.price, prob: call.prob, modelProb: call.modelProb, marketProb: call.marketProb, ev: call.ev, lean: a.lean,
      ps, rawProjection: proj, books,
    };
    if (variant.after) row = variant.after(row, { S, P });
    if (!row || !row.side) { skip('variant made no call'); continue; }
    row.result = baseline.gradeSide(row.side, row.line, actual);
    if (row.result) out.push(row);
  }
  params.load();
  return { rows: out, skipped, S };
}

// The numbers a variant is judged on.
const mean = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const r3 = x => (x == null ? null : Math.round(x * 1000) / 1000);
function score(rows, { confidenceOf = r => r.confidence ?? null } = {}) {
  const s = baseline.summarize(rows);
  const byProp = {};
  for (const t of [...new Set(rows.map(r => r.propType))].sort()) {
    const sub = rows.filter(r => r.propType === t);
    byProp[t] = { ...baseline.summarize(sub), maeModel: r3(mean(sub.map(r => Math.abs(r.actual - r.proj)))), maeLine: r3(mean(sub.filter(r => r.consensus != null).map(r => Math.abs(r.actual - r.consensus)))) };
  }
  const bySide = { over: baseline.summarize(rows.filter(r => r.side === 'over')), under: baseline.summarize(rows.filter(r => r.side === 'under')) };
  const dec = rows.filter(r => r.result !== 'PUSH' && r.prob != null);
  return {
    ...s, byProp, bySide,
    brier: dec.length ? r3(mean(dec.map(r => (r.prob - (r.result === 'WIN' ? 1 : 0)) ** 2))) : null,
    confidence: baseline.bucketize(rows.map(r => ({ ...r, confidence: confidenceOf(r) })), r => r.confidence, baseline.CONF_BUCKETS),
  };
}
const HALVES = [['2026-11-04', '2026-11-13'], ['2026-11-14', '2026-11-21'], ['2026-11-22', '2099-12-31']];
const byHalf = (rows, f = score) => HALVES.map(([lo, hi]) => ({ from: lo, to: hi, ...f(rows.filter(r => r.date >= lo && r.date <= hi)) }));

module.exports = { loadDb, loadLogs, run, score, byHalf, HALVES };

if (require.main === module) {
  const dbPath = arg('--db');
  if (!dbPath || !fs.existsSync(dbPath)) { console.error('Usage: node scripts/backtest/replay.js --db /path/to/winai.db [--json out.json]'); process.exit(1); }
  const data = loadDb(dbPath), { logs, currentSeason } = loadLogs();
  const base = run({ data, logs, currentSeason });
  const rows = base.rows;
  const withStored = rows.filter(r => r.storedProj != null);
  const fidelity = {
    rows: withStored.length,
    meanAbsGapToStored: r3(mean(withStored.map(r => Math.abs(r.proj - r.storedProj)))),
    within1: r3(mean(withStored.map(r => (Math.abs(r.proj - r.storedProj) <= 1 ? 1 : 0)))),
    storedMae: r3(mean(withStored.map(r => Math.abs(r.actual - r.storedProj)))), replayMae: r3(mean(withStored.map(r => Math.abs(r.actual - r.proj)))),
  };
  const report = { db: path.basename(dbPath), currentSeason, scanRows: data.scanRows.length, skipped: base.skipped, fidelity, overall: score(rows), halves: byHalf(rows) };
  if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify(report, (k, v) => (k === 'ps' || k === 'rawProjection' || k === 'books' ? undefined : v), 2));
  console.log(JSON.stringify({ ...report, overall: { ...report.overall, confidence: undefined }, halves: report.halves.map(h => ({ from: h.from, n: h.decided, hit: h.hitRate, roiPrice: h.roiAtPrice, roi110: h.roiPickem })) }, null, 1));
}

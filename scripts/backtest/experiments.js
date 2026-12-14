#!/usr/bin/env node
// Phase 4a experiments on the replay (scripts/backtest/replay.js). Each experiment scores the current model and its candidates on the SAME rows,
// split into the fit half (2026-11-04..13), the check half (11-14..21) and, when the database has them, the unseen days from 11-22 on.
// A candidate's settings are picked on the fit half only. Results go to MODEL.md by hand, with the sample sizes printed here.
//
//   node scripts/backtest/experiments.js --db /path/to/winai.db [--only play,confidence,overlean,factors] [--json out.json]
const fs = require('fs'), os = require('os'), path = require('path');
const R = require('./replay');
const baseline = require('../../lib/baseline');
const signalsLib = require('../../public/signals');
const play = require('../../lib/play');

const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const HALF = R.HALVES;
const inHalf = (r, i) => r.date >= HALF[i][0] && r.date <= HALF[i][1];
const r1 = x => (x == null ? null : Math.round(x * 10) / 10);
const r3 = x => (x == null ? null : Math.round(x * 1000) / 1000);
const mean = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const dayBefore = d => new Date(Date.parse(d + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);

// Signals, factors and risk flags for a replayed row, from what the replay knows (no opponent ranks, no spread or total, no injuries).
function enrich(row) {
  const ps = row.ps, pt = row.propType, val = g => signalsLib.statValue(g, pt);
  const edge = row.proj - row.line;
  const isB2B = !!(ps.last10Games[0] && ps.last10Games[0].date === dayBefore(row.date));
  const sig = signalsLib.collectSignals({
    propType: pt, line: row.line, projection: row.proj, edge, league: 'nba', totalTeams: 30,
    vals10: ps.last10Games.map(val), vals5: ps.last5Games.map(val), season: signalsLib.propAvg(ps.seasonAvg, pt), h2h: null, ranks: {},
    projectedMinutes: row.rawProjection.projectedMinutes, baselineMinutes: row.rawProjection.baselineMinutes, usage: null, spread: null, total: null,
    isB2B, form: ps.form, propLines: { softestLine: row.line, softestBook: 'best', consensusLine: row.consensus, bookCount: Object.keys(row.books).length },
    ev: row.ev, cb: row.reliabilityBreakdown,
  });
  const factors = play.factorsFrom({ facts: sig.facts, drivers: row.rawProjection.drivers });
  const riskFlags = play.riskFlagsFrom({ facts: sig.facts, side: row.side, bookCount: Object.keys(row.books).length, minutesStability: ps.minutesStability });
  return { ...row, sig, factors, riskFlags, isB2B, edge };
}

const brief = s => ({ n: s.decided, hit: s.hitRate, roiPrice: s.roiAtPrice, roi110: s.roiPickem, trust: s.trust });
const halves = rows => [0, 1, 2].map(i => brief(baseline.summarize(rows.filter(r => inHalf(r, i)))));
function line(name, rows) {
  const all = brief(baseline.summarize(rows)), h = halves(rows);
  return { name, all, fit: h[0], check: h[1], unseen: h[2] };
}
function print(title, list) {
  console.log(`\n== ${title}`);
  console.log('candidate'.padEnd(46), '| all n  hit   roi@price roi@-110 | fit n  hit  roi@price | check n hit  roi@price | unseen n hit roi@price');
  for (const x of list) {
    const f = s => `${String(s.n).padStart(5)} ${String(s.hit ?? '-').padStart(5)} ${String(s.roiPrice ?? '-').padStart(7)}`;
    console.log(x.name.padEnd(46), '|', f(x.all), String(x.all.roi110 ?? '-').padStart(7), '|', f(x.fit), '|', f(x.check), '|', f(x.unseen));
  }
}

// ── item 3: PLAY rule ──
function expPlay(rows) {
  const out = [line('current: every scanned prop (the call)', rows)];
  out.push(line('current: Track log (top 3 per game by EV)', topPerGame(rows)));
  out.push(line('current: pick bar only (EV >= 3%)', rows.filter(r => r.ev >= 0.03)));
  for (const minEv of [-0.1, -0.06, -0.04, -0.02, 0, 0.03]) for (const maxHighRisk of [0, 99]) {
    const rule = { minStrong: 2, strongWeight: 0.5, minEv, maxHighRisk };
    const sel = rows.filter(r => play.decidePlay({ side: r.side, factors: r.factors, riskFlags: r.riskFlags, ev: r.ev }, rule).play);
    out.push({ ...line(`PLAY 2 strong, EV>=${minEv}${maxHighRisk ? ', risks ignored' : ', no high risk'}`, sel), rule });
  }
  return out;
}
// The Track log takes the top 3 props per game by EV. The replay has no game id, so a game is the team's game that day.
function topPerGame(rows) {
  const by = new Map();
  for (const r of rows) { if (!by.has(r.gameKey)) by.set(r.gameKey, []); by.get(r.gameKey).push(r); }
  const out = [];
  for (const list of by.values()) {
    list.sort((a, b) => b.ev - a.ev || b.reliability - a.reliability);
    const seen = new Set();
    for (const r of list) { if (seen.has(r.player)) continue; seen.add(r.player); out.push(r); if (seen.size >= 3) break; }
  }
  return out;
}

module.exports = { enrich, line, print, halves, topPerGame, inHalf };

if (require.main === module) {
  const dbPath = arg('--db');
  if (!dbPath) { console.error('Usage: node scripts/backtest/experiments.js --db /path/to/winai.db [--only play,...]'); process.exit(1); }
  const only = (arg('--only') || 'play').split(',');
  const data = R.loadDb(dbPath), { logs, currentSeason } = R.loadLogs();
  const base = R.run({ data, logs, currentSeason });
  const rows = base.rows.map(enrich);
  console.log(`replayed ${rows.length} graded props (skipped ${JSON.stringify(base.skipped)}); fit ${rows.filter(r => inHalf(r, 0)).length}, check ${rows.filter(r => inHalf(r, 1)).length}, unseen ${rows.filter(r => inHalf(r, 2)).length}`);
  const results = {};
  if (only.includes('play')) { results.play = expPlay(rows); print('PLAY rule (item 3)', results.play); }
  if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify(results, null, 2));
}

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


// ── item 5: confidence 0-100 ──
const logit = p => Math.log(p / (1 - p)), sigm = z => 1 / (1 + Math.exp(-z));
const clampP = p => Math.min(0.98, Math.max(0.02, p));
const yOf = r => (r.result === 'WIN' ? 1 : 0);
function fitLogistic(rows, feats, { iters = 4000, lr = 0.05, l2 = 0.01 } = {}) {
  const X = rows.map(feats), Y = rows.map(yOf), k = X[0].length;
  let w = new Array(k + 1).fill(0);
  for (let it = 0; it < iters; it++) {
    const g = new Array(k + 1).fill(0);
    for (let i = 0; i < X.length; i++) { const z = w[0] + X[i].reduce((s, x, j) => s + x * w[j + 1], 0), e = sigm(z) - Y[i]; g[0] += e; X[i].forEach((x, j) => { g[j + 1] += e * x; }); }
    w = w.map((wj, j) => wj - lr * (g[j] / X.length + (j ? l2 * wj : 0)));
  }
  return r => sigm(w[0] + feats(r).reduce((s, x, j) => s + x * w[j + 1], 0));
}
function confReport(name, rows, pOf) {
  const dec = rows.filter(r => r.result !== 'PUSH');
  const brierOf = list => (list.length ? r3(mean(list.map(r => (pOf(r) - yOf(r)) ** 2))) : null);
  const buckets = list => baseline.bucketize(list.map(r => ({ ...r, confidence: 100 * pOf(r) })), r => r.confidence, baseline.CONF_BUCKETS).filter(b => b.decided).map(b => `${b.bucket}:${b.decided}/${b.hitRate}%`).join('  ');
  const check = dec.filter(r => inHalf(r, 1)), fit = dec.filter(r => inHalf(r, 0));
  const hits = baseline.bucketize(check.map(r => ({ ...r, confidence: 100 * pOf(r) })), r => r.confidence, baseline.CONF_BUCKETS).filter(b => b.decided >= 30).map(b => b.hitRate);
  return { name, brierFit: brierOf(fit), brierCheck: brierOf(check), monotonicCheck: hits.every((h, i) => !i || h >= hits[i - 1]), bucketsCheck: buckets(check), bucketsFit: buckets(fit) };
}
function expConfidence(rows) {
  const fit = rows.filter(r => inHalf(r, 0) && r.result !== 'PUSH');
  const rel = r => clampP(r.reliability / 100);
  const stated = r => clampP(r.prob);
  const feats = r => { const a = r.sig.agreement || {}; return [logit(clampP(r.prob)), (a.forW || 0) - (a.againstW || 0), (r.reliability - 60) / 20]; };
  const lg = fitLogistic(fit, feats);
  const lgStatedOnly = fitLogistic(fit, r => [logit(clampP(r.prob))]);
  return [
    confReport('current: reliability score (25-97) read as a chance', rows, rel),
    confReport('v3a: the stated chance (market-blended), x100', rows, stated),
    confReport('v3b: stated chance recalibrated on the fit half', rows, lgStatedOnly),
    confReport('v3c: stated chance + signal agreement + reliability', rows, lg),
  ];
}
function expTop3(rows, confOf) {
  const pickTop = (list, score) => { const by = new Map(); for (const r of list) { if (!by.has(r.date)) by.set(r.date, []); by.get(r.date).push(r); } const out = []; for (const l of by.values()) { l.sort((a, b) => score(b) - score(a)); const seen = new Set(); for (const r of l) { if (seen.has(r.player)) continue; seen.add(r.player); out.push(r); if (seen.size >= 3) break; } } return out; };
  const isPlay = r => play.decidePlay({ side: r.side, factors: r.factors, riskFlags: r.riskFlags, ev: r.ev }, require('../../lib/params').get().play).play;
  return [
    line('Top 3 by the current reliability score', pickTop(rows, r => r.reliability)),
    line('Top 3 by confidence v3', pickTop(rows, confOf)),
    line('Top 3 by confidence v3 among PLAYs (fill with v3)', pickTop(rows, r => confOf(r) + (isPlay(r) ? 10 : 0))),
  ];
}
module.exports.fitLogistic = fitLogistic;

// ── item 6: over-lean correction ──
// Re-call each prop with a changed rule; the chance, price and EV come from the live assessProp on the same books.
function recall(S, r, { mult = 1, overMinRel = 0, toUnder = false } = {}) {
  const a = S.assessProp({ propType: r.propType, rawProjection: r.proj * mult, sd: r.sd, books: r.books });
  if (!a || !a.best) return null;
  let pick = a.best;
  if (a.lean === 'over' && overMinRel > 0 && r.consensus != null && (r.proj * mult - r.consensus) < overMinRel * r.consensus) pick = (toUnder ? a.under : a.value) || a.best;   // too small an over lean: the under, or the better price
  const result = baseline.gradeSide(pick.side, pick.line, r.actual);
  return result ? { ...r, side: pick.side, line: pick.line, price: pick.price, prob: pick.prob, ev: pick.ev, result } : null;
}
function expOverLean(rows, S) {
  const out = [line('current: projection side', rows)];
  const fitScore = [];
  const forced = (name, choose) => { const sel = rows.map(r => { const a = S.assessProp({ propType: r.propType, rawProjection: r.proj, sd: r.sd, books: r.books }); const p = a && choose(a); const res = p && baseline.gradeSide(p.side, p.line, r.actual); return res ? { ...r, side: p.side, line: p.line, price: p.price, ev: p.ev, prob: p.prob, result: res } : null; }).filter(Boolean); out.push(line(name, sel)); };
  forced('reference: always the under', a => a.under);
  forced('reference: always the better price', a => a.value);
  for (const t of [0.05, 0.1, 0.15, 0.2, 0.25]) { const sel = rows.map(r => recall(S, r, { overMinRel: t, toUnder: true })).filter(Boolean); const L = line(`projection kept; over needs >= ${t * 100}% above line, else the under`, sel); L.overShare = r3(sel.filter(r => r.side === 'over').length / sel.length); out.push({ ...L, mult: 1, overMinRel: t, toUnder: true }); }
  for (const mult of [1, 0.98, 0.96, 0.94, 0.92, 0.9, 0.88, 0.85]) for (const overMinRel of [0, 0.03, 0.06, 0.1]) {
    if (mult === 1 && overMinRel === 0) continue;
    const sel = rows.map(r => recall(S, r, { mult, overMinRel })).filter(Boolean);
    const L = line(`scale x${mult}, over needs >= ${overMinRel * 100}% above line`, sel);
    L.overShare = r3(sel.filter(r => r.side === 'over').length / sel.length);
    out.push({ ...L, mult, overMinRel });
  }
  return out;
}
module.exports.expOverLean = expOverLean;

// ── item 10: projection factors the replay can test ──
function expFactors(data, logs, currentSeason) {
  const base = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'model_params.json'), 'utf8'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'winai-exp-'));
  const paramsFile = (name, over) => { const f = path.join(tmp, name.replace(/\W+/g, '_') + '.json'); fs.writeFileSync(f, JSON.stringify({ ...base, projection: { ...(base.projection || {}), ...over } })); return f; };
  const P = require('../../lib/params');
  const variants = [
    ['current (no H2H, as the slate scan)', {}],
    ['shrink k 4 (trust recent games more)', { paramsFile: paramsFile('k4', { shrinkK: 4 }) }],
    ['shrink k 15', { paramsFile: paramsFile('k15', { shrinkK: 15 }) }],
    ['shrink k 30 (lean on the season)', { paramsFile: paramsFile('k30', { shrinkK: 30 }) }],
    ['shrink k 20', { paramsFile: paramsFile('k20', { shrinkK: 20 }) }],
    ['shrink k 50', { paramsFile: paramsFile('k50', { shrinkK: 50 }) }],
    ['no HOT/COLD nudge', { paramsFile: paramsFile('form0', { formNudge: 0 }) }],
    ['no VOLATILE 0.97', { paramsFile: paramsFile('vol1', { volatileMult: 1 }) }],
    ['H2H on, current weight (up to 45%)', { h2h: true }],
    ['H2H on, up to 25%', { h2h: true, paramsFile: paramsFile('h25', { h2hMaxWeight: 0.25, h2hPerGame: 0.08 }) }],
    ['H2H on, up to 10%', { h2h: true, paramsFile: paramsFile('h10', { h2hMaxWeight: 0.1, h2hPerGame: 0.04 }) }],
  ];
  const out = [];
  try {
    for (const [name, v] of variants) {
      const rows = R.run({ data, logs, currentSeason, variant: v }).rows.map(enrich);
      const maeBy = i => { const l = rows.filter(r => inHalf(r, i)); return l.length ? r3(mean(l.map(r => Math.abs(r.actual - r.proj)))) : null; };
      const rel = l => (l.length ? r3(mean(l.map(r => Math.abs(r.actual - r.proj) / Math.max(1, r.consensus)))) : null);
      const plays = rows.filter(r => play.decidePlay({ side: r.side, factors: r.factors, riskFlags: r.riskFlags, ev: r.ev }, P.get().play).play);
      out.push({ ...line(name, rows), maeFit: maeBy(0), maeCheck: maeBy(1), relMaeAll: rel(rows), plays: line('plays', plays) });
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); P.load(); }
  return out;
}
module.exports.expFactors = expFactors;

module.exports = Object.assign(module.exports, { enrich, line, print, halves, topPerGame, inHalf, expConfidence, expTop3 });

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
  if (only.includes('confidence')) {
    results.confidence = expConfidence(rows);
    console.log('\n== Confidence 0-100 (item 5): Brier (lower is better) and hit rate by bucket, fit half and check half');
    for (const c of results.confidence) console.log(`${c.name}\n   Brier fit ${c.brierFit} check ${c.brierCheck}  monotonic on check: ${c.monotonicCheck}\n   fit   ${c.bucketsFit}\n   check ${c.bucketsCheck}`);
    results.top3 = expTop3(rows, r => r.prob);
    print('Top 3 Most Confident (item 5)', results.top3);
  }
  if (only.includes('overlean')) { results.overlean = expOverLean(rows, base.S); print('Over-lean correction (item 6); share of overs after each', results.overlean.map(x => ({ ...x, name: x.name + (x.overShare != null ? ` [over ${Math.round(x.overShare * 100)}%]` : '') }))); }
  if (only.includes('factors')) {
    results.factors = expFactors(data, logs, currentSeason);
    print('Projection factors (item 10): every call', results.factors);
    console.log('\n   miss per prop (MAE, lower is better) fit / check, relative miss, and the PLAY record under each:');
    for (const x of results.factors) console.log(`   ${x.name.padEnd(42)} MAE ${x.maeFit} / ${x.maeCheck}  rel ${x.relMaeAll} | PLAY n ${x.plays.all.n} hit ${x.plays.all.hit} roi@price ${x.plays.all.roiPrice} (fit ${x.plays.fit.roiPrice} on ${x.plays.fit.n}, check ${x.plays.check.roiPrice} on ${x.plays.check.n})`);
  }
  if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify(results, null, 2));
}

// Baseline backtest: grades the picks the app actually showed, against the real sportsbook lines it stored at the time and the real stat
// after the game. Pure functions, no I/O: scripts/backtest/baseline.js reads a copy of the database and hands the rows in.
//
// It never re-projects anything and never grades against the model's own number: a row counts only if it has a real posted line and a real
// final stat. Three samples, kept apart because they answer different questions:
//   scan    every prop the slate scan priced (scan_props), graded on the side and line the app called
//   picks   the scan props whose called side cleared the app's own pick bar (EV >= market.minEv, 3%)
//   logged  the system picks written to the Track tab (picks table, source 'auto': the top three per game), graded from the stat and line
// "PLAY" does not exist in the code (see AUDIT.md); the "picks" and "logged" samples are what the app treats as its plays today.

const MIN_CLAIM = 300;        // graded props before any accuracy claim
const MIN_INDICATIVE = 100;   // a slice below this is too small to read anything into
const PICKEM_PRICE = -110;    // standard pick'em pricing: risk 1.10 to win 1.00
const BREAK_EVEN_PICKEM = 110 / 210;

const CONF_BUCKETS = [[0, 50, 'under 50'], [50, 60, '50-60'], [60, 70, '60-70'], [70, 80, '70-80'], [80, 101, '80+']];
const PROB_BUCKETS = [[0, 0.5, 'under 50%'], [0.5, 0.55, '50-55%'], [0.55, 0.6, '55-60%'], [0.6, 0.7, '60-70%'], [0.7, 1.0001, '70%+']];

const isNum = v => typeof v === 'number' && isFinite(v);
const r1 = x => (isNum(x) ? Math.round(x * 10) / 10 : null);
const r3 = x => (isNum(x) ? Math.round(x * 1000) / 1000 : null);

function profitPerUnit(price) {
  const p = Number(price);
  if (!isFinite(p) || p === 0 || Math.abs(p) < 100) return null;
  return p > 0 ? p / 100 : 100 / -p;
}

// WIN, LOSS or PUSH for a side against a line, from the real stat. null when anything is missing.
function gradeSide(side, line, actual) {
  const s = String(side || '').toLowerCase();
  if (!(s === 'over' || s === 'under') || !isNum(line) || !isNum(actual)) return null;
  if (actual === line) return 'PUSH';
  return (s === 'over') === (actual > line) ? 'WIN' : 'LOSS';
}

// Wilson 95% interval for a hit rate, in percent.
function wilson(wins, n, z = 1.96) {
  if (!n) return null;
  const p = wins / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [r1((c - m) / d * 100), r1((c + m) / d * 100)];
}

function trustOf(decided) {
  return decided >= MIN_CLAIM ? 'enough' : decided >= MIN_INDICATIVE ? 'indicative only' : 'too small to trust';
}

// Hit rate, ROI at -110 and at the price the app recorded, for a list of graded rows { result, price }.
function summarize(rows) {
  const wins = rows.filter(r => r.result === 'WIN').length, losses = rows.filter(r => r.result === 'LOSS').length, pushes = rows.filter(r => r.result === 'PUSH').length;
  const decided = wins + losses;
  const pickemWin = profitPerUnit(PICKEM_PRICE);
  let priced = 0, priceProfit = 0;
  for (const r of rows) {
    if (r.result !== 'WIN' && r.result !== 'LOSS') continue;
    const u = profitPerUnit(r.price);
    if (u == null) continue;
    priced++; priceProfit += r.result === 'WIN' ? u : -1;
  }
  return {
    n: rows.length, wins, losses, pushes, decided,
    hitRate: decided ? r1(wins / decided * 100) : null,
    ci95: wilson(wins, decided),
    roiPickem: decided ? r1((wins * pickemWin - losses) / decided * 100) : null,
    roiAtPrice: priced ? r1(priceProfit / priced * 100) : null, pricedN: priced,
    trust: trustOf(decided),
  };
}

function bucketize(rows, valueOf, buckets) {
  return buckets.map(([lo, hi, label]) => {
    const inB = rows.filter(r => { const v = valueOf(r); return isNum(v) && v >= lo && v < hi; });
    const s = summarize(inB);
    const vals = inB.filter(r => r.result === 'WIN' || r.result === 'LOSS').map(valueOf);
    return { bucket: label, ...s, meanValue: vals.length ? r3(vals.reduce((a, b) => a + b, 0) / vals.length) : null };
  });
}

// Brier score of a stated chance against WIN/LOSS (pushes left out).
function brier(rows, probOf) {
  const d = rows.filter(r => (r.result === 'WIN' || r.result === 'LOSS') && isNum(probOf(r)));
  if (!d.length) return null;
  return { n: d.length, brier: r3(d.reduce((t, r) => t + (probOf(r) - (r.result === 'WIN' ? 1 : 0)) ** 2, 0) / d.length) };
}

// One scan_props row (data already parsed) to a graded row, or a reason it cannot be graded.
// From 2026-11-17 the row stores `call` (the projection's side). Before that the app's direction WAS the better-price side, stored as `best`.
function scanRowToGraded(row) {
  const d = row.data || {};
  const actual = row.actual == null ? null : Number(row.actual);
  if (!isNum(actual)) return { skip: row.grade_note ? `not graded: ${row.grade_note}` : 'not graded yet' };
  const pick = d.call || d.best || null;
  const era = d.call ? 'projection side (from 2026-11-17)' : 'better-price side (before 2026-11-17)';
  let side = pick && pick.side, line = pick && pick.line, price = pick ? pick.price : null, prob = pick ? pick.prob : null, ev = pick ? pick.ev : null;
  if (!side && d.direction && isNum(d.evalLine)) { side = String(d.direction).toLowerCase(); line = d.evalLine; price = null; prob = null; ev = null; }
  if (!side || !isNum(line)) return { skip: 'no line stored' };
  const result = gradeSide(side, line, actual);
  if (!result) return { skip: 'could not grade' };
  return {
    sample: 'scan', date: row.date, player: row.player, propType: row.prop_type, side, line, actual, result, price,
    prob: isNum(prob) ? prob : null, ev: isNum(ev) ? ev : null, confidence: isNum(d.confidence) ? d.confidence : null, era,
    modelProjection: isNum(d.modelProjection) ? d.modelProjection : null, consensusLine: isNum(d.evalLine) ? d.evalLine : null,
  };
}

// One picks-table entry (source 'auto') to a graded row. The stored result is re-derived from the stat and line, and a mismatch is reported.
function pickToGraded(e) {
  if (e.superseded) return { skip: 'superseded by a later pick' };
  if (e.result === 'NO_BET') return { skip: 'no bet' };
  const side = /OVER/i.test(e.verdict || '') ? 'over' : /UNDER/i.test(e.verdict || '') ? 'under' : null;
  const line = Number(e.line), actual = e.actualStat == null ? null : Number(e.actualStat);
  if (!side || !isNum(line)) return { skip: 'no side or line' };
  if (!isNum(actual)) return { skip: e.result ? 'result without a stat' : 'not graded yet' };
  const result = gradeSide(side, line, actual);
  return {
    sample: 'logged', date: e.date, player: e.player, propType: e.propType, side, line, actual, result, storedResult: e.result || null,
    price: e.price ?? null, prob: isNum(e.finalProb) ? e.finalProb / 100 : null, modelProb: isNum(e.modelProb) ? e.modelProb / 100 : null,
    ev: isNum(e.ev) ? e.ev : null, confidence: e.confVersion === 2 && isNum(e.confidence) ? e.confidence : null, confVersion: e.confVersion ?? null,
    confidenceV3: e.confVersion === 3 && isNum(e.confidence) ? e.confidence : null, play: e.play ?? null,
    era: e.sideRule === 'projection' ? 'projection side (from 2026-11-17)' : 'better-price side (before 2026-11-17)',
  };
}

const countBy = (list, key) => list.reduce((m, x) => { const k = key(x); m[k] = (m[k] || 0) + 1; return m; }, {});

function report(graded) {
  const by = (key) => { const m = {}; for (const r of graded) { const k = key(r); if (k == null) continue; (m[k] = m[k] || []).push(r); } return Object.fromEntries(Object.entries(m).sort().map(([k, v]) => [k, summarize(v)])); };
  return {
    overall: summarize(graded),
    byMarket: by(r => r.propType),
    bySide: by(r => r.side),
    byEra: by(r => r.era),
    confidence: bucketize(graded, r => r.confidence, CONF_BUCKETS),
    confidenceV3: bucketize(graded, r => r.confidenceV3, CONF_BUCKETS),      // NBA picks logged from confidence v3 on (a 0-100 chance); kept apart from the old score
    byPlay: by(r => (r.play === true ? 'PLAY' : r.play === false ? 'lean' : null)),
    probability: { buckets: bucketize(graded, r => r.prob, PROB_BUCKETS), brier: brier(graded, r => r.prob) },
    dateRange: graded.length ? [graded.map(r => r.date).sort()[0], graded.map(r => r.date).sort().slice(-1)[0]] : null,
  };
}

// The whole baseline from the raw rows. minEv is the app's pick bar (model_params.json market.minEv).
function buildBaseline({ scanRows = [], pickEntries = [], top3History = [], minEv = 0.03 }) {
  const scanAll = scanRows.map(scanRowToGraded), scan = scanAll.filter(r => !r.skip);
  const picks = scan.filter(r => isNum(r.ev) && r.ev >= minEv);
  const logAll = pickEntries.map(pickToGraded), logged = logAll.filter(r => !r.skip);
  // Top 3 most confident (frozen each day): graded from the scan row of the same day, player and prop.
  const scanKey = new Map(scan.map(r => [`${r.date}|${r.player}|${r.propType}`, r]));
  const top3 = [];
  for (const h of top3History || []) {
    if (h.league && h.league !== 'nba') continue;
    for (const p of h.plays || []) {
      const s = scanKey.get(`${h.date}|${p.player}|${p.propType}`);
      const side = String(p.direction || '').toLowerCase();
      if (!s || !isNum(Number(p.line))) continue;
      const result = gradeSide(side, Number(p.line), s.actual);
      if (result) top3.push({ sample: 'top3', date: h.date, player: p.player, propType: p.propType, side, line: Number(p.line), actual: s.actual, result, price: null, prob: null, confidence: isNum(p.confidence) ? p.confidence : null, era: s.era });
    }
  }
  return {
    params: { minEv, pickemPrice: PICKEM_PRICE, breakEvenPickem: r1(BREAK_EVEN_PICKEM * 100), minClaim: MIN_CLAIM, minIndicative: MIN_INDICATIVE },
    scan: { ...report(scan), skipped: countBy(scanAll.filter(r => r.skip), r => r.skip) },
    picks: report(picks),
    logged: { ...report(logged), skipped: countBy(logAll.filter(r => r.skip), r => r.skip), storedResultMismatches: logged.filter(r => r.storedResult && r.storedResult !== r.result).length, confidenceExcludedOlderScale: logged.filter(r => r.confidence == null && r.confidenceV3 == null && r.confVersion != null && r.confVersion !== 2 && r.confVersion !== 3).length },
    top3: report(top3),
  };
}

module.exports = { buildBaseline, gradeSide, summarize, wilson, scanRowToGraded, pickToGraded, bucketize, profitPerUnit, MIN_CLAIM, MIN_INDICATIVE, CONF_BUCKETS, PROB_BUCKETS };

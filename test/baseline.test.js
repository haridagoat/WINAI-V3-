const test = require('node:test');
const assert = require('node:assert');
const b = require('../lib/baseline');

test('gradeSide: over/under against a half line, a whole line push, and missing data', () => {
  assert.strictEqual(b.gradeSide('over', 20.5, 21), 'WIN');
  assert.strictEqual(b.gradeSide('OVER', 20.5, 20), 'LOSS');
  assert.strictEqual(b.gradeSide('under', 20.5, 20), 'WIN');
  assert.strictEqual(b.gradeSide('under', 20, 20), 'PUSH');
  assert.strictEqual(b.gradeSide('over', 20.5, null), null);
  assert.strictEqual(b.gradeSide('sideways', 20.5, 22), null);
});

test('summarize: hit rate leaves pushes out, ROI at -110 and at the recorded price', () => {
  const rows = [{ result: 'WIN', price: -110 }, { result: 'WIN', price: +120 }, { result: 'LOSS', price: -110 }, { result: 'PUSH', price: -110 }];
  const s = b.summarize(rows);
  assert.strictEqual(s.decided, 3);
  assert.strictEqual(s.hitRate, 66.7);
  assert.strictEqual(s.roiPickem, 27.3);                         // (2 x 0.9091 - 1) / 3
  assert.strictEqual(s.roiAtPrice, 37.0);                        // (0.9091 + 1.2 - 1) / 3
  assert.strictEqual(s.trust, 'too small to trust');
});

test('summarize: 52.4% at -110 is about break-even', () => {
  const rows = [...Array(524).fill({ result: 'WIN' }), ...Array(476).fill({ result: 'LOSS' })];
  const s = b.summarize(rows);
  assert.ok(Math.abs(s.roiPickem) < 0.1, String(s.roiPickem));
  assert.strictEqual(s.trust, 'enough');
});

test('scanRowToGraded: uses the stored call (from 2026-11-17), else the better-price side it was shown with, and never the model number', () => {
  const callRow = { date: '2026-11-18', player: 'A', prop_type: 'points', actual: 25, data: { call: { side: 'over', line: 24.5, price: -115, prob: 0.53, ev: 0.01 }, best: { side: 'under', line: 25.5, price: 105 }, confidence: 61, modelProjection: 30, evalLine: 24.5 } };
  const g = b.scanRowToGraded(callRow);
  assert.strictEqual(g.result, 'WIN'); assert.strictEqual(g.side, 'over'); assert.strictEqual(g.line, 24.5); assert.strictEqual(g.price, -115);
  const oldRow = { date: '2026-11-10', player: 'B', prop_type: 'assists', actual: 7, data: { best: { side: 'under', line: 7.5, price: -105, prob: 0.51, ev: 0.04 }, direction: 'UNDER', evalLine: 6.5, confidence: 48 } };
  const o = b.scanRowToGraded(oldRow);
  assert.strictEqual(o.result, 'WIN'); assert.strictEqual(o.line, 7.5); assert.match(o.era, /before/);
  assert.ok(b.scanRowToGraded({ data: { call: { side: 'over', line: 3.5 } }, actual: null, grade_note: 'DNP' }).skip.includes('DNP'));
});

test('pickToGraded: re-derives the result from the stat, skips superseded and no-bet entries, keeps confidence only on the current scale', () => {
  const e = { date: '2026-11-01', player: 'C', propType: 'rebounds', verdict: 'OVER', line: 9.5, actualStat: 9, result: 'WIN', price: -110, confidence: 70, confVersion: 2, finalProb: 52.1 };
  const g = b.pickToGraded(e);
  assert.strictEqual(g.result, 'LOSS'); assert.strictEqual(g.storedResult, 'WIN'); assert.strictEqual(g.prob, 0.521); assert.strictEqual(g.confidence, 70);
  assert.strictEqual(b.pickToGraded({ ...e, confVersion: 1 }).confidence, null);
  assert.ok(b.pickToGraded({ ...e, superseded: true }).skip);
  assert.ok(b.pickToGraded({ ...e, result: 'NO_BET' }).skip);
});

test('buildBaseline: pick-bar sample is the scan rows at or above minEv; buckets cover every graded row once', () => {
  const mk = (ev, actual, conf) => ({ date: '2026-11-20', player: 'P' + ev + actual + conf, prop_type: 'points', actual, data: { call: { side: 'over', line: 10.5, price: -110, prob: 0.55, ev }, confidence: conf } });
  const scanRows = [mk(0.05, 12, 52), mk(0.01, 9, 65), mk(0.03, 11, 85), mk(-0.02, 15, 40)];
  const out = b.buildBaseline({ scanRows, minEv: 0.03 });
  assert.strictEqual(out.scan.overall.decided, 4);
  assert.strictEqual(out.picks.overall.decided, 2);
  assert.strictEqual(out.scan.confidence.reduce((t, x) => t + x.decided, 0), 4);
});

// The Analyze verdict used to come only from projection minus line, so a big green OVER could sit next to an Over with a lower win chance than
// the Under (a half-point line on a rebounder whose projection is pulled up by a few head-to-head games). These pin the rule that replaced it:
// when the win chance, worked out for the same line the user entered, favours the other side, there is no call.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

// Pull a top-level function's source out of the page so it can be run here without a browser.
function grab(name) {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} not found in index.html`);
  let i = html.indexOf('{', start), depth = 0;
  for (; i < html.length; i++) {
    const c = html[i];
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) break;
  }
  return html.slice(start, i + 1);
}

const parseVerdict = new Function(`${grab('parseVerdict')}; return parseVerdict;`)();
const v2MinutesScenario = new Function(
  'PROP_COMBO_KEYS', 'PROP_STATKEY', 'escapeHtml',
  `${grab('v2F')}\n${grab('v2PropAvg')}\n${grab('v2MinutesScenario')}\nreturn v2MinutesScenario;`
)({}, { rebounds: 'reb' }, s => s);

const ctx = (over, under, extra = {}) => ({
  mathProjection: { projection: 8, confidence: 33.7 },
  liveMarket: { line: 5.5, overProbability: over, underProbability: under },
  _postedLine: 5.5,
  ...extra,
});

test('a projection above the line is not called OVER when the win chance favours the Under', () => {
  const v = parseVerdict('', ctx(0.455, 0.545));
  assert.equal(v.verdict, 'PASS');
  assert.equal(v.direction, 'NEUTRAL');
  assert.equal(v.edge, 2.5);                       // the gap itself is still reported
  assert.equal(v.conflict.rawSide, 'over');
  assert.equal(v.conflict.pUnder, 0.545);
});

test('the same holds for an UNDER call when the Over is likelier', () => {
  const v = parseVerdict('', { ...ctx(0.6, 0.4), mathProjection: { projection: 3, confidence: 60 } });
  assert.equal(v.verdict, 'PASS');
  assert.equal(v.conflict.rawSide, 'under');
});

test('the call is kept when the win chance agrees', () => {
  const v = parseVerdict('', ctx(0.6, 0.4));
  assert.equal(v.verdict, 'OVER');
  assert.equal(v.conflict, null);
});

test('the gate is skipped when the win chance was worked out for a different line, or there is no market', () => {
  assert.equal(parseVerdict('', ctx(0.455, 0.545, { _postedLine: 6.5 })).verdict, 'OVER');
  const noMarket = ctx(0.455, 0.545); delete noMarket.liveMarket;
  assert.equal(parseVerdict('', noMarket).verdict, 'OVER');
  assert.equal(parseVerdict('', ctx(undefined, undefined)).verdict, 'OVER');
});

test('minutes scenarios: the stat at 15, 25 and 35 minutes at his own season rate, and the minutes the line takes', () => {
  const c = { playerStats: { seasonAvg: { reb: 3.8, min: 17.8 }, seasonGames: 21 }, mathProjection: { projectedMinutes: 18.1 } };
  const out = v2MinutesScenario(c, 'rebounds', 5.5);
  assert.match(out, /15 min 3\.2, 25 min 5\.3, 35 min 7\.5/);
  assert.match(out, /takes about 26 minutes/);
  assert.match(out, /model has him at 18\.1 minutes/);
});

test('minutes scenarios stay hidden when the season sample or minutes are too thin to trust', () => {
  const thin = { playerStats: { seasonAvg: { reb: 3.8, min: 17.8 }, seasonGames: 4 } };
  assert.equal(v2MinutesScenario(thin, 'rebounds', 5.5), '');
  const noMin = { playerStats: { seasonAvg: { reb: 3.8, min: 2 }, seasonGames: 20 } };
  assert.equal(v2MinutesScenario(noMin, 'rebounds', 5.5), '');
  assert.equal(v2MinutesScenario({}, 'rebounds', 5.5), '');
});

// Every prop type the page offers has its own Odds API market. Pts + Ast, Pts + Reb and Reb + Ast were missing from the fetchers' map and fell back to
// player_points, so those props showed (and blended toward) the POINTS line.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

const grab = (startMarker, endMarker) => {
  const a = server.indexOf(startMarker);
  assert.ok(a > 0, startMarker + ' not found');
  const b = server.indexOf(endMarker, a);
  assert.ok(b > a, 'end of ' + startMarker + ' not found');
  return server.slice(a, b + endMarker.length);
};
const mapSrc = grab('const PROP_MARKET_BY_TYPE = {', '\n};');
const PROP_MARKET_BY_TYPE = new Function(mapSrc + '\nreturn PROP_MARKET_BY_TYPE;')();

// The two fetchers, lifted out of server.js and run against a stub odds feed that records which market was asked for.
function load(fnName) {
  const src = grab(`async function ${fnName}(`, '\n}\n');
  const asked = [];
  const stubs = {
    propLinesCache: {}, PROP_LINES_TTL: 1000,
    getOddsEvents: async () => [{ id: 'e1', home_team: 'A', away_team: 'B' }],
    findEventForTeams: events => events[0],
    getEventOdds: async (sport, id, market) => {
      asked.push(market);
      return [{ title: 'FanDuel', markets: [{ key: market, outcomes: [
        { description: 'Some Player', name: 'Over', point: 30.5, price: -110 }, { description: 'Some Player', name: 'Under', point: 30.5, price: -110 }] }] }];
    },
    matchesOutcomeName: (d, n) => d === n,
    mainLineOf: outs => Object.fromEntries(outs.map(o => [o.name, { point: o.point, price: o.price }])),
    consensusFromLines: lines => ({ consensusLine: Object.keys(lines).length ? 30.5 : null }),
  };
  const fn = new Function(...Object.keys(stubs), 'PROP_MARKET_BY_TYPE', src + `\nreturn ${fnName};`)(...Object.values(stubs), PROP_MARKET_BY_TYPE);
  return { fn, asked };
}
const withKey = async f => { const old = process.env.ODDS_API_KEY; process.env.ODDS_API_KEY = 'test-key'; try { return await f(); } finally { if (old === undefined) delete process.env.ODDS_API_KEY; else process.env.ODDS_API_KEY = old; } };

test('the three combo props map to their own markets, not to points', () => {
  assert.equal(PROP_MARKET_BY_TYPE.pa, 'player_points_assists');
  assert.equal(PROP_MARKET_BY_TYPE.pr, 'player_points_rebounds');
  assert.equal(PROP_MARKET_BY_TYPE.ra, 'player_rebounds_assists');
  assert.equal(PROP_MARKET_BY_TYPE.pra, 'player_points_rebounds_assists');
  const markets = Object.values(PROP_MARKET_BY_TYPE);
  assert.equal(new Set(markets).size, markets.length, 'two prop types share one market');
});

test('every prop type in the page\'s two dropdowns, and every graded combo, has a market', () => {
  const opts = [...html.matchAll(/<select id="(?:prop-type|w-prop-type|[a-z-]*prop[a-z-]*)"[\s\S]*?<\/select>/g)].flatMap(m => [...m[0].matchAll(/<option value="([^"]+)"/g)].map(x => x[1]));
  const types = new Set(opts.filter(v => v && v !== 'all'));
  assert.ok(types.size >= 10, 'expected the prop dropdown options, found ' + [...types].join(','));
  for (const t of types) assert.ok(PROP_MARKET_BY_TYPE[t], `"${t}" is offered on the page but has no odds market`);
  const combos = /const GRADE_COMBO_KEYS = \{([^}]*)\}/.exec(server);
  assert.ok(combos, 'GRADE_COMBO_KEYS not found');
  for (const k of [...combos[1].matchAll(/(\w+):/g)].map(x => x[1])) assert.ok(PROP_MARKET_BY_TYPE[k], `graded combo "${k}" has no odds market`);
});

for (const [fnName, sport] of [['fetchPropLines', 'NBA'], ['fetchWNBAPropLines', 'WNBA']]) {
  test(`${sport}: each prop type asks the feed for its own market and says which one it used`, async () => {
    const { fn, asked } = load(fnName);
    for (const [type, market] of Object.entries(PROP_MARKET_BY_TYPE)) {
      asked.length = 0;
      const r = await withKey(() => fn('Some Player', type, { opponent: 'B' }));
      assert.deepEqual(asked, [market], `${type} asked for ${asked}`);
      assert.equal(r.market, market);
      assert.equal(r.consensusLine, 30.5);
    }
  });

  test(`${sport}: a prop type with no market gets an error, never another stat's line`, async () => {
    const { fn, asked } = load(fnName);
    const r = await withKey(() => fn('Some Player', 'turnovers', { opponent: 'B' }));
    assert.ok(r.error && /turnovers/.test(r.error), 'expected an error naming the type, got ' + JSON.stringify(r));
    assert.equal(asked.length, 0, 'no odds credits should be spent on a type with no market');
    assert.equal(r.lines, undefined);
  });
}

test('there is one copy of the map: the fetchers and the closing-line job all read it, and nothing falls back to player_points', () => {
  assert.equal((server.match(/const PROP_MARKET_BY_TYPE\s*=/g) || []).length, 1);
  assert.equal((server.match(/propMap/g) || []).length, 0, 'a private propMap is back');
  assert.ok(!/\|\|\s*'player_points'/.test(server), 'a fallback to player_points is back');
  assert.ok(/PROP_MARKET_BY_TYPE\[e\.propType\]/.test(server), 'the closing-line job should read the shared map');
});

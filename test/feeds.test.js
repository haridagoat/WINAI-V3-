// lib/feeds.js against stand-in HTTP servers that fail on purpose, and the rule that NBA feed code never drops a failure silently (PLAN item 7).
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), axios = require('axios'), fs = require('fs'), path = require('path');
const F = require('../lib/feeds');

async function server(handler) {
  const hits = { n: 0 };
  const srv = http.createServer((q, r) => { hits.n++; handler(q, r, hits.n); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}`, hits, close: () => new Promise(r => srv.close(r)) };
}
const json = (r, st, body) => { r.writeHead(st, { 'content-type': 'application/json' }); r.end(JSON.stringify(body)); };
const make = (extra = {}) => { const failures = []; const feeds = F.createFeeds({ http: axios, sleep: async () => {}, onFailure: (name, err, why) => failures.push([name, why]), ...extra }); return { feeds, failures }; };

test('a 503 then a 200: retried and answered, counted as one retry and no failure', async () => {
  const s = await server((q, r, n) => (n === 1 ? json(r, 503, {}) : json(r, 200, { ok: true })));
  const { feeds, failures } = make();
  try {
    const res = await feeds.get('espn', s.url + '/x');
    assert.deepEqual(res.data, { ok: true }); assert.equal(s.hits.n, 2);
    const h = feeds.health().espn; assert.equal(h.ok, 1); assert.equal(h.retried, 1); assert.equal(h.fail, 0); assert.equal(failures.length, 0);
  } finally { await s.close(); }
});

test('a feed that keeps failing: two retries, then one recorded failure with the status, thrown like axios', async () => {
  const s = await server((q, r) => json(r, 500, {}));
  const { feeds, failures } = make();
  try {
    await assert.rejects(feeds.get('bdl', s.url + '/x'), err => err.response.status === 500 && err.feed === 'bdl');
    assert.equal(s.hits.n, 3, 'the first try and two retries');
    assert.deepEqual(failures, [['bdl', 'HTTP 500']]);
    assert.equal(feeds.health().bdl.lastError, 'HTTP 500');
  } finally { await s.close(); }
});

test('a 404 is not retried (asking again gets the same answer); a 429 is', async () => {
  const s404 = await server((q, r) => json(r, 404, {}));
  const s429 = await server((q, r, n) => (n < 3 ? json(r, 429, {}) : json(r, 200, { ok: 1 })));
  const { feeds } = make();
  try {
    await assert.rejects(feeds.get('espn', s404.url + '/x')); assert.equal(s404.hits.n, 1);
    assert.equal((await feeds.get('espn', s429.url + '/x')).data.ok, 1); assert.equal(s429.hits.n, 3);
  } finally { await s404.close(); await s429.close(); }
});

test('a host that never answers: the timeout is tried twice at most, then reported', async () => {
  const s = await server(() => { /* never answers */ });
  const { feeds, failures } = make();
  try {
    await assert.rejects(feeds.get('lineups', s.url + '/x', { timeout: 150 }));
    assert.equal(s.hits.n, 2, 'a slow host is asked again only once');
    assert.equal(failures[0][0], 'lineups'); assert.match(failures[0][1], /ECONNABORTED|timeout/i);
  } finally { await s.close(); }
});

test('the short cache answers a repeat request without a second call; a different query is a new call', async () => {
  const s = await server((q, r) => json(r, 200, { u: q.url }));
  const { feeds } = make();
  try {
    await feeds.get('espn', s.url + '/a', { params: { d: 1 } }, { cacheMs: 60000 });
    await feeds.get('espn', s.url + '/a', { params: { d: 1 } }, { cacheMs: 60000 });
    assert.equal(s.hits.n, 1);
    await feeds.get('espn', s.url + '/a', { params: { d: 2 } }, { cacheMs: 60000 });
    assert.equal(s.hits.n, 2);
  } finally { await s.close(); }
});

test('backoff doubles, honours Retry-After within the cap, and a failure already reported by get() is not counted twice', async () => {
  const o = { baseDelayMs: 300, maxDelayMs: 3000 };
  assert.equal(F.backoffMs(1, null, o, () => 0), 300); assert.equal(F.backoffMs(2, null, o, () => 0), 600); assert.equal(F.backoffMs(3, null, o, () => 0), 1200);
  assert.equal(F.backoffMs(1, { response: { headers: { 'retry-after': '2' } } }, o, () => 0), 2000);
  assert.equal(F.backoffMs(1, { response: { headers: { 'retry-after': '60' } } }, o, () => 0), 3000);
  const { feeds, failures } = make();
  feeds.fail('espn', Object.assign(new Error('x'), { feedReported: true })); assert.equal(failures.length, 0);
  feeds.fail('espn', new Error('parse error')); assert.equal(failures.length, 1);
});

test('the API error shape: { error, code, retryable, source }', () => {
  assert.deepEqual(F.apiError('No such player.', 'name_not_found', { source: 'bdl' }), { error: 'No such player.', code: 'name_not_found', retryable: false, source: 'bdl' });
  const e = F.feedApiError(Object.assign(new Error('x'), { feed: 'espn', response: { status: 503 } }));
  assert.equal(e.code, 'feed_unavailable'); assert.equal(e.retryable, true); assert.equal(e.source, 'espn'); assert.match(e.error, /ESPN is not answering/);
});

test('server: no NBA feed function drops a failure silently, the head-to-head seasons follow the date, and the NBA analyzer answers a stats failure with the error shape', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const body = name => { const i = src.indexOf(`\nasync function ${name}(`); assert.ok(i > 0, name); const j = src.indexOf('\n}\n', i); return src.slice(i, j); };
  for (const fn of ['fetchPlayerStats', 'fetchH2HStats', 'fetchESPNRoster', 'fetchLineups', 'fetchGameOdds', 'fetchGameContext', 'fetchEspnGameLogJson', 'fetchH2HViaBridge']) {
    const b = body(fn);
    assert.doesNotMatch(b, /catch\s*\(\s*_?\s*\)\s*\{\s*(\/\*[^*]*\*\/\s*)?\}/, `${fn}: an empty catch`);
    assert.doesNotMatch(b, /\.catch\(\(\)\s*=>/, `${fn}: a .catch that throws the error away`);
    assert.doesNotMatch(b, /\baxios\.get\(/, `${fn}: an HTTP call outside lib/feeds.js`);
  }
  assert.doesNotMatch(src, /\[2025, 2024/, 'no pinned seasons');
  assert.match(src, /seasons = recentBdlSeasons\(2\)/);
  const nbaRoute = src.slice(src.indexOf("app.get('/api/prop-context'"), src.indexOf("app.get('/api/prop-context'") + 4000);
  assert.match(nbaRoute, /if \(!playerStats \|\| playerStats\.error\) \{/);
  assert.match(nbaRoute, /'name_not_found'/); assert.match(nbaRoute, /'feed_unavailable'/);
});

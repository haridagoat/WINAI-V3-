const test = require('node:test');
const assert = require('node:assert/strict');
const { createStore } = require('../lib/db');
const E = require('../lib/errors');
const { createAlerts } = require('../lib/alerts');

test('scrub removes emails, keys, tokens and long ids', () => {
  const s = E.scrub('failed for maya@example.com with Bearer abc123 and sk-ant-api03-ABCDEFGH and sk_live_abcdefghij12 token ' + 'a'.repeat(43));
  assert.doesNotMatch(s, /maya@|abc123|ABCDEFGH|abcdefghij12|aaaaaaaa/); assert.match(s, /\[email\]/); assert.match(s, /\[token\]/);
  assert.equal(E.scrub('ab '.repeat(300), 50).length, 50); assert.equal(E.scrub(null), ''); assert.equal(E.scrub({ a: 1 }), '[object Object]');
});
test('routes lose their query string and their ids', () => {
  assert.equal(E.routeOf('get', '/api/prop-context?player=Nikola%20Jokic&email=a@b.com'), 'GET /api/prop-context');
  assert.equal(E.routeOf('POST', '/api/clv/12345/result'), 'POST /api/clv/:id/result');
  assert.equal(E.routeOf('GET', '/auth/reset/' + 'Ab1_'.repeat(11)), 'GET /auth/reset/:id');
  assert.equal(E.routeOf(null, undefined), '');
});
function rig(over = {}) {
  const store = createStore({ dbPath: ':memory:' }); let t = Date.now(); const posts = [];
  const alerts = createAlerts({ store, webhookUrl: 'https://hooks.example/x', post: async (u, b) => { posts.push(b.text); }, now: () => t });
  const log = E.createErrorLog({ store, alerts, now: () => t, ...over });
  return { store, log, posts, advance: ms => { t += ms; } };
}
test('an error is stored scrubbed, grouped with repeats, and announced once', async () => {
  const r = rig();
  assert.equal(r.log.record({ source: 'server', route: 'GET /api/x', message: 'boom for maya@example.com' }), true);
  assert.equal(r.log.record({ source: 'server', route: 'GET /api/x', message: 'boom for maya@example.com' }), false);   // same bug again: no second alert
  r.log.record({ source: 'server', route: 'GET /api/x', message: 'boom for maya@example.com' });
  await new Promise(x => setTimeout(x, 20));
  assert.equal(r.posts.length, 1); assert.match(r.posts[0], /Server error on GET \/api\/x: boom for \[email\]/);
  const g = r.log.groups(); assert.equal(g.length, 1); assert.equal(g[0].count, 3); assert.equal(g[0].message, 'boom for [email]');
  assert.ok(!JSON.stringify(r.store.recentEvents(50)).includes('maya@'));
});
test('the same bug alerts again after the cooldown, and a different bug alerts at once', async () => {
  const r = rig({ cooldownMs: 3600e3 });
  r.log.record({ route: 'GET /a', message: 'one' }); r.advance(30 * 60e3);
  assert.equal(r.log.record({ route: 'GET /a', message: 'one' }), false);
  assert.equal(r.log.record({ route: 'GET /b', message: 'two' }), true);
  r.advance(40 * 60e3);
  assert.equal(r.log.record({ route: 'GET /a', message: 'one' }), true);
});
test('a burst of different errors cannot flood the alert channel', () => {
  const r = rig({ maxAlertsPerHour: 3 });
  let sent = 0; for (let i = 0; i < 20; i++) if (r.log.record({ route: 'GET /r' + i, message: 'm' + i })) sent++;
  assert.equal(sent, 3); assert.equal(r.log.groups().length, 20);                     // all are still written down
  r.advance(61 * 60e3); assert.equal(r.log.record({ route: 'GET /new', message: 'later' }), true);
});
test('groups only cover the window asked for, and sources are named', () => {
  const r = rig(); r.log.record({ source: 'client', route: '/', message: 'x is not a function' });
  r.log.record({ source: 'nonsense', route: 'GET /y', message: 'z' });
  assert.deepEqual(r.log.groups().map(g => g.source).sort(), ['client', 'server']);
  r.advance(2 * 60e3);                                                       // two minutes later, a one-minute window no longer reaches them
  assert.equal(r.log.groups({ sinceMs: 60e3 }).length, 0);
  assert.equal(r.log.groups().length, 2);
});

test('a failed AI call is sorted into "busy or not answering" (try again) and "unavailable" (not a retry), without the provider\'s own words', () => {
  const upstream = status => Object.assign(new Error('Request failed'), { response: { status } });
  assert.equal(E.aiFailure(upstream(429)).status, 503); assert.match(E.aiFailure(upstream(429)).message, /busy/);
  assert.equal(E.aiFailure(upstream(529)).status, 503); assert.match(E.aiFailure(upstream(529)).message, /not answering/);
  assert.equal(E.aiFailure(upstream(500)).status, 503);
  assert.equal(E.aiFailure(Object.assign(new Error('timeout of 60000ms exceeded'), { code: 'ECONNABORTED' })).status, 503);
  assert.equal(E.aiFailure(Object.assign(new Error('getaddrinfo ENOTFOUND api.anthropic.com'), { code: 'ENOTFOUND' })).status, 503);
  assert.equal(E.aiFailure(new Error('The AI went quiet for 30 seconds')).status, 503);
  assert.equal(E.aiFailure(new Error('The AI returned no text.')).status, 503);
  assert.equal(E.aiFailure(new Error('x'), 'Overloaded').status, 503);
  // refused or misconfigured: not worth retrying, and the billing detail is not repeated to the visitor
  const billing = E.aiFailure(upstream(400), 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing');
  assert.equal(billing.status, 502); assert.doesNotMatch(billing.message, /credit|billing|Plans/i);
  assert.equal(E.aiFailure(upstream(401), 'invalid x-api-key sk-ant-api03-SECRETSECRET').status, 502);
  assert.doesNotMatch(E.aiFailure(upstream(401), 'invalid x-api-key sk-ant-api03-SECRETSECRET').message, /sk-ant|x-api-key/);
  assert.equal(E.aiFailure(null).status, 502);
});

test('a refused API key is told apart from an outage (so the owner is told) and named plainly to visitors, with none of the provider\'s words or the key', () => {
  const upstream = status => Object.assign(new Error('Request failed'), { response: { status } });
  for (const [up, text] of [[401, 'invalid x-api-key sk-ant-api03-SECRETSECRET'], [403, 'permission_error'], [400, 'authentication_error: bad key']]) {
    const f = E.aiFailure(upstream(up), text); assert.equal(f.kind, 'auth', String(up)); assert.equal(f.status, 502);
    assert.equal(f.code, 'ai_key_refused'); assert.equal(f.retryable, false);
    assert.equal(f.message, "AI write-ups are offline: the site's AI key was refused. The numbers above are unaffected.");
    assert.doesNotMatch(f.message, /sk-ant|x-api-key|permission_error|authentication_error|back soon/i);
  }
  for (const up of [429, 500, 529]) assert.notEqual(E.aiFailure(upstream(up)).kind, 'auth', 'an outage is not a key problem');
  assert.notEqual(E.aiFailure(upstream(400), 'Your credit balance is too low').kind, 'auth', 'billing is not a key problem');
});

// PLAN item 1: every way the AI call fails gets its own code, a retry hint and source 'ai' (the shared ApiError fields), checked against a real
// HTTP server so the error has the shape axios really gives.
test('each AI failure from a stand-in server gets its own code and message: 401, 403, 404, 429, 529, a timeout', async () => {
  const http = require('http'), axios = require('axios');
  const bodies = { 401: ['authentication_error', 'invalid x-api-key'], 403: ['permission_error', 'not allowed'], 404: ['not_found_error', 'model: claude-nope'], 429: ['rate_limit_error', 'Number of requests has exceeded your rate limit'], 529: ['overloaded_error', 'Overloaded'] };
  const srv = http.createServer((q, r) => {
    const st = Number(q.url.slice(1));
    if (st === 999) return;                                                  // never answers: the client times out
    r.writeHead(st, { 'content-type': 'application/json' }); r.end(JSON.stringify({ type: 'error', error: { type: bodies[st][0], message: bodies[st][1] } }));
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const fail = async st => { try { await axios.post(`${base}/${st}`, {}, { timeout: 300 }); return null; } catch (err) { return E.aiFailure(err, err.response?.data?.error?.message || err.message); } };
  try {
    const want = { 401: ['ai_key_refused', 502, false], 403: ['ai_key_refused', 502, false], 404: ['ai_model_not_found', 502, false], 429: ['ai_rate_limited', 503, true], 529: ['ai_overloaded', 503, true], 999: ['ai_timeout', 503, true] };
    const seen = {};
    for (const [st, [code, status, retryable]] of Object.entries(want)) {
      const f = await fail(st);
      assert.equal(f.code, code, st); assert.equal(f.status, status, st); assert.equal(f.retryable, retryable, st); assert.equal(f.source, 'ai');
      assert.ok(f.message && f.message.length > 10, 'never an empty message'); assert.doesNotMatch(f.message, /back soon|x-api-key|claude-nope/);
      seen[code] = f.message;
    }
    assert.equal(new Set(Object.values(seen)).size >= 4, true, 'the key, model, busy and down cases read differently');
    assert.match(seen.ai_model_not_found, /model the site is set to use was not found/);
  } finally { srv.close(); }
});

test('server: /api/analyze and the streamed analysis send the code, retry hint and source, and tell the owner about a key or model problem', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /res\.status\(fail\.status\)\.json\(\{ error: fail\.message, code: fail\.code, retryable: fail\.retryable, source: fail\.source \}\)/);
  assert.match(src, /send\(\{ error: sf\.message, code: sf\.code, retryable: sf\.retryable, source: sf\.source \}\)/);
  assert.match(src, /if \(fail\?\.kind === 'auth'\) return noteAiKeyRefused/);
  assert.match(src, /code: 'ai_not_configured', retryable: false, source: 'ai'/);
  assert.doesNotMatch(src, /not configured in \.env/, 'visitors are not told about the server\'s files');
});

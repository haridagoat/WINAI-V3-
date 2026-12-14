// The NBA "why this pick" narrative (lib/narrative.js, PLAN item 9): structured JSON from Claude, checked against the pick's own facts,
// cached per pick per day, a 600-token / daily-call budget, and a fallback written from factors[] and risk_flags[]. Uses a stand-in AI:
// a fake http client, and one real local HTTP server, so no request ever reaches Anthropic.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs'), path = require('path');
const axios = require('axios');
const N = require('../lib/narrative');

const pick = (over = {}) => ({
  player: 'Jalen Brunson', propType: 'points', line: 26.5, direction: 'UNDER', projection: 24.1, edge: -2.4, confidence: 58, confVersion: 3,
  realEdge: { expectedValue: 0.012 }, play: true, playReason: '2 strong factors for UNDER.',
  factors: [{ id: 'hit', label: 'Stays under 7 of 10', favors: 'under', weight: 0.6 }, { id: 'pace', label: 'Fast pace tonight', favors: 'over', value: 0.8 }],
  risk_flags: [{ id: 'thin', label: 'Small sample', severity: 'low' }, { id: 'far', label: 'Far from the market', severity: 'high' }],
  ...over,
});
const good = { summary: 'Under 26.5: the model projects 24.1, and he stays under 7 of 10.', for: ['Stays under 7 of 10'], against: ['Fast pace tonight'], watch: 'Far from the market' };
const reply = (obj, usage = { input_tokens: 400, output_tokens: 90 }) => ({ data: { content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) }], usage } });
function fakeHttp(answers) {
  const calls = [];
  return { calls, post: async (url, body, cfg) => { calls.push({ url, body, cfg }); const a = answers.shift(); if (a instanceof Error) throw a; return a; } };
}
const httpErr = (status, message) => Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data: { error: { message } } } });
const make = (h, over = {}) => N.createNarrator({ http: h, base: 'http://localhost:1', model: 'claude-sonnet-5', key: () => 'sk-test', today: () => '2026-12-14', ...over });

test('signature: the same pick on the same day gives the same 16-hex signature; another line, side or day does not', () => {
  const s = N.signature(pick(), '2026-12-14');
  assert.match(s, /^[0-9a-f]{16}$/); assert.equal(N.signature(pick({ factors: [] }), '2026-12-14'), s);
  for (const other of [N.signature(pick({ line: 27.5 }), '2026-12-14'), N.signature(pick({ direction: 'OVER' }), '2026-12-14'), N.signature(pick(), '2026-12-15')]) assert.notEqual(other, s);
});

test('fallback: written from the factors and risks only, marked fallback, highest risk to watch', () => {
  const f = N.fallback(pick(), 'ai_timeout');
  assert.equal(f.status, 'fallback'); assert.equal(f.code, 'ai_timeout');
  assert.match(f.summary, /^UNDER 26\.5 points: the model projects 24\.1 \(-2\.4 against the line\)\. It passes the PLAY rule\.$/);
  assert.deepEqual(f.for, ['Stays under 7 of 10']); assert.deepEqual(f.against, ['Fast pace tonight']); assert.equal(f.watch, 'Far from the market');
  assert.match(N.fallback(pick({ play: false })).summary, /does not pass the PLAY rule, so it is a lean/);
  assert.equal(N.check(f, N.facts(pick())).error, undefined, 'the fallback itself passes the made-up-number check');
});

test('check: keeps a good answer; rejects a wrong shape, too-long text, too many items, and any number not in the facts', () => {
  const fx = N.facts(pick());
  assert.deepEqual(N.check(good, fx), { narrative: { status: 'ok', ...good } });
  assert.match(N.check({ ...good, for: 'x' }, fx).error, /bad for/);
  assert.match(N.check({ ...good, summary: 'x'.repeat(281) }, fx).error, /bad summary/);
  assert.match(N.check({ ...good, against: ['a', 'b', 'c', 'd'] }, fx).error, /bad against/);
  assert.match(N.check({ ...good, summary: 'He averages 31.2 points at home.' }, fx).error, /numbers not in the facts: 31\.2/);
  assert.match(N.check(null, fx).error, /not an object/); assert.match(N.check([], fx).error, /not an object/);
  assert.equal(N.check({ ...good, summary: 'EV is 1.2% and the chance is 58%.' }, fx).error, undefined);
});

test('narrate: one Claude call per pick per day, then the cache; concurrent asks share the call; tokens counted', async () => {
  const h = fakeHttp([reply(good)]);
  const n = make(h), sig = n.register(pick());
  const [a, b] = await Promise.all([n.narrate(sig), n.narrate(sig)]);
  assert.deepEqual(a, { status: 'ok', ...good }); assert.equal(a, b);
  assert.deepEqual(await n.narrate(sig), a);
  assert.equal(h.calls.length, 1);
  const st = n.stats();
  assert.equal(st.calls, 1); assert.equal(st.cacheHits, 2); assert.equal(st.inputTokens, 400); assert.equal(st.outputTokens, 90); assert.equal(st.cacheHitRate, 66.7);
  const body = h.calls[0].body;
  assert.equal(body.max_tokens, 600); assert.deepEqual(body.thinking, { type: 'disabled' }); assert.equal(body.model, 'claude-sonnet-5');
  assert.deepEqual(body.output_config, { format: { type: 'json_schema', schema: N.SCHEMA } });
  assert.match(body.system, /Use only the facts given/);
  assert.deepEqual(JSON.parse(body.messages[0].content.replace(/^Facts \(JSON\):\n/, '')), N.facts(pick()), 'the prompt carries the pick facts and nothing else');
  assert.equal(h.calls[0].cfg.headers['x-api-key'], 'sk-test');
});

test('narrate: an invented number, bad JSON, a refused key or a timeout each give the fallback with its code, and are reported', async () => {
  const seen = [];
  const cases = [[reply({ ...good, summary: 'He scored 41 last night.' }), 'ai_invalid_output'], [reply('not json'), 'ai_invalid_output'], [httpErr(401, 'invalid x-api-key'), 'ai_key_refused'], [Object.assign(new Error('timeout of 20000ms exceeded'), { code: 'ECONNABORTED' }), 'ai_timeout']];
  for (const [ans, code] of cases) {
    const n = make(fakeHttp([ans]), { onFailure: (name, err, fail) => seen.push(fail) });
    const out = await n.narrate(n.register(pick()));
    assert.equal(out.status, 'fallback'); assert.equal(out.code, code);
  }
  assert.equal(seen.length, 4); assert.equal(seen[2].kind, 'auth', 'a refused key reaches the owner alert');
});

test('narrate: an API that rejects output_config is asked once more in plain JSON', async () => {
  const h = fakeHttp([httpErr(400, 'output_config.format: Extra inputs are not permitted'), reply('```json\n' + JSON.stringify(good) + '\n```')]);
  const n = make(h), out = await n.narrate(n.register(pick()));
  assert.equal(out.status, 'ok'); assert.equal(h.calls.length, 2); assert.equal(h.calls[1].body.output_config, undefined);
});

test('budget: no key or past the daily cap gives the fallback without a call; a failed answer is retried after 10 minutes, a good one is kept', async () => {
  const h0 = fakeHttp([]);
  const noKey = make(h0, { key: () => '' });
  assert.equal((await noKey.narrate(noKey.register(pick()))).code, 'ai_not_configured'); assert.equal(h0.calls.length, 0);
  const h = fakeHttp([reply(good)]);
  const capped = make(h, { dailyCap: 1 });
  await capped.narrate(capped.register(pick()));
  assert.equal((await capped.narrate(capped.register(pick({ line: 30.5 })))).code, 'ai_daily_cap'); assert.equal(h.calls.length, 1);
  let t = 0;
  const h2 = fakeHttp([httpErr(529, 'overloaded'), reply(good)]);
  const n = make(h2, { now: () => t }), sig = n.register(pick());
  assert.equal((await n.narrate(sig)).code, 'ai_overloaded');
  t = 5 * 60 * 1000; assert.equal((await n.narrate(sig)).status, 'fallback'); assert.equal(h2.calls.length, 1);
  t = 11 * 60 * 1000; assert.equal((await n.narrate(sig)).status, 'ok'); assert.equal(h2.calls.length, 2);
});

test('registry: unknown signatures give null; the source is kept (an analysis wins over the scan); a new day starts empty', async () => {
  let day = '2026-12-14';
  const n = make(fakeHttp([]), { today: () => day });
  assert.equal(await n.narrate('0123456789abcdef'), null); assert.equal(n.sourceOf('0123456789abcdef'), null);
  const sig = n.register(pick());
  assert.equal(n.sourceOf(sig), 'scan'); assert.equal(n.register(pick(), 'analyzer'), sig); assert.equal(n.sourceOf(sig), 'analyzer');
  assert.equal(n.register({ player: 'x' }), null, 'no side, no registration');
  day = '2026-12-15'; assert.equal(n.sourceOf(sig), null);
});

test('real HTTP: the request reaches a stand-in Messages endpoint with the budget and schema, and the answer is used', async () => {
  let got = null;
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', c => (b += c)); req.on('end', () => { got = { headers: req.headers, body: JSON.parse(b), url: req.url }; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(reply(good).data)); }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    const n = N.createNarrator({ http: axios, base: `http://127.0.0.1:${srv.address().port}`, model: 'claude-sonnet-5', key: () => 'sk-test', today: () => '2026-12-14' });
    const out = await n.narrate(n.register(pick()));
    assert.equal(out.status, 'ok'); assert.equal(got.url, '/v1/messages'); assert.equal(got.headers['anthropic-version'], '2023-06-01'); assert.equal(got.body.max_tokens, 600);
  } finally { srv.close(); }
});

test('server: the route narrates only registered picks, follows the plan gate for scan picks, and analyzer picks use the matched name', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /app\.get\('\/api\/nba\/narrative', analyzeRateLimiter, async \(req, res\) => \{/);
  assert.match(src, /if \(!\/\^\[0-9a-f\]\{16\}\$\/\.test\(sig\)\) return res\.status\(400\)/);
  assert.match(src, /if \(src === 'scan' && planGated\(req\)\) return res\.status\(402\)/);
  assert.match(src, /if \(pick\) pick\.narrativeSig = narrator\.register\(\{ \.\.\.pick, player: playerName,/);
  assert.match(src, /const name = playerStats\?\.player\?\.name;\n      out\.narrativeSig = name && name !== 'Unknown' \? narrator\.register\(\{ \.\.\.out, player: name \}, 'analyzer'\) : null;/);
  assert.equal((src.match(/narrativeSig: r\.narrativeSig \?\? null/g) || []).length, 2, 'Board rows and Top 3 carry the signature');
  assert.match(src, /feeds: feeds\.health\(\), narrative: narrator\.stats\(\)/);
  const wnba = src.slice(src.indexOf("app.get('/api/wnba/prop-context'"), src.indexOf("app.get('/api/wnba/prop-context'") + 20000);
  assert.ok(!/narrator/.test(wnba.slice(0, wnba.indexOf('\napp.', 10))), 'the WNBA analyzer has no narrative');
  assert.match(src, /dailyCap: envNum\(process\.env\.NARRATIVE_DAILY_CAP, 300\)/);
});

test('page: opening "Why this pick" fetches the narrative by signature once, and keeps the reason on failure', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(html, /document\.addEventListener\('toggle', async e => \{/);
  assert.match(html, /apiGet\(`\/api\/nba\/narrative\?sig=\$\{encodeURIComponent\(sig\)\}`, null, 25000\)/);
  assert.match(html, /body\.innerHTML = reason \+ '<p class="pc-auto">The write-up is not available right now\.<\/p>'/);
  const PC = require('../public/pickcard.js');
  assert.match(PC.render(pick({ narrativeSig: '0123456789abcdef' })), /<details class="pc-why" data-sig="0123456789abcdef">/);
  assert.doesNotMatch(PC.render(pick({ narrativeSig: '"><script>' })), /data-sig/);
});

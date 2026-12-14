// The short written reason for an NBA pick (PLAN item 9, Phase 4c): "why this pick", as structured JSON from Claude.
//
//   narrative = { status: 'ok' | 'fallback' | 'unavailable', summary, for[], against[], watch, code? }
//
// - The server narrates only picks it built itself. Each NBA pick is registered here with a signature (register); the page asks for a
//   narrative by that signature, never by sending text. Nothing the visitor types reaches the prompt.
// - Claude gets the pick's own facts (line, projection, chance, factors, risks) and must answer in the schema below. The answer is
//   checked: right shape, short, and no number that is not in the facts. Anything else is thrown away for the fallback.
// - The fallback is written from factors[] and risk_flags[] alone and is marked status 'fallback', so the page can say it was auto-generated.
// - One answer per pick per day (cache by signature, cleared when the date changes); concurrent asks share one call.
// - A token budget: max_tokens 600 per call, and at most `dailyCap` calls a day; past that, the fallback.
// - Token counts, cache hits and fallbacks are counted (stats) for the admin health view.
const crypto = require('crypto');
const errorsLib = require('./errors');

const STAT = { points: 'points', rebounds: 'rebounds', assists: 'assists', threes: 'threes made', pra: 'points + rebounds + assists', points_rebounds: 'points + rebounds', points_assists: 'points + assists', rebounds_assists: 'rebounds + assists', steals: 'steals', blocks: 'blocks', turnovers: 'turnovers' };
const SEV = { high: 0, medium: 1, low: 2 };
const LIMITS = { summary: 280, item: 140, items: 3, watch: 160 };
const FALLBACK_TTL_MS = 10 * 60 * 1000;     // a fallback after a failure is retried after 10 minutes; a good answer stays for the day
const MAX_ENTRIES = 5000;

const num = x => (typeof x === 'number' && isFinite(x) ? x : null);
const r1 = x => (num(x) == null ? null : Math.round(x * 10) / 10);

// Same pick, same facts, same day -> same signature. Not a secret: it only names a pick the server already built.
function signature(pick, date) {
  const parts = [date, pick.player, pick.propType, r1(pick.line), String(pick.direction || '').toUpperCase(), r1(pick.projection)];
  return crypto.createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16);
}

// The facts Claude is given: the pick's own fields, nothing else.
function facts(pick) {
  const side = String(pick.direction || '').toLowerCase();
  const fs = Array.isArray(pick.factors) ? pick.factors : [];
  return {
    player: String(pick.player || ''), stat: STAT[pick.propType] || String(pick.propType || ''), side,
    line: r1(pick.line), projection: r1(pick.projection), edge: r1(pick.edge),
    chancePct: Number(pick.confVersion) === 3 ? num(pick.confidence) : null,
    evPct: num(pick.realEdge && pick.realEdge.expectedValue) == null ? null : r1(pick.realEdge.expectedValue * 100),
    play: pick.play === true, playReason: pick.playReason || null,
    factorsFor: fs.filter(f => f && f.favors === side).map(f => f.label).filter(Boolean).slice(0, 6),
    factorsAgainst: fs.filter(f => f && f.favors && f.favors !== side).map(f => f.label).filter(Boolean).slice(0, 6),
    risks: (Array.isArray(pick.risk_flags) ? pick.risk_flags : []).filter(r => r && r.label).map(r => `${r.label} (${r.severity || 'low'})`),
  };
}

// Written from the pick's own factors and risks: no AI, no number that is not on the card.
function fallback(pick, code) {
  const f = facts(pick), side = f.side.toUpperCase() || 'NO CALL';
  const gap = f.edge == null ? '' : ` (${f.edge > 0 ? '+' : ''}${f.edge} against the line)`;
  const risks = (Array.isArray(pick.risk_flags) ? pick.risk_flags : []).filter(r => r && r.label).slice().sort((a, b) => (SEV[a.severity] ?? 3) - (SEV[b.severity] ?? 3));
  return {
    status: 'fallback', ...(code ? { code } : {}),
    summary: `${side} ${f.line ?? ''} ${f.stat}: the model projects ${f.projection ?? 'no number'}${gap}. ${f.play ? 'It passes the PLAY rule.' : 'It does not pass the PLAY rule, so it is a lean.'}`.replace(/\s+/g, ' ').trim(),
    for: f.factorsFor.slice(0, LIMITS.items),
    against: f.factorsAgainst.slice(0, LIMITS.items),
    watch: risks.length ? risks[0].label : 'Late injury and minutes news before tip-off.',
  };
}

// Every number in the facts, as text, so the check below can tell a number Claude was given from one it made up.
function allowedNumbers(fx) {
  const set = new Set();
  const add = v => { const n = Number(v); if (!isFinite(n)) return; set.add(String(n)); set.add(String(Math.abs(n))); set.add(n.toFixed(1)); set.add(Math.abs(n).toFixed(1)); set.add(String(Math.round(Math.abs(n)))); };
  (JSON.stringify(fx).match(/-?\d+(?:\.\d+)?/g) || []).forEach(add);
  return set;
}
// The answer must be the schema, short, and use only the facts' numbers. Returns the clean narrative or { error }.
function check(answer, fx) {
  if (!answer || typeof answer !== 'object' || Array.isArray(answer)) return { error: 'not an object' };
  const str = (v, max) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
  const list = v => (Array.isArray(v) && v.length <= LIMITS.items && v.every(x => str(x, LIMITS.item)) ? v.map(x => x.trim()) : null);
  const out = { summary: str(answer.summary, LIMITS.summary), for: list(answer.for), against: list(answer.against), watch: str(answer.watch, LIMITS.watch) };
  for (const [k, v] of Object.entries(out)) if (v == null) return { error: `bad ${k}` };
  const ok = allowedNumbers(fx), text = [out.summary, ...out.for, ...out.against, out.watch].join(' ');
  const stray = (text.match(/\d+(?:\.\d+)?/g) || []).filter(n => !ok.has(n) && !ok.has(String(Number(n))));
  if (stray.length) return { error: `numbers not in the facts: ${stray.slice(0, 3).join(', ')}` };
  return { narrative: { status: 'ok', ...out } };
}

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['summary', 'for', 'against', 'watch'],
  properties: {
    summary: { type: 'string', description: 'One or two plain sentences: the call and the main reason.' },
    for: { type: 'array', items: { type: 'string' }, description: 'Up to 3 short reasons for the call.' },
    against: { type: 'array', items: { type: 'string' }, description: 'Up to 3 short reasons against it.' },
    watch: { type: 'string', description: 'One thing to check before the game.' },
  },
};
const SYSTEM = 'You explain one pick from a basketball player-prop model to a sports bettor, in plain English. Use only the facts given: '
  + 'do not add statistics, injuries, news or numbers that are not in them, and copy any number exactly as given. '
  + 'Be balanced and brief: no hype, no guarantees, no betting advice beyond the facts. Answer with JSON only, in this shape: '
  + '{"summary": string (at most 280 characters), "for": [up to 3 strings], "against": [up to 3 strings], "watch": string}.';

function createNarrator({ http, base, model, key, now = () => Date.now(), today, maxTokens = 600, dailyCap = 300, onFailure = () => {} }) {
  const entries = new Map();     // sig -> { pick, narrative, at, pending }
  let day = null, callsToday = 0;
  const S = { registered: 0, calls: 0, inputTokens: 0, outputTokens: 0, cacheHits: 0, fallbacks: 0, invalid: 0, capped: 0 };
  const roll = () => { const d = today(); if (d !== day) { day = d; callsToday = 0; entries.clear(); } return d; };

  // src: 'scan' (the Board and Top 3, which the free plan does not see) or 'analyzer' (an analysis the visitor ran).
  function register(pick, src = 'scan') {
    if (!pick || !pick.player || !pick.direction) return null;
    const d = roll(), sig = signature(pick, d);
    const e = entries.get(sig);
    if (e) { e.pick = pick; if (src === 'analyzer') e.src = 'analyzer'; return sig; }
    if (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value);
    entries.set(sig, { pick, src, narrative: null, at: 0, pending: null });
    S.registered++;
    return sig;
  }

  async function callClaude(fx, structured) {
    const body = {
      model, max_tokens: maxTokens, thinking: { type: 'disabled' }, system: SYSTEM,
      messages: [{ role: 'user', content: `Facts (JSON):\n${JSON.stringify(fx)}` }],
      ...(structured ? { output_config: { format: { type: 'json_schema', schema: SCHEMA } } } : {}),
    };
    const res = await http.post(`${base}/v1/messages`, body, { headers: { 'x-api-key': key(), 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, timeout: 20000 });
    const u = res.data && res.data.usage;
    if (u) { S.inputTokens += u.input_tokens || 0; S.outputTokens += u.output_tokens || 0; }
    const text = ((res.data && res.data.content) || []).map(b => b.text || '').join('').trim();
    const json = text.replace(/^```(?:json)?\s*|\s*```$/g, '');
    try { return JSON.parse(json); } catch (_) { return null; }
  }

  // The real reason goes to onFailure (the error log, and the owner alert for a refused key or a missing model); the page gets the fallback and the code.
  function failed(e, err) {
    const text = err?.response?.data?.error?.message || err?.message || '';
    const f = errorsLib.aiFailure(err, text);
    onFailure('narrative', err, f, text);
    return fallback(e.pick, f.code);
  }
  async function produce(e) {
    const fx = facts(e.pick);
    const k = key();
    if (!k || k.includes('your_')) return fallback(e.pick, 'ai_not_configured');
    if (callsToday >= dailyCap) { S.capped++; return fallback(e.pick, 'ai_daily_cap'); }
    callsToday++; S.calls++;
    let answer;
    try { answer = await callClaude(fx, true); }
    catch (err) {
      // An API that does not take output_config answers 400: ask once more in plain JSON. Anything else is a real failure.
      const msg = String(err?.response?.data?.error?.message || '');
      if (err?.response?.status === 400 && /output_config|format|schema/i.test(msg)) {
        try { answer = await callClaude(fx, false); }
        catch (err2) { return failed(e, err2); }
      } else return failed(e, err);
    }
    const c = check(answer, fx);
    if (c.error) { S.invalid++; onFailure('narrative', new Error(`AI narrative rejected: ${c.error}`), { code: 'ai_invalid_output', retryable: false }, c.error); return fallback(e.pick, 'ai_invalid_output'); }
    return c.narrative;
  }

  // The narrative for a registered pick, or null when the signature names no pick the server built today.
  async function narrate(sig) {
    roll();
    const e = entries.get(String(sig || ''));
    if (!e) return null;
    const fresh = e.narrative && (e.narrative.status === 'ok' || now() - e.at < FALLBACK_TTL_MS);
    if (fresh) { S.cacheHits++; return e.narrative; }
    if (e.pending) { S.cacheHits++; return e.pending; }
    e.pending = produce(e).then(n => { e.narrative = n; e.at = now(); if (n.status !== 'ok') S.fallbacks++; return n; }).finally(() => { e.pending = null; });
    return e.pending;
  }

  function stats() {
    const asks = S.calls + S.cacheHits + S.capped;
    return { ...S, callsToday, dailyCap, maxTokens, cached: entries.size, cacheHitRate: asks ? Math.round((S.cacheHits / asks) * 1000) / 10 : null };
  }
  const sourceOf = sig => { roll(); const e = entries.get(String(sig || '')); return e ? e.src : null; };
  return { register, narrate, sourceOf, stats, _entries: entries };
}

module.exports = { createNarrator, signature, facts, fallback, check, SCHEMA, LIMITS };

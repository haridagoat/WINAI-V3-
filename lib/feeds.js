// Outside data feeds (ESPN, BallDontLie, RapidAPI lineups, nba.com) called the same careful way (PLAN item 7):
//   - a timeout on every call;
//   - up to 2 retries, with exponential backoff and jitter, on the failures trying again can fix (5xx, 429, a dropped or slow connection);
//     a 4xx other than 429 is not retried, since asking again gets the same answer;
//   - an optional short cache, so the same URL asked for twice in a few seconds costs one call;
//   - a health record per feed (last success, last failure and why, counts), for the admin health view;
//   - every final failure is reported through onFailure (the server's error log), never only to the console.
// get() answers like axios (a response with .data and .status) and throws like axios on the final failure, so call sites change one word.
//
// createFeeds({ http, sleep, now, random, onFailure }): http is axios (or a stand-in in tests).

const RETRY_CODES = ['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EPIPE', 'ERR_NETWORK'];
const DEFAULTS = { retries: 2, timeout: 8000, baseDelayMs: 300, maxDelayMs: 3000, cacheMs: 0 };

// Can asking again help? 5xx, 429 and connection trouble: yes. Anything else (404, 401, a bad request, a parse error): no.
function isRetryable(err) {
  const st = err && err.response && err.response.status;
  if (st) return st === 429 || st >= 500;
  return !!(err && (RETRY_CODES.includes(err.code) || /timeout|socket hang up|network/i.test(String(err.message || ''))));
}
// How long to wait before attempt n (1-based retry): base x 2^(n-1), capped, with up to 30% jitter so many callers do not retry in step.
// A 429 that says how long to wait (Retry-After, in seconds) is honoured, within the cap.
function backoffMs(n, err, { baseDelayMs, maxDelayMs }, random = Math.random) {
  const ra = Number(err && err.response && err.response.headers && err.response.headers['retry-after']);
  const base = isFinite(ra) && ra > 0 ? ra * 1000 : baseDelayMs * 2 ** (n - 1);
  return Math.min(maxDelayMs, Math.round(base * (1 + 0.3 * random())));
}
// A short description of a failure for logs and the health view: status or error code, never a URL with keys or a response body.
function describe(err) {
  const st = err && err.response && err.response.status;
  if (st) return `HTTP ${st}`;
  return String((err && (err.code || err.message)) || 'failed').slice(0, 80);
}

function createFeeds({ http, sleep = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now(), random = Math.random, onFailure = () => {} } = {}) {
  const health = {};       // name -> { ok, fail, retried, lastOk, lastFail, lastError }
  const cache = new Map(); // key -> { at, res }
  const rec = name => (health[name] = health[name] || { ok: 0, fail: 0, retried: 0, lastOk: null, lastFail: null, lastError: null });

  async function get(name, url, config = {}, opts = {}) {
    const o = { ...DEFAULTS, ...opts };
    const cfg = { ...config, timeout: config.timeout || o.timeout };
    const key = o.cacheMs > 0 ? `${url}|${JSON.stringify(cfg.params || {})}` : null;
    if (key) { const hit = cache.get(key); if (hit && now() - hit.at < o.cacheMs) return hit.res; }
    const h = rec(name);
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await http.get(url, cfg);
        h.ok++; h.lastOk = new Date(now()).toISOString();
        if (key) { cache.set(key, { at: now(), res }); if (cache.size > 500) cache.delete(cache.keys().next().value); }
        return res;
      } catch (err) {
        // A slow host is asked again only once: each try can take the whole timeout, and a visitor is waiting.
        const slow = !(err && err.response) && /ECONNABORTED|ETIMEDOUT/.test(String(err && err.code)) || /timeout/i.test(String(err && err.message));
        if (attempt < (slow ? Math.min(1, o.retries) : o.retries) && isRetryable(err)) { h.retried++; await sleep(backoffMs(attempt + 1, err, o, random)); continue; }
        h.fail++; h.lastFail = new Date(now()).toISOString(); h.lastError = describe(err);
        err.feed = name; err.feedReported = true;
        try { onFailure(name, err, describe(err)); } catch (_) { /* reporting must never turn one failure into two */ }
        throw err;
      }
    }
  }
  // For a failure that did not come through get() (a parse error, a helper process): recorded the same way.
  function fail(name, err) {
    if (err && err.feedReported) return;                                  // get() already counted and reported this one
    const h = rec(name);
    h.fail++; h.lastFail = new Date(now()).toISOString(); h.lastError = describe(err);
    try { onFailure(name, err, describe(err)); } catch (_) { /* see above */ }
  }
  return { get, fail, health: () => JSON.parse(JSON.stringify(health)), clearCache: () => cache.clear() };
}

// The error shape every NBA route answers with (PLAN.md, ApiError): { error, code, retryable, source }.
function apiError(message, code, { retryable = false, source = null } = {}) {
  return { error: String(message || 'Something went wrong.'), code: String(code || 'error'), retryable: !!retryable, source: source || null };
}
// A feed failure as an ApiError for the page: which feed, whether trying again can help, in words a visitor can act on.
const FEED_LABEL = { espn: 'ESPN', bdl: 'BallDontLie', lineups: 'the lineups feed', nba_bridge: 'nba.com', odds: 'the odds feed' };
function feedApiError(err, fallbackSource) {
  const source = (err && err.feed) || fallbackSource || null;
  const label = FEED_LABEL[source] || 'A data source';
  const retryable = isRetryable(err);
  return apiError(`${label} is not answering.${retryable ? ' Try again in a moment.' : ''}`, 'feed_unavailable', { retryable, source });
}

module.exports = { createFeeds, isRetryable, backoffMs, describe, apiError, feedApiError, DEFAULTS };

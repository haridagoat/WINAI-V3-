// The NBA pick card (PLAN item 8): one card that reads the locked pick schema (MODEL.md, "Locked schema", schemaVersion 1) and shows
//   - the line against the projection, on one scale;
//   - the edge (projection minus line), coloured green for an over and red for an under, and neutral when the pick is not a PLAY;
//   - a confidence meter: the called side's chance of winning (confVersion 3), or the old score, labelled as a score, on older picks;
//   - factor chips (factors[]): the ones for the call first, marked, the ones against after;
//   - risk flags (risk_flags[]), highest severity first;
//   - the PLAY badge with its reason;
//   - the narrative (4c) collapsed by default, falling back to the PLAY reason.
// Pure: render(pick, opts) returns HTML text and touches nothing else. Every value from the server is escaped.
// Loaded by public/index.html (window.PickCard) and required by test/pickcard.test.js.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PickCard = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = x => (typeof x === 'number' && isFinite(x) ? x : (x != null && x !== '' && isFinite(Number(x)) ? Number(x) : null));
  const fmt = (x, d = 1) => (num(x) == null ? '–' : Number(num(x).toFixed(d)).toString());
  const signed = (x, d = 1) => (num(x) == null ? '–' : `${num(x) > 0 ? '+' : num(x) < 0 ? '−' : ''}${Math.abs(num(x)).toFixed(d)}`);
  const STAT = { points: 'PTS', rebounds: 'REB', assists: 'AST', threes: '3PM', pra: 'PRA', points_rebounds: 'P+R', points_assists: 'P+A', rebounds_assists: 'R+A', steals: 'STL', blocks: 'BLK', turnovers: 'TOV' };
  const SEV_ORDER = { high: 0, medium: 1, low: 2 };

  // Where the line and the projection sit on one scale (0-100 % of the bar), with a little room either side.
  function scale(line, proj) {
    const l = num(line), p = num(proj);
    if (l == null || p == null) return null;
    const lo = Math.min(l, p), hi = Math.max(l, p), pad = Math.max((hi - lo) * 0.6, Math.max(hi, 1) * 0.08);
    const a = Math.max(0, lo - pad), b = hi + pad, at = v => Math.round(((v - a) / (b - a)) * 1000) / 10;
    return { min: a, max: b, line: at(l), proj: at(p) };
  }
  // The colour class of the edge: green over, red under, neutral when it is not a PLAY (below the play threshold).
  function edgeTone(pick) {
    if (!pick || pick.play !== true) return 'neutral';
    const side = String(pick.direction || '').toUpperCase();
    return side === 'OVER' ? 'over' : side === 'UNDER' ? 'under' : 'neutral';
  }
  // The confidence to show: v3 is a chance (0-100); anything older is the old 25-97 score and is labelled as such, never as a chance.
  function confidenceOf(pick) {
    const c = num(pick && pick.confidence);
    if (c == null) return null;
    const isChance = Number(pick.confVersion) === 3;
    return { value: Math.max(0, Math.min(100, Math.round(c))), isChance, label: isChance ? 'Chance this side wins' : 'Confidence score' };
  }
  function factorChips(pick) {
    const side = String(pick.direction || '').toLowerCase();
    const fs = Array.isArray(pick.factors) ? pick.factors.filter(f => f && f.label) : [];
    const forIt = fs.filter(f => f.favors === side), against = fs.filter(f => f.favors && f.favors !== side);
    const chip = (f, isFor) => {
      const w = num(f.weight), v = num(f.value);
      const detail = v != null ? ` ${signed(v)}` : w != null && w >= 0.5 ? ' · strong' : '';
      return `<li class="pc-chip ${isFor ? 'pc-for' : 'pc-against'}"><span class="pc-chip-mark" aria-hidden="true">${isFor ? '✓' : '✕'}</span><span class="pc-sr">${isFor ? 'For the pick:' : 'Against the pick:'} </span>${esc(f.label)}${esc(detail)}</li>`;
    };
    if (!forIt.length && !against.length) return '<p class="pc-none">No strong factors either way.</p>';
    return `<ul class="pc-chips" aria-label="Factors">${forIt.map(f => chip(f, true)).join('')}${against.map(f => chip(f, false)).join('')}</ul>`;
  }
  function riskFlags(pick) {
    const rs = (Array.isArray(pick.risk_flags) ? pick.risk_flags : []).filter(r => r && r.label).slice().sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3));
    if (!rs.length) return '';
    return `<ul class="pc-risks" aria-label="Risks">${rs.map(r => `<li class="pc-risk pc-sev-${esc(['high', 'medium', 'low'].includes(r.severity) ? r.severity : 'low')}"><span class="pc-sev">${esc(r.severity || 'low')}</span> ${esc(r.label)}</li>`).join('')}</ul>`;
  }
  // The narrative (4c): { status, summary, for[], against[], watch }. Collapsed by default. Until it arrives, the PLAY reason stands in, and
  // a pick with a narrativeSig carries it on the <details> so the page can fetch the narrative the first time it is opened.
  function narrativeBody(n, playReason) {
    if (n && n.status !== 'unavailable' && (n.summary || (n.for && n.for.length) || (n.against && n.against.length))) {
      const list = (h, xs) => (Array.isArray(xs) && xs.length ? `<p class="pc-nh">${h}</p><ul>${xs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
      return `${n.summary ? `<p>${esc(n.summary)}</p>` : ''}${list('For', n.for)}${list('Against', n.against)}${n.watch ? `<p class="pc-nh">Watch</p><p>${esc(n.watch)}</p>` : ''}${n.status === 'fallback' ? '<p class="pc-auto">Auto-generated from the factors above (the AI write-up was not available).</p>' : ''}`;
    }
    return playReason ? `<p>${esc(playReason)}</p>` : '<p class="pc-none">No write-up for this pick.</p>';
  }
  function narrative(pick) {
    const n = pick.narrative, sig = !n && /^[0-9a-f]{16}$/.test(String(pick.narrativeSig || '')) ? pick.narrativeSig : null;
    if (!n && !sig && !pick.playReason) return '';
    return `<details class="pc-why"${sig ? ` data-sig="${sig}"` : ''}><summary>Why this pick</summary><div class="pc-why-body" aria-live="polite">${narrativeBody(n, pick.playReason)}</div></details>`;
  }

  function render(pick, opts = {}) {
    if (!pick || typeof pick !== 'object') return '';
    const side = String(pick.direction || '').toUpperCase();
    const line = num(pick.line), proj = num(pick.projection);
    const edge = num(pick.edge) != null ? num(pick.edge) : line != null && proj != null ? proj - line : null;
    const tone = edgeTone(pick), conf = confidenceOf(pick), sc = scale(line, proj);
    const stat = STAT[pick.propType] || String(pick.propType || '').toUpperCase();
    const ev = num(pick.realEdge && pick.realEdge.expectedValue);
    const head = `${opts.showPlayer && pick.player ? `<span class="pc-player">${esc(pick.player)}</span>` : ''}<span class="pc-call">${esc(side || 'NO CALL')} ${esc(fmt(line))} ${esc(stat)}</span>${pick.book ? `<span class="pc-book">${esc(pick.book)}</span>` : ''}`;
    const badge = pick.play === true ? '<span class="pc-badge pc-play">PLAY</span>' : '<span class="pc-badge pc-lean">LEAN</span>';
    const bar = sc ? `<div class="pc-scale" role="img" aria-label="Line ${esc(fmt(line))}, projection ${esc(fmt(proj))}">
        <div class="pc-track"></div>
        <div class="pc-gap pc-${tone}" style="left:${Math.min(sc.line, sc.proj)}%;width:${Math.abs(sc.proj - sc.line)}%"></div>
        <div class="pc-mark pc-line" style="left:${sc.line}%"><span>Line ${esc(fmt(line))}</span></div>
        <div class="pc-mark pc-proj" style="left:${sc.proj}%"><span>Proj ${esc(fmt(proj))}</span></div>
      </div>` : '<p class="pc-none">No projection for this line.</p>';
    const meter = conf ? `<div class="pc-conf"><div class="pc-conf-h"><span>${esc(conf.label)}</span><b>${conf.value}${conf.isChance ? '%' : ''}</b></div>
        <div class="pc-meter" role="meter" aria-label="${esc(conf.label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${conf.value}"><div class="pc-fill" style="width:${conf.value}%"></div></div></div>` : '';
    return `<article class="pick-card pc-tone-${tone}" aria-label="${esc(side)} ${esc(fmt(line))} ${esc(stat)} pick">
      <div class="pc-head">${head}${badge}</div>
      <div class="pc-nums">
        <div class="pc-num"><span>Projection</span><b>${esc(fmt(proj))}</b></div>
        <div class="pc-num pc-edge pc-${tone}"><span>Edge</span><b>${esc(signed(edge))}</b></div>
        <div class="pc-num"><span>EV at price</span><b>${ev == null ? '–' : esc(signed(ev * 100))}${ev == null ? '' : '%'}</b></div>
      </div>
      ${bar}
      ${meter}
      ${factorChips(pick)}
      ${riskFlags(pick)}
      ${narrative(pick)}
    </article>`;
  }

  // Loading, empty and error states for the places a card appears. err is the page's error (message, code, retryable, source).
  function loading(label = 'Loading picks') { return `<div class="pc-skel" role="status" aria-live="polite"><span class="pc-sr">${esc(label)}</span><div class="pc-skel-row w60"></div><div class="pc-skel-row w90"></div><div class="pc-skel-row w40"></div></div>`; }
  function empty(text = 'No NBA lines posted yet for today.') { return `<div class="pc-empty" role="status">${esc(text)}</div>`; }
  function error(err, retryAttr = '') {
    const e = err || {}, retry = e.retryable !== false;
    const src = { espn: 'ESPN', bdl: 'BallDontLie', lineups: 'the lineups feed', nba_bridge: 'nba.com', ai: 'the AI service', odds: 'the odds feed' }[e.source];
    return `<div class="pc-error" role="alert"><b>${esc(e.message || e.error || 'Could not load this.')}</b>${src ? `<span>Source: ${esc(src)}</span>` : ''}${retry && retryAttr ? `<button type="button" class="err-btn" ${retryAttr}>Try again</button>` : ''}</div>`;
  }

  return { render, narrativeBody, loading, empty, error, scale, edgeTone, confidenceOf, esc };
});

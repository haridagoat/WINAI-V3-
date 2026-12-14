// The NBA pick card (PLAN item 8): one card that reads the locked pick schema (MODEL.md, "Locked schema", schemaVersion 1) and shows
//   - the line against the projection, on one scale;
//   - the line and the projection as the largest numbers, with the edge (projection minus line) beside them on the five-step scale of
//     design/DESIGN.md: strong (a PLAY) or lean (not a PLAY) toward the over (blue, ↑) or the under (violet, ↓), or neutral;
//   - a confidence meter: the called side's chance of winning with its level (confVersion 3), or the old score, labelled as a score, on older picks;
//   - the expected value at the price, and the price and book;
//   - factor chips (factors[]): the ones for the call first, marked, the ones against after; projection drivers in plain words;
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
  const fmt = (x, d = 1) => (num(x) == null ? '–' : num(x).toFixed(d));   // one decimal, always: 3.0, not 3 (DESIGN.md §2)
  const signed = (x, d = 1) => (num(x) == null ? '–' : `${num(x) > 0 ? '+' : num(x) < 0 ? '−' : ''}${Math.abs(num(x)).toFixed(d)}`);
  const STAT = { points: 'PTS', rebounds: 'REB', assists: 'AST', threes: '3PM', pra: 'PRA', points_rebounds: 'P+R', points_assists: 'P+A', rebounds_assists: 'R+A', steals: 'STL', blocks: 'BLK', turnovers: 'TOV' };
  const SEV_ORDER = { high: 0, medium: 1, low: 2 };
  // Projection drivers (lib/projection.js labels, ids made by lib/play.js) in plain words. An unknown id keeps its own label, in sentence case.
  const DRIVER_LABEL = {
    drv_regression_toward_season_baseline: 'Back to season form', drv_projected_minutes_vs_baseline: 'Projected minutes', drv_projected_minutes_vs_recent_avg: 'Minutes vs recent games',
    drv_pace_environment: 'Game pace', drv_usage_rate_teammate_role: 'Usage (role, teammates)', drv_opponent_shooting_efficiency_allowed: 'Opponent shooting allowed',
    drv_opponent_free_throw_rate_allowed: 'Opponent free throws allowed', drv_opponent_matchup: 'Opponent matchup', drv_opponent_allowed_to_this_position: 'Opponent vs his position',
    drv_game_context_total_spread_rest: 'Game script', drv_combined_adjustment_sanity_cap: 'Adjustment cap', drv_learned_bias_correction: 'Model bias correction',
  };
  const sentence = t => { const x = String(t || ''); return x.charAt(0).toUpperCase() + x.slice(1); };
  function factorLabel(f) {
    if (f.source !== 'driver' && !/^drv_/.test(String(f.id || ''))) return String(f.label);
    const id = String(f.id || '');
    return DRIVER_LABEL[id] || (/^drv_h2h_blend/.test(id) ? 'Head-to-head history' : sentence(f.label));
  }
  // Confidence v3 levels, on the bands /api/clv already reports (DESIGN.md §1).
  const confLevel = c => (c < 50 ? 'low' : c < 55 ? 'fair' : c < 60 ? 'good' : 'high');
  const LEVEL_WORD = { low: 'Low', fair: 'Fair', good: 'Good', high: 'High' };
  const money = x => (num(x) == null ? '' : `${num(x) > 0 ? '+' : '−'}${Math.abs(num(x))}`);

  // Where the line and the projection sit on one scale (0-100 % of the bar), with a little room either side.
  function scale(line, proj) {
    const l = num(line), p = num(proj);
    if (l == null || p == null) return null;
    const lo = Math.min(l, p), hi = Math.max(l, p), pad = Math.max((hi - lo) * 0.6, Math.max(hi, 1) * 0.08);
    const a = Math.max(0, lo - pad), b = hi + pad, at = v => Math.round(((v - a) / (b - a)) * 1000) / 10;
    return { min: a, max: b, line: at(l), proj: at(p) };
  }
  // The direction of a PLAY: over, under, or neutral when it is not a PLAY (below the play threshold).
  function edgeTone(pick) {
    if (!pick || pick.play !== true) return 'neutral';
    const side = String(pick.direction || '').toUpperCase();
    return side === 'OVER' ? 'over' : side === 'UNDER' ? 'under' : 'neutral';
  }
  // The edge's step on DESIGN.md's five-step scale. It reads the model's own flags only (the side and PLAY), never a new threshold:
  // strong-over / strong-under for a PLAY, lean-over / lean-under for a call that is not a PLAY, neutral with no call or an edge of 0.0.
  function edgeStep(pick, edge) {
    const side = String((pick && pick.direction) || '').toUpperCase();
    if ((side !== 'OVER' && side !== 'UNDER') || (edge != null && Math.round(edge * 10) === 0)) return 'neutral';
    return `${pick.play === true ? 'strong' : 'lean'}-${side.toLowerCase()}`;
  }
  // The confidence to show: v3 is a chance (0-100); anything older is the old 25-97 score and is labelled as such, never as a chance.
  function confidenceOf(pick) {
    const c = num(pick && pick.confidence);
    if (c == null) return null;
    const isChance = Number(pick.confVersion) === 3;
    const value = Math.max(0, Math.min(100, Math.round(c * 10) / 10));   // one decimal, as on the Board and the Top 3 cards
    return { value, isChance, label: isChance ? 'Chance to win' : 'Confidence score', level: isChance ? confLevel(value) : null };
  }
  function factorChips(pick) {
    const side = String(pick.direction || '').toLowerCase();
    const fs = Array.isArray(pick.factors) ? pick.factors.filter(f => f && f.label) : [];
    const forIt = fs.filter(f => f.favors === side), against = fs.filter(f => f.favors && f.favors !== side);
    const chip = (f, isFor) => {
      const w = num(f.weight), v = num(f.value), strong = v == null && w != null && w >= 0.5;
      const detail = v != null ? ` ${signed(v)} proj` : '';
      return `<li class="pc-chip ${isFor ? 'pc-for' : 'pc-against'}"><span class="pc-chip-mark" aria-hidden="true">${isFor ? '✓' : '✕'}</span><span class="pc-sr">${isFor ? 'For the pick:' : 'Against the pick:'} </span>${strong ? '<span class="pc-dot" aria-hidden="true"></span>' : ''}${esc(factorLabel(f))}${esc(detail)}${strong ? '<span class="pc-sr"> (strong)</span>' : ''}</li>`;
    };
    if (!forIt.length && !against.length) return '<p class="pc-none">No strong factors either way.</p>';
    // At most three of each in view; the rest one tap away (DESIGN.md §4.1).
    const shown = [...forIt.slice(0, 3).map(f => chip(f, true)), ...against.slice(0, 3).map(f => chip(f, false))];
    const rest = [...forIt.slice(3).map(f => chip(f, true)), ...against.slice(3).map(f => chip(f, false))];
    return `<ul class="pc-chips" aria-label="Factors">${shown.join('')}</ul>${rest.length ? `<details class="pc-morechips"><summary>+${rest.length} more</summary><ul class="pc-chips" aria-label="More factors">${rest.join('')}</ul></details>` : ''}`;
  }
  function riskFlags(pick) {
    const rs = (Array.isArray(pick.risk_flags) ? pick.risk_flags : []).filter(r => r && r.label).slice().sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3));
    if (!rs.length) return '';
    const sev = r => (['high', 'medium', 'low'].includes(r.severity) ? r.severity : 'low');
    return `<ul class="pc-risks" aria-label="Risks">${rs.map(r => `<li class="pc-risk pc-sev-${sev(r)}"><span class="pc-sev">${sev(r) === 'high' ? '! ' : ''}${sev(r)}</span> ${esc(r.label)}</li>`).join('')}</ul>`;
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
    const step = edgeStep(pick, edge), conf = confidenceOf(pick), sc = scale(line, proj);
    const stat = STAT[pick.propType] || String(pick.propType || '').toUpperCase();
    const ev = num(pick.realEdge && pick.realEdge.expectedValue), price = num(pick.realEdge && pick.realEdge.price);
    const dir = side === 'OVER' ? 'over' : side === 'UNDER' ? 'under' : 'none', arrow = dir === 'over' ? '↑' : dir === 'under' ? '↓' : '';
    // The header: who (on the Board), the call in its direction colour, and PLAY. Not a PLAY needs no badge: its absence says it.
    const head = `${opts.showPlayer && pick.player ? `<span class="pc-player">${esc(pick.player)}</span>` : ''}<span class="pc-call pc-dir-${dir}">${arrow ? `<span aria-hidden="true">${arrow}</span> ` : ''}${esc(side || 'NO CALL')} ${esc(fmt(line))} ${esc(stat)}</span>`;
    const badge = pick.play === true ? '<span class="pc-badge pc-play">PLAY</span>' : '';
    const bar = sc ? `<div class="pc-scale" role="img" aria-label="Line ${esc(fmt(line))}, projection ${esc(fmt(proj))}">
        <div class="pc-track"></div>
        <div class="pc-gap pc-${step}" style="left:${Math.min(sc.line, sc.proj)}%;width:${Math.round(Math.abs(sc.proj - sc.line) * 10) / 10}%"></div>
        <div class="pc-mark pc-line" style="left:${sc.line}%"><span>Line ${esc(fmt(line))}</span></div>
        <div class="pc-mark pc-proj" style="left:${sc.proj}%"><span>Proj ${esc(fmt(proj))}</span></div>
      </div>` : '<p class="pc-none">No projection for this line.</p>';
    const meter = conf ? `<div class="pc-conf"><span class="pc-k">${esc(conf.label)}</span>
        <div class="pc-meter" role="meter" aria-label="${esc(conf.label)}${conf.isChance ? `, ${conf.value.toFixed(1)} percent, ${LEVEL_WORD[conf.level].toLowerCase()}` : `, ${conf.value.toFixed(1)}`}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${conf.value}"><div class="pc-fill pc-lv-${conf.level || 'fair'}" style="width:${conf.value}%"></div></div>
        <b>${conf.value.toFixed(1)}${conf.isChance ? '%' : ''}</b>${conf.isChance ? `<span class="pc-lv">${LEVEL_WORD[conf.level]}</span>` : ''}</div>` : '';
    const priceTxt = price != null ? `<span class="pc-price">${esc(money(price))}${pick.book ? ` ${esc(pick.book)}` : ''}</span>` : pick.book ? `<span class="pc-price">${esc(pick.book)}</span>` : '';
    return `<article class="pick-card pc-tone-${edgeTone(pick)}" aria-label="${esc(side)} ${esc(fmt(line))} ${esc(stat)} pick"><div class="pc-in">
      <div class="pc-head">${head}${badge}</div>
      <div class="pc-main">
        <div class="pc-nums">
          <div class="pc-hero"><span>Line</span><b>${esc(fmt(line))}</b></div>
          <span class="pc-arrow" aria-hidden="true">→</span>
          <div class="pc-hero pc-hero-proj"><span>Projection</span><b>${esc(fmt(proj))}</b></div>
          <div class="pc-edge pc-${step}" title="Edge: the projection minus the line"><span>Edge</span>${step === 'neutral' ? '' : `<i aria-hidden="true">${arrow}</i>`}<b>${esc(signed(edge))}</b></div>
        </div>
        ${bar}
        ${meter}
        <div class="pc-money"><span>EV at price</span><b class="${ev == null ? '' : ev >= 0 ? 'pc-pos' : 'pc-neg'}">${ev == null ? '–' : esc(signed(ev * 100))}${ev == null ? '' : '%'}</b>${priceTxt}</div>
      </div>
      <div class="pc-side">
        ${factorChips(pick)}
        ${riskFlags(pick)}
      </div>
      ${narrative(pick)}
    </div></article>`;
  }

  // Loading, empty and error states for the places a card appears. err is the page's error (message, code, retryable, source).
  // Loading says what is loading in words, never blank boxes alone (DESIGN.md §4).
  function loading(label = 'Loading picks') { return `<div class="pc-skel" role="status" aria-live="polite"><p class="pc-loadtxt"><span class="pc-spin" aria-hidden="true"></span>${esc(label)}…</p><div class="pc-skel-row w60"></div><div class="pc-skel-row w90"></div><div class="pc-skel-row w40"></div></div>`; }
  function empty(text = 'No NBA lines posted yet for today.') { return `<div class="pc-empty" role="status">${esc(text)}</div>`; }
  function error(err, retryAttr = '') {
    const e = err || {}, retry = e.retryable !== false;
    const src = { espn: 'ESPN', bdl: 'BallDontLie', lineups: 'the lineups feed', nba_bridge: 'nba.com', ai: 'the AI service', odds: 'the odds feed' }[e.source];
    return `<div class="pc-error" role="alert"><b>${esc(e.message || e.error || 'Could not load this.')}</b>${src ? `<span>Source: ${esc(src)}</span>` : ''}${retry && retryAttr ? `<button type="button" class="err-btn" ${retryAttr}>Try again</button>` : ''}</div>`;
  }

  return { render, narrativeBody, loading, empty, error, scale, edgeTone, edgeStep, confidenceOf, factorLabel, esc };
});

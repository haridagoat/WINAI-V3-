// The simple, readable signals behind the "For this pick" / "Against this pick" lists on the analyzer, and the agreement score built from them.
// One copy of the rules, used by the page (public/index.html) and by the server (the slate scan records each logged pick's agreement score),
// so what a visitor sees and what gets recorded can never drift apart. Pure: no network, no page, no server state.
//
// A signal "favors" over or under (or is a reliability risk that favors neither). Each has a weight from 0 to 1.
// The model decides the side (projection against the line); these signals only describe how much of the plain evidence points the same way.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WinSignals = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SCORING = ['points', 'pra', 'pr', 'pa', '3pm'];
  const STATKEY = { points: 'pts', rebounds: 'reb', assists: 'ast', '3pm': 'fg3m', steals: 'stl', blocks: 'blk' };
  const COMBO = { pra: ['pts', 'reb', 'ast'], pr: ['pts', 'reb'], pa: ['pts', 'ast'], ra: ['reb', 'ast'] };
  const MIN_WEIGHT = 0.12;          // a signal lighter than this is not shown or counted
  const EV_TRUST_LIMIT = 15;        // an expected value this large (percent) is more often model error than a real mispricing

  const ord = n => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
  const f1 = n => (Math.round(n * 10) / 10).toString();
  const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
  const sd = a => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); };

  // One game's value for a prop (a points + rebounds prop adds the two), from a game-log row.
  function statValue(g, propType) {
    const combo = COMBO[propType];
    if (combo) return combo.reduce((s, k) => s + (parseFloat(g[k]) || 0), 0);
    return parseFloat(g[STATKEY[propType] || 'pts']) || 0;
  }
  // A season-average object's value for a prop, or null when a part of it is missing.
  function propAvg(obj, propType) {
    if (!obj) return null;
    const keys = COMBO[propType] || [STATKEY[propType] || 'pts'];
    let s = 0;
    for (const k of keys) { const v = parseFloat(obj[k]); if (!isFinite(v)) return null; s += v; }
    return s;
  }

  // inp: {
  //   propType, line, projection, edge (projection minus line), league, opp (the opponent's short name), totalTeams,
  //   vals10, vals5 (the prop's value in each of the last games, newest first), season (season average for the prop, or null),
  //   h2h: { avg, games, trend } or null,
  //   ranks: { defRating, oppReb, oppAst, pace } (1 = toughest / fastest) or null, defRatingValue, paceValue,
  //   projectedMinutes, baselineMinutes, usage (the model's usage driver, in stat units, or null),
  //   spread, total, isB2B, form ('HOT' | 'COLD' | other),
  //   propLines: { softestLine, softestBook, consensusLine, bookCount } or null,
  //   ev (expected value as a fraction, or null),
  //   cb: { minutes, depth, coverage } (the model's confidence parts) or null
  // }
  // Returns { side, facts, key, risk, agreement }.
  function collectSignals(inp) {
    const L = parseFloat(inp.line), proj = parseFloat(inp.projection), edge = Number(inp.edge);
    const propType = inp.propType;
    const side = edge >= 0 ? 'over' : 'under', oppSide = side === 'over' ? 'under' : 'over';
    const T = inp.totalTeams || 30;
    const opp = inp.opp || 'The opponent';
    const vals10 = (inp.vals10 || []).filter(v => isFinite(v)), vals5 = (inp.vals5 || []).filter(v => isFinite(v));
    const avg10 = mean(vals10), avg5 = vals5.length >= 3 ? mean(vals5) : null;
    const facts = [];
    const add = (favors, id, title, text, w) => facts.push({ favors, id, title, text, w: Math.max(0, Math.min(1, w)) });
    const ranks = inp.ranks || {};

    // Hit rate against the line
    if (vals10.length >= 5 && L > 0) {
      const n = vals10.length, o = vals10.filter(v => v > L).length, u = vals10.filter(v => v < L).length;
      const tail = ` Average ${f1(avg10)}${avg5 != null ? `, last 5 ${f1(avg5)}` : ''}.`;
      if (o / n >= 0.6) add('over', 'hit', `Clears the line ${o} of ${n}`, `More than ${f1(L)} in ${o} of the last ${n} games.${tail}`, (o / n - 0.5) * 2);
      else if (u / n >= 0.6) add('under', 'hit', `Stays under ${u} of ${n}`, `Under ${f1(L)} in ${u} of the last ${n} games.${tail}`, (u / n - 0.5) * 2);
    }
    // Season average against the line
    const season = inp.season;
    if (season != null && L > 0) {
      const rel = (season - L) / L;
      if (Math.abs(rel) >= 0.04) add(rel > 0 ? 'over' : 'under', 'season', rel > 0 ? 'Line below season average' : 'Line above season average',
        `Season average ${f1(season)} is ${f1(Math.abs(season - L))} ${rel > 0 ? 'above' : 'below'} the line.`, Math.abs(rel) * 6);
    }
    // Opponent defense (stat-appropriate rank; 1 = toughest)
    const defKey = SCORING.includes(propType) ? 'defRating' : propType === 'rebounds' ? 'oppReb' : propType === 'assists' ? 'oppAst' : null;
    const dr = defKey ? ranks[defKey] : null, defLabel = defKey === 'defRating' ? 'defensive rating' : defKey === 'oppReb' ? 'rebounds allowed' : 'assists allowed';
    if (dr) {
      const rt = defKey === 'defRating' && inp.defRatingValue != null ? ` (${inp.defRatingValue})` : '';
      if (dr <= 5) add('under', 'def', 'Tough defense', `${opp} rank ${ord(dr)} of ${T} in ${defLabel}${rt}.`, (6 - dr) / 5 * 0.9);
      else if (dr > T - 5) add('over', 'def', 'Soft defense', `${opp} rank ${ord(dr)} of ${T} in ${defLabel}${rt}.`, (dr - (T - 5)) / 5 * 0.9);
    }
    // Pace (1 = fastest)
    if (ranks.pace && !['steals', 'blocks'].includes(propType)) {
      const pc = inp.paceValue != null ? ` (${(+inp.paceValue).toFixed(1)})` : '';
      if (ranks.pace <= 3) add('over', 'pace', 'Fast pace', `${opp} rank ${ord(ranks.pace)} of ${T} in pace${pc}, which adds possessions.`, 0.5);
      else if (ranks.pace >= T - 2) add('under', 'pace', 'Slow pace', `${opp} rank ${ord(ranks.pace)} of ${T} in pace${pc}. Fewer possessions trims volume.`, 0.5);
    }
    // Head to head
    const h2h = inp.h2h, h2hAvg = h2h ? h2h.avg : null;
    if (h2h && h2h.games >= 3 && h2hAvg != null && L > 0) {
      const rel = (h2hAvg - L) / L;
      if (Math.abs(rel) >= 0.05) add(rel > 0 ? 'over' : 'under', 'h2h', rel > 0 ? 'Strong against this team' : 'Down against this team',
        `${f1(h2hAvg)} per game in ${h2h.games} meetings${h2h.trend ? `, trend ${String(h2h.trend).toLowerCase()}` : ''}.`, Math.min(1, Math.abs(rel) * 5) * 0.8);
    }
    // Minutes outlook
    if (isFinite(inp.projectedMinutes) && isFinite(inp.baselineMinutes)) {
      const d = inp.projectedMinutes - inp.baselineMinutes;
      if (Math.abs(d) >= 1.5) add(d > 0 ? 'over' : 'under', 'min', d > 0 ? 'Minutes trending up' : 'Minutes trending down',
        `Projected ${f1(inp.projectedMinutes)} minutes against a ${f1(inp.baselineMinutes)}-minute baseline.`, Math.min(1, Math.abs(d) / 4));
    }
    // Usage shift from teammate absences (already limited to absences the baseline has not absorbed)
    const ud = inp.usage;
    if (ud != null && Math.abs(ud) >= 0.5) add(ud > 0 ? 'over' : 'under', 'usage', ud > 0 ? 'Usage boost' : 'Usage drop',
      `Teammate changes move the projection ${ud > 0 ? '+' : ''}${ud}.`, Math.min(1, Math.abs(ud) / 3) * 0.7);
    // Game script
    const spread = isFinite(parseFloat(inp.spread)) ? parseFloat(inp.spread) : null;
    const total = inp.total ?? null;
    if (spread != null) {
      if (Math.abs(spread) <= 4) add('over', 'script', 'Close game expected', `Spread of ${Math.abs(spread)} keeps starters on the floor${total ? `. Total ${total}` : ''}.`, 0.4);
      else if (Math.abs(spread) >= 10) add('under', 'script', 'Blowout risk', `Spread of ${Math.abs(spread)} raises the chance starters sit late${total ? `. Total ${total}` : ''}.`, Math.min(1, (Math.abs(spread) - 8) / 8));
    }
    if (inp.isB2B) add('under', 'b2b', 'Back-to-back', 'Second night in a row, which usually trims minutes and efficiency.', 0.6);
    if (inp.form === 'HOT') add('over', 'form', 'Hot streak', 'Recent scoring is running above the 10-game average.', 0.3);
    else if (inp.form === 'COLD') add('under', 'form', 'Cold streak', 'Recent scoring is running below the 10-game average.', 0.3);
    const pl = inp.propLines;
    if (side === 'over' && pl && pl.softestLine != null && pl.consensusLine != null && pl.bookCount >= 3 && pl.consensusLine - pl.softestLine >= 0.5)
      add('over', 'soft', 'Soft line', `Best price is ${f1(pl.softestLine)} at ${pl.softestBook}; the ${pl.bookCount}-book consensus is ${f1(pl.consensusLine)}.`, 0.4);

    // Reliability risks (not tied to a side)
    if (vals10.length >= 5 && avg10 > 0) {
      const s = sd(vals10), cv = s / avg10;
      if (cv >= 0.28) add('risk', 'swing', 'Wide swings', `Ranged ${f1(Math.min(...vals10))} to ${f1(Math.max(...vals10))} over ${vals10.length} games (std dev ${f1(s)}). One quiet night flips the result.`, Math.min(1, cv / 0.5));
    }
    if (pl && pl.consensusLine != null && pl.bookCount >= 2 && isFinite(proj)) {
      const gap = proj - pl.consensusLine;
      if (Math.abs(gap) >= Math.max(2, 0.1 * pl.consensusLine)) add('risk', 'market', 'Far from the market', `The model says ${f1(proj)}; the ${pl.bookCount}-book consensus is ${f1(pl.consensusLine)}. Books may know about news the model does not.`, Math.min(1, Math.abs(gap) / (0.3 * pl.consensusLine)));
    }
    if (avg10 > 0 && isFinite(proj) && Math.abs(proj - avg10) / avg10 >= 0.12)
      add('risk', 'history', 'Projection away from recent form', `The model says ${f1(proj)}, against ${f1(avg10)} over the last ${vals10.length} games${h2hAvg != null && h2h && h2h.games >= 3 ? ` and ${f1(h2hAvg)} against ${opp}` : ''}.`, Math.min(1, Math.abs(proj - avg10) / avg10 * 4));
    const cb = inp.cb || {};
    if (cb.minutes != null && cb.minutes < 0.35) add('risk', 'minstab', 'Unstable minutes', 'Playing time has varied a lot recently, so the volume is harder to pin down.', 0.6);
    if (cb.depth != null && cb.depth < 0.5) add('risk', 'sample', 'Small sample', 'Few games back the baseline, so it can move quickly.', 0.6);
    if (cb.coverage != null && cb.coverage < 0.55) add('risk', 'coverage', 'Missing data feeds', 'Some data sources were unavailable, so parts of the model fell back to defaults.', 0.5);
    if (inp.ev != null && inp.ev * 100 >= EV_TRUST_LIMIT) add('risk', 'bigedge', 'Edge looks too large', 'A gap this big is more often the model being overconfident than a real mispricing.', 0.8);

    const key = facts.filter(f => f.favors === side && f.w >= MIN_WEIGHT).sort((a, b) => b.w - a.w).slice(0, 4);
    const risk = facts.filter(f => (f.favors === oppSide || f.favors === 'risk') && f.w >= MIN_WEIGHT).sort((a, b) => b.w - a.w).slice(0, 5);
    return { side, facts, key, risk, agreement: agreementOf(facts, side) };
  }

  // How much of the plain evidence points the same way as the pick. Only side-specific signals count (a reliability risk favors neither side).
  //   forW      total weight of the signals for the pick's side
  //   againstW  total weight of the signals for the other side
  //   label     'few'      too little to say anything (under 0.3 in all)
  //             'agree'    the signals against are under half of those for
  //             'mixed'    the signals against are at least half of those for
  //             'conflict' the signals against outweigh those for
  function agreementOf(facts, side) {
    const oppSide = side === 'over' ? 'under' : 'over';
    const sum = s => facts.filter(f => f.favors === s && f.w >= MIN_WEIGHT);
    const forList = sum(side), againstList = sum(oppSide);
    const forW = forList.reduce((s, f) => s + f.w, 0), againstW = againstList.reduce((s, f) => s + f.w, 0);
    const round = x => Math.round(x * 100) / 100;
    const label = forW + againstW < 0.3 ? 'few' : againstW > forW ? 'conflict' : againstW >= 0.5 * forW ? 'mixed' : 'agree';
    return { v: 1, label, forW: round(forW), againstW: round(againstW), forN: forList.length, againstN: againstList.length, for: forList.map(f => f.id), against: againstList.map(f => f.id) };
  }

  return { collectSignals, agreementOf, statValue, propAvg, MIN_WEIGHT, EV_TRUST_LIMIT };
});

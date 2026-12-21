// Best points matchups: tonight's players whose matchup and role point to a bigger scoring night than usual. Pure: everything comes in as data.
//
// What goes into the ranking, and why (replay lab, 2024-25 and 2025-26, 23,529 games by players at 20+ minutes and 8+ points, each game
// judged only on games before it): a defense that gives up a lot of points to the player's position (top fifth beat their usual level 50.8%
// vs 45.2% for the bottom fifth) and rising minutes (51.1% vs 44.8%) both mattered. A scoring streak on its own did not, but a streak against a
// soft defense did (54.1%). The last-3-vs-last-10 "hot" tag showed nothing, so it is not used. All of this is against the player's own usual
// level, not the sportsbook line, which may already include it: the list is graded against the line before anyone should lean on it.
//
// Rebounds and assists (same lab, Dec 18 2026; rebounds 21,772 games at 3+, assists 17,814 at 2+; top fifth vs bottom fifth, held in both seasons):
//   rebounds: rising minutes 49.1% vs 42.0%; a defense that gives up rebounds to his position 47.8% vs 43.6% (weak in 2024-25); game pace and a
//             rebounding streak showed nothing.
//   assists:  defense 49.4% vs 40.9%; minutes 49.6% vs 41.1%; pace 46.8% vs 43.5%; an assist streak showed nothing.
//   points:   pace 49.2% vs 44.7% (both seasons), so it joins the points ranking too.
// Pace is the two teams' season pace averaged, against the league's.
//
// Pts+Reb+Ast and role size (lab, Dec 21 2026; 21,468 PRA games at 15+; nightly top 5, beat his own level):
//   PRA:  defense 52.9% vs 45.8%, minutes 53.1% vs 45.8%, pace 50.5% vs 45.5%, all in both seasons. Ranked by defense 1, minutes 1, pace 0.75,
//         role 0.5 (top 5 55.4%, top 10 54.2%); a PRA streak added nothing on top of those, so it is not ranked.
//   Role size (his season average of the stat, as tonight's percentile) brings bigger players up the list at a small cost: stars beat their own
//   level less often than role players. Top 5 points 54.4% -> 52.9% at role 0.5 (typical pick 11.9 -> 14.8 points); rebounds about 50% at any
//   weight (4.8 -> 8.1 rebounds at role 1); assists 52.9% -> 52.7% at 0.5 (3.5 -> 4.6 assists). Bigger players also nearly always have a line. Rebound chances and potential assists (nba.com tracking, this season
// only, about 500 games a fifth) are shown on the card but not ranked: potential assists hinted (50.8% vs 43.4%), rebound chances did not.

const dvp = require('./dvp');
const gtNorm = require('./gametrack').norm;

const SHRINK_GAMES = 10;            // a defense's figure is pulled toward the league's until it has played this many games
const MIN_GAMES = 8, MIN_MINUTES = 20, MIN_POINTS = 8, STALE_DAYS = 10;
const STREAK_WEIGHT = 0.5;          // a scoring streak counts, at half weight, only against a defense softer than average
// Per stat: the game-log field, the lowest season average considered, the ranking weights (from the lab results above) and the tracking field
// shown as "chances". streak only ever counts against a soft defense.
const STATS = {
  pts: { key: 'pts', minAvg: MIN_POINTS, w: { soft: 1, min: 1, pace: 0.75, streak: STREAK_WEIGHT, role: 0.5 }, chance: null },
  reb: { key: 'reb', minAvg: 3, w: { soft: 0.5, min: 1, pace: 0, streak: 0, role: 1 }, chance: 'rc' },
  ast: { key: 'ast', minAvg: 2, w: { soft: 1, min: 1, pace: 0.5, streak: 0, role: 0.5 }, chance: 'pot' },
  pra: { key: 'pra', minAvg: 15, w: { soft: 1, min: 1, pace: 0.75, streak: 0, role: 0.5 }, chance: null },
};
// A game's value for the stat; Pts+Reb+Ast is the three added (game logs and the defense table keep them separately).
const PARTS = { pra: ['pts', 'reb', 'ast'] };
const statOf = (row, key) => (PARTS[key] || [key]).reduce((t, k) => t + (+row[k] || 0), 0);

const mean = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const dayNum = d => Math.floor(Date.parse(String(d).slice(0, 10) + 'T12:00:00Z') / 86400000);
const r1 = x => Math.round(x * 10) / 10;

// What each defense gives up per game to guards, forwards and centers, shrunk toward the league for small samples, with a rank (1 = gives up the most).
function defenseTable(dvpData, key = 'pts') {
  const teams = dvpData?.windows?.season;
  if (!teams) return null;
  const out = {};
  for (const grp of ['G', 'F', 'C']) {
    const rows = Object.entries(teams).filter(([, t]) => t && t[grp] && statOf(t[grp], key) > 0).map(([name, t]) => ({ name, gp: t.gp || 0, raw: statOf(t[grp], key) }));
    if (!rows.length) continue;
    const league = mean(rows.map(r => r.raw));
    for (const r of rows) r.allowed = (r.gp * r.raw + SHRINK_GAMES * league) / (r.gp + SHRINK_GAMES);
    rows.sort((a, b) => b.allowed - a.allowed).forEach((r, i) => { r.rank = i + 1; });
    out[grp] = { league, of: rows.length, teams: rows };
  }
  return out;
}

function defenseFor(table, team, grp) {
  const g = table && table[grp];
  if (!g) return null;
  const want = String(team || '').trim().toLowerCase().split(/\s+/).pop();
  const t = g.teams.find(x => x.name.toLowerCase().split(/\s+/).pop() === want);
  return t ? { allowed: t.allowed, league: g.league, rank: t.rank, of: g.of, soft: t.allowed / g.league - 1 } : null;
}

// Zone strength: how tonight's defense guards the zones he shoots from. For each zone, the FG% the defense allows minus the league's, weighted by
// his share of shots there; plus his busiest zone and the defense's rank in it (rank 1 = allows the lowest FG%). Shown on the card only: the lab
// has not tested whether it predicts points, so it is not part of the ranking.
const ZONE_SHORT = { 'Restricted Area': 'At the rim', 'In The Paint (Non-RA)': 'Paint', 'Mid-Range': 'Mid-range', 'Left Corner 3': 'Corner 3', 'Right Corner 3': 'Corner 3', 'Above the Break 3': 'Above-break 3' };
function zoneFit(charts, player, opp) {
  if (!charts) return null;
  const me = charts[`player|${gtNorm(player)}`] || charts[`player|${String(player).toLowerCase()}`], def = charts[`defense|${String(opp).toLowerCase()}`];
  if (!me?.zones?.length || !def?.zones?.length) return null;
  const tot = me.zones.reduce((t, z) => t + (z.fga || 0), 0);
  if (tot < 50) return null;
  let fit = 0, w = 0, top = null;
  for (const z of me.zones) {
    const d = def.zones.find(x => x.zone === z.zone);
    if (!d || d.fgPct == null || d.leagueAvgPct == null || !(z.fga > 0)) continue;
    const share = z.fga / tot; fit += share * (d.fgPct - d.leagueAvgPct); w += share;
    if (!top || z.fga > top.fga) top = { zone: ZONE_SHORT[z.zone] || z.zone, fga: z.fga, share, allowed: d.fgPct, league: d.leagueAvgPct, rank: d.rank, of: d.rankOf };
  }
  if (!w || !top) return null;
  return { fit: r1(fit / w), top: { zone: top.zone, sharePct: Math.round(top.share * 100), allowed: r1(top.allowed), league: r1(top.league), rank: top.rank, of: top.of } };
}

// games: [[away, home], ...] full team names. rosters: Map(team name -> [{ name, position, status }]). gameLogs: the indexed gametrack file
// (byName: normalised name -> games, newest first). lines: Map(normalised name -> { line, projection, direction }) from tonight's scan, if any.
// pace: Map(full team name -> possessions a game), optional. stat: 'pts' | 'reb' | 'ast' | 'pra'.
function buildPointsMatchups({ games, rosters, gameLogs, dvpData, shotCharts = null, pace = null, stat = 'pts', lines = new Map(), today, limit = 20 }) {
  const cfg = STATS[stat] || STATS.pts, K = cfg.key;
  const table = defenseTable(dvpData, K);
  const paceVals = pace ? [...pace.values()].filter(Number.isFinite) : [], leaguePace = paceVals.length ? mean(paceVals) : null;
  const paceOf = t => { if (!pace) return null; const want = String(t || '').toLowerCase().split(/\s+/).pop(); for (const [n, v] of pace) if (n.toLowerCase().split(/\s+/).pop() === want) return v; return null; };
  if (!table || !gameLogs?.byName || !Array.isArray(games)) return { rows: [], reason: 'data' };
  const rows = [];
  for (const [away, home] of games) {
    for (const [team, opp, isHome] of [[away, home, false], [home, away, true]]) {
      for (const p of rosters.get(team) || []) {
        if (/^out$|injured|suspend/i.test(String(p.status || ''))) continue;
        const grp = dvp.groupOf(p.position);
        const logs = grp && gameLogs.byName.get(gtNorm(p.name));
        if (!logs || logs.length < MIN_GAMES) continue;
        const played = logs.filter(g => g.min > 0);
        if (played.length < MIN_GAMES || (today && dayNum(today) - dayNum(played[0].date) > STALE_DAYS)) continue;
        const seasonMin = mean(played.map(g => g.min)), seasonPts = mean(played.map(g => statOf(g, K)));
        if (seasonMin < MIN_MINUTES || seasonPts < cfg.minAvg) continue;
        const l5 = played.slice(0, 5), l5Min = mean(l5.map(g => g.min)), l5Pts = mean(l5.map(g => statOf(g, K)));
        const pA = paceOf(team), pB = paceOf(opp), gamePace = pA != null && pB != null && leaguePace ? (pA + pB) / 2 : null;
        let chances = null;
        if (cfg.chance) { const tr = played.filter(g => g[cfg.chance] != null); if (tr.length >= 5) { const s5 = mean(tr.slice(0, 5).map(g => g[cfg.chance])), ss = mean(tr.map(g => g[cfg.chance])); chances = { field: cfg.chance, last5: r1(s5), season: r1(ss), pct: ss > 0 ? r1((s5 / ss - 1) * 100) : 0, games: tr.slice(0, 5).map(g => g[cfg.chance]).reverse() }; } }
        const def = defenseFor(table, opp, grp);
        if (!def) continue;
        const minTrend = l5Min / seasonMin - 1, ptsTrend = l5Pts / seasonPts - 1;
        const ln = lines.get(gtNorm(p.name)) || null;
        rows.push({
          player: p.name, playerId: logs[0].playerId || null, team, opp, home: isHome, position: grp, status: p.status && !/^active$/i.test(p.status) ? p.status : null,
          raw: { soft: def.soft, min: minTrend, pts: ptsTrend, pace: gamePace != null ? gamePace - leaguePace : 0, role: seasonPts },
          defense: { allowed: r1(def.allowed), league: r1(def.league), rank: def.rank, of: def.of, softPct: r1(def.soft * 100) },
          minutes: { last5: r1(l5Min), season: r1(seasonMin), pct: r1(minTrend * 100), games: l5.map(g => r1(g.min)).reverse() },   // games: oldest to newest
          scoring: { last5: r1(l5Pts), season: r1(seasonPts), pct: r1(ptsTrend * 100), counted: cfg.w.streak > 0 && def.soft > 0, games: l5.map(g => statOf(g, K)).reverse() },   // the chosen stat (named scoring for the points card it began as)
          pace: gamePace != null ? { game: r1(gamePace), league: r1(leaguePace), diff: r1(gamePace - leaguePace), counted: cfg.w.pace > 0 } : null,
          chances,
          split: PARTS[K] ? Object.fromEntries(PARTS[K].map(k => [k, r1(mean(l5.map(g => +g[k] || 0)))])) : null,   // Pts+Reb+Ast: each part over his last 5
          games: played.length,
          zones: stat === 'pts' ? zoneFit(shotCharts, p.name, opp) : null,
          line: ln ? { line: ln.line, projection: ln.projection, direction: ln.direction || null } : null,
        });
      }
    }
  }
  // Each factor as tonight's percentile (0-1), so a 25% minutes jump and a defense 8% softer than average weigh the same instead of minutes
  // drowning everything out. The streak counts at half weight and only against a defense softer than average. Role (his season average of the
  // stat) lifts bigger players; its weight per stat is in STATS.
  const pct = key => { const v = rows.map(r => r.raw[key]).sort((a, b) => a - b); return x => (v.length > 1 ? v.filter(y => y < x).length / (v.length - 1) : 0.5); };
  const pS = pct('soft'), pM = pct('min'), pP = pct('pts'), pPace = pct('pace'), pR = pct('role'), w = cfg.w, usePace = w.pace > 0 && leaguePace != null;
  const total = w.soft + w.min + w.streak + w.role + (usePace ? w.pace : 0);
  for (const r of rows) {
    r.pct = { def: Math.round(pS(r.raw.soft) * 100), min: Math.round(pM(r.raw.min) * 100), pts: Math.round(pP(r.raw.pts) * 100), pace: Math.round(pPace(r.raw.pace) * 100), role: Math.round(pR(r.raw.role) * 100) };
    r.score = r1(((w.soft * pS(r.raw.soft) + w.min * pM(r.raw.min) + (r.raw.soft > 0 ? w.streak * pP(r.raw.pts) : 0) + (usePace ? w.pace * pPace(r.raw.pace) : 0) + w.role * pR(r.raw.role)) / total) * 100);
    delete r.raw;
  }
  rows.sort((a, b) => b.score - a.score);
  return { stat: K, rows: rows.slice(0, limit), considered: rows.length, leaguePace: leaguePace != null ? r1(leaguePace) : null, asOf: gameLogs.builtAt || null, defenseAsOf: dvpData?.fetchedAt || null };
}

module.exports = { buildPointsMatchups, defenseTable, defenseFor, zoneFit, STATS, SHRINK_GAMES, STREAK_WEIGHT };

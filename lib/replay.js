// Walk-forward replay for the backtest: rebuilds, for any day, the player stats object the live app would have built that morning from
// nba.com game logs (the same shape fetchPlayerStats returns from predict_tonight.py), using only games played BEFORE that day.
// Pure: league game-log rows in, objects out. scripts/backtest/replay.js feeds it the stored graded props and real lines.
//
// What it reproduces: this season's games newest first, topped up to 20 with last season's when this season has fewer than 40, the season
// average blended with last season's by season_blend.prior_weight, L5/L10 form and minutes stability, and blowout tags (final margin >= 20).
// What it cannot reproduce (not stored historically): injuries and lineups, the opponent's stat files as of that day, the game total and
// spread. A replayed projection is therefore compared only with another replayed projection on the same rows, never with live numbers.

const PRIOR_FLOOR = 0.15, PRIOR_END = 0.05, EARLY_GAMES = 10, MAX_PRIOR = 0.6;   // season_blend.py
const BLOWOUT_MARGIN = 20;                                                        // server.js

function priorWeight(games) {
  if (games == null || games <= 0) return 1.0;
  const floor = games <= 20 ? PRIOR_FLOOR : Math.max(PRIOR_END, PRIOR_FLOOR - (PRIOR_FLOOR - PRIOR_END) * (games - 20) / 40);
  const boost = games < EARLY_GAMES ? 0.5 * (1 - games / EARLY_GAMES) : 0;
  return Math.min(MAX_PRIOR, Math.max(floor, boost));
}

// Names from the odds feed and from nba.com differ in accents, punctuation and suffixes.
function normName(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[.'’-]/g, ' ')
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, ' ').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
}

const r1 = x => Math.round(x * 10) / 10;
const KEYS = ['pts', 'reb', 'ast', 'fgm', 'fga', 'fg3m', 'fg3a', 'ftm', 'fta', 'stl', 'blk', 'tov'];

function calcAvgs(games) {
  if (!games.length) return {};
  const n = games.length, out = {};
  for (const k of KEYS) out[k] = r1(games.reduce((s, g) => s + (g[k] || 0), 0) / n);
  if (out.fga > 0) out.fg_pct = r1(out.fgm / out.fga * 100);
  if (out.fg3a > 0) out.fg3_pct = r1(out.fg3m / out.fg3a * 100);
  if (out.fta > 0) out.ft_pct = r1(out.ftm / out.fta * 100);
  const mins = games.map(g => g.min).filter(m => m > 0);
  if (mins.length) out.min = r1(mins.reduce((a, b) => a + b, 0) / mins.length);
  return out;
}

function blendAvgs(cur, prior, w0) {
  if (!prior || !Object.keys(prior).length) return cur;
  if (!cur || !Object.keys(cur).length || w0 >= 1) return prior;
  const out = { ...cur };
  for (const [k, v] of Object.entries(cur)) if (typeof v === 'number' && typeof prior[k] === 'number') out[k] = r1((1 - w0) * v + w0 * prior[k]);
  return out;
}

// League rows (scripts/backtest/fetch_replay_logs.py) -> { players: Map(normName -> games oldest first), seasons }
function indexLogs(rowsBySeason) {
  const players = new Map(), teamPts = new Map();
  for (const [season, rows] of Object.entries(rowsBySeason)) for (const r of rows) {
    const k = `${r.GAME_ID}|${r.TEAM_ID}`;
    teamPts.set(k, (teamPts.get(k) || 0) + (r.PTS || 0));
  }
  const gameTeams = new Map();
  for (const k of teamPts.keys()) { const [g, t] = k.split('|'); if (!gameTeams.has(g)) gameTeams.set(g, []); gameTeams.get(g).push(t); }
  for (const [season, rows] of Object.entries(rowsBySeason)) for (const r of rows) {
    const min = Number(r.MIN) || 0;
    if (!(min > 0)) continue;                                        // nba.com logs only list games the player played
    const own = teamPts.get(`${r.GAME_ID}|${r.TEAM_ID}`), oppTeam = (gameTeams.get(String(r.GAME_ID)) || []).find(t => String(t) !== String(r.TEAM_ID));
    const opp = oppTeam != null ? teamPts.get(`${r.GAME_ID}|${oppTeam}`) : null;
    const matchup = String(r.MATCHUP || '');
    const g = {
      season, gameId: String(r.GAME_ID), date: String(r.GAME_DATE).slice(0, 10), opponent: matchup, matchup, home: !matchup.includes('@'), wl: r.WL,
      min, pts: r.PTS || 0, reb: r.REB || 0, ast: r.AST || 0, stl: r.STL || 0, blk: r.BLK || 0, tov: r.TOV || 0,
      fgm: r.FGM || 0, fga: r.FGA || 0, fg3m: r.FG3M || 0, fg3a: r.FG3A || 0, ftm: r.FTM || 0, fta: r.FTA || 0, plus_minus: r.PLUS_MINUS,
      teamScore: own ?? null, oppScore: opp ?? null, oppAbbr: (matchup.match(/(?:vs\.?|@)\s*([A-Z]{2,4})$/) || [])[1] || null, team: r.TEAM_ABBREVIATION,
    };
    const key = normName(r.PLAYER_NAME);
    if (!players.has(key)) players.set(key, { name: r.PLAYER_NAME, id: r.PLAYER_ID, games: [] });
    players.get(key).games.push(g);
  }
  for (const p of players.values()) p.games.sort((a, b) => a.date.localeCompare(b.date) || a.gameId.localeCompare(b.gameId));
  return { players };
}

// The game the prop was for (to check the stored stat and find the opponent), or null.
function gameOn(player, date) { return player ? player.games.find(g => g.date === date) || null : null; }

// What fetchPlayerStats would have returned on the morning of `date`. currentSeason is e.g. '2026-27'.
function playerStatsAsOf(player, date, currentSeason) {
  if (!player) return null;
  const before = player.games.filter(g => g.date < date);
  const current = before.filter(g => g.season === currentSeason).reverse();          // newest first
  const priorAll = before.filter(g => g.season !== currentSeason).reverse();
  const n = current.length, w0 = priorWeight(n);
  const prior = n < 40 ? priorAll : [];
  const all = [...current, ...prior.slice(0, Math.max(0, 20 - n))];
  if (all.length < 3) return null;                                                   // fetchPlayerStats needs 3+ games from the script
  const tag = g => (g.teamScore != null && g.oppScore != null && Math.abs(g.teamScore - g.oppScore) >= BLOWOUT_MARGIN ? { ...g, _blowout: true, _margin: Math.abs(g.teamScore - g.oppScore) } : g);
  const last10 = all.slice(0, 10), last5 = all.slice(0, 5);
  const l10 = calcAvgs(last10);
  const pts5 = last5.reduce((s, g) => s + g.pts, 0) / Math.max(last5.length, 1), pts10 = last10.reduce((s, g) => s + g.pts, 0) / Math.max(last10.length, 1);
  const mins = last10.map(g => g.min).filter(m => m > 0), avgMin = mins.reduce((s, m) => s + m, 0) / Math.max(mins.length, 1);
  const stdMin = Math.sqrt(mins.reduce((s, m) => s + (m - avgMin) ** 2, 0) / Math.max(mins.length, 1));
  return {
    player: { id: player.id, name: player.name, team: last10[0]?.team || 'Unknown', position: 'Unknown' },
    form: pts5 > pts10 + 3 ? 'HOT' : pts5 < pts10 - 3 ? 'COLD' : 'NEUTRAL',
    minutesStability: stdMin > 5 ? 'VOLATILE' : 'STABLE',
    averages: { pts: String(l10.pts || 0), reb: String(l10.reb || 0), ast: String(l10.ast || 0), min: String(l10.min || 0), fg3m: String(l10.fg3m || 0), stl: String(l10.stl || 0), blk: String(l10.blk || 0), turnover: '0' },
    seasonAvg: blendAvgs(calcAvgs(current), calcAvgs(prior), prior.length ? w0 : 0),
    seasonGames: n + Math.round(Math.min(prior.length, 30) * w0),
    last5Games: last5.map(tag), last10Games: last10.map(tag), gameLog20: all.slice(0, 20),
    gamesAnalyzed: all.length,
  };
}

// Head-to-head as the analyzer builds it (predict_tonight.py H2H mode): earlier games against this opponent, newest first, with their averages.
function h2hAsOf(player, date, oppAbbr) {
  if (!player || !oppAbbr) return null;
  const games = player.games.filter(g => g.date < date && g.oppAbbr === oppAbbr).reverse();
  if (!games.length) return null;
  const avgs = calcAvgs(games), mid = Math.max(1, Math.floor(games.length / 2));
  const rp = games.slice(0, mid).reduce((s, g) => s + g.pts, 0) / mid, op = games.slice(mid).reduce((s, g) => s + g.pts, 0) / Math.max(games.length - mid, 1);
  return { gamesVsOpp: games.length, ...avgs, games, recentGames: games, h2hTrend: rp > op + 2 ? 'IMPROVING' : rp < op - 2 ? 'DECLINING' : 'STABLE' };
}

// Scan rows store each book as [book, line, overPrice, underPrice]; assessProp wants { book: { Over: {point, price}, Under: {point, price} } }.
function booksFromScan(list) {
  const out = {};
  for (const [book, point, over, under] of list || []) {
    if (typeof point !== 'number') continue;
    const e = {};
    if (over != null) e.Over = { point, price: over };
    if (under != null) e.Under = { point, price: under };
    if (e.Over || e.Under) out[book] = e;
  }
  return out;
}

const STAT = { points: g => g.pts, rebounds: g => g.reb, assists: g => g.ast, '3pm': g => g.fg3m, steals: g => g.stl, blocks: g => g.blk, pra: g => g.pts + g.reb + g.ast, pr: g => g.pts + g.reb, pa: g => g.pts + g.ast, ra: g => g.reb + g.ast };
const statOf = (g, propType) => (STAT[propType] ? STAT[propType](g) : null);

module.exports = { priorWeight, normName, calcAvgs, blendAvgs, indexLogs, gameOn, playerStatsAsOf, h2hAsOf, booksFromScan, statOf, BLOWOUT_MARGIN };

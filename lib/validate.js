// Checks on what the feeds send back, so a bad match or a stale fact is flagged instead of quietly used (PLAN item 7):
//   matchPlayer   a name that matches no one well enough is "name_not_found", never the first search result
//   isDnp         a game the player did not play (no minutes, or marked DNP) is not a game for his averages
//   tradeCheck    the team on his newest game is not the team the roster lists now: he moved, and his recent games came for another team
// Pure functions: no feed calls, no server state (test/validate.test.js).

const SUFFIX = /\b(jr|sr|ii|iii|iv|v)\b/g;
function normName(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[.'’`-]/g, ' ').replace(SUFFIX, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
}
function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
// 0..1: how alike two player names are. Both the first and the last name have to be close; "Jalen Williams" and "Jaylin Williams" are not
// the same player, whatever their shared last name.
function nameSimilarity(a, b) {
  const x = normName(a), y = normName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const ratio = (p, q) => 1 - levenshtein(p, q) / Math.max(p.length, q.length, 1);
  const tx = x.split(' '), ty = y.split(' ');
  const first = ratio(tx[0], ty[0]), last = ratio(tx[tx.length - 1], ty[ty.length - 1]);
  return Math.min(first, last) * 0.6 + ratio(x, y) * 0.4;
}
const MATCH_THRESHOLD = 0.85;
// The best match for `query` in `list` (nameOf(item) gives its name), or a name_not_found answer with the closest name, for the page to show.
function matchPlayer(list, query, { nameOf = p => p.name, threshold = MATCH_THRESHOLD } = {}) {
  let best = null, score = 0;
  for (const p of list || []) { const s = nameSimilarity(nameOf(p), query); if (s > score) { best = p; score = s; } }
  if (best && score >= threshold) return { player: best, score };
  return { error: `No player named "${query}" was found${best ? ` (closest: ${nameOf(best)})` : ''}.`, code: 'name_not_found', closest: best ? nameOf(best) : null, score };
}

// A game he did not play: no minutes, zero minutes ("0", "00", "0:00"), or a DNP comment.
function isDnp(g) {
  if (!g) return true;
  if (/\bDNP\b|did not play|not with team|inactive/i.test(String(g.comment || g.status || ''))) return true;
  const m = String(g.min ?? '').trim();
  if (!m) return true;
  const mins = m.includes(':') ? Number(m.split(':')[0]) + Number(m.split(':')[1] || 0) / 60 : Number(m);
  return !isFinite(mins) || mins <= 0;
}

// ESPN and nba.com spell a few teams differently.
const TEAM_ALIAS = { GS: 'GSW', NY: 'NYK', SA: 'SAS', NO: 'NOP', UTAH: 'UTA', WSH: 'WAS', PHO: 'PHX', BKN: 'BKN', BRK: 'BKN', CHO: 'CHA' };
const canonTeam = t => { const u = String(t || '').trim().toUpperCase(); return TEAM_ALIAS[u] || u; };
// "PHX vs. PHI" or "PHX @ PHI" -> "PHX" (nba.com MATCHUP: the player's team comes first).
const teamOfMatchup = m => { const t = String(m || '').trim().split(/\s+/)[0]; return /^[A-Za-z]{2,4}$/.test(t) ? canonTeam(t) : null; };
// The newest game's team against the team listed now. Unknown when either is missing (no flag rather than a guess).
function tradeCheck({ newestGameTeam, currentTeam }) {
  const from = canonTeam(newestGameTeam), to = canonTeam(currentTeam);
  if (!from || !to) return { changed: false, known: false };
  return from === to ? { changed: false, known: true } : { changed: true, known: true, from, to };
}

module.exports = { normName, nameSimilarity, matchPlayer, isDnp, tradeCheck, teamOfMatchup, canonTeam, MATCH_THRESHOLD };

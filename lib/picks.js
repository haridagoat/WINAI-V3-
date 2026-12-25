// Which props are "the picks": the three best in each game, one per player, ranked by expected value at the best available price.
// There is no minimum. A game with lines always has picks, and a pick that does not clear the value bar is shown as the best available,
// not dressed up as a strong bet (the page marks the ones that do clear it). Pure functions.
const evOf = r => r && r.realEdge ? r.realEdge.expectedValue : undefined;
const isPickable = r => !!(r && r.direction && r.realEdge && Number.isFinite(evOf(r)));
const gameKey = r => `${r.awayTeam}@${r.homeTeam}`;
const rowKey = r => `${r.player}|${r.propType}|${r.homeTeam}|${r.awayTeam}`;

// Map of "away@home" -> that game's picks, best first.
function topPicksPerGame(results, n = 3) {
  const byGame = new Map();
  for (const r of results || []) {
    if (!isPickable(r)) continue;
    const k = gameKey(r);
    if (!byGame.has(k)) byGame.set(k, []);
    byGame.get(k).push(r);
  }
  const out = new Map();
  for (const [k, rows] of byGame) {
    rows.sort((a, b) => (evOf(b) - evOf(a)) || ((b.confidence || 0) - (a.confidence || 0)) || String(a.player).localeCompare(String(b.player)) || String(a.propType).localeCompare(String(b.propType)));
    const seen = new Set(), picks = [];
    for (const r of rows) { if (seen.has(r.player)) continue; seen.add(r.player); picks.push(r); if (picks.length >= n) break; }
    out.set(k, picks);
  }
  return out;
}
const flattenPicks = map => [...map.values()].flat();

// The headline Top 3 for a league: the most confident of the props it is given, one per player (the server gives it every priced prop on the slate, so
// expected value does not limit the pool). Ties go to the higher expected value,
// then to the name, so the same scan always gives the same three. (This is a different list from the three best per game, which are ranked by value.)
function mostConfident(results, n = 3) {
  const rows = (results || []).filter(isPickable).sort((a, b) =>
    ((b.confidence || 0) - (a.confidence || 0)) || (evOf(b) - evOf(a)) || String(a.player).localeCompare(String(b.player)) || String(a.propType).localeCompare(String(b.propType)));
  const seen = new Set(), out = [];
  for (const r of rows) { if (seen.has(r.player)) continue; seen.add(r.player); out.push(r); if (out.length >= n) break; }
  return out;
}
// Which picks become the headline Top 3 (rule 2, from Dec 2026): one Best Bet, then the most consistent picks rated under 80.
// Looking back over the locked top tens of Nov 10 - Dec 23 2026 (350 graded), the top three by confidence won 48%. Picks rated 80+ won 42% even
// when the player had cleared the line 7+ of his last 10 (43%); picks under 80 with that record won 61%. Two a day chosen as "the most consistent
// under 80" went 46-25 (64.8%; 59.5% and 70.6% in the two halves). Best Bets (lib/bestbets.js rules, locked Nov 5) were 38-23 (62.3%) forward.
// So: slot 1 is the day's top Best Bet (highest EV), if there is one; the rest come from the ten most confident picks rated under 80 (from the whole
// slate, since on 10 of 41 days fewer than three of the top ten were under 80), ranked by how often he went the pick's way in his last 10 games,
// then by confidence. Too few? Filled from the 80+ picks, lowest confidence first. Chosen after looking at those results, so it is graded from the
// day it starts, separately from the old rule.
const TOP3_RULE = { version: 2, maxConfidence: 80, pool: 10, text: 'One Best Bet, then the most consistent picks rated under 80 (how often he went that way in his last 10)' };
// The share of his last 10 games that went the pick's way (null when not known).
const hitShare = r => { const h = r && r.hit10; if (!h || !(h.n > 0)) return null; return (r.direction === 'UNDER' ? h.under : h.over) / h.n; };
// `ranked`: the slate's pickable props, most confident first, one per player (mostConfident with a large n). `bestBets`: today's Best Bets
// (bestBet: true, from the games' picks), any order. Each chosen pick is returned with `top3Why`: 'best bet', 'consistent' or 'filled'.
function pickTop3(ranked, bestBets = [], n = 3, { maxConfidence = TOP3_RULE.maxConfidence, pool = TOP3_RULE.pool } = {}) {
  const list = (ranked || []).filter(Boolean), conf = r => r.confidence || 0, pos = r => list.indexOf(r), out = [], players = new Set();
  const take = (r, why) => { if (!r || players.has(r.player) || out.length >= n) return; players.add(r.player); out.push({ ...r, top3Why: why }); };
  const bb = (bestBets || []).filter(r => r && r.bestBet).sort((a, b) => ((b.realEdge?.expectedValue ?? -9) - (a.realEdge?.expectedValue ?? -9)) || (conf(b) - conf(a)) || String(a.player).localeCompare(String(b.player)));
  take(bb[0], 'best bet');
  const hs = r => hitShare(r) ?? -1;
  list.filter(r => conf(r) < maxConfidence).sort((a, b) => pos(a) - pos(b)).slice(0, pool)
    .sort((a, b) => (hs(b) - hs(a)) || (conf(b) - conf(a)) || (pos(a) - pos(b))).forEach(r => take(r, 'consistent'));
  list.filter(r => conf(r) >= maxConfidence).sort((a, b) => (conf(a) - conf(b)) || (pos(a) - pos(b))).forEach(r => take(r, 'filled'));
  return out;
}
// Map of a prop's key -> its rank (1 = best) inside its game, for the props that are picks.
function pickRanks(results, n = 3) {
  const ranks = new Map();
  for (const picks of topPicksPerGame(results, n).values()) picks.forEach((r, i) => ranks.set(rowKey(r), i + 1));
  return ranks;
}

// Picks logged earlier today at a line that was only one book's alternate (before the scan read each book's real line) are set aside, not deleted:
// they become NO_BET with a note, which drops them from every record, and the corrected pick can be logged in their place. Only today's own picks that
// have no result yet, and only when the fresh scan shows the books' real line (consensusLine) is a point and a half or more away from the logged one.
// Returns how many were set aside. `entries` is changed in place.
function supersedeOffMarket(entries, results, { today, league, tolerance = 1.5 } = {}) {
  const byKey = new Map((results || []).map(r => [`${r.player}|${r.propType}`, r]));
  let n = 0;
  for (const e of entries || []) {
    if (!e || e.source !== 'auto' || e.date !== today || e.league !== league || e.result != null || e.superseded) continue;
    const r = byKey.get(`${e.player}|${e.propType}`);
    if (!r || r.consensusLine == null || e.line == null || e.line === r.line) continue;
    if (Math.abs(e.line - r.consensusLine) < tolerance) continue;
    e.result = 'NO_BET'; e.superseded = true;
    e.notes = `Set aside: logged at ${e.line}, a line one book listed as an alternate. The books' real line is ${r.consensusLine}.`;
    n++;
  }
  return n;
}

// Picks logged earlier today under the old side rule (the side with the better price) whose side differs from what the projection says now are set aside,
// the same way: NO_BET with a note, not deleted. New picks carry sideRule 'projection' and are never touched by this. Pass only games that have not started,
// so a pick for a game under way is never set aside without a replacement. Returns how many. `entries` is changed in place.
function supersedeOldSideRule(entries, results, { today, league } = {}) {
  const byKey = new Map((results || []).map(r => [`${r.player}|${r.propType}`, r]));
  let n = 0;
  for (const e of entries || []) {
    if (!e || e.source !== 'auto' || e.date !== today || e.league !== league || e.result != null || e.superseded || e.sideRule) continue;
    const r = byKey.get(`${e.player}|${e.propType}`);
    if (!r || !r.direction || String(e.verdict || '').toUpperCase() === String(r.direction).toUpperCase()) continue;
    e.result = 'NO_BET'; e.superseded = true;
    e.notes = `Set aside: logged as ${e.verdict} when the side followed the better price. The side now follows the model's projection, which says ${r.direction}.`;
    n++;
  }
  return n;
}

module.exports = { supersedeOldSideRule, supersedeOffMarket, mostConfident, topPicksPerGame, flattenPicks, pickRanks, isPickable, gameKey, rowKey, pickTop3, hitShare, TOP3_RULE };

// lib/validate.js: name matches that refuse to guess, DNP games, and a player who changed teams (PLAN item 7).
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../lib/validate');

const list = ['Jalen Williams', 'Jaylin Williams', 'Luka Dončić', 'Jaren Jackson Jr.', 'Kevin Durant'].map(name => ({ name }));

test('names match across accents, punctuation and suffixes', () => {
  assert.equal(V.matchPlayer(list, 'Luka Doncic').player.name, 'Luka Dončić');
  assert.equal(V.matchPlayer(list, 'jaren jackson').player.name, 'Jaren Jackson Jr.');
  assert.equal(V.matchPlayer(list, 'Kevin Durant').score, 1);
});

test('two players sharing a last name are never confused, and a name that matches no one is "name_not_found", not the first result', () => {
  assert.equal(V.matchPlayer(list, 'Jalen Williams').player.name, 'Jalen Williams');
  assert.equal(V.matchPlayer(list, 'Jaylin Williams').player.name, 'Jaylin Williams');
  const miss = V.matchPlayer(list, 'Zion Williamson');
  assert.equal(miss.player, undefined); assert.equal(miss.code, 'name_not_found'); assert.match(miss.error, /Zion Williamson/);
  assert.equal(V.matchPlayer(list, 'Williams').code, 'name_not_found', 'a last name alone is not enough');
  assert.equal(V.matchPlayer([], 'Anyone').code, 'name_not_found');
  assert.ok(V.nameSimilarity('Jalen Williams', 'Jaylin Williams') < V.MATCH_THRESHOLD);
});

test('a DNP game is told apart from a game played', () => {
  for (const g of [null, {}, { min: '' }, { min: '0' }, { min: '00' }, { min: '0:00' }, { min: 25, comment: 'DNP - Coach\'s Decision' }, { min: 'abc' }]) assert.equal(V.isDnp(g), true, JSON.stringify(g));
  for (const g of [{ min: '31' }, { min: '12:30' }, { min: 4 }]) assert.equal(V.isDnp(g), false, JSON.stringify(g));
});

test('a player whose newest game was for another team is flagged as moved; ESPN and nba.com spellings of the same team are not', () => {
  assert.equal(V.teamOfMatchup('PHX vs. PHI'), 'PHX'); assert.equal(V.teamOfMatchup('GSW @ LAL'), 'GSW'); assert.equal(V.teamOfMatchup('N/A'), null);
  assert.deepEqual(V.tradeCheck({ newestGameTeam: 'DAL', currentTeam: 'lal' }), { changed: true, known: true, from: 'DAL', to: 'LAL' });
  assert.equal(V.tradeCheck({ newestGameTeam: 'GSW', currentTeam: 'gs' }).changed, false);
  assert.equal(V.tradeCheck({ newestGameTeam: 'NYK', currentTeam: 'ny' }).changed, false);
  assert.deepEqual(V.tradeCheck({ newestGameTeam: null, currentTeam: 'lal' }), { changed: false, known: false });
});

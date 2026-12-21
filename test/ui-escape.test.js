// Static guards for the front end. The live red-team pass (feeding hostile text through every endpoint into every page) found
// unescaped insertions and mouse-only controls; these checks stop the same patterns from coming back.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const admin = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin.html'), 'utf8');

test('AI text sections are never put into the page as markup', () => {
  for (const v of ['bottomLine', 'alternativePlays', 'blowout', 'shotChart', 'h2h', 'riskFactors', 'matchupConsistency', 'mathOutlook']) {
    assert.ok(!new RegExp('\\$\\{' + v + '\\}').test(html), `\${${v}} is inserted raw; wrap it in aiHtml()`);
  }
  assert.ok(!/ta-block-body[^`]*\$\{t\}/.test(html), 'accordion bodies must go through aiHtml()');
  assert.ok(!/'<div class="analysis-box">'\+h2h\+/.test(html), 'the head-to-head text must go through aiHtml()');
});

test('no inline event handler is built from data (use data attributes and a listener)', () => {
  const bad = [];
  html.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/\son(?:click|change|input|keydown|keyup|focus|blur|mouseover)=("[^"]*"|'[^']*')/g)) {
      const v = m[1];
      if (!v.includes('${')) continue;
      // allowed: the page's own constants (league, tab keys, ids from code) and numeric ids
      const exprs = [...v.matchAll(/\$\{([^}]*)\}/g)].map(x => x[1].trim());
      const unsafe = exprs.filter(e => !/^(league|lg|k|id|i|fn|ds|b\.id|escapeHtml\([^)]*\)|initials\([^)]*\)|fb)$/.test(e));
      if (unsafe.length) bad.push(`line ${i + 1}: ${v.slice(0, 80)}`);
    }
  });
  assert.deepEqual(bad, []);
});

test('error messages shown in the page are escaped', () => {
  assert.ok(!/ERROR: \$\{errMsg\}/.test(html));
  assert.ok(!/Could not load — \$\{err\.message\}/.test(html));
});

test('stored verdicts and class names only take known values', () => {
  assert.match(html, /function safeVerdict\(/);
  assert.match(html, /const dir = \/\^\(over\|under\)\$\/i\.test\(p\.direction/);
});

test('clickable divs get keyboard behaviour, and the page has its landmarks', () => {
  for (const sel of ['.result-toptab', '.mu-accordion-header', '.day-chip', '.history-item']) assert.ok(html.includes(`['${sel}'`), `${sel} must be in KB_CONTROLS`);
  assert.match(html, /<main id="main"/);
  assert.match(html, /<footer>/);
  assert.match(html, /class="skip-link" href="#main"/);
});

test('Enter only starts an analysis from the form fields', () => {
  assert.match(html, /e\.target\.closest\?\.\('#player-name,#opp-team,#prop-line/);
  assert.ok(!/if \(e\.key!=='Enter'\) return;\n  if \(document\.getElementById\('panel-analyzer'\)/.test(html), 'the global Enter shortcut is back');
});

test('the admin sign-in inputs have labels', () => {
  assert.match(admin, /id="token-input" aria-label=/);
  assert.match(admin, /id="code-input" aria-label=/);
});

test('a game on the page is matched to its props by team nickname, so "LA Clippers" and "Los Angeles Clippers" are the same team', () => {
  const vm = require('node:vm');
  const grab = name => { const m = html.match(new RegExp(`const ${name} = [^\\n]*`)); assert.ok(m, `${name} not found`); return m[0]; };
  const ctx = {}; vm.createContext(ctx); vm.runInContext(`${grab('tdLast')}\n${grab('tdSameGame')}\nthis.f = tdSameGame;`, ctx);
  const game = { league: 'nba', away: 'Miami Heat', home: 'LA Clippers' };
  assert.equal(ctx.f({ league: 'nba', awayTeam: 'Miami Heat', homeTeam: 'Los Angeles Clippers' }, game), true);
  assert.equal(ctx.f({ league: 'nba', awayTeam: 'Miami Heat', homeTeam: 'Los Angeles Lakers' }, game), false, 'another team in the same city is not the same game');
  assert.equal(ctx.f({ league: 'wnba', awayTeam: 'Miami Heat', homeTeam: 'LA Clippers' }, game), false, 'a game in the other league is never a match');
  assert.equal(ctx.f({ league: 'nba', awayTeam: 'Heat', homeTeam: 'Clippers' }, game), true);
  assert.equal(ctx.f({ league: 'nba', awayTeam: undefined, homeTeam: null }, game), false);
  assert.ok(!/p\.awayTeam === g\.away && p\.homeTeam === g\.home/.test(html), 'games are not matched by exact team spelling');
});

test('the play-type card: lean, soft-D share, best edge and watch come out as designed, and unranked types stay out', () => {
  const vm = require('node:vm');
  const start = html.indexOf('function ptSummary(');
  assert.ok(start > 0, 'ptSummary not found');
  let i = html.indexOf('{', start), depth = 0;
  for (; i < html.length; i++) { if (html[i] === '{') depth++; else if (html[i] === '}' && --depth === 0) break; }
  const ctx = {}; vm.createContext(ctx); vm.runInContext(`${html.slice(start, i + 1)}\nthis.f = ptSummary;`, ctx);
  // Tyrese Maxey against Orlando, from the Synergy files (rank 1 = toughest defense)
  const pt = { iso: { POSS_PCT: .1112, PPP: .8943, PTS: 2.69 }, transition: { POSS_PCT: .24105, PPP: 1.3255, PTS: 7.455 }, postUp: { POSS_PCT: .015, PPP: 1.115, PTS: .4 },
    spotUp: { POSS_PCT: .1726, PPP: 1.37485, PTS: 5.825 }, cut: { POSS_PCT: .031, PPP: 1.4, PTS: 1.1 }, handoff: { POSS_PCT: .0977, PPP: 1.0998, PTS: 2.94 },
    offScreen: { POSS_PCT: .047, PPP: 1.193, PTS: 1.5 }, prBall: { POSS_PCT: .15, PPP: 1, PTS: 3 } };
  const rk = { iso: 9, transition: 21, postUp: 29, spotUp: 26, cut: 5, handoff: 18, offScreen: 22 };
  const def = Object.fromEntries(Object.entries(rk).map(([k, r]) => [k, { rank: r, rankOf: 30 }]));
  const s = ctx.f(pt, def);
  assert.equal(s.lean, 'FAVORABLE');
  assert.equal(s.wtd.toFixed(1), '19.5');
  assert.equal(s.softPct, 83);
  assert.equal(s.best.key, 'spotUp');
  assert.equal(s.watch.key, 'iso', 'a low-volume play type (cut, 3.1%) is never the headline watch');
  assert.equal(s.rows.length, 7);
  assert.equal(s.unranked.map(u => u.key).join(), 'prBall', 'pick and roll has no defensive rank, so it is listed as unranked, not guessed');
  assert.equal(ctx.f(pt, {}), null, 'no defensive ranks at all: no card');
  assert.equal(ctx.f({}, def), null);
});

test('phones: fields are 16px (no iPhone auto-zoom) and the controls a thumb must hit are at least 44px', () => {
  const m = html.match(/@media \(max-width:760px\)\{\s*input:not\(\[type="checkbox"\]\)[\s\S]*?\n  \}\n<\/style>/);
  assert.ok(m, 'the phone accessibility block is missing');
  const block = m[0];
  assert.match(block, /input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\):not\(\[type="range"\]\),select,textarea\{font-size:16px !important;min-height:44px;\}/);
  for (const sel of ['.acct-btn', '.td-chip', '.bd-bar .td-chip', '.gp-pill', '.top-plays-refresh', '.suggestion-item', '.gs-i', '.gp-gm']) assert.ok(block.includes(sel), `${sel} must be sized for touch`);
  assert.ok(!/user-scalable\s*=\s*no|maximum-scale/i.test(html), 'pinch-zoom must stay allowed');
});

test('phones: the header is positioned (so its z-index works and the Tonight list opens above the search bar), and the games row is phone-only', () => {
  assert.match(html, /@media \(max-width:760px\)\{ header\{position:relative;top:auto;\} \}/, 'a static header ignores z-index and the search bar paints over the games list');
  assert.ok(!/@media \(max-width:760px\)\{ header\{position:static;\} \}/.test(html));
  assert.match(html, /\.td-strip\{display:none;\}\s*@media \(max-width:760px\)\{\s*\.td-strip\{display:flex;/, 'the games row is hidden on wide screens');
  assert.match(html, /data-goto-gm=/); assert.match(html, /data-gm="\$\{escapeHtml\(key\)\}"/, 'each chip must have a card to jump to');
  assert.ok(html.indexOf('${gameStrip}') < html.indexOf('tdUpStrip() :'), 'the games row sits above the free-plan banner');
});

test('player result: potential assists show for assist props and rebound chances for rebound props (combos get both), only from NBA tracking', () => {
  const src = html.match(/function v2TrackingChips\(ctx, propType\) \{[\s\S]*?\n\}\n/)[0];
  const f = new Function('PROP_COMBO_KEYS', 'PROP_STATKEY', 'v2F', 'v2Pct', src + '; return v2TrackingChips;')(
    { pra: ['pts', 'reb', 'ast'], pr: ['pts', 'reb'], pa: ['pts', 'ast'], ra: ['reb', 'ast'] }, { points: 'pts', rebounds: 'reb', assists: 'ast' },
    n => (Math.round(n * 10) / 10).toString(), x => { const n = parseFloat(x); return isFinite(n) ? (n <= 1 ? n * 100 : n) : null; });
  const ctx = { playerTracking: { passing: { POTENTIAL_AST: 15.185, AST: 9.255 }, rebounding: { REB_CHANCES: 20.3, REB_CHANCE_PCT: 0.516 } } };
  const names = (p, c = ctx) => f(c, p).map(x => x[0]);
  assert.deepEqual(f(ctx, 'assists'), [['Potential AST', '15.2', ''], ['AST ÷ potential', '60.9', '%']]);
  assert.deepEqual(f(ctx, 'rebounds'), [['Reb chances', '20.3', ''], ['REB ÷ chances', '51.6', '%']]);
  assert.deepEqual(names('pra'), ['Potential AST', 'AST ÷ potential', 'Reb chances', 'REB ÷ chances']); assert.deepEqual(names('ra'), names('pra')); assert.deepEqual(names('pa'), ['Potential AST', 'AST ÷ potential']); assert.deepEqual(names('pr'), ['Reb chances', 'REB ÷ chances']);
  for (const p of ['points', '3pm', 'steals']) assert.deepEqual(f(ctx, p), [], p);
  assert.deepEqual(f({}, 'assists'), []); assert.deepEqual(f({ playerTracking: { passing: { POTENTIAL_AST: 0, AST: 0 } } }, 'assists'), [], 'no zero or missing numbers shown');
  assert.match(html, /\.\.\.v2TrackingChips\(ctx, propType\)/);
});

test('result hero: the confidence ring starts at the bottom and fills clockwise, coloured by tier; the verdict banner and the projected line sit beside it', () => {
  const src = html.match(/function v2Gauge\(confidence\) \{[\s\S]*?\r?\n\}\r?\n/)[0];
  const f = new Function('fmtConf', src + '; return v2Gauge;')(c => (Math.round(c * 10) / 10).toFixed(1));
  const C = 2 * Math.PI * 50, strong = f(84.5), lean = f(62), thin = f(33.7), none = f(0);
  assert.match(strong, /class="nx-g strong"/); assert.match(lean, /class="nx-g lean"/); assert.match(thin, /class="nx-g thin"/);
  assert.match(thin, /33\.7<small>%<\/small>/); assert.match(thin, /<i>THIN<\/i>/);
  assert.ok(thin.includes(`stroke-dashoffset:${(C * (1 - 0.337)).toFixed(2)}`), 'the arc length is the confidence share of the circle');
  assert.ok(f(150).includes('stroke-dashoffset:0.00') && !none.includes('class="arc"'), 'never past full, and nothing drawn at zero');
  assert.match(strong, /aria-label="Confidence 84\.5 percent, STRONG\. The ring starts at the bottom and fills clockwise\."/);
  // a circle is drawn from 3 o'clock, clockwise; a quarter turn clockwise puts the start at 6 o'clock (the bottom) and keeps the direction
  assert.match(html, /\.nx-gw svg\{[^}]*transform:rotate\(90deg\)/);
  assert.ok(!/stroke-dashoffset:-/.test(thin), 'a negative offset would draw it counter-clockwise');
  assert.match(html, /\$\{v2Header\(ctx, player, opp, propType, line, projection, edge, league, playerId, vc, confidence, precomputedVerdict\?\.conflict \|\| null\)\}/);
  assert.ok(!/v2ConfBar|v2-cbar/.test(html), 'the one-column repeat is gone: the hero already sits at the top at every width');
  assert.match(html, /@media\(max-width:760px\)\{\.nx-main\{grid-template-columns:minmax\(0,1fr\);\}/, 'ring drops under the verdict on phones');
});

test('an AI failure is called what it is on the page ("the write-up is unavailable"), not a stats or odds source being down', () => {
  const src = html.match(/function describeError\(err\) \{[\s\S]*?\n\}\n/)[0];
  const f = new Function('navigator', src + '; return describeError;')({ onLine: true });
  const ai = f({ status: 502, code: 'ai_unavailable', message: 'The AI service is unavailable right now. The numbers are still good; the write-up will be back soon.' });
  assert.equal(ai.title, 'The write-up is unavailable'); assert.match(ai.detail, /numbers are still good/); assert.equal(ai.retry, true);
  assert.equal(f({ status: 502, code: 'ai_unavailable', message: 'Server error' }).detail, 'The written part is not available right now. The numbers are still good.');
  assert.equal(f({ status: 502, message: 'Bad gateway' }).title, 'A data source is not answering', 'a real stats or odds failure keeps its own wording');
});

// ── "no lines" states (Board and Analyze say the same thing, no impossible numbers, no empty counts) ──
test('one wording for lines on the Board and Analyze: only "Lines N ago" when the scan found lines, "No lines posted yet" when it found none, never the other league\'s time', () => {
  const src = html.match(/function linesStatus\(f, lg\) \{[\s\S]*?\n\}\n/)[0];
  const f = new Function('tdAgo', src + '; return linesStatus;')(t => 'AGO(' + t + ')');
  assert.deepEqual(f({ lines: { nba: 'T' }, linesFound: { nba: 176 } }, 'nba'), { state: 'found', ago: 'AGO(T)', text: 'Lines AGO(T)' });
  assert.equal(f({ lines: { nba: 'T' }, linesFound: { nba: 0 } }, 'nba').text, 'No lines posted yet');
  assert.equal(f({ lines: { nba: null, wnba: 'T2' }, linesFound: { nba: null, wnba: 0 } }, 'nba').state, 'unknown', 'a league with no scan of its own does not borrow the other league\'s time');
  assert.equal(f({ lines: { nba: 'T' } }, 'nba').state, 'found', 'an older server answer without counts keeps the old behaviour');
  assert.equal(f(null, 'nba').state, 'unknown');
  assert.ok(!/f\.lines\[lg\] \|\| f\.lines\[other\]/.test(html));
});

test('the server tells the page how many lines the day\'s scan found (0 is "ran, none posted")', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /const linesFound = lg => \{ const c = slateScanCache\[lg\]; return c && c\.dateKey === getToday\(\) && c\.ts \? \(\(c\.data && c\.data\.candidates\) \|\| \[\]\)\.length : null; \};/);
  assert.match(src, /linesFound: \{ nba: linesFound\('nba'\), wnba: linesFound\('wnba'\) \}/);
});

test('the Analyze badge is green only with lines; with none it is a neutral "feed ok, no lines yet", and an off-season league says so', () => {
  assert.match(html, /FR && FR\.inSeason && FR\.inSeason\[lg\] === false \? 'OFF SEASON'/); assert.match(html, /linesStatus\(FR, lg\)\.state === 'none' \? 'FEED OK · NO LINES YET'/);
  assert.match(html, /\.dfs-synced\.idle\{background:rgba\(255,255,255,0\.05\)/); assert.match(html, /el\.classList\.toggle\('idle', !degraded && label !== 'DATA SYNCED'\)/);
  assert.match(html, /never "Odds updated" next to "no lines"/);
});

test('locked pick placeholders are possible numbers: the projection is on the stated side of the line by the stated gap', () => {
  const m = html.match(/const d = \[\[('Another Player'[^\]]*)\], \[('Third Player'[^\]]*)\]\]\[i % 2\];/);
  const rows = [m[1], m[2]].map(r => r.split(/,\s*/).map(x => x.replace(/^'|'$/g, '')));
  for (const [, call, , , proj, gap] of rows) {
    const [side, line] = call.split(' '); const g = parseFloat(gap.replace('−', '-')), p = parseFloat(proj), L = parseFloat(line);
    assert.ok(side === 'OVER' ? p > L : p < L, call + ' ' + proj); assert.ok(Math.abs(p - L - g) < 0.051, `${proj} against ${line} is ${(p - L).toFixed(1)}, not ${gap}`);
  }
});

test('no lines: no "0 props" chip or "0 props across N games", a plain empty board for a signed-in visitor, and Blend is switched off with a reason', () => {
  assert.match(html, /\$\{total \? `<span class="bd-count">\$\{total\} props<\/span>` : ''\}/);
  assert.match(html, /: 'Every line, every book, sorted and filtered your way\. Lines post closer to tip\.'/);
  assert.match(html, /!D\.props\.length && !D\.loadingBoard && !D\.scanning \? '<section class="td-card td-board">[^']*No lines posted yet<\/b>Lines post closer to tip/);
  assert.match(html, /v === 'blend' && anyFb \? `<button type="button" data-pm="blend" aria-pressed="false" disabled aria-disabled="true" title="Blend mixes the model with the market line, so it needs live lines">/);
  assert.match(html, /aria-pressed="\$\{\(anyFb \? 'model' : TD\.projMode\) === v\}"/); assert.match(html, /<span class="td-segnote">Blend needs live lines<\/span>/); assert.match(html, /\.td-seg button:disabled\{opacity:\.45;cursor:not-allowed;\}/);
});

test('a pick with no line shows "n/a, no line yet" for EV instead of a bare dash, and a real EV is untouched', () => {
  assert.match(html, /const evTxt = ev == null \? \(fb \? 'EV n\/a · no line yet' : ''\) : `\$\{fmtEv\(ev\)\} EV/);
});

test('pick cards say "away @ home" like the game cards, found from the pick\'s two teams, and keep "team vs opponent" when the game is not on the slate', () => {
  const src = html.match(/function tdMatchup\(p, team, opp\) \{[\s\S]*?\n\}\n/)[0];
  const tdLast = n => String(n || '').trim().toLowerCase().split(/\s+/).pop();
  const make = games => new Function('TD', 'tdLast', src + '; return tdMatchup;')({ data: { games } }, tdLast);
  const games = [{ league: 'nba', away: 'Indiana Pacers', home: 'New York Knicks' }, { league: 'nba', away: 'Portland Trail Blazers', home: 'Philadelphia 76ers' }];
  const t = make(games);
  assert.equal(t({ league: 'nba', team: 'New York Knicks', opponent: 'Indiana Pacers' }, 'Knicks', 'Pacers'), 'Pacers @ Knicks');
  assert.equal(t({ league: 'nba', team: 'Indiana Pacers', opponent: 'New York Knicks' }, 'Pacers', 'Knicks'), 'Pacers @ Knicks', 'the same line from either team\'s pick');
  assert.equal(t({ league: 'nba', team: 'Philadelphia 76ers', opponent: 'Portland Trail Blazers' }, '76ers', 'Blazers'), 'Blazers @ 76ers');
  assert.equal(t({ league: 'nba', team: 'Boston Celtics', opponent: 'Miami Heat' }, 'Celtics', 'Heat'), 'Celtics vs Heat', 'no such game on the slate: unchanged');
  assert.equal(t({ league: 'wnba', team: 'New York Knicks', opponent: 'Indiana Pacers' }, 'Knicks', 'Pacers'), 'Knicks vs Pacers', 'the league must match too');
  assert.equal(make(undefined)({ league: 'nba', team: 'A B', opponent: 'C D' }, 'B', 'D'), 'B vs D');
  assert.match(html, /escapeHtml\(tdMatchup\(p, team, opp\)\)/);
});

test('WNBA is marked "off season" when it has no games and the server says it is not in season; the empty state says why; the button still works', () => {
  assert.match(html, /const tdWnbaOff = \(\) => !!\(TD\.data && !TD\.data\.games\.some\(g => g\.league === 'wnba'\) && TD\.fresh && TD\.fresh\.inSeason && TD\.fresh\.inSeason\.wnba === false\);/);
  assert.match(html, /v === 'wnba' && tdWnbaOff\(\) \? `<button type="button" data-lg="wnba" class="off" aria-pressed="\$\{L === v\}" aria-label="WNBA, off season" title="WNBA is in its off season">/);
  assert.match(html, /L === 'wnba' && tdWnbaOff\(\) \? 'The WNBA is in its off season\. ' : ''/); assert.match(html, /\.td-seg button\.off::after\{content:" · off season"/);
});

test('a flagged pick shows a badge, says what it means for the pick, and is marked on the Board cards, the ranks 4-10 rows and the Analyze cards; healthy picks look as before', () => {
  const src = html.match(/const INJ_LABEL = [\s\S]*?\nconst injNote = [^\n]+\n/)[0];
  const f = new Function('escapeHtml', src + '; return { injBadge, injNote };')(s => String(s));
  assert.equal(f.injBadge({ injuryStatus: 'out' }), '<span class="inj-badge out">RULED OUT</span>'); assert.match(f.injBadge({ injuryStatus: 'doubtful' }), /DOUBTFUL/); assert.match(f.injBadge({ injuryStatus: 'questionable' }), /QUESTIONABLE/); assert.equal(f.injBadge({ injuryStatus: 'day-to-day' }), '<span class="inj-badge day-to-day">DAY-TO-DAY</span>');
  for (const p of [{}, null, undefined, { injuryStatus: 'healthy' }, { injuryStatus: '<img onerror=x>' }]) { assert.equal(f.injBadge(p), ''); assert.equal(f.injNote(p), ''); }
  assert.match(f.injNote({ injuryStatus: 'out' }), /Listed out on the injury report\. If he does not play, this pick is graded as no bet and left out of the record\./);
  assert.match(f.injNote({ injuryStatus: 'questionable' }), /check lineup news before tip/); assert.match(f.injNote({ injuryStatus: 'day-to-day' }), /Listed day-to-day on the injury report: check lineup news before tip\. If he does not play/);
  assert.match(html, /class="td-card td-tp\$\{p\.injuryStatus === 'out' \|\| p\.injuryStatus === 'doubtful' \? ' td-out' : ''\}"/);
  assert.match(html, /\$\{escapeHtml\(p\.player\)\}\$\{injBadge\(p\)\}\$\{p\.bestBet/); assert.match(html, /<b>\$\{escapeHtml\(p\.player\)\}<\/b>\$\{injBadge\(p\)\}<small>/); assert.match(html, /pk-name">\$\{escapeHtml\(p\.player\)\}\$\{injBadge\(p\)\}/);
  assert.equal((html.match(/\$\{injNote\(p\)\}/g) || []).length, 2, 'the note is on the Board card and the Analyze card');
  assert.match(html, /\.td-out \.pk-av\{filter:grayscale\(1\);\}/); assert.ok(!/\.td-out\{[^}]*opacity/.test(html), 'dimmed by colour, not by opacity, so the text stays readable');
});

test('a long name plus a badge leaves room for the rank in the card corner', () => {
  assert.match(html, /\.td-tp \.td-tp-h\{padding-right:38px;\}/);
});

test('result hero: only the projected line sits under the verdict banner; the plain sentence stays only for a conflict or a large gap', () => {
  assert.ok(!/nx-tile/.test(html), 'the four tiles are gone');
  assert.match(html, /<div class="nx-projline"><span class="k">Projected<\/span><span class="v">\$\{escapeHtml\(String\(projection\)\)\}<small>\$\{escapeHtml\(short\)\}<\/small><\/span><span class="e \$\{sign\}">\$\{edge > 0 \? '\+' : ''\}\$\{edge\} \$\{edge >= 0 \? 'over' : 'under'\} line<\/span><\/div>/);
  assert.match(html, /const why = \(conflict \|\| \(ln > 0 && Math\.abs\(edge\) \/ ln >= 0\.12\)\) \? v2Sentence\(conflict, vc, edge, projection, line, propType, confidence\) : '';/, 'a conflict (why a pick reads PASS) and a large gap (confirm lineup news) keep their sentence');
  assert.match(html, /\$\{why \? `<p class="nx-why">\$\{escapeHtml\(why\)\}<\/p>` : ''\}/);
});

test('top picks: the headshot ring follows the side, the logos have alt text, the confidence bar follows the tier, there is no line chart, and nothing the old card said is lost', () => {
  const src = html.match(/function tdGameFor\(p\) \{[\s\S]*?\r?\n\}\r?\nfunction tdTopCard\(p, i\) \{[\s\S]*?\r?\n\}\r?\n/)[0];
  assert.ok(!/spark|polyline|<svg/i.test(src), 'no line chart on the card');
  const tdLast = n => String(n || '').trim().toLowerCase().split(/\s+/).pop();
  const games = [{ league: 'nba', away: 'New York Knicks', home: 'Cleveland Cavaliers', gameTime: '7:00 PM ET' }];
  const env = {
    TD: { data: { games }, projMode: 'model' }, tdLast, EV_TRUST_LIMIT: 25, PROP_LABEL: { points: 'PTS' },
    escapeHtml: s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), tdOpenIdx: () => 0, tdShown: p => p.confidence,
    tdMatchup: () => 'Knicks @ Cavaliers', pickAvatar: () => '<img class="pk-av" alt="x">', injBadge: () => '', injNote: () => '', lineSource: () => '<small class="bd-mkt">DraftKings · books 24.5</small>',
    priceNote: () => '<small class="bd-flip">price favors under +3%</small>', lineGap: () => '<small class="td-model">+0.2 vs line</small>', modelNote: () => '', tdProj: p => p.projection,
    fmtEv: ev => (ev >= 0 ? '+' : '−') + Math.abs(ev * 100).toFixed(1) + '%', fmtConf: c => c.toFixed(1), teamLogoUrl: (lg, t) => /knicks|cavaliers/i.test(t) ? `https://logo/${tdLast(t)}.png` : '',
  };
  const card = new Function(...Object.keys(env), src + '; return tdTopCard;')(...Object.values(env));
  const base = { league: 'nba', player: 'Donovan Mitchell', team: 'Cleveland Cavaliers', opponent: 'New York Knicks', propType: 'points', line: 25.5, projection: 25.7, confidence: 85.6, direction: 'OVER', realEdge: { finalProb: 48.4, expectedValue: -0.06 } };
  const over = card(base, 0), under = card({ ...base, direction: 'UNDER', confidence: 62 }, 1), thin = card({ ...base, confidence: 40 }, 2);
  assert.match(over, /class="tdx-av ov"/); assert.match(over, /class="tdx-big ov">OVER 25\.5</); assert.match(over, /class="tdx-cl"><span[^>]*>Confidence<\/span><b class="strong">85\.6<\/b>/);
  assert.match(under, /class="tdx-av un"/); assert.match(under, /<b class="lean">62\.0<\/b>/); assert.match(thin, /<b class="thin">40\.0<\/b>/);
  assert.match(over, /alt="New York Knicks logo"/); assert.match(over, /alt="Cleveland Cavaliers logo"/); assert.ok(!/alt=""/.test(over));
  assert.match(over, /Knicks @ Cavaliers · 7:00 PM ET/); assert.match(over, /48% win chance · <span class="neg" title="Below break-even at the best posted price">−6\.0% EV<\/span>/);
  assert.match(over, /Projection: 25\.7 PTS · Line: 25\.5<small class="td-model">\+0\.2 vs line<\/small>/);
  assert.match(over, /bd-mkt/); assert.match(over, /bd-flip/, 'the book note and the price-favours-the-other-side note are kept');
  const noLine = card({ ...base, line: null, direction: 'OVER', realEdge: null }, 0);
  assert.match(noLine, /≈ PROJ 25\.7/); assert.match(noLine, /EV n\/a · no line yet/); assert.ok(!/class="tdx-av (ov|un)"/.test(noLine), 'no side, no coloured ring');
});

test('a game card carries its spread in the header (favourite, bar toward its side), the time and the total under the names, and the win pill only inside game cards', () => {
  const maps = html.match(/const NBA_TEAM_ABBR = \{[\s\S]*?\};\r?\nconst WNBA_TEAM_ABBR = \{[\s\S]*?\};/)[0];
  const abbr = new Function(maps + '; ' + html.match(/const tdAbbr = [^\r\n]+/)[0] + '; return tdAbbr;')();
  assert.equal(abbr('nba', 'Golden State Warriors'), 'GSW'); assert.equal(abbr('nba', 'New York Knicks'), 'NYK'); assert.equal(abbr('nba', 'Philadelphia 76ers'), 'PHI');
  assert.equal(abbr('wnba', 'Las Vegas Aces'), 'LV'); assert.equal(abbr('nba', 'Nowhere Nobodies'), '');
  assert.match(html, /<div class="td-lines" data-lines="\$\{escapeHtml\(key\)\}"><\/div><\/div>\s*<div class="td-gm-s td-hint"><span>\$\{escapeHtml\(g\.gameTime \|\| g\.status \|\| 'TBD'\)\}<\/span><span data-extra="\$\{escapeHtml\(key\)\}"><\/span><\/div>/);
  assert.match(html, /<i style="\$\{homeFav \? 'left' : 'right'\}:50%;width:\$\{pct\}%"><\/i>/, 'the bar grows from the middle toward the favourite');
  assert.match(html, /\.td-gm \.td-gp-c\{display:inline-flex/); assert.ok(!/(?<!\.td-gm )\.td-gp-c\{display:inline-flex/.test(html),'the win pill must not reach the ranks 4-10 rows, where the same number is strength');
  assert.ok(!/td-mchip/.test(html), 'the old spread, total and moneyline chips are replaced');
});

test('header: the account slot sits in the header; signed in it shows notifications, a plan pill only where there is a paywall, and the profile; the bell lists props whose line moved', () => {
  const hdr = html.match(/<header[\s\S]*?<\/header>/)[0], nav = html.match(/<div class="nav-bar">[\s\S]*?<div class="fresh-banner"/)[0];
  assert.match(hdr, /<div class="acct-slot" id="acct-slot"><\/div>/); assert.ok(!/acct-slot/.test(nav), 'no longer in the nav row');
  assert.ok(!/acct-btn in|acct-btn\.in|acct-em/.test(html), 'the old signed-in button is gone');
  assert.match(html, /const planPill = !AUTH\.paywall \? ''/);
  assert.match(html, /onclick="toggleNtfMenu\(\)"/); assert.match(html, /id="ntf-menu" role="dialog" aria-label="Notifications" hidden/);
  assert.match(html, /document\.addEventListener\('click', e => \{ if \(!e\.target\.closest\('\.acct-slot'\)\) \{ closeAcctMenu\(\); closeNtfMenu\(\); \} \}\);/);
  const src = html.match(/function acctAlerts\(\) \{[^\r\n]*\r?\nfunction acctAlertsHtml\(\) \{[\s\S]*?\r?\n\}\r?\n/)[0];
  const escapeHtml = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const make = betslip => new Function('betslip', 'escapeHtml', 'PROP_LABEL', src + '; return { acctAlerts, acctAlertsHtml };')(betslip, escapeHtml, { points: 'PTS' });
  const moved = { player: 'A <b>B</b>', propType: 'points', line: 24.5, closingLine: 23.5, result: null };
  const f = make([moved, { ...moved, closingLine: 24.5 }, { ...moved, closingLine: null }, { ...moved, result: 'win' }]);
  assert.equal(f.acctAlerts().length, 1, 'only an open prop whose line moved');
  const out = f.acctAlertsHtml();
  assert.match(out, /Line moved 24\.5 → 23\.5/); assert.match(out, /A &#60;b&#62;B&#60;\/b&#62; PTS/); assert.ok(!/<b>B<\/b>/.test(out), 'a player name is escaped');
  assert.match(make([]).acctAlertsHtml(), /Nothing new\. If a line moves on a prop in your Prop List, it shows here\./);
});

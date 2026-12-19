// Navigation polish (review items 9-12): the tab bar stays reachable while scrolling, a search pick lands on its form,
// the Games dropdowns start empty, and the day strip says when there is more to scroll to. Static checks on public/index.html plus a run of the real helpers.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

test('the section tabs are still one labelled navigation landmark, and the bar around them is a plain element', () => {
  assert.equal((html.match(/<nav class="nav-tabs" aria-label="Sections">/g) || []).length, 1);
  assert.ok(/<div class="nav-bar">/.test(html));
  assert.ok(!/<nav class="nav-bar"/.test(html));
  // all four tabs sit inside that landmark
  const nav = html.slice(html.indexOf('<nav class="nav-tabs"'), html.indexOf('</nav>', html.indexOf('<nav class="nav-tabs"')));
  for (const s of ['board', 'matchups', 'analyze', 'track']) assert.ok(nav.includes(`data-section="${s}"`), s);
});

test('the bar pins: whole bar under the header on a wide screen, the tab row alone on a phone', () => {
  assert.ok(/\.nav-bar\{position:sticky;top:var\(--hdr-h,0px\);z-index:90;/.test(html));
  assert.ok(/@media \(max-width:760px\)\{\s*\.nav-bar\{display:contents;\}\s*\.nav-tabs\{position:sticky;top:0;z-index:90;/.test(html));
  // everything else that pins sits below it
  assert.ok(/\.bd-bar\{top:calc\(var\(--hdr-h,0px\) \+ var\(--nav-h,0px\)\);\}/.test(html));
  assert.ok(/\.result-sidebar\{top:calc\(var\(--hdr-h,0px\) \+ var\(--nav-h,0px\)/.test(html));
  assert.ok(/--nav-h/.test(html.slice(html.indexOf('function pinOffset') > 0 ? html.indexOf('function pinOffset') : html.indexOf('(function pinOffset'))));
  // the header (z 100) must stay above the bar, because the Tonight list opens from the header over the bar
  assert.ok(/position:sticky;top:0;background:rgba\(10,10,11,0\.97\);backdrop-filter:blur\(12px\);z-index:100;/.test(html));
});

test('a search pick shows its form: scrolls below the pinned bars, outlines it, focuses the next field, closes the suggestion list', () => {
  const fn = html.slice(html.indexOf('function gsPick('), html.indexOf('(function bindGlobalSearch'));
  assert.ok(/showForm\(el\.closest\('\.input-card'\), elFor\(i\.league, 'prop-line'\)\)/.test(fn));
  assert.ok(/closeSuggestions\(/.test(fn));
  assert.ok(/showForm\(document\.querySelector\('#panel-matchups \.matchup-input-row'\)/.test(fn));
  const show = html.slice(html.indexOf('function showForm('), html.indexOf('function gsPick('));
  assert.ok(/prefers-reduced-motion: reduce/.test(show), 'smooth scrolling must respect reduced motion');
  assert.ok(/focus\(\{ preventScroll: true \}\)/.test(show), 'focusing must not undo the scroll');
  assert.ok(/\.input-card,\.matchup-input-row\{scroll-margin-top:calc\(var\(--hdr-h,0px\) \+ var\(--nav-h,0px\)/.test(html));
  assert.ok(!/\.form-flash\{[^}]*animation/.test(html), 'the outline must not animate');
});

test('Games: both team dropdowns start on an empty choice instead of two arbitrary teams', () => {
  const fn = html.slice(html.indexOf('function populateMatchupTeamSelects'), html.indexOf('function prefillMatchup'));
  assert.ok(/id="matchup-team1"|getElementById\('matchup-team1'\)\.innerHTML = '<option value="">Team<\/option>'/.test(fn));
  assert.ok(/getElementById\('matchup-team2'\)\.innerHTML = '<option value="">Opponent<\/option>'/.test(fn));
  assert.ok(!/selectedIndex\s*=\s*1/.test(fn), 'team 2 must not be pre-selected');
  // Scan Matchup already refuses an empty side
  assert.ok(/if \(!t1 \|\| !t2 \|\| t1 === t2\) \{ notify\('Pick two different teams\.'/.test(html));
});

test('day strip: fades on the side with more to scroll, brighter arrows, chosen day kept in view', () => {
  assert.ok(/function fadeEdges\(el\)/.test(html));
  assert.ok(/fadeEdges\(strip\); fadeEdges\(document\.getElementById\('schedule-strip'\)\);/.test(html));
  assert.ok(/\.fade-x\{--fl:0;--fr:0;/.test(html));
  assert.ok(/\.day-nav\{color:var\(--text\);border-color:var\(--border2\);\}/.test(html));
});

test('fadeEdges switches the fade on only where there is more to scroll to', () => {
  const src = html.slice(html.indexOf('function fadeEdges(el)'), html.indexOf('function renderDayStrip()'));
  const listeners = {}; const props = {};
  const el = { scrollLeft: 0, clientWidth: 200, scrollWidth: 500, classList: { add() {} }, style: { setProperty: (k, v) => { props[k] = v; } }, addEventListener: (t, f) => { listeners[t] = f; } };
  const sandbox = { window: { addEventListener() {} }, ResizeObserver: undefined, MutationObserver: undefined };
  new Function('window', 'ResizeObserver', 'MutationObserver', src + '\nfadeEdges(arguments[3]);')(sandbox.window, undefined, undefined, el);
  assert.deepEqual([props['--fl'], props['--fr']], ['0', '1']);   // at the start: more to the right
  el.scrollLeft = 150; listeners.scroll();
  assert.deepEqual([props['--fl'], props['--fr']], ['1', '1']);   // middle: both sides
  el.scrollLeft = 300; listeners.scroll();
  assert.deepEqual([props['--fl'], props['--fr']], ['1', '0']);   // at the end: more to the left only
  el.scrollWidth = 200; el.scrollLeft = 0; listeners.scroll();
  assert.deepEqual([props['--fl'], props['--fr']], ['0', '0']);   // everything fits: no fade
});

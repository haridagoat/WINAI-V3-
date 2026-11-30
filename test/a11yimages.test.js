// Review items 19 and 20: the responsible-gambling notice on every page, alt text on every logo and headshot, and the phone toggles in full-width rows.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

test('the 21+ and 1-800-GAMBLER notice sits outside every page panel, so it is on every page', () => {
  const foot = html.indexOf('<footer><p class="rg-foot">');
  assert.ok(foot > 0);
  const mainEnd = html.indexOf('</main>');
  assert.ok(mainEnd > 0 && foot > mainEnd, 'the footer must come after </main>, not inside a panel');
  assert.ok(/Must be 21\+/.test(html.slice(foot, foot + 300)) && /tel:18004262537/.test(html.slice(foot, foot + 400)));
  // panels are the only thing that hides: the footer is not a panel and nothing hides it by page
  assert.ok(!/footer\s*\{[^}]*display\s*:\s*none/.test(html) && !/\.rg-foot\s*\{[^}]*display\s*:\s*none/.test(html));
});

test('no logo or headshot is left with an empty alt, and the text names the team or player', () => {
  assert.equal((html.match(/alt=""/g) || []).length, 0, 'every image needs real alt text');
  assert.ok(/alt="\$\{escapeHtml\(p\.name \|\| 'Player'\)\}" loading="lazy" onerror="this\.outerHTML='<div class=&quot;ph&quot;>/.test(html));   // injury list headshot
  assert.ok(/class="tm-logo \$\{cls \|\| ''\}" src="\$\{url\}" alt="\$\{escapeHtml\(name \|\| 'Team'\)\} logo"/.test(html));                  // matchup team logos
  assert.ok(/const logo = \(u, team\) => u \? `<img class="td-lg" src="\$\{u\}" alt="\$\{escapeHtml\(team \|\| 'Team'\)\} logo"/.test(html));      // game card logos
  assert.ok(/\$\{logo\(aL, g\.away\)\}/.test(html) && /\$\{logo\(hL, g\.home\)\}/.test(html));
  assert.ok(/class="gs-lg" src="\$\{teamLogoUrl\(i\.league, i\.n\)\}" alt="\$\{escapeHtml\(i\.n\)\} logo"/.test(html));                          // search result logos
  assert.ok(/class="pk-av" src="\$\{url\}" alt="\$\{escapeHtml\(name \|\| 'Player'\)\}"/.test(html));                                            // pick avatars
});

test('on a phone the league and Model/Blend toggles each fill a row under the heading', () => {
  const m = /@media \(max-width:760px\)\{\s*\.td-title\{align-items:stretch;\}\s*\.td-ctl\{flex:1 1 100%;flex-direction:column;align-items:stretch;justify-content:flex-start;gap:8px;\}\s*\.td-ctl \.td-seg\{display:flex;width:100%;\}\s*\.td-ctl \.td-seg button\{flex:1 1 0;min-width:0;/.exec(html);
  assert.ok(m, 'the phone rule for the Board toggles is missing');
  assert.ok(/id="td-seg" role="group" aria-label="League"/.test(html) && /id="td-proj" role="group" aria-label="Projection shown"/.test(html));
});

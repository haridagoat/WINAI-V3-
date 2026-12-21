// Sportsbook logos: each book the odds feed returns shows its logo beside its name (or an initials badge if it has no logo file).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

// The helper, lifted out of the page and run with the page's own escapeHtml.
const lf = html.replace(/\r\n/g, '\n');   // the page file uses CRLF line endings
const a = lf.indexOf('const BOOK_ICONS');
const b = lf.indexOf('\n}\n', lf.indexOf('function bookMark')) + 3;
assert.ok(a > 0 && b > a, 'bookMark helper not found');
const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const { bookMark, BOOK_ICONS } = new Function('escapeHtml', lf.slice(a, b) + '\nreturn { bookMark, BOOK_ICONS };')(escapeHtml);

test('every logo the helper points at is a real PNG in public/books', () => {
  for (const [key, file] of Object.entries(BOOK_ICONS)) {
    const f = path.join(root, 'public', 'books', file + '.png');
    assert.ok(fs.existsSync(f), `${key}: public/books/${file}.png is missing`);
    const head = fs.readFileSync(f).subarray(0, 8);
    assert.deepEqual([...head], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${file}.png is not a PNG`);
    assert.ok(fs.statSync(f).size < 60 * 1024, `${file}.png is bigger than a small icon should be`);
  }
});

test('the odds feed\'s own titles find their logo, whatever the case or punctuation', () => {
  for (const [title, file] of [['FanDuel', 'fanduel'], ['DraftKings', 'draftkings'], ['BetMGM', 'betmgm'], ['BetRivers', 'betrivers'], ['Caesars', 'caesars'], ['Fanatics', 'fanatics'], ['Circa Sports', 'circa'], ['FANDUEL', 'fanduel']]) {
    const out = bookMark(title);
    assert.ok(out.includes(`src="/books/${file}.png"`), `${title} should use ${file}.png, got ${out}`);
    assert.ok(out.includes(`alt="${title} logo"`), `${title} needs alt text that names the book`);
  }
});

test('a book with no logo file gets an initials badge that is hidden from screen readers, and no image', () => {
  for (const [title, ini] of [['Bovada', 'BOV'], ['BetOnline.ag', 'BOL'], ['BetUS', 'BUS'], ['MyBookie.ag', 'MYB'], ['LowVig.ag', 'LV'], ['Some New Book', 'SOM']]) {
    const out = bookMark(title);
    assert.ok(!out.includes('<img'), `${title} has no logo file`);
    assert.ok(out.includes('aria-hidden="true"') && out.includes('>' + ini + '<'), `${title} badge: ${out}`);
  }
});

test('no book name, no mark; a book name with markup in it cannot inject any', () => {
  assert.equal(bookMark(''), '');
  assert.equal(bookMark(null), '');
  assert.equal(bookMark(undefined), '');
  const evil = bookMark('FanDuel"><script>alert(1)</script>');
  assert.ok(!/<script/i.test(evil) && !/"><script/.test(evil));
  assert.ok(!/<script/i.test(bookMark('<img src=x onerror=alert(1)>')));
});

test('the logo is added everywhere a book is named, next to the existing name', () => {
  assert.ok(/<span class="n">\$\{bookMark\(x\.name\)\}\$\{escapeHtml\(x\.name\)\}/.test(html), 'Analyze Market Odds card');
  assert.ok(/This number is from \$\{who\}\.">\$\{bookMark\(p\.book\)\}\$\{who\} · books/.test(html), 'the line-source note');
  assert.ok(/<small>\$\{bookMark\(p\.book\)\}\$\{escapeHtml\(p\.book \|\| ''\)\}\$\{price != null \? ' ' \+ \(price > 0/.test(html), 'game card rows');
  assert.ok(/<small>\$\{bookMark\(p\.book\)\}\$\{escapeHtml\(p\.book \|\| ''\)\}\$\{price != null \? ' ' \+ bdOdds\(price\)/.test(html), 'ranks 4 to 10 rows');
  assert.ok(/<td>\$\{bookMark\(r\.book\)\}\$\{escapeHtml\(r\.book\)\}\$\{tags\(r\)\}<\/td>/.test(html), 'the all-books table');
  assert.ok(/<small>\$\{bookMark\(p\.book\)\}\$\{escapeHtml\(p\.book \|\| ''\)\}<\/small>/.test(html), 'the prop list price block');
});

test('the logo styles size it per place and keep it from squeezing the text', () => {
  assert.ok(/\.bkl\{display:inline-block;flex:none;width:18px;height:18px;border-radius:22%/.test(html));
  for (const sel of ['.nx-odd .bkl{', '.bk-t .bkl{', '.td-gp-n small .bkl,.bd-mkt .bkl,.bd-price small .bkl{']) assert.ok(html.includes(sel), sel + ' is missing');
});

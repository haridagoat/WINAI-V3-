#!/usr/bin/env node
// Baseline backtest on real stored lines (lib/baseline.js does the scoring).
//
//   node scripts/backtest/baseline.js --db /path/to/winai.db [--json out.json] [--md out.md]
//
// The database is never opened in place: it is copied to the system temp folder first and the copy is read, so the original (and any
// -wal / -shm beside it) is left exactly as it was. NBA rows only. Prints the tables; --md writes them as markdown, --json the full numbers.
const fs = require('fs'), os = require('os'), path = require('path');
const { DatabaseSync } = require('node:sqlite');
const baseline = require('../../lib/baseline');
const modelParams = require('../../lib/params');

const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const dbPath = arg('--db');
if (!dbPath || !fs.existsSync(dbPath)) { console.error('Usage: node scripts/backtest/baseline.js --db /path/to/winai.db [--json out.json] [--md out.md]'); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'winai-baseline-'));
const copy = path.join(tmp, 'winai.db');
fs.copyFileSync(dbPath, copy);
for (const ext of ['-wal']) if (fs.existsSync(dbPath + ext) && fs.statSync(dbPath + ext).size > 0) fs.copyFileSync(dbPath + ext, copy + ext);   // unflushed writes, if any

let out;
try {
  const db = new DatabaseSync(copy);
  const scanRows = db.prepare("SELECT date, player, prop_type, data, actual, grade_note FROM scan_props WHERE league = 'nba'").all().map(r => ({ ...r, data: JSON.parse(r.data) }));
  const pickEntries = db.prepare("SELECT data FROM picks WHERE league = 'nba' AND source = 'auto'").all().map(r => JSON.parse(r.data));
  const t3 = db.prepare("SELECT value FROM meta WHERE key = 'top3:history'").get();
  const top3History = t3 ? JSON.parse(t3.value) : [];
  db.close();
  const minEv = modelParams.get().market.minEv ?? 0.03;
  out = { source: path.basename(dbPath), generatedAt: new Date().toISOString(), rows: { scan: scanRows.length, logged: pickEntries.length, top3Days: top3History.length }, ...baseline.buildBaseline({ scanRows, pickEntries, top3History, minEv }) };
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

const v = x => (x == null ? '–' : String(x));
const ci = s => (s.ci95 ? `${s.ci95[0]}–${s.ci95[1]}` : '–');
function table(rows, first) {
  const head = `| ${first} | graded | W-L-P | hit % | 95% CI | ROI @-110 | ROI @ price (n) | sample |\n|---|---:|---:|---:|---:|---:|---:|---|`;
  return head + '\n' + rows.map(([k, s]) => `| ${k} | ${s.decided} | ${s.wins}-${s.losses}-${s.pushes} | ${v(s.hitRate)} | ${ci(s)} | ${v(s.roiPickem)}% | ${s.roiAtPrice == null ? '–' : s.roiAtPrice + '%'} (${s.pricedN}) | ${s.trust} |`).join('\n');
}
function bucketTable(buckets, label) {
  return `| ${label} | graded | mean stated | hit % | 95% CI | ROI @-110 | sample |\n|---|---:|---:|---:|---:|---:|---|\n` +
    buckets.map(b => `| ${b.bucket} | ${b.decided} | ${b.meanValue == null ? '–' : (label === 'confidence' ? b.meanValue.toFixed(1) : (b.meanValue * 100).toFixed(1) + '%')} | ${v(b.hitRate)} | ${ci(b)} | ${v(b.roiPickem)}% | ${b.trust} |`).join('\n');
}
function section(name, r) {
  if (!r.overall.n) return `### ${name}\n\nNo graded rows.\n`;
  return [`### ${name}`, `Dates ${r.dateRange[0]} to ${r.dateRange[1]}.`, '',
    table([['all', r.overall], ...Object.entries(r.byMarket), ...Object.entries(r.bySide).map(([k, s]) => [`side: ${k}`, s]), ...Object.entries(r.byEra).map(([k, s]) => [`rule: ${k}`, s])], 'slice'), '',
    '**By confidence score** (25–97 reliability score, not a win chance):', '', bucketTable(r.confidence, 'confidence'), '',
    `**By stated win chance** (the app's final chance for the called side${r.probability.brier ? `; Brier ${r.probability.brier.brier} on ${r.probability.brier.n}` : ''}):`, '', bucketTable(r.probability.buckets, 'stated chance'), ''].join('\n');
}
const md = [section('Every scanned prop (scan_props, called side)', out.scan), section(`Pick-bar props (called side EV ≥ ${out.params.minEv * 100}%)`, out.picks),
  section('Logged system picks (Track tab, top 3 per game)', out.logged), section('Top 3 Most Confident (frozen daily)', out.top3)].join('\n');

if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify(out, null, 2));
if (arg('--md')) fs.writeFileSync(arg('--md'), md);
console.log(md);
console.log('\nSkipped scan rows:', JSON.stringify(out.scan.skipped));
console.log('Skipped logged picks:', JSON.stringify(out.logged.skipped), '| stored-result mismatches:', out.logged.storedResultMismatches, '| confidence on older scale (left out of confidence buckets):', out.logged.confidenceExcludedOlderScale);

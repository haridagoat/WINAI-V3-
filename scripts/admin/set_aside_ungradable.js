#!/usr/bin/env node
// One-off cleanup (PLAN item 2): NBA auto picks whose game never appeared in the stats log (the grader gave up after 3 days: preseason dates,
// the opening-week gap) become NO_BET with a note. Nothing is deleted; NO_BET keeps them out of every record.
//
// Dry run by default: it lists what it would change and writes nothing. It changes the database only with --apply.
//   node scripts/admin/set_aside_ungradable.js --db /path/to/winai.db            (dry run)
//   node scripts/admin/set_aside_ungradable.js --db /path/to/winai.db --apply    (writes)
// Run it on production only after the owner approves; take a backup first.
const path = require('path'), fs = require('fs');
const { createStore } = require('../../lib/db');
const { setAsideUngradable } = require('../../lib/datachecks');

const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const dbPath = arg('--db'), apply = process.argv.includes('--apply'), league = arg('--league') || 'nba';
if (!dbPath || !fs.existsSync(dbPath)) { console.error('Give an existing database with --db <path>.'); process.exit(2); }

const store = createStore({ dbPath: path.resolve(dbPath), jsonPath: path.join(path.dirname(path.resolve(dbPath)), 'clv_unused.json'), log: () => {} });
const entries = store.loadPicks();
const hits = setAsideUngradable(entries, { league, apply });
const byDate = {};
for (const e of hits) byDate[e.date] = (byDate[e.date] || 0) + 1;
console.log(`${hits.length} ${league.toUpperCase()} auto picks cannot be graded (of ${entries.length} picks).`);
for (const d of Object.keys(byDate).sort()) console.log(`  ${d}  ${byDate[d]}`);
if (!apply) { console.log('Dry run: nothing written. Add --apply to set them aside.'); process.exit(0); }
if (!hits.length) { console.log('Nothing to change.'); process.exit(0); }
store.savePicks(entries);
console.log(`Set aside ${hits.length} picks as NO_BET.`);

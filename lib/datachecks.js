// Nightly data checks. Each one looks at something that quietly goes wrong, fixes it when the fix is safe,
// and says what it did. A check that cannot fix its problem asks for you instead (an alert, never a guess).
//
// What it may fix by itself: a stale slate cache, a missing backup, a stat file the server can re-fetch,
// picks that are overdue for grading.
// What it only reports: impossible values in picks or stats, a damaged database, low Odds credits, sign-in
// that is not set up. It never edits a pick or a stat.
//
// Everything the checks touch arrives in `ctx`, so each rule is tested with fakes (test/datachecks.test.js).
const statSchema = require('./statschema');
const HOUR = 3600 * 1000, DAY = 24 * HOUR;

// Rough seasons, by month/day. Out of season a stale stat file is expected, not a fault.
const SEASONS = { nba: { from: [10, 15], to: [6, 30] }, wnba: { from: [5, 1], to: [10, 31] } };
function inSeason(league, date) {
  const s = SEASONS[league]; if (!s) return true;
  const md = (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
  const a = s.from[0] * 100 + s.from[1], b = s.to[0] * 100 + s.to[1];
  return a <= b ? md >= a && md <= b : md >= a || md <= b;
}

// What today's games are, from ESPN scoreboard events (each carries season.type: 1 preseason, 2 regular season, 3 postseason, 5 play-in,
// and a matching season.slug). 'preseason' only when every game is a preseason game; null when there are no games or none says.
// The rough SEASONS window above lets preseason games through in mid-October; this tells them apart (PLAN item 2).
function seasonPhaseOf(events) {
  const phases = (events || []).map(e => {
    const t = Number(e?.season?.type), slug = String(e?.season?.slug || '');
    if (t === 1 || /^pre/i.test(slug)) return 'preseason';
    if (t === 2 || /^regular/i.test(slug)) return 'regular';
    if (t === 3 || t === 5 || /^post|play-?in/i.test(slug)) return 'post';
    return null;
  }).filter(Boolean);
  if (!phases.length) return null;
  if (phases.includes('post')) return 'post';
  if (phases.includes('regular')) return 'regular';
  return 'preseason';
}

// The auto picks that can never be graded: the grader stopped looking for their game ("no matching game in the stats log after 3 days",
// mostly preseason dates and the opening week). One-off cleanup (scripts/admin/set_aside_ungradable.js) turns them into NO_BET with a note:
// nothing is deleted, and NO_BET keeps them out of every record. Returns the entries it would change; `apply` changes them in place.
const UNMATCHED_NOTE = 'no matching game in the stats log after 3 days';
function setAsideUngradable(entries, { league = 'nba', apply = false, note = 'Set aside: its game never appeared in the stats log (preseason or a game the feed does not carry), so it cannot be graded.' } = {}) {
  const hits = (entries || []).filter(e => e && e.source === 'auto' && e.league === league && e.result == null && !e.superseded && e.gradeNote === UNMATCHED_NOTE);
  if (apply) for (const e of hits) { e.result = 'NO_BET'; e.setAside = true; e.notes = note; }
  return hits;
}

const ago = ms => ms < HOUR ? 'under an hour ago' : ms < DAY ? `${Math.round(ms / HOUR)} hours ago` : `${Math.round(ms / DAY)} days ago`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function buildChecks(ctx) {
  const now = () => (ctx.now ? ctx.now() : Date.now());
  const ok = detail => ({ status: 'ok', detail });
  const fixed = detail => ({ status: 'fixed', detail });
  const bad = detail => ({ status: 'bad', detail });

  // A stat file the server can re-fetch itself (it runs the same Python script the 7 AM job runs).
  // One attempt per run, and never more than one every six hours, so a broken source is not hammered.
  const statFile = (league, label) => ({
    key: `stats-${league}`, name: `${label} stat files`,
    description: `Refreshed in the last 48 hours while the ${label} season is on`,
    async run() {
      const m = ctx.fileMtime(league);
      const age = m == null ? null : now() - m;
      const season = inSeason(league, new Date(now()));
      if (m != null && age <= 48 * HOUR) return ok(`Updated ${ago(age)}.`);
      if (!season) return ok(m == null ? 'Not found, but it is the off season.' : `Off season. Last updated ${ago(age)}.`);
      const key = `datachecks:refresh:${league}`, last = Number(ctx.store.getMeta(key) || 0);
      if (!ctx.refreshStats || now() - last < 6 * HOUR) return bad(`${m == null ? 'Not found' : `Last updated ${ago(age)}`}. ${ctx.refreshStats ? 'A refresh was already tried in the last 6 hours.' : 'This server cannot refresh it.'} Run the ${label} stats script on your own computer.`);
      ctx.store.setMeta(key, String(now()));
      let err = null;
      try { await ctx.refreshStats(league); } catch (e) { err = e.message; }
      const m2 = ctx.fileMtime(league);
      if (m2 != null && now() - m2 <= 48 * HOUR) return fixed(`Was ${m == null ? 'missing' : ago(age)}. Re-fetched it just now.`);
      return bad(`${m == null ? 'Not found' : `Last updated ${ago(age)}`}. The automatic refresh ${err ? `failed (${err})` : 'did not update the file'}. Run the ${label} stats script on your own computer.`);
    },
  });

  return [
    statFile('nba', 'NBA'),
    statFile('wnba', 'WNBA'),

    {
      key: 'slate-cache', name: 'Slate cache', description: 'The saved slate scan belongs to today',
      async run() {
        const today = ctx.today(), stale = [];
        for (const [lg, dateKey] of Object.entries(ctx.slateCacheDates())) if (dateKey && dateKey !== today) stale.push(lg.toUpperCase());
        if (!stale.length) return ok('Nothing left over from an earlier day.');
        for (const lg of stale) ctx.clearSlateCache(lg.toLowerCase());
        return fixed(`Found an old ${stale.join(' and ')} scan. Cleared it so the next scan starts clean.`);
      },
    },

    {
      key: 'backup', name: 'Database backup', description: 'A backup exists from the last 26 hours',
      async run() {
        if (ctx.store.backend !== 'sqlite') return ok('Not using the SQLite file, so there is nothing to back up.');
        const newest = ctx.newestBackupMtime();
        if (newest != null && now() - newest < 26 * HOUR) return ok(`Newest backup is ${ago(now() - newest)}.`);
        try { ctx.runBackup(); } catch (e) { return bad(`No recent backup, and writing one failed: ${e.message}`); }
        const after = ctx.newestBackupMtime();
        return after != null && now() - after < 26 * HOUR ? fixed(newest == null ? 'There was no backup. Wrote one just now.' : `Newest was ${ago(now() - newest)}. Wrote a fresh one.`) : bad('A backup was attempted but no file appeared.');
      },
    },

    {
      // A backup on the same disk as the database is lost with it. This keeps an encrypted copy elsewhere and, once a week,
      // restores the newest one into a scratch file to prove it opens. Once people have accounts, not having this is a fault.
      key: 'offsite', name: 'Offsite backup', description: 'An encrypted copy is stored outside this server, and a restore test passed this week',
      async run() {
        const off = ctx.offsite;
        if (!off?.configured) {
          const n = ctx.store.countUsers ? ctx.store.countUsers() : 0;
          return n > 0 ? bad(`${plural(n, 'person')} ${n === 1 ? 'has' : 'have'} an account, but the only backups are on this server's own disk. Set up the offsite bucket (see DEPLOY_TO_RAILWAY.md, "Offsite backups").`) : ok('Not set up yet. Fine while nobody has an account; set it up before launch.');
        }
        const parts = []; let didFix = false;
        const lastUp = Date.parse(ctx.store.getMeta('offsite:last_upload') || '') || 0;
        if (!lastUp || now() - lastUp > 26 * HOUR) {
          try { const r = await ctx.offsiteUpload(); ctx.store.setMeta('offsite:last_upload', new Date(now()).toISOString()); didFix = true; parts.push(`Uploaded a fresh copy (${Math.round(r.bytes / 1024)} KB).`); }
          catch (e) { return bad(`The last upload was ${lastUp ? ago(now() - lastUp) : 'never'}, and uploading now failed: ${e.message}`); }
        } else parts.push(`Last upload ${ago(now() - lastUp)}.`);
        const lastVer = Date.parse(ctx.store.getMeta('offsite:last_verify') || '') || 0;
        if (!lastVer || now() - lastVer > 7 * DAY) {
          try {
            const v = await ctx.offsiteVerify();
            ctx.store.setMeta('offsite:last_verify', new Date(now()).toISOString());
            parts.push(`Restore test passed: ${plural(v.users, 'account')} and ${plural(v.picks, 'pick')} came back from the newest copy.`);
          } catch (e) { return bad(`${parts.join(' ')} The restore test FAILED, so this copy cannot be relied on: ${e.message}`); }
        } else parts.push(`Restore test passed ${ago(now() - lastVer)}.`);
        return didFix ? fixed(parts.join(' ')) : ok(parts.join(' '));
      },
    },

    {
      key: 'admin-2fa', name: 'Admin sign-in protection', description: 'The admin page needs a code from your phone as well as the token',
      async run() {
        if (ctx.adminTotpOn) return ok('The admin page asks for a 6-digit code as well as the token.');
        const people = ctx.store.countUsers ? ctx.store.countUsers() : 0;
        return people > 0 ? bad('Anyone who learns the admin token gets everything, including every account. Turn on the second factor: run "node scripts/make-admin-2fa.js" and set ADMIN_TOTP_SECRET.') : ok('Not on yet. Turn it on before launch: run "node scripts/make-admin-2fa.js".');
      },
    },

    {
      // Problems are only useful if something tells you. Needs a webhook for errors and an outside heartbeat for "the site is down".
      key: 'monitoring', name: 'Errors and uptime alerts', description: 'You are told when something breaks or the site goes down',
      async run() {
        const m = ctx.monitoring ? ctx.monitoring() : { webhook: false, heartbeat: { configured: false } };
        const people = ctx.store.countUsers ? ctx.store.countUsers() : 0;
        const missing = [];
        if (!m.webhook) missing.push('ADMIN_ALERT_WEBHOOK (a Discord or Slack webhook, so errors reach you)');
        if (!m.heartbeat?.configured) missing.push('HEARTBEAT_URL (a Healthchecks.io-style check, so you hear when the site is down)');
        else if (m.heartbeat.lastError) return bad(`The heartbeat could not be sent: ${m.heartbeat.lastError}`);
        if (missing.length) return people > 0 ? bad(`Nothing will tell you when something breaks. Set ${missing.join(' and ')}.`) : ok(`Not set up yet. Before launch, set ${missing.join(' and ')}.`);
        return ok(`Alerts go to your webhook${m.heartbeat.lastOk ? `; the last heartbeat was ${ago(now() - Date.parse(m.heartbeat.lastOk))}` : ''}.`);
      },
    },

    {
      key: 'errors', name: 'Errors in the last 24 hours', description: 'No repeated server errors or crashes',
      async run() {
        const g = ctx.errorGroups ? ctx.errorGroups({ sinceMs: 24 * HOUR }) : [];
        const server = g.filter(x => x.source !== 'client'), total = g.reduce((n, x) => n + x.count, 0);
        const crashes = server.filter(x => x.source === 'process').reduce((n, x) => n + x.count, 0);
        const repeated = server.filter(x => x.count >= 5);
        if (crashes) return bad(`${plural(crashes, 'crash')} in the last 24 hours (${server.find(x => x.source === 'process').message}). See Errors on this page.`);
        if (repeated.length) return bad(`${repeated[0].route || 'A route'} failed ${repeated[0].count} times: ${repeated[0].message}${repeated.length > 1 ? ` (and ${repeated.length - 1} more problems)` : ''}.`);
        return ok(total ? `${plural(total, 'error')} in 24 hours, none repeated.` : 'No errors in the last 24 hours.');
      },
    },

    {
      key: 'db-integrity', name: 'Database health', description: 'SQLite reports no damage',
      async run() {
        if (typeof ctx.store.integrityCheck !== 'function') return ok('Not applicable without the SQLite file.');
        const r = ctx.store.integrityCheck();
        return r.length === 1 && r[0] === 'ok' ? ok('Integrity check passed.') : bad(`SQLite reported: ${r.slice(0, 3).join('; ')}. Restore the newest backup.`);
      },
    },

    {
      key: 'picks-values', name: 'Pick values', description: 'No impossible lines, confidences or results in saved picks',
      async run() {
        const picks = ctx.picks(), seen = new Set(), problems = [];
        const RESULTS = new Set(['WIN', 'LOSS', 'PUSH', 'NO_BET']);
        for (const p of picks) {
          const why = [];
          if (seen.has(p.id)) why.push('duplicate id'); seen.add(p.id);
          if (p.line != null && (!isFinite(p.line) || p.line < 0 || p.line > 500)) why.push(`line ${p.line}`);
          if (p.confidence != null && (!isFinite(p.confidence) || p.confidence < 0 || p.confidence > 100)) why.push(`confidence ${p.confidence}`);
          if (p.result != null && !RESULTS.has(p.result)) why.push(`result ${p.result}`);
          if (p.actualStat != null && (!isFinite(p.actualStat) || p.actualStat < 0)) why.push(`actual stat ${p.actualStat}`);
          if (why.length) problems.push(`#${p.id} ${why.join(', ')}`);
        }
        return problems.length ? bad(`${plural(problems.length, 'pick')} look wrong: ${problems.slice(0, 3).join('; ')}${problems.length > 3 ? '…' : ''}. Nothing was changed.`) : ok(`${picks.length.toLocaleString('en-US')} picks checked.`);
      },
    },

    {
      key: 'stat-values', name: 'Stat values', description: 'No negative or impossible numbers in the stat files (minutes per game, shots made vs attempted)',
      async run() {
        let rows = 0; const problems = [];
        for (const lg of ['nba', 'wnba']) {
          const data = ctx.statRows(lg);
          if (!Array.isArray(data)) continue;
          for (const r of data) {
            rows++;
            const n = k => (r[k] == null ? null : Number(r[k]));
            // The stat files hold season totals (minutes included), so minutes are judged per game played.
            const min = n('MIN'), gp = n('GP'), fgm = n('FGM'), fga = n('FGA');
            const neg = ['MIN', 'GP', 'PTS', 'REB', 'AST', 'FGM', 'FGA'].some(k => n(k) != null && n(k) < 0);
            const perGame = gp > 0 && min != null ? min / gp : null;
            if (neg || (perGame != null && perGame > 48.5) || (gp != null && gp > 90) || (fgm != null && fga != null && fgm > fga)) problems.push(`${lg.toUpperCase()} ${r.PLAYER_NAME || r.PLAYER_ID}`);
          }
        }
        return problems.length ? bad(`${plural(problems.length, 'player row')} look wrong: ${problems.slice(0, 3).join('; ')}${problems.length > 3 ? '…' : ''}. Nothing was changed.`) : ok(`${rows.toLocaleString('en-US')} player rows checked.`);
      },
    },

    {
      key: 'stat-schema', name: 'Stat file columns', description: 'The stat files have the columns the projection reads, and enough rows',
      async run() {
        if (!ctx.readStat) return ok('Not available here.');
        const problems = []; let files = 0;
        for (const lg of ['nba', 'wnba']) {
          if (!inSeason(lg, new Date(now()))) continue;                       // out of season the files are old or partial on purpose
          files += Object.keys(statSchema.REQUIRED[lg]).length;
          for (const f of statSchema.checkLeague(lg, ctx.readStat)) problems.push(`${lg.toUpperCase()} ${f.file}: ${f.problems.join('; ')}`);
        }
        if (!files) return ok('Both leagues are out of season, so nothing to check.');
        return problems.length
          ? bad(`${plural(problems.length, 'stat file')} changed shape: ${problems.slice(0, 3).join(' | ')}${problems.length > 3 ? '…' : ''}. nba.com may have renamed a column. Projections that read it would be wrong, so check the Python script. Nothing was changed.`)
          : ok(`${plural(files, 'file')} checked, every column the projection reads is there.`);
      },
    },

    {
      key: 'grading', name: 'Pick grading', description: 'Picks from more than 3 days ago have a result or a reason',
      async run() {
        const cutoff = ctx.daysAgo(3);
        const stuck = () => ctx.picks().filter(e => e.source === 'auto' && !e.result && !e.gradeNote && e.date && e.date < cutoff).length;
        const n = stuck();
        if (!n) return ok('Nothing is overdue.');
        try { await ctx.runGrade(); } catch (e) { return bad(`${plural(n, 'pick')} overdue, and grading failed: ${e.message}`); }
        const left = stuck();
        return left === 0 ? fixed(`${plural(n, 'pick')} were overdue. Ran grading and cleared them.`) : bad(`${plural(left, 'pick')} are still overdue after a grading run. Look at the Health tab.`);
      },
    },

    {
      key: 'ai-key', name: 'AI write-ups', description: 'The Anthropic key is accepted, so the written breakdowns and analyses work',
      async run() {
        if (!ctx.aiKeyCheck) return ok('Not checked here.');
        const r = await ctx.aiKeyCheck();
        if (r.state === 'ok') return ok('The Anthropic key is accepted.');
        if (r.state === 'missing') return bad('ANTHROPIC_KEY is not set, so every written breakdown and analysis fails. Add it in Railway (and .env).');
        if (r.state === 'refused') return bad(`Anthropic refuses the key (${r.message || 'invalid key'}), so every written breakdown and analysis fails ("a data source is not answering" on the page). Make a new key at console.anthropic.com, API keys, and set ANTHROPIC_KEY in Railway and in .env.`);
        if (r.state === 'model') return bad(`Anthropic does not know the model the app asks for (${r.message || 'model not found'}). Set ANTHROPIC_MODEL to a current model name in Railway.`);
        return ok(`Anthropic did not answer this time (${r.message || 'no answer'}); it is checked again tomorrow.`);
      },
    },

    {
      key: 'odds-credits', name: 'Odds credits', description: 'Enough credits left for one full scan',
      async run() {
        const b = ctx.creditBudget();
        if (!b.known) return ok('The Odds API has not reported its credits yet.');
        return b.canScan ? ok(`${b.remaining} credits left.`) : bad(`${b.remaining} left, and a full scan needs about ${b.scanCost}. The 10 AM scan will be skipped until you add credits.`);
      },
    },

    {
      key: 'accounts', name: 'Sign-in', description: 'Accounts work and can send confirmation and reset emails',
      async run() {
        const a = ctx.authStatus();
        if (!a.enabled) return bad(a.detail);
        // With confirmation switched off, missing email is a known, chosen gap (reset emails wait for a verified domain), not an alarm.
        return a.mailReady === false && a.confirmRequired !== false ? bad(a.detail) : ok(a.detail || 'Sign-in and email are set up.');
      },
    },

    {
      key: 'payments', name: 'Payments', description: 'The paywall and Stripe are set up together',
      async run() {
        const b = ctx.billingStatus();
        if (b.lockOnly) return b.on ? ok('The lock is on with no checkout (PAYWALL=lock). Free visitors see the blurred view; Pro is given by hand from the admin Users tab.') : bad('PAYWALL=lock is set but sign-in is not working, so the limits are NOT being applied.');
        if (!b.requested) return ok(b.configured ? 'Stripe is set up but PAYWALL is not "on", so everyone still has full access.' : 'The paywall is off. Everyone has full access.');
        if (!b.configured) return bad(`PAYWALL is on but Stripe is not fully set up (missing ${b.missing.join(', ')}), so the limits are NOT being applied.`);
        if (!b.on) return bad('PAYWALL is on and Stripe is set up, but sign-in is not working, so the limits are NOT being applied.');
        return ok(`The paywall is on (Stripe ${b.mode} mode). ${b.lastWebhookAt ? 'Last webhook received ' + ago(now() - new Date(b.lastWebhookAt).getTime()) + '.' : 'No webhook received yet.'}`);
      },
    },

    {
      key: 'unclaimed', name: 'Old saved props', description: 'Props saved before accounts all belong to someone',
      async run() {
        const n = ctx.store.countUnclaimedPicks ? ctx.store.countUnclaimedPicks() : 0;
        if (!n) return ok('Every saved prop has an owner.');
        return ctx.adminEmail
          ? ok(`${plural(n, 'older prop')} will move to ${ctx.adminEmail} the first time that address signs in.`)
          : bad(`${plural(n, 'older prop')} have no owner and nobody can see them. Set ADMIN_EMAIL to your address and sign in once.`);
      },
    },
  ];
}

// Runs every check once (each one isolated, so a crash in one never stops the rest), records the result,
// logs what was fixed, and alerts only when something newly needs a person.
async function runAll({ checks, store, alerts, now = () => Date.now(), log = () => {} }) {
  const prev = (() => { try { return JSON.parse(store.getMeta('datachecks:last') || 'null'); } catch (_) { return null; } })();
  const prevBad = new Set((prev?.checks || []).filter(c => c.status === 'bad').map(c => c.key));
  const out = [];
  for (const c of checks) {
    const t0 = now();
    let r;
    try { r = await c.run(); } catch (e) { r = { status: 'bad', detail: `The check itself failed: ${e.message}` }; }
    out.push({ key: c.key, name: c.name, description: c.description, status: r.status, detail: r.detail, ms: now() - t0 });
  }
  const counts = { ok: 0, fixed: 0, bad: 0 };
  for (const c of out) counts[c.status]++;
  const result = { ranAt: new Date(now()).toISOString(), checks: out, counts };
  store.setMeta('datachecks:last', JSON.stringify(result));
  store.addEvent('datacheck', counts.bad ? 'warn' : 'info', `Ran ${out.length} data checks: ${counts.ok} healthy, ${counts.fixed} fixed themselves, ${counts.bad} need you.`);
  for (const c of out) {
    if (c.status === 'fixed') store.addEvent('datacheck', 'info', `Fixed ${c.name}: ${c.detail}`);
    if (c.status === 'bad' && !prevBad.has(c.key)) await alerts?.notify({ key: `datacheck:${c.key}`, level: 'warn', kind: 'datacheck', message: `${c.name}: ${c.detail}` });
    if (c.status !== 'bad' && prevBad.has(c.key)) { store.addEvent('datacheck', 'info', `${c.name} is back to normal.`); alerts?.resolve(`datacheck:${c.key}`); }
  }
  log(`[DataChecks] ${counts.ok} ok, ${counts.fixed} fixed, ${counts.bad} need attention`);
  return result;
}

module.exports = { buildChecks, runAll, inSeason, SEASONS, seasonPhaseOf, setAsideUngradable, UNMATCHED_NOTE };

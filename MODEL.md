# MODEL.md: NBA model changes, Phase 4a

What changed in the NBA projection, edge, confidence and pick logic, the backtest behind each change (including the rejected ones), and the projection schema the UI and the narrative build on. WNBA logic is unchanged throughout: every new setting is read for NBA only, and the WNBA routes are untouched (tests: `test/play.test.js`, `test/projection-params.test.js`).

## How the changes were tested

**Replay backtest** (`scripts/backtest/replay.js`, `lib/replay.js`)
- Takes every graded NBA scan prop stored in the database.
- Rebuilds the player's stats as of the morning of that game, from earlier games only.
- Re-runs the projection and the server's own `assessProp` on the books and prices stored with the prop.
- Grades the call against the real stat.

**Sample**
- Data: the 2026-11-24 production copy (`winai-2026-11-24.db`).
- Size: 2,120 graded NBA props from 2026-11-04 to 11-21. 2,111 replay; 9 are skipped because the stored stat differs from nba.com.

**Fidelity**
- The replayed projection is within 1 unit of the stored one on 76.4% of props (mean gap 0.77).
- Replay MAE is 3.52, against 3.58 for the stored projections.

**Holdout rule**
- Every setting was chosen on the **fit** half (11-04..13, 1,205 props) and then checked on the **check** half (11-14..21, 906 props).
- A change is kept only if it beats the current model on both halves, with no worse projection error. Passing is necessary, not sufficient; see the call scale below.
- Days from 11-22 on are kept for an unseen test once a newer database copy is available.

**ROI is measured at the recorded price.** Many high-chance props are priced around -163 to -198, so ROI at -110 flatters them.

**What the replay cannot see**
- Injuries, the opponent's stat files and the game total or spread as they stood on each past day are not stored.
- So the opponent-defense, pace, usage-bump and game-script adjustments are off in every variant, equally.
- The bias table and the probability calibration in the database were fitted on 2026-11-23, on these same days. They are in-sample, but the same for every variant.

Reproduce (the data files are gitignored):

```bash
python3 scripts/backtest/fetch_replay_logs.py
```

```bash
node scripts/backtest/experiments.js --db <copy of the production db> --only play,confidence,overlean,factors
```

## Before and after on the same sample

| Sample (replay, NBA) | Before: n / hit / ROI at price | After: n / hit / ROI at price | Fit half after | Check half after |
|---|---|---|---|---|
| Every call | 2,111 / 51.3% / -8.1% | unchanged (no setting that moves the call is on) | 1,205 / 51.0% / -9.4% | 906 / 51.5% / -6.5% |
| Track log (auto-logged picks) | 332 / 47.9% / -11.1% (top 3 per game by EV) | 378 / 50.5% / -6.7% (top 3 per game + every PLAY) | 207 / 51.7% / -4.0% | 171 / 49.1% / -10.0% |
| PLAY picks | – | 76 / 63.2% / +14.5% | 42 / 59.5% / +7.7% | 34 / 67.6% / +22.9% |
| Top 3 Most Confident | 48 / 45.8% / -12.9% (by the old score) | 48 / 62.5% / +6.0% (PLAYs first, then confidence v3) | 24 / 62.5% / +4.8% | 24 / 62.5% / +7.3% |
| Confidence as a chance (Brier, lower is better) | 0.273 on the check half (old score read as a chance) | 0.248 on the check half (v3) | 0.246 | 0.248 |

**How much to trust these numbers**
- None of these samples reaches 300 props, the size at which BACKTEST_BASELINE.md treats a record as enough. PLAY (76) and Top 3 (48) are under 100 ("too small to trust").
- The PLAY and Top 3 results are promising, not proven. They have to hold on days the rules never saw (from 11-22).
- The Track log stays negative at real prices. Logging the top three by EV with no floor still logs many losing props; see the limitations.

## Changes kept

### 1. PLAY rule, factors[] and risk_flags[] (`lib/play.js`, settings `play` in `lib/params.js`)

**What it builds**
- `factors[]` come from the signal facts and projection drivers the app already computes.
- `risk_flags[]` come from the signal risk facts, any fact that argues against the call, volatile minutes, and thin markets. Each flag has a severity: low, medium or high.

**When a prop is a PLAY** (all three must hold)
- **2+ strong factors** for the called side: weight ≥ 0.5, counting only the factor ids the replay could check (hit rate, season average, minutes trend, back-to-back).
- **No high-severity risk.**
- **EV ≥ -4%** at the best price.

**Where it shows up**
- Every NBA PLAY is auto-logged, even outside its game's top three.
- Each logged PLAY carries `play`, `factorIds` and `riskFlagIds`, so the live record can be checked against the rule.

**Grid tested on the fit half:** "2 strong factors" (from the brief) and strength ≥ 0.5 were fixed. The EV bar was tried at -10%, -6%, -4%, -2%, 0% and +3%, each with and without the risk filter.
- The pick, EV ≥ -4% with no high risk, had the best fit-half ROI among cells with at least 30 props: 42 props, +7.7%.
- On the check half it went 34 props at +22.9%.
- The same rule without the risk filter: 163 props, -1.9%. The risk filter carries much of the result.

**PLAY makeup:** unders 35-21, overs 13-7; points 24-13, rebounds 9-6, assists 15-9; mean price -121.

**Not counted toward PLAY yet:** defense, pace, usage, head-to-head and game script. They were not in the replay, so their weight is unproven. They still show as factors.

### 2. Confidence v3 (`playLib.confidenceFromChance`, NBA only)

**The change**
- NBA `confidence` is now the called side's stated chance of winning, as 0–100, marked `confVersion: 3`.
- The old 25–97 score is kept as `reliability`, with `reliabilityBreakdown`.

**Options compared** (Brier on the check half):

| Option | Brier | Buckets in order? |
|---|---:|---|
| Old score read as a chance | 0.273 | No: worse than a coin flip, and out of order |
| v3, the stated chance | 0.248 | Yes |
| Stated chance recalibrated on the fit half | 0.248 | Yes |
| Stated chance + signal agreement + reliability (logistic) | 0.249 | Yes |

The simplest option is as good as the others, so it is the one used.

**Where else it changed**
- `/api/clv` reports v3 picks in their own bands (`byConfidenceBandV3`). They are never mixed with the old strong/lean/thin tiers.
- The baseline report reads v3 and PLAY separately.
- WNBA confidence and tiers are unchanged.

### 3. Top 3 Most Confident ranks PLAYs first (`picks.mostConfident(…, { playsFirst })`, NBA only)

**Ranking:** PLAYs first, then confidence v3.

**Result:** 30-18 (62.5%, +6.0% at price), positive on both halves.

| Top 3 ranked by | Record | ROI at price | Fit half | Check half |
|---|---|---:|---:|---:|
| The old score (before) | 22-26 | -12.9% | | |
| Confidence v3 alone | | -4.0% | +3.6% | -11.5% |
| PLAYs first, then confidence v3 (kept) | 30-18 | +6.0% | positive | positive |

### 4. Testable settings, at their old values (`projection.*` in `lib/params.js`)

The fixed constants inside `buildProjection` are now NBA-only settings. Their defaults are the old values, so nothing moved:

| Setting | Default | What it controls |
|---|---|---|
| `shrinkK` | 8 | How fast recent games outweigh the season average |
| `h2hPerGame` | 0.12 | Head-to-head share added per meeting |
| `h2hMaxWeight` | 0.45 | Most head-to-head share allowed |
| `formNudge` | 0.04 | HOT/COLD streak multiplier |
| `volatileMult` | 0.97 | Multiplier when minutes are VOLATILE |

WNBA always uses the fixed values (`test/projection-params.test.js`).

## Changes tested and not kept

### Projection factors (item 10)

All within noise: about ±1 point of ROI and ±0.005 MAE on hundreds of props.

| Variant | Fit ROI | Check ROI | MAE fit / check | Verdict |
|---|---:|---:|---|---|
| Current | -9.4% | -6.5% | 3.613 / 3.384 | baseline |
| Shrink k 4 (trust recent games more) | -8.8% | -6.1% | 3.615 / 3.389 | MAE worse: rejected |
| Shrink k 15 | -9.2% | -6.4% | 3.610 / 3.381 | |
| Shrink k 20 | -8.9% | -6.0% | 3.609 / 3.379 | |
| Shrink k 30 | -8.1% | -6.3% | 3.608 / 3.379 | |
| Shrink k 50 (best on fit) | -7.9% | -6.6% | 3.607 / 3.377 | Check worse: rejected |
| No HOT/COLD nudge | -8.6% | -6.9% | 3.610 / 3.381 | Check worse: rejected |
| No VOLATILE 0.97 | -8.3% | -7.5% | 3.615 / 3.385 | Check worse: rejected |
| Head-to-head on, current weight (as the analyzer) | -7.7% | -6.0% | 3.609 / 3.389 | Analyzer reference |
| Head-to-head capped at 25% | -8.8% | -6.5% | 3.606 / 3.378 | Fit worse than current H2H: rejected |
| Head-to-head capped at 10% | -9.5% | -5.2% | 3.608 / 3.377 | Fit worse: rejected |

**Shrink k values.** The fit-half pick, k = 50, lost on the check half, so no k was kept. k = 30 would have passed, but choosing it after seeing the check half would break the holdout.

**Recent form.** "Last 1–2 games" weighting is not separate from the k test: the recent window enters only through the shrink.

### Over-lean corrections (item 6)

**The problem.** The model's overs lose: 47.4% and -11.8% on 921 props, against 54.2% and -5.3% for its unders. Yet its projections run slightly *low* on average (actual minus projection: points +0.61, rebounds +0.19, assists +0.19). The gap comes from where the books set lines, not from a projection that runs high.

**Results:**

| Candidate | Fit ROI | Check ROI | Notes |
|---|---:|---:|---|
| Current | -9.4% | -6.5% | |
| Reference: always the under | +0.2% | -4.5% | The under rate fell from 54.0% (fit) to 50.9% (check) |
| Reference: always the better price | -9.7% | -5.2% | |
| Over needs to clear the line by 3–10%, else the better price | -9.7 to -10.7% | | Worse: rejected |
| Over needs to clear the line by 5–25%, else the under | -4.3% (at 25%) | -6.5% (at 25%) | Not better on check: rejected |
| Call worked out at projection × 0.88 (best on fit) | -3.8% | -3.0% | Hit 55.1% / 54.0%; passes the test; **built but off** |

**Why the × 0.88 call scale is off by default.** It passes the fit/check test, and it calibrates better too: Brier 0.2436 / 0.2459 against 0.2459 / 0.2484. It is still not switched on:
- It makes the model call the under on about 87% of props. That bets on a market tendency (unders hitting) that weakened from the first half to the second.
- If it scaled the projection itself, the shown projection would get worse as an estimate: points MAE 5.41 → 5.63.
- So it is built as a separate setting, `nbaCall.scale`, that scales only the projection the call and chance are worked out from. With it on, a card could show a projection above the line next to an UNDER call.
- The +3.5-point gain on the check half is about 1.2 standard errors.

To turn it on, set `"nbaCall": { "scale": 0.88 }` in `model_params.json`. That is the owner's call.

## Not tested, and why

- **Opponent defense vs. stat and position, strength of schedule, pace, game total, blowout risk from the spread, injury/usage bumps.** The app computes these live, but their inputs as of each past day (opponent stat files, injury reports, totals and spreads) are not stored. The replay sets them aside for every variant. They need a record of those inputs going forward; see the limitations.
- **Playoff-round discounts.** The code has none, and the database holds no playoff games. Nothing to check until the playoffs.
- **Home/away and rest days beyond back-to-backs.** Not separate adjustments in the current model. Back-to-back is a signal fact, and it counts toward PLAY.

## Locked schema (end of Phase 4a)

NBA slate rows, NBA Top 3 entries and the NBA analyzer's new `pick` object carry these fields. The 4d pick card and the 4c narrative read them. Changing a name or a meaning needs a new `schemaVersion` and an update here (`test/play.test.js`, "locked NBA pick schema v1").

```
schemaVersion        1
confidence           0-100, the called side's chance of winning (confVersion 3); falls back to the old score with confVersion 2 when no chance exists
confVersion          3 (or 2 on the fallback)
reliability          the old 25-97 data-quality score
reliabilityBreakdown its parts, as before
play                 true | false
playReason           one sentence: why it is or is not a PLAY
factors[]            { id, label, favors: 'over'|'under', weight: 0-1 or null, value: stat-unit delta or null, source: 'signal'|'driver' }
risk_flags[]         { id, label, severity: 'low'|'medium'|'high' }
```

The rest of a row (player, propType, line, book, direction, projection, edge, realEdge, consensusLine, bookCount, signals, scan) is as before. The analyzer `pick` object repeats line, book, direction, projection, edge, consensusLine, bookCount and realEdge from the live market, so the card can read one object.

## Known limitations (model)

1. **Small samples.** PLAY has 76 props and the Top 3 has 48, both under 100. Every result above has to hold on unseen days (from 2026-11-22) before it is claimed. Re-run with a newer database copy.
2. **The Track log still loses at real prices** (-6.7% after the change). The top three per game by EV are logged with no EV floor. A floor was not tested here because it would change what the Track tab shows; it is a candidate for the next pass.
3. **The replay leaves out live-only inputs** (injuries, opponent stats, totals/spreads, head-to-head in the slate scan). The live model may score differently from the replayed one. About 24% of replayed projections land more than 1 unit from what was stored.
4. **Calibration and bias are in-sample.** They were fitted on 2026-11-23 on the same days.
5. **PLAY counts four factor ids only.** Defense, pace, usage and game script show as factors but do not count until they can be backtested. To make that possible, start storing each scan's opponent ranks, injury list and total/spread with the row.
6. **The over/under gap is unsolved.** The fix that passed (the call scale, `nbaCall.scale` 0.88) is kept off by the owner's decision, so it ships at 1.
7. **`minutes_volatile` is always high severity** when the signal fires, so volatile-minutes props are never PLAYs. That is intended, but untested against a softer rule.

## Known limitations (backend, UI, narrative)

1. **The narrative prompt has not been run against the live API.** It was tested only with a stand-in, so no Anthropic credits were spent.
   - `output_config` with a JSON schema is sent first. A 400 that names the format falls back to plain JSON once.
   - Check the first live answers and the fallback rate on `/api/admin/errors` (MANUAL_CHECKS.md 4c-1).
2. **The made-up-number check is strict.** A correct sentence that writes a number another way (for example "seven of ten" as "70%") falls back to the template. The fallback rate shows how often that happens.
3. **The narrative cache and the feed cache are in memory.** A restart or deploy empties them, and each pick then costs one call again.
4. **Picks are matched to narratives by signature** (date, player, stat, line, side, projection). A Board row whose projection changes between scans gets a new signature and a new call.
5. **The preseason gate depends on ESPN's scoreboard.** If that read fails, the old in-season window applies and the failure is logged.
6. **The set-aside script has not been run on production.** The 227 ungradable picks still count as unsettled there until the owner runs `scripts/admin/set_aside_ungradable.js --apply`.
7. **Only the NBA feed functions use the retrying client.** Shared helpers that WNBA also calls (for example `getEspnScoreboard`) keep their old behaviour, so WNBA is not changed.
8. **The pick card needs live lines.** With no odds, there is no `pick` and no card; the analyzer shows its usual numbers. The layout was checked with sample picks drawn in the page. Steps against real lines are in MANUAL_CHECKS.md 4d-1.
9. **The stretch UI items were not built:** PLAY sorting/filtering and the last-5/10 hit-rate chart.

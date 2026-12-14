# WINAI NBA improvement plan (Phase 3)

Written by the Lead after AUDIT.md and BACKTEST_BASELINE.md were approved. Scope is **NBA only**. Any shared code that changes must leave WNBA behaviour identical and all WNBA tests passing.

## What the evidence says, and how that shapes the plan

These come from 2,120 graded NBA scan props and 993 logged picks, all on real stored lines.

1. **The model has not beaten the line.**
   - Its projection misses by more than the posted line in points, rebounds and assists (mean absolute error 5.53 against 5.21 for points).
   - Its overs, where the projection sits above the line, hit 48.8% and 49.1% in the two halves of the sample.
2. **The calibrated-looking chances are the market's, at juiced prices.** Called sides with a 55% or higher stated chance hit about 59–61%, but at an average price of −163 to −198, so they lose money.
3. **The Track tab logs the top 3 picks per game with no EV floor,** and only 4 of 2,120 props cleared the app's own 3% bar.
4. **Confidence (25–97) does not separate winners from losers** below 70.

So the biggest wins available are:

- **Stop presenting losing picks as plays.** This is measurable at once on stored lines.
- **Make confidence mean something.**
- **Only then test projection changes,** with a replay that can show whether any of them actually beats the line.

Projection work is ranked lower than you might expect because the evidence that it can beat the line is weak. Each change is kept only if the backtest shows it helps.

**Primary measure for every model item: ROI at the recorded price, on the same graded rows as the baseline.** Hit rate and ROI @ −110 are reported next to it.

**Holdout rule:**
- Rules are chosen on 2026-11-04 to 11-13.
- They are checked on 2026-11-14 to 11-21.
- They are then confirmed on the days a fresh production copy adds (2026-11-22 onward). Those days were never looked at, so they are the true out-of-sample check.

A change is kept only if it is no worse on every holdout it reaches. Any accuracy claim still needs 300 or more graded props in the changed set.

## Ranked items

Score = impact (1–5) × confidence (0–1) ÷ effort (1–5).

| # | Item | Owner | Phase | Impact | Conf. | Effort | Score |
|---|---|---|---|---:|---:|---:|---:|
| 1 | Honest AI errors and a verified model id | BACKEND | 4b | 3 | 0.9 | 1 | **2.70** |
| 2 | Pick-logging hygiene: no preseason picks, sweep stuck picks | BACKEND | 4b | 2 | 0.9 | 1 | **1.80** |
| 3 | PLAY rule replaces the no-floor Track logging | MODEL | 4a | 5 | 0.6 | 2 | **1.50** |
| 4 | Walk-forward replay harness | MODEL | 4a | 4 | 0.9 | 3 | **1.20** |
| 5 | Confidence v3: calibrated 0–100 | MODEL | 4a | 4 | 0.6 | 2 | **1.20** |
| 6 | Over-lean correction | MODEL | 4a | 4 | 0.5 | 2 | **1.00** |
| 7 | Feed resilience, no silent failures | BACKEND | 4b | 3 | 0.8 | 3 | **0.80** |
| 8 | NBA pick card plus loading, empty and error states | UI | 4d | 3 | 0.8 | 3 | **0.80** |
| 9 | Structured narrative: JSON, budget, cache, fallback | BACKEND (narrative) | 4c | 2 | 0.7 | 3 | **0.47** |
| 10 | Projection factor tests from the brief | MODEL | 4a | 3 | 0.4 | 4 | **0.30** |

The phases set the build order: 4a goes first and alone, then 4b and 4d in parallel, then 4c. Within a phase, work follows this ranking.

### 1. Honest AI errors and a verified model id (BACKEND)

**Problem**
- A refused Anthropic key tells visitors "the write-up will be back soon", which is never true until someone replaces the key.
- The default model id `claude-sonnet-5` is unverified.

**Change**
- A distinct error code, `ai_key_refused`, with the message "AI write-ups are offline: the site's AI key was refused. The numbers above are unaffected."
- The admin alert is unchanged.
- The model id is checked against Anthropic's current model list, and the default is corrected if it is wrong.

**Measured by**
- Unit tests in which the stand-in Anthropic server returns 401, 403, 404 (wrong model), 429, 529 and a timeout. Each must produce its own code and message.
- No test may produce a blank screen or a generic message for the key case.

**Files**: `lib/errors.js`, `server.js` (`/api/analyze`, `streamAnalysis`, `ANTHROPIC_MODEL`), `test/errors.test.js`, `test/redteam/fake_ai.js`.

**Shared with WNBA**: `/api/analyze` serves both leagues, so the WNBA analyzer will show the same clearer message when the key is refused. That is a message change only; no WNBA logic changes.

### 2. Pick-logging hygiene (BACKEND)

**Problem**
- 227 NBA auto picks were set aside as "no matching game after 3 days".
- They come from preseason dates (09-29, 10-05, 10-07) and the opening-week gap (10-21 to 10-23). They pollute the Track record.

**Change**
- Auto-logging is gated on the same in-season check the scan logger already uses (`datachecks.inSeason`), plus "the game's season type is regular season or postseason".
- A one-off admin job marks the existing stuck preseason picks `NO_BET` with a note. Nothing is deleted, and nothing runs until you approve it on production.

**Measured by**
- A unit test: a preseason event is not logged.
- After deploy, the ungraded and set-aside count for new days is about 0. The admin grading report shows it.

**Files**: `server.js` (`autoLogSlatePicks`, `logPicksForUnstartedGames`), `lib/datachecks.js`, `test/autolog.test.js`.

### 3. PLAY rule (MODEL)

**Problem**
- There is no "PLAY", and the Track tab logs the top 3 per game by EV even when that EV is negative.

**Change**: a pick becomes **PLAY** only when all of these hold:
- EV at the real recorded price is at or above a floor (starting at the existing 3%; the floor is chosen on the first half of the sample).
- Two or more strong factors favor the called side (`factors[]` with weight ≥ 0.5, built from `public/signals.js` facts and projection `drivers[]`).
- No high-severity risk flag is present.

Every other scanned prop stays visible as a lean, without a PLAY badge. The Track tab logs PLAY picks as "system plays" and keeps logging leans as a separate "leans" record, so both can be graded.

**Measured by**
- ROI at the recorded price and hit rate of PLAY props, against the baseline logged picks (51.6% hit, −5.0% at real prices).
- Scored on the same rows, split by holdout.
- The expected outcome is honest: **far fewer plays, possibly too few to claim accuracy (fewer than 300)**. The report will say so instead of tuning the bar until it looks good.

**Files**: `lib/picks.js`, new `lib/play.js`, `server.js` (`buildCandidateResult`, `autoLogSlatePicks`), `public/signals.js` (read only), `lib/baseline.js` (adds a PLAY sample), `test/play.test.js`.

### 4. Walk-forward replay harness (MODEL)

**Problem**
- Projection changes cannot be tested on stored lines, because the stored rows hold only the old model's output.

**Change**: `scripts/backtest/replay.js`, which:
- downloads league game logs for 2025-26 and 2026-27 (`scripts/lab/fetch_logs.py`, one call per season);
- rebuilds each graded prop's player log up to the day before;
- runs `buildProjection` for the current model and for a candidate change;
- grades both against the **same stored line and stat**.

Context the app never stored historically is left out of both sides equally, and listed in the report: injuries and lineups, and the totals and spreads at the time.

**Measured by**
- Replayed-baseline MAE and ROI must reproduce the stored model's numbers within a stated tolerance before any candidate is judged.
- If they don't, the gap is reported and projection items are scored only relative to the replayed baseline.

**Files**: new `scripts/backtest/replay.js`, new `lib/replay.js`, `test/replay.test.js`, `scripts/lab/fetch_logs.py` (read only; `lab_data/` stays gitignored).

### 5. Confidence v3: calibrated 0–100 (MODEL)

**Problem**
- Confidence (25–97) measures data reliability and does not predict wins.
- The pick card's "confidence meter" would show a number that means nothing to a bettor.

**Change**
- `confidence` becomes 0–100: the calibrated chance that the called side wins at its line, fitted on graded history with shrinkage.
- The current 25–97 score is kept as `reliability`, with `reliabilityBreakdown` (renamed from `confidenceBreakdown`, same contents).
- `CONFIDENCE_FORMULA_VERSION` = 3, so tier stats never mix scales.
- The Top 3 then ranks by the new confidence. That is a behaviour change, and it gets measured.

**Measured by**
- Confidence buckets on the holdout must rise monotonically.
- Brier score at or below the stated-chance Brier (0.246).
- The Top 3 sample is re-scored on the same days.

**Files**: `lib/projection.js` (`calcConfidence`, `CONFIDENCE_FORMULA_VERSION`), `lib/calibration.js`, `server.js` (where confidence is read: Top 3, CLV tiers), `test/calibration.test.js`, `test/server-math.test.js`.

### 6. Over-lean correction (MODEL)

**Problem**
- Overs where the model sits above the line hit 48.8% and 49.1% in both halves, which is stable.
- 79% of logged picks are overs.

**Candidates**, each tested separately on the same rows:
- (a) a side-specific shrink of the projection toward the line when it is above it;
- (b) requiring a larger edge for an over call;
- (c) ignoring the model's lean when it disagrees with the market by under a fitted threshold.

**Measured by**
- Over and under hit rate and ROI at price, on each holdout.
- Projection-minus-line slope (`lib/evaluate.js disagreement`).

**Files**: `lib/projection.js` or `lib/market.js` (whichever the winning candidate needs), `model_params.json`, `lib/params.js`, tests.

### 7. Feed resilience, no silent failures (BACKEND)

**Problem**
- 41 swallowing catches in `server.js`.
- ESPN, BallDontLie and RapidAPI calls have timeouts but no retries.
- BallDontLie H2H is pinned to the 2025 and 2024 seasons.
- A failed feed returns `null` with only a console line.

**Change**
- A small `lib/feeds.js`: `fetchJson(name, url, opts)` with a timeout, 2 retries with exponential backoff and jitter on 5xx, 429 and network errors, a short-lived cache and a per-feed health record.
- NBA call sites switch to it.
- Every remaining catch in the NBA paths records through `errorsLib.record` or returns a typed error.
- H2H seasons are derived from `currentNbaSeason()`.
- DNP, trade and name-mismatch checks go in one validator (`lib/validate.js`): a player whose team changed is flagged; a name match below the fuzzy threshold returns `name_not_found` instead of the wrong player.
- The API error shape, frozen for 4d: `{ error, code, retryable, source }`.

**Measured by**
- Unit tests with failing stand-in servers.
- The swallowing-catch count in the NBA paths goes to 0 (a grep check in a test).
- Manual check: run locally with the ESPN host blocked, open `/analyze` and search a player. The page shows the error state with the feed name, not a blank panel.

**Files**: new `lib/feeds.js`, new `lib/validate.js`, `server.js` (NBA feed functions only: `fetchPlayerStats`, `fetchH2HStats`, `fetchESPNRoster`, `fetchLineups`, `fetchGameOdds`, `fetchGameContext`, `fetchEspnGameLogJson`), `lib/errors.js`, tests. **WNBA functions are not touched.**

### 8. NBA pick card plus states (UI)

**Change**: a pick card for the NBA Analyze result and Board rows showing:
- line against projection, on one scale;
- edge, colour-coded with green for over, red for under and neutral below the play threshold;
- a confidence meter (v3, 0–100);
- factor chips (`factors[]`);
- risk flags (`risk_flags[]`);
- the PLAY badge;
- the narrative, collapsed by default.

It also adds a loading skeleton, an empty state ("No NBA lines posted yet for today") and an error state, driven by the frozen `{ error, code, retryable, source }` shape, with a retry button when `retryable` is true.

The current palette, the 21+ / 1-800-GAMBLER footer, mobile-first layout and WCAG AA contrast all stay.

**Stretch**: sorting and filtering on the Board, and a last-5/10 hit-rate mini chart.

**Measured by**
- UI tests on the render functions (the pattern in `test/ui-escape.test.js` and `test/navpins.test.js`).
- A contrast check on every new colour pair (4.5:1 for text).
- A written manual check at 375 px and 1280 px wide.

**Files**: `public/index.html` (NBA render paths only: `renderResult`, `renderTopPlays`, the Board rows), optional new `public/pickcard.js`, new `test/pickcard.test.js`. **4d does not touch `server.js` or `lib/`.**

### 9. Structured narrative (BACKEND, narrative role, after 4b)

**Change**
- Claude returns JSON `{ summary, for[], against[], watch }`, checked against a schema. Invalid output falls back.
- `max_tokens` budget of 600.
- Responses cached per prop, line and projection signature for the day.
- A **fallback template** built from `factors[]` and `risk_flags[]` when the AI is unavailable or the key is refused. The card always shows something, marked "auto-generated".

**Measured by**
- Unit tests with the stand-in AI returning valid JSON, invalid JSON and errors.
- Token count per call logged, with the cache hit rate in the admin health view.

**Files**: new `lib/narrative.js`, `server.js` (`/api/analyze` prop path), `test/narrative.test.js`. The UI only reads the result, through the shape frozen in 4a.

### 10. Projection factor tests from the brief (MODEL)

**Change**: each of these is replayed separately through item 4 and kept only if it beats the replayed baseline on the same rows and holdouts:
- a recent-form blend (last 1–2, 5, 10) weighted by sample size against season and last-season averages;
- minutes stability as a gate (no PLAY when minutes are VOLATILE) instead of the 0.97 multiplier;
- opponent defense against that stat and position, adjusted for strength of schedule;
- the game total as a continuous term instead of the 0.95 / 1.02 / 1.05 steps;
- blowout risk from the spread;
- rest and back-to-back;
- the H2H weight (currently up to 45%, never tested) and the HOT/COLD ±4%, both of which may be removed if they don't help.

Injury and usage bumps stay as they are unless a reliable timestamped history exists (it doesn't; see the audit). **Playoff round discounts do not exist in the code. There is no playoff data in the stored lines (the season started in October), so they cannot be checked this season.**

**Measured by**: MAE against the actual, MAE against the line, and ROI at price on the replay, per change.

**Files**: `lib/projection.js`, `model_params.json`, `lib/params.js`, `MODEL.md`, tests.

## Shared projection schema (frozen at the end of 4a)

This is derived from the row `buildCandidateResult` already returns (AUDIT.md section 6) and the analyzer's live-market object. **Nothing existing is renamed or removed except** `confidence`, which changes meaning (item 5) with its old value kept as `reliability`. New fields are marked ✚.

```text
NbaPick (one row from the slate scan / analyzer)
  schemaVersion ✚        1
  league                 'nba'                                   (exists)
  player, team, opponent, propType, line, book                   (exist)
  direction              'OVER' | 'UNDER' | null                 (exists: the called side)
  priceSide, priceEv                                             (exist)
  consensusLine, bookCount, marketEdge                           (exist)
  projection, modelProjection, blendedProjection, edge           (exist; edge = projection − line, ±10)
  overProbability, underProbability, pushProbability             (exist)
  realEdge { price, modelProb, calibrated, calibratedProb, fairMarketProb, finalProb, breakEvenProb, probEdge, pushProbability, bookCount, expectedValue, kellyStake }   (exists)
  confidence             0–100 integer, calibrated chance the called side wins   (changed meaning, confVersion 3)
  confVersion ✚          3
  reliability ✚          25–97 (the old confidence score)
  reliabilityBreakdown ✚ { consistency, minutes, depth, coverage, situation }   (the old confidenceBreakdown)
  play ✚                 boolean (item 3)
  playReason ✚           short text: why it is or is not a PLAY
  factors[] ✚            { id, label, favors: 'over'|'under', weight 0–1, value: number|null (stat units, from drivers[]), source: 'driver'|'signal' }
  risk_flags[] ✚         { id, label, severity: 'high'|'medium'|'low' }
                         ids: minutes_volatile, back_to_back, blowout_risk, thin_sample, far_from_line, low_book_count, stale_stats, teammate_status_unknown, no_market
  signals                { label, forW, againstW, forN, againstN, for[], against[] }   (exists)
  scan { ... }                                                   (exists, unchanged; storage only)
  narrative ✚ (on request, 4c)  { status: 'ok'|'fallback'|'unavailable', summary, for[], against[], watch, code? }

ApiError (every NBA route, 4b)  { error: string, code: string, retryable: boolean, source: string|null }
```

`factors[]` and `risk_flags[]` are built from data the row already computes: `drivers[]` from `buildProjection`, and `facts` from `public/signals.js collectSignals`. No new structure is invented. WNBA rows get the same fields through the shared `buildCandidateResult`, but no WNBA logic or UI changes. The WNBA rows will carry `play` and `factors[]` and nothing will read them.

## Parallel 4b / 4d file boundaries (Lead enforces)

| Phase | May edit | Must not edit |
|---|---|---|
| 4b BACKEND | `server.js`, `lib/feeds.js` ✚, `lib/validate.js` ✚, `lib/errors.js`, `lib/datachecks.js`, `test/*` (backend tests) | `public/*` |
| 4d UI | `public/index.html`, `public/pickcard.js` ✚, `test/pickcard.test.js` ✚, `test/ui-*.test.js` | `server.js`, `lib/*`, `public/signals.js` |

The contract between them is the frozen schema above plus the `ApiError` shape. Each runs both test suites before every commit. The Lead diffs the file lists before merging their commits into the branch.

## Ground rules carried into Phase 4

- Both suites run before and after every change, and are never left failing.
- WNBA tests must stay green, and every WNBA render path stays untouched.
- No edits to `.env`, keys, the Dockerfile or Railway config. No deleted files. Nothing pushed to `main`.
- `CHANGELOG.md`, `MODEL.md` and a known-limitations list are written as Phase 4 goes.
- Every model change records before and after on the same sample with sizes in `MODEL.md`. A rejected change is recorded too.

## Decisions needed from you with this approval

1. **Palette and fonts.** The brief says "dark navy, Bebas Neue / DM Sans / DM Mono". The live app is near-black neutral with Barlow. **I will keep the live palette and fonts** unless you say otherwise, because switching is a full restyle rather than polish.
2. **Fresh production database copy.** Item 3, 5 and 6 acceptance needs the out-of-sample days from 2026-11-22 onward. Please put a copy where I can read it before 4a finishes (for example `~/winai-backup/winai.db`). Without it, 4a results rest on the two in-sample halves only, and the report will say so.
3. **Confidence meaning (item 5).** I recommend that `confidence` becomes the calibrated win chance (0–100) and the old score becomes `reliability`. That changes what the Top 3 ranks by.

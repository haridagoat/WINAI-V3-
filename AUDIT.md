# WINAI audit (Phase 1, NBA focus)

Branch `agent-upgrades` at `c9d7786`, 2026-12-14. Observation only: no code was changed for this audit.

## 1. Setup, run, test

Requirements: Node 22.13 or newer (checked with v24.14.1) and Python 3 with `nba_api`, `pandas` and `requests` (checked with 3.13.6, all present).

```bash
npm ci                                   # 120 packages
pip3 install -r requirements.txt         # Python stat fetchers
cp .env.example .env                     # then fill in keys (names in section 2)
python3 fetch_stats.py                   # current-season NBA stat files (*.json, gitignored); without them the app runs with 0/13 stat categories
npm start                                # http://localhost:3001 (PORT)
npm test                                 # Node suite: node test/run.js runs every test/*.test.js
python3 -m unittest discover -s tests_py -v   # Python suite
```

**Test results on 2026-12-14, before any change:**

| Suite | Result |
|---|---|
| Node, `npm test` | **605 passed, 0 failed** (19.6 s) |
| Python, `python3 -m unittest discover -s tests_py` | **22 passed** (0.07 s) |

**Local run check.** The server booted with every paid key blanked (`ODDS_API_KEY= ANTHROPIC_KEY= RAPIDAPI_KEY= BALLDONTLIE_KEY= … PORT=3999 WINAI_DB=<scratch>`). `/api/health` and `/board` both returned 200. The health check reported 0/13 stat categories, because no current-season stat files exist on this computer. BallDontLie returned 401 because its key was blanked.

> **Warning:** do not run `npm start` with the real `.env` just to try something. The cron jobs start at boot and spend Odds API credits: slate fill every 20 minutes, pipeline catch-up 2 minutes after start, closing lines every 5 minutes. Blank `ODDS_API_KEY` for local work, as above.

## 2. Environment variable names (values never recorded)

Required for core NBA features: `ODDS_API_KEY`, `ANTHROPIC_KEY`, `ADMIN_TOKEN`, `PORT`, `PUBLIC_URL`.
Optional data: `BALLDONTLIE_KEY`, `RAPIDAPI_KEY`, `SPORTSDATAIO_KEY`, `GAMELOG_SOURCE`, `STATS_FETCH`, `ANTHROPIC_MODEL`, `ANTHROPIC_BASE_URL` (test stand-in only), `NARRATIVE_DAILY_CAP` (added in 4c; default 300 narrative calls a day).
Accounts, billing and mail: `RESEND_API_KEY`, `MAIL_FROM`, `EMAIL_CONFIRMATION`, `ADMIN_EMAIL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PAYWALL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`, `STRIPE_PRICE_ID_YEARLY`, `STRIPE_AUTOMATIC_TAX`.
Ops: `ADMIN_TOTP_SECRET`, `ADMIN_ALERT_WEBHOOK`, `HEARTBEAT_URL`, `BACKUP_PASSPHRASE`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ENDPOINT`, `BACKUP_S3_KEY_ID`, `BACKUP_S3_SECRET`, `TRUST_PROXY`, `WINAI_DB`, `APP_TIMEZONE`, `LIVE_SITE_URL`.
Tuning: `ANALYZE_DAILY_CAP`, `FREE_DAILY_ANALYSES`, `PRO_DAILY_ANALYSES`, `USER_MAX_PROPS`, `MAX_SLATE_EVENTS`, `SLATE_EVAL_CONCURRENCY`, `SLATE_FILL_WINDOW_HOURS`, `BRIDGE_CONCURRENCY`, `ENRICH_BUDGET_MS`, `ODDS_ALLOW_LOW_CREDITS`, `ODDS_CREDIT_WARN`, `ODDS_CREDIT_CRIT`, `ODDS_SCAN_COST`, `AUTH_DEV_LINKS`, `BLOCKED_EMAIL_DOMAINS`.

`SPORTSDATAIO_KEY` and `LIVE_SITE_URL` are set in the local `.env` but are not documented in `.env.example`.

## 3. How projections, edges and confidence are computed today

The whole chain for one NBA prop:

1. **Player data**: `fetchPlayerStats` in [server.js:1537](server.js:1537). It calls the nba.com game log through `predict_tonight.py`, with the ESPN game log as fallback (`GAMELOG_SOURCE=auto`; nba.com is skipped for 15 minutes after a failure). Output: `last5Games`, `last10Games`, `gameLog20`, `averages` (last 10), `seasonAvg`, `seasonGames`, `form` (HOT/COLD when L5 points are 3 or more off L10), `minutesStability` (VOLATILE when the L10 minutes SD is over 5).
2. **Context**: `fetchGameContext` in [server.js:2217](server.js:2217). Game total and spread come from the Odds API. The total multiplier is a fixed step (0.95, 1.02 or 1.05). Blowout risk from the spread, and back-to-back with `rest.stats` = 1.0, so no penalty is applied. Opponent advanced and four-factor stats and playtypes come from the stat files. Roster and injuries come from ESPN.
3. **Projection**: `buildProjection` in [lib/projection.js:746](lib/projection.js:746).
   - Baseline: L10 (or L5) shrunk toward the season average, `n/(n+8)`. Optional decay weighting comes from `model_params.json`, but it is off.
   - H2H blend: recency-weighted, with weight `min(0.45, 0.12 × games)`. **The replay lab has never tested this** (no H2H code in `lib/lab.js`).
   - Minutes first: `projectMinutes` in [lib/projection.js:439](lib/projection.js:439) (shrunk L10, winsorized against blowouts, L3 trend capped at ±12%, role bump from usage).
   - Points with shot data: minutes × attempts per minute × make % (efficiency shrunk on attempts, k = 25 to 35), times pace, usage and opponent efficiency/FTA factors.
   - Everything else: base × minutes ratio × pace × opponent (rebound/assist factor, or DvP coefficient) × position-allowed (FantasyPros, NBA only) × usage × form (±4%, not lab-tested).
   - Game context is capped at ±15%. VOLATILE minutes × 0.97. Combined swing is capped at 0.65 to 1.54. Then the learned bias multiplier from [lib/bias.js](lib/bias.js).
   - SD: sample SD floored by the fitted `a + b × proj` (`model_params.json`). Count model (negative binomial, Poisson or binomial) for 3PM, steals, blocks, and rebounds or assists under 5.
4. **Probability**: `calcOverUnderProbability` in [lib/projection.js:630](lib/projection.js:630). Truncated normal or count model, with push handling.
5. **Market and pick**: `assessProp` in [server.js:2849](server.js:2849) and [lib/market.js](lib/market.js).
   - Books are de-vigged with the power method and combined into a consensus and a fair chance.
   - The final chance is a logit blend with only 3 to 5% model weight (`market.weightModelProb`).
   - EV is computed at the best available price.
   - **Call side** = the side the raw projection leans relative to the consensus line.
6. **Edge**: `calcEdgeScore` in [lib/projection.js:1156](lib/projection.js:1156) = projection − line, capped at ±10. The displayed blended projection is 85 to 95% market (`blendWithMarket`).
7. **Confidence**: `calcConfidence` in [lib/projection.js:680](lib/projection.js:680), on a 25 to 97 scale. It is 30% consistency (stat CV), 15% minutes, 15% sample depth, 20% data coverage and 20% situational stability, passed through a logistic. **It is a reliability score, not a win probability**, and nothing ties it to outcomes. Tiers: strong ≥ 75, lean 55 to 74, thin < 55 (`CONFIDENCE_FORMULA_VERSION = 2`).
8. **"Pick"**: `isRealPick` in [server.js:4479](server.js:4479). EV ≥ `market.minEv` (0.03) and a direction. Auto-logged picks are the top 3 per game by EV (`lib/picks.js topPicksPerGame`). **There is no "PLAY" label or factor-count rule in the code.** The closest concepts are "pick" (EV ≥ 3%) and the frozen Top 3 by confidence.
9. **Playoff round discounts: none exist in the code.** Postseason games are simply included in the game logs ([server.js:2491](server.js:2491), [lib/espngames.js](lib/espngames.js)). Nothing discounts by round, so there is nothing to check yet.

Tuned numbers live in [model_params.json](model_params.json) (refit by `npm run lab`, [scripts/lab/run.js](scripts/lab/run.js)) and [lib/params.js](lib/params.js) (defaults).

## 4. Historical data that exists

| Source | Where | What | Lines? |
|---|---|---|---|
| `prior_season/*.json` | in repo, 6.5 MB | 2025-26 final **season aggregates**: player and team traditional, advanced, playtypes, tracking (582 players). Used as a prior by `season_blend.py`. | No |
| Game logs per player | fetched live (nba.com via `nba_api`, or ESPN) | Box score per game, current plus prior season | No |
| Replay lab data | `lab_data/` (gitignored, **not present locally**). `python3 scripts/lab/fetch_logs.py` downloads league-wide game logs for 3 seasons (about 55,000 player-games). | Player and team box scores, no odds | No (spread proxy = recent net margin) |
| `scan_props` table | **production SQLite only** (`winai.db` on Railway). No local copy exists. | Every prop the slate scan priced: consensus line, every book's line and Over/Under price, model projection, SD, model/market/final Over chance, confidence, call side/line/price/EV, and the **actual stat after grading** | **Yes**: real lines for **points, rebounds, assists** only (`SLATE_PROP_MARKETS`, [server.js:4058](server.js:4058)) |
| `picks` table (Track / Analysis History) | production only | Auto picks (top 3 per game) and users' saved props: line, price, verdict, confidence, `confVersion`, EV, model/market/final chance, closing line, result | Yes: real line and price at log time |
| `backtests`, `calibration` tables | production only | Stored reports from `lib/backtest.js` / `lib/calibration.js` | Derived |

The live site's **public** `/api/clv` summary, read on 2026-12-14, covers NBA and WNBA together, system picks only:

| Metric | Value |
|---|---|
| Picks | 2,073 total, **1,766 graded** |
| Record | 900–866, **51.0%** (break-even at -110 is 52.4%) |
| Strong tier | 57.6% (n = 132) |
| Lean tier | 51.0% (n = 704) |
| Thin tier | 50.1% (n = 874) |
| Excluded | 56 picks on an older confidence scale |
| Closing line | captured on 1,115 picks, **missed on 635** |

**There is no route or script that exports raw `scan_props` or `picks` rows.** `/api/admin/scanlog` and `/api/admin/backtest` return summaries only, and `/admin-upload/db` only uploads. An offline backtest against real lines therefore needs a copy of the production database (see section 8).

## 5. NBA data feeds, failures and how errors surface

| Feed | Used for | Timeout / retry | On failure |
|---|---|---|---|
| nba.com via `nba_api` (`predict_tonight.py`, `fetch_stats.py`, `fetch_dvp.py`) | game logs, season stats, playtypes, tracking | subprocess queue. Bridge marked down for 15 min after a failure. | Falls back to ESPN game log. Stat files keep their last good copy. `/api/health` shows which categories loaded. |
| ESPN site and web APIs | scoreboard, rosters and injuries, game logs, box scores for grading | axios timeouts of 10 to 12 s, no retry | Team stats fall back to ESPN. Elsewhere a `null` or error object goes back to the caller. |
| The Odds API | props (points, rebounds, assists only in the scan), game totals and spreads | timeouts, credit budget guard (`lib/oddsguard.js`) | Scan skipped when credits are low. The prop shows "no line". |
| BallDontLie | H2H (`fetchH2HStats`) and games | none | Returns `null`. **The seasons default is hard-coded `[2025, 2024]`** ([server.js:1917](server.js:1917)), now one season stale. |
| RapidAPI Tank01 | lineups | none | Silent `null` |
| FantasyPros | defense vs position | script | Last file kept |
| Anthropic | written breakdowns | 60 s, plus 30 s idle / 90 s cap when streaming | `lib/errors.js aiFailure` sorts the failure into auth, rate, outage or other. A refused key is logged once a day to the admin events and sent as an alert. **Visitors see a generic "unavailable … will be back soon"**, which misleads when the key is dead. Health check `aiKeyCheck` sends a 1-token probe. Default model id is `claude-sonnet-5` ([server.js:4982](server.js:4982)) and should be verified against the current model list. |

**Error plumbing:** `lib/errors.js createErrorLog` writes the events table and sends rate-limited alerts. `/api/client-error` collects browser errors. Admin `/api/admin/errors` and `/api/admin/events` show them. **server.js has 41 empty or swallowing `catch` blocks**, and many feed functions return `null` with only a `console.error`. That is the main source of silent failures. The UI has an error-to-message table (`public/index.html:4757`).

## 6. The projection shape as it exists (`buildProjection` return, [lib/projection.js:1064](lib/projection.js:1064))

```text
projection, medianProjection, lowerBound, upperBound, zRange, stdDev,
projectedMinutes, baselineMinutes, minutesDetails[{label, minutes}],
sampleSize, seasonGames, baselineSource, decomposed, l10Avg,
h2hAvg, h2hGames, h2hGamesUsed, h2hBlend, h2hWeighted, h2hTrend,
dvpCoeff, positionMult, usageMult, biasMult,
injuryBreakdown{teammateBoost, ...}, opponentAdjustment{...},
gameContextMult, gameTotal, spread, isBackToBack, gameContextDetails[],
form, confidence (25–97), confidenceBreakdown{consistency, minutes, depth, coverage, situation},
drivers[{label, value}],          // real stat-unit deltas, the closest thing to factors[]
oppPace, playerTeamPace, oppDefRtg, playerPosition, playtypeMatchup, methodology
```

`blendWithMarket` adds `marketBlendProjection` and `marketBlend{consensusLine, bookCount, weight, shift}`. `buildCandidateResult` in [server.js:2932](server.js:2932) wraps everything into the slate row:

```text
league, player, team, opponent, propType, line, book, direction, priceSide, priceEv,
consensusLine, bookCount, marketEdge, projection, modelProjection, blendedProjection,
confidence, edge, overProbability, underProbability, pushProbability,
realEdge{price, modelProb, calibrated, calibratedProb, fairMarketProb, finalProb, breakEvenProb, probEdge, pushProbability, bookCount, expectedValue, kellyStake},
signals{label, for, against, ...},   // public/signals.js agreement
scan{evalLine, modelProjection, biasMult, tmBoost, posMult, blended, sd, modelOver, marketOver, finalOver, books[[book, line, overPrice, underPrice]], best{...}, call{...}}
```

The row already carries `league`. There is no `factors[]` (but `drivers[]` is close) and no `risk_flags[]` (the signals "against" list is close). Confidence is 25 to 97, not 0 to 100.

## 7. Problems ranked by impact

1. **No proof the picks win.** 51.0% over 1,766 graded picks is under the 52.4% break-even. Only the "strong" tier (57.6%, n = 132) beats it, and the sample is too small to trust. Confidence was never fitted to outcomes, and the tiers are close to flat below strong.
2. **No offline backtest on real lines.** The real lines live only in the production DB, with no export. `lib/backtest.js` runs only on the server against stored picks. The replay lab has no lines and grades against walk-forward MAE.
3. **Untested projection pieces carry big weight.** The H2H blend (up to 45%), HOT/COLD ±4%, the step-wise game total (0.95 to 1.05) and the VOLATILE 0.97 were never checked by the lab. The H2H blend can outweigh the season baseline on 4 games.
4. **Silent feed failures.** There are 41 swallowing catches. BallDontLie H2H is pinned to stale seasons (2025, 2024). Lineups (RapidAPI) and H2H return `null` without any visible note.
5. **The AI failure message misleads.** A refused key tells visitors "will be back soon", and only the admin is told the real cause. The default model id should be verified.
6. **Real lines are stored for only 3 markets.** The scan covers points, rebounds and assists, so PRA, threes and the rest have no stored historical lines and cannot be backtested on real prices.
7. **"PLAY" and playoff discounts don't exist.** The brief's "PLAY when 2+ factors" and "playoff round discounts" have no counterpart in the code. Phase 4 would build them new, not adjust them.
8. **Closing line missed on 36% of auto picks** (635 of 1,750). This weakens the CLV signal.
9. **Running locally costs money.** A local `npm start` with the real `.env` spends Odds API credits.
10. **Design brief versus code.** The brief says "dark navy palette, Bebas Neue / DM Sans / DM Mono". The code uses a near-black neutral palette (`--bg:#0a0a0b`) with Barlow / Barlow Condensed / Barlow Semi Condensed. I need your decision before the UI phase.
11. **Monoliths.** `server.js` is 7,094 lines and `public/index.html` is 6,997, which makes parallel 4b/4d work need careful file coordination: both touch `server.js` unless the backend work lives in `lib/`.

**Found while running the Phase 2 backtest** (details in BACKTEST_BASELINE.md):

12. **The Track tab logs negative-EV picks.** Auto-logged picks are the top 3 per game by EV with no floor (`lib/picks.js isPickable` only needs a finite EV). Only 4 of 2,120 scanned props cleared the app's own 3% pick bar. This ranks with item 1 in impact.
13. **Preseason and opening-week picks were logged and never graded.** 227 NBA auto picks were set aside as "no matching game after 3 days", mostly from 2026-10-21 to 10-23 and on preseason dates (09-29, 10-05, 10-07).
14. **Unders beat overs.** On every scanned prop, unders hit 56.7% (n = 845) against 49.1% for overs (n = 1,275), yet 79% of logged picks are overs.

## 8. Data for Phase 2

Real historical lines exist only in the app database. On your instruction to provide a copy, the baseline uses a backup already on this computer: `~/Downloads/WIN-AI-main/backups/winai-2026-11-24.db`. It was read from a temp copy only. A fresh production copy (about three more weeks of picks) should be run through the same command before final decisions.

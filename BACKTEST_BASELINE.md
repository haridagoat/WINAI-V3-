# Baseline backtest (Phase 2, NBA)

Graded against **real sportsbook lines the app stored at the time** and the **real stat after the game**. No model logic was changed, no line was invented, and nothing is graded against the model's own projection.

```bash
node scripts/backtest/baseline.js --db <copy of winai.db> --md out.md --json out.json
```

The script copies the database to a temp folder and reads the copy, so the original is never opened. The scoring is in [lib/baseline.js](lib/baseline.js), with tests in [test/baseline.test.js](test/baseline.test.js).

## Data used, and what is missing

- **Source:** `winai-2026-11-24.db`, a backup of the app database found on this computer (`~/Downloads/WIN-AI-main/backups/`). The live database has about three more weeks of picks: the public `/api/clv` showed 1,766 graded system picks across both leagues on 2026-12-14, against 993 NBA plus 116 WNBA in this copy. **These numbers should be re-run on a fresh production copy** with the same command before Phase 3 decisions are final.
- **Seasons:** the brief asked for last season plus this season. **Real lines exist only for the current 2026-27 season:**
  - logged picks from 2026-10-26
  - every scanned prop from 2026-11-04

  The app stored no lines for 2025-26 (`prior_season/` holds season aggregates only), so **there is no real-line backtest for last season**.
- **Markets:** real lines exist for **points, rebounds and assists only**; the slate scan prices only those three (`SLATE_PROP_MARKETS`, server.js:4058). **No stored lines exist for PRA, threes, steals, blocks or the other combos**, so they are not backtested here.
- **Grading rules:**
  - The side and line graded are the ones the app showed: `call` from 2026-11-17, and before that the better-price side (`best`), which was the shown direction then.
  - Logged picks are re-graded from the stored stat and line. All 993 matched their stored result.
- **Not graded:**
  - 116 scan rows: 96 with no matching game, 14 DNP, 6 where stats could not load.
  - 232 logged picks never graded, 227 of them set aside as "no matching game after 3 days". These are mostly 2026-10-21 to 10-23 and **preseason dates (09-29, 10-05, 10-07), which means the app logged preseason picks**.
  - 8 superseded and 3 no-bet picks.

## Samples and what counts as a "play"

The code has **no "PLAY" label** (see AUDIT.md section 3). The four samples below are what the app actually treats as picks:

| Sample | Definition | Graded | Enough (300+)? |
|---|---|---:|---|
| Every scanned prop | every prop the slate scan priced, on the side the app called | 2,120 | yes |
| Pick-bar props | scanned props whose called side had EV ≥ 3% (`market.minEv`, `isRealPick`) | **4** | no |
| Logged system picks | Track tab: top 3 per game **by EV, with no EV floor** (`lib/picks.js isPickable`) | 993 | yes |
| Top 3 Most Confident | the frozen daily headline three (`meta top3:history`, 11 days kept) | 58 | no |

How to read the tables:

- **ROI @-110** is standard pick'em pricing: risk 1.10 to win 1.00, so break-even is **52.4%**.
- **ROI @ price** uses the price the app recorded for that side.
- **Pushes** are refunded and left out of the hit rate.
- **Sample label:** "enough" means 300 or more graded, "indicative only" 100 to 299, "too small to trust" under 100.
- **Confidence buckets:** confidence runs 25 to 97 and is a reliability score, not a probability, so "under 50" is its own bucket.
- **Stated chance** is the app's final market-blended chance for the called side. That is the number that can actually be checked for calibration.

## Headline readings

- **No sample with enough data beats break-even at -110.**
  - Every scanned prop: 52.1% (95% CI 50.0 to 54.2), −0.5% ROI.
  - Logged picks: 51.6% (48.5 to 54.7), −1.6% ROI.
  - At the prices actually available, ROI is −7.1% and −5.0%.
- **The pick bar almost never fires.** Only 4 of 2,120 scanned props cleared EV ≥ 3%. The Track tab logs the top 3 per game by EV whether or not the EV is positive, so most logged picks were negative-EV by the app's own numbers.
- **Confidence is not calibrated to wins.** On every scanned prop, hit rates are flat from under 50 to 60–70 (52.5%, 51.4%, 50.4%). On logged picks, 50–60 is the worst bucket at 45.3%. Only 70+ looks higher (55.2% on 192 and 57.6% on 99), and those samples are too small to trust.
- **The stated win chance is better calibrated than confidence.**
  - Every scanned prop: stated 52.4% hit 50.1%, stated 57.0% hit 56.1%, stated 66.1% hit 65.5%.
  - Brier 0.246, against 0.25 for a coin flip.
  - The top buckets are small (171 and 62 graded).
- **Caveat on ROI @ −110 (added in Phase 3):** the high-chance props are not available at −110.
  - Called sides with a stated chance of 55% or more averaged about **−198** in the first half of the sample and **−163** in the second. They are mostly unders (66–73%).
  - At −198, break-even is about 66%. These props hit 60.5% and 58.6%, so they lose at their real prices.
  - Their good calibration comes from the market price, which carries 95% of the blend, not from a model edge.
  - **ROI at the recorded price is the honest column.** ROI @ −110 is kept because the brief asked for it.
- **The model's projections miss by more than the line does in every market** (mean absolute error):

  | Market | Model | Line | Props |
  |---|---:|---:|---:|
  | Points | 5.53 | 5.21 | 937 |
  | Rebounds | 2.38 | 2.26 | 421 |
  | Assists | 1.84 | 1.77 | 762 |

  Its overs, where the projection sits above the consensus line, hit 48.8% and 49.1% in the two halves of the sample.
- **Unders beat overs.** Every scanned prop: under 56.7% on 845 (CI 53.3 to 60.0) against over 49.1% on 1,275. The logged picks lean 79% over. This is the clearest signal in the data and needs checking on the fresh copy.
- **The 2026-11-17 side-rule change is not confirmed here.**
  - Projection-side scans hit 50.0% on 508, against 52.8% for the earlier better-price rule.
  - Logged picks improved, 54.4% on 103, but that sample is indicative only.
  - The methodology note's 52.2% for the projection side came from a different sample.
- **Top 3 Most Confident went 37-21 (63.8%)**, but over 11 days and 58 props that is too small to claim.

## Phase 4 comparison plan

A change to the **side, threshold, pick or confidence rules** will be re-scored on these exact rows: same lines, same stats, same command.

A change to the **projection** needs each prop re-projected as of its own date. Phase 4a will add a walk-forward replay from league game logs (`scripts/lab/fetch_logs.py`) that rebuilds each player's log up to the day before. It will score both the current model and the changed one on the same rows and the same stored lines. Context the app does not store historically will be left out of both sides equally, and listed: injuries and lineups, and the totals and spreads at the time.

## Full tables (generated)

### Every scanned prop (scan_props, called side)
Dates 2026-11-04 to 2026-11-21.

| slice | graded | W-L-P | hit % | 95% CI | ROI @-110 | ROI @ price (n) | sample |
|---|---:|---:|---:|---:|---:|---:|---|
| all | 2120 | 1105-1015-0 | 52.1 | 50–54.2 | -0.5% | -7.1% (2120) | enough |
| assists | 762 | 398-364-0 | 52.2 | 48.7–55.8 | -0.3% | -6.8% (762) | enough |
| points | 937 | 498-439-0 | 53.1 | 49.9–56.3 | 1.5% | -6.2% (937) | enough |
| rebounds | 421 | 209-212-0 | 49.6 | 44.9–54.4 | -5.2% | -10% (421) | enough |
| side: over | 1275 | 626-649-0 | 49.1 | 46.4–51.8 | -6.3% | -8.2% (1275) | enough |
| side: under | 845 | 479-366-0 | 56.7 | 53.3–60 | 8.2% | -5.6% (845) | enough |
| rule: better-price side (before 2026-11-17) | 1612 | 851-761-0 | 52.8 | 50.4–55.2 | 0.8% | -6.7% (1612) | enough |
| rule: projection side (from 2026-11-17) | 508 | 254-254-0 | 50 | 45.7–54.3 | -4.5% | -8.6% (508) | enough |

**By confidence score** (25–97 reliability score, not a win chance):

| confidence | graded | mean stated | hit % | 95% CI | ROI @-110 | sample |
|---|---:|---:|---:|---:|---:|---|
| under 50 | 931 | 41.7 | 52.5 | 49.3–55.7 | 0.3% | enough |
| 50-60 | 593 | 54.6 | 51.4 | 47.4–55.4 | -1.8% | enough |
| 60-70 | 385 | 64.4 | 50.4 | 45.4–55.4 | -3.8% | enough |
| 70-80 | 192 | 74.5 | 55.2 | 48.1–62.1 | 5.4% | indicative only |
| 80+ | 19 | 81.6 | 57.9 | 36.3–76.9 | 10.5% | too small to trust |

**By stated win chance** (the app's final chance for the called side; Brier 0.246 on 2120):

| stated chance | graded | mean stated | hit % | 95% CI | ROI @-110 | sample |
|---|---:|---:|---:|---:|---:|---|
| under 50% | 509 | 47.3% | 46.4 | 42.1–50.7 | -11.5% | enough |
| 50-55% | 963 | 52.4% | 50.1 | 46.9–53.2 | -4.4% | enough |
| 55-60% | 415 | 57.0% | 56.1 | 51.3–60.8 | 7.2% | enough |
| 60-70% | 171 | 66.1% | 65.5 | 58.1–72.2 | 25% | indicative only |
| 70%+ | 62 | 70.8% | 67.7 | 55.4–78 | 29.3% | too small to trust |

### Pick-bar props (called side EV ≥ 3%)
Dates 2026-11-04 to 2026-11-18.

| slice | graded | W-L-P | hit % | 95% CI | ROI @-110 | ROI @ price (n) | sample |
|---|---:|---:|---:|---:|---:|---:|---|
| all | 4 | 1-3-0 | 25 | 4.6–69.9 | -52.3% | -50% (4) | too small to trust |
| assists | 3 | 1-2-0 | 33.3 | 6.1–79.2 | -36.4% | -33.3% (3) | too small to trust |
| points | 1 | 0-1-0 | 0 | 0–79.3 | -100% | -100% (1) | too small to trust |
| side: over | 2 | 1-1-0 | 50 | 9.5–90.5 | -4.5% | 0% (2) | too small to trust |
| side: under | 2 | 0-2-0 | 0 | 0–65.8 | -100% | -100% (2) | too small to trust |
| rule: better-price side (before 2026-11-17) | 3 | 1-2-0 | 33.3 | 6.1–79.2 | -36.4% | -33.3% (3) | too small to trust |
| rule: projection side (from 2026-11-17) | 1 | 0-1-0 | 0 | 0–79.3 | -100% | -100% (1) | too small to trust |

**By confidence score** (25–97 reliability score, not a win chance):

| confidence | graded | mean stated | hit % | 95% CI | ROI @-110 | sample |
|---|---:|---:|---:|---:|---:|---|
| under 50 | 3 | 38.9 | 0 | 0–56.2 | -100% | too small to trust |
| 50-60 | 1 | 56.3 | 100 | 20.7–100 | 90.9% | too small to trust |
| 60-70 | 0 | – | – | – | –% | too small to trust |
| 70-80 | 0 | – | – | – | –% | too small to trust |
| 80+ | 0 | – | – | – | –% | too small to trust |

**By stated win chance** (the app's final chance for the called side; Brier 0.264 on 4):

| stated chance | graded | mean stated | hit % | 95% CI | ROI @-110 | sample |
|---|---:|---:|---:|---:|---:|---|
| under 50% | 0 | – | – | – | –% | too small to trust |
| 50-55% | 3 | 53.1% | 33.3 | 6.1–79.2 | -36.4% | too small to trust |
| 55-60% | 1 | 55.1% | 0 | 0–79.3 | -100% | too small to trust |
| 60-70% | 0 | – | – | – | –% | too small to trust |
| 70%+ | 0 | – | – | – | –% | too small to trust |

### Logged system picks (Track tab, top 3 per game)
Dates 2026-10-26 to 2026-11-21.

| slice | graded | W-L-P | hit % | 95% CI | ROI @-110 | ROI @ price (n) | sample |
|---|---:|---:|---:|---:|---:|---:|---|
| all | 993 | 512-481-0 | 51.6 | 48.5–54.7 | -1.6% | -5% (992) | enough |
| assists | 255 | 135-120-0 | 52.9 | 46.8–59 | 1.1% | -4% (255) | indicative only |
| points | 650 | 330-320-0 | 50.8 | 46.9–54.6 | -3.1% | -5.6% (649) | enough |
| rebounds | 88 | 47-41-0 | 53.4 | 43.1–63.5 | 2% | -3% (88) | too small to trust |
| side: over | 784 | 398-386-0 | 50.8 | 47.3–54.3 | -3.1% | -6.1% (784) | enough |
| side: under | 209 | 114-95-0 | 54.5 | 47.8–61.2 | 4.1% | -0.9% (208) | indicative only |
| rule: better-price side (before 2026-11-17) | 890 | 456-434-0 | 51.2 | 48–54.5 | -2.2% | -5.7% (889) | enough |
| rule: projection side (from 2026-11-17) | 103 | 56-47-0 | 54.4 | 44.8–63.7 | 3.8% | 1% (103) | indicative only |

**By confidence score** (25–97 reliability score, not a win chance):

| confidence | graded | mean stated | hit % | 95% CI | ROI @-110 | sample |
|---|---:|---:|---:|---:|---:|---|
| under 50 | 431 | 41.4 | 51.3 | 46.6–56 | -2.1% | enough |
| 50-60 | 245 | 54.6 | 45.3 | 39.2–51.6 | -13.5% | indicative only |
| 60-70 | 209 | 64.6 | 55 | 48.2–61.6 | 5% | indicative only |
| 70-80 | 99 | 74.2 | 57.6 | 47.7–66.8 | 9.9% | too small to trust |
| 80+ | 9 | 81.9 | 88.9 | 56.5–98 | 69.7% | too small to trust |

**By stated win chance** (the app's final chance for the called side; Brier 0.248 on 410):

| stated chance | graded | mean stated | hit % | 95% CI | ROI @-110 | sample |
|---|---:|---:|---:|---:|---:|---|
| under 50% | 93 | 47.4% | 53.8 | 43.7–63.5 | 2.6% | too small to trust |
| 50-55% | 216 | 52.5% | 46.8 | 40.2–53.4 | -10.7% | indicative only |
| 55-60% | 84 | 56.6% | 65.5 | 54.8–74.8 | 25% | too small to trust |
| 60-70% | 12 | 61.1% | 50 | 25.4–74.6 | -4.5% | too small to trust |
| 70%+ | 5 | 71.4% | 60 | 23.1–88.2 | 14.5% | too small to trust |

### Top 3 Most Confident (frozen daily)
Dates 2026-11-10 to 2026-11-20.

| slice | graded | W-L-P | hit % | 95% CI | ROI @-110 | ROI @ price (n) | sample |
|---|---:|---:|---:|---:|---:|---:|---|
| all | 58 | 37-21-0 | 63.8 | 50.9–74.9 | 21.8% | – (0) | too small to trust |
| assists | 6 | 3-3-0 | 50 | 18.8–81.2 | -4.5% | – (0) | too small to trust |
| points | 44 | 29-15-0 | 65.9 | 51.1–78.1 | 25.8% | – (0) | too small to trust |
| rebounds | 8 | 5-3-0 | 62.5 | 30.6–86.3 | 19.3% | – (0) | too small to trust |
| side: over | 42 | 24-18-0 | 57.1 | 42.2–70.9 | 9.1% | – (0) | too small to trust |
| side: under | 16 | 13-3-0 | 81.3 | 57–93.4 | 55.1% | – (0) | too small to trust |
| rule: better-price side (before 2026-11-17) | 29 | 16-13-0 | 55.2 | 37.5–71.6 | 5.3% | – (0) | too small to trust |
| rule: projection side (from 2026-11-17) | 29 | 21-8-0 | 72.4 | 54.3–85.3 | 38.2% | – (0) | too small to trust |

**By confidence score** (25–97 reliability score, not a win chance):

| confidence | graded | mean stated | hit % | 95% CI | ROI @-110 | sample |
|---|---:|---:|---:|---:|---:|---|
| under 50 | 1 | 49.4 | 100 | 20.7–100 | 90.9% | too small to trust |
| 50-60 | 3 | 56.7 | 100 | 43.8–100 | 90.9% | too small to trust |
| 60-70 | 8 | 66.2 | 37.5 | 13.7–69.4 | -28.4% | too small to trust |
| 70-80 | 34 | 76.3 | 67.6 | 50.8–80.9 | 29.1% | too small to trust |
| 80+ | 12 | 81.5 | 58.3 | 32–80.7 | 11.4% | too small to trust |

**By stated win chance** (the app's final chance for the called side):

| stated chance | graded | mean stated | hit % | 95% CI | ROI @-110 | sample |
|---|---:|---:|---:|---:|---:|---|
| under 50% | 0 | – | – | – | –% | too small to trust |
| 50-55% | 0 | – | – | – | –% | too small to trust |
| 55-60% | 0 | – | – | – | –% | too small to trust |
| 60-70% | 0 | – | – | – | –% | too small to trust |
| 70%+ | 0 | – | – | – | –% | too small to trust |

# Changelog

## Unreleased (branch `agent-upgrades`)

### Phase 1–3: audit, baseline, plan
- `AUDIT.md`: setup, tests, env var names, the projection/edge/confidence chain, feeds and failure handling, 14 ranked problems.
- `BACKTEST_BASELINE.md` and `scripts/backtest/baseline.js`: the NBA record before any change, on the 2026-11-24 production copy.
- `PLAN.md`: ten ranked improvements, the shared NBA pick schema, and the file boundaries for 4b/4d.

### Phase 4a: NBA model (details and numbers in MODEL.md)

**New for NBA**
- **Replay backtest**: `scripts/backtest/fetch_replay_logs.py`, `lib/replay.js`, `scripts/backtest/replay.js`, `scripts/backtest/experiments.js`.
- **PLAY rule**: NBA picks carry `schemaVersion`, `factors[]`, `risk_flags[]`, `play` and `playReason`. Every NBA PLAY is auto-logged, with its factor and risk ids.
- **Confidence v3**: NBA `confidence` is the called side's chance of winning, 0–100 (`confVersion 3`). The old score is kept as `reliability`, and `/api/clv` adds `byConfidenceBandV3`.
- **Top 3**: the NBA Top 3 ranks PLAYs first, then confidence.
- **Analyzer**: the NBA analyzer response adds a `pick` object in the same schema.

**New settings in `lib/params.js`**
- `play`: the PLAY rule.
- `projection.*`: NBA-only, at the old values.
- `nbaCall.scale`: 1, which is off.

**Schema locked**: see MODEL.md, "Locked schema".

**Unchanged**: WNBA logic, routes, confidence and Top 3.

### Phase 4b: backend (NBA paths)

**Clear AI errors** (`lib/errors.js`; shared with WNBA, since `/api/analyze` serves both)
- Every failed AI call answers `{ error, code, retryable, source: 'ai' }`. The codes are `ai_key_refused`, `ai_model_not_found`, `ai_rate_limited`, `ai_overloaded`, `ai_timeout`, `ai_unavailable` and `ai_not_configured`.
- A missing model now alerts the owner once a day, as a refused key already did.

**No NBA picks logged on preseason days** (`lib/datachecks.js`, `server.js`)
- Before each NBA scan, the server reads the season type from ESPN's scoreboard. If that read fails, it falls back to the old window and records the failure.
- `scripts/admin/set_aside_ungradable.js` turns NBA auto picks the grader gave up on into NO_BET, with a note. It is a dry run unless given `--apply`.
  - On the 2026-11-24 copy it finds the 227 picks AUDIT.md counted.
  - **It has not been run on production. That waits for the owner.**

**Feed resilience** (`lib/feeds.js`)
- Every ESPN, BallDontLie and lineups call in the NBA feed functions goes through one client:
  - a timeout, and 2 retries with backoff and jitter on 5xx, 429 and connection failures (a slow host is retried once);
  - an optional short cache;
  - a per-feed health record on `/api/admin/errors`.
- Every final failure goes to the error log. No NBA feed function has an empty catch any more.

**Validation** (`lib/validate.js`)
- A BallDontLie name with no close match is `name_not_found` instead of the first search result.
- A player whose newest game was for another team carries `validation.teamChanged`.
- DNP games are told apart from real ones.
- Head-to-head and BallDontLie seasons follow the date instead of being pinned to 2024/2025.

**NBA analyzer errors**
- A stats failure answers 404 `name_not_found` or 502 `feed_unavailable` instead of an empty projection.

**Board rows**
- NBA Board and Top 3 rows carry the locked pick fields.

### Phase 4d: NBA pick card and states (`public/pickcard.js`, `public/index.html`)

**The pick card**
- Line vs projection on one bar.
- Edge colour: green on an over PLAY, red on an under PLAY, grey on a lean.
- A chance meter (or the old score, labelled as a score).
- Factor chips (for first), risk flags (high first), a PLAY/LEAN badge, and the reason collapsed.

**Where it appears**
- First in the NBA analyzer overview.
- Behind a **Why** toggle on NBA Board rows and Top 3 cards.

**States**
- Loading skeleton.
- Empty state: "No NBA lines posted yet for today."
- Error state that names the source and offers Try again only when the server says retrying can help.

**Other page changes**
- The page keeps the server's `code`, `retryable` and `source` on every error. `describeError` reads the new `ai_*`, `name_not_found` and `feed_unavailable` codes.
- v3 confidence is labelled "Chance to win". The old score keeps its "not the chance of winning" note.

**Checks**
- Every new text colour pair is tested at 4.5:1 or better.
- Checked in a browser at 375 and 1280 px. The 21+ / 1-800-GAMBLER footer is unchanged.

**Not done** (stretch items)
- Sorting/filtering by PLAY.
- The last-5/10 hit-rate mini chart.

### Phase 4c: narrative (`lib/narrative.js`)

**Output**
- "Why this pick": Claude returns `{ summary, for[], against[], watch }` as JSON.
- The answer is checked for shape, length and numbers: any number not in the pick's facts is rejected.
- If the check fails, a fallback written from `factors[]` and `risk_flags[]` is used, marked auto-generated.

**Cost**
- One call per pick per day, cached by signature.
- `max_tokens` 600.
- A daily cap of `NARRATIVE_DAILY_CAP` calls (default 300).
- Token counts, cache hit rate and fallbacks appear on `/api/admin/errors`.

**Safety**
- The server narrates only picks it built, looked up by signature at `GET /api/nba/narrative?sig=`. No visitor text reaches the prompt.
- Board and Top 3 picks follow the Board's plan gate.

### Required env vars (names only)
- Unchanged from AUDIT.md.
- One new optional var: `NARRATIVE_DAILY_CAP`, the daily limit on narrative calls (default 300).

### Unchanged for WNBA
- WNBA model, feeds and UI.
- WNBA rows carry no pick fields, so they draw no card and keep their labels.
- The only shared change WNBA sees is the clearer AI error messages, because `/api/analyze` serves both leagues.

### Known limitations
- Model: see MODEL.md, "Known limitations (model)".
- Backend, UI and narrative: see MODEL.md, "Known limitations (backend, UI, narrative)".

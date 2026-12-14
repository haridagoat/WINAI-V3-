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

### Known limitations
See MODEL.md, "Known limitations (model)". The backend, UI and narrative phases will add their own.

# Manual checks (Phase 4)

Changes that unit tests cannot fully cover. Each check gives the exact steps and the expected result. Run them locally with the paid keys blanked, so no Odds API or Anthropic credits are spent:

```bash
ODDS_API_KEY= ANTHROPIC_KEY= RAPIDAPI_KEY= BALLDONTLIE_KEY= SPORTSDATAIO_KEY= RESEND_API_KEY= ADMIN_ALERT_WEBHOOK= HEARTBEAT_URL= STATS_FETCH=0 PORT=3997 WINAI_DB=/tmp/winai-check.db npm start
```

## 4b-1. A stats feed that fails shows an error, not a blank panel

1. With the server above running, open `http://localhost:3997/analyze`.
2. Search a player name that does not exist (for example `Zzzqx Wqqpl`), opponent `Boston Celtics`, line `20.5`, and press Analyze.

**Expected:** the analyzer shows the error state, naming the feed. The API answers `{"error":"Zzzqx Wqqpl's stats could not be loaded: BallDontLie did not answer.","code":"feed_unavailable","retryable":false,"source":"bdl"}` (with the BallDontLie key blank, BallDontLie refuses the call). There is no blank panel and no spinner left running.

Checked on 2026-12-14 against the API (`curl "localhost:3997/api/prop-context?player=Zzzqx%20Wqqpl&opponent=Boston%20Celtics&propType=points"`): the answer was as above. The page side is checked in 4d.

## 4b-2. ESPN blocked

1. Add `127.0.0.1 site.api.espn.com site.web.api.espn.com` to `/etc/hosts` (needs your password; remove it afterwards).
2. Start the server as above and analyze a real player (for example `Jalen Brunson` vs `Boston Celtics`).

**Expected:**
- The analysis still loads from nba.com. Roster, injury and game-odds parts show as unavailable instead of failing the page.
- `GET /api/admin/errors` (signed in as admin) lists `feed espn` failures with `ECONNREFUSED`, and `feeds.espn.fail` above 0.

## 4b-3. AI key refused

1. Start the server with `ANTHROPIC_KEY=sk-ant-invalid` (a fake key; the call is refused and costs nothing).
2. Run an analysis and open the written part.

**Expected:** "AI write-ups are offline: the site's AI key was refused. The numbers above are unaffected." The numbers stay on screen, and the admin events log records one "Anthropic refused the API key" note for the day.

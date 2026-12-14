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

## 4d-1 · The NBA pick card at 375 px and 1280 px

Unit tests cover what the card says, the escaping, the states and the colour contrast (test/pickcard.test.js). This check covers the layout.

1. Start the server with live odds (a day with NBA lines posted): `npm start`.
2. Open the Board at 375 px wide (browser dev tools, iPhone SE or similar).
3. On any NBA prop row, tap **Why**.
   **Expected:** the card opens under the row, with:
   - the call (e.g. `UNDER 26.5 PTS`) and a PLAY or LEAN badge;
   - three numbers (Projection, Edge, EV at price) on one line;
   - the line and projection marks on one bar;
   - the chance meter;
   - the factor chips, the risk flags, and **Why this pick** collapsed with a ▸.
   Tapping inside the card does not open the analyzer. Tapping **Why** again closes it.
4. Edge colour: on a PLAY over, the edge number and bar are green; on a PLAY under, they are red; on a LEAN, they are grey.
5. Run one NBA analysis on the Analyze tab. **Expected:** the card is the first thing in Overview, under "The model's pick at the live line". A WNBA analysis shows no card.
6. Repeat 2–5 at 1280 px. **Expected:** the same content, with nothing overlapping. The 21+ / 1-800-GAMBLER footer is unchanged.
7. Top 3 (NBA): each card shows **Chance to win**, a PLAY pill when it is a play, and a **Why** toggle that opens the same card.

Checked on 2026-12-14 at both widths with sample picks drawn in the page (no live lines with the paid keys blanked). Steps 3–7 against live lines still wait for a day with posted lines.

## 4c-1 · "Why this pick" written reason, end to end

test/narrative.test.js covers the schema check, the cache, the budget, the fallback and the request, using a stand-in AI. This check covers the live path. It spends a few Anthropic calls (at most one per pick opened).

1. On a day with NBA lines posted, start the server with ANTHROPIC_KEY set.
2. On the Board, tap **Why** on an NBA row, then open **Why this pick**.
   **Expected:**
   - "Loading the write-up…" for a moment, then a short summary with For, Against and Watch.
   - No number in it that is not on the card.
3. Close it and open it again, or open the same pick from Top 3. **Expected:** it shows at once. In `/api/admin/errors`, `narrative.cacheHits` has gone up and `narrative.calls` has not.
4. Restart with ANTHROPIC_KEY blank and repeat step 2. **Expected:**
   - The same sections, ending "Auto-generated from the factors above (the AI write-up was not available)."
   - `/api/admin/errors` shows `narrative.fallbacks` of 1 or more.
5. Signed out, or on the free plan with the paywall on, call `/api/nba/narrative?sig=<a Board pick's sig>`. **Expected:** 402 `pro_required`.
6. Run an NBA analysis and open **Why this pick** on its card. **Expected:** it loads on the free plan as well.

Smoke-checked on 2026-12-14 with the paid keys blanked:
- `?sig=bad` gives 400 `bad_request`.
- An unknown signature gives 404 `pick_not_found`.
- No errors in the server log.

Steps 2–6 wait for a day with posted lines.

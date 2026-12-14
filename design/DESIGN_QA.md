# Design QA (Phase 4)

Every built screen, checked against `design/DESIGN.md` (theme A, approved).

## How it was checked

- **Server:** the app, run from this branch on a copy of the database with every API key blank. So no Odds API or Anthropic credits were spent, and no analysis was run.
- **Data:** the props on screen are the stored slate scan from the copy, not today's games.
  - So the header reads "0 games" while 215 props show.
  - The feed chip reads "Odds feed not set up", in red. That is the true state of a server with no key.
- **Widths:** 390 × 844 (phone) and 1440 × 900 (desktop).
- **Tests and contrast:** both test suites and `design/contrast.js` were run after each step.
- **Screenshots:** in `design/screenshots/after/`, next to the Phase 1 set in `before/`.

| Check | Result |
|---|---|
| `npm test` | 676 passed, 0 failed (669 before Phase 3; 7 tests added) |
| `python3 -m unittest discover -s tests_py` | OK |
| `node design/contrast.js` | All 102 pairings pass WCAG AA |
| Keyboard focus | Tab draws a 2 px `--focus` ring on every control tried. Mouse clicks draw none. |
| Tabular figures | Set on `body`, so all numbers line up in columns. |
| Footer | "…call 1-800-GAMBLER." with no space before the full stop, on every tab. |

## Screen by screen

| Screen | Spec | Result | Screenshot |
|---|---|---|---|
| **Pick card** | §4.1 | Matches. See below. | `pick-card-390.jpg`, `pick-card-390-play.jpg` |
| **Top 3 (Board and Analyze)** | §4.2 | Matches. See below. | `board-390-top-picks.jpg` |
| **Board rows, phone** | §4.10 | Matches, with deviations 2 and 3. See below. | `board-390-props-rows.jpg` |
| **Board rows, desktop** | §4.10 | A table with column headers; numbers tabular; PLAY bar plus badge; actions last. | `board-1440-props-rows.png`, `board-1440-top.jpg` |
| **Filters** | §4.9 | See below. | `board-390-filter-row.jpg`, `board-390-filters-open.jpg` |
| **Page states** | §4.12 | See below. | `board-390-top.jpg`, `wnba-board-390-off-season.jpg` |
| **Analyze** | §4.7 | See below. | `analyze-390-form.jpg`, `analyze-390-empty.jpg`, `analyze-1440.jpg` |
| **Track, signed out** | §4.11 | One panel ("Sign in to start your list") with the primary button, and no record note above it. | `track-390-signed-out.jpg`, `track-1440.jpg` |
| **Track, signed in** | §4.11 | See below. | none (checked with test entries that were not saved, so no screenshot) |
| **Colour roles** | §1 | See below. | – |

**Pick card (§4.1)**
- Line → projection is the hero.
- The edge chip is in the direction colour, beside it.
- Then the scale, "Chance to win 60.0% High", EV in red or green, and the price with its book.
- Chips are in plain words, 3 a side, with "+3 more".
- Risk badges show their severity.
- The PLAY badge is green; there is no LEAN badge.

**Top 3 (§4.2)**
- Rank, then who, then the call in blue ↑ over or violet ↓ under.
- Then line → projection with the edge chip, the chance with its level, and EV.

**Board rows, phone (§4.10)**
- Full names, never "Im…".
- Line → projection leads.
- The PLAY bar sits on the left edge.
- **+** and **Why** have 44 px targets.
- The opened card is a flat panel, not a card inside a card.

**Filters (§4.9)**
- The selected segment is raised.
- Chips select in the accent.
- Phones: one pinned row, 58 px tall, with the stat chips and a **Filters** button that shows how many filters are on ("Filters · 1"). The button opens the minimum and side controls under the row.
- Desktop: every filter stays inline, with no Filters button.

**Page states (§4.12)**
- The banner reads "Pricing tonight's props… N so far" only while a scan runs for a league with games.
- "No live sportsbook lines" no longer shows above priced props.
- Every skeleton says in words what it is loading.
- The feed chip never says "synced".

**Track, signed in (§4.11)**
- The list is grouped by game date, newest first, with the number of props per day.
- A record header shows "1–1 · 50.0% won" from graded props only (pushes are counted apart).
- The summary counts show overs in blue and unders in violet; they used to be green and red.
- An empty list reads "Your list is empty", in the empty pattern.

**Analyze (§4.7)**
- The primary button is green with dark text and no ✨.
- While loading, it shows a spinner with "Fetching data…" or "Writing analysis…".
- Labels are 12 px.
- Inputs are 16 px text and 44 px tall, so iPhone does not zoom into them.
- The empty result is a sentence with a title.

**Colour roles (§1)**
- Green and red mean good and bad only: EV, results, PLAY.
- Direction is always blue or violet, with an arrow and the word.
- Confidence numbers are never green or red.
- PASS is neutral.

## WNBA

The WNBA is in its off season, so no live WNBA prop rows could be seen. Everything that could be checked was:

- **Board:** WNBA selected shows "WNBA · off season" on its segment. The empty state says the WNBA is in its off season, and no pricing or no-lines banner shows. (`wnba-board-390-off-season.jpg`)
- **Analyze, WNBA tab:** the same restyled form, its own player hint, and its own placeholder text. The WNBA note about lower confidence is kept, now in a sentence. (`wnba-analyze-390.jpg`)
- **Board rows:** WNBA rows use the same row code. They carry no pick card, so on phones the price, book and EV stay on the row (deviation 3).
- **Logic:** no WNBA logic or route changed. Every change is in `public/index.html` markup and CSS, `public/pickcard.js` rendering, and `public/tokens.css`.

## Deviations from DESIGN.md

1. **Chance has one decimal ("61.4%"), not a whole percent.**
   - Why: the page's existing rule (`uniqueConfs`) nudges tied values by 0.1 so no two picks show the same chance. Whole percents would need 1-point nudges, and those would misstate the numbers.
   - DESIGN.md §2 now records this.
2. **The phone Filters button opens a panel under the pinned row, not a sheet from the bottom.**
   - Sort and search stay above the row, where they were.
3. **Phone Board rows keep the price, book and EV on the row** instead of moving them into the opened card.
   - Why: WNBA rows have no pick card to open, so moving them would hide the price on WNBA.
   - The side pill sits next to the name, and the edge chip and chance meter share the third line.
   - The open button reads **Why**, not ⌄.
4. **Desktop Board columns:** "Line → proj" carries the stat label, "Best price · EV" is one column, and a Side column was added.
5. **The Prop List record header has no units ("+6.2 u").** A saved prop has no stake, so units cannot be worked out without making them up.
6. **`tokens.css` ships both themes.**
   - Theme B (navy) sits under `[data-brand="navy"]` and is unused.
   - It costs about 2 KB and can be deleted if you prefer.

## For you to decide

- **The Board's footnote now contradicts the page.**
  - It reads "Confidence measures how reliable the inputs are, not win probability" (`public/index.html`, the `td-note` under the Board).
  - Since confidence v3 (`confVersion 3`), NBA picks show "Chance to win", which is a win probability.
  - Changing that sentence changes what the app claims about its model, so I left it. A suggested replacement for v3: "Chance to win is the model's estimate for the called side. All numbers are model estimates, not advice."
- **Not checked live:**
  - pages with live odds;
  - a signed-in Track list with real saved picks;
  - an analysis result;
  - the "Odds quota used up" chip.
  All of them use the same restyled pieces, but none was seen with real data. They are worth a look on Railway after merging.

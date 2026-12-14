# WINAI visual audit (Phase 1)

Reviewed 2026-12-14 on the `design-polish` branch (cut from `agent-upgrades`, so it includes the new NBA pick card), against a local server with real NBA lines: 78 props, 7 PLAYs.

**Widths checked**
- Mobile: 390 × 844.
- Desktop: 1440 × 900. These screenshots are scaled down, with crops where detail matters.

**Screens checked**
- Board: header, Top picks, game cards, props list, and the pick card under a row.
- Analyze: Top 3 loading, the form, the empty result.
- Track: Prop List, signed out.

I did not run an analysis, because it spends Claude and Odds credits. The analyzer result was reviewed from its markup and the Phase 4d screenshots.

Screenshots are in `design/screenshots/before/`. No code was changed in this phase.

## Before anything else: the brand in the brief is not the live brand

The brief asks to keep "dark navy palette, Bebas Neue headlines, DM Sans body, DM Mono numbers". The live site uses neither:

| | Brief | Live site (`public/index.html` today) |
|---|---|---|
| Background | navy (`#0b1220`, `--surface #111a2e`) | near-black neutral (`--bg #0a0a0b`, `--surface #111113`) |
| Headlines | Bebas Neue | Barlow Condensed 800 |
| Body | DM Sans | Barlow |
| Numbers | DM Mono | Barlow with `tabular-nums` (28 places) |

Navy with Bebas/DM is the **original** brand (initial commit, then ec0ef9a). Commit a94f82d on 2026-10-09 moved the type to one family, Barlow, and the palette went neutral after that. In the last phase's PLAN.md, the decision was to keep the live near-black/Barlow look.

Phase 2 needs one answer here, so the spec refines the right brand. The ten problems below are the same either way.

## Measured

| What | Count |
|---|---|
| Distinct hex colours in `index.html` | 62 |
| Distinct `rgba()`/`rgb()` values | 88 |
| Distinct font sizes | 35, including half-pixel sizes: 11, 11.5, 12, 12.5, 13, 13.5 … |
| `font-size` declarations at 11–12.5 px | about 280 (11 px alone: 145) |
| Distinct border radii | 16 |
| Distinct padding values | 149 |
| Inline `style="…"` attributes | 219 |
| `:focus-visible` rules | 19, in at least 3 colours; 7 `outline:none` |
| Breakpoints | 9 different `max-width` values (420, 480, 760, 800, 860, 900, 1150 …) |

**Contrast is not the main problem.** Every sampled text colour passes AA on the page background:
- muted text `#9a9aa3`: 7.1:1;
- the dimmest label `#868690`: 5.5:1;
- the footer: 16.8:1.

The problems are hierarchy, meaning, and consistency.

## Top 10 problems, ranked by impact

### 1. Line vs projection is not the hero. The price and the call are.
- **Props row:**
  - The biggest, boldest number is the **price** (`−168`).
  - Line and projection (`3.5 → 2.8`) sit lower and smaller.
  - The edge (`−0.7`) is mid-sized, with a tiny bar.
- **Top picks card:** the call `UNDER 3.5` is about 40 px in red, while the projection (`3.4`) is about 16 px, with "−0.1 vs line" in 11 px under it.
- **Pick card:** projection, edge and EV are three equal tiles, so nothing leads.

Someone scanning the Board reads the side and the price first, and has to hunt for why.

**Fix:** make **line → projection** the largest pair on every pick surface, with the edge right next to it. Demote the price to secondary.

### 2. Green and red mean two things at once: direction and good/bad.
- Green and red mark **over/under** (side pills, the call text, the edge).
- The same green and red also mark **good/bad**: EV sign, risk severity, errors, "OUT" injury tags, win/loss, and HOT/COLD.

So an UNDER with positive EV shows a red call next to a green `+2.0%`. Every under looks like a warning, and every over looks like a recommendation.

**Fix:**
- Give direction its own encoding: an arrow plus a calm hue pair, at a strength that grows with the edge.
- Keep green and red for **outcome and quality** (EV, hit/miss, risk).
- Show the edge strength in five steps: strong over / lean over / neutral / lean under / strong under.

### 3. The mobile Board row is overloaded, and names get cut.
- At 390 px the top line holds the avatar, the name, the side pill, PLAY, **Why** and **+**. Names truncate to "Daniss Je…", "Day'Ron S…" and even "Im…" (a PLAY row loses the most).
- The second line packs prop type, line → projection, edge plus bar, price, book, EV, "all 3 books" and the chance plus bar. That's 9 data points in about 110 px of height.
- The sticky filter bar takes two rows (about 150 px, 18% of the screen) above every scroll position.
- On desktop:
  - **Why** wraps under the side pill, so the side column is two lines tall;
  - the table has no visible column headers, so `61.0` and `−0.7` are unlabelled.

### 4. The same number is written in different ways.
- **Chance:** `45.0` and `61.0` (no %, one decimal) in rows and Top picks, but `61%` in the pick card and "Chance to win" in Top 3.
- **EV:** `+2.0%`, `EV −3.4%`, `−3.8%` (a hyphen-minus in some places, a true minus `−` in others).
- **Edge:** `−0.7` in rows, "−0.1 vs line" in Top picks, "−2.4" in the card.
- **Projection:** `3` next to `3.4` (trailing `.0` dropped in some places, kept in others).
- **Prices:** `−168` next to `+106`, with no fixed width, so columns don't line up.

### 5. Status messages contradict what is on screen.
- "No live sportsbook lines right now. Picks below are model projections only" stays above **78 priced props** while a scan is still finishing.
- Analyze's **Top 3** shows three blank grey boxes for more than 10 s with no label, while the card under them says **DATA SYNCED**.
- Track shows "No auto-graded picks yet — the daily slate scan…" in 11 px above a **Sign in to start your list** panel, telling a signed-out visitor two different things.

Loading, empty and error states have no shared pattern. Some are blank boxes, some are 11 px grey text, some are dashed banners.

### 6. Type is sprawling and too small on mobile.
- 35 sizes, including half pixels.
- About 280 declarations at 11–12.5 px.
- Small labels are uppercase, letter-spaced, semi-condensed and 11.5 px (`PROJECTION`, `CHANCE TO WIN`, `REB`), which is hard to read on a phone.
- Analyze's empty state is five lines of letter-spaced ALL CAPS ("LIVE DATA · AI INFERENCE · NOT AVAILABLE") that reads as shouting and says little.
- With only one family (Barlow in three widths), the numbers don't stand apart from the text.

### 7. No design tokens in practice.
- There are 1,495 `var(--…)` uses, but next to them sit 62 raw hex values, 88 `rgba` values, 219 inline styles, 16 radii (4, 6, 8, 10, 12, 14, 999 …) and 149 paddings.
- Cards side by side use different radii and padding (Top picks card 14 px, game card 14 px, props row 0, pick card 14 px inside a 12 px row panel).
- The pick card opened under a row is a **card inside a card**, with a double border.

### 8. One pick, five different presentations.
The same object (player, side, line, projection, chance, EV) is drawn five ways:
- Board Top picks card;
- game-card "top 3" row;
- props row;
- pick card;
- Analyze Top 3 card.

Each has its own labels ("Chance to win" / no label / "Confidence"), its own order, and its own pills (side pill, PLAY pill, LEAN badge, VALUE, BEST BET). Buttons in one row don't share a height either: **Why** is a 44 px box next to a 26 px pill and a 44 px **+**.

### 9. Factor chips and risk badges are hard to read.
- The chips mix sentence-case signals ("Line above season average · strong") with raw driver ids in lower case with unexplained numbers ("game context (total/spread/rest) −0.2", "regression toward season baseline +0.1").
- "For" chips are green even when the call is UNDER, so they read as "good" rather than "supports the pick".
- Risk badges are low-salience: a grey pill with a tiny "MEDIUM" label. A high risk is red, the same red as an under.

### 10. The header and focus states are inconsistent.
- The header changes between tabs: the "11 games · 7:00 PM" pill is on Analyze and Track but not on the Board.
- On mobile, the logo, tabs, search and sign-in take about 200 px before any content.
- Keyboard focus:
  - 19 per-component `:focus-visible` rules in at least three colours (`--muted2`, `--gold`, and the browser default);
  - 7 `outline:none`;
  - no single ring that every control shares.
- The footer reads "call **1-800-GAMBLER** ." with a stray space before the full stop.

## Not problems (keep)
- The near-black surface stack and the restraint, with colour used only for meaning, is the right base for a data product.
- Contrast passes AA throughout. The 21+ / 1-800-GAMBLER footer is present on every tab.
- Barlow Condensed headings give a strong sports feel. Tabular figures are already used in 28 places.
- The pick card's content (factor chips, risk flags, collapsed narrative) is the right content; it needs hierarchy, not more data.

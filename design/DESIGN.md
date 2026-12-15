# WINAI design spec (Phase 2)

> **Revision, 2026-12-15 (the design-taste pass; this note wins over the rest of this file where they differ).**
> - **Theme A is now "night"**, dealt by the design-taste skill for an AI product: ground `#0a0d14`, surfaces `#131824` → `#242c3e`,
>   text `#e9edf3`, accent **sky blue `#5ab9fc`** (brand, PLAY, selected states, focus, the confidence meter).
> - **Type:** Host Grotesk for titles and text (titles sentence case, weight 600, tracking −0.02 to −0.035em);
>   **JetBrains Mono for every number** (line → projection, edges, chance, prices, EV, counts).
> - **Direction (the owner's call):** over is **green** `#4cb47e` ↑, under is **red** `#ff6b6b` ↓, always with the arrow and the word.
>   EV and results keep the same green and red; the sign or the word says which. Confidence stays in the accent's blue, never green or red.
> - **Board first screen:** a slate header (date, "Tonight's prop board", the counts in mono: games, props scanned, PLAYs), which
>   rises in once a visit; the Top picks lead with #1 as a tall card beside #2 and #3 on wide screens, listing its strongest reasons.
> - **Motion** (ported from the skill's motion layer): buttons step 1px on hover and press 1px at .985; clickable cards lift 2px;
>   a card's headshot zooms 1.03; links draw their underline; nothing moves under reduced motion. No scroll-linked motion.
> - Theme B (navy) is unchanged and unused.

One system, two themes, chosen at approval:

| | Theme A: **Live** (refined) | Theme B: **Navy** (refined) |
|---|---|---|
| Surfaces | near-black `#0a0a0b` → `#202024` | navy `#0b1220` → `#1f2d4b` |
| Headlines | Barlow Condensed 800 | Bebas Neue 400 |
| Body | Barlow | DM Sans |
| Numbers | Barlow 600, tabular | DM Mono 500 |
| Brand accent | green `#4cb47e` | gold `#e0b450` |
| Change for users | small: same look, clearer | large: new fonts and colours on every screen |

Everything else is identical in both: the scale, the components, the states, and which colour means what. Switching theme is one attribute (`data-brand="live|navy"` on `<html>`); no component CSS differs.

Files:
- `design/tokens.css`: every token, both themes.
- `design/contrast.js`: checks every allowed colour pairing in both themes; exits 1 on a failure.
- `design/mockups.html`: the components with sample data, at 390 px and desktop, with a theme switch and before/after.

The problems this answers are in `design/VISUAL_AUDIT.md`. Numbers like "#1" below refer to its list.

---

## 1. Colour

### Roles (never mixed; this fixes audit #2)

| Role | Tokens | Means | Never used for |
|---|---|---|---|
| **Brand accent** | `--accent`, `--accent-soft`, `--accent-line` | selected tab, primary button, PLAY badge, confidence meter, links | direction, EV sign, errors |
| **Direction** | `--over` (blue), `--under` (violet), with `-soft` and `-line` | which side the model calls: always with ↑/↓ and the word OVER/UNDER | good or bad |
| **Outcome** | `--pos` (green), `--neg` (red) | EV sign, hit/miss, profit/loss, win rate vs break-even | direction |
| **Risk** | `--neg` = high, `--warn` = medium, neutral = low | risk flags, injury status (OUT = `--neg`, questionable = `--warn`) | direction |
| **Text** | `--text`, `--text-2`, `--text-3` | primary, secondary, tertiary. `--text-3` is the dimmest text allowed and never sits on `--surface-3` | – |
| **Surfaces** | `--bg` → `--surface-1` (cards) → `--surface-2` (tiles, inputs, hover) → `--surface-3` (tracks, skeletons, pressed) | depth: each step is one level up | – |

Why blue and violet for direction:
- Red on every under made unders look like warnings, and green on every over made overs look like advice.
- Blue and violet carry no good/bad meaning, stay distinct under the common colour-vision deficiencies (they differ in lightness), and never appear alone: the arrow and the word are always there (WCAG 1.4.1).

In Theme A, green is both the brand accent and "positive". They mean the same thing (good), so they share a hue on purpose. In Theme B the accent is gold, so green means only "positive".

### Edge scale: five steps

The edge is the projection minus the line. Its colour comes from **the side and whether the pick is a PLAY**. These are the model's own flags; no new thresholds are invented here.

| Step | When (from the pick fields) | Number | Chip | Bar |
|---|---|---|---|---|
| **Strong over** | `direction OVER` and `play === true` | `--over`, weight 700 | solid: `--over-soft` fill, `--over-line` border, ↑ | filled `--over` |
| **Lean over** | `direction OVER`, not a PLAY | `--over` | outline only: `--over-line` border, ↑ | `--over` at 50% opacity |
| **Neutral** | no direction, or the edge rounds to 0.0 | `--text-2` | `--surface-2`, no arrow | `--text-3` tick only |
| **Lean under** | `direction UNDER`, not a PLAY | `--under` | outline only: `--under-line` border, ↓ | `--under` at 50% opacity |
| **Strong under** | `direction UNDER` and `play === true` | `--under`, weight 700 | solid: `--under-soft` fill, `--under-line` border, ↓ | filled `--under` |

### Confidence levels (chance to win, `confVersion 3`)

These use the same bands as `/api/clv` `byConfidenceBandV3`. The meter is one hue that gets stronger, and always shows the number and the level word next to it.

| Level | Chance | Fill | Word |
|---|---|---|---|
| Low | under 50% | `--conf-low` | Low |
| Fair | 50–54% | `--conf-fair` | Fair |
| Good | 55–59% | `--conf-good` | Good |
| High | 60%+ | `--conf-high` | High |

An older pick (`confVersion 2`) shows its score as a plain number under the label "Confidence" (**"74.3"**): no %, no level word, and a `--conf-fair` fill. It is never shown as a chance.

### Contrast (WCAG AA), both themes

Generated by `node design/contrast.js --md`: all 102 pairings pass. Text needs 4.5:1; meter fills, edge bars, the focus ring and the selected underline need 3:1.

| Foreground | Background | Needs | Live | Navy | Used for |
|---|---|---|---|---|---|
| `--text` | `--bg` | 4.5:1 | 16.77 | 15.82 | text |
| `--text-2` | `--bg` | 4.5:1 | 11.41 | 10.74 | text |
| `--text` | `--surface-1` | 4.5:1 | 15.99 | 14.66 | text |
| `--text-2` | `--surface-1` | 4.5:1 | 10.87 | 9.95 | text |
| `--text` | `--surface-2` | 4.5:1 | 15.02 | 13.20 | text |
| `--text-2` | `--surface-2` | 4.5:1 | 10.21 | 8.96 | text |
| `--text` | `--surface-3` | 4.5:1 | 13.76 | 11.56 | text |
| `--text-2` | `--surface-3` | 4.5:1 | 9.36 | 7.85 | text |
| `--text-3` | `--bg` | 4.5:1 | 7.09 | 7.15 | tertiary text (never on surface-3) |
| `--text-3` | `--surface-1` | 4.5:1 | 6.76 | 6.63 | tertiary text (never on surface-3) |
| `--text-3` | `--surface-2` | 4.5:1 | 6.35 | 5.97 | tertiary text (never on surface-3) |
| `--accent` | `--bg` | 4.5:1 | 7.67 | 9.64 | accent as text |
| `--accent` | `--surface-1` | 4.5:1 | 7.31 | 8.93 | accent as text |
| `--accent` | `--surface-2` | 4.5:1 | 6.86 | 8.04 | accent as text |
| `--text` | `--accent-soft` | 4.5:1 | 13.50 | 13.05 | primary text on accent-soft |
| `--over` | `--bg` | 4.5:1 | 9.06 | 8.57 | over as text |
| `--over` | `--surface-1` | 4.5:1 | 8.63 | 7.94 | over as text |
| `--over` | `--surface-2` | 4.5:1 | 8.11 | 7.15 | over as text |
| `--over` | `--over-soft` | 4.5:1 | 7.79 | 7.20 | over text on its soft fill (chips, badges) |
| `--text` | `--over-soft` | 4.5:1 | 14.43 | 13.30 | primary text on over-soft |
| `--under` | `--bg` | 4.5:1 | 9.36 | 8.86 | under as text |
| `--under` | `--surface-1` | 4.5:1 | 8.92 | 8.20 | under as text |
| `--under` | `--surface-2` | 4.5:1 | 8.38 | 7.39 | under as text |
| `--under` | `--under-soft` | 4.5:1 | 8.35 | 7.82 | under text on its soft fill (chips, badges) |
| `--text` | `--under-soft` | 4.5:1 | 14.97 | 13.97 | primary text on under-soft |
| `--pos` | `--bg` | 4.5:1 | 7.67 | 9.81 | pos as text |
| `--pos` | `--surface-1` | 4.5:1 | 7.31 | 9.08 | pos as text |
| `--pos` | `--surface-2` | 4.5:1 | 6.86 | 8.18 | pos as text |
| `--pos` | `--pos-soft` | 4.5:1 | 6.17 | 8.00 | pos text on its soft fill (chips, badges) |
| `--text` | `--pos-soft` | 4.5:1 | 13.50 | 12.91 | primary text on pos-soft |
| `--neg` | `--bg` | 4.5:1 | 7.13 | 7.37 | neg as text |
| `--neg` | `--surface-1` | 4.5:1 | 6.80 | 6.82 | neg as text |
| `--neg` | `--surface-2` | 4.5:1 | 6.38 | 6.15 | neg as text |
| `--neg` | `--neg-soft` | 4.5:1 | 6.26 | 6.62 | neg text on its soft fill (chips, badges) |
| `--text` | `--neg-soft` | 4.5:1 | 14.73 | 14.23 | primary text on neg-soft |
| `--warn` | `--bg` | 4.5:1 | 10.73 | 9.38 | warn as text |
| `--warn` | `--surface-1` | 4.5:1 | 10.22 | 8.69 | warn as text |
| `--warn` | `--surface-2` | 4.5:1 | 9.60 | 7.83 | warn as text |
| `--warn` | `--warn-soft` | 4.5:1 | 8.86 | 8.00 | warn text on its soft fill (chips, badges) |
| `--text` | `--warn-soft` | 4.5:1 | 13.86 | 13.48 | primary text on warn-soft |
| `--accent` | `--accent-soft` | 4.5:1 | 6.17 | 7.95 | accent text on accent-soft (PLAY badge) |
| `--text-on-accent` | `--accent` | 4.5:1 | 7.30 | 9.43 | primary button label |
| `--conf-low` | `--surface-3` | 3:1 | 3.22 | 3.31 | meter fill on its track |
| `--conf-fair` | `--surface-3` | 3:1 | 6.49 | 6.30 | meter fill on its track |
| `--conf-good` | `--surface-3` | 3:1 | 4.67 | 4.66 | meter fill on its track |
| `--conf-high` | `--surface-3` | 3:1 | 6.29 | 7.04 | meter fill on its track |
| `--over` | `--surface-3` | 3:1 | 7.43 | 6.26 | edge bar on its track |
| `--under` | `--surface-3` | 3:1 | 7.68 | 6.47 | edge bar on its track |
| `--focus` | `--bg` | 3:1 | 16.77 | 11.83 | focus ring |
| `--focus` | `--surface-1` | 3:1 | 15.99 | 10.96 | focus ring on a card |
| `--accent` | `--bg` | 3:1 | 7.67 | 9.64 | selected tab underline |

**Rules that keep it passing:**
- No text below `--text-3`.
- No text on `--surface-3`, except `--text` and `--text-2`.
- Coloured text only on `--bg`, `--surface-1`, `--surface-2` or its own `-soft` fill.
- A new pairing goes into `contrast.js` first.

---

## 2. Type

| Token | Mobile | ≥ 900 px | Family | Use |
|---|---|---|---|---|
| `--fs-hero` | 36 | 44 | num | line and projection on the pick card |
| `--fs-h1` | 32 | 40 | display | page title ("TODAY") |
| `--fs-h2` | 24 | 28 | display | section title ("TOP PICKS") |
| `--fs-h3` | 18 | 18 | body 600 | player name, card title |
| `--fs-num-l` | 22 | 24 | num | line → projection in rows and Top 3 |
| `--fs-num-m` | 17 | 17 | num | tile values: chance, EV, price |
| `--fs-body` | 15 | 15 | body | paragraphs, narrative |
| `--fs-small` | 13 | 13 | body | meta: matchup, book, time |
| `--fs-label` | 12 | 12 | label, uppercase, `+0.08em` | short labels only (≤ 3 words): LINE, PROJ, EDGE |

**Rules (audit #6):**
- **12 px is the floor.** There are no half-pixel sizes; the 35 sizes today collapse to these 9.
- **Numbers always use `--font-num` with `font-variant-numeric: tabular-nums`**, so columns line up.
- **Uppercase is only for labels of three words or fewer, and for display titles.** Sentences are never uppercase; Analyze's ALL-CAPS empty-state paragraph becomes body text.
- **Line height:** `--lh-tight` for display and hero numbers, `--lh-snug` for names and titles, `--lh-body` for text.

### Number format (audit #4). One format per quantity, everywhere.

| Quantity | Format | Examples |
|---|---|---|
| Line, projection | one decimal, always | `24.5`, `27.0`, `3.0` |
| Edge | signed, one decimal, true minus | `+3.4`, `−0.7`, `0.0` |
| Chance (v3) | percent, one decimal | `61.4%` |
| Old score (v2) | one decimal, no %, under the label "Confidence" | `74.3` |
| EV | signed percent, one decimal, true minus | `+4.1%`, `−3.4%` |
| Price | American, signed, true minus | `−110`, `+106` |
| Record | wins–losses, then the rate | `41–29 · 58.6%` |

The true minus `−` (U+2212) is used for every negative number. A hyphen is never a minus.

**Why chance keeps one decimal (changed in Phase 3).** The page never shows two confidences that tie: when two round to the same value, the lower-ranked one is nudged down by 0.1 (`uniqueConfs` in `public/index.html`). Whole percents would bring the ties back, and avoiding them would mean nudging by a full point, which misstates the number. So chance is a percent with one decimal everywhere, on the pick card, the Top 3 cards and the Board.

---

## 3. Space, radii, elevation, icons

- **Spacing:** a 4-pt grid: `--sp-1` 4 · `--sp-2` 8 · `--sp-3` 12 · `--sp-4` 16 · `--sp-5` 20 · `--sp-6` 24 · `--sp-8` 32 · `--sp-10` 40 · `--sp-12` 48.
  - Card padding: `--sp-4` on mobile, `--sp-5` on desktop.
  - Gap between cards: `--sp-3` on mobile, `--sp-4` on desktop.
  - Section gap: `--sp-8`.
- **Radii:** `--r-sm` 8 (buttons, inputs, tiles) · `--r-md` 12 (rows, panels, menus) · `--r-lg` 16 (cards) · `--r-pill` (chips, badges, meters). These four replace the 16 radii in use today.
- **Elevation:**
  - Cards are `--surface-1` with a 1 px `--border` and `--shadow-card`. Menus and popovers use `--shadow-pop`.
  - Nothing else casts a shadow.
  - **No card inside a card.** A pick card opened under a row replaces the row's surface instead of nesting another border inside it (audit #7).
- **Icons:**
  - Line icons with a 1.75 px stroke, round caps and joins, on a 20 px box (16 px in chips), in `currentColor`.
  - Direction is always the arrow glyph ↑/↓ next to the word.
  - No emoji in the interface. The ✨ on "Analyze prop" and the 📈 in "Data feed status" go.
- **Focus (audit #10):**
  - One ring for every control: `box-shadow: var(--ring)` on `:focus-visible`. That is a 2 px gap in `--bg`, then 2 px of `--focus` (3:1 or better on every surface).
  - No `outline: none` without this ring in its place.
- **Touch:** every control is at least `--tap` (44 px) on touch screens. A visually small button gets an invisible hit area.
- **Motion:** 120–180 ms on colour and opacity only. Nothing moves when `prefers-reduced-motion` is set.

---

## 4. Components

Every component has the same six states. Hover only applies to pointer devices (`@media (hover: hover)`).

| State | Pattern used by every component |
|---|---|
| **Default** | as specified below |
| **Hover** | the surface goes up one step (`--surface-1` → `--surface-2`), and the border goes to `--border-strong` |
| **Selected** | a 2 px `--accent` border, or an `--accent` underline for tabs, plus `aria-pressed`/`aria-selected` |
| **Loading** | a skeleton of the same size in `--surface-3`, pulsing 1.6 s (static under reduced motion), plus a visible line of text saying what is loading ("Pricing tonight's props…"). Never blank boxes on their own (audit #5). |
| **Empty** | one sentence of body text in `--text-2`, centred in the component's own frame, saying what would appear and when ("No NBA lines posted yet for today. Books usually post by late morning ET.") |
| **Error** | `--neg-soft` fill, `--neg-line` border, a title in `--text`, the cause in `--text-2`, and the source if known ("Source: ESPN"). **Try again** only when the error is retryable. |

### 4.1 Pick card: the hero (audit #1)

**Order, top to bottom:**
1. **Header:** avatar (40 px), player name (`--fs-h3`), and under it the matchup, time and stat in `--fs-small` `--text-2`. On the right, the **PLAY** badge (`--accent-soft` fill, `--accent` text) or nothing. LEAN is not a badge, because the absence of PLAY already says it.
2. **The numbers:**
   - **LINE** and **PROJ** side by side at `--fs-hero`, with a `→` between them in `--text-3`.
   - The **edge chip** sits to the right (desktop) or below (mobile), in the five-step colours.
   - This is the largest text on the card; nothing else comes near it.
3. **Edge bar:**
   - A thin track with the line as a tick and the projection as a dot.
   - The gap between them is filled in the edge colour.
   - Labels under the ends.
4. **Confidence row:**
   - "Chance to win" (label) · the meter · "61.4%" (`--fs-num-m`) · the level word.
   - Then **EV +4.1%** (`--pos`/`--neg`) and the price with the book ("−110 FanDuel") in `--text-2`.
5. **Factor chips:**
   - "For" chips first, then "Against". At most 3 of each are shown, with "+2 more" after.
   - Sentence-case labels in plain words (§4.5).
6. **Risk badges:** high first (§4.6).
7. **"Why this pick"**, collapsed: a disclosure row with a chevron. The narrative inside is `--fs-body` in `--text-2`, and is never above the numbers.

**Layout:**
- **390 px:** one column, in the order above.
- **≥ 900 px:** two columns. The left one holds sections 2–4 (numbers, bar, confidence). The right one holds sections 5–6 (chips, risks). The header and "Why this pick" span both columns.

**States:**
- **Hover:** the card surface rises one step, when the card is a link.
- **Selected:** the card is in your Prop List. This shows as an `--accent` border, and the add button reads "✓ In list".
- **Loading:** a skeleton of the header, the two hero numbers and the meter.
- **Empty (no projection):** "No projection for this line yet." The numbers row shows the line only.
- **Error:** the error pattern, inside the card frame.

### 4.2 Top 3 card

This is a compact pick card. It has the same order, without the bar, chips or narrative.
- Header: the rank "#1" (`--fs-h2`, `--text-3`), avatar, name, matchup.
- The call pill (direction colours, ↑/↓ OVER 24.5 PTS) and the PLAY badge.
- **Line → Proj** at `--fs-num-l`, with the edge chip.
- The chance meter (full width), "61.4% · Good", and EV.
- "Why" (text button) opens the full pick card in place.

**Layout:**
- **390 px:** one card per row, full width.
- **≥ 900 px:** three columns of equal height.

**States:**
- **Loading:** three skeleton cards under the text "Ranking tonight's picks…".
- **Empty:** "No NBA lines posted yet for today."
- **Error:** the error pattern in place of the three cards.

### 4.3 Confidence meter

- An 8 px track in `--surface-3` with a pill radius, filled to the chance in the level colour.
- To its right: the number (`--fs-num-m`) and the level word (`--fs-label`).
- The track is a `role="meter"` with `aria-valuenow`, and its label reads "Chance to win, 61.4 percent, good".
- An old score shows its number ("74.3") with no % and a `--conf-fair` fill.

### 4.4 Edge indicator

- **Chip:** an arrow plus the signed edge ("↑ +3.4"), in the five-step style.
- **Bar:** as in §4.1.
- **Row version:** the chip only, at 22 px height.
- The colour always follows §1's edge scale. Neutral has no arrow.

### 4.5 Factor chips

- 28 px tall, pill radius, `--fs-small`, with a 16 px icon: ✓ for, ✕ against.
- **For the call:** an `--accent-soft` fill with `--text`. The chip is about the pick being supported, not about the side.
- **Against the call:** a `--surface-2` fill with an `--border-strong` border, in `--text-2`.
- **"Strong" weight:** a filled dot before the label. The words "· strong" are dropped.
- **Labels are written for people:**
  - Driver ids are mapped to plain words with a unit. "game context (total/spread/rest) −0.2" becomes "Game script −0.2 proj".
  - The mapping is a front-end label table keyed by `factor.id`, so the model output is unchanged.
- **Hover:** `--border-strong`, with a tooltip giving the source ("signal" or "driver").
- **Selected:** not applicable.
- **Empty:** "No strong factors either way."

### 4.6 Risk flag badges

- 26 px tall, `--r-sm` radius, with an icon and the severity word:
  - **High:** `--neg-soft` fill, `--neg-line` border, with a "!" icon and HIGH in `--neg`.
  - **Medium:** `--warn-soft` fill, `--warn-line` border, MEDIUM in `--warn`.
  - **Low:** `--surface-2` fill, LOW in `--text-3`.
- The label itself is always `--text`.
- Sorted high to low. At most 3, with "+N more".

### 4.7 Buttons

| Variant | Default | Hover | Pressed / selected | Disabled | Loading |
|---|---|---|---|---|---|
| **Primary** | `--accent` fill, `--text-on-accent`, weight 700 | 8% lighter | `--accent-line` inset | 40% opacity, `not-allowed` | spinner plus the verb in the -ing form ("Analyzing…") |
| **Secondary** | `--surface-2`, `--border-strong` border, `--text` | `--surface-3` | `--accent` border | 40% opacity | spinner |
| **Ghost / text** | transparent, `--text-2` | `--text`, underline | `--text` | 40% opacity | – |
| **Icon** (+, ✕, ⟳) | 36 px visual (44 px hit area), `--surface-2` | `--surface-3` | "✓" with an `--accent` border when the item is in the list | – | spinner |

- **Shape:** `--r-sm` radius.
- **Label:** `--font-label`, 13 px, uppercase, `+0.06em`.
- **Height:** 44 px on touch screens, 36 px on desktop.
- **Error:** a failed action puts the error pattern inline next to the button, never in a toast alone.

### 4.8 Tabs

- **Main tabs (Board / Analyze / Track):**
  - Text plus icon, `--font-label` 15 px uppercase.
  - Default `--text-2`; hover `--text`.
  - Selected: `--text`, with a 2 px `--accent` underline.
  - One header layout on every tab (audit #10).
- **Sub-tabs (Props / Games, NBA / WNBA):** the same style at 14 px.
- **Loading:** the tab stays clickable, and the panel shows its own loading state.

### 4.9 Filters

- **Segmented control** (League, Side, Model/Blend):
  - A `--surface-2` track with `--r-sm` radius.
  - The selected segment is `--surface-1` with `--text` and a 1 px `--border-strong`. Unselected segments are `--text-2`.
  - A disabled segment shows its reason underneath, in `--fs-small`.
- **Chips** (stat: All / PTS / REB / AST, minimum chance): pills, 32 px.
  - Selected: `--accent-soft` fill with an `--accent-line` border.
- **Mobile (audit #3):**
  - One sticky row, 52 px: the stat chips, plus a **Filters** button that opens a sheet for side, minimum chance, sort and search.
  - The active filter count shows on the button ("Filters · 2").
- **Desktop:** everything inline in one row.
- **Empty result:** "No props match these filters." plus a **Clear filters** text button.

### 4.10 Board props list (audit #3)

**390 px:** a card per prop, two lines and a trailing action column.
- **Line 1:** avatar 32 · **full name**, wrapping to two lines if needed and never truncated · the edge chip on the right.
- **Line 2:** stat label · **Line → Proj** at `--fs-num-l` · the chance meter (60 px) with "61.4%" · "EV +4.1%".
- **Trailing column:** **+** (add) and **⌄** (opens the pick card in place), each with a 44 px hit area.
- The price and book move into the opened card. The PLAY badge becomes a 4 px `--accent` bar on the row's left edge, so it doesn't take space from the name.

**≥ 900 px:** a table with sticky column headers:

| Player | Stat | Line → Proj | Edge | Chance | Best price | EV | |
|---|---|---|---|---|---|---|---|

- Numbers are right-aligned and tabular.
- The PLAY bar on the left edge.
- Actions are in the last column.

**Selected (in Prop List):** the **+** turns into "✓" with an `--accent` border.

### 4.11 Prop List (Track)

- A row per saved prop: player, call pill, line → proj, chance, the result when graded (WIN/LOSS in `--pos`/`--neg`, PENDING in `--text-3`), and a remove button.
- Grouped by date, newest first. A summary header shows "41–29 · 58.6% · +6.2 u".
- **Empty (signed in):** "Your list is empty. Tap + on any prop to save it."
- **Signed out:** one panel only, "Sign in to keep a list". The auto-graded note is not shown to signed-out visitors (audit #5).
- **Loading:** a skeleton of 3 rows. **Error:** the error pattern.

### 4.12 Page states (audit #5)

- The "No live sportsbook lines" banner shows only when the finished scan found no lines. While a scan is running, the banner reads "Pricing tonight's props… 78 so far".
- A status chip is never green ("Data synced") while any section on the page is still loading.

### 4.13 Footer

Always visible, `--fs-small`, `--text-2`, with links in `--text` and underlined. The text: "WIN AI is analytics, not betting advice. Must be 21+. If gambling is a problem, call **1-800-GAMBLER**." The full stop sits right after the number, with no stray space.

---

## 5. What Phase 3 changes, and what it does not

- **Changes (front end only):**
  - `public/index.html` styles and markup.
  - `public/pickcard.js` markup and classes.
  - The factor label table.
  - Front-end conditions for the banner and states.
  - `tokens.css` goes in as the page's variables.
  - The old variable names (`--gold`, `--muted`, …) are mapped to the new tokens first, so nothing breaks mid-way, then removed screen by screen.
- **Does not change:** the projection, edge, confidence and PLAY logic; API routes; feeds; anything under `lib/` or `server.js`; the WNBA data or behaviour. WNBA screens take the same tokens and are checked in Phase 4.

# WeatherTeam6: Design System

Version: v1 · Date: 2026-06-11 · Client-agnostic.

> **The visual and interaction design is open** (owner, 2026-10-01: *"I am not hard set on
> anything design wise"*). Colours, layout, spacing, type, motion and press feedback below
> are the current design, not settled decisions. Propose changes, show them as variants, and
> talk them through with the owner, rather than treating any of it as fixed. Two things here
> are not taste, and stay unless the owner says otherwise: the **copy rules**, which keep a
> reading from claiming more than the data supports, and the **contrast floors**, which keep
> text readable.
>
> **What this is.** The visual and copy contract every screen obeys. It was extracted on
> 2026-09-23 from `weatherteam6-ui-handoff-v1.md`, a 682-line handoff for the React Native
> app: that app was deleted, its twelve per-screen phases (7b through 12) went with it, and
> only this part was ever in force for the web client. The original is recoverable from the
> `archive/2026-09-23-pre-cleanup` tag.
>
> The client's own spec is `docs/handoffs/miniapp-design-v1.md`, which describes what is
> built. **Where it and this document disagree, it wins** — but it *extends* this rather
> than replacing it, so everything below still applies unless that spec says otherwise.

## Token source

All visual values come from `packages/design/src/tokens.ts`. **Never hardcode a colour, font
size, spacing value, or border radius anywhere in the codebase.**

In the web client this is not a direct import for every token: `colors`, `spacing`
and `radius` come straight from `@weatherteam6/design/tokens`, while `type`,
`shadow` and `layout` are React Native shaped and must come through
`apps/miniapp/src/theme/tokens.css.ts`. The adapter **derives** every value from an import
and never restates a literal. See the `miniapp-patterns` skill.

## Contrast floors (readability)

- **The floor is a measured ratio: 4.5:1 for text under 24 px (18.5 px bold), on the surface
  it is drawn on** (WCAG 1.4.3). An opacity gives a different ratio on every surface:
  `txt5` (38%) measured 2.76–3.70:1 on the Rock tab, now Crag (#648). `apps/miniapp/src/theme/contrast.test.ts`
  checks every `colorsV2` text colour on every surface, and `fieldLine`, the border of every
  form field, at the 3:1 a control's edge needs (WCAG 1.4.11); a new text or surface token
  goes in its lists. The opacity minimums below are the older form of this rule and still hold.
- Labels (`txt4`): min opacity 0.50
- Body copy (`txt3`): min opacity 0.62
- Stat values (`txt2`): min opacity 0.82
- Lime (`good`) is reserved for numbers, accents, primary actions — never for body copy on a dark background.
  Since 2026-11-23 (#644, owner's pick) the chrome is off lime too: Feedback is muted text and
  the list's Add is a raised pill, so lime on the Conditions screen means a score
- **Clearing the floor is not the same as being easy to read** (owner, 2026-12-24: captions
  "too dim"). `txtMuted` at 12/400 measures 10.99:1 on `bg` and still read dim, because the
  strokes are thin. A caption or axis label on a crag's Today tab, the list's axis and
  "Warnings not checked recently" use `typeV2.caption` (13/500 in `txt2`, 13.77:1)
- **A crag's Today tab has five type sizes** (same date; it had fourteen): 72 the score,
  30 `todayFigure`, 20 `sect` and `todayInlineScore`, 16 `todayText` and `todayValue`, 13
  `caption`. The row above it and the footer below it are the crag screen's, not the tab's, and a failed load is the shared `InlineError`
- **`brandInk` text is something to tap.** A reading or a forecast in it reads as a link
  (same date: Why it is N's "Eases" line was drawn in it)
- **The smallest text is 12 px** (#644): every `typeV2` token, the bottom bar and axis ticks
  included. A chart that scales with the screen sizes its SVG labels through `useLabelUnits`,
  given its viewBox width, so they draw at 12 px at any width; `check:ui` measures every
  screen's text as drawn, and the chart screens again at 360 px (`narrowText`).
- **The smallest tap target is 24 px** (WCAG 2.5.8), 44 px for a control on its own line;
  `check:ui` measures every screen. Headings are sentence case; no `typeV2` token is tracked caps
- On lime fills: text colour must be `colors.onGood` (`#0d1117`)

The conditions colours are **semantic, not decorative**: `good` lime, `fair` amber and
`poor` red carry meaning, and they are not available for data marks. A data ramp is a
named scale in `packages/design`.

## Layout constants

- Horizontal screen gutter: `spacing.screenH` (16px), where hairlines, fields and filled
  tiles start. **Text has one edge, 2px further in** (`spacing.textInset`; `TEXT_EDGE` = 18px
  in `theme/styles.ts`), as in #644 variant C: headers pad to it, `sectionV2` insets to it,
  and a line of text outside a section takes `textInset` (2026-11-24, after a measured
  sweep found text at 16, 18, 20 and 22px on one screen).
- Top safe area: `spacing.topSafe` (48px) on native; the web app uses `spacing.topWeb` (16px) on top of `env(safe-area-inset-top)`, which already clears the status bar (owner, 2026-09-29: 48 read as too much cushion)
- Card padding: `spacing.cardPad` (14px)
- Bottom inset: `spacing.bottomInset` (24px)

Mockups draw a phone frame **390 px** wide (CLAUDE.md § Rules); the owner's phone is about
480 × 1000, which `check:ui` uses.

## Copy rules (honesty, not taste)

- **No climbing opinions** — no "go / don't go", no "send conditions"
- **No p10/p50/p90 jargon** — plain language only ("models broadly agree", "firms up inside a week")
- Charts fill the full time axis with no gaps
- **Score is a derived signal** — it headlines only beside the hour it is (owner, 2026-10-19; `.claude/rules/readings.md`)
- **Always quote data sources by name** (NWS, HRRR/ensemble, OpenBeta) — and derive the name from the response, never write it down
- **Imperial units throughout**: °F, mph, in, ft, mi. The API returns metric; the formatters in `packages/types` convert

Two rules the client added that belong here now:

- **A reading is a label and a value, never a sentence.** `Dryness: Dry`,
  `Score: 100`. (No `Friction` word since 2026-10-05; its causes are in Why it is N.) A fluent sentence claims a confidence an estimate has not earned.
- **Write like a weather app** (owner, 2026-10-02). Standard weather words over coined
  labels ("Last rain", not "Last real rain"; "Range", not "8 in 10 runs"; "Why it is 58",
  not "Held back by"). A caveat is said **once**, on How the score works,
  not repeated on every card ("estimated, not measured", "not a gauge").
  A rule is defined once, where it is explained, never re-explained inline ("each hour under
  0.02 in, so they don't count"). Error and empty states are one short sentence, no em-dash
  aside. The rock guide is exempt: its prose was reviewed rock by rock.
- **The words come from the readings, never from the number.** A ladder mapping a score to a
  phrase can only be as right as the score, which is how 104 °F came to read *"Dry, settled"*.

## Mockup reference

Every mockup is a standalone `.html` file in `docs/handoffs/design-mockups/` (CLAUDE.md §
Rules, owner 2026-11-23). `field-guide-direction.html` is a direction proposal for #637, not
the current look. `look-variants-644.html` holds the #644 variants; the owner picked C, "Open list", and
the model dots (U1) on 2026-11-23, and C was carried to every screen on 2026-11-24
(`sectionV2` and `surfaceV2` in `theme/styles.ts`).

`background-variants.html` holds the background options; the owner picked G, tonal steps
on a flat `#121416`, on 2026-11-24 (`colorsV2` in `packages/design`).

`docs/handoffs/design-mockups/combined.html` — the WT6 UI Fix mockup (owner, 2026-12-06), the
layout behind the list, Overview, Daily, Precip and Crag tabs. `miniapp-design-v1.md` says where
each screen has moved since.

`docs/handoffs/design-mockups/weatherteam6-hybrid.html` — the layout before it (owner,
2026-10-19), still the reference for what `combined.html` does not draw; its glass
cards, tracked caps, sub-12 px labels and lime Feedback pill are
superseded by variant C in `look-variants-644.html`, as is every mockup drawn before
2026-11-23. Open them directly in a browser; `miniapp-hybrid-transition-v1.md` says what it
covers and where the app departs from it. **Open the mockup itself, not a prose summary of
it** — one phase was built twice for reading a description instead of opening the file.

The June prototype this section used to name was deleted on 2026-11-03 (it is in git). One
rule from repairing it still stands: **do not reintroduce per-hour AI analysis** such as a
*"Go"* / *"No-go"* verdict per hour. It breaks the no-opinions rule, and it needs its own
copy review if it returns.

## Not built yet

- A light theme. There is no light token set and every contrast floor above assumes near-white on dark — open to discussion like the rest
- ~~Bottom navigation~~ — built 2026-09-30 (`miniapp-design-v1.md` §2). `/add` is still not a tab

## CSS and motion

**Allowed** (owner decision 2026-10-01, reversing the earlier ban: *"if it works it
works"*). Stylesheets, classes, `:hover`, transitions, keyframes, media and container
queries may be used wherever they make a screen better; inline styles are no longer the
only tool. What still holds:

- **Values come from the tokens.** A stylesheet reads them through the `--wt6-*` custom
  properties `cssVars.ts` emits, never a restated literal — the token rule above applies to
  CSS exactly as to inline styles.
- **Every animation honours `prefers-reduced-motion`**: it settles at once rather than
  moving.
- **The contrast floors still bind.** A fade or state may not leave text below them at
  rest — which is why remembered figures are not dimmed, and the header's "updated … ·
  refreshing" carries their age instead.
- **Durations and curves are the `motion` tokens** (`packages/design`), and
  `globals.css` settles every transition at once under `prefers-reduced-motion`.
- Motion answers something: a person's action, or data arriving. The behaviours shipped
  (owner picks, 2026-10-01) — the bottom bar's chosen glyph filling and landing on
  Construct's `tab-bar` spring (2026-12-10, which replaced the sliding pill); the press,
  which dims at once so a tap shows before a slow screen arrives and shrinks to 97% over
  160 ms; the location tabs' underline and the Hourly day strip's underline sliding to the
  choice; a score that a new run changes rolling to its new
  value with "was 64" beside it; pull-to-refresh on the list and a location's forecast tabs, which says how fresh the
  scores are; the smooth scroll-to-top on the lit tab; `FadeIn` on a card's late weather —
  are the current motion, not exceptions and not fixed. Any of them can be proposed
  differently.
- **Every figure uses tabular digits** (`globals.css`), so a figure that updates does not
  shift what sits beside it. Tabular digits keep a digit's width, not a value's: "9 AM" to
  "12 PM", "61" to "100" or "Dry" to "Drying" still pushes its neighbours sideways (layout
  shift). **A value that changes in place under the reader's finger, or on a timer, holds
  its widest width through `Steady`** (`components/Steady.tsx`, `WIDEST`): the Today
  bar's readout, every chart read chip, the list card's day score, the radar loop's time.
  Numbers align to the end, words and times to the start.
- **Nothing above a glass pane may be a backdrop root** (#694). In Chromium an ancestor
  with a `view-transition-name`, an opacity below 1, a filter, a mask, a clip-path, a
  `will-change` of one of those, or an animation still holding opacity confines the pane's
  blur to that ancestor, so the page behind reads sharp through the fill. Put such
  properties on the pane itself (a crag's bar carries its own `view-transition-name` and rise),
  and fill entrance animations `backwards`, never `both` or `forwards`.

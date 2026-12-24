# WeatherTeam6 Web App — Design Spec
Version: v1, rewritten 2026-11-04 as the app stands
Status: **The current design, open to change** — build to it, and propose changes to the owner as options (owner, 2026-10-01: *"I am not hard set on anything design wise"*). The copy and attribution rules are honesty rules, not taste (`design-system-v1.md`).
Extends `docs/handoffs/design-system-v1.md`, which it does not replace.

## Purpose

The screen spec for `apps/miniapp`: theming, navigation, what each screen holds, units,
states, copy and non-goals. If a decision is not written here or in the documents §11
lists, it is not settled — settle it with the owner rather than improvising in code.

This file says what the app is now. The history of how each screen got here is in git and
in `.claude/docs/session-archive.md`; grep there for the reasoning behind one decision.

**Who wins where:**

- **Look and layout:** `miniapp-hybrid-transition-v1.md` and its mockup
  (`docs/handoffs/design-mockups/weatherteam6-hybrid.html`) win for the items they list,
  except where a section below cites the later WT6 UI Fix mockup
  (`docs/handoffs/design-mockups/combined.html`, owner, 2026-12-06).
- **What a reading may say:** `.claude/rules/readings.md`. This file points there rather
  than restating it.
- **Each screen's layout:** the header comment of the component named for it. Read it
  before changing the screen.

---

## 0. Tokens on the web

### 0a. `packages/design` is shaped for React Native

The token file was written for the deleted Expo app (`Target: React Native`). Only part of
it can be used on the web as it is.

| Export | On the web | Why |
| --- | --- | --- |
| `colors`, `colorsV2`, `spacing`, `radius`, `bottomNav` | Directly | Plain strings and numbers |
| `fonts` | Through `src/theme/fonts.ts` | `'BarlowCondensed'` is an `expo-font` name; the CSS family is `"Barlow Condensed"`. The raw value matches nothing and falls back to the system font without an error |
| `type` | Through `src/theme/tokens.css.ts` | Unitless `fontSize`, string `fontWeight`, `letterSpacing` in points |
| `shadow` | Through `src/theme/tokens.css.ts` | RN shadow props have no CSS meaning; re-expressed as `box-shadow` |
| `layout` | Through `src/theme/tokens.css.ts` | `flex: 1`, `paddingHorizontal` are RN-only |
| `components` | Per entry, with `boxStyle` | An entry may mix text and box properties |

**The adapter derives and never restates a literal.** Deriving is not redefining, which is
what keeps it inside the token-source rule. `src/theme/cssVars.ts` renders the tokens as a
`:root` block, served through `virtual:wt6-tokens.css` so it lands in the bundled
stylesheet. The rule a component has to keep is in `apps/miniapp/README.md` § The token
rule.

---

## 1. Theming

**The WeatherTeam6 dark palette, fixed, for all content.**

`packages/design` has no light token set, and every contrast rule is a minimum opacity of
a near-white on dark. A light theme means authoring a light set in `packages/design` and
rewriting the contrast rules with it; reopen this only then.

- **The content surface is always dark.** `prefers-color-scheme` is not read.
- **The browser chrome** follows `<meta name="theme-color">`, generated from the tokens by
  `src/theme/webManifest.ts`, never a literal hex.
- **The conditions colours are semantic.** The score rungs (`SCORE_BANDS`) and the
  `good`/`fair`/`poor` hues carry meaning and are never used for a data mark; a chart that
  needs a colour takes a data hue (`sun`, the precipitation steps, the grade scale).
- **Geometry comes from the platform:** `100dvh`, and `env(safe-area-inset-*)` with a
  `0px` fallback on every reference (a bare `env()` that resolves to nothing drops the
  whole declaration). `index.html` keeps `viewport-fit=cover`, without which every inset
  is 0 on a notched phone.

---

## 2. Navigation

**Client-side routes, an in-app back control, and a bottom bar that a crag's tabs take over.** The
route list is `App.tsx`; `vercel.json` rewrites every path to `index.html`.

```
/login, /join          sign in; redeem an invite (outside the gate)
/                      the Conditions list
/location/:id          a location's tabs; /edit, /wall/:wallKey (?day=)
/add                   search and save a location (§12); ?lat=&lon= opens the form on a map point
/feedback              app feedback and forecast checks
/map                   saved locations as score pins on a relief map; hold to add a spot
/trips                 the list, /trips/new, /trips/:tripId, its /edit and /crag/:locationId (§13)
/profile               settings, everyone's feedback, invites, How the score works, Sign out
```

- **Map pins give way like the basemap's labels** (owner, 2026-12-17, #309). Every place keeps
  its dot. Where a pin's name and score would overlap another chip or dot, it shows its score
  alone, then its dot alone, and the name returns as the map zooms in. The higher score keeps
  its name first (`lib/pinLabels.ts`). The pin's button reads its name and score aloud at every level.
- **A layer whose pictures fail says so** (WEB-05, 2026-12-22): "Radar didn’t load", or "Radar: part missing",
  takes the place of the frame’s time, and the colour key goes with an empty layer. A blank map read as no rain.
- **Everything but `/login` and `/join` is inside `RequireAuth`.** It redirects on the
  token being gone, never on a status it saw; `api.ts` is the one place a 401 clears it,
  and only while the token refused is still the one signed in.
- **Back is per route** (`src/lib/backTarget.ts`, a pure function overloaded per route, so
  a new action is a type error rather than a control that does nothing). A blanket "go to
  `/`" is wrong: the save form and browse steps are state inside `/add`, not navigations.

  | Route | Back goes to |
  | --- | --- |
  | `/` | no control |
  | `/location/:id`, any tab, its walls and routes | `/`, or `/map` when a pin opened it. A wall or route's crumb steps up a level |
  | `/location/:id/edit` | the location |
  | `/add` search | `/`, or the trip form it was opened from |
  | `/add` save form | the search or browse level it was picked from, **intact** — the form is a step inside `/add` |
  | `/add` save form from a map long-press | `/map` |
  | `/add` browsing a state | one level up; the state list returns to the search |
  | `/feedback` | the trip it was opened from, else the location, else `/` |
  | `/trips/new`, `/trips/:tripId` | `/trips` |
  | `/trips/:tripId/edit`, `/trips/:tripId/crag/:locationId` | the trip |

  A swipe in from the left edge is back too (`lib/edgeSwipe.ts`).
- **The bottom bar** holds **Conditions · Trips · Map · Profile** (`bottomNav` in
  `packages/design`; `TabBar.tsx`). Since 2026-12-10 (owner, Construct's `tab-bar`) it is
  one full-width bar shared with a crag's tabs (`TabStrip.tsx`): every tab an equal slot,
  its glyph over its name; the chosen one's glyph fills and its name brightens, so nothing
  moves sideways when the choice changes.
  Tapping a tab goes to its section's first screen; a section's first screen keeps its
  scroll position, and tapping its lit tab there scrolls to the top (`lib/bottomNav.ts`).
- **A crag's tabs take the bar over** (`Dock.tsx`): opening a location slides the app's
  sections away and brings up the crag's tabs (Today, Daily, Hourly, Precip, Crag) in the
  same bar, within thumb reach. Back brings the sections back.
- **Tasks you finish and leave** — `/add`, `/feedback`, a location's editor, the trip
  forms — have no bar and carry their own back control.
- **A new screen says where it is**: focus moves to its heading (`ScreenArrival.tsx`) and the
  browser tab takes its name (`usePageTitle`; a crag's adds its tab). Tab strips move by
  arrow key and hold one Tab stop (`lib/rovingTabs.ts`).
- **After a save, replace history**: a new location opens `/location/:id` with `/`
  beneath it; a new trip opens the trip with `/trips` beneath it.

---

## 3. Screens

**Weather leads; the score is a labelled, derived figure, never bare.** What a reading may
say, where each score comes from and how a span is scored are in `readings.md`. Below is
what each screen holds, the file that lays it out, and the decisions that file's comment
does not carry.

### The Conditions list (`/`)

`routes/LocationList.tsx`, one `LocationCard.tsx` per location (hybrid mockup,
`listScreen`).

- A crag's row: the name, Dryness (`Dry, snow on ground` when snow lies at a crag with dry
  rock, owner 2026-12-22; `Dry, snow` in tiles) and the rock, today's good hours and score, and the hour's
  score large on the right with "now" under it. Left of the score, the picked day's high and
  low, labelled "high/low" (`HighLow.tsx`, owner 2026-12-21). A city's row carries today's low and high
  and **never asks for conditions** (below, *A city never gets a score*).
- **The week** (owner 2026-12-06, the WT6 UI Fix mockup's list, `combined.html` `renderList`;
  `lib/listWeek.ts`): a day picker under the header (Today and six days, each with its date
  and a good-colour dot when any crag has good hours that day), counted from each crag's own
  today. A crag's row draws the picked day's hour strip under its text (Daily's strip at
  22 px, owner 2026-12-10: Hourly's 44 px lanes felt bulky there, the hour the big figure reads outlined; no good-hours
  underline, owner 2026-12-07: the line under it says them), then "Good 9a–4p" and the day's score. Today reads the hour covering
  now (lit only when it is a scored hour on the strip, owner 2026-12-07); another day reads 1 PM, and Dryness, being now's,
  leaves the line. Under the list, **Your crags this week**: a crag × day grid of small
  strips, a cell opening that crag's Daily. All of it rides on `/conditions` and `/list`
  (`readings.days` and `readings.strips`), never a per-card `/hourly` (#598). An older API
  without them keeps the row's old line and draws no picker.
- Active alerts lead the card (`AlertBanner`); a failed alerts load is stated, never read
  as "no alerts".
- **Sort: Score (default), Name, Added**, remembered on the device. Score order puts
  unscored locations last in added order and waits until every card has settled.
- Radar's "Raining" pill closes a row's text when NOAA radar sees rain there (#313).
- **Remembered cards**: on the same day, the weather each card last showed draws while the
  live answers load, and the header says how old (`lib/rememberedCards.ts`).
- The Add affordance is in the header, with a Refresh button beside it, since a pull needs a
  finger; a crag's forecast tabs end with the same beside their age (`RefreshButton.tsx`). Pull to refresh prints the **oldest** `checked_at`
  across the cards.

### A location (`/location/:id`)

`DetailView.tsx`, header `DetailHeader.tsx`, slim header `SlimHeader.tsx`.

- **Tabs: Overview, Daily, Hourly, Precip, Crag** (#713, owner 2026-11-29: Rock folded into
  Crag). A city gets the first four: it has no rock and no walls. The tab it opens on is the
  reader's (Profile → settings), and a `?tab=` link wins; a saved or linked `rock` opens Crag
  (`detailTabOf`).
- **The alert banner and the Sources footer stay outside the tabs** (§7 rule 5): a tab is a
  place a reader can be standing when a warning arrives, and the footer describes the
  location, not one view of it.
- The large Overview score shrinks into a slim sticky header off the Overview, and the header
  follows the tab: the best day on Daily, the hour being read on Hourly, today's chance of
  rain on Precip, the score of the hour it is on Crag, named by that hour (audit decision 9,
  2026-12-22; before it, the air's spread over its dew point, a figure no score uses).
- **The reader orders each tab's cards** on this device (`CardStack.tsx`; rules in
  `readings.md`).

**Overview** (`OverviewTab.tsx`). **At a crag the tab is named Today** (owner, 2026-12-09,
WT6 UI Fix version K, "push this live"): the hero (the hour's score beside a verdict from
the readings, then Air, first and largest in its line (owner, 2026-12-21: temperature "more visible on the pages its needed"), Rock, Wind and Rain now, and the sun and shade walls line, #445),
then **Rock right now?** (#766, owner 2026-12-14, `was-it-dry.html` variant D, `RockNowRow.tsx`:
Dry, Damp, Wet, Icy as link words; one tap saves a quick forecast check with the hour's
reading, and the row turns into the word, the time and Undo; never Mixed, which is a crag's
word, and only with a reading), then Your window today (one column per hour, each in its own score's colour, Hourly's 28 px
bar with its faint hour ticks, owner 2026-12-10 so the hour
the hero reads matches it, runs that read alike set apart and named by their own cause,
a sun lane and the hour scale under them; the reader slides along it, or uses the arrow
keys, to read any hour's score, starting on now; owner, 2026-12-09), Best part of the day (four parts, each its worst hour),
Before you go (Rock, Air, Wind and Rain tiles), Why it is N (the hour's causes, biggest
first, no penalty size) and a link to Hourly over the sources line. No week: Next days,
its sun/shade day pair and its rain-split dots are not drawn at a crag. **A city keeps
Hero, Today, Next days and Right now.** Every rule for it is in `readings.md`. **Open sections, not cards** (owner,
2026-11-23, #644 variant C, `look-variants-644.html`): the hero sits on the ground and each
section below is set off by space and one hairline; Next days is a list, one day per row
(day, sky, high/low, chance of rain, score); Right now is label and value rows, each still
opening its tab. Every other screen has the same open sections since 2026-11-24 (owner:
"make this update to all other pages"). **A hairline sits between sections and between
list rows, never twice around one thing** (owner, 2026-11-24: "a lot of these double
lines"): a list's first row under its heading has none. At a crag the causes are their own
section, Why it is N (2026-12-09); before that, Score breakdown sat in the hero. **The ground is tonal steps on a flat `#121416`**
(owner's pick G, 2026-11-24, `design-mockups/background-variants.html`): each surface a
fixed step lighter, the teal glow removed.

**Daily at a crag** (owner 2026-12-06, the WT6 UI Fix mockup's Daily, `combined.html` `dayRow`):
each day's row is its name and date, an hour strip, the day's high and low (`HighLow.tsx`; owner,
2026-12-21, reversing 2026-12-06's "no low/high"), and the day's score at the right, with
"Good · Rock · Sun" under the strip, and on a day under 60 its cause after them, labelled
Reason, in a word or two in its cause's colour (rain the strip's rain tick, cold and hot the
low–high bar's ends, humid the humidity colour; "Reason Cold", "Evening rain", "Wet rock"; owner, 2026-12-15 and -16,
`lib/dayReason.ts`). The line is one row, always: only the most limiting cause, and Sun drops "forecasts differ"
on that row. No temperature bar or chance: those are the
Hourly and Precip tabs' (no duplicated data). The strip (`charts/DayStrip.tsx`, rule in
`packages/types/src/dayStrip.ts`) spans the reader's climbing hours plus one hour each side (`stripHours`; owner, 2026-12-07: "the bars should have data for the climbers preference hours plus 1 hour before and after"; 7 AM to 7 PM by default), one column per hour read as Hourly reads its rows. Each column is a guide-line bar (owner, 2026-12-10, superseding 2026-12-07's meters: Hourly's lane style, picked from ten): a narrow bar with a rounded top to the hour's score on a fixed 0–100 scale in the score ramp, over a baseline and faint dashed guides at a third and two thirds (none on the 16 px week grid), no track, and a dashed empty column for an unread hour, never a fill. The same style draws every other bar chart: Precip's past-week hours and next 48 hours, a city's chance of rain, the trip trends, the soil-moisture rain and How the score works' example day. On Daily a wet hour keeps its bar, and its measurable precipitation is a tick in a 7 px lane above it (owner, 2026-12-09: a rain stub in the score's place read as a near-zero hour): three heights by ensemble mean (under 1 mm, to 4 mm, above), rain-amount cyan, pale at or below 1 °C ("near freezing", may be snow or a mix), muted when the temperature is unknown; About these days prints the scale. The Conditions list still draws a short blue bar in place of a wet hour's score (`dayStrip`'s default `'replace'`, what `/conditions` and `/list` send). A dark hour shows its score like any other (blank stubs after a December sunset read as missing data). Short (owner, 2026-12-07: the strips overpowered Daily and the list), in the full score colours, with the rows tight around them; Daily's is the Conditions card's strip (owner, 2026-12-07) but for its rain lane, 22 px on Daily, with a soft column behind today's current hour. Over the first row, a key (`StripKey`: fill = the hour's score, the three bands by number, rain, no reading; Daily's adds near freezing) and an hour scale on the strip's own columns, every three hours from its first (owner, 2026-12-07: no colour key, nothing saying which hour a bar is), and on Daily a short mark under every row's strip at each labelled hour (owner, 2026-12-09: "some indication of time on the bar"); rows 14 px apart now the page has the room. The Conditions list draws the same key once over its cards, and each card's strip carries its own scale under it, its first, middle and last hour (owner, 2026-12-07). A city keeps the
layout below.

**Daily** (`DailyList.tsx`; owner 2026-11-24, mockup `design-mockups/daily-card-text.html`, score
placement B with the stat row): one card, **Seven days**, a row per day — the short day and
date, the low and high on a bar shared by the week, the chance of rain — with a row of
labelled stats under it: Score, Good, Rock, Sun (hours only). The score is the only colour on
a row; a dry day's 0% is printed in the muted ink. No sky icon, wind, rain amount or model
dots.

- The score is Crag A's day score, joined on local date, in `SCORE_BANDS`' colours, the
  rungs every other surface uses.
- **The chance is the likeliest hour's share of wet members**, said so, never a daily
  probability nothing computes; with no wet count it is left off rather than printed `0%`.
- A row opens that day on Hourly; a day the hourly response cannot draw is not tappable.
- A day the model could not read prints a dash for Score, Good and Rock, never "None".
- The footnote says what the bar is: each day from low to high, on one scale for the week.
- Sized to read at arm's length (owner, 2026-11-24: 14 px read too small on a 450 px phone):
  score 28, day 22, stat values 18, figures 17, labels and footnote 14. The stats span the
  row's full width, Sun widest; a Sun range prints "forecasts differ" under it.

**Hourly** (`HourlyDay.tsx`, figures from `lib/hourlyRows.ts`, scores and words from
`lib/todayView.ts`; owner 2026-12-09, layout "A with C's tiles", superseding 2026-11-24's rows
and List or Chart): any forecast day read like Today, one hour at a time. The days stick
under the slim header. Then a hero for the hour read (day and hour, its score large in its
own colour and `hourWord`, the day's good hours or "No good hours" only when the readings
found none, then Air, first and largest as on Today, Rock, Wind and Rain); "Hour by hour", Today's score bar over the
reader's climbing hours plus one each side (`stripHours`) with Air, Rain, Wind and Sun as
guide-line bar lanes on the same columns (owner, 2026-12-10: narrow rounded bars, faint guides at
thirds of the scale, a soft column behind the hour read; owner, 2026-12-12: each hour's figure printed over its bar, the hour read in bold; Rain also prints its inches under each wet bar and beside the chance in the hero), each with its scale printed (Sun is strength on 0–500 W/m²,
owner 2026-12-10, its tile minutes); the score bar carries a faint tick between hours of one
run (owner, 2026-12-10: so it does not read as one pastel stick); one slider covers the bar and
lanes (drag, or arrows/Home/End), and the slim header follows the hour read. "At <hour>"
then gives that hour's tiles: Rock (a city: Cloud), Air (the score's own, as Today prints it) with the models' likely range against the
reader's, Humidity with dew point, Wind with gusts and direction, Rain, Sun. A gap is a dash
or a dashed lane, never zero. Night hours outside the span are not drawn (Precip has the next
48 hours). `readings.md` and `weather.md` hold which series a figure may come from and which
stamp an hour reads. Every changing readout sits in `Steady`.

**Precip** (`PrecipTab.tsx`; the whole page from the WT6 UI Fix mockup, owner 2026-12-06):
Dryness and the hours since real rain over the drying line (`DryingComet.tsx`), then today,
this week and when the rock is dry again; the past week as a gauge per day, the picked day
by hour under them (`PastWeekGauges.tsx`); the rain gauges; the next 48 hours
(`Next48Chart.tsx`). The By day card left with the mockup.

- **The drying line** fills with the hours since real rain (`REWETTING_PRECIP_MM`) against
  the rock's `MIN_HOURS` (Earliest dry) and `MAX_HOURS` (Dry by), and says it is shown for
  reference, the score using its own drying. No real rain in the window is a dash over an
  empty line. Rain falling now, and what radar overruled, are lines under it. A city, or a
  crag with no rock type, keeps the old headline: the last rain of any size, the last real
  rain named under it when a lighter shower fell since.
- **Next 48 hours**: the likeliest hour's chance (and which hour), the ensemble mean's total
  (withheld over any unread hour or a run short of 48) and the wettest hour; then the chance
  as a line over the mean's rain per hour as bars on a printed scale (at least 0.05 in), one
  cursor through both, an hour read by its start as Hourly's rows are. A row of day pills
  (Sat, Sun, Mon) heads the chart, each as wide as its hours, with a dashed line down both
  charts at each local midnight (owner, 2026-12-12, option C).
  What the past and future figures are and when radar is named: `scoring.md`.
- **Colour marks precipitation only**; text, figures and chrome are the neutral ramp. The
  past week's gauges fill to each day's total on one scale (at least 0.4 in), its amount
  printed over each; the picked day's hours are bars on a printed scale (at least 0.05 in,
  growing to the week's wettest hour). The newest wet day starts picked.
  **A day the response skipped is an empty ruled gauge with a dash, never a dry 0; a skipped
  hour is ruled, an hour still to come a faint stub.**
- The figures are model estimates, and the footnote says so; no uncertainty or storm
  track is drawn.
- **Gauges** (#589 part 1, `GaugesCard.tsx`; mockup artifact UNzrJVpcdEcZ9uBaXQysvV v13):
  one card with a tab per gauge kind, each tab carrying a status word; one kind has no tab
  strip, none has no card. Asked only while the Precip tab is open. Gauges never feed the
  score.
  - **Rain** (#479, `GET /rain-gauges/:locationId`): the verdict first, whether the models
    ran wetter or drier than each gauge or matched it (`compareGauges`, `verdictHeadline`,
    `sideNote` over each gauge's own whole days, `modelDays`). Then a grid
    (`lib/gaugeGrid.ts`): rows Models, Airport, Volunteer; the last six complete days and a
    total. A cell with rain is shaded on one fixed scale (`cellShade`), a measured zero is a
    faint `0`, `part` is a word, a trace prints `<0.01`, and a day with no figure is a dash that
    **withholds its row's total** (a part day is left out of the total instead). The
    footnote names the gauges with distances. Where a crag has a NOAA USCRN station
    (`SOIL_STATIONS`, today Robinson Park only), a **NOAA** row joins the grid: whole local
    days from the station's hourly rain, a day with any hour missing withheld (#589 part 2).
  - **Ground** (#589 part 2, crags in `SOIL_STATIONS`, `GET /soil/:locationId`,
    `lib/groundGauge.ts`): 5 cm soil moisture by volume with its percentile for the date in
    the owner's words (under 25 Drier than usual, 25-75 Typical, 75-90 Wetter than usual,
    90 up Soaked), 20 cm below it, the move since the last turn (`groundTrend`), a 15-day
    line over daily station rain with the wettest day's inches printed and a day the station did not report in full (today, always) as a dashed stub, never a dry day. **Frozen (5 cm at
    or below 0 °C), stale (over 8 h) or a row without the temperature withholds the figure**:
    the sensor reads frozen soil as dry. The note says it is an open field N miles off and
    not a reading of the rock. Departures from the mockup: no "Typical" band line, frozen
    copy in °F, a one-line trend.
    **Devil's Lake reads Wisconet Prairie du Sac** (#589 part 3): the station dates from 2023, too
    short for a percentile for the date, so each hour is ranked against its own last 30 days
    (`SoilReading.basis`). The words say "lately" (`recentWord`: Drier, Mid-range, Wetter
    lately; pill "Wetter than most of the last 30 days"), never Typical, Soaked or "still wet
    below"; the rail runs from the 30-day low to the high; the note adds "Too little history to
    say what's typical." Its rain draws on the Ground chart but is no Rain grid row
    (`rainStationFor`): the mockup draws none, and an unheated gauge reads snow as nothing. The
    chart's key says "It may not count snow." for that station.
  - **River** (crags in `RIVER_GAUGES`, `GET /river-gauges/:locationId`): the height, river,
    clock and the change over about 25 h; `Beach boulder landing is above water · your line is 4.95 ft`
    or `... under water` (the boulder is on the shore: high water floods the landing, owner
    2026-11-12); a 15-day chart (`lib/riverChart.ts`) with the line
    dashed and broken at gaps over 3 h. Stale or unanswered is a dash and words, never a low
    river. The river card left the Rock tab (now Crag); the Overview keeps its line when the river is
    high or has no reading.
  - **Visits** (`GET /visits/:locationId`): the reader's own forecast checks at the place
    over 15 days, as a tag over the rain grid's column, a small caret under the river and
    ground charts' axis (keyed "Your visit · Nov 8"; full-height lines and day bands were
    removed, owner 2026-11-12, as they hid the data), and a "Your visits" list at the foot of the card, closed until tapped (owner,
    2026-11-12).

**Crag** (`CragTab.tsx`; crags only; #713; laid out by the WT6 UI Fix mockup, owner
2026-12-06: "Crag page is good and should be in live app"). In a fixed order, with no
Rearrange cards, and no dryness, drying clock, air or dew (the Overview's and Precip's):

- The OpenBeta area's name over its path.
- Six day buttons from Today, drawn as Hourly's day strip (a day linked from elsewhere
  outside them is added, picked). Not in the mockup; kept so a day's sun can still be read.
- **The sun dial** (`SunDial.tsx`): sunrise to sunset as an arc of ticks, the time read in the
  middle with the light left. It rests on now and never moves by itself; on another day, or
  outside daylight, it rests mid-day. Drag or arrow keys read another time; "Back to now".
- **Walls** (`WallsCard.tsx`), headed "Sun from terrain only · drag the dial" at a crag with
  measured faces. Every wall (`lib/cragWalls.ts`, order in `locations.md`),
  grouped by that day's sun: **In sun** (a lidar face with its hours and a hatched bar, sun
  in yellow, the dial's time marked), **In shade all day** (the same bar, no sun), **No face measured** (OpenBeta walls), and
  **Your walls** ("+ Add a wall": a name and a facing; marked Yours, no sun hours). A watched
  wall's row ends in the day's damp word. Every row opens the wall's page. What the skyline
  leaves out (trees, overhangs, names, 5-minute rounding) is in the Sun line under Sources.
- **Routes**: routes, walls and each type counted, and **Grades**: a grey pill bar per band,
  tap one to ring it (`lib/cragGuide.ts`, `locations.md`).
- **The rock**: its name, then When wet, Check and Avoid from the guide.
- **About this rock**, closed: the full rock name, tagline, the two gauges, how it formed,
  where the holds come from, rain, sun and rock care: a field guide to the **rock type, not
  this crag**, which its last line says (`rockGuide` in `packages/types`). The drying gauge
  is a band of `MAX_HOURS`, held to it by `dryingModel.test.ts`; `unknown` has no guide.
  Care advice is general rock knowledge the owner asked for, not a go/no-go.
- The crag's facts. **No modelled rock temperature prints** (`readings.md`).
- **A wall's page** (`WallPage.tsx`, `/location/:id/wall/:wallKey?day=`), inside the Crag tab
  under the dock, with a "‹ Walls" crumb: which way it faces (from lidar, as entered, or "No
  face measured"), its sun on the picked day, **Damp** (the word, a sentence, an hour strip
  across the climbing hours and the Watch for damp switch), the reader's own forecast checks
  there from Report, and, on an OpenBeta wall, its recorded position and one "Routes on
  OpenBeta ›" link. A wall the reader added can be removed there. **No score on a wall.**
- **Gone since #713**: grade charts, route lists, filters, route pages, ticks and to-dos, and
  the walls × hours grid. The OpenBeta snapshot still feeds Report's areas and routes.

### A city never gets a score

The app is also a general weather app, so a saved location may be a city. The model would
score one if asked, so **the client never asks**: no conditions call, no score, no Dryness,
no drying clock, no Crag tab, on any surface. Weather, the forecast and alerts
render as they do for a crag. `readings.md` covers the server side.

---

## 4. Units

**`packages/types/src/units.ts` is the one place a unit becomes text**, shared by both apps.

- **Every formatter takes `number | null` and returns an em dash for null.** `cToF(null)`
  would be 32 °F (defect class 1).
- **`formatPrecipIn` prints `<0.01 in` for anything under 0.01 in but above 0** (owner, 2026-12-12: no "trace" or "tr" word anywhere; Hourly's narrow cells print `<.01`), and `0 in` for
  zero. `0.00 in` beside a reduced score would contradict the weather that explains it.
- **The formatters own the unit strings** (`°F`, `mph`, `%`, `in`, `ft`). `packages/design`'s
  `units` export is for axis and legend labels only; if the two drift, the formatters win.
- **A temperature interval goes through `cToFDelta`**, never `formatTempF`.
- **Rounding is display only.** The API's metric values stay canonical end to end.

---

## 5. States

| State | Treatment |
| --- | --- |
| **Loading** | Skeleton cards at the real final size (`States.tsx`). Profile and a trip draw all their cards in one go, 4 s at most after the first (`useDrawTogether`), so nothing moves under a thumb. Loading and a failed load are said once by the page's one live region (`LiveStatus.tsx`); a failed save is an alert. No spinner, never a blocking full-screen loader. A remembered card or the cached shell may draw first (§3, `README.md` § Installing it) |
| **Empty** | *"No locations yet."* with **Add a location** routing to `/add` |
| **Error** | Inline in the card or section that failed, never a whole-screen takeover: *"Couldn't load conditions. Tap to retry."* Never an HTTP status or a raw error string. The list still renders locations whose conditions failed |
| **Stale** | A failed refresh never takes loaded data off the screen: it stays, and one line at the top of the screen dates it, *"Couldn't update. From 2 h ago. Tap to retry."* (`DataAge.tsx`, owner decision 5 of the December audit, 2026-12-22). The age is the oldest part that failed, and one tap retries them all. So a screen asks `isLoadingError` (failed with nothing held), never `isError`, before it replaces a section. The one exception is an empty warnings list, which a failed check turns to unknown (`alertsFailed`) |
| **Offline** | *"Offline. From 2 h ago"*, and a part never loaded says it couldn't load rather than holding its skeleton. Everything is asked for again when the network is back |
| **Held past its hour or day** | Never "now" or "today" about an earlier one (owner decision 4, same date). A score whose hour has passed is headed *"Earlier score"* and names its hour, with the weekday once that was an earlier day (`Score at Mon 7pm`); the rock beside it becomes a gap, and the wall line and *Why it is N* go. After midnight at the crag, the held days are read from the new today (`lib/asOf.ts`) |
| **Partial** | Each section fails on its own; siblings render normally |
| **No reading** | The readings' own `unavailableLine`, else *"No conditions for today yet."* The weather still shows. An absent `readings` field (an older API mid-deploy) renders nothing (`readings.md`) |

React Query defaults (`lib/queryClient.ts`): `staleTime` 15 min and never past the clock hour,
`gcTime` 30 min, `retry: 1`, no `refetchOnWindowFocus` — a read costs upstream fetches, and
refetching on every return to the tab is how rate limiting is found. Coming back to the app
does refetch what was fetched in an earlier clock hour or failed last time (`lib/refresh.ts`).

---

## 6. Forecast window

The windows are `scoring.md` § State machine: days 0–6 scored from the readings, 7–15
weather only from the outlook (Trips), nothing beyond. There are no climate normals.

**p10/p50/p90 never appear in prose.** A spread is labelled **Range**, not "8 in 10 runs"
(owner, 2026-10-02). No trip screen draws an agreement figure since 2026-12-11.

---

## 7. Copy rules

These hold on every surface. The mechanism is `packages/types/src/readingsCopy.ts`, and its
rules are in `readings.md`.

1. **No opinions.** Nothing tells a reader to climb or not to climb. No word is mapped from
   the score.
2. **Weather leads.** A surface that shows a score shows the weather beside it, in imperial
   units.
3. **A reading is a label and a value, never a sentence** (`Dryness: Dry`). Words come
   from the readings, never from the number.
4. **The score is labelled, never bare, and never states a penalty's size.** No alert
   withholds it (`architecture.md` § Background jobs).
5. **Alerts outrank everything.** An active NWS alert renders above everything else on
   every screen that shows its crag, and a Severe or worse alert is never dropped for space.
6. **Sources are named, and computed.** The Sources footer (`SourcesFooter.tsx`) names only
   what the response says ran (`model_sources`, `rain_models`, `rain_radar`); a source that
   did not answer is omitted, never guessed (defect class 3).
7. **No copy points at a surface that does not exist.**
8. **A city never gets a rock reading** (§3).

Two notes are required. **Friction is an estimate**: How the score works says it once, in
its own words; never under every gauge. **Where a modelled rock
temperature prints, it says it is modelled** (none prints now). No AI-written
commentary.

---

## 8. Implementation choices on the web

`design-system-v1.md`'s binding parts are the token-source rule, contrast rules, layout
constants and copy rules. Its React Native library choices are replaced:

| `design-system-v1.md` says | The web app uses |
| --- | --- |
| `LinearGradient` | CSS gradients from the tokens; the hybrid look is a still background; sections are open (`sectionV2`), and only panes floating over content are frosted glass (`surfaceV2`) |
| `react-native-svg` | Inline SVG, no chart library |
| `@tabler/icons-react-native` | `@tabler/icons-react`, same names (`Icons.tsx`) |
| "no CSS vars, no className" | CSS custom properties at `:root` from the tokens (§0a) |
| Barlow via `expo-font` | Barlow and Barlow Condensed from Google Fonts with a fallback stack |

- **The alert banner is a coloured bar and the event name, with no icon**: `alert-triangle`
  is outside the mockup's icon map. Its tint derives from `colors.poor` (`theme/styles.ts`).
  Under the headline, `Until 9 PM` from NWS's `ends` on the crag's clock (`alertUntil`,
  withheld without an `ends` or the crag's offset, never read from `expires`). An alert with a
  description or instruction is a `<details>` that opens on a tap to both (#482); one with
  neither is a plain card.
- **Layout constants** carry over (`screenH` 16 since 2026-11-24, with text 2px in from it at
  `textInset`; `cardPad` 14, `bottomInset` 24), except
  `topSafe`, which the web replaces with `topWeb` 16 over the safe-area inset.
- **CSS, transitions and motion are allowed** on tokens with `prefers-reduced-motion`
  (`design-system-v1.md` § CSS and motion; the `motion` skill).

---

## 9. Non-goals

Not in the app without a new decision from the owner:

- A light theme (§1).
- AI-generated commentary or per-hour analysis — removed once for breaking the copy rules.
- Climate normals and history views — nothing stores them.
- Offline writes or a mutation queue.
- **Push notifications or any alert channel.** Alerts are collected and shown in the app,
  and reach nobody outside it (`architecture.md` § Background jobs).
- Self-serve signup (`README.md` § Auth).

---

## 10. Open questions

Open design questions and ideas are GitHub issues (`gh issue list`), not a list here.

---

## 11. Where the rest of the design lives

| Question | Read |
| --- | --- |
| Tokens, contrast floors, copy rules, CSS and motion | `docs/handoffs/design-system-v1.md` |
| The current look, and the screens it reshaped | `docs/handoffs/miniapp-hybrid-transition-v1.md`, then its mockup in a browser |
| What a reading may say | `.claude/rules/readings.md` |
| Client patterns (token adapter, session token, React Query, null-safe formatting, chart placement) | the `miniapp-patterns` skill |
| Placement, motion numbers, platform features | `.claude/docs/ui-craft.md` |
| Sun and shade walls (#445) | `docs/handoffs/wall-a-sun-shade-v1.md` |
| The rain-split dots | `docs/handoffs/design-mockups/rain-split.html`; on Daily, `look-variants-644.html` (U1) |
| Building, deploying, installing | `apps/miniapp/README.md` |

---

## 12. Adding a location

**Saving a place works as in any weather app:** search it, then decide to keep it. Climbing
is a property of a saved location, not a precondition for saving one.

### 12.1 The flow

1. **Find the place** on `/add` (`routes/AddLocation.tsx`):
   - **Search** by name (§12.2).
   - **Enter coordinates instead**, with a name, because a crag often has no searchable
     place name.
   - **Use my current location**: the browser's Geolocation, asked on the tap and never
     when the screen opens; `GET /geocode/reverse` names the fix (the known crag it falls
     in, else the town, else "Current location") and supplies the terrain elevation. A
     phone's altitude is never used. A refused or failed fix says why, with Try again.
   - **Browse climbing areas** while the field is empty: the states with an OpenBeta
     snapshot, then their areas, most climbs first, as deep as OpenBeta goes
     (`BrowseAreas.tsx`, `GET /climbing-areas/:state[/:areaId]`). Levels are state inside
     `/add`; Back steps up one.
   - A long-press on the map arrives here as `?lat=&lon=`.
   - Naming a place any other way (typing a search, browsing, coordinates) drops a location
     still being read or named, so a late answer never replaces the place picked.
2. **Save** (`SaveBar.tsx`): the name, editable, pre-filled; a **Climbing area** toggle,
   default **off**; behind it a **rock type** picker grouped by family, defaulting to *not
   sure*; Save. Save opens the location's own screen (§2). There is no preview: it could
   show no readings, so it read as broken (owner, 2026-09-30).

**Rock type is asked at save** because it is the largest lever on the score: `MAX_HOURS`
runs from a few hours to days by rock, and unset it is `unknown`, the slowest row. **On a
known crag the research's rock type is shown, locked, and there is no picker**
(`knownCrags.ts`): the API would overrule a pick.

### 12.2 Geocoding

`GET /api/v1/geocode?q=` proxies Open-Meteo's geocoding API (keyless, already wrapped in
the retry helper, and it returns elevation). OpenBeta's areas for the owner's states lead
the results (`lib/weather/climbingAreasMn.ts`).

**Result rows are disambiguated, always:** `name`, then `admin1` and `country`. "Red Rock
Canyon" is three places in three states with near-identical names, and picking the wrong
one is silent — a real forecast for the wrong place.

### 12.3 The API behind it

- `GET /geocode`, `GET /geocode/reverse`, `GET /climbing-areas/…` — find a place.
- `POST /locations` — takes `is_climbing_location` and an optional `rock_type`, and
  persists `elevation_m`; without it the lapse-rate correction is skipped and the same place
  would read different temperatures before and after saving. One write,
  `insertGeneralLocation` (`locations.md`).
- `DELETE /locations/:id` — through `deleteLocationCascade` (`architecture.md` § Database
  rules). A save flow without a delete is a trap.

`npm run check:add-location` exercises them against the real database.

### 12.4 Editing a location

`/location/:id/edit` (`routes/EditLocation.tsx`), opened by "Edit crag" on a climbing
location: an unlocked rock type, the way the wall faces (a 16-point rose) and the wall
angle in climbers' degrees. A task you finish and leave; Save returns to the Crag tab; only
what changed is sent (`lib/editLocation.ts`). **Aspect and angle are saved but score
nothing** — Crag A reads every crag from all sides — and the screen says so beside each.
They are not asked at save: they need a compass and an estimate.

---

## 13. Trips (`/trips`)

Owner-approved design (2026-10-02, from the round-3 mock): one crag days first, several
crags as a grid. The data rules are `trips.md`; this is the screen.

**Screens.**

- **`/trips`** lists trips soonest first: name, dates, how far off ("in 6 days",
  "underway"), crag count, and "Forecast opens 27 Oct" while the first day is past the
  16-day horizon. "New trip" in the header. **Ended trips fold under a closed `Past trips
  (n)`**, most recently ended first; with nothing coming up the list says "No trips coming
  up." above the fold.
- **`/trips/new`** and **`/trips/:tripId/edit`** are tasks you finish and leave: a name,
  first and last day (native date inputs), one or more saved climbing locations, and the
  trip's own climbing hours. Problems are one line under the form. On edit, a moved date
  shows "Changing the dates restarts the whole-trip trend." before Save, and Save sends only
  what changed.
- **`/trips/:tripId` with one crag** opens on that crag (`TripCragView.tsx`). The eyebrow is
  the crag, the title the trip, the meta its dates, timing and rock.
  - **Your days** (owner, 2026-12-11, option A of the trips redesign; `TripDays.tsx`): one
    row per trip day as Daily's, the day and date, an hour strip over the trip's climbing
    hours (guide-line bars, rain lane, hour ticks), the day's high and low and its score as on
    Daily, then a line of Good hours, Rock and Rain chance and amount. A scored row opens that day on the
    crag's Hourly tab. A day past the readings has gaps in its strip, no score, "Scored from
    3 Oct" and its weather. No Agreement chip.
  - **Rain over the trip**: the likely total, its **Range** as text, each day's amount as a
    guide-line bar on a printed scale (0 to at least 0.10 in), and "All 3 days" or "2 of 3
    days". A dry day draws no bar.
  - **Forecast trend**, behind "By day" / "Whole trip" chips (owner, 2026-10-13), each
    opening with a line saying what it compares, no score in either. *By day*: per trip day,
    the first recorded forecast as a dashed bar and the latest as a solid one (rain, inches,
    left), a hollow and a filled dot for the high (°F, right), and the change under the day.
    *Whole trip*: the trip total per recording as bars with range whiskers, the warmest high
    as a line, x the recording time ("Forecast made on →"), with change chips. Before any
    recording: "Trend starts after the next forecast update.", or, for a trip the forecast has
    not reached, "Trend starts once the forecast opens 15 Oct."
  - "Edit trip"; "Delete trip", then "Tap again to delete" (no `confirm()`). "Remove location"
    on a crag works the same way (`useSecondTap`): a tap within 0.6 s of the first is the
    same double tap and does nothing, and after 5 s, or on leaving the tab or crag, it asks
    from the start.
- **With several crags**, the Conditions list's form (`TripCrags`): a picker of the trip's
  days (a dot on a day some crag scores 60 or more), then a row per crag for the picked day,
  best first, each with its high and low beside its score, its hour strip and the same line as a one-crag row; a crag whose
  forecast or scores failed is named under them. Then each crag's likely total and range.
  A crag opens `/trips/:tripId/crag/:locationId`.
- **An ended trip is a look back** (`TripLookBack.tsx`): per day, how it turned out beside
  what was forecast, the nearest gauges' rain, a quiet **How was it?**, and **Plan again**.
  Ended trips are kept, never nudged toward deletion (`trips.md`).

**Choices for the owner to see.**

- The one-crag header keeps the **trip's name as the title**; the mock titled it with the
  crag. A trip's name is what its owner typed.
- Trip-level dates ("in 6 days", "Forecast opens", "scored from") use the **device's date**:
  a future trip's outlook carries no `is_today`. A crag a time zone away can be off by a day
  around midnight.
- The high line is `colors.sun`, not the mock's amber: amber is the `fair` rung.
- Tiles wrap three to a row; a week-long trip is three rows, not a sideways strip.
- The crags' warnings show above the days; no alert withholds a tile's score.

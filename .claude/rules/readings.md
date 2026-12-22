---
paths:
  - "apps/miniapp/src/**"
  - "packages/types/src/**"
  - "apps/api/src/lib/runs/**"
  - "apps/api/src/routes/{hourly,conditions,forecast}.ts"
---

# Readings on screen

What a reading may say, where it comes from, and what the client may assume of the API.

## Readings on screen

- **`GET /hourly/:locationId` and `GET /conditions/:locationId` carry the same readings,
  sliced by one rule** — `toConditionsReadings` (`lib/runs/conditionsReadings.ts`, shared with
  `check:conditions`) and `readingNow` (`packages/types`, shared with the client) — so one
  crag never shows two numbers on two screens. `ConditionsReadings` carries its own
  `utc_offset_seconds` and `time_zone` (#33; read with `placeClockOf`, `weather.md`), and `checked_at` (the series' own, null in both sentinels),
  which the list's pull-to-refresh prints as the **oldest** across cards. Since 2026-12-06 it also carries
  the week, `days` and `strips` (`dayStrips`, `packages/types/src/dayStrip.ts`: Daily's rule), for
  the list's day picker; both optional, absent read as null.
- **`readings.model` is always `THERMAL_MODEL`; `HourlySeries.model` is chosen by coverage.**
  When they differ a surface must not attribute one to the other. If the thermal model did
  not answer, there are no readings and `unavailable_reason` is `model_unavailable` — never
  another model's numbers.
- **`readings.rock_history`** is the rock's state for stored hours before the window, rock
  only. A history hour is published only once it no longer rests on the walk's "it just
  rained" start: the walk from rock dry before the series must read it the same
  (`CragAHour.start_free`, #787), else it goes out `null`; `dry` stands. A shower is no
  reset, since rain adds to what the start left (#533). `rockByStamp` (`apps/miniapp/src/lib/precipHistory.ts`) joins it by local stamp; an
  absent field draws no rock. **`readings.yesterday_hours`** is the one exception to "rock
  only": the day before the window as full readings, only the hours whose rock is known, for
  the forecast check entered the next day (owner, 2026-11-16; `spanReading`). One day, not
  more, and no screen draws a past score from it.
- **Readings reach a response only because the route passed `scoring`.** There is no
  `is_climbing_location` check downstream; the model would score a city if asked. With
  `scoring: null`, `GET /conditions/:id` skips the hourly fetch.
- **Words come from the readings, never from the number.** `summarizeReadings`
  (`packages/types/src/readingsCopy.ts`) is the one implementation; `stateLabel` and
  `summarizeConditions` are deleted.
- **A reading is a label and a value, never a sentence** (owner decision 2026-09-21):
  `Dryness: Dry`, then `Score: 100`, from `ReadingField`. **Dry rock with snow lying at the
  crag says so beside the word** (`rockWords`, owner 2026-12-22): `Dry, snow on ground`, or
  `Dry, snow` in a tile or one-line row. The snow is the score's own (`held_back_by`), and the
  score does not change. **"None today", "none left" and "all day" need every hour they cover
  to have been read** (`restRead`, `TodaySections.tsx`); otherwise a dash or nothing. Labels
  live in `readingsCopy.ts`; `fieldLine` punctuates one for text. Caveats are fragments on one
  line. Which inputs a reading came from belongs on the Overview's source line (Right now's
  at a city, under the Hourly link at a crag).
- **The Overview's layout is `OverviewTab.tsx`'s.** At a crag the tab is **Today** (owner,
  2026-12-09, WT6 UI Fix version K): the hero, Your window today, Best part of the day,
  Before you go, Why it is N, the Hourly link (`lib/todayView.ts`, `TodaySections.tsx`). A
  city keeps Hero, Today, Next days, Right now (owner, 2026-10-29). Today's runs and parts
  are named by their hours' own cause, never a band of the number, and each is its worst
  hour; rain never hides a scored hour (it is a mark on the sun lane, as on Daily). What it must not do: **Why it is N never states a penalty's size.** Each
  cause row (`lib/scoreBreakdown.ts`) gives today's figure, the rule from
  `SCORE_MODEL_FACTS` or the reader's range, and `Eases ≈`; a gap in the readings, or their
  end, omits the line; the section is absent with the score or with no `held_back_by`, and
  says nothing costs points when it is empty. A dew point or air figure prints only when `HourlySeries.model` is the readings'
  model. Condensation is no cause (2026-11-27, `scoring.md`); a `condensation` an older API
  still sends is dropped by `knownScoreLimits`, never printed.
- **The reader orders a tab's cards, on this device** (owner, 2026-11-03; `CardStack.tsx`,
  `lib/cardOrder.ts`, `wt6.cardOrder`). A city's Overview and Precip each keep one order
  for every place; Today at a crag has none since 2026-12-09 (K's order is the mockup's). **The Crag tab has none** (owner, 2026-11-29, variant B of
  `crag-tab-focus.html`: with four cards the order is the design). It is a mode with up and down arrows, never a drag on a card, because a drag
  on a chart reads an hour. The Overview's hero stays put. A saved order only arranges: no card is hidden, and what a card says never depends on
  its place, so a note that speaks for several cards sits under the stack, not in one of them.
- **Next days' rain-split dots** (drawn nowhere since 2026-12-09: Today at a crag has no
  week, and a city has no score; the count is `scoring.md`'s; mockup
  `docs/handoffs/design-mockups/rain-split.html`) show only through `rainSplitShown`: a day
  at `RAIN_SPLIT_MIN_SCORE` or more with at least two models wet. Never a sentence about
  the rock. **Daily shows no dots** (owner, 2026-11-24, superseding 2026-11-23's #644
  "Model dots"): its rows are Score, Good, Rock and Sun only, beside an hour strip at a crag (owner,
  2026-12-06, `packages/types/src/dayStrip.ts`), and under 60 `Reason` and the day's cause in one to
  three words in that cause's colour, on one row that never wraps (owner, 2026-12-15 and -16,
  `lib/dayReason.ts`; a Reason takes the room of Sun's "forecasts differ"): the most limiting of its scored
  hour's `held_back_by`, rain named only when it falls in the climbing hours by that hour,
  nothing when the API names no cause.
- **Sun is minutes of bright sunshine, from `THERMAL_MODEL`** (#469–#472;
  `lib/runs/skySeries.ts`, `packages/types/src/sky.ts`; Daily's Sun stat is `sunDayHours`, hours only, a range with "forecasts differ" under it, and Hourly's
  Sun tile; Hourly's Sun lane draws strength instead, `shortwave_wm2` on a printed 0–500 W/m²
  scale, owner 2026-12-10, so a weak winter hour of full sun is not a full bar). "Forecasts differ" compares GFS, ECMWF and ICON (`SUN_DIFFER_MIN`,
  `compare:sky`), never GEM. **A gap is `Sun —` or a dashed mark, never "No sun", "None" or an
  empty bar.** Flat ground only, said on the card. The Sources footer names the model only
  once an hour of sunshine was answered.
- **How the score works is on Profile only** (owner, 2026-10-29): `ScoreExplainer`, reached
  from the breakdown's `How the score works ›`. Every number it quotes comes from
  `SCORE_MODEL_FACTS`, pinned to the model by `cragModel.test.ts`. A temperature interval
  goes through `cToFDelta`, never `formatTempF`.
- **No surface draws condensation** since the Crag tab's Condensation card left with the
  WT6 UI Fix mockup (owner, 2026-12-06). When it was drawn (owner, 2026-11-28: "do what's
  best") it was the air, never the modelled rock: air minus dew point, two forecast values. No headline, no shaded "near dew" or "dew
  likely" hours, no rock word in the read chip, and no "Condensation possible" caveat on the
  Overview or a trip day. The modelled margin called dew far more often than the rock was
  wet (`scoring.md` § Condensation is not scored); bring it back only with that measurement.
  **One exception, by the owner's word: the damp word on a wall** (2026-11-29, #713;
  `locations.md`). A wall's page and a watched wall's row print `DAMP_WORD` from
  `shade_margin_c` (the mass with no sun, a different series from the one measured), with the
  hour strip on the page. It is opt-in per wall, says it is condensation only, and changes no
  score. Nowhere else: not the Condensation card, the Overview or a trip day.
- **The friction note is said once, on How the score works** ("Grip is an estimate"). It
  sat on the Crag tab's Condensation card from 2026-10-29 until that card left (owner,
  2026-12-06: the Crag tab carries no air, dew or drying figures).
  **No modelled rock temperature prints** (owner, 2026-10-19), so `ROCK_TEMPERATURE_MECHANISM`
  stays required only wherever one does print. The drying line (`DryingComet.tsx`, the Precip tab; a ring,
  `DryingClock.tsx`, until 2026-12-06) draws the hours since real rain against
  `MIN_HOURS`/`MAX_HOURS` and says so, display only, never the score's own drying. The Crag tab no longer repeats it (owner, 2026-12-06).
- **`HourlyReading.rock_sun_shade` is the warmest and coolest of Crag A's eight compass
  walls' `T_surface`** (owner field report, Barn Bluff 2026-10-04: a south face too hot,
  a shaded one good, under one score). Display only — the score still reads air
  temperature. Null if any wall's is missing. **It renders nowhere** (owner, 2026-10-05):
  sun and shade belong only on crags the owner has confirmed on the ground — today only
  Red Wing and Robinson Park (2026-11-16). When a surface brings it back, gate it
  on a flag on the `KNOWN_CRAGS` entry, not on the data being present. It names no
  direction: Crag A does not know which way a crag's walls face (#293).
- **Sun and shade walls reach the Overview** (owner, 2026-11-02, #445,
  overriding 2026-10-05's "never on the Overview") as Wall A per lidar wall, only through
  `HourlyReadings.walls`, never `rock_sun_shade`. Layout is `WallSunShade.tsx` and
  `lib/wallLine.ts` (the line under the hero, its sheet, the pin). The guidebook Crag tab's
  walls × hours grid left with that tab (#713, owner 2026-11-29); no wall page prints a score. A withheld group prints a
  gap, never another group's number; a wall missing an hour is a blank cell, never a
  neighbour's figure. The crag's score stays Crag A's everywhere.
- **Sun on each wall** (#415; the Crag tab's Walls card and a wall's page since #713,
  `WallsCard.tsx`, `WallPage.tsx`) is the first such surface, gated
  on `KnownCrag.sun_confirmed` through `sunWallsFor` (`packages/types/src/sun.ts`). Each
  face is found in USGS 1 m lidar and named for the nearest OpenBeta wall (owner,
  2026-10-27: every detected face); its skyline is computed by `npm run sun:walls` into
  `sunWallsData.ts`, never at request time. Terrain only, said on the card; it never feeds
  the score.
- **A score over a span is its worst hour, never a mean or a best.** A day's is
  `dayRepresentative`, the one exception: the worst hour of the day's best 3-hour run
  (`scoring.md`). Any other block of hours is the
  same rule, and a block with any hour unread has no score — the worst of the
  rest could be better than the missing one. **An hour's score may headline only beside
  the hour it is** (owner, 2026-10-19, superseding 2026-10-05's "never"): the Today
  hero prints the hour covering now as its one score, named `Score at <hour>`, with the
  day's window below it. **The day's score is Daily's** (owner, 2026-12-09, Today K; Next
  days' Today column from 2026-10-29), never in the hero or a Today card's aside. Hourly's slim header follows
  the hour read on its slider (`Today 7 PM`). **Hourly's header is the crag's name as its headline
  and that score, with no line of figures** (owner, 2026-10-20): the page's hero and the
  hour's tiles list its figures, each labelled (owner, 2026-12-09, `HourlyDay.tsx`). **Under the
  saved-place switcher no slim header prints the name again** (owner, 2026-12-06): the
  switcher's underlined choice names the crag, and the name stays only for a screen reader.
- **Snow is named, never called rain** (owner, 2026-12-12). Each `HourlySample` and `HourlyReading`
  carries `precip_kind` (`precipKindOf`, `packages/types/src/precipKind.ts`): rain, snow or a mix from
  the models' precipitation and snowfall medians on the thermal run, null under
  `MEASURABLE_PRECIP_MM` or unknown. Unknown reads as rain. The radar pill, Today's hero, runs and parts,
  Hourly's Rain tile, lane and hero, Precip's Next 48 and Daily's chance name it from there; a label beside a
  slider uses `spanPrecipLabel` over the whole day, so it never changes in place. Still saying rain: a city's
  Last/Next rain, Trips' rain over the trip, and Daily's strips (near-freezing ticks).
- **A figure printed beside a chart is the series the chart draws.** Hourly's hero and tiles print
  the air and wind the score reads (`temp_c`, `wind_kmh`, through `hourAir`; gusts never under the wind), as
  Today does, so Hourly's lanes (drawn from the same rows) and a city's figure in its slim header use
  those too, and the ensemble's p10 to p90 stands beside the air as its likely range (audit decision 6,
  2026-12-22: Today said 41° and Hourly 47° for one hour). A missing `temp_c` is a gap, never the median. On
  2026-10-20 the header printed deterministic `temp_c` (47°) over a chart reading 50°.
  Before adding a figure near a chart, grep which field the chart plots.
- **An axis is checked on the screenshot, not the test.** `niceTicks` (`lib/chartTicks.ts`)
  once drew 20–80° for a 37–67° day. A tick change gets a test on the real range and a
  look at the chart at 480×1000.
- **`ReadingsSummary.score === null` means only "no reading"**, and no surface reaches past
  it. Alerts never withhold it (`architecture.md` § Background jobs).
- **Two sentinels:** `NOT_A_CRAG_READINGS` (`not_a_climbing_location`, the reader's choice)
  and `READINGS_UNAVAILABLE` (`model_unavailable`, a gap), both beside `toConditionsReadings`.
  **An absent `readings` field is neither** — it is an older API during a deploy, and renders
  nothing.

## Client contract — constraints on the API

The client's own patterns are in the `miniapp-patterns` skill.

- **`GET /forecast/:id` carries weather only.** A snapshot has no score field; every score
  on screen is Crag A's, from the readings.
- **A day's score joins the forecast on its local date, never array position.**

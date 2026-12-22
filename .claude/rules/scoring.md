---
paths:
  - "apps/api/src/lib/scoring/**"
  - "apps/api/src/lib/runs/**"
  - "apps/api/src/lib/preferences/**"
  - "apps/api/src/lib/weather/rainMedian.ts"
  - "apps/api/src/routes/{hourly,conditions,preferences}.ts"
  - "packages/types/src/{conditionsCopy,dryingWindow,feedback,hourly,knownCrags,preferences,rainNowCopy,readingsCopy,recentPrecip,rockGuide,scoreComponents,sun,sunWallsData,units,wallSunShade}*"
  - "apps/miniapp/src/components/{DailyList,DryingClock,LocationCard,OverviewTab,Precip,Rock,ScoreExplainer,Settings,WallsCard,WallPage,WallSunShade}*"
  - "apps/miniapp/src/components/{charts,trips}/**"
  - "apps/miniapp/src/components/guidebook/parts*"
  - "apps/miniapp/src/lib/{feedback,mapPins,overview,precipHistory,preferencesForm,rockReadings,scoreBreakdown,slimHeader,sunOnWall,trips,cragWalls,wallLine}*"
  - "apps/miniapp/src/hooks/usePreferences*"
  - "apps/miniapp/src/routes/{LocationList,MapScreen}*"
---

# Scoring rules

How Crag A scores, and what may feed it.

## Scoring model

- **The score on every screen is Crag A (`lib/scoring/cragModel.ts`), owner decision
  2026-09-24.** `score = 100 × dryness × friction × snow` (no exponent on any, #536; snow below), the drying clock on eight vertical
  walls, median taken. A location's score is always Crag A: its recorded aspect and angle are
  not inputs. **Wall A (`evaluateWallA`)** scores individual walls only, never a location:
  `HourlyReadings.walls` (#445) carries it per lidar wall beside Crag A (below). Friction is heat × humidity × cold from air temperature and dew point; condensation
  is published, not scored (below) — no sun in Crag A's heat. **Wall A's heat and cold read air plus the direct sun on that
  wall** (`sunWarmingC`, owner 2026-10-30, from Winter Wall at Red Wing too hot on 10/4 and
  10/19 while Crag A read 100): the beam only, gated by the lidar skyline, zero on a
  tree-shaded wall, lagged like `T_surface`, null when the sun was not measured. A day's score is the worst hour of its best 3-hour run inside the
  reader's climbing hours, 08:00 to 18:00 local by default (`dayRepresentative`, `CLIMB_HOURS_DEFAULT`). **Today counts only hours not yet over**
  (`buildHourlyReadings`'s `now`); under three hours left inside the climbing hours today has no score,
  so from 17:00 on the defaults (`TODAY_SCORE_ENDS_HOUR`; the rule kept, the words corrected, audit decision 8, 2026-12-22). The port has diverged
  from `.claude/docs/crag-a-reference/model.ts` on purpose since 2026-11-02 in seven ways
  (per-wall condensation, since 2026-11-27 unscored; a drying floor, additive rain, no exponent on dryness;
  since 2026-12-12 a freeze lock on that floor; since 2026-12-16 all snow counted as water and falling rain or snow capped at 59; its README
  records what moved) — a change that moves a
  result needs an argument. **Every constant is a judgement call**; nothing is validated
  against outcomes (#143).
- **A 100 means prime, not just good to go** (owner, 2026-11-28, #690). The friction edges
  stay at the default range's 60 °F heat and a 54 °F dew point, so a dry 70 °F day scores
  about 63. Nothing measured puts a knee at either edge; a reader who wants "good to go"
  raises their range top in Profile. The evidence that would move them is a forecast check's
  per-wall grip (`ForecastStop.grip`: sticky / fine / greasy) on warm or humid days.
- **Sun and shade walls** (#445, owner 2026-11-02; `lib/runs/wallReadings.ts`,
  `packages/types/src/wallSunShade.ts`). For a crag with `sun_confirmed`, `/hourly` scores
  each `SUN_WALLS` face with Wall A (vertical, its lidar skyline, `KnownCrag.tree_shaded`,
  the reader's range) over the readings' window. `/conditions` and the trip recorder do
  not. An hour's `in_sun` is geometry: the sun on the face for at least half the hour, never
  under trees, so an overcast hour still has walls in sun and their scores converge. **Walls
  regroup every hour**; each group's answer is its best wall, withheld if any wall in it is
  unscored. A day's sun group is the walls with `SUN_DAY_MIN_HOURS` (2) sun hours inside
  the reader's climbing hours, scored by their own `dayRepresentative`; the shade group is
  the rest. Within `SUN_SHADE_ALIKE_POINTS` (10) the two read alike (rule 1). Display rules
  are in `readings.md`.
- **A reader's temperature range moves Crag A's friction edges, and nothing else** (scoring
  Phase 5, owner decision 2026-10-01). `user_preferences.temp_low_c`/`temp_high_c`, null for
  the default; `TEMP_RANGE_DEFAULT_F` (`packages/types`) is the one spelling of 30–60 °F and
  `COLD_START_C`/`HEAT_START_C` derive from it. `/hourly`, `/conditions` and `/list` read it
  per request, and the trip recorder per crag owner, through `readerScoringFor`
  (`lib/preferences/preferences.ts`) into `ScoringLocation.range`, so **readings are per reader,
  not per crag** — two partners can see two scores for one crag. A failed read is a
  500, never the default. Limits and the 10 °F minimum gap are `TEMP_RANGE_LIMITS_F`. The
  Phase 0 columns on that table (`ideal_temp_*`, `drying_caution`, `include_sun`,
  `window_min_*`), read by nothing, were dropped in migration 0048.
- **`rockThermal.ts` is Layer 1.** Irradiance comes from one deterministic model,
  `gfs_seamless` (`THERMAL_MODEL`); a reading above 1400 W/m² is a gap. **One model is a
  cost decision, not a safety rule** (#212): the mean of GFS, ECMWF and ICON measured 0.2 °F
  better in arid daytime MAE and 1.1 °F in humid, for two more fetches per read and more
  stored history. **`gem_seamless` never feeds irradiance, pooled or alone** (#155). Pooling
  the other three is allowed if a rerun of `compare:rock-temp` earns it — that script tests
  short lead times only, so check days 5–7 first, where GEM went wrong. **`T_surface` is null whenever an input was missing and never degrades to air
  temperature**, and the per-hour `qualified` flag travels with the reading. **The series'
  `T_surface` lags the sun by `SURFACE_TAU_HOURS` (2 h)** — the one rock-thermal constant
  measured against outcomes (`npm run compare:rock-temp`); the drying rate and display read
  the lagged value, `evaluateHour` stays instantaneous.
- **`hourlyConditions.ts` and `sweatBalance.ts` supply `T_mass`, `T_surface` and the drying
  rate** to Crag A (via `evaluateHourlyConditions`); v2's own score and sweat-balance friction
  no longer reach a response. A weighted geometric mean has unbounded slope at zero, so **a new factor must
  approach zero, not reach it** (#148). The hand's vapour-pressure deficit is taken at skin
  temperature, never `T_surface`. `rock.qualified` is false for any drying window containing
  daylight — honest, not a bug.
- **The magnitude fence:** `sweatBalance.sweatFrictionFactor` (skin wettedness → grip) is an
  unmeasured guess, kept and quarantined (owner decision 2026-09-21). **Words and ordering
  reach a screen; 0-1 factors do not** — never "friction 0.29". **Friction is not a word on
  screen either** (owner, 2026-10-05): it graded an unvalidated estimate and read `Great` on
  wet rock. It stays in the score, its penalties reach the reader only through the
  *Why it is N* card, and no surface prints a cause phrase outside it, but for Daily's words on a
  day under 60 (owner, 2026-12-15, `lib/dayReason.ts`: the day's scored hour's
  `held_back_by`, its most limiting cause as a word or two, never a size). `FrictionReading` still
  travels on the response (trip records; `condensing` is published but no surface says it);
  and the app says it is an estimate **once** — on How the score works (the Crag tab's
  Condensation card carried `FRICTION_MECHANISM` too, until it left on 2026-12-06),
  never under every gauge (owner, 2026-10-02). Factors live under `HourlyConditions.diagnostics`;
  `hourlyConditions.test.ts` fails if one is promoted to the top level. `t_surface_c` and
  `condensation_margin_c` stay renderable. The same fence holds for Crag A's penalties:
  they stay in `diagnostics.penalties`, and only their order reaches a response, as
  `held_back_by` from `heldBackBy` (`cragModel.ts`, #218); the *Why it is N* card's display rules
  are in `readings.md`.
- **The drying clock's rain is the median of the four global models' six-hour means**
  (`lib/weather/rainMedian.ts`, #209, #324), not `THERMAL_MODEL`'s own — GFS alone called wet
  rock dry far more often (`npm run compare:dryness`). Each model is averaged over
  `RAIN_WINDOW` before the median because a per-hour median shrinks a shower the models
  place in different hours, and the clock sizes drying from the storm total; it is a mean,
  never a sum, so totals keep. Measured per day at 0-2 days' lead; a model that did not
  answer an hour is left out of it, never filled from its neighbours. HRRR and NBM are left
  out so a crag abroad gets the same statistic. `readings.rain_models` names the models and
  the Overview's source line prints them. **A thermal run with
  no median at all (fewer than three models answered) reads its own rain raised by radar, and
  scores nothing where radar is missing, so never outside the US** (`loneModelRain`, owner
  2026-12-22; `scoring-algorithm.md` § Withholding); one hour with fewer than
  three models inside a median run is a gap, never a fallback to GFS. **The Precip tab draws the same four
  models' median hour by hour** (`recentPrecipMedian`), never `best_match` and never
  smoothed — a chart of past rain keeps its hours. A city's Right now "Last rain", and the
  Precip tab's headline where it draws no drying line (a city, or no rock type), is the last
  rain of any size (owner, 2026-11-02); the last real rain,
  `REWETTING_PRECIP_MM` (`packages/types`, re-exported as
  `hourlyConditions.SIGNIFICANT_HOURLY_PRECIP_MM`), is named under it when a lighter shower
  fell since, and is what the drying clock and "since real rain" count from.
- **At a US crag, NOAA radar overrules that median, cautiously** (owner, 2026-11-02,
  `radarChecked` in `rainMedian.ts`, measured by `compare:mrms` #452): radar under
  `MEASURABLE_PRECIP_MM` across the median's whole six-hour window zeroes the hour, **unless the models call any of
  it snow** (owner, 2026-12-21, #787: radar under-reads snow, and the veto was erasing 18% of
  the snow hours airport gauges caught, `compare:radar-snow`); radar
  rain there gives the larger of radar's hour and the median, never less than the models.
  Any hour of the window without radar (outside the US, not collected yet, the newest three
  or four hours) leaves the median. **The hour covering now takes radar's live rate**
  (2026-12-12, `toWeatherHours`): a current `/rain-now` frame (`rainNowIsCurrent`) at or above
  `MEASURABLE_PRECIP_MM` raises that one hour's rain to at least the rate, before
  `wettingShare` splits off the snow. It adds rain, never removes it. Barn Bluff scored 62 under
  1.5 mm/h because the hour read the median's 0.3 mm. A caller that is not reading now (the
  trip recorder, the checks) passes no rate. Radar's veto is for a median-carrying run
  alone; on a lone GFS run radar only adds. `readings.rain_radar`
  is true when radar decided an hour, and the Overview's source line then says
  "checked against NOAA radar". **The Precip tab goes through the same check** (#468,
  `radarCheckedRecent`), applied to its per-hour median; an hour radar changed carries the
  median as `model_precip_mm`, and the tab names radar only when `rain_radar` is true.
- **A good day counts the weather models that say it'll be wet** (owner, 2026-11-02,
  `ReadingsDay.rain_split`, `addRainSplit` in `lib/runs/hourlyReadings.ts`). For a day scored
  `RAIN_SPLIT_MIN_SCORE` (70, owner 2026-11-03) or more, the drying clock runs once per
  `RAIN_MODELS` model on that model's own rain from today on (the median before) and counts
  the models whose day reads not dry. It never changes the score. A model missing an hour
  is left out, never read as dry; under `MIN_RAIN_MODELS` the count is null. `/hourly`
  only. `compare:rain-spread` measured the threshold: from 70 up, two or more models wet
  was wet on the gauges six or seven times in ten. Display rules are in `readings.md`.
  **Its clocks read each model's snow as rain**: per-model snowfall is not stored, so a
  model's snow zeroes the hour it falls where the score's own clock only caps it (2026-12-16:
  both clocks count the snow as water on the rock). Storing per-model snowfall is a storage
  decision (`check:runs-storage`).
- **There is one drying table, `MIN_HOURS`/`MAX_HOURS` in `packages/types/src/dryingWindow.ts`, and everything
  imports it.** Never reintroduce a copy. Not-recorded kinds (`sandstone`, `limestone`,
  `basalt`) take their family's slowest window and `unknown` is the slowest row.
- **Rock that breaks when wet never dries faster than elapsed time** (F17, 2026-10-21):
  `maxDryingRate` caps each hour's drying at one hour for `rockGuide`'s `whenWet: 'fragile'`
  and for `unknown`. Changing a rock's `whenWet` changes its score, so check it against
  `crag-a-reference` first.
- **New rain adds to the water left in the rock** (#533, 2026-11-09, `drynessTrack`). The
  clock carries one figure, the drying hours still needed; a wetting hour turns it back into
  rain, adds the hour's rain and sizes it again. There is no storm total and no 24-hour gap:
  a shower after a partial dry-out never restarts the window and never erases a soak. Do not
  bring `model.ts`'s 24-hour storm grouping back.
- **Snow is water on the rock, and it lowers the score without blanking it** (owner,
  2026-12-09; 2026-12-16). The drying clock reads all of an hour's precipitation, snow
  included, at any temperature; the freeze lock keeps it on a frozen face. While it falls,
  only rain, and slush in air at `WET_SNOW_MIN_C` (0.5 °C) or warmer (owner, 2026-12-12),
  zeroes the hour (`WeatherHour.rain_mm`, `wettingShare` in `rainMedian.ts`). **Anything
  measurable falling that does not zero the hour caps it at `FALLING_MAX_SCORE` (59)**, one
  under Good (owner, 2026-12-16: Barn Bluff read 71 and Good under "Snowing now" at 28 °F,
  then Dry the hour it stopped; light rain under `FALLING_RAIN_MM` read 81 under "Raining
  now"). `WeatherHour.falling` names it: `snowing` for snow or a mix, `raining` for the rest,
  unknown kind included. The cap reads `precip_kind`'s rule, so the capped hour is the one the
  screen calls raining or snowing, and needs measurable water left after radar's check: an
  hour radar saw dry is not capped, unless the models call it snow (#787). Snow on the ground is its own factor,
  `snowFactorA` of `THERMAL_MODEL`'s `snow_depth_m`, from 1 down to `SNOW_FLOOR` at
  `SNOW_FULL_IN`, never 0, named `snow` in `held_back_by`. The weather model runs the
  melt: do not bring back a melt rate or a snow store of our own. Null depth reads as no snow.
- **Rain on rock that breaks when wet zeroes the hour** (owner, 2026-12-12, `finish` in
  `cragModel.ts`): from `WET_MM` of rain in the hour the rock reads Wet and scores 0, never
  Wet beside a climbable number. Sandstone read 62 and Wet under 5 mm/h of radar rain.
  Only the falling hours; the clock's own dent stands once it stops.
- **Every dry hour credits at least one hour of drying** (owner, 2026-11-02, `drynessTrack`):
  rock reads dry within its `MAX_HOURS` of real time after rain, however cool, still or humid
  the weather. It relaxes F17: fragile rock now dries at exactly elapsed time, and weather
  slows no rock's clock. Sandstone read Wet 17 three days after rain on 2026-10-31 while a
  friend stood at bone-dry rock. The walk's "soaked" first hour is worked off the same way.
  **Above freezing only** (below).
- **Water on a frozen face is ice** (owner, 2026-12-12, `drynessTrack`'s `faceC`): Barn
  Bluff read upper 70s the day after wet snow froze on it. A wall's face is its air plus the
  direct sun on it (`faceTemperatureC` of `sunWarmingC`: no skyline for Crag A's compass
  walls, skyline and trees for Wall A's). At or below `FREEZE_FACE_C` an hour dries at the
  evaporative rate taken at the face, never the floor, and not at all at
  `ICE_SATURATION_SHARE` of ice saturation; an unknown face is frozen. The water left at the
  thaw still needs its hours. **The series' assumed first-hour soak never freezes** (#176,
  #787): the clock carries it apart from real water, the floor works it off frozen or not, and
  only the water above it turns to ice, so rain we never saw cannot read as frozen Wet and a
  0.06 mm trace freezes as a trace, not as the soak. Rain past a full soak displaces it. Ice
  never prolongs a gap's withholding. **The crag's score stays Crag A's median**: the freeze shows
  per wall on the sun and shade line, never by letting the best wall stand in for the crag.
- **Condensation is not scored** (owner, 2026-11-27, superseding 2026-11-02's half-score
  floor). It halved Sandstone's forecast for a dry 44 °F day after a cold week (Saturday
  2026-11-28, read on 2026-11-27); both field
  checks that met it found climbable rock; `compare:condensation-margin` found it docking
  2–8% of climbing hours, mostly wrongly, against measured surfaces under the dew point in
  0–2% (none in summer). Sticky air is the humidity penalty's. **Bring it back only with a
  measurement that it predicts wet rock.** What remains is published, wall by wall
  (`condensationMarginA`): each wall's margin is `T_mass + gain − dew`, where `gain` is
  that wall's solar gain lagged like `T_surface` (`diagnostics.solar_gain_c`, #534). Never
  `T_surface − air`: the lagged surface trails the air, so that term chilled every warming
  morning and warmed every evening. Crag A's and Wall A's
  `condensation_margin_c` and `friction.condensing` are the median wall's (Crag A's eight,
  Wall A's one). Since 2026-11-28 no surface draws or says them (`readings.md`): the API
  still publishes them for the comparison harnesses. **`shade_margin_c` is the one margin a
  surface reads** (owner, 2026-11-29, #713): `T_mass − dew` with no sun, Crag A's flat
  series' own margin, published on each hour for the damp word on a wall (`locations.md`). It
  is never scored and never feeds `held_back_by`. **The margin still gates the score**: no `T_mass` (too little
  history) or no measured sun withholds the hour, as it did when condensation was a factor.
- **Every factor ramp reaches its floor at its own band edge — no factor may step** (#148). A
  new factor or band gets a test that walks its input in tenths past both edges.
  `TEMP_BAND_C` no longer feeds any score; it only colours the client's temperature chart.
- **Every degradation path must withhold, never inflate** (#21, #32, #34). Any change to the
  score starts from *"what does this say when the inputs are missing"*, never from
  re-weighting (`scoring-findings.md` §6c).
- **Common sense is a test, not a hope** (owner, 2026-12-16: "there's a level of common sense
  that we need to have in play here"). `lib/runs/commonSense.test.ts` states outcomes a
  climber would, in plain words (snowing or raining now is never Good, fresh snow on a frozen
  face is not Dry, raining hard is 0), through the path `/hourly` takes. A scoring change that breaks
  a line is wrong unless the owner changes the line first. **Before adding a rule, ask
  whether it removes an exception or adds one**; a fix for one screen that opens another
  gets a line here first.
- **Do not rebuild the five-component scorer** (deleted 2026-10-01); git history has it.

## State machine: forecast window

- `0-6 days out`: Crag A's score from the `/hourly` readings, with p10/p90 bands
- `7-15 days out`: the 16-day ensemble outlook — weather only, no score (`trips.md`)
- Beyond the outlook: nothing. There are no stored climate normals.

---
paths:
  - "apps/api/src/lib/{weather,runs,alerts}/**"
  - "apps/api/src/routes/{cron,forecast,recentPrecip,radar,geocode,alerts,hourly}.ts"
  - "apps/api/src/scripts/**"
  - "apps/api/src/db/schema.ts"
  - "apps/miniapp/src/components/{BrowseAreas,DailyList,DetailView,LocationCard,OverviewTab,Precip,RainNowPill,SourcesFooter}*"
  - "apps/miniapp/src/components/{charts,trips}/**"
  - "apps/miniapp/src/hooks/{useCurrentPosition,useGeocode,useRecentPrecip,useWeather}*"
  - "apps/miniapp/src/lib/{feedback,forecast,format,hourlyDay,overview,precipHistory,radar,rememberedCards,rockReadings,scoreBreakdown,slimHeader,trips,cragWalls,wallLine}*"
  - "apps/miniapp/src/routes/{AddLocation,MapScreen,TripScreen}*"
  - "apps/miniapp/vercel.json"
---

# Weather fetches and stored runs

Upstream fetches, ensemble statistics, and how runs are stored, read and pruned.

## Weather fetches and stored runs

- **All four ensemble models are pooled, unweighted, and `model_sources` names only those
  that yielded arrays.** `ENSEMBLE_MODEL_SUFFIXES` maps model to key suffix — the suffix
  cannot be derived from the name, and a model added to `ENSEMBLE_MODELS` without it is
  silently ignored. A control run (no `_memberNN`) is a member.
- **One broken model must not take the ensemble down** (2026-10-13: ICON 500'd the whole
  four-model request and every forecast went blank). Every ensemble request goes through
  `fetchEnsembleBlock`: on a 5xx or network failure it asks each model alone, appends
  `ENSEMBLE_MODEL_SUFFIXES` (a one-model response has unsuffixed columns) and pools what
  answered; fewer than `MIN_ENSEMBLE_MODELS` (3) withholds. A 4xx or 429 does not fan out. The
  sources footer then names the models that answered, from `model_sources`. The same three apply
  to the four-model answer itself: fewer with rain, no UTC offset (`offsetOf`) or no
  temperatures is refused, so the last good run stays.
- **A member missing any hour of a day is left out of that day** (`wholeMemberDays`), never
  summed as 0 mm. A figure no member reported is null, and shows as a dash.
- **`parseEnsemble` returns `by_model` beside the pooled days, through the same
  `computeDays`.** A model with precipitation but not all six variables goes in
  `partial_models`, never a row.
- **`temp_c_max`, `temp_c_min` and `wind_kmh_max` are the ensemble median of each member's
  own daily extreme — never a global `Math.max`.** Use `ensembleMedian` for anything read as
  a forecast. Humidity, dew point and shortwave stay means.
- **The chance of rain is `members_wet / member_count`, never `precipitation_probability`.**
  Wet is at or above `MEASURABLE_PRECIP_MM` (0.1 mm). `members_wet` null means unknown and
  withholds the probability.
- **A precipitation percentile may be drawn for one hour; it may never be added.**
  `precip_mm_mean` is the only precipitation figure that sums. p10/p90 shade one mark, never a
  step, day or header total; the mean often sits outside them, and that is not a fault.
- **Hourly precipitation is stamped at the end of its hour**, so a bar owns the hour before
  its timestamp; an instantaneous reading is centred. The charts place each mark inline,
  `valid_at - HOUR_MS` for an hour's span (`TodayChart.tsx`). Hourly's hours (`hourRows`) are the hour that
  starts at their label, so a row's chance, rain, sun and sky come from the stamp at its end
  (`lib/hourlyRows.ts`).
- **A rain amount on screen has a printed scale** (owner, 2026-10-30: the old chart's hidden
  scale made a trace look like a downpour). Precip's next 48 hours read in six-hour blocks
  from then until the WT6 UI Fix mockup (owner, 2026-12-06, `Next48Chart.tsx`): now the
  ensemble mean per hour as bars on a printed scale, the chance per hour as a line, and
  three figures over them, the total withheld over any unread hour.
  **Hourly prints rain per hour** (owner, 2026-11-24, superseding 2026-10-30's threes there;
  since 2026-12-09 `HourlyDay.tsx`): the hour read's Rain tile prints its inches as a figure,
  and the Rain lane draws only the chance, on its printed 0 to 100% scale, in the rain colour
  when the hour's mean is measurable. No bar is sized by an amount there.
- **A deterministic multi-model response labels its columns only while more than one model
  has coverage.** `parseDeterministicHourly` trusts a bare column only when exactly one model
  was requested; otherwise it reports `ambiguous` and `fetchDeterministicHourly` re-asks one
  model at a time.
- **`precipitation_probability` may be shared between models; `markSharedProbability`
  derives which.** The flag reaches `weather_runs.precip_prob_is_shared`, where null means
  unknown. No surface renders the column; a renderer that does must have
  `probability_is_shared` false.
- **`shortwave_wm2` has three states: a number, 0 (night, a measurement) and null (no
  answer).** Never `?? 0` on this path. On `/hourly` only as `sky.sun[].shortwave_wm2`
  (`THERMAL_MODEL`'s), read as a strength word, and drawn as Hourly's Sun lane on a printed
  0–500 W/m² scale (owner, 2026-12-10; stronger fills the cell).
- **`sunshine_s` is seconds of bright sun (direct ≥ 120 W/m², WMO) in the hour before the
  stamp; 0 is a dull hour, null no answer** (`weather_run_hours`, 2026-11-03). Every
  deterministic model answers it; it shares the shortwave horizon, so NBM and HRRR stop
  early. Rows stored before it existed are null, so a crag reads gaps until its next collect.
- **`gem_seamless`'s shortwave is ~3× too high past day 4 — it never feeds irradiance**
  (#155). The other three may be pooled only on a measured gain (#212, `scoring.md`).
- **An hour with no values at all is not stored**; a stored row keeps its nulls. **"This
  model does not reach this day" is decided on values, not rows**, excluding
  `precip_prob_pct`.
- **Every Open-Meteo call sets `timezone=auto`; "today" is the location's local day** (#33).
  `computeLiveForecast` returns `todayStr` and every caller uses it; use
  `localDateString(now, offset)`. **Never add `utc_offset_seconds` to an instant to get a
  local hour or day**: it is one offset, today's, for the whole answer, an hour off past a
  clock change. Read through `placeClockOf(response)` and `wallHourAt`/`wallDateAt`
  (`packages/types/src/placeClock.ts`), which ask the zone. The offset alone still turns the
  answer's own stamps into instants (`localTimeToUtc`). **The server marks `is_today`; the client never computes
  it** — a missing value is unknown, not `false`.
- **`fetchRecentHourlyPrecip` returns a forecast tail**; `GET /recent-precip/:locationId`
  cuts it with `trimToObservedHours` (`lib/weather/recentPrecipWindow.ts`). **A window's
  caption is measured, not requested** — derive the span from the timestamps received;
  `RecentPrecip.from_date` makes a miss read as "none in this window".
- **`GET /geocode/reverse` names a GPS fix** — Nominatim for the town (identifying
  User-Agent, two attempts, per its usage policy) and Open-Meteo for the terrain elevation,
  side by side. Either failing leaves its fields null; the client then falls back to
  "Current location" and no elevation. A known crag's name beats the town's. A phone's
  altitude is never used as elevation.
- **A stored run belongs to a place, not a location row.** `weather_runs.point_key` is
  `pointKeyForPlace` (`lib/runs/pointKey.ts`, the only spelling); `startCollection` fetches
  each distinct place once. No `location_id` on `weather_runs`, so `deleteLocationCascade`
  does not touch runs.
- **`collect-runs` stores trailing hours for `THERMAL_MODEL` only**, and so does a panel
  that found nothing stored — both through `lib/runs/deterministicFetch.ts`, so a new crag
  is read with history at once (#176). `TRAILING_DAYS` (7) is measured by
  `compare:trailing-days`. They come from `past_days` in their own request that asks for all four global models so the rain median has
  history; the median rides on its hours as `rain_median_mm`. **Adding a model to the
  trailing fetch is a storage decision** — check `check:runs-storage` first. Those past hours
  are the model's analysis, not observations.
- **`collect-runs` fetches a model only when Open-Meteo published since our copy**
  (`lib/weather/modelMetadata.ts`, `MODEL_SOURCES`). Every doubt fetches, including a copy
  `REFETCH_BACKSTOP_MS` (6 h) old and one taken within `SETTLE_MS` of a part's availability
  time (10 min, forecast host only), when it may still hold the run before. Non-empty `staleMetadata` or `unreadableMetadata` means
  the mapping needs updating. **At most `ENSEMBLE_FETCHES_PER_RUN` (8) ensembles per
  collection, oldest copy first** (#600): Open-Meteo weighs an ensemble by its members and
  limits per minute, and 13 at once lost 3 to 429s nearly every hour. The rest are
  `ensembleDeferred`, and the job runs at :00 and :30 so every point is reached each hour.
- **A panel reads the newest stored run per model, each with its own age** (#179).
  Freshness is `checked_at` (null reads as `fetched_at`). `lib/runs/latestRuns.ts` serves
  stored runs while any was checked inside `RUN_MAX_AGE_MINUTES`, keeps a model inside
  `STORED_MODEL_MAX_AGE_MINUTES`, and otherwise fetches live and writes back. Stored read and
  write-back are best effort. `HourlySeries.checked_at` is the freshness a screen prints.
- **The daily forecast is the stored ensemble run's own days** (`weather_runs.ensemble_daily`,
  read by `getEnsembleDaily`), not a second live fetch per request: `parseEnsemble`'s output
  from the request the hours came from, so the figures and the score cannot differ from a live
  fetch's. Under the rule above, **plus one: the run must start on the location's today** — a
  run fetched before local midnight reaches one day less far. A stored day missing a
  field, or holding a non-finite number, fetches live. A stored null is a figure no member
  reported: it is served as the gap it is, never as a number. Daily figures are **never rebuilt from
  `weather_ensemble_hours`** — the median of member maxima is not the max of hourly medians,
  and humidity is not stored there. `npm run check:forecast-stored` holds the round trip.
- **`weather_run_hours` and `weather_ensemble_hours` key off `run_id`**; `pruneWeatherRuns`
  and `deleteRunsForPoint` delete children first, driven by the parent rows. Never prune hours
  by their `valid_at`, which is a forecast time.
- **`radar_rain_hours` is observed rain, keyed by `radarKeyFor` (coordinates, no elevation)**
  and pruned by `valid_at` past `RADAR_RETENTION_MS` (8 days), which is right for an
  observation time. A null `precip_mm` is radar with no value at that cell, never 0. About
  24 rows per US crag a day.
- **`raw` holds the run's zone and nothing else**, `{ timezone }` (`runZone.ts`); no run has
  stored a payload since 2026-09-29. **Retention is 2 days** (`pruneRuns.ts`) because
  Neon's free tier capped the project at 512 MB. The cap is 1 GB now, and 2 days stays
  (audit decision 19, 2026-12-22).
- **Stored reads are batched by `batchReads`** (`lib/batchReads.ts`): calls made in one turn
  share one query, so `GET /list` costs the same queries for one crag as for thirteen. A new
  per-crag read on the list goes through it; `check:list-reads` counts them.
- **`readingsOnly` reads `THERMAL_MODEL`'s hours alone.** The other stored models come back with
  their ages and an empty `hours`, which is "not asked for", never "no data".

/**
 * **Stored runs → the v2 model's two readings.** Phase 3a of
 * `docs/handoffs/weatherteam6-scoring-model-handoff-v1.md`.
 *
 * Pure. Every input is data and every output is data, which is the only reason
 * any of this is reachable from the test suite — same rule as
 * `hourlySeries.ts`, which it sits beside.
 *
 * ## Three things this file exists to get right
 *
 * **1. The readings come from one model, and it is not necessarily the one on
 * screen.** `buildHourlySeries` picks its deterministic model by measured
 * coverage; irradiance may not be pooled or substituted (issue #155 —
 * `gem_seamless` reports shortwave ~3× too high past day 4). So the readings
 * are derived from `THERMAL_MODEL` alone and the response **names it**, because
 * a surface that attributed a reading to the model heading the weather columns
 * would be claiming something the data does not support (`defect-patterns.md`
 * §3). When that model did not answer at this point, there are no readings and
 * the reason says so — the weather columns are unaffected.
 *
 * **2. The history is used and then thrown away.** `T_mass` needs ~4 days of
 * trailing air temperature, so the model walks **every stored hour**, including
 * the past ones `collect-runs` now keeps. The published series is windowed to
 * today onward, so the past hours feed the calculation and never reach the
 * response.
 *
 * **3. Nothing is joined by position.** Readings are matched to hours by
 * instant. `hourlySeries.ts` builds its axis from the union of two sources and
 * this one from a single model's rows; positional alignment would hold until
 * the first hour one side dropped and then misattribute every reading after it
 * while still looking plausible. Same rule as the per-day score join in
 * `computeLiveForecast`.
 */
import {
  wallHourAt,
  type UtcOffset,
  CLIMB_HOURS_DEFAULT,
  MEASURABLE_PRECIP_MM,
  RAIN_SPLIT_MIN_SCORE,
  type PrecipKind,
  precipKindOf,
  rainNowIsCurrent,
} from '@weatherteam6/types'
import type {
  ClimbHours,
  ConditionsWindow,
  HourlyReading,
  RainSplit,
  HourlyReadings,
  PastReadingsDay,
  ReadingsDay,
  ReadingsUnavailableReason,
  RockHistoryHour,
  RockType,
} from '@weatherteam6/types'
import {
  bestWindow,
  type HourlyConditions,
  type FallingKind,
  type WeatherHour,
} from '../scoring/hourlyConditions.js'
import {
  dayRepresentative,
  evaluateCragA,
  heldBackBy,
  inClimbHours,
  type CragAHour,
  type TempRangeC,
} from '../scoring/cragModel.js'
import { localDateString } from '../weather/openMeteo.js'
import { MIN_RAIN_MODELS, RAIN_MODELS, loneModelRain, radarChecked, wettingShare } from '../weather/rainMedian.js'
import { MASS_TAU_HOURS } from '../scoring/rockThermal.js'
import { buildWallReadings, type ScoringWall } from './wallReadings.js'
import type { DeterministicRuns, ModelRun, RunHour } from './latestRuns.js'

/**
 * **The one model the thermal layer reads, and it is not a preference.**
 *
 * Issue #155, decided in Phase 1: `gem_seamless` reports shortwave ~3× too high
 * past day 4 — 2847 W/m² against GFS's 946 at the same hour, where the physical
 * surface maximum is near 1100 — and a mean across the four carries the error at
 * half weight. GFS is global, has the longest measured shortwave horizon (384 h)
 * and agrees with ECMWF and ICON.
 *
 * Changing this is a decision about which model's irradiance to trust, not a
 * configuration detail.
 */
export const THERMAL_MODEL = 'gfs_seamless'

/**
 * The minimum score an hour needs to be in a day's window.
 *
 * **A placeholder for a user preference, and labelled as one.** Layer 5 of the
 * handoff moves "the minimum readings that define a window" into
 * `user_preferences`, which is Phase 5. Until then every location uses the same
 * number and it is a judgement call: 60 is the bottom of `SCORE_BANDS.mostlyDry`
 * rather than a threshold invented for the purpose. Despite the band's name, the
 * score is dryness × grip, so an hour can miss 60 on dry rock when heat or damp
 * air cuts grip (a dry 75 °F hour at a 58 °F dew point scores 40).
 */
export const DEFAULT_WINDOW_MIN_SCORE = 60

export type BuildReadingsInput = {
  deterministic: DeterministicRuns
  /** The local dates the published series covers, in order. */
  dates: readonly string[]
  utcOffsetSeconds: UtcOffset
  rockType: RockType
  /**
   * The location itself — Crag A places its eight walls here. There is no
   * aspect or angle input: a location's score is its crag's, and a recorded
   * wall never replaces it (`evaluateWallA` scores walls, separately).
   */
  lat: number
  lon: number
  /**
   * Today's window and score count only the hours not yet over. An hour that
   * has passed stays in `hours` for the charts but cannot carry the day: at
   * 15:00 in the rain, a dry 10:00 is not today's answer.
   */
  now: Date
  windowMinScore?: number
  /** The reader's temperature range for friction (`user_preferences`); absent is Crag A's own. */
  range?: TempRangeC
  /** The local hours a day's score is read from (`user_preferences`, #401); absent is 8 am–6 pm. */
  climbHours?: ClimbHours
  /** The crag's lidar walls, scored one by one beside it (#445); absent or empty, none. */
  walls?: readonly ScoringWall[]
  /**
   * NOAA radar rain at the crag, keyed by the hour's end in epoch ms
   * (`loadRadarRain`). Absent or null: outside the US, not stored yet, or the
   * read failed. The clock then reads the median alone, or nothing at all when
   * the run carries no median (`loneModelRain`).
   */
  radarRain?: ReadonlyMap<number, number | null> | null
  /** Radar's live rate at the crag (`toWeatherHours`); absent or null, the hour covering now reads the median. */
  rainNow?: RainRateNow | null
  /**
   * Count each good day's weather models that leave the rock wet
   * (`ReadingsDay.rain_split`). Four more drying clocks, ~14 ms each, so only
   * `/hourly` asks; absent or false, the field is left off.
   */
  rainSplit?: boolean
}

const none = (reason: ReadingsUnavailableReason): HourlyReadings => ({
  model: null,
  rain_models: null,
  rain_radar: false,
  unavailable_reason: reason,
  hours: [],
  days: [],
  rock_history: [],
  yesterday_hours: [],
  past_days: [],
  walls: [],
})

/** The published projection of an evaluated hour — readings, measurements and the penalties' order, no factors. */
function toReading(h: CragAHour): HourlyReading {
  return {
    valid_at: h.valid_at,
    rock: h.rock,
    friction: h.friction,
    score: h.score,
    t_surface_c: h.t_surface_c,
    condensation_margin_c: h.condensation_margin_c,
    held_back_by: heldBackBy(h.diagnostics.penalties),
    rock_sun_shade: h.rock_sun_shade,
    shade_margin_c: h.shade_margin_c,
  }
}

/**
 * Radar's rain rate at the crag from the newest frame (`GET /rain-now`'s, one
 * place of it). `rate_mm_h` null is radar with no coverage there.
 */
export type RainRateNow = { valid_at: string; rate_mm_h: number | null }

const HOUR_MS = 3_600_000

/**
 * **How long a crag's readings wait for radar's live rate.** Fetching a cold
 * frame is an S3 listing then a download, each `fetchWithRetry` with its own
 * 45 s budget, one after the other: past the function's 60 s `maxDuration`
 * when NOAA's bucket stalls, and past `/list`'s 8 s part limit long before.
 * The stored runs are read beside it, so a few seconds costs nothing on the
 * common path (a warm frame answers at once). A judgement call.
 */
export const RAIN_NOW_WAIT_MS = 4_000

/**
 * The live rate, or null when it does not answer inside `limitMs` or fails:
 * the hour covering now then reads the median, as it did before the rate
 * existed. The work behind a timed-out wait is not cancelled; its frame still
 * lands in `mrmsRate`'s cache for the next request.
 */
export async function waitForRainNow(
  work: () => Promise<RainRateNow | null>,
  limitMs: number = RAIN_NOW_WAIT_MS,
  onMiss: (reason: 'timed_out' | 'failed', err?: unknown) => void = () => {},
): Promise<RainRateNow | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<'timed_out'>((resolve) => {
    timer = setTimeout(() => resolve('timed_out'), limitMs)
  })
  try {
    const outcome = await Promise.race([work(), deadline])
    if (outcome === 'timed_out') {
      onMiss('timed_out')
      return null
    }
    return outcome
  } catch (err) {
    onMiss('failed', err)
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** The live rate the clock may use, mm in the hour, or null: no frame, a stale one, no coverage or under measurable. */
export function liveRainMm(rainNow: RainRateNow | null, nowMs: number): number | null {
  if (rainNow === null || !rainNowIsCurrent(rainNow.valid_at, nowMs)) return null
  const r = rainNow.rate_mm_h
  return r !== null && Number.isFinite(r) && r >= MEASURABLE_PRECIP_MM ? r : null
}

/**
 * What falls in an hour for Crag A's cap: snow alone or a mix lands snow on the
 * face; anything else measurable, unknown included, reads as rain (`readings.md`).
 * Null under `MEASURABLE_PRECIP_MM` of the hour's water after radar's check.
 */
function fallingOf(kind: PrecipKind | null, precipMm: number | null): FallingKind | null {
  if (precipMm === null || !(precipMm >= MEASURABLE_PRECIP_MM)) return null
  return kind === 'snow' || kind === 'mix' ? 'snow' : 'rain'
}

/** The sorted hours with every hour missing between the first and the last put back, all its values null. */
function withGaps(hours: readonly RunHour[]): RunHour[] {
  const out: RunHour[] = []
  let next: number | null = null
  for (const h of hours) {
    const at = h.valid_at.getTime()
    for (let t = next ?? at; t < at; t += HOUR_MS) out.push({ ...EMPTY_HOUR, valid_at: new Date(t) })
    out.push(h)
    next = at + HOUR_MS
  }
  return out
}

const EMPTY_HOUR: Omit<RunHour, 'valid_at'> = {
  temp_c: null,
  dewpoint_c: null,
  humidity_pct: null,
  precip_mm: null,
  wind_kmh: null,
  wind_gust_kmh: null,
  wind_dir_deg: null,
  cloud_pct: null,
  precip_prob_pct: null,
  pressure_hpa: null,
  shortwave_wm2: null,
  sunshine_s: null,
  rain_median_mm: null,
  snow_median_mm: null,
  snow_depth_m: null,
}

/**
 * Why nothing in the window scored. Too short a run for `T_mass` fills in by
 * itself, so it alone may promise a wait; rain nobody could vouch for, or any
 * other missing figure, may not (S2-03).
 */
function unscoredReason(weather: readonly WeatherHour[]): ReadingsUnavailableReason {
  const measured = weather.filter((h) => h.air_temp_c !== null)
  const first = measured[0]
  const last = measured[measured.length - 1]
  if (first === undefined || last === undefined) return 'model_unavailable'
  const spanHours = (Date.parse(last.valid_at) - Date.parse(first.valid_at)) / HOUR_MS + 1
  return spanHours < 2 * MASS_TAU_HOURS ? 'insufficient_history' : 'model_unavailable'
}

/**
 * **The drying clock's rain is the global models' median** whenever the
 * run carries one (`lib/weather/rainMedian.ts`, issue #209). An hour the median
 * could not be formed for is a gap, and the clock withholds from it. A run with
 * no median at all (fewer than `MIN_RAIN_MODELS` answered) reads its own rain
 * whole, **raised by radar, and withholds everywhere radar should have looked
 * and did not** (`loneModelRain`, owner 2026-12-22): GFS alone calls wet rock
 * dry too often to score from. Never mixed hour by hour, so `rain_models` can
 * name one source.
 *
 * **An hour missing from the run is put back as a gap** (S2-02). The clock
 * walks hours by position, so a dropped one would vanish with its rain.
 *
 * **Radar then overrules the median where it can** (`radarChecked`, owner
 * 2026-11-02). Its veto is for the median alone, because that is what
 * `compare:mrms` measured the rule against. `byRadar` says whether any hour was decided by it.
 *
 * **The hour the screen calls now takes radar's live rate** (2026-12-12). Stored
 * radar lags the clock by about 1.6 hours and `radarChecked` needs two hours
 * past an hour, so the newest three or four hours always read the median: at
 * Barn Bluff on 2026-12-12 the median's 0.3 mm scored 62 under 1.5 mm/h of
 * radar rain. The rate of a current frame (`rainNowIsCurrent`) at or above
 * `MEASURABLE_PRECIP_MM` raises that one hour's rain to at least the rate, an
 * hour's worth: it can add rain, never remove it, so a dry hour is unchanged.
 * The hour is `readingNow`'s, the stamp nearest `nowMs`.
 *
 * **Snow wets the face as its water, at any temperature** (owner, 2026-12-16,
 * replacing 2026-12-09's rain-only clock and 2026-12-12's 0.5 °C wet-snow line:
 * Barn Bluff read Dry the hour 28 °F snow stopped). The freeze lock keeps it on
 * a frozen face. `rain_mm` is what falls as rain would (`wettingShare`: rain,
 * and slush above `WET_SNOW_MIN_C`), for the hour it falls: that zeroes the
 * hour, colder snow only caps it. Radar's rate reads snow as its
 * water too, so the split is taken after the rate goes in.
 */
export function toWeatherHours(
  model: ModelRun,
  radar: ReadonlyMap<number, number | null> | null,
  rainNow: RainRateNow | null,
  nowMs: number,
): { hours: WeatherHour[]; byRadar: boolean } {
  const median = model.rain_models !== null
  const radarAt = (ms: number) => radar?.get(ms)
  const liveMm = liveRainMm(rainNow, nowMs)
  const lone = median ? null : loneModelRain(radar, nowMs)
  // Nearest stamp, the earlier at half past exactly, as `readingNow` breaks the tie.
  const nowStamp = Math.ceil(nowMs / HOUR_MS - 0.5) * HOUR_MS
  let byRadar = false
  const hours = withGaps([...model.hours].sort((a, b) => a.valid_at.getTime() - b.valid_at.getTime()))
    .map((h) => {
      let precip_mm = median ? h.rain_median_mm : h.precip_mm
      if (lone !== null) {
        const checked = lone(precip_mm, h.valid_at.getTime())
        precip_mm = checked.precip_mm
        byRadar ||= checked.byRadar
      }
      if (median && radar !== null) {
        const checked = radarChecked(precip_mm, h.valid_at.getTime(), radarAt, h.snow_median_mm)
        precip_mm = checked.precip_mm
        byRadar ||= checked.byRadar
      }
      if (liveMm !== null && precip_mm !== null && h.valid_at.getTime() === nowStamp && liveMm > precip_mm) {
        precip_mm = liveMm
        byRadar = true
      }
      // Snow wets the face as its water (2026-12-16); only rain, and slush above
      // freezing (2026-12-12), zeroes the hour it falls. Radar reads snow as its
      // water too, so the split is taken after radar has had its say.
      const rain_mm = precip_mm !== null ? precip_mm * wettingShare(h.rain_median_mm, h.snow_median_mm, h.temp_c) : precip_mm
      return {
        valid_at: h.valid_at.toISOString(),
        air_temp_c: h.temp_c,
        dewpoint_c: h.dewpoint_c,
        wind_kmh: h.wind_kmh,
        cloud_pct: h.cloud_pct,
        shortwave_wm2: h.shortwave_wm2,
        precip_mm,
        rain_mm,
        snow_depth_m: h.snow_depth_m ?? null,
        // The same rule as the reading's `precip_kind`, so the capped hour is the one the screen calls
        // raining or snowing, and only where water still lands once radar has had its say (a dry hour radar confirmed is not capped).
        falling: fallingOf(precipKindOf(h.rain_median_mm, h.snow_median_mm), precip_mm),
      }
    })
  return { hours, byRadar }
}

/**
 * The rock's state for the hours before the window — walked for `T_mass` and,
 * until the Precip tab wanted them, thrown away. Rock state only.
 *
 * **An hour is published only once its state no longer rests on the walk's
 * starting assumption.** The drying clock begins the walk soaked — "it just
 * rained" — because it cannot see further back. An hour is known when the walk
 * from rock dry before the series reads it the same (`CragAHour.start_free`):
 * any true start lies between the two. Until #787 the first 0.5 mm hour marked
 * everything after it known, from before #533, when rain reset the clock; since
 * #533 rain adds to what is left, so a shower on the assumed soak still rests
 * on it. Measured on the first fixture: without this, the first days of every
 * history read wet.
 */
function pastHours(
  evaluated: readonly CragAHour[],
  weather: readonly WeatherHour[],
  input: BuildReadingsInput,
): { hour: CragAHour; weather: WeatherHour | undefined; date: string; rockKnown: boolean }[] {
  const firstDate = input.dates[0]
  if (firstDate === undefined) return []
  const weatherAt = new Map(weather.map((w) => [w.valid_at, w]))
  const out: { hour: CragAHour; weather: WeatherHour | undefined; date: string; rockKnown: boolean }[] = []
  for (const h of evaluated) {
    const date = localDateString(new Date(h.valid_at), input.utcOffsetSeconds)
    if (date >= firstDate) break
    out.push({ hour: h, weather: weatherAt.get(h.valid_at), date, rockKnown: h.rock !== null && h.start_free })
  }
  return out
}

function historyRock(past: ReturnType<typeof pastHours>): RockHistoryHour[] {
  return past.map((p) => ({ valid_at: p.hour.valid_at, rock: p.rockKnown ? p.hour.rock : null }))
}

/**
 * The local day before the window, as full readings, for the forecast check
 * entered the next day (`HourlyReadings.yesterday_hours`). An hour whose rock
 * rests on the walk's starting guess is left out, never published as read.
 */
function yesterdayHours(past: ReturnType<typeof pastHours>, firstDate: string | undefined): HourlyReading[] {
  if (firstDate === undefined) return []
  const dayMs = Date.parse(`${firstDate}T00:00:00Z`)
  if (!Number.isFinite(dayMs)) return []
  const yesterday = new Date(dayMs - 86_400_000).toISOString().slice(0, 10)
  return past.filter((p) => p.date === yesterday && p.rockKnown).map((p) => toReading(p.hour))
}

/**
 * Each whole day before the window, read by the forecast's own day rule
 * (`dayRepresentative`) over every one of its hours. A day the walk began
 * inside is not whole and is left out.
 */
function pastDays(
  past: ReturnType<typeof pastHours>,
  weather: readonly WeatherHour[],
  utcOffsetSeconds: UtcOffset,
  climbHours: ClimbHours,
): PastReadingsDay[] {
  // A past day's rain is its rain, as the screen names it; the snow in it is not called rain.
  const rainAt = new Map(weather.map((w) => [Date.parse(w.valid_at), w.rain_mm === undefined ? w.precip_mm : w.rain_mm]))
  const byDate = new Map<string, typeof past>()
  for (const p of past) byDate.set(p.date, [...(byDate.get(p.date) ?? []), p])

  const days: PastReadingsDay[] = []
  for (const [local_date, hours] of byDate) {
    const localHour = (p: (typeof hours)[number]): number =>
      wallHourAt(Date.parse(p.hour.valid_at), utcOffsetSeconds) ?? NaN
    // Whole: midnight to 23:00 with every hour between, whatever a clock change makes of the count.
    const first = hours[0]
    const last = hours[hours.length - 1]
    if (first === undefined || last === undefined || localHour(first) !== 0 || localHour(last) !== 23) continue
    if (Date.parse(last.hour.valid_at) - Date.parse(first.hour.valid_at) !== (hours.length - 1) * 3_600_000) continue
    const daytime = hours.filter((p) => localHour(p) >= climbHours.first && localHour(p) <= climbHours.last)
    const readable = daytime.every((p) => p.rockKnown)
    const best = readable ? dayRepresentative(daytime.map((p) => p.hour), utcOffsetSeconds, climbHours) : null
    // Rain is stamped at the end of its hour: the day's is 01:00 through the next midnight.
    const rain = hours.map((p) => rainAt.get(Date.parse(p.hour.valid_at) + 3_600_000) ?? null)
    const temps = hours.map((p) => p.weather?.air_temp_c ?? null)
    const whole = <T>(xs: (T | null)[]): xs is T[] => xs.every((x) => x !== null)
    days.push({
      local_date,
      best: best === null ? null : toReading(best),
      rain_mm: whole(rain) ? rain.reduce((a, b) => a + b, 0) : null,
      temp_c_max: whole(temps) ? Math.max(...temps) : null,
      temp_c_min: whole(temps) ? Math.min(...temps) : null,
    })
  }
  return days
}

/**
 * The window's hours not yet over, by local date. Today counts only from the
 * hour covering now: an hour that has passed cannot carry the day.
 */
function openHoursByDate<H extends HourlyConditions>(hours: readonly H[], input: BuildReadingsInput): Map<string, H[]> {
  const inWindow = new Set(input.dates)
  const firstOpenHourMs = input.now.getTime() - 3_600_000
  const byDate = new Map<string, H[]>()
  for (const h of hours) {
    if (Date.parse(h.valid_at) <= firstOpenHourMs) continue
    const date = localDateString(new Date(h.valid_at), input.utcOffsetSeconds)
    if (!inWindow.has(date)) continue
    const list = byDate.get(date) ?? []
    list.push(h)
    byDate.set(date, list)
  }
  return byDate
}

/**
 * **Each good day's count of weather models that leave the rock wet**
 * (`ReadingsDay.rain_split`, owner 2026-11-02).
 *
 * The drying clock runs once per `RAIN_MODELS` model on the thermal model's
 * weather with that model's own rain, the run `compare:rain-spread` scored.
 * **Before today the rain stays the median**: the trailing week is stored only
 * as the median (`deterministicFetch.ts`), and those hours are each model's
 * analysis, where the four agree closely. A model's day counts only when its
 * own clock gave the day a score: a missing hour withholds that model, never
 * reads as dry. Fewer than `MIN_RAIN_MODELS` scored, and the day has no count.
 *
 * Skipped outright when no day scores `RAIN_SPLIT_MIN_SCORE`, the only days
 * a count is shown on.
 */
function addRainSplit(
  days: ReadingsDay[],
  weather: readonly WeatherHour[],
  input: BuildReadingsInput,
  climbHours: ClimbHours,
): void {
  const good = (d: ReadingsDay): boolean => (d.best?.score ?? -1) >= RAIN_SPLIT_MIN_SCORE
  for (const d of days) d.rain_split = null
  if (!days.some(good)) return
  const firstDate = input.dates[0]
  if (firstDate === undefined) return

  // Per date, one verdict per model that scored it: true is "rock not dry".
  const verdicts = new Map<string, boolean[]>()
  for (const name of RAIN_MODELS) {
    const run = input.deterministic.models.find((m) => m.model === name)
    if (run === undefined || !run.hours.some((h) => h.precip_mm !== null)) continue
    const own = new Map(run.hours.map((h) => [h.valid_at.getTime(), h.precip_mm]))
    const series = weather.map((w) => {
      const date = localDateString(new Date(w.valid_at), input.utcOffsetSeconds)
      // Each model's own precipitation, read whole as rain, as its clock always has (`scoring.md`).
      const mm = own.get(Date.parse(w.valid_at)) ?? null
      return date < firstDate ? w : { ...w, precip_mm: mm, rain_mm: mm }
    })
    const evaluated = evaluateCragA(series, {
      rockType: input.rockType,
      lat: input.lat,
      lon: input.lon,
      ...(input.range === undefined ? {} : { range: input.range }),
    })
    for (const [date, hours] of openHoursByDate(evaluated, input)) {
      const best = dayRepresentative(hours, input.utcOffsetSeconds, climbHours)
      if (best?.score == null || best.rock === null) continue
      verdicts.set(date, [...(verdicts.get(date) ?? []), best.rock.level !== 'dry'])
    }
  }

  for (const d of days) {
    const v = verdicts.get(d.local_date) ?? []
    if (!good(d) || v.length < MIN_RAIN_MODELS) continue
    const split: RainSplit = { wet: v.filter(Boolean).length, models: v.length }
    d.rain_split = split
  }
}

/**
 * Build the readings block for a published window.
 *
 * Returns a **reason** rather than an empty block when it cannot answer, so a
 * surface can say *"no reading"* for the right cause instead of rendering an
 * absence as a good day. `insufficient_history` means the thermal run came back
 * without the trailing hours `T_mass` needs. A new place is fetched with them
 * (`deterministicFetch.ts`, #176), so this is upstream returning less than was
 * asked for — a real state, not an error.
 */
export function buildHourlyReadings(input: BuildReadingsInput): HourlyReadings {
  const model = input.deterministic.models.find((m) => m.model === THERMAL_MODEL)
  if (model === undefined || model.hours.length === 0) return none('model_unavailable')

  // Crag A (`cragModel.ts`): the crag's score, whatever wall the location records.
  const { hours: weather, byRadar } = toWeatherHours(model, input.radarRain ?? null, input.rainNow ?? null, input.now.getTime())
  const evaluated = evaluateCragA(weather, {
    rockType: input.rockType,
    lat: input.lat,
    lon: input.lon,
    ...(input.range === undefined ? {} : { range: input.range }),
  })

  // Every hour, past and future, went into the calculation. Only the published
  // window comes back out.
  const inWindow = new Set(input.dates)
  const windowed = evaluated.filter((h) =>
    inWindow.has(localDateString(new Date(h.valid_at), input.utcOffsetSeconds)),
  )

  // `T_mass` refuses a series shorter than its own minimum span, and rain that
  // could not be vouched for withholds every hour. Neither is "the model says
  // this is a bad day", and each gets its own reason.
  if (!windowed.some((h) => h.score !== null)) return none(unscoredReason(weather))

  const minScore = input.windowMinScore ?? DEFAULT_WINDOW_MIN_SCORE
  const climbHours = input.climbHours ?? CLIMB_HOURS_DEFAULT
  const byDate = openHoursByDate(windowed, input)

  const days: ReadingsDay[] = input.dates.map((local_date) => {
    const dayHours = byDate.get(local_date) ?? []
    // Good hours are read inside the climbing hours, as the day's score is: over
    // the whole day, an evening run printed "Good 9p–11p" on a card whose strip
    // and score stop at 7 PM (owner, 2026-12-07).
    const climbable = dayHours.filter((h) => inClimbHours(h.valid_at, input.utcOffsetSeconds, climbHours))
    const window: ConditionsWindow | null = bestWindow(climbable, { score: minScore })

    /**
     * The day's representative hour is the worst hour of its best three-hour
     * daytime run (`dayRepresentative`), chosen server-side so no two surfaces
     * can pick differently. Its score is the day's score. The single best hour
     * it replaced let one mild 8 am hour carry a hot day.
     */
    const best = dayRepresentative(dayHours, input.utcOffsetSeconds, climbHours)

    return { local_date, window, best: best === null ? null : toReading(best) }
  })
  if (input.rainSplit === true) addRainSplit(days, weather, input, climbHours)

  const past = pastHours(evaluated, weather, input)
  const rock_history = historyRock(past)
  // What falls in each hour, by the same medians the clock read (owner, 2026-12-12: snow is not rain).
  const kindByStamp = new Map(model.hours.map((h) => [h.valid_at.toISOString(), precipKindOf(h.rain_median_mm, h.snow_median_mm)]))
  // Whether the score's own cap saw rain or snow falling, so the hero's "Raining now" is the hour the score capped.
  const fallingByStamp = new Map(weather.map((h) => [h.valid_at, h.falling ?? null]))

  return {
    model: THERMAL_MODEL,
    rain_models: model.rain_models === null ? [THERMAL_MODEL] : [...model.rain_models],
    rain_radar: byRadar,
    unavailable_reason: null,
    hours: windowed.map((h) => ({
      ...toReading(h),
      precip_kind: kindByStamp.get(h.valid_at) ?? null,
      falling: fallingByStamp.get(h.valid_at) ?? null,
    })),
    days,
    rock_history,
    yesterday_hours: yesterdayHours(past, input.dates[0]),
    past_days: pastDays(past, weather, input.utcOffsetSeconds, climbHours),
    walls: buildWallReadings({
      weather,
      walls: input.walls ?? [],
      rockType: input.rockType,
      dates: input.dates,
      utcOffsetSeconds: input.utcOffsetSeconds,
      now: input.now,
      climbHours,
      ...(input.range === undefined ? {} : { range: input.range }),
    }),
  }
}

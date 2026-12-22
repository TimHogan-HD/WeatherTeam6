/**
 * **The rain the drying clock reads: the hourly median of the four global
 * models**, not the thermal model's own precipitation (issue #209).
 *
 * `npm run compare:dryness` measured the choice against 17 ASOS rain gauges
 * over 90 days (re-run 2026-10-01, after three gauges stuck at zero were
 * dropped), each candidate driving the real Crag A clock against the clock
 * driven by the gauge. `gfs_seamless` alone, whose US hours are HRRR's, called
 * the rock dry during 56% of the daytime hours a gauge said it was still wet or
 * drying on quartzite and 41% on sandstone. The median of these four missed 25%
 * and 18%, and its worst gap to the best candidate on any rock type was the
 * smallest of all (0.046 Peirce). The price is more hours reading "drying" that
 * a gauge calls dry — the direction this model already chooses to be wrong in.
 *
 * **Global only.** HRRR and NBM stop at the US border, so a median including
 * them would be a different statistic at Kalymnos than at Red Rock. It would
 * also be worse: the median of all six missed 36% of wet quartzite hours and
 * 26-27% of wet sandstone and limestone hours, and scored per day (the app's
 * day score) it called more wet days dry than this one on every rock type.
 *
 * **Each model's rain is averaged over six hours first** (`RAIN_WINDOW`, issue
 * #324). A per-hour median keeps a shower only where the models agree on its
 * hour. Sandstone, 4 Oct 2026: three models forecast 4-10 mm the day before,
 * each in a different hour, and the median kept about 1 mm. The clock sizes the
 * drying window from the storm total, so it read Dry 100 on a wet day.
 * Averaging rather than summing keeps each storm's total. Scored per day (the
 * app's day score) against the same gauges at 0, 1 and 2 days' lead, it called
 * fewer wet days dry on every rock type at every lead. One day ahead, wet
 * quartzite days called dry went from 32% to 28%, sandstone from 20% to 16% and
 * limestone from 24% to 16%. The price is 1-4 points more dry days read as not
 * dry, and the combined score rose in 8 of 9 cells. A vote rule caught more wet
 * sandstone, at about 7 points more lost days.
 *
 * Irradiance is still never pooled (issue #155). This pools precipitation
 * alone, and the readings name the models it came from.
 */
import { MEASURABLE_PRECIP_MM, type RecentPrecip, type RecentPrecipHour } from '@weatherteam6/types'
import {
  GLOBAL_DETERMINISTIC_MODELS,
  SNOW_CM_PER_WATER_MM,
  type DeterministicResult,
  type RecentPrecipByModel,
} from './openMeteo.js'

export const RAIN_MODELS: readonly string[] = GLOBAL_DETERMINISTIC_MODELS

/**
 * Fewer models than this at an hour is a gap, not a median. With two, the
 * "median" is their mean and one wet model reads as half a shower everywhere.
 */
export const MIN_RAIN_MODELS = 3

export type RainMedian = {
  /** The `RAIN_MODELS` that answered at all, in `RAIN_MODELS` order. */
  models: string[]
  /** Keyed by `valid_at_local`. Null when fewer than `MIN_RAIN_MODELS` answered that hour. */
  byLocal: ReadonlyMap<string, number | null>
  /**
   * **The snow inside `byLocal`, as water, mm** (2026-12-09): the same models'
   * six-hour means of their `snowfall`, medianed the same way. All of it wets
   * the face; only the rest is rain (`liquidShare`). A median of its own, so it
   * need not be less than `byLocal`'s; null where fewer than `MIN_RAIN_MODELS`
   * answered snowfall.
   */
  snowByLocal: ReadonlyMap<string, number | null>
}

/**
 * **The share of an hour's precipitation that falls as rain**, 0-1, from the
 * stored medians. All of it wets the face (2026-12-16); this share is what
 * zeroes the hour it falls, as rain does and snow does not. Unknown snow is
 * rain, the direction to be wrong in: a run stored before the column, or an
 * hour too few models answered.
 */
export function liquidShare(totalMm: number | null, snowMm: number | null): number {
  if (totalMm === null || snowMm === null || !Number.isFinite(totalMm) || !Number.isFinite(snowMm)) return 1
  if (totalMm <= 0) return 1
  return Math.min(1, Math.max(0, 1 - snowMm / totalMm))
}

/**
 * **Snow falling at or above this air temperature is slush, and falls as rain
 * does** (owner, 2026-12-12: wet snow at 34 °F on Barn Bluff): it zeroes the
 * hour it falls in. Colder snow only caps that hour (`FALLING_MAX_SCORE`).
 * Either way all of it goes on the drying clock as water (2026-12-16).
 */
export const WET_SNOW_MIN_C = 0.5

/** The share of an hour's precipitation that falls as rain would: all of it in air at `WET_SNOW_MIN_C` or warmer, else `liquidShare`. */
export function wettingShare(totalMm: number | null, snowMm: number | null, airC: number | null): number {
  if (airC !== null && Number.isFinite(airC) && airC >= WET_SNOW_MIN_C) return 1
  return liquidShare(totalMm, snowMm)
}

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

/**
 * The hours each model's rain is averaged over before the median: three before
 * and two after, the window `compare:dryness` measured.
 */
export const RAIN_WINDOW = { before: 3, after: 2 } as const

/** `valid_at_local` moved by whole hours. Local stamps from one response share one offset. */
function shiftLocal(local: string, hours: number): string {
  return new Date(Date.parse(`${local}:00Z`) + hours * 3_600_000).toISOString().slice(0, 16)
}

/**
 * A model's mean rain over `RAIN_WINDOW` around `t`, or null when the model did
 * not answer at `t` itself, so a gap stays a gap rather than borrowing from its
 * neighbours. At the ends of a series the window holds only the hours there are.
 */
function windowMean(byLocal: ReadonlyMap<string, number | null>, t: string): number | null {
  if (byLocal.get(t) == null) return null
  let sum = 0
  let n = 0
  for (let o = -RAIN_WINDOW.before; o <= RAIN_WINDOW.after; o++) {
    const v = byLocal.get(shiftLocal(t, o))
    if (v == null) continue
    sum += v
    n++
  }
  return sum / n
}

/**
 * The per-hour median of `RAIN_MODELS`' six-hour means in one deterministic
 * response, or null when fewer than `MIN_RAIN_MODELS` of them answered at all.
 * `models` is for the `compare:*` harnesses that score another set; the app
 * always reads `RAIN_MODELS`.
 */
export function rainMedian(result: DeterministicResult, models: readonly string[] = RAIN_MODELS): RainMedian | null {
  const series = models.flatMap((name) => {
    const model = result.models.find((m) => m.model === name)
    if (!model || !model.hours.some((h) => h.precip_mm !== null)) return []
    return [
      {
        name,
        byLocal: new Map(model.hours.map((h) => [h.valid_at_local, h.precip_mm])),
        snowByLocal: new Map(
          model.hours.map((h) => [h.valid_at_local, h.snowfall_cm == null ? null : h.snowfall_cm / SNOW_CM_PER_WATER_MM]),
        ),
      },
    ]
  })
  if (series.length < MIN_RAIN_MODELS) return null

  const times = new Set(series.flatMap((s) => [...s.byLocal.keys()]))
  const byLocal = new Map<string, number | null>()
  const snowByLocal = new Map<string, number | null>()
  for (const t of times) {
    byLocal.set(t, medianOf(series.map((s) => windowMean(s.byLocal, t))))
    snowByLocal.set(t, medianOf(series.map((s) => windowMean(s.snowByLocal, t))))
  }
  return { models: series.map((s) => s.name), byLocal, snowByLocal }
}

/** The median of the values at least `MIN_RAIN_MODELS` models gave, else null. */
function medianOf(values: readonly (number | null | undefined)[]): number | null {
  const known = values.filter((v): v is number => v !== null && v !== undefined)
  return known.length >= MIN_RAIN_MODELS ? median(known) : null
}

/**
 * The Precip tab's record: **the same per-hour median the drying clock reads**,
 * so the rain a reader sees is the rain behind "Dryness". Before this the tab
 * drew Open-Meteo's `best_match` — HRRR in the US — which in the 2026-09-29
 * check against 14 ASOS gauges caught 43% of the gauges' wet hours and two
 * thirds of their total; this median caught 71%.
 *
 * An hour fewer than `MIN_RAIN_MODELS` models answered is left out: a gap,
 * never a dry hour. The liquid and snow parts are medians of their own, taken
 * only to say what kind of precipitation fell, so they need not add up to
 * `precip_mm`.
 */
export function recentPrecipMedian(fetched: RecentPrecipByModel): RecentPrecip {
  const answered = fetched.models.filter((m) => m.hours.length > 0)
  const byTime = new Map<string, RecentPrecipHour[]>()
  for (const m of answered) {
    for (const h of m.hours) {
      const list = byTime.get(h.valid_at_local)
      if (list === undefined) byTime.set(h.valid_at_local, [h])
      else list.push(h)
    }
  }

  const hours: RecentPrecipHour[] = []
  for (const [at, list] of [...byTime].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const precip = medianOf(list.map((h) => h.precip_mm))
    if (precip === null) continue
    hours.push({
      valid_at_local: at,
      precip_mm: precip,
      rain_mm: medianOf(list.map((h) => h.rain_mm)),
      snowfall_cm: medianOf(list.map((h) => h.snowfall_cm)),
    })
  }

  return {
    hours,
    utc_offset_seconds: fetched.utc_offset_seconds,
    time_zone: fetched.time_zone,
    from_date: fetched.from_date,
    models: hours.length > 0 ? answered.map((m) => m.model) : [],
  }
}

/**
 * **Radar overrules the median, cautiously** (owner, 2026-11-02, after #452).
 * `radarAt` is NOAA MRMS gauge-corrected hourly rain at the crag, keyed by the
 * hour's end in epoch ms; absent and null both mean "radar has nothing".
 *
 * - **Radar read under `MEASURABLE_PRECIP_MM` across the whole six hours the
 *   median averages** (`RAIN_WINDOW`): the hour is dry. This is the veto. It
 *   cuts the days the models' rain kept dry rock reading wet.
 * - **Unless the models call any of it snow** (`snow` above 0): the median
 *   stands (owner, 2026-12-21, #787). Radar under-reads snow. Where an airport
 *   reported snow with 0.2 mm or more in its gauge, the veto zeroed 18% of the
 *   hours, and wet or iced rock then read dry. Unknown snow keeps the veto.
 * - **Radar saw rain in that window:** the larger of radar's hour and the
 *   median. Radar alone misses light rain the gauges catch (#281, #282), so it
 *   may add rain but never take away the models' rain on a wet day.
 * - **Any hour of the window missing from radar:** the median, unchanged.
 *   Outside the US, before the radar is stored, and the newest three or four hours (whose
 *   window reaches past the newest radar hour) all read the median as before.
 *
 * Measured by `compare:mrms` on 14 Minnesota pairs over 30 days against the
 * airport gauges: lost days fell on every rock type (quartzite 4.5% to 2.9%,
 * sandstone 8.9% to 6.7%, limestone 5.5% to 5.0%) while missed wet rock moved
 * between -1.1 and +2.0 points. The snow exception is `compare:radar-snow`'s.
 *
 * Returns `byRadar` true when radar decided the hour, so the readings can say
 * the clock's rain was checked against it.
 */
export function radarChecked(
  median: number | null,
  validAtMs: number,
  radarAt: (ms: number) => number | null | undefined,
  /** The models' snow in the same hour, any unit: only whether there is some is read. Null is unknown. */
  snow: number | null,
): { precip_mm: number | null; byRadar: boolean } {
  if (median === null) return { precip_mm: null, byRadar: false }
  let total = 0
  for (let o = -RAIN_WINDOW.before; o <= RAIN_WINDOW.after; o++) {
    const v = radarAt(validAtMs + o * 3_600_000)
    if (v === null || v === undefined) return { precip_mm: median, byRadar: false }
    total += v
  }
  if (total < MEASURABLE_PRECIP_MM) {
    return snow !== null && snow > 0 ? { precip_mm: median, byRadar: false } : { precip_mm: 0, byRadar: true }
  }
  return { precip_mm: Math.max(radarAt(validAtMs)!, median), byRadar: true }
}

/**
 * **How far behind now the newest radar hour may be before radar counts as
 * missing.** NOAA publishes about 1.6 hours after the hour and the collection
 * runs hourly, so three hours is ordinary and a fourth is one missed run.
 */
export const RADAR_MAX_LAG_MS = 4 * 3_600_000

/**
 * **The clock's rain when too few models answered for a median**: the thermal
 * model's own, corrected by radar, or nothing where radar is missing (owner,
 * 2026-12-22). GFS alone called the rock dry in 41 to 56% of
 * the hours a gauge said it was not (`compare:dryness`), so it never scores
 * unchecked.
 *
 * - **Radar adds rain and never takes it away.** `radarChecked`'s veto was
 *   measured against the median, not against one model, and one model cannot
 *   say which of its rain is snow radar under-reads.
 * - **An hour radar should have reached and has no value for is a gap.**
 * - **Hours newer than radar's newest read the model alone**: radar cannot have
 *   seen them, the forecast included.
 * - **No radar at all, or none inside `RADAR_MAX_LAG_MS`, is no rain figure for
 *   any hour.** Outside the US that is always.
 */
export function loneModelRain(
  radar: ReadonlyMap<number, number | null> | null,
  nowMs: number,
): (ownMm: number | null, validAtMs: number) => { precip_mm: number | null; byRadar: boolean } {
  let newest = -Infinity
  for (const [ms, mm] of radar ?? []) if (mm !== null && ms > newest) newest = ms
  const usable = nowMs - newest <= RADAR_MAX_LAG_MS
  return (ownMm, validAtMs) => {
    if (!usable || ownMm === null) return { precip_mm: null, byRadar: false }
    if (validAtMs > newest) return { precip_mm: ownMm, byRadar: false }
    const seen = radar?.get(validAtMs) ?? null
    return seen === null ? { precip_mm: null, byRadar: false } : { precip_mm: Math.max(seen, ownMm), byRadar: true }
  }
}

/**
 * **The Precip tab's record, checked against radar the way the drying clock's
 * is** (issue #468). Without this the tab drew the models' median alone, so a
 * storm that passed ten miles off kept its bars and its "Last real rain" while
 * the score, which radar had already told the rock was dry, read Go.
 *
 * Each hour goes through `radarChecked` with the tab's own per-hour median, so
 * the veto and the "larger of the two" are the clock's rules. The clock applies
 * them to six-hour means and the tab to single hours (see `recentPrecipMedian`),
 * so a shower keeps its hour here. The snow that lifts the veto is averaged over
 * the clock's six hours all the same, so the two agree at a changeover from rain
 * to snow, unless the models disagree on which hour the snow starts.
 *
 * `valid_at_local` is turned back into the hour's end with the response's one
 * offset: Open-Meteo stamps a whole response with a single offset
 * (`shiftLocal`), so this is exact across a clock change. `radar` null (outside
 * the grid, or the read failed) returns `recent` unchanged, with `rain_radar`
 * false.
 *
 * An hour radar changed carries the median as `model_precip_mm`. A vetoed hour
 * reads 0 throughout, its kind included; an hour radar raised keeps the
 * median's rain and snow, which say only what kind fell.
 */
export function radarCheckedRecent(
  recent: RecentPrecip,
  radar: ReadonlyMap<number, number | null> | null,
): RecentPrecip {
  if (radar === null) return { ...recent, rain_radar: false }
  const offsetMs = (Number.isFinite(recent.utc_offset_seconds) ? recent.utc_offset_seconds : 0) * 1000
  const radarAt = (ms: number) => radar.get(ms)
  const snowByLocal = new Map(recent.hours.map((h) => [h.valid_at_local, h.snowfall_cm ?? null]))
  let byRadar = false
  const hours = recent.hours.map((h): RecentPrecipHour => {
    const endMs = Date.parse(`${h.valid_at_local}:00Z`) - offsetMs
    if (!Number.isFinite(endMs)) return h
    const checked = radarChecked(h.precip_mm, endMs, radarAt, windowMean(snowByLocal, h.valid_at_local))
    byRadar ||= checked.byRadar
    const mm = checked.precip_mm
    if (!checked.byRadar || mm === null || mm === h.precip_mm) return h
    if (mm === 0) return { ...h, precip_mm: 0, rain_mm: 0, snowfall_cm: 0, model_precip_mm: h.precip_mm }
    return { ...h, precip_mm: mm, model_precip_mm: h.precip_mm }
  })
  return { ...recent, hours, rain_radar: byRadar }
}

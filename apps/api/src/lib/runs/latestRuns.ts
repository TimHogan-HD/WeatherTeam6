import { placeClockOf } from '@weatherteam6/types'
import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { weatherEnsembleHours, weatherRunHours, weatherRuns } from '../../db/schema.js'
import { batchReads } from '../batchReads.js'
import { describeError } from '../http.js'
import { logger } from '../logger.js'
import {
  DETERMINISTIC_MODELS,
  fetchEnsembleRun,
  localDateString,
  localTimeToUtc,
  type DailyForecast,
  type EnsembleHour,
  type ForecastLocation,
  type HourlyPoint,
  type OpenMeteoResult,
  type RewetDay,
} from '../weather/openMeteo.js'
import type { RainMedian } from '../weather/rainMedian.js'
import { fetchForecastOnlyRuns, fetchThermalRun, type FetchedRuns } from './deterministicFetch.js'
import { THERMAL_MODEL } from './hourlyReadings.js'
import { pointKeyForPlace } from './pointKey.js'
import { zoneFromColumn } from './runZone.js'
import { ENSEMBLE_RUN_MODEL, storeDeterministicRun, storeEnsembleRun } from './storeRun.js'

/**
 * The read side of `weather_runs` — what a panel renders from.
 *
 * A panel is redrawn on **every** button tap: paging a day, switching a model,
 * changing the interval or the units all re-render from scratch. Fetching six
 * models and 143 ensemble members again for each of those would put an upstream
 * round trip inside a tap the client abandons at ~15 seconds, so a stored run
 * younger than `RUN_MAX_AGE_MINUTES` is used as-is and the age is printed on the
 * panel.
 *
 * When there is no fresh run — no cron registered yet, a location added since
 * the last collection, an ad-hoc point — the fetch happens here and the result
 * is written back. That write is **best effort**: a panel that rendered real
 * upstream data must not fail because the row could not be stored.
 *
 * Hours come back keyed by a real UTC instant rather than Open-Meteo's local
 * wall-clock string, so the stored path and the live path are the same shape and
 * the renderers cannot tell them apart. `utc_offset_seconds` travels with them
 * for the local-day bucketing.
 */

/**
 * When the most recently checked stored model is older than this, the
 * collection is not running and a panel fetches live. `collect-runs` checks
 * every model hourly, so a healthy database always clears it.
 */
export const RUN_MAX_AGE_MINUTES = 60

/**
 * A stored model not checked within this is left out and named unavailable.
 *
 * **Longer than `RUN_MAX_AGE_MINUTES` on purpose (issue #179).** One model's
 * fetch failing in one collection must not blank it for the next hour while
 * the previous hour's copy is still sitting there — the rock readings hang off
 * a single model, and losing it withheld every score at the crag. Three hours
 * tolerates two missed collections; the age travels with the model.
 */
export const STORED_MODEL_MAX_AGE_MINUTES = 180

/**
 * One hour of one deterministic model, at a real instant.
 *
 * `rain_median_mm` is **not this model's rain** — see `ModelRun.rain_models`.
 */
export type RunHour = Omit<HourlyPoint, 'valid_at_local' | 'snowfall_cm'> & {
  valid_at: Date
  rain_median_mm: number | null
  /** The snow inside `rain_median_mm`, as water — see `RainMedian.snowByLocal`. */
  snow_median_mm: number | null
}

export type ModelRun = {
  readonly model: string
  /** Empty for a stored model the caller did not ask the hours of (`loadStoredDeterministic`'s `hoursOf`). */
  readonly hours: readonly RunHour[]
  /**
   * **`null` means unknown, not "no".** A stored row that predates the flag, or
   * any run whose response did not answer the question, leaves it null, and a
   * renderer must then withhold the model's name from the probability column
   * rather than claim the field is that model's own.
   */
  readonly probability_is_shared: boolean | null
  /**
   * The models whose hourly median fills `rain_median_mm` — `THERMAL_MODEL`'s
   * run only. **Null means no median came with this run**: every other model,
   * and a thermal run whose fetch had fewer than `MIN_RAIN_MODELS` answer
   * (`loneModelRain` then reads the run's own rain, or withholds).
   */
  readonly rain_models: readonly string[] | null
  /** When this model's run was fetched from upstream. */
  readonly fetched_at: Date
  /** When this run was last confirmed the newest upstream — see `weather_runs.checked_at`. */
  readonly checked_at: Date
}

export type DeterministicRuns = {
  readonly models: readonly ModelRun[]
  /**
   * Requested models with nothing to show at this point — no coverage from a
   * live fetch, no stored run from the cache. **Named on the panel, never
   * dropped**: a model that silently disappears makes the table look like it
   * read everything it asked for.
   */
  readonly unavailable_models: readonly string[]
  readonly utc_offset_seconds: number
  /** The place's IANA zone; null when no run carried one, and the offset is then all there is. */
  readonly time_zone: string | null
  /**
   * The **oldest** `fetched_at` across `models` — **not** a model initialization
   * time. Models are fetched only when upstream changes, so this is routinely
   * hours old for a current forecast; `checked_at` is the freshness claim.
   */
  readonly fetched_at: Date | null
  /** The oldest `checked_at` across `models`: every one was current as of this. */
  readonly checked_at: Date | null
}

/**
 * One hour of the pooled ensemble, at a real instant.
 *
 * `members_wet` widens to nullable here and nowhere else: a freshly parsed hour
 * always has a wet count, but a stored row written before the column existed
 * does not, and **that is unknown rather than zero**. A 0 there would be a 0%
 * chance of rain nobody computed.
 */
export type EnsembleRunHour = Omit<EnsembleHour, 'valid_at_local' | 'members_wet'> & {
  valid_at: Date
  members_wet: number | null
}

export type EnsembleRuns = {
  readonly hours: readonly EnsembleRunHour[]
  readonly utc_offset_seconds: number
  /** The place's IANA zone; null when no run carried one, and the offset is then all there is. */
  readonly time_zone: string | null
  readonly fetched_at: Date | null
  readonly checked_at: Date | null
}

function cutoffFrom(now: Date, maxAgeMinutes: number): Date {
  return new Date(now.getTime() - maxAgeMinutes * 60_000)
}

/** A run with no `checked_at` was last known current when it was fetched. */
const checkedAt = sql<Date>`coalesce(${weatherRuns.checked_at}, ${weatherRuns.fetched_at})`

type StoredRunRow = {
  id: string
  model: string
  shared: boolean | null
  rain_models: string[] | null
  offset: number
  time_zone: string | null
  fetched_at: Date
  checked_at: Date
}

/**
 * The newest run of each model at each point that was checked at or after `at`.
 *
 * **Per model, not per batch.** Models are fetched only when upstream changes,
 * so one point's current runs carry different `fetched_at`s by design, and a
 * collection whose fetch failed for one model must not hide that model's
 * previous copy (issue #179). Each model carries its own age instead.
 */
function newestRuns(kind: 'deterministic' | 'ensemble'): (pointKey: string, at: number) => Promise<StoredRunRow[] | undefined> {
  return batchReads(async (pointKeys, at) => {
    const rows = await db
      .selectDistinctOn([weatherRuns.point_key, weatherRuns.model], {
        point_key: weatherRuns.point_key,
        id: weatherRuns.id,
        model: weatherRuns.model,
        shared: weatherRuns.precip_prob_is_shared,
        rain_models: weatherRuns.rain_models,
        offset: weatherRuns.utc_offset_seconds,
        raw: weatherRuns.raw,
        fetched_at: weatherRuns.fetched_at,
        checked_at: checkedAt,
      })
      .from(weatherRuns)
      .where(
        and(
          inArray(weatherRuns.point_key, pointKeys),
          eq(weatherRuns.kind, kind),
          gte(checkedAt, new Date(at)),
        ),
      )
      .orderBy(weatherRuns.point_key, weatherRuns.model, desc(weatherRuns.fetched_at))

    // A raw `sql` column comes back as the driver's string, not a Date.
    return groupBy(rows, (r) => r.point_key, ({ point_key: _point, raw, ...r }) => ({ ...r, time_zone: zoneFromColumn(raw), checked_at: new Date(r.checked_at) }))
  })
}
const newestDeterministic = newestRuns('deterministic')
const newestEnsemble = newestRuns('ensemble')

/** Rows by key, each key's in the order they came back. */
function groupBy<R, V>(rows: readonly R[], keyOf: (row: R) => string, valueOf: (row: R) => V): Map<string, V[]> {
  const out = new Map<string, V[]>()
  for (const row of rows) {
    const bucket = out.get(keyOf(row))
    if (bucket) bucket.push(valueOf(row))
    else out.set(keyOf(row), [valueOf(row)])
  }
  return out
}

/** Hours are read by run id alone, with no time bound. */
const NO_BOUND = 0

const runHours = batchReads(async (runIds) => {
  const rows = await db
    .select()
    .from(weatherRunHours)
    .where(inArray(weatherRunHours.run_id, runIds))
    .orderBy(asc(weatherRunHours.valid_at))
  return groupBy(rows, (h) => h.run_id, (h): RunHour => ({
    valid_at: h.valid_at,
    temp_c: h.temp_c,
    dewpoint_c: h.dewpoint_c,
    humidity_pct: h.humidity_pct,
    precip_mm: h.precip_mm,
    wind_kmh: h.wind_kmh,
    wind_gust_kmh: h.wind_gust_kmh,
    wind_dir_deg: h.wind_dir_deg,
    cloud_pct: h.cloud_pct,
    precip_prob_pct: h.precip_prob_pct,
    pressure_hpa: h.pressure_hpa,
    shortwave_wm2: h.shortwave_wm2,
    sunshine_s: h.sunshine_s,
    rain_median_mm: h.rain_median_mm,
    snow_median_mm: h.snow_median_mm,
    snow_depth_m: h.snow_depth_m,
  }))
})

const ensembleHours = batchReads(async (runIds) => {
  const rows = await db
    .select()
    .from(weatherEnsembleHours)
    .where(inArray(weatherEnsembleHours.run_id, runIds))
    .orderBy(asc(weatherEnsembleHours.valid_at))
  return groupBy(rows, (r) => r.run_id, (r): EnsembleRunHour => ({
    valid_at: r.valid_at,
    precip_mm_p10: r.precip_mm_p10,
    precip_mm_p50: r.precip_mm_p50,
    precip_mm_p90: r.precip_mm_p90,
    temp_c_p10: r.temp_c_p10,
    temp_c_p50: r.temp_c_p50,
    temp_c_p90: r.temp_c_p90,
    wind_kmh_p10: r.wind_kmh_p10,
    wind_kmh_p50: r.wind_kmh_p50,
    wind_kmh_p90: r.wind_kmh_p90,
    precip_mm_mean: r.precip_mm_mean,
    // A row stored before the column existed. Null is carried through as
    // unknown so the odds are withheld rather than shown as 0%.
    members_wet: r.members_wet,
    member_count: r.member_count,
    model_member_counts: asCounts(r.model_member_counts),
  }))
})

function oldest(dates: readonly Date[]): Date | null {
  let out: Date | null = null
  for (const d of dates) if (out === null || d.getTime() < out.getTime()) out = d
  return out
}

function newest(dates: readonly Date[]): Date | null {
  let out: Date | null = null
  for (const d of dates) if (out === null || d.getTime() > out.getTime()) out = d
  return out
}

/**
 * The newest stored run of each deterministic model checked at or after
 * `cutoff`, or `null` when there is none.
 *
 * Exported for `npm run check:weather-runs`, which is the only thing that can
 * see this at all: vitest never opens a connection, so the per-model
 * selection, the cutoff and the nulls surviving as nulls are invisible to the
 * test suite.
 *
 * `hoursOf` names the models whose hours the caller reads; every other model
 * comes back with its run and an empty `hours`, so the ages and
 * `unavailable_models` still say what is stored. Absent: every model's.
 */
export async function loadStoredDeterministic(
  pointKey: string,
  cutoff: Date,
  hoursOf?: readonly string[],
): Promise<DeterministicRuns | null> {
  const runs = (await newestDeterministic(pointKey, cutoff.getTime())) ?? []
  if (runs.length === 0) return null

  const wanted = runs.filter((r) => hoursOf === undefined || hoursOf.includes(r.model))
  const byRun = new Map(
    await Promise.all(wanted.map(async (r) => [r.id, await runHours(r.id, NO_BOUND)] as const)),
  )

  const models: ModelRun[] = runs.map((r) => ({
    model: r.model,
    hours: byRun.get(r.id) ?? [],
    probability_is_shared: r.shared,
    rain_models: r.rain_models,
    fetched_at: r.fetched_at,
    checked_at: r.checked_at,
  }))
  const present = new Set(models.map((m) => m.model))

  return {
    models,
    // Derived from what is actually stored. A model with no recent run was
    // either out of coverage or failing to fetch — both mean nothing can be
    // shown for it, which is what the panel says.
    unavailable_models: DETERMINISTIC_MODELS.filter((m) => !present.has(m)),
    utc_offset_seconds: runs[0]?.offset ?? 0,
    time_zone: runs.find((r) => r.time_zone !== null)?.time_zone ?? null,
    fetched_at: oldest(runs.map((r) => r.fetched_at)),
    checked_at: oldest(runs.map((r) => r.checked_at)),
  }
}

/**
 * Whether a stored read can be served without fetching: something in it was
 * checked inside `RUN_MAX_AGE_MINUTES`, so the collection is running. Models
 * checked earlier than that are still served, with their age.
 */
function collectionIsRunning(latestCheck: Date | null, now: Date): boolean {
  return latestCheck !== null && latestCheck.getTime() >= cutoffFrom(now, RUN_MAX_AGE_MINUTES).getTime()
}

/**
 * A stored read that fails is treated as nothing stored, so the caller fetches
 * live — the same tolerance the write-back already has. Without it a database
 * fault fails the whole request while a working upstream sits one call away.
 */
async function storedOrNull<T>(pointKey: string, load: () => Promise<T | null>): Promise<T | null> {
  try {
    return await load()
  } catch (err) {
    logger.warn(
      { pointKey, err: describeError(err) },
      '[latestRuns] could not read stored runs — fetching live',
    )
    return null
  }
}

/**
 * The newest deterministic run of each model for a point: stored while the
 * collection is running, fetched and written back otherwise.
 *
 * @throws {Error} only when the upstream fetch fails and there was nothing
 * stored inside `STORED_MODEL_MAX_AGE_MINUTES`. A storage failure is logged and
 * the live data is still returned.
 *
 * `hoursOf` limits a **stored** read to those models' hours
 * (`loadStoredDeterministic`). A live fetch still gets and stores every model.
 */
export async function getDeterministicRuns(
  point: ForecastLocation,
  now: Date = new Date(),
  hoursOf?: readonly string[],
): Promise<DeterministicRuns> {
  const pointKey = pointKeyForPlace(point)
  const stored = await storedOrNull(pointKey, () =>
    loadStoredDeterministic(pointKey, cutoffFrom(now, STORED_MODEL_MAX_AGE_MINUTES), hoursOf),
  )
  if (stored !== null && collectionIsRunning(newest(stored.models.map((m) => m.checked_at)), now)) {
    return stored
  }

  // The same two requests `collect-runs` makes, so a place nobody has
  // collected yet is stored with the thermal model's trailing history rather
  // than a run without it that the collection then treats as current (#176).
  // Either failing fails the read, as the single request it replaced did.
  let fetched: FetchedRuns[]
  try {
    fetched = await Promise.all([fetchThermalRun(point), fetchForecastOnlyRuns(point)])
  } catch (err) {
    // Older stored runs, each labelled with its own age, beat an error page.
    if (stored !== null) return stored
    throw err
  }

  for (const { result, rain } of fetched) {
    try {
      await storeDeterministicRun(pointKey, result, rain)
    } catch (err) {
      logger.warn(
        { pointKey, err: describeError(err) },
        '[latestRuns] could not persist a deterministic run — rendering it anyway',
      )
    }
  }

  const models: ModelRun[] = fetched.flatMap(({ result, rain }) =>
    result.models.map((m) => {
      const own = m.model === THERMAL_MODEL ? rain : null
      return {
        model: m.model,
        hours: toRunHours(m.hours, result.utc_offset_seconds, own),
        probability_is_shared: m.probability_is_shared,
        rain_models: own?.models ?? null,
        fetched_at: result.fetched_at,
        checked_at: result.fetched_at,
      }
    }),
  )
  const present = new Set(models.map((m) => m.model))
  // A request with no coverage answers with an offset of 0, not the place's.
  const answered = fetched.find(({ result }) => result.models.length > 0)

  return {
    models,
    unavailable_models: DETERMINISTIC_MODELS.filter((m) => !present.has(m)),
    utc_offset_seconds: answered?.result.utc_offset_seconds ?? 0,
    time_zone: answered?.result.time_zone ?? null,
    fetched_at: oldest(models.map((m) => m.fetched_at)),
    checked_at: oldest(models.map((m) => m.checked_at)),
  }
}

/**
 * An unparseable local timestamp drops its hour rather than becoming the epoch —
 * the same rule `storeRun` applies, so what is rendered live and what is
 * rendered from storage stay identical.
 */
function toRunHours(
  hours: readonly HourlyPoint[],
  utcOffsetSeconds: number,
  rain: RainMedian | null,
): RunHour[] {
  const out: RunHour[] = []
  for (const h of hours) {
    const valid_at = localTimeToUtc(h.valid_at_local, utcOffsetSeconds)
    if (valid_at === null) continue
    // Per-model snowfall is read only into the median, and never stored, so live and stored match.
    const { valid_at_local, snowfall_cm: _snowfall, ...values } = h
    out.push({
      valid_at,
      ...values,
      rain_median_mm: rain?.byLocal.get(valid_at_local) ?? null,
      snow_median_mm: rain?.snowByLocal.get(valid_at_local) ?? null,
    })
  }
  return out
}

/** The freshest stored ensemble run, or `null`. Exported for the acceptance script, as above. */
export async function loadStoredEnsemble(
  pointKey: string,
  cutoff: Date,
): Promise<EnsembleRuns | null> {
  const runs = (await newestEnsemble(pointKey, cutoff.getTime())) ?? []
  const run = runs.find((r) => r.model === ENSEMBLE_RUN_MODEL)
  if (!run) return null

  return {
    hours: (await ensembleHours(run.id, NO_BOUND)) ?? [],
    utc_offset_seconds: run.offset,
    time_zone: run.time_zone,
    fetched_at: run.fetched_at,
    checked_at: run.checked_at,
  }
}

/**
 * `jsonb` is `unknown` to the driver. Anything that is not a record of finite
 * numbers becomes an empty map — the counts name which models still reach an
 * hour, and a malformed value must not be able to name one that did not.
 */
function asCounts(value: unknown): Record<string, number> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const out: Record<string, number> = {}
  for (const [model, count] of Object.entries(value)) {
    if (typeof count === 'number' && Number.isFinite(count)) out[model] = count
  }
  return out
}

/**
 * The freshest ensemble run for a point, with the same stored-or-fetch rule.
 *
 * `members_wet` on a row that is `null` stays null all the way to the renderer:
 * "no wet count recorded" and "no member expects rain" are different facts and
 * only one of them is a 0% chance.
 *
 * @throws {Error} only when the upstream fetch fails with nothing stored inside
 * `STORED_MODEL_MAX_AGE_MINUTES`.
 */
export async function getEnsembleRuns(
  point: ForecastLocation,
  now: Date = new Date(),
): Promise<EnsembleRuns> {
  const pointKey = pointKeyForPlace(point)
  const stored = await storedOrNull(pointKey, () =>
    loadStoredEnsemble(pointKey, cutoffFrom(now, STORED_MODEL_MAX_AGE_MINUTES)),
  )
  if (stored !== null && collectionIsRunning(stored.checked_at, now)) return stored

  let run: Awaited<ReturnType<typeof fetchEnsembleRun>>
  try {
    run = await fetchEnsembleRun(point)
  } catch (err) {
    if (stored !== null) return stored
    throw err
  }

  try {
    await storeEnsembleRun(pointKey, run)
  } catch (err) {
    logger.warn(
      { pointKey, err: describeError(err) },
      '[latestRuns] could not persist an ensemble run — rendering it anyway',
    )
  }

  const offset = run.daily.utc_offset_seconds
  const hours: EnsembleRunHour[] = []
  for (const h of run.hours) {
    const valid_at = localTimeToUtc(h.valid_at_local, offset)
    if (valid_at === null) continue
    const { valid_at_local: _local, ...values } = h
    hours.push({ valid_at, ...values })
  }

  return {
    hours,
    utc_offset_seconds: offset,
    time_zone: run.daily.time_zone,
    fetched_at: run.fetched_at,
    checked_at: run.fetched_at,
  }
}

/** What `computeLiveForecast` reads from the ensemble: the pooled days, who made them, and the place's clock. */
export type EnsembleDaily = Pick<OpenMeteoResult, 'days' | 'model_sources' | 'utc_offset_seconds' | 'time_zone' | 'rewet'>

/**
 * Every figure a stored day must carry, a number or a null nobody measured. A `Record` so a field added to
 * `DailyForecast` is a compile error here rather than a stored day that passes
 * without it.
 */
const DAILY_NUMBERS: Record<Exclude<keyof DailyForecast, 'date'>, true> = {
  precip_mm_p10: true,
  precip_mm_p50: true,
  precip_mm_p90: true,
  temp_c_min: true,
  temp_c_max: true,
  wind_kmh_max: true,
  humidity_pct: true,
  dewpoint_c: true,
  shortwave_wm2: true,
}

/**
 * `jsonb` is `unknown` to the driver. A missing field or a non-finite
 * number rejects the whole value, and the caller fetches live. A null is a
 * figure no member reported (`computeDays`): it is kept, and shows as a dash.
 *
 * `rewet` feeds no score and no screen, so a run stored before it existed, or
 * one carrying a malformed entry, keeps its days and loses only that field.
 */
export function parseStoredDaily(
  value: unknown,
): Pick<OpenMeteoResult, 'days' | 'model_sources' | 'rewet'> | null {
  if (typeof value !== 'object' || value === null) return null
  const { days, model_sources, rewet } = value as { days?: unknown; model_sources?: unknown; rewet?: unknown }
  if (!Array.isArray(days) || days.length === 0) return null
  if (!Array.isArray(model_sources) || !model_sources.every((m) => typeof m === 'string')) return null
  for (const day of days as unknown[]) {
    if (typeof day !== 'object' || day === null) return null
    const d = day as Record<string, unknown>
    if (typeof d['date'] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d['date'])) return null
    for (const field of Object.keys(DAILY_NUMBERS)) {
      const n = d[field]
      if (n !== null && (typeof n !== 'number' || !Number.isFinite(n))) return null
    }
  }
  const parsed = { days: days as DailyForecast[], model_sources: model_sources as string[] }
  return isRewetDays(rewet) ? { ...parsed, rewet } : parsed
}

function isRewetDays(value: unknown): value is RewetDay[] {
  const count = (n: unknown): boolean => typeof n === 'number' && Number.isInteger(n) && n >= 0
  return (
    Array.isArray(value) &&
    value.every((d: unknown) => {
      if (typeof d !== 'object' || d === null) return false
      const r = d as Record<string, unknown>
      return (
        typeof r['local_date'] === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(r['local_date']) &&
        count(r['members_rewet']) &&
        count(r['member_count']) &&
        (r['member_count'] as number) > 0 &&
        (r['members_rewet'] as number) <= (r['member_count'] as number)
      )
    })
  )
}

const newestEnsembleDaily = batchReads(async (pointKeys, at) => {
  const rows = await db
    .selectDistinctOn([weatherRuns.point_key], {
      point_key: weatherRuns.point_key,
      daily: weatherRuns.ensemble_daily,
      offset: weatherRuns.utc_offset_seconds,
      raw: weatherRuns.raw,
      checked_at: checkedAt,
    })
    .from(weatherRuns)
    .where(
      and(
        inArray(weatherRuns.point_key, pointKeys),
        eq(weatherRuns.model, ENSEMBLE_RUN_MODEL),
        gte(checkedAt, new Date(at)),
      ),
    )
    .orderBy(weatherRuns.point_key, desc(weatherRuns.fetched_at))
  return new Map(rows.map((r) => [r.point_key, r]))
})

async function loadStoredEnsembleDaily(
  pointKey: string,
  cutoff: Date,
): Promise<{ daily: EnsembleDaily; checked_at: Date } | null> {
  const row = await newestEnsembleDaily(pointKey, cutoff.getTime())
  if (!row) return null
  const parsed = parseStoredDaily(row.daily)
  if (parsed === null) return null
  return {
    daily: { ...parsed, utc_offset_seconds: row.offset, time_zone: zoneFromColumn(row.raw) },
    checked_at: new Date(row.checked_at),
  }
}

/**
 * The pooled ensemble's daily figures for a point — stored by `collect-runs`
 * from the very response its hours came from, so the same `parseEnsemble`
 * output a live fetch would return, read in milliseconds rather than a second.
 *
 * Stored, under the same rule as `getEnsembleRuns`, **and only when the run
 * starts on the location's today.** A run fetched before local midnight starts
 * on a day already over and reaches one day less far than a live fetch, and
 * the Daily tab would lose its seventh day until the next collection. That run
 * is fetched past instead, and the fetch is stored for the next reader.
 *
 * @throws {Error} only when the upstream fetch fails and no stored run that
 * starts today was checked inside `STORED_MODEL_MAX_AGE_MINUTES`.
 */
export async function getEnsembleDaily(point: ForecastLocation, now: Date = new Date()): Promise<EnsembleDaily> {
  const pointKey = pointKeyForPlace(point)
  const loaded = await storedOrNull(pointKey, () =>
    loadStoredEnsembleDaily(pointKey, cutoffFrom(now, STORED_MODEL_MAX_AGE_MINUTES)),
  )
  const stored = loaded !== null && startsOn(loaded.daily, now) ? loaded : null
  if (stored !== null && collectionIsRunning(stored.checked_at, now)) return stored.daily

  let run: Awaited<ReturnType<typeof fetchEnsembleRun>>
  try {
    run = await fetchEnsembleRun(point)
  } catch (err) {
    if (stored !== null) return stored.daily
    throw err
  }

  try {
    await storeEnsembleRun(pointKey, run)
  } catch (err) {
    logger.warn(
      { pointKey, err: describeError(err) },
      '[latestRuns] could not persist an ensemble run — using it anyway',
    )
  }
  return run.daily
}

/**
 * The rewet days of the ensemble run `collect-runs` stored for a point, or null
 * when none was checked inside `STORED_MODEL_MAX_AGE_MINUTES`. **Never
 * fetches:** the trip recorder's caller must not wait on an upstream for a
 * figure no screen shows. A run fetched before local midnight still serves,
 * because each day is read by its own date.
 *
 * @throws {Error} when the read itself fails.
 */
export async function getStoredRewet(point: ForecastLocation, now: Date = new Date()): Promise<RewetDay[] | null> {
  const loaded = await loadStoredEnsembleDaily(
    pointKeyForPlace(point),
    cutoffFrom(now, STORED_MODEL_MAX_AGE_MINUTES),
  )
  return loaded?.daily.rewet ?? null
}

function startsOn(daily: EnsembleDaily, now: Date): boolean {
  const first = daily.days.reduce((min, d) => (d.date < min ? d.date : min), daily.days[0]?.date ?? '')
  return first === localDateString(now, placeClockOf(daily))
}

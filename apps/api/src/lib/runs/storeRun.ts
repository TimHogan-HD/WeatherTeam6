import { and, eq, inArray, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { weatherEnsembleHours, weatherRunHours, weatherRuns } from '../../db/schema.js'
import {
  localTimeToUtc,
  type DeterministicResult,
  type EnsembleHour,
  type EnsembleRun,
  type ModelHourly,
} from '../weather/openMeteo.js'
import type { RainMedian } from '../weather/rainMedian.js'
import { THERMAL_MODEL } from './hourlyReadings.js'
import { zoneColumn } from './runZone.js'

/**
 * Rows are written in chunks so one model's 384 hours never becomes a single
 * statement with thousands of bind parameters — Postgres caps those at 65535,
 * and a deterministic hour carries eleven columns.
 */
const INSERT_CHUNK = 400

function chunked<T>(rows: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size))
  return out
}

export type StoredRun = {
  run_id: string
  model: string
  hours: number
}

/**
 * An hour with no values at all is **not stored**.
 *
 * Open-Meteo pads every model's arrays out to the longest horizon in the
 * request, so a 54-hour HRRR run arrives with 330 empty trailing hours. An
 * absent row and an all-null row mean the same thing to every reader — no data
 * for that hour — and one of them costs 330 rows per run per model.
 */
function hasAnyValue(values: (number | null)[]): boolean {
  return values.some((v) => v !== null)
}

/**
 * Insert or update the parent run row and return its id.
 *
 * The unique key is `(point_key, model, fetched_at)`, so a cron that is retried
 * — or that overlaps itself — updates one row rather than accumulating
 * duplicates. `fetched_at` comes from the fetch, not from `now()`, which is what
 * makes the retry land on the same key.
 *
 * Called inside the same transaction as the run's hours: the row's `checked_at`
 * says the run is current, so a run row whose hours failed to land would be
 * served as complete and then confirmed by every collection until the backstop.
 */
async function upsertRun(
  executor: Pick<typeof db, 'insert'>,
  values: typeof weatherRuns.$inferInsert,
): Promise<string | null> {
  const inserted = await executor
    .insert(weatherRuns)
    // A run is current at the moment it is fetched.
    .values({ ...values, checked_at: values.fetched_at })
    .onConflictDoUpdate({
      target: [weatherRuns.point_key, weatherRuns.model, weatherRuns.fetched_at],
      set: {
        checked_at: sql`greatest(${weatherRuns.checked_at}, excluded."checked_at")`,
        kind: values.kind,
        utc_offset_seconds: values.utc_offset_seconds,
        model_elevation_m: values.model_elevation_m ?? null,
        precip_prob_is_shared: values.precip_prob_is_shared ?? null,
        rain_models: values.rain_models ?? null,
        ensemble_daily: values.ensemble_daily ?? null,
        raw: values.raw ?? null,
      },
    })
    .returning({ id: weatherRuns.id })

  return inserted[0]?.id ?? null
}

async function storeOneModel(
  model: ModelHourly,
  base: Omit<typeof weatherRuns.$inferInsert, 'model' | 'kind' | 'precip_prob_is_shared'>,
  utcOffsetSeconds: number,
  rain: RainMedian | null,
): Promise<StoredRun | null> {
  const rows: Omit<typeof weatherRunHours.$inferInsert, 'run_id'>[] = []
  for (const h of model.hours) {
    const valid_at = localTimeToUtc(h.valid_at_local, utcOffsetSeconds)
    const rain_median_mm = rain?.byLocal.get(h.valid_at_local) ?? null
    const snow_median_mm = rain?.snowByLocal.get(h.valid_at_local) ?? null
    // A timestamp that would not parse is a gap, not hour zero. Dropping the row
    // loses one hour; storing it under the epoch corrupts every window query.
    if (valid_at === null) continue

    const values = [
      h.temp_c,
      h.dewpoint_c,
      h.humidity_pct,
      h.precip_mm,
      h.wind_kmh,
      h.wind_gust_kmh,
      h.wind_dir_deg,
      h.cloud_pct,
      h.precip_prob_pct,
      h.pressure_hpa,
      // 0 W/m² at night is a value, not a gap — `hasAnyValue` tests against
      // null, so a night hour is kept on its own merits exactly as 0 mm of rain
      // is. It is also why this column is added here rather than left out: an
      // hour Open-Meteo answers with shortwave alone is a measured hour.
      h.shortwave_wm2,
      h.sunshine_s,
      h.snow_depth_m,
      // The other models' rain for an hour this one skipped: dropping the row
      // would drop that rain from the drying clock (S2-02).
      rain_median_mm,
      snow_median_mm,
    ]
    if (!hasAnyValue(values)) continue

    rows.push({
      valid_at,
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
      rain_median_mm,
      snow_median_mm,
      snow_depth_m: h.snow_depth_m,
    })
  }

  // The run row and its hours land together or not at all (see `upsertRun`).
  return db.transaction(async (tx) => {
    const runId = await upsertRun(tx, {
      ...base,
      model: model.model,
      kind: 'deterministic',
      precip_prob_is_shared: model.probability_is_shared,
      rain_models: rain?.models ?? null,
    })
    if (!runId) return null

    for (const chunk of chunked(rows, INSERT_CHUNK)) {
      await tx
        .insert(weatherRunHours)
        .values(chunk.map((row) => ({ ...row, run_id: runId })))
        // Same run, same hour, re-collected: overwrite rather than fail. The PK is
        // (run_id, valid_at), so this is the retry path, not a merge of two runs.
        .onConflictDoUpdate({
          target: [weatherRunHours.run_id, weatherRunHours.valid_at],
          set: {
            temp_c: sqlExcluded('temp_c'),
            dewpoint_c: sqlExcluded('dewpoint_c'),
            humidity_pct: sqlExcluded('humidity_pct'),
            precip_mm: sqlExcluded('precip_mm'),
            wind_kmh: sqlExcluded('wind_kmh'),
            wind_gust_kmh: sqlExcluded('wind_gust_kmh'),
            wind_dir_deg: sqlExcluded('wind_dir_deg'),
            cloud_pct: sqlExcluded('cloud_pct'),
            precip_prob_pct: sqlExcluded('precip_prob_pct'),
            pressure_hpa: sqlExcluded('pressure_hpa'),
            shortwave_wm2: sqlExcluded('shortwave_wm2'),
            sunshine_s: sqlExcluded('sunshine_s'),
            rain_median_mm: sqlExcluded('rain_median_mm'),
            snow_median_mm: sqlExcluded('snow_median_mm'),
            snow_depth_m: sqlExcluded('snow_depth_m'),
          },
        })
    }

    return { run_id: runId, model: model.model, hours: rows.length }
  })
}

/**
 * Persist one deterministic fetch — one `weather_runs` row **per model**, plus
 * that model's hours.
 *
 * Models the point does not reach are not stored: their absence is the coverage
 * signal, and `result.unavailable_models` is what names them to the caller. A
 * stored empty run would be indistinguishable from a model that answered with
 * nothing.
 *
 * `rain` is stored on `THERMAL_MODEL`'s run alone: it is the only run the
 * drying clock reads, and on any other it would sit under a model name it did
 * not come from.
 */
export async function storeDeterministicRun(
  point_key: string,
  result: DeterministicResult,
  rain: RainMedian | null = null,
): Promise<StoredRun[]> {
  const base = {
    point_key,
    fetched_at: result.fetched_at,
    utc_offset_seconds: result.utc_offset_seconds,
    model_elevation_m: result.model_elevation_m,
    raw: zoneColumn(result.time_zone),
  }

  const stored: StoredRun[] = []
  for (const model of result.models) {
    const one = await storeOneModel(
      model,
      base,
      result.utc_offset_seconds,
      model.model === THERMAL_MODEL ? rain : null,
    )
    if (one) stored.push(one)
  }
  return stored
}

/** Persist one ensemble fetch as a single run whose hours are percentiles. */
export async function storeEnsembleRun(
  point_key: string,
  run: EnsembleRun,
): Promise<StoredRun | null> {
  const rows: Omit<typeof weatherEnsembleHours.$inferInsert, 'run_id'>[] = []
  for (const h of run.hours) {
    const valid_at = localTimeToUtc(h.valid_at_local, run.daily.utc_offset_seconds)
    if (valid_at === null) continue
    // No members reported at this hour: every percentile is null and the row
    // would assert nothing. Past the 168h horizon that is most of them.
    if (h.member_count === 0) continue
    rows.push(ensembleRow(valid_at, h))
  }

  // The run row and its hours land together or not at all (see `upsertRun`).
  return db.transaction(async (tx) => {
    const runId = await upsertRun(tx, {
      point_key,
      model: ENSEMBLE_RUN_MODEL,
      kind: 'ensemble',
      fetched_at: run.fetched_at,
      utc_offset_seconds: run.daily.utc_offset_seconds,
      model_elevation_m: null,
      // Not applicable to an ensemble run, and null here means exactly that.
      precip_prob_is_shared: null,
      ensemble_daily: { days: run.daily.days, model_sources: run.daily.model_sources, rewet: run.daily.rewet },
      raw: zoneColumn(run.daily.time_zone),
    })
    if (!runId) return null

    for (const chunk of chunked(rows, INSERT_CHUNK)) {
      await tx
        .insert(weatherEnsembleHours)
        .values(chunk.map((row) => ({ ...row, run_id: runId })))
        .onConflictDoUpdate({
          target: [weatherEnsembleHours.run_id, weatherEnsembleHours.valid_at],
          set: {
            precip_mm_p10: sqlExcluded('precip_mm_p10'),
            precip_mm_p50: sqlExcluded('precip_mm_p50'),
            precip_mm_p90: sqlExcluded('precip_mm_p90'),
            temp_c_p10: sqlExcluded('temp_c_p10'),
            temp_c_p50: sqlExcluded('temp_c_p50'),
            temp_c_p90: sqlExcluded('temp_c_p90'),
            wind_kmh_p10: sqlExcluded('wind_kmh_p10'),
            wind_kmh_p50: sqlExcluded('wind_kmh_p50'),
            wind_kmh_p90: sqlExcluded('wind_kmh_p90'),
            precip_mm_mean: sqlExcluded('precip_mm_mean'),
            members_wet: sqlExcluded('members_wet'),
            member_count: sqlExcluded('member_count'),
            model_member_counts: sqlExcluded('model_member_counts'),
          },
        })
    }

    return { run_id: runId, model: ENSEMBLE_RUN_MODEL, hours: rows.length }
  })
}

function ensembleRow(
  valid_at: Date,
  h: EnsembleHour,
): Omit<typeof weatherEnsembleHours.$inferInsert, 'run_id'> {
  return {
    valid_at,
    precip_mm_p10: h.precip_mm_p10,
    precip_mm_p50: h.precip_mm_p50,
    precip_mm_p90: h.precip_mm_p90,
    temp_c_p10: h.temp_c_p10,
    temp_c_p50: h.temp_c_p50,
    temp_c_p90: h.temp_c_p90,
    wind_kmh_p10: h.wind_kmh_p10,
    wind_kmh_p50: h.wind_kmh_p50,
    wind_kmh_p90: h.wind_kmh_p90,
    precip_mm_mean: h.precip_mm_mean,
    members_wet: h.members_wet,
    member_count: h.member_count,
    model_member_counts: h.model_member_counts,
  }
}

/**
 * Record that each model's stored run is still the newest upstream, as of
 * `checkedAt`. Called by `collect-runs` for the models it skipped.
 *
 * Keyed on the exact `fetched_at` the skip decision was made against, so a run
 * written by a concurrent request in between is not the one confirmed.
 * `greatest` keeps an overlapping cron from moving the stamp backwards.
 */
export async function confirmRuns(
  point_key: string,
  runs: readonly { model: string; fetched_at: Date }[],
  checkedAt: Date,
): Promise<number> {
  let confirmed = 0
  for (const run of runs) {
    const updated = await db
      .update(weatherRuns)
      .set({ checked_at: sql`greatest(${weatherRuns.checked_at}, ${checkedAt})` })
      .where(
        and(
          eq(weatherRuns.point_key, point_key),
          eq(weatherRuns.model, run.model),
          eq(weatherRuns.fetched_at, run.fetched_at),
        ),
      )
      .returning({ id: weatherRuns.id })
    confirmed += updated.length
  }
  return confirmed
}

/**
 * The `model` value an ensemble run is stored under.
 *
 * `weather_runs.model` holds a deterministic model name for every other row, so
 * the ensemble needs a name that cannot collide with one. It is a constant
 * rather than a literal at each call site because the unique key depends on it.
 */
export const ENSEMBLE_RUN_MODEL = 'ensemble'

/**
 * The `excluded.<column>` reference an upsert's `SET` clause needs.
 *
 * Drizzle exposes this as `sql`, and building it once here keeps the two upserts
 * above readable. The column name is interpolated as a raw identifier, so it is
 * only ever called with the literals in this file.
 */
function sqlExcluded(column: string): ReturnType<typeof sql.raw> {
  return sql.raw(`excluded."${column}"`)
}

/**
 * Delete every run for a point that is older than the cutoff, children first.
 *
 * Exported for the acceptance script, which needs to clean up after itself
 * without reaching into three tables by hand.
 */
export async function deleteRunsForPoint(point_key: string): Promise<number> {
  return db.transaction(async (tx) => {
    const runs = await tx
      .select({ id: weatherRuns.id })
      .from(weatherRuns)
      .where(eq(weatherRuns.point_key, point_key))
    if (runs.length === 0) return 0

    const ids = runs.map((r) => r.id)
    await tx.delete(weatherEnsembleHours).where(inArray(weatherEnsembleHours.run_id, ids))
    await tx.delete(weatherRunHours).where(inArray(weatherRunHours.run_id, ids))
    await tx.delete(weatherRuns).where(eq(weatherRuns.point_key, point_key))
    return ids.length
  })
}

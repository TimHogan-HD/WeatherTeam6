import { desc, inArray } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { locations, weatherRuns } from '../../db/schema.js'
import { describeError } from '../http.js'
import { logger } from '../logger.js'
import {
  fetchAvailability,
  planCollection,
  staleSources,
  type CollectedModel,
  type CollectionPlan,
} from '../weather/modelMetadata.js'
import { UpstreamStatusError, fetchEnsembleRun, type ForecastLocation } from '../weather/openMeteo.js'
import { FORECAST_ONLY_MODELS, fetchForecastOnlyRuns, fetchThermalRun } from './deterministicFetch.js'
import { THERMAL_MODEL } from './hourlyReadings.js'
import { pointKeyForPlace } from './pointKey.js'
import { confirmRuns, storeDeterministicRun, storeEnsembleRun } from './storeRun.js'

export type CollectResult = {
  locations: number
  runsStored: number
  hoursStored: number
  /** Distinct places fetched. Fewer than `locations` when users saved the same crag. */
  points: number
  /**
   * Model runs not fetched because upstream had published nothing since our
   * copy, and stamped as still current instead.
   */
  runsConfirmed: number
  /** Point keys where every fetch attempted failed. Named so a partial run cannot read as a complete one. */
  failed: string[]
  /**
   * Point keys whose **deterministic** fetch failed while the ensemble succeeded,
   * and the reverse.
   *
   * **`failed` alone reported a half-collection as a clean run.** It counts only
   * locations where *both* upstreams failed, so on 2026-09-02 production logged
   * `locations: 5, runsStored: 5, hoursStored: 840, failed: 0` and answered
   * 200 — while every deterministic fetch had failed and the only thing stored
   * was the ensemble. A collection missing half its models is not a success, and
   * a summary that cannot say so is defect class 2: a failure state that reads
   * as one.
   *
   * A global model missing from an answer that did not throw counts too
   * (`missingModels`): a 200 with an error object or an empty block stored
   * nothing and read as clean until 2026-12-22.
   */
  deterministicFailed: string[]
  ensembleFailed: string[]
  /**
   * Point keys whose ensemble was due but left for the next collection, because
   * this one had asked for `ENSEMBLE_FETCHES_PER_RUN` already (#600). Not a
   * failure: the stored run stands, unconfirmed, and is the oldest in line next
   * time.
   */
  ensembleDeferred: string[]
  /**
   * Metadata sources whose last run is older than `STALE_AFTER_MS`, and those
   * that could not be read. **Either one means `MODEL_SOURCES` needs looking
   * at** — Open-Meteo has renamed datasets before, and a retired name reads as a
   * model that never publishes. The backstop keeps the forecast moving; this is
   * what says why it is refetching on a timer.
   */
  staleMetadata: string[]
  unreadableMetadata: string[]
  /**
   * Fetches made this collection, by kind, and how many of them ended on
   * Open-Meteo's rate limit (429) (#600). One per point per kind asked: a
   * fetch's retries, and the ensemble's one-model fallback, are inside it.
   *
   * **The failure lists cannot say how many were asked.** "4 ensembles failed"
   * is one in four points or every point asked, and Open-Meteo charges an
   * ensemble request for every member of every model, so the volume is the
   * question. cron-job.org keeps the reply for 37 hours where Hobby keeps
   * Vercel's logs for one, so the counts go in the reply.
   */
  fetches: Record<FetchKind, number>
  rateLimited: Record<FetchKind, number>
}

export type FetchKind = 'thermal' | 'forecastOnly' | 'ensemble'

const noFetches = (): Record<FetchKind, number> => ({ thermal: 0, forecastOnly: 0, ensemble: 0 })

/**
 * The most ensembles one collection asks Open-Meteo for (#600).
 *
 * Open-Meteo rate-limits per IP per minute and weighs an ensemble request by its
 * members, so a collection's ensembles all leave in one burst against one
 * minute's allowance. Measured in collect-runs' replies over 24 hours from
 * 2026-12-17 13:00 UTC: with 13 ensembles in the burst, 3 ended on a 429 in 19
 * of 21 hours (5 and 6 in the other two); with 3, none did. So about 10 fit
 * beside the deterministic fetches, and 8 leaves room for those to grow. The
 * rest wait for the next collection, which cron-job.org runs at :00 and :30, so
 * two collections cover 16 points an hour.
 */
export const ENSEMBLE_FETCHES_PER_RUN = 8

/**
 * Which due ensembles this collection fetches: the oldest stored copy first,
 * a point with none before any, then by key so the choice is stable.
 */
export function pickEnsembleFetches(
  due: readonly { key: string; fetchedAt: Date | null }[],
  limit: number = ENSEMBLE_FETCHES_PER_RUN,
): Set<string> {
  const age = (d: Date | null): number => (d === null ? -Infinity : d.getTime())
  const order = [...due].sort(
    (a, b) => age(a.fetchedAt) - age(b.fetchedAt) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  )
  return new Set(order.slice(0, Math.max(0, limit)).map((p) => p.key))
}

/**
 * Whether a fetch ended on an HTTP 429, anywhere down its `cause` chain: the
 * ensemble wraps `fetchWithRetry`'s `UpstreamStatusError` in its own message.
 */
export function isRateLimited(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e instanceof Error && depth < 5; e = e.cause, depth++) {
    if (e instanceof UpstreamStatusError && e.status === 429) return true
  }
  return false
}

/**
 * A collection as it stands, read while it may still be running.
 *
 * **`pending` is null until the points are known**, while the locations and
 * the model metadata are still being read: an empty list there would read as
 * "nothing left to do", and `points: 0` as "no locations" (defect class 2).
 * Once known, it names the points whose fetches have not settled, and the
 * counts cover only the points that have.
 */
export type CollectSnapshot = CollectResult & {
  complete: boolean
  pending: string[] | null
}

export type Collection = {
  /** Settles with the whole collection, as `collectWeatherRuns` returns it. */
  done: Promise<CollectResult>
  /** The counts so far, safe to call at any moment. */
  snapshot: () => CollectSnapshot
}

/** What one point stored, before it is counted into the collection. */
type PointOutcome = {
  runsStored: number
  hoursStored: number
  runsConfirmed: number
  deterministicOk: boolean
  ensembleOk: boolean
  /** Every fetch it attempted failed: the point goes in `failed`, not the partial lists. */
  allFailed: boolean
  fetches: Record<FetchKind, number>
  rateLimited: Record<FetchKind, number>
}

/** Each point's newest stored `fetched_at` per model. */
async function newestFetches(pointKeys: string[]): Promise<Map<string, Map<string, Date>>> {
  const rows = await db
    .selectDistinctOn([weatherRuns.point_key, weatherRuns.model], {
      point_key: weatherRuns.point_key,
      model: weatherRuns.model,
      fetched_at: weatherRuns.fetched_at,
    })
    .from(weatherRuns)
    .where(inArray(weatherRuns.point_key, pointKeys))
    .orderBy(weatherRuns.point_key, weatherRuns.model, desc(weatherRuns.fetched_at))

  const out = new Map<string, Map<string, Date>>()
  for (const r of rows) {
    const byModel = out.get(r.point_key) ?? new Map<string, Date>()
    byModel.set(r.model, r.fetched_at)
    out.set(r.point_key, byModel)
  }
  return out
}

/**
 * Collect and persist the runs that changed upstream, for every distinct place
 * a location is saved at.
 *
 * Invoked by `POST /api/cron/collect-runs` on an external schedule
 * (cron-job.org). There is no queue in this project and nothing can run on an
 * in-process timer — the API is one serverless function.
 *
 * **Only models whose upstream published since our copy are fetched.** The
 * metadata Open-Meteo publishes per dataset is read once for the whole
 * collection and does not count against the API limits; `planCollection`
 * decides per point, and a skipped model's stored run is stamped `checked_at`
 * so readers know it is still current. See `modelMetadata.ts` for the mapping
 * and its backstop.
 *
 * **Locations run under `Promise.allSettled`, never sequentially.**
 * `fetchWithRetry` sleeps 1s + 2s + 4s across its attempts, so a serial loop
 * multiplies an upstream outage by the number of locations and walks into the
 * function's `maxDuration: 60`. Concurrency is safe because each place writes
 * only its own `point_key`.
 *
 * Idempotent: the run row upserts on `(point_key, model, fetched_at)` and the
 * hours upsert on their primary key, so a retried or overlapping schedule leaves
 * one row per hour rather than duplicates. A confirmation only moves
 * `checked_at` forward.
 */
export function collectWeatherRuns(now: Date = new Date()): Promise<CollectResult> {
  return startCollection(now).done
}

/**
 * Start a collection and return it while it runs, so a caller with a deadline
 * shorter than the collection can report how far it got (`POST
 * /api/cron/collect-runs`, which cron-job.org abandons at 30 s). Each point is
 * counted into the result the moment it settles, not after the last one.
 */
export function startCollection(now: Date = new Date()): Collection {
  const result: CollectResult = {
    locations: 0,
    points: 0,
    runsStored: 0,
    hoursStored: 0,
    runsConfirmed: 0,
    failed: [],
    deterministicFailed: [],
    ensembleFailed: [],
    ensembleDeferred: [],
    staleMetadata: [],
    unreadableMetadata: [],
    fetches: noFetches(),
    rateLimited: noFetches(),
  }
  let pending: Set<string> | null = null
  let complete = false

  const done = runCollection(now, result, (keys) => {
    pending = keys
  }).then((r) => {
    complete = true
    return r
  })

  const snapshot = (): CollectSnapshot => ({
    ...result,
    failed: [...result.failed],
    deterministicFailed: [...result.deterministicFailed],
    ensembleFailed: [...result.ensembleFailed],
    ensembleDeferred: [...result.ensembleDeferred],
    staleMetadata: [...result.staleMetadata],
    unreadableMetadata: [...result.unreadableMetadata],
    fetches: { ...result.fetches },
    rateLimited: { ...result.rateLimited },
    complete,
    pending: pending === null ? null : [...pending],
  })

  return { done, snapshot }
}

async function runCollection(
  now: Date,
  result: CollectResult,
  onPlanned: (pending: Set<string>) => void,
): Promise<CollectResult> {
  const saved = await db
    .select({
      lat: locations.lat,
      lon: locations.lon,
      elevation_m: locations.elevation_m,
    })
    .from(locations)

  result.locations = saved.length

  if (saved.length === 0) {
    onPlanned(new Set())
    logger.info('[collectRuns] no locations to collect')
    return result
  }

  // Two users' copies of one crag are one place, fetched and stored once.
  const places = new Map<string, ForecastLocation>()
  for (const loc of saved) {
    const point: ForecastLocation = {
      lat: parseFloat(loc.lat),
      lon: parseFloat(loc.lon),
      elevation_m: loc.elevation_m === null ? null : parseFloat(loc.elevation_m),
    }
    places.set(pointKeyForPlace(point), point)
  }
  const points = [...places]
  result.points = points.length
  const pending = new Set(points.map(([key]) => key))
  onPlanned(pending)

  const [availability, stored] = await Promise.all([
    fetchAvailability(),
    newestFetches(points.map(([key]) => key)),
  ])
  result.staleMetadata = staleSources(availability.runs, now)
  result.unreadableMetadata = availability.unreadable

  // Each point is counted the moment it settles, so a snapshot taken while
  // others are still fetching reports the finished ones (`startCollection`).
  const fold = (
    key: string,
    entry: PromiseSettledResult<PointOutcome>,
  ): void => {
    pending.delete(key)
    if (entry.status === 'fulfilled') {
      result.runsStored += entry.value.runsStored
      result.hoursStored += entry.value.hoursStored
      result.runsConfirmed += entry.value.runsConfirmed
      for (const kind of Object.keys(result.fetches) as FetchKind[]) {
        result.fetches[kind] += entry.value.fetches[kind]
        result.rateLimited[kind] += entry.value.rateLimited[kind]
      }
      if (entry.value.allFailed) {
        result.failed.push(key)
        logger.error({ pointKey: key }, '[collectRuns] point failed: every fetch failed')
        return
      }
      // A location that stored *one* of its two runs is a partial collection,
      // and saying so is the whole point — see `CollectResult`.
      if (!entry.value.deterministicOk) result.deterministicFailed.push(key)
      if (!entry.value.ensembleOk) result.ensembleFailed.push(key)
      return
    }
    result.failed.push(key)
    logger.error(
      { pointKey: key, err: describeError(entry.reason) },
      '[collectRuns] point failed',
    )
  }

  // Planned for every point before any fetch, so the ensembles can be rationed
  // across them (`ENSEMBLE_FETCHES_PER_RUN`).
  const plans = new Map<string, CollectionPlan>(
    points.map(([key]) => [key, planCollection(stored.get(key) ?? new Map(), availability.runs, now)]),
  )
  const ensembleDue = [...plans]
    .filter(([, plan]) => plan.fetch.includes('ensemble'))
    .map(([key]) => ({ key, fetchedAt: stored.get(key)?.get('ensemble') ?? null }))
  const ensembleAsked = pickEnsembleFetches(ensembleDue)
  result.ensembleDeferred = ensembleDue.filter((p) => !ensembleAsked.has(p.key)).map((p) => p.key).sort()

  await Promise.all(
    points.map(async ([point_key, point]) => {
      const outcome = await collectPoint(point_key, point).then(
        (value) => ({ status: 'fulfilled', value }) as const,
        (reason: unknown) => ({ status: 'rejected', reason }) as const,
      )
      fold(point_key, outcome)
    }),
  )

  async function collectPoint(point_key: string, point: ForecastLocation): Promise<PointOutcome> {
    const plan = plans.get(point_key) ?? planCollection(stored.get(point_key) ?? new Map(), availability.runs, now)
    const wanted = new Set<CollectedModel>(plan.fetch)
    if (!ensembleAsked.has(point_key)) wanted.delete('ensemble')
    const others = FORECAST_ONLY_MODELS.filter((m) => wanted.has(m))

    // The three upstream calls are independent, and one failing must not
    // cost the others. A request that is not needed resolves to null.
    const [thermalRun, otherRuns, ensemble] = await Promise.allSettled([
      wanted.has(THERMAL_MODEL) ? fetchThermalRun(point) : null,
      others.length > 0 ? fetchForecastOnlyRuns(point, others) : null,
      wanted.has('ensemble') ? fetchEnsembleRun(point) : null,
    ])

    let runsStored = 0
    let hoursStored = 0
    let deterministicOk = true
    let ensembleOk = true
    // One entry per request made: true when it failed and stored nothing.
    const cameToNothing: boolean[] = []

    for (const [label, run] of [
      ['thermal', thermalRun],
      ['forecast-only', otherRuns],
    ] as const) {
      if (run.status === 'rejected') {
        deterministicOk = false
        cameToNothing.push(true)
        logger.warn(
          { pointKey: point_key, request: label, err: describeError(run.reason) },
          '[collectRuns] deterministic fetch failed',
        )
        continue
      }
      if (run.value === null) continue
      const storedRuns = await storeDeterministicRun(point_key, run.value.result, run.value.rain)
      runsStored += storedRuns.length
      hoursStored += storedRuns.reduce((acc, s) => acc + s.hours, 0)
      const { missing } = run.value
      cameToNothing.push(storedRuns.length === 0 && missing.length > 0)
      if (missing.length > 0) {
        deterministicOk = false
        logger.warn(
          { pointKey: point_key, request: label, missing: missing.join(',') },
          '[collectRuns] models missing from a deterministic answer',
        )
      }
      if (run.value.result.unavailable_models.length > 0) {
        logger.debug(
          { pointKey: point_key, unavailable: run.value.result.unavailable_models.join(',') },
          '[collectRuns] models with no coverage at this point',
        )
      }
    }

    if (ensemble.status === 'fulfilled') {
      if (ensemble.value !== null) {
        const storedRun = await storeEnsembleRun(point_key, ensemble.value)
        cameToNothing.push(storedRun === null)
        if (storedRun) {
          runsStored += 1
          hoursStored += storedRun.hours
        } else {
          ensembleOk = false
          logger.warn({ pointKey: point_key }, '[collectRuns] ensemble run was not stored')
        }
      }
    } else {
      ensembleOk = false
      cameToNothing.push(true)
      logger.warn(
        { pointKey: point_key, err: describeError(ensemble.reason) },
        '[collectRuns] ensemble fetch failed',
      )
    }

    // Stamped as of the metadata read: at that moment nothing newer existed.
    const runsConfirmed = await confirmRuns(point_key, plan.confirm, now)

    // Every request coming to nothing is a failure of the point, not a quiet
    // zero. A point with nothing to fetch attempted nothing and is fine.
    // Returned, not thrown, so its fetches and 429s are still counted.
    const allFailed = cameToNothing.length > 0 && cameToNothing.every(Boolean)

    const fetches = noFetches()
    const rateLimited = noFetches()
    for (const [kind, run] of [
      ['thermal', thermalRun],
      ['forecastOnly', otherRuns],
      ['ensemble', ensemble],
    ] as const) {
      if (run.status === 'fulfilled' && run.value === null) continue
      fetches[kind] += 1
      if (run.status === 'rejected' && isRateLimited(run.reason)) rateLimited[kind] += 1
    }

    return {
      runsStored,
      hoursStored,
      runsConfirmed,
      deterministicOk,
      ensembleOk,
      allFailed,
      fetches,
      rateLimited,
    }
  }

  const problems =
    result.failed.length +
    result.deterministicFailed.length +
    result.ensembleFailed.length +
    result.staleMetadata.length +
    result.unreadableMetadata.length
  const summary = {
    ...result,
    failed: result.failed.length,
    deterministicFailed: result.deterministicFailed.length,
    ensembleFailed: result.ensembleFailed.length,
    ensembleDeferred: result.ensembleDeferred.length,
    staleMetadata: result.staleMetadata.join(','),
    unreadableMetadata: result.unreadableMetadata.join(','),
  }
  // **A half-collection logs at warn, not info.** It answered 200 and read as a
  // clean run for as long as nobody compared `hoursStored` against what a full
  // one produces.
  if (problems > 0) {
    logger.warn(summary, '[collectRuns] collection incomplete')
  } else {
    logger.info(summary, '[collectRuns] collection complete')
  }
  return result
}

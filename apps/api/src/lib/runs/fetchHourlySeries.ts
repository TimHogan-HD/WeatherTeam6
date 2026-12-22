import type { HourlySeries } from '@weatherteam6/types'
import type { ForecastLocation } from '../weather/openMeteo.js'
import { getDeterministicRuns, getEnsembleRuns } from './latestRuns.js'
import { buildHourlySeries } from './hourlySeries.js'
import { loadRadarRain } from './radarRain.js'
import { RAIN_NOW_WAIT_MS, THERMAL_MODEL, waitForRainNow, type RainRateNow } from './hourlyReadings.js'
import { logger } from '../logger.js'
import { describeError } from '../http.js'

/**
 * The impure half of the hourly series: fetch both runs for a point, then hand them to
 * the pure builder.
 *
 * **Separate from `hourlySeries.ts` because this file reaches the database.**
 * `latestRuns` imports `db/index.ts`, which throws at import time without `DATABASE_URL`,
 * so anything importing it is unloadable under vitest. Keeping the join, the model
 * selection and the day bucketing on the other side of that line is what makes them
 * testable at all.
 */

export type HourlyLocation = ForecastLocation & { id: string }

export type { ScoringLocation } from './scoringLocation.js'
import type { ScoringLocation } from './scoringLocation.js'

/**
 * The freshest hourly series for a location.
 *
 * Both reads are stored-first — `getDeterministicRuns` and `getEnsembleRuns` return a run
 * younger than `RUN_MAX_AGE_MINUTES` as-is and only fetch when there is none — so the
 * common path costs no upstream call.
 *
 * They run under `Promise.all` rather than in sequence, and that matters on the cold
 * path: each one can reach Open-Meteo, and `fetchWithRetry` sleeps 1s + 2s + 4s across
 * its attempts. Serialising them would put two full retry ladders inside one request
 * against the function's 60 s ceiling — the same failure that took `runAlertsCheck` down
 * before it was made concurrent.
 *
 * @throws {Error} only when a fetch fails and nothing was stored — the contract
 *   `getDeterministicRuns` and `getEnsembleRuns` already have. A storage failure is
 *   logged there and the live data is still returned.
 */
export async function getHourlySeries(location: HourlyLocation, opts: HourlySeriesOptions): Promise<HourlySeries> {
  return (await getScoredSeries(location, opts)).series
}

type HourlySeriesOptions = {
  now?: Date
  scoring: ScoringLocation
  /**
   * True when the caller uses the readings and never the models' own columns:
   * the readings come from `THERMAL_MODEL` alone, so no other model's hours
   * are read (PERF-03: they were over half of the rows `/list` loaded).
   */
  readingsOnly?: boolean
  /**
   * Radar's live rate at this crag, for the hour covering now. Absent: the
   * caller is not reading now (a trip's record, a check), and that hour reads
   * the median. A rejection, or no answer inside `RAIN_NOW_WAIT_MS`, reads as no frame.
   */
  rainNow?: () => Promise<RainRateNow | null>
}

/**
 * `getHourlySeries` with the fetch time of the one run its readings came from,
 * null when no reading was made. The series' own `fetched_at` is the oldest run
 * behind any column, so it cannot name the run a stored score came from.
 */
export async function getScoredSeries(
  location: HourlyLocation,
  opts: HourlySeriesOptions,
): Promise<{ series: HourlySeries; readingsFetchedAt: Date | null }> {
  const now = opts.now ?? new Date()

  // Radar only feeds the drying clock, so a place that is not scored never reads it.
  // `loadRadarRain` never throws: a failed read is null and the clock reads the models.
  const [deterministic, ensemble, radarRain, rainNow] = await Promise.all([
    getDeterministicRuns(location, now, opts.readingsOnly === true ? [THERMAL_MODEL] : undefined),
    getEnsembleRuns(location, now),
    opts.scoring === null ? Promise.resolve(null) : loadRadarRain(location, now),
    opts.scoring === null || opts.rainNow === undefined
      ? Promise.resolve(null)
      : waitForRainNow(opts.rainNow, RAIN_NOW_WAIT_MS, (reason, err) => {
          logger.warn(
            { reason, limitMs: RAIN_NOW_WAIT_MS, err: err === undefined ? undefined : describeError(err) },
            '[hourlySeries] live radar rate unavailable; median only',
          )
        }),
  ])

  const series = buildHourlySeries({
    locationId: location.id,
    point: { lat: location.lat, lon: location.lon },
    deterministic,
    ensemble,
    now,
    scoring: opts.scoring,
    radarRain,
    rainNow,
  })
  const readingsRun = deterministic.models.find((m) => m.model === series.readings.model)
  return { series, readingsFetchedAt: readingsRun?.fetched_at ?? null }
}

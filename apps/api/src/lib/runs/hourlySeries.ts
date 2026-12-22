import type {
  HourlyDay,
  HourlyModel,
  HourlyModelSample,
  HourlySample,
  HourlyReadings,
  HourlySeries,
} from '@weatherteam6/types'
import { placeClock, precipKindOf, type UtcOffset } from '@weatherteam6/types'
import { localDateString } from '../weather/openMeteo.js'
import { THERMAL_MODEL, buildHourlyReadings, type RainRateNow } from './hourlyReadings.js'
import { buildSkySeries } from './skySeries.js'
import type { ScoringLocation } from './scoringLocation.js'
import type {
  DeterministicRuns,
  EnsembleRunHour,
  EnsembleRuns,
  ModelRun,
  RunHour,
} from './latestRuns.js'

/**
 * The shape of `GET /api/v1/hourly/:locationId`, built from data that is already in hand.
 *
 * **Everything here is pure, and the import of `latestRuns` above is deliberately
 * type-only.** That module reaches `db/index.ts`, which throws at import time when
 * `DATABASE_URL` is unset — so a value import would make this file, and every test of it,
 * unloadable under vitest. `forecastTable.ts` is type-only against the same module for
 * the same reason. The fetching half lives in `fetchHourlySeries.ts`.
 *
 * What that buys: model selection, the instant join, local-day bucketing and the window
 * are all reachable from the test suite. What it does not: nothing here proves a row
 * round-trips through Postgres with its nulls intact — that is `npm run check:hourly`.
 */

/** How many local days the window covers, counting the location's today as the first. */
export const WINDOW_DAYS = 7

/**
 * Whether this hour carries anything the named model actually said.
 *
 * It excludes `precip_prob_pct`, for a measured reason: that series runs past the
 * horizon of the model it was requested with — Probe A saw it at 276 h against HRRR's
 * 54 h — so it cannot be the evidence that the model answered. Counting it would call
 * 200 hours of em dashes a forecast.
 */
export function hourHasModelData(h: RunHour): boolean {
  return (
    h.temp_c != null ||
    h.dewpoint_c != null ||
    h.humidity_pct != null ||
    h.precip_mm != null ||
    h.wind_kmh != null ||
    h.wind_gust_kmh != null ||
    h.wind_dir_deg != null ||
    h.cloud_pct != null ||
    h.pressure_hpa != null
  )
  // `shortwave_wm2` is deliberately absent, for the opposite reason to
  // `precip_prob_pct`: that series outlives its model, and this one dies before
  // it (NBM, 42h against 48h of temperature, measured 2026-09-21). Adding it
  // could only ever confirm an hour that another variable already confirmed,
  // and the Sun card reads it straight from the run (`skySeries.ts`), not through this.
}

function ensembleHourHasData(h: EnsembleRunHour): boolean {
  return (
    h.temp_c_p50 != null ||
    h.temp_c_p10 != null ||
    h.temp_c_p90 != null ||
    h.wind_kmh_p50 != null ||
    h.precip_mm_mean != null
  )
}

/**
 * The deterministic model with the most hours that carry real values, or `null`.
 *
 * **By measured coverage, never by request order.** The models reach different distances
 * and Open-Meteo pads them all to the longest horizon in the request, so "the first model
 * in the list" and "the model that answered" are different models at most points. Ties
 * break by the order in `models`, which is `DETERMINISTIC_MODELS` order, so the choice is
 * deterministic rather than dependent on however the rows came back from Postgres.
 *
 * A model with zero usable hours never wins — `null` is returned instead, and the caller
 * leaves every deterministic column null rather than borrowing another model's numbers.
 */
export function selectModelByCoverage(models: readonly ModelRun[]): ModelRun | null {
  let best: ModelRun | null = null
  let bestCount = 0

  for (const m of models) {
    let count = 0
    for (const h of m.hours) if (hourHasModelData(h)) count++
    // Strictly greater, so an earlier model in DETERMINISTIC_MODELS order wins a tie.
    if (count > bestCount) {
      best = m
      bestCount = count
    }
  }

  return bestCount > 0 ? best : null
}

/** The HRRR run `gfs_seamless` carries over the US. Its own stored run marks where that ends. */
export const HRRR_MODEL = 'ncep_hrrr_conus'

/** HRRR publishes hourly, so runs confirmed more than an hour apart may be different cycles. */
export const HRRR_SEAMLESS_SKEW_MS = 60 * 60 * 1000

/**
 * The last instant HRRR's own run has a value, or null when there is no such run.
 *
 * Read from HRRR's stored run, not inferred from `gfs_seamless`: the seamless blend
 * carries no marker of where HRRR stops, and HRRR's horizon moves with which cycle ran
 * (18 h hourly, 48 h every six). See `HourlySeries.hrrr_through`.
 *
 * **Null unless the two runs were confirmed newest within `HRRR_SEAMLESS_SKEW_MS` of each
 * other.** Each model's newest run is read on its own (#179), so a failed HRRR refresh
 * beside a fresh `gfs_seamless` would set an older cycle's horizon against a newer blend
 * and name HRRR over hours that are already GFS's (defect class 3). `checked_at`, not
 * `fetched_at`: a HRRR run skipped as unchanged is still the cycle the blend used, and its
 * `checked_at` says so. A null falls back to the id's own name.
 */
export function hrrrThrough(models: readonly ModelRun[]): Date | null {
  const hrrr = models.find((m) => m.model === HRRR_MODEL)
  const seamless = models.find((m) => m.model === 'gfs_seamless')
  if (hrrr === undefined || seamless === undefined) return null
  if (Math.abs(hrrr.checked_at.getTime() - seamless.checked_at.getTime()) > HRRR_SEAMLESS_SKEW_MS) return null
  let last: number | null = null
  for (const h of hrrr.hours) {
    if (!hourHasModelData(h)) continue
    const t = h.valid_at.getTime()
    if (last === null || t > last) last = t
  }
  return last === null ? null : new Date(last)
}

/**
 * The local calendar dates the window covers: the location's today, then the next
 * `WINDOW_DAYS - 1`.
 *
 * Steps the calendar date itself, in UTC where every day is 24 hours. Stepping the
 * instant would skip or repeat a date near midnight in a week the clocks change.
 */
export function windowDates(now: Date, utcOffsetSeconds: UtcOffset, days = WINDOW_DAYS): string[] {
  const today = Date.parse(`${localDateString(now, utcOffsetSeconds)}T00:00:00Z`)
  const DAY_MS = 24 * 60 * 60 * 1000
  return Array.from({ length: days }, (_, i) => new Date(today + i * DAY_MS).toISOString().slice(0, 10))
}

/**
 * Members at or above the measurable threshold, as a whole percent of the members that
 * reached this hour.
 *
 * **Null means unknown and must survive as null.** `members_wet` is null on any row
 * stored before the column existed, and `member_count` is 0 for an hour no member
 * reached — dividing either would produce a confident 0% that nobody computed.
 */
export function precipChancePct(membersWet: number | null, memberCount: number | null): number | null {
  if (membersWet === null || memberCount === null || memberCount <= 0) return null
  return Math.round((membersWet / memberCount) * 100)
}

/**
 * The **older** of the two runs behind the joined series, skipping a null.
 *
 * The response is one object built from two runs that are cached and refetched
 * independently (`RUN_MAX_AGE_MINUTES` each), so they can be up to an hour apart. A
 * surface printing this as "fetched N min ago" is making a freshness claim about what the
 * reader is looking at, and the older run is what bounds that: preferring the deterministic
 * one — which is what this did until 2026-09-15 — let a chart drawn entirely from ensemble
 * columns report the age of a run it does not draw.
 */
export function olderFetch(a: Date | null, b: Date | null): Date | null {
  if (a === null) return b
  if (b === null) return a
  return a.getTime() <= b.getTime() ? a : b
}

function toSample(
  validAt: Date,
  localDate: string,
  det: RunHour | undefined,
  ens: EnsembleRunHour | undefined,
  thermal: RunHour | undefined,
): HourlySample {
  return {
    valid_at: validAt.toISOString(),
    local_date: localDate,

    temp_c: det?.temp_c ?? null,
    dewpoint_c: det?.dewpoint_c ?? null,
    humidity_pct: det?.humidity_pct ?? null,
    precip_mm: det?.precip_mm ?? null,
    wind_kmh: det?.wind_kmh ?? null,
    wind_gust_kmh: det?.wind_gust_kmh ?? null,
    wind_dir_deg: det?.wind_dir_deg ?? null,
    cloud_pct: det?.cloud_pct ?? null,
    pressure_hpa: det?.pressure_hpa ?? null,

    temp_c_p10: ens?.temp_c_p10 ?? null,
    temp_c_p50: ens?.temp_c_p50 ?? null,
    temp_c_p90: ens?.temp_c_p90 ?? null,
    wind_kmh_p10: ens?.wind_kmh_p10 ?? null,
    wind_kmh_p50: ens?.wind_kmh_p50 ?? null,
    wind_kmh_p90: ens?.wind_kmh_p90 ?? null,
    precip_mm_mean: ens?.precip_mm_mean ?? null,
    // The spread behind the mean. Stored per hour since the column existed;
    // exposed here so a chart can draw it. See the type for why they must never
    // be summed.
    precip_mm_p10: ens?.precip_mm_p10 ?? null,
    precip_mm_p90: ens?.precip_mm_p90 ?? null,
    precip_chance_pct:
      ens === undefined ? null : precipChancePct(ens.members_wet, ens.member_count),
    member_count: ens?.member_count ?? null,
    // The models' split, from the run that carries their medians (the drying
    // clock's), whichever model draws the rest of the hour.
    precip_kind: precipKindOf(thermal?.rain_median_mm, thermal?.snow_median_mm),
  }
}

function toModelSample(validAt: Date, det: RunHour | undefined): HourlyModelSample {
  return {
    valid_at: validAt.toISOString(),
    temp_c: det?.temp_c ?? null,
    dewpoint_c: det?.dewpoint_c ?? null,
    humidity_pct: det?.humidity_pct ?? null,
    precip_mm: det?.precip_mm ?? null,
    wind_kmh: det?.wind_kmh ?? null,
    wind_gust_kmh: det?.wind_gust_kmh ?? null,
    wind_dir_deg: det?.wind_dir_deg ?? null,
    cloud_pct: det?.cloud_pct ?? null,
    pressure_hpa: det?.pressure_hpa ?? null,
  }
}

/**
 * What a location that is not a crag gets. A frozen constant rather than a
 * literal at the call site, so the three fields cannot drift apart from the
 * ones `buildHourlyReadings` returns for its own refusals.
 */
const NO_READINGS_NOT_A_CRAG: HourlyReadings = {
  model: null,
  rain_models: null,
  unavailable_reason: 'not_a_climbing_location',
  hours: [],
  days: [],
}

export type BuildInput = {
  locationId: string
  /** Where the location is — the sky block places the sun here, crag or not. */
  point: { lat: number; lon: number }
  deterministic: DeterministicRuns
  ensemble: EnsembleRuns
  /** Whether to include every model that answered. `?models=all`. */
  allModels: boolean
  now: Date
  /** NOAA radar rain at the crag for the drying clock (`loadRadarRain`); absent or null reads the median alone, or withholds without one. */
  radarRain?: ReadonlyMap<number, number | null> | null
  /** Radar's live rate at the crag for the hour covering now (`toWeatherHours`); absent or null reads the median. */
  rainNow?: RainRateNow | null
  /**
   * The crag facts the v2 readings need, or **null for a location that is not a
   * crag**.
   *
   * Same protection as the per-day score on `GET /forecast/:id`: the readings
   * reach the response **only because the route passed this argument**, so there
   * is no `is_climbing_location` check downstream to forget. A city gets
   * `unavailable_reason: not_a_climbing_location` and no reading, and nothing in
   * the model branches on the flag — it would happily score Chicago if asked.
   */
  scoring: ScoringLocation
}

/**
 * Join one deterministic model and the pooled ensemble onto a single time axis, windowed
 * to the location's next `WINDOW_DAYS` local days.
 *
 * Pure. Every input is data and every output is data — which is the only reason any of
 * this is reachable from the test suite.
 */
export function buildHourlySeries(input: BuildInput): HourlySeries {
  const { locationId, deterministic, ensemble, allModels, now } = input

  // Bucket by the deterministic batch's clock when there *is* one, and fall back to the
  // ensemble's only when no model was stored at all.
  //
  // Keyed on `models.length`, not on the offset being truthy: `loadStoredDeterministic`
  // returns 0 for "no rows", and 0 is also the real offset of every location on UTC —
  // Iceland, Ghana, Britain in winter. A `||` here would silently take the ensemble's
  // offset for those, which is the same class of defect as a null rendering as a value.
  const { utc_offset_seconds, time_zone } = deterministic.models.length > 0 ? deterministic : ensemble
  const offset = placeClock(utc_offset_seconds, time_zone)

  const chosen = selectModelByCoverage(deterministic.models)
  const dates = windowDates(now, offset)
  const inWindow = new Set(dates)

  const detByInstant = new Map<number, RunHour>()
  if (chosen !== null) for (const h of chosen.hours) detByInstant.set(h.valid_at.getTime(), h)

  const thermalByInstant = new Map<number, RunHour>()
  for (const h of deterministic.models.find((m) => m.model === THERMAL_MODEL)?.hours ?? []) {
    thermalByInstant.set(h.valid_at.getTime(), h)
  }

  const ensByInstant = new Map<number, EnsembleRunHour>()
  for (const h of ensemble.hours) ensByInstant.set(h.valid_at.getTime(), h)

  // The axis is the union of both sources, so an hour present in only one keeps nulls on
  // the other side rather than being dropped.
  const instants: number[] = []
  const seen = new Set<number>()
  for (const t of [...detByInstant.keys(), ...ensByInstant.keys()]) {
    if (seen.has(t)) continue
    seen.add(t)
    if (inWindow.has(localDateString(new Date(t), offset))) instants.push(t)
  }
  instants.sort((a, b) => a - b)

  const hours: HourlySample[] = []
  const detDates = new Set<string>()
  const ensDates = new Set<string>()

  for (const t of instants) {
    const at = new Date(t)
    const localDate = localDateString(at, offset)
    const det = detByInstant.get(t)
    const ens = ensByInstant.get(t)

    // A day counts as covered only when a value was actually returned for it — an hour
    // padded out past a model's horizon carries nulls and must not mark the day.
    if (det !== undefined && hourHasModelData(det)) detDates.add(localDate)
    if (ens !== undefined && ensembleHourHasData(ens)) ensDates.add(localDate)

    hours.push(toSample(at, localDate, det, ens, thermalByInstant.get(t)))
  }

  const days: HourlyDay[] = dates.map((local_date) => ({
    local_date,
    has_deterministic: detDates.has(local_date),
    has_ensemble: ensDates.has(local_date),
  }))

  const readings =
    input.scoring === null
      ? NO_READINGS_NOT_A_CRAG
      : buildHourlyReadings({
          deterministic,
          dates,
          utcOffsetSeconds: offset,
          rockType: input.scoring.rockType,
          lat: input.scoring.lat,
          lon: input.scoring.lon,
          now,
          ...(input.scoring.range === undefined ? {} : { range: input.scoring.range }),
          ...(input.scoring.climbHours === undefined ? {} : { climbHours: input.scoring.climbHours }),
          walls: input.scoring.walls,
          radarRain: input.radarRain ?? null,
          rainNow: input.rainNow ?? null,
          ...(input.scoring.rainSplit === true ? { rainSplit: true } : {}),
        })

  const series: HourlySeries = {
    location_id: locationId,
    utc_offset_seconds,
    time_zone,
    fetched_at: olderFetch(deterministic.fetched_at, ensemble.fetched_at)?.toISOString() ?? null,
    checked_at: olderFetch(deterministic.checked_at, ensemble.checked_at)?.toISOString() ?? null,
    model: chosen?.model ?? null,
    hrrr_through: hrrrThrough(deterministic.models)?.toISOString() ?? null,
    unavailable_models: [...deterministic.unavailable_models],
    hours,
    days,
    readings,
    sky: buildSkySeries({
      deterministic,
      dates,
      utcOffsetSeconds: offset,
      lat: input.point.lat,
      lon: input.point.lon,
    }),
  }

  if (allModels) {
    series.models = deterministic.models.map((m): HourlyModel => {
      const byInstant = new Map<number, RunHour>()
      for (const h of m.hours) byInstant.set(h.valid_at.getTime(), h)

      let withData = 0
      const modelHours = instants.map((t) => {
        const h = byInstant.get(t)
        if (h !== undefined && hourHasModelData(h)) withData++
        return toModelSample(new Date(t), h)
      })

      return {
        model: m.model,
        probability_is_shared: m.probability_is_shared,
        hours_with_data: withData,
        fetched_at: m.fetched_at.toISOString(),
        checked_at: m.checked_at.toISOString(),
        hours: modelHours,
      }
    })
  }

  return series
}

import type { HourlyReading, HourlySample, HourlySeries, SkyHour, SunHour } from '@weatherteam6/types'

/**
 * `GET /hourly/:id`, with every column a reader may find missing set to `null`.
 *
 * API and client deploy separately, so a response can lack a column this build
 * reads, and `undefined` passes every `=== null` guard: it drew as `NaN`, and
 * "no figure" read as "dry" (defect class 1). Done once, where the response
 * arrives (`useHourly`), so no reader has to remember its own `?? null`.
 *
 * Each list is a `Record` over the type's own nullable columns: a column added
 * to the type and not here does not compile.
 */
type Gaps<T> = { [K in keyof T as null extends T[K] ? (undefined extends T[K] ? never : K) : never]: null }

const SAMPLE: Gaps<HourlySample> = {
  temp_c: null,
  dewpoint_c: null,
  humidity_pct: null,
  precip_mm: null,
  wind_kmh: null,
  wind_gust_kmh: null,
  wind_dir_deg: null,
  cloud_pct: null,
  pressure_hpa: null,
  temp_c_p10: null,
  temp_c_p50: null,
  temp_c_p90: null,
  wind_kmh_p10: null,
  wind_kmh_p50: null,
  wind_kmh_p90: null,
  precip_mm_mean: null,
  precip_mm_p10: null,
  precip_mm_p90: null,
  precip_chance_pct: null,
  member_count: null,
}
const READING: Gaps<HourlyReading> = { rock: null, friction: null, score: null, t_surface_c: null, condensation_margin_c: null }
const SKY: Gaps<SkyHour> = { sky: null }
const SUN: Gaps<SunHour> = { sun_min: null, shortwave_wm2: null, cloud_pct: null }

/** The row over its gaps. JSON has no `undefined`, so a key that is present always carries an answer. */
const filled = <T extends object>(gaps: Gaps<T>, rows: readonly T[]): T[] => rows.map((row) => ({ ...gaps, ...row }))

export function withEveryColumn(series: HourlySeries): HourlySeries {
  // An older API sends no readings or sky at all; that absence is each reader's to say.
  const readings = series.readings as HourlySeries['readings'] | undefined
  return {
    ...series,
    hours: filled(SAMPLE, series.hours),
    ...(readings === undefined ? {} : { readings: { ...readings, hours: filled(READING, readings.hours) } }),
    ...(series.sky === undefined ? {} : { sky: { ...series.sky, hours: filled(SKY, series.sky.hours), sun: filled(SUN, series.sky.sun) } }),
  }
}

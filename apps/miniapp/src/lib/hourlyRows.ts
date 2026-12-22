import {
  cToF,
  kmhToMph,
  mmToIn,
  summarizeReadings,
  type ConditionsWindow,
  type HourlyReading,
  type HourlySample,
  type HourlySeries,
  type SkyCondition,
  placeClockOf,
} from '@weatherteam6/types'
import { HOUR_MS } from '../components/charts/hourlySeries.js'
import { dryHours } from './hourlyDay.js'

/**
 * Every figure the Hourly tab draws (`HourlyDay`): one row per hour of the open day.
 *
 * **A row is the hour that starts at its label.** `6 AM` is 6 to 7 AM. The
 * instantaneous figures (temperature, humidity, dew point, wind, the score) are
 * the sample stamped at 6:00. The figures that cover an hour (chance of rain,
 * rain, sun, the sky) are stamped at the hour's **end** (`weather.md`), so they
 * come from the sample stamped 7:00 — the next day's midnight for the 11 PM row.
 * Reading them from the 6:00 stamp would put each shower an hour early.
 *
 * Every figure is `null` when its input is: a row prints a dash, never a zero.
 */

export type HourRow = {
  /** The hour's start, epoch ms: the stamp the instantaneous figures carry. */
  ms: number
  validAt: string
  /** The air the score reads (`hourAir`), °F: the figure Today prints for the hour. */
  tempF: number | null
  /** Ensemble p10 and p90, °F: the likely range beside it, which the air can sit outside. */
  lowF: number | null
  highF: number | null
  /** The deterministic model's (`HourlySeries.model`). */
  humidityPct: number | null
  dewF: number | null
  /** Share of ensemble members wet in the hour, 0–100. */
  chancePct: number | null
  /** Ensemble mean for the hour, inches. */
  rainIn: number | null
  /** The wind the score reads (`hourAir`), mph. */
  windMph: number | null
  /** Ensemble p10 and p90, mph: the wind chart's likely range. */
  windLowMph: number | null
  windHighMph: number | null
  /** The same model's gust, never below the wind it sits over, mph. */
  gustMph: number | null
  /** Where the wind blows from, degrees. Deterministic. */
  windFromDeg: number | null
  /** Minutes of bright sun in the hour; null is no answer. */
  sunMin: number | null
  /** Sunlight on flat ground over the hour, W/m² (`THERMAL_MODEL`'s); null at night and for no answer. */
  sunWm2: number | null
  /** Share of the sky in cloud over the hour, 0–100 (`THERMAL_MODEL`'s, beside the sun). */
  cloudPct: number | null
  /** The sun is up for some of the hour. Null when the sky series has no such hour. */
  daylight: boolean | null
  sky: SkyCondition | null
  /** Crag A at the hour's stamp; null for a city and for an unread hour. */
  score: number | null
}

export type HourRows = {
  rows: HourRow[]
  /** Scales printed in the column heads, so a bar's length always has a stated meaning. */
  scale: { lowF: number | null; highF: number | null; rainTopIn: number; windTopMph: number }
  /** The day's good hours, by row stamp, `to` the last good hour's (inclusive); null when no summary would name them. */
  good: { from: number; to: number; label: string } | null
  /**
   * True only when the readings scored this day (its representative hour has a
   * score) and found no window: the one case
   * "No good hours" may be said. A day the readings never reached, or a model that
   * did not answer, is a gap, not a day without good hours (defect class 2).
   */
  noGood: boolean
  /**
   * No member wet in any row's hour, read from the same end-of-hour samples the
   * rows print (`dryHours`). A row without its end sample is not dry.
   */
  dry: boolean
  /** True for a crag whose readings arrived; false for a city or a response without readings. */
  scored: boolean
}

const RAIN_FLOOR_IN = 0.1
const WIND_FLOOR_MPH = 40

const round = (v: number | null | undefined): number | null =>
  v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v)
const f = (c: number | null | undefined): number | null => (c === null || c === undefined ? null : cToF(c))
const mph = (kmh: number | null | undefined): number | null => (kmh === null || kmh === undefined ? null : kmhToMph(kmh))

/** The smallest step that holds `max`, never under `floor`, so a trace never draws a downpour's length. */
export function scaleTop(max: number, floor: number, steps: readonly number[]): number {
  if (!(max > floor)) return floor
  return steps.find((s) => s >= max) ?? Math.ceil(max)
}

/**
 * **The one air and one wind any screen prints for an hour: the single model's
 * the score is computed from** (`HourlySeries.model`; owner decision 6 of the
 * 2026-12-22 audit). Hourly printed the ensemble's median until then, so one
 * hour read two temperatures on two tabs, and neither tab's note said why.
 *
 * Never filled from the median where the model has no figure: that is a gap, as
 * it is for the score.
 */
export function hourAir(h: Pick<HourlySample, 'temp_c' | 'wind_kmh'>): { tempF: number | null; windMph: number | null } {
  return { tempF: round(f(h.temp_c)), windMph: round(mph(h.wind_kmh)) }
}

export function hourRows(
  series: HourlySeries,
  localDate: string,
  scoring: { showScore: boolean },
  goodLabel: (window: ConditionsWindow) => string,
): HourRows {
  const byMs = new Map<number, HourlySeries['hours'][number]>()
  for (const h of series.hours) {
    const ms = Date.parse(h.valid_at)
    if (Number.isFinite(ms)) byMs.set(ms, h)
  }
  const sunByMs = new Map<number, NonNullable<HourlySeries['sky']>['sun'][number]>()
  for (const s of series.sky?.sun ?? []) {
    const ms = Date.parse(s.valid_at)
    if (Number.isFinite(ms)) sunByMs.set(ms, s)
  }
  const skyByMs = new Map<number, SkyCondition | null>()
  for (const s of series.sky?.hours ?? []) {
    const ms = Date.parse(s.valid_at)
    if (Number.isFinite(ms)) skyByMs.set(ms, s.sky)
  }

  const scored = scoring.showScore && series.readings !== undefined
  const readingByAt = new Map<string, HourlyReading>()
  for (const r of series.readings?.hours ?? []) readingByAt.set(r.valid_at, r)
  const scoreOf = (validAt: string): number | null => {
    if (!scored) return null
    const reading = readingByAt.get(validAt) ?? null
    if (reading === null) return null
    return summarizeReadings({
      reading,
      window: null,
      utcOffsetSeconds: placeClockOf(series),
      unavailableReason: series.readings?.unavailable_reason ?? null,
    }).score
  }

  const rows: HourRow[] = series.hours
    .filter((h) => h.local_date === localDate)
    .map((h) => ({ h, ms: Date.parse(h.valid_at) }))
    .filter(({ ms }) => Number.isFinite(ms))
    .sort((a, b) => a.ms - b.ms)
    .map(({ h, ms }) => {
      const end = byMs.get(ms + HOUR_MS)
      const sun = sunByMs.get(ms + HOUR_MS)
      const air = hourAir(h)
      const gustRaw = round(mph(h.wind_gust_kmh))
      const gust = gustRaw === null || air.windMph === null ? gustRaw : Math.max(gustRaw, air.windMph)
      const rainMm = end?.precip_mm_mean ?? null
      return {
        ms,
        validAt: h.valid_at,
        tempF: air.tempF,
        lowF: round(f(h.temp_c_p10)),
        highF: round(f(h.temp_c_p90)),
        humidityPct: round(h.humidity_pct),
        dewF: round(f(h.dewpoint_c)),
        chancePct: round(end?.precip_chance_pct ?? null),
        rainIn: rainMm === null ? null : mmToIn(rainMm),
        windMph: air.windMph,
        windLowMph: round(mph(h.wind_kmh_p10)),
        windHighMph: round(mph(h.wind_kmh_p90)),
        gustMph: gust,
        windFromDeg: h.wind_dir_deg ?? null,
        // Night is `daylight: false`, said as a word; no minutes figure stands in for it.
        sunMin: sun === undefined || !sun.daylight ? null : round(sun.sun_min),
        sunWm2: sun === undefined || !sun.daylight ? null : round(sun.shortwave_wm2),
        daylight: sun === undefined ? null : sun.daylight,
        cloudPct: round(sun?.cloud_pct ?? null),
        sky: skyByMs.get(ms + HOUR_MS) ?? null,
        score: scoreOf(h.valid_at),
      }
    })

  const ends = rows.map((r) => byMs.get(r.ms + HOUR_MS))
  const dry = ends.every((e) => e !== undefined) && dryHours(ends.filter((e) => e !== undefined))

  // The air can sit outside the ensemble's range, so the scale spans both.
  const lows = rows.flatMap((r) => [r.lowF, r.tempF]).filter((v): v is number => v !== null)
  const highs = rows.flatMap((r) => [r.highF, r.tempF]).filter((v): v is number => v !== null)
  const maxRain = Math.max(0, ...rows.map((r) => r.rainIn ?? 0))
  const maxWind = Math.max(0, ...rows.map((r) => r.gustMph ?? r.windMph ?? 0))

  // The good hours only while the day's summary would name them, as the charts shaded them.
  let good: HourRows['good'] = null
  let noGood = false
  if (scored) {
    const day = (series.readings?.days ?? []).find((d) => d.local_date === localDate) ?? null
    const summary = summarizeReadings({
      reading: day?.best ?? null,
      window: day?.window ?? null,
      utcOffsetSeconds: placeClockOf(series),
      unavailableReason: series.readings?.unavailable_reason ?? null,
    })
    const w = day?.window ?? null
    const from = w === null ? NaN : Date.parse(w.from)
    const to = w === null ? NaN : Date.parse(w.to)
    if (summary.window !== null && w !== null && Number.isFinite(from) && Number.isFinite(to)) {
      good = { from, to, label: goodLabel(w) }
    }
    // The server sends a day for every date, read or not, so an unread day arrives
    // as `window: null` too. Only a day with a scored representative hour was read.
    noGood = w === null && summary.score !== null
  }

  return {
    rows,
    scale: {
      lowF: lows.length === 0 ? null : Math.min(...lows),
      highF: highs.length === 0 ? null : Math.max(...highs),
      rainTopIn: scaleTop(maxRain, RAIN_FLOOR_IN, [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.5, 2]),
      windTopMph: scaleTop(maxWind, WIND_FLOOR_MPH, [40, 50, 60, 80, 100]),
    },
    good,
    noGood,
    scored,
    dry,
  }
}

/** A row's rain as a figure: `0`, `<.01` under a hundredth (owner, 2026-12-12: not "tr"), else `.04` or `1.2`. Null is a dash. */
export function rowInches(inches: number | null): string | null {
  if (inches === null) return null
  if (inches === 0) return '0'
  if (inches < 0.005) return '<.01'
  return inches < 0.995 ? inches.toFixed(2).replace(/^0/, '') : inches.toFixed(1)
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const
export function compass(deg: number | null): string | null {
  if (deg === null || !Number.isFinite(deg)) return null
  return COMPASS[((Math.round(deg / 45) % 8) + 8) % 8] ?? null
}

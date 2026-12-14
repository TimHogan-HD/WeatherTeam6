import {
  DRYNESS_LABEL,
  RAIN_SPLIT_MIN_SCORE,
  clock12,
  modelName,
  readingNow,
  seamlessModelName,
  summarizeReadings,
  type ForecastSnapshot,
  type HourlyReading,
  type HourlySample,
  type HourlySeries,
  type RainSplit,
  type ReadingsDay,
  type ConditionsWindow,
} from '@weatherteam6/types'
import { formatLocalHourShort } from './format.js'
import { formatSince, type PrecipSummary } from './precipHistory.js'

/**
 * The Overview tab's logic, apart from its markup: which hours the Today chart
 * draws and what score each carries, which days "Next 3 days" lists, and when
 * rain is next likely. Pure, so each rule is reachable by a test — the Mini
 * App's tests have no DOM.
 *
 * **Every date here is one the server decided.** Today is the forecast row the
 * server flagged `is_today`, and an hour belongs to a day by its server-derived
 * `local_date`. The only thing computed on this side is an hour's clock label,
 * from the location's own `utc_offset_seconds` — never the viewer's (#33).
 */

/**
 * The chart's span: the hours on either side of now, and it moves with the
 * clock. It used to be fixed at 06:00-22:00, which said nothing useful after
 * dinner (owner, 2026-10-02). It starts at the hour now is in: the hours
 * already over are no use to someone deciding whether to go (owner, 2026-10-20).
 */
export const CHART_SPAN_HOURS = 16

const HOUR_MS = 3_600_000

/** One hour of the chart. Every figure is nullable: a gap is drawn as a gap. */
export type ChartHour = {
  valid_at: string
  /** `valid_at` as epoch milliseconds: where the hour sits on the axis. */
  ms: number
  /** The hour on the location's clock, 0-23, for its label. */
  hour: number
  local_date: string
  /** The deterministic run's, so it and the dew point are one model's pair. */
  tempC: number | null
  dewC: number | null
  /** Share of ensemble members wet, 0-100. `null` is unknown, never 0%. */
  chancePct: number | null
  windKmh: number | null
  /**
   * The hour's Crag A score, through `summarizeReadings`: `null` for a city
   * and for an hour the model did not read.
   */
  score: number | null
  /** The Dryness word. Null for a city. */
  dryness: string | null
}

/** The location-clock hour of a UTC instant, or `null` when either input cannot be read. */
function localHour(validAt: string, utcOffsetSeconds: number): number | null {
  const t = Date.parse(validAt)
  if (!Number.isFinite(t) || !Number.isFinite(utcOffsetSeconds)) return null
  return new Date(t + utcOffsetSeconds * 1000).getUTCHours()
}

export type ChartWindow = {
  /** The axis's ends, epoch milliseconds, `CHART_SPAN_HOURS` apart. */
  fromMs: number
  toMs: number
  /** The hours inside them, oldest first. */
  hours: ChartHour[]
}

/**
 * The hours for the chart: from the hour read as now to `CHART_SPAN_HOURS`
 * after it. `null` when the series has no hours at all.
 *
 * `scored` is false for a city — every hour then has no score
 * rather than an invented one. Readings join the hours **on `valid_at`**,
 * never on position, and an API older than `readings` scores nothing.
 */
export function chartWindow(
  series: HourlySeries,
  nowMs: number,
  scored: boolean,
): ChartWindow | null {
  if (series.hours.length === 0) return null
  // The nearest hour, as `readingNow` picks it: 12:43 is the 1pm hour, so 12pm is past.
  const fromMs = Math.round(nowMs / HOUR_MS) * HOUR_MS
  const toMs = fromMs + CHART_SPAN_HOURS * HOUR_MS

  const byInstant = new Map<string, HourlyReading>()
  if (scored) {
    for (const r of series.readings?.hours ?? []) byInstant.set(r.valid_at, r)
  }
  const out: ChartHour[] = []
  for (const h of series.hours) {
    const ms = Date.parse(h.valid_at)
    if (!Number.isFinite(ms) || ms < fromMs || ms > toMs) continue
    const hour = localHour(h.valid_at, series.utc_offset_seconds)
    if (hour === null) continue
    const reading = byInstant.get(h.valid_at) ?? null
    const summary =
      !scored || reading === null
        ? null
        : summarizeReadings({
            reading,
            window: null,
            utcOffsetSeconds: series.utc_offset_seconds,
            unavailableReason: null,
          })
    out.push({
      valid_at: h.valid_at,
      ms,
      hour,
      local_date: h.local_date,
      tempC: h.temp_c,
      dewC: h.dewpoint_c,
      chancePct: h.precip_chance_pct,
      windKmh: h.wind_kmh,
      score: summary?.score ?? null,
      dryness: summary?.readings.find((f) => f.label === DRYNESS_LABEL)?.value ?? null,
    })
  }
  out.sort((a, b) => a.ms - b.ms)
  return { fromMs, toMs, hours: out }
}

/**
 * The chart hour at `ms` that the chart actually carries — what a tap at that
 * point selects. Before anyone taps, the readout shows `readingNow`'s hour
 * instead, the one the hero prints. `null` only for an empty chart.
 *
 * **The hour covering the moment, not the nearest mark**: 14:40 is the 14:00
 * hour. A missing hour is skipped for the nearest one present, so a gap in the
 * run never leaves the readout on nothing.
 */
export function chartHourAt(hours: readonly ChartHour[], ms: number): ChartHour | null {
  let best: ChartHour | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  for (const h of hours) {
    // Measured from each hour's start, so an hour that has not begun is a full hour further.
    const distance = h.ms <= ms ? ms - h.ms : h.ms - ms + HOUR_MS
    if (distance < bestDistance) {
      bestDistance = distance
      best = h
    }
  }
  return best
}

/**
 * A day's highest hourly chance of rain, the share of ensemble members wet.
 * `null` when no hour of that day carries a chance: unknown, never "0%".
 */
export function dayChance(hours: readonly HourlySample[], localDate: string): number | null {
  let max: number | null = null
  for (const h of hours) {
    if (h.local_date !== localDate || h.precip_chance_pct === null) continue
    max = max === null ? h.precip_chance_pct : Math.max(max, h.precip_chance_pct)
  }
  return max
}
export type NextDay = {
  local_date: string
  /** `Thursday · 9/24`. */
  title: string
  lowC: number | null
  highC: number | null
  /**
   * The day's Crag A score, through `summarizeReadings`. `null` for a city
   * and a day the model did not reach.
   */
  score: number | null
  /** The day's good-hours span, `5am–11pm` or `None`. `null` where the day has no readings. */
  window: string | null
  /** The same span in the mockup's short clock, `5a–11p`, `All day` or `None`. `null` exactly where `window` is. */
  span: string | null
  /** The day's Dryness word at its representative hour. Kept under an alert, as every reading is. */
  dryness: string | null
}

/**
 * `Thursday · 9/24` from `YYYY-MM-DD`, formatted in UTC to match the bucket
 * the date came from. `null` for a date that is not one.
 */
export function dayTitle(isoDate: string): string | null {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (y === undefined || m === undefined || d === undefined) return null
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null
  const weekday = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    weekday: 'long',
    timeZone: 'UTC',
  })
  return `${weekday} · ${m}/${d}`
}

/**
 * The three days after today.
 *
 * **The rows are the forecast's, the scores are the readings'**, joined on the
 * date. The forecast row carries a `score` of its own, and it is the
 * five-component scorer that renders nowhere (Crag A is the score on every
 * screen, owner decision 2026-09-24) — printing it here would put a second
 * number beside the one the Hourly tab shows for the same day. Joining on the
 * date, never on position, because the two lists are built by different paths
 * and the first day one side drops would shift every score after it.
 */
export function nextDays(
  forecast: readonly ForecastSnapshot[],
  todayDate: string,
  readings: DayReadings | null,
  count = 3,
  /** Start at today: the Overview's Next days, the only place the day's score shows (owner, 2026-10-29). */
  includeToday = false,
): NextDay[] {
  const rows = [...forecast]
    .filter((row) => (includeToday ? row.forecast_date >= todayDate : row.forecast_date > todayDate))
    .sort((a, b) => a.forecast_date.localeCompare(b.forecast_date))
    .slice(0, count)
  return scoredDays(rows, readings)
}

/**
 * What a day's score is read from: the hourly response's per-day readings.
 * `null` for a city and while `/hourly` is in flight —
 * every one of which gives rows with no score rather than an invented one.
 */
export type DayReadings = {
  days: readonly ReadingsDay[]
  utcOffsetSeconds: number
}

/**
 * The day's Crag A score, through `summarizeReadings` as on every other
 * surface. Joined on the date, never on position.
 */
function dayReading(
  localDate: string,
  readings: DayReadings | null,
): { score: number | null; window: string | null; span: string | null; dryness: string | null } {
  const day = readings?.days.find((d) => d.local_date === localDate) ?? null
  if (readings === null || day === null) return { score: null, window: null, span: null, dryness: null }
  const summary = summarizeReadings({
    reading: day.best,
    window: day.window,
    utcOffsetSeconds: readings.utcOffsetSeconds,
    unavailableReason: null,
  })
  return {
    score: summary.score,
    window: summary.window?.value ?? null,
    span: summary.window === null ? null : shortSpan(day.window, readings.utcOffsetSeconds),
    dryness: summary.readings.find((f) => f.label === DRYNESS_LABEL)?.value ?? null,
  }
}

/** `windowValue`'s rules on the short clock: `None`, `All day`, one hour, or `from–to`. */
export function shortSpan(window: ConditionsWindow | null, utcOffsetSeconds: number): string {
  if (window === null) return 'None'
  if (window.hours >= 24) return 'All day'
  const from = formatLocalHourShort(Date.parse(window.from), utcOffsetSeconds)
  const to = formatLocalHourShort(Date.parse(window.to), utcOffsetSeconds)
  if (from === null || to === null) return `${window.hours}h`
  return from === to ? from : `${from}–${to}`
}

/** Forecast rows, in the order given, as titled days carrying their score. */
export function scoredDays(
  rows: readonly ForecastSnapshot[],
  readings: DayReadings | null,
): NextDay[] {
  const out: NextDay[] = []
  for (const row of rows) {
    const title = dayTitle(row.forecast_date)
    if (title === null) continue
    const { score, window, span, dryness } = dayReading(row.forecast_date, readings)
    out.push({
      local_date: row.forecast_date,
      title,
      lowC: row.temp_c_min,
      highC: row.temp_c_max,
      score,
      window,
      span,
      dryness,
    })
  }
  return out
}

/**
 * The chance of rain at which an hour counts as **likely**: at least half the
 * ensemble's members are wet. That is what the word means — not a tuned
 * threshold — and it is why the figure beside it is the members' own share.
 */
export const LIKELY_RAIN_PCT = 50

export type NextRain =
  /** The first day, from now on, with an hour at or above `LIKELY_RAIN_PCT`, and that day's highest hourly chance. */
  | { kind: 'likely'; local_date: string; chancePct: number; /** `valid_at` of the first likely hour: when it starts. */ from_valid_at: string }
  /**
   * No such hour through `throughDate`, the last day the ensemble reached.
   * `peak` is the highest hourly chance below the threshold and its day (the
   * earlier on a tie), so "none likely" never hides a 38% day; `null` when
   * every coming hour is 0%.
   */
  | { kind: 'none'; throughDate: string; peak: { local_date: string; chancePct: number } | null }
  /** No hour from now on carries a chance at all — the ensemble said nothing, which is not "dry". */
  | { kind: 'unknown' }

/**
 * When rain is next likely, from the ensemble's per-hour share of wet members.
 *
 * **Only hours still to come.** Rain is stamped at the end of the hour it fell
 * in, so the hour stamped after `now` is the one in progress and counts; an hour
 * stamped at or before `now` has already happened.
 *
 * **`null` chance is unknown, never 0%** (`precip_chance_pct`'s contract): an
 * hour no member reached is skipped, and a run where every coming hour is null
 * answers `unknown` rather than "no rain".
 */
export function nextLikelyRain(hours: readonly HourlySample[], now: number): NextRain {
  const coming = hours.filter((h) => {
    const t = Date.parse(h.valid_at)
    return Number.isFinite(t) && t > now && h.precip_chance_pct !== null
  })
  const last = coming[coming.length - 1]
  if (last === undefined) return { kind: 'unknown' }

  const first = coming.find((h) => (h.precip_chance_pct ?? 0) >= LIKELY_RAIN_PCT)
  if (first === undefined) {
    let peak: { local_date: string; chancePct: number } | null = null
    for (const h of coming) {
      const pct = h.precip_chance_pct ?? 0
      if (pct > (peak?.chancePct ?? 0)) peak = { local_date: h.local_date, chancePct: pct }
    }
    return { kind: 'none', throughDate: last.local_date, peak }
  }

  const chancePct = Math.max(
    ...coming
      .filter((h) => h.local_date === first.local_date)
      .map((h) => h.precip_chance_pct ?? 0),
  )
  return { kind: 'likely', local_date: first.local_date, chancePct, from_valid_at: first.valid_at }
}

/**
 * How far ahead the hero names rain on its way. The drying clock averages rain
 * from three hours before to two after each hour (`RAIN_WINDOW`, #324), so rock
 * can read Wet up to two hours before rain arrives; with no rain behind it,
 * "Last rain: None" beside Wet needs the rain ahead named (Robinson Park, #402).
 */
export const RAIN_DUE_HOURS = 3

/**
 * `Rain due 4pm`: the first hour within `RAIN_DUE_HOURS` whose chance reaches
 * `LIKELY_RAIN_PCT`, named by the hour its rain starts — a stamp closes the
 * hour it describes. `Rain due now` when that is the hour in progress. `null`
 * when none is likely, and when no hour ahead carries a chance: unknown is not
 * dry, but it is not rain due either, so nothing is said.
 */
export function rainDueText(hours: readonly HourlySample[], now: number, utcOffsetSeconds: number): string | null {
  if (!Number.isFinite(utcOffsetSeconds)) return null
  const until = now + RAIN_DUE_HOURS * 3_600_000
  const due = hours.find((h) => {
    const t = Date.parse(h.valid_at)
    return Number.isFinite(t) && t > now && t <= until && (h.precip_chance_pct ?? 0) >= LIKELY_RAIN_PCT
  })
  if (due === undefined) return null
  const start = Date.parse(due.valid_at) - 3_600_000
  if (start <= now) return 'Rain due now'
  return `Rain due ${clock12(new Date(start + utcOffsetSeconds * 1000).getUTCHours(), 'compact')}`
}

/** `Today`, or `Sat`, for a `YYYY-MM-DD` in the location's calendar. */
export function shortDay(isoDate: string, todayDate: string): string {
  if (isoDate === todayDate) return 'Today'
  const [y, m, d] = isoDate.split('-').map(Number)
  if (y === undefined || m === undefined || d === undefined) return isoDate
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return isoDate
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    weekday: 'short',
    timeZone: 'UTC',
  })
}

/**
 * `Today`, or `Tue 10/6`. The weekday alone is ambiguous a week out: on a
 * Wednesday, "None through Tue" read as yesterday.
 */
export function shortDate(isoDate: string, todayDate: string): string {
  const day = shortDay(isoDate, todayDate)
  if (day === 'Today' || day === isoDate) return day
  const [, m, d] = isoDate.split('-').map(Number)
  return `${day} ${m}/${d}`
}

/**
 * The Overview's "Last rain", **from the same summary as the Precip tab's
 * headline** — the four-model median, hour by hour, rain of any size (owner,
 * 2026-11-02). It once read the five-component drying model's archive figure,
 * which counts only days over 2 mm and measures from the end of the UTC day,
 * so the two tabs could name different storms for the same crag.
 *
 * `null` when the window has no hours: a gap in the record, not a dry week.
 */
export function lastRainText(summary: PrecipSummary, windowDays: number): string | null {
  const { lastWet, hoursSinceWet, endingLocal } = summary
  if (endingLocal === null) return null
  if (lastWet === null || hoursSinceWet === null) return `None in ${windowDays} days`
  // Rain in the window's newest hour is still falling, as the Precip tab reads it.
  if (lastWet.valid_at_local === endingLocal) return 'Now'
  return `${formatSince(hoursSinceWet)} ago`
}

/** A good day shows its weather models once at least this many say it'll be wet. */
export const RAIN_SPLIT_MIN_WET = 2

/**
 * The weather models that say a good day will be wet, when the Next days
 * column shows them (owner, 2026-11-02): the day scored
 * `RAIN_SPLIT_MIN_SCORE` or more and at least `RAIN_SPLIT_MIN_WET` of its
 * models say wet. In `compare:rain-spread` such days were wet on the rain
 * gauges six or seven times in ten on sandstone and limestone, against about
 * one in ten without. Null otherwise, and for an API that sent no
 * `rain_split`.
 */
export function rainSplitShown(days: readonly ReadingsDay[] | undefined, localDate: string): RainSplit | null {
  const day = days?.find((d) => d.local_date === localDate)
  const split = day?.rain_split ?? null
  if (split === null || (day?.best?.score ?? -1) < RAIN_SPLIT_MIN_SCORE) return null
  return split.wet >= RAIN_SPLIT_MIN_WET ? split : null
}

/** How the dots read aloud: `2 of 4 weather models say it'll be wet`. */
export function rainSplitText(split: RainSplit): string {
  return `${split.wet} of ${split.models} weather models say it'll be wet`
}


/**
 * The column whose hour covers `now`: it starts at or before now and ends
 * after it. A column with no readable start never covers anything. The one
 * rule for the hero's chance of rain and Today's cards.
 */
export function hourCovering<T extends { startMs: number }>(cols: readonly T[], now: number): T | null {
  return cols.find((c) => Number.isFinite(c.startMs) && c.startMs <= now && now < c.startMs + HOUR_MS) ?? null
}

/**
 * Where the Overview's figures came from, each part derived from a response
 * and absent rather than guessed (defect class 3): the air model `/hourly`
 * chose for the hour covering `now` (over the US `gfs_seamless` is HRRR for
 * its first days, #473), and the drying clock's rain models by name, since
 * Dryness rests on them (`dryingRainMechanism`'s rule). Radar is named only
 * when the response says it decided an hour (`rain_radar`, 2026-11-02).
 * The one implementation for a crag's source line and a city's Right now.
 */
export function sourceParts(
  series: HourlySeries | undefined,
  rainModels: readonly string[] | null,
  rainRadar: boolean,
  now: number,
): string[] {
  const hour = series === undefined ? null : readingNow(series.hours, now)
  const rainNames = rainModels === null ? [] : [...new Set(rainModels.map(modelName))]
  const radar = rainRadar ? ', checked against NOAA radar' : ''
  return [
    series?.model == null || hour === null
      ? null
      : `Air: ${seamlessModelName(series.model, series.hrrr_through, hour.valid_at, hour.valid_at)}`,
    rainNames.length === 0
      ? null
      : `${rainNames.length === 1 ? `rain: ${rainNames[0]}` : `rain: median of ${rainNames.join(', ')}`}${radar}`,
  ].filter((s): s is string => s !== null)
}

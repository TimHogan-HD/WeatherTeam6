import type {
  RockLevel,
  TripDayForecast,
  TripDayGauge,
  TripDayLookBack,
  TripDayOutcome,
  TripDaySpan,
  TripDayTrend,
  TripDayTrendPoint,
  TripDayVolunteerGauge,
} from '@weatherteam6/types'
import { reportForDay } from '../weather/cocorahsGauge.js'

export type ForecastRecord = {
  local_date: string
  recorded_at: Date
  lead_days: number
  score: number | null
  dryness: RockLevel | null
  precip_mm_mean: number | null
  members_wet: number | null
  member_count: number | null
}

export type OutcomeRecord = TripDayOutcome & { local_date: string }

function toForecast(r: ForecastRecord): TripDayForecast {
  return {
    recorded_at: r.recorded_at.toISOString(),
    lead_days: r.lead_days,
    score: r.score,
    dryness: r.dryness,
    precip_mm_mean: r.precip_mm_mean,
    members_wet: r.members_wet,
    member_count: r.member_count,
  }
}

/**
 * Every trip date at one location, with how it turned out and what the forecast
 * said first and last. The first and last are taken among the recordings that
 * carried a score when any did: a weather-only recording from two weeks out
 * set against a scored one would compare two different things.
 */
export function tripDayLookBacks(input: {
  dates: readonly string[]
  records: readonly ForecastRecord[]
  outcomes: readonly OutcomeRecord[]
}): TripDayLookBack[] {
  const outcomeByDate = new Map(input.outcomes.map((o) => [o.local_date, o]))
  return input.dates.map((local_date) => {
    const all = input.records
      .filter((r) => r.local_date === local_date)
      .sort((a, b) => a.recorded_at.getTime() - b.recorded_at.getTime())
    const scored = all.filter((r) => r.score !== null)
    const pool = scored.length > 0 ? scored : all
    const first = pool[0]
    const last = pool[pool.length - 1]
    const o = outcomeByDate.get(local_date)
    return {
      local_date,
      outcome:
        o === undefined
          ? null
          : { score: o.score, dryness: o.dryness, rain_mm: o.rain_mm, temp_c_max: o.temp_c_max, temp_c_min: o.temp_c_min },
      first: first === undefined ? null : toForecast(first),
      last: last === undefined ? null : toForecast(last),
    }
  })
}

export type DayWeatherRecord = {
  local_date: string
  recorded_at: Date
  precip_mm_mean: number | null
  temp_c_max: number | null
}

/**
 * Every trip date at one location, with the first and the latest recording of
 * its weather. A recording that carried a score but no weather is passed over:
 * it would set a gap against a figure and read as a change.
 */
export function tripDayTrends(input: { dates: readonly string[]; records: readonly DayWeatherRecord[] }): TripDayTrend[] {
  return input.dates.map((local_date) => {
    const pool = input.records
      .filter((r) => r.local_date === local_date && (r.precip_mm_mean !== null || r.temp_c_max !== null))
      .sort((a, b) => a.recorded_at.getTime() - b.recorded_at.getTime())
    const point = (r: DayWeatherRecord | undefined): TripDayTrendPoint | null =>
      r === undefined
        ? null
        : { recorded_at: r.recorded_at.toISOString(), precip_mm_mean: r.precip_mm_mean, temp_c_max: r.temp_c_max }
    return { local_date, first: point(pool[0]), last: point(pool[pool.length - 1]) }
  })
}

function spanOf(records: readonly DayWeatherRecord[]): TripDaySpan | null {
  const dates = records.map((r) => r.local_date).sort()
  const first = dates[0]
  const last = dates[dates.length - 1]
  return first === undefined || last === undefined ? null : { first, last, days: dates.length }
}

/**
 * Which trip days one trend point's rain total and warmest high covered, read
 * from the day records of the same firing: the recorder writes both in one
 * transaction, from one outlook. `records` are one location's, inside the trip.
 *
 * The rain span is withheld unless it holds exactly the days the point says it
 * totalled, so a point is never dated by records that do not match it.
 */
export function trendPointSpans(
  point: { recorded_at: Date; days_covered: number | null; high_c_max: number | null },
  records: readonly DayWeatherRecord[],
): { rain_span: TripDaySpan | null; high_span: TripDaySpan | null } {
  const same = records.filter((r) => r.recorded_at.getTime() === point.recorded_at.getTime())
  const rain = spanOf(same.filter((r) => r.precip_mm_mean !== null))
  return {
    rain_span: rain !== null && rain.days === point.days_covered ? rain : null,
    high_span: point.high_c_max === null ? null : spanOf(same.filter((r) => r.temp_c_max !== null)),
  }
}

/** Every date from `start` to `end`, inclusive. */
export function tripDateList(start: string, end: string): string[] {
  const out: string[] = []
  for (let t = Date.parse(start); t <= Date.parse(end); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10))
  return out
}

export type GaugeDayRow = {
  station: string
  local_date: string
  rain_mm: number | null
  hours_reported: number
  hours_expected: number
}

/**
 * Each look-back day with its crag's gauge day: the row for the crag's nearest
 * station on that date, else null. A crag with no gauge in reach has null on
 * every day, never another crag's gauge.
 */
export function withGaugeDays<D extends { local_date: string }>(
  days: readonly D[],
  gauge: { station: string; distance_km: number } | null,
  rows: readonly GaugeDayRow[],
): (D & { gauge: TripDayGauge | null })[] {
  return days.map((day) => {
    const row = gauge === null ? undefined : rows.find((r) => r.station === gauge.station && r.local_date === day.local_date)
    return {
      ...day,
      gauge:
        gauge === null || row === undefined
          ? null
          : {
              station: row.station,
              distance_km: gauge.distance_km,
              rain_mm: row.rain_mm,
              hours_reported: row.hours_reported,
              hours_expected: row.hours_expected,
            },
    }
  })
}

export type VolunteerReportRow = {
  station: string
  station_name: string
  report_date: string
  obs_hour: number | null
  rain_mm: number
}

/**
 * Each look-back day with the nearest volunteer gauge that reported for it
 * (`reportForDay`), else null. `gauges` is the crag's candidates nearest first,
 * so a skipped day falls to the next station rather than reading dry, and two
 * days can name two stations.
 */
export function withVolunteerGauges<D extends { local_date: string }>(
  days: readonly D[],
  gauges: readonly { station: string; distance_km: number }[],
  rows: readonly VolunteerReportRow[],
): (D & { volunteer_gauge: TripDayVolunteerGauge | null })[] {
  return days.map((day) => {
    for (const gauge of gauges) {
      const report = reportForDay(
        day.local_date,
        rows.filter((r) => r.station === gauge.station),
      )
      if (report === null || report.obs_hour === null) continue
      return {
        ...day,
        volunteer_gauge: {
          station: report.station,
          name: report.station_name,
          distance_km: gauge.distance_km,
          rain_mm: report.rain_mm,
          report_date: report.report_date,
          obs_hour: report.obs_hour,
        },
      }
    }
    return { ...day, volunteer_gauge: null }
  })
}

/**
 * The local date an instant falls on at a crag: in the crag's gauge zone when
 * it has one, else the longitude's solar offset. Close enough to put a
 * daytime check on its day, which is all a join on dates needs; the server
 * stores no zone for a location.
 */
export function localDateAt(at: Date, tz: string | null, lon: number): string {
  if (tz !== null) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
  }
  return new Date(at.getTime() + Math.round(lon / 15) * 3_600_000).toISOString().slice(0, 10)
}

/**
 * Each look-back day marked with whether the caller has a forecast check at
 * the crag on it (`checkedDates`, local dates). Every check counts, resolved
 * or not: resolving means the owner read it, not that the day is unanswered.
 */
export function withCheckIns(days: readonly TripDayLookBack[], checkedDates: ReadonlySet<string>): TripDayLookBack[] {
  return days.map((day) => ({ ...day, checked_in: checkedDates.has(day.local_date) }))
}

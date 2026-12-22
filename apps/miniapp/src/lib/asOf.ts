import {
  formatLocalHour,
  readingNow,
  type Conditions,
  type ForecastSnapshot,
  type HourlySeries,
} from '@weatherteam6/types'
import { findToday, formatWeekday } from './forecast.js'
import { formatLocalHour as formatHourUpper } from './format.js'

/**
 * **An answer still on screen after midnight at the crag is read from the
 * crag's new day** (owner decision 4 of the December audit, 2026-12-22: never
 * say "now" or "today" about an earlier day).
 *
 * The server says which day is today, and that is right when it answers. A
 * phone that slept overnight still holds last night's answer, whose "today" is
 * now yesterday. These move an answer's today **forward only**, to the date on
 * the crag's own clock, which is the answer's own `utc_offset_seconds` applied
 * to this device's instant and never this device's timezone (issue #33). Every
 * day the answer carries keeps its own date and figures: what it forecast for
 * the 23rd is still its forecast for the 23rd. A day it never reached is a gap.
 *
 * An answer whose today is the crag's current day comes back unchanged, the
 * same object, so nothing here can disagree with the server while it is right.
 */

/** `YYYY-MM-DD` on the location's clock. Null without a readable offset, which leaves the answer as sent. */
export function localToday(nowMs: number, utcOffsetSeconds: number | null | undefined): string | null {
  if (utcOffsetSeconds == null || !Number.isFinite(utcOffsetSeconds) || !Number.isFinite(nowMs)) return null
  return new Date(nowMs + utcOffsetSeconds * 1000).toISOString().slice(0, 10)
}

/** The daily rows from `today` on, with `is_today` on its row. */
export function forecastAsOf<T extends ForecastSnapshot[] | undefined>(rows: T, today: string | null): T | ForecastSnapshot[] {
  if (rows === undefined || today === null) return rows
  const served = findToday(rows)?.forecast_date ?? null
  if (served === null || served >= today) return rows
  return rows.filter((r) => r.forecast_date >= today).map((r) => ({ ...r, is_today: r.forecast_date === today }))
}

/** The hourly series with the days already over taken off the front, so its first day is today again. */
export function hourlyAsOf<T extends HourlySeries | undefined>(series: T, nowMs: number): T | HourlySeries {
  if (series === undefined) return series
  const today = localToday(nowMs, series.utc_offset_seconds)
  const first = series.days[0]?.local_date
  if (today === null || first === undefined || first >= today) return series
  return { ...series, days: series.days.filter((d) => d.local_date >= today) }
}

/**
 * Conditions with today's window and best hour taken from the current day.
 * `readings.now` is kept: it is the last hour read, and what prints it asks
 * `isCurrentHour` before calling it now. The sky word was for the old day only.
 */
export function conditionsAsOf<T extends Conditions | null | undefined>(conditions: T, nowMs: number): T | Conditions {
  if (conditions == null || conditions.forecast_date === null || conditions.readings === undefined) return conditions
  const { readings } = conditions
  const today = localToday(nowMs, readings.utc_offset_seconds)
  if (today === null || conditions.forecast_date >= today) return conditions
  return {
    ...conditions,
    forecast_date: today,
    sky_today: null,
    readings: { ...readings, today: readings.days?.find((d) => d.local_date === today) ?? null },
  }
}

/** Whether the hour stamped `validAt` still covers now, by the rule the server chose it with. */
export function isCurrentHour(validAt: string, nowMs: number): boolean {
  return readingNow([{ valid_at: validAt }], nowMs) !== null
}

/** The hour a reading is for: `7pm`, or `Mon 7pm` once that was an earlier day at the crag (`7 PM` in the `upper` style). Null when unreadable. */
export function readingTime(
  validAt: string,
  utcOffsetSeconds: number,
  nowMs: number,
  style: 'compact' | 'upper' = 'compact',
): string | null {
  const ms = Date.parse(validAt)
  const hour =
    style === 'compact' ? formatLocalHour(validAt, utcOffsetSeconds) : Number.isFinite(ms) ? formatHourUpper(ms, utcOffsetSeconds) : null
  const today = localToday(nowMs, utcOffsetSeconds)
  if (hour === null || today === null) return hour
  const day = localToday(Date.parse(validAt), utcOffsetSeconds)
  return day === null || day === today ? hour : `${formatWeekday(day)} ${hour}`
}

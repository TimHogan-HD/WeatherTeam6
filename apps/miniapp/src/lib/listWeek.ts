import {
  summarizeReadings,
  type Conditions,
  type ConditionsWindow,
  type ReadingsDay,
  type StripMark,
} from '@weatherteam6/types'

/**
 * The Conditions list's week (WT6 UI Fix mockup, owner 2026-12-06,
 * `combined.html` `renderList`): a day picker over the list, each card drawing
 * the picked day's hour strip, good hours and score, and a crags × days grid
 * under it. Everything comes from `/conditions` (`readings.days` and
 * `readings.strips`), so no card fetches `/hourly` (#598).
 *
 * The picker is **relative to each crag's own today** (`forecast_date`): two
 * crags in two time zones can be a date apart near midnight, and "Today" must
 * mean each one's today, never one crag's date applied to another.
 */
export const LIST_DAYS = 7

/** The hour a picked day other than today is read at, as the mockup reads it. */
export const OTHER_DAY_HOUR = 13

export type ListDay = {
  local_date: string
  /** Null when the readings did not reach the day. */
  day: ReadingsDay | null
  /** Null when the response carried no strip for the day (an older API, or the day is past its reach). */
  marks: StripMark[] | null
  /** The day's score, through `summarizeReadings`, as every surface reads it. */
  score: number | null
}

/**
 * The crag's days from its local today, at most `LIST_DAYS`. Null for a city,
 * a crag whose readings failed, or an API older than `days`/`strips`.
 */
export function cragWeek(conditions: Conditions | null | undefined): ListDay[] | null {
  if (conditions == null) return null
  const today = conditions.forecast_date
  const { readings } = conditions
  const days = readings.days ?? null
  const strips = readings.strips ?? null
  if (today === null || days === null || strips === null) return null
  const stripByDate = new Map(strips.map((s) => [s.local_date, s.marks]))
  return days
    .filter((d) => d.local_date >= today)
    .slice(0, LIST_DAYS)
    .map((d) => ({
      local_date: d.local_date,
      day: d,
      marks: stripByDate.get(d.local_date) ?? null,
      score: summarizeReadings({
        reading: d.best,
        window: null,
        utcOffsetSeconds: readings.utc_offset_seconds,
        unavailableReason: readings.unavailable_reason,
      }).score,
    }))
}

/** The local hour of a UTC instant on the location's clock. Null for an unreadable instant. */
export function localHour(ms: number, utcOffsetSeconds: number): number | null {
  if (!Number.isFinite(ms) || !Number.isFinite(utcOffsetSeconds)) return null
  return new Date(ms + utcOffsetSeconds * 1000).getUTCHours()
}

/**
 * The good run as local hours, first and last inclusive, for the strip's
 * underline. A window whose ends cannot be read draws no underline rather
 * than a guessed one.
 */
export function runHours(window: ConditionsWindow | null, utcOffsetSeconds: number): { from: number; to: number } | null {
  if (window === null) return null
  const from = localHour(Date.parse(window.from), utcOffsetSeconds)
  const to = localHour(Date.parse(window.to), utcOffsetSeconds)
  if (from === null || to === null || to < from) return null
  return { from, to }
}

/** The score of one hour of a strip; null for rain, dark, an unread hour, or an hour not drawn. */
export function markScore(marks: readonly StripMark[] | null, hour: number | null): number | null {
  if (marks === null || hour === null) return null
  const m = marks.find((x) => x.hour === hour)
  return m !== undefined && m.kind === 'score' ? m.score : null
}

/** Whether the crag has any good hours on the picked day: the picker's dot. */
export function hasGoodHours(week: readonly ListDay[] | null, index: number): boolean {
  return (week?.[index]?.day?.window ?? null) !== null
}

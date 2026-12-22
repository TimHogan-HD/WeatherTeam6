/**
 * **A place's wall clock, right on both sides of a clock change.**
 *
 * Open-Meteo answers with one UTC offset, today's, for every hour it sends
 * (measured 2026-12-22), and one fixed offset reads every hour past a clock
 * change an hour off. The answer also names the IANA zone, so the offset is
 * asked of the zone at the instant being read.
 */

/** A place whose zone is known, and the seconds to use if this runtime does not know that zone. */
export type ZoneClock = { readonly timeZone: string; readonly fallbackSeconds: number }

/**
 * Seconds to add to a UTC instant for the place's wall clock: one fixed number,
 * or a zone that answers per instant. **Never add it to an instant yourself**;
 * the union does not compile in arithmetic, and `offsetSecondsAt`, `wallDateAt`
 * and `wallHourAt` read it. A plain number is a response with no zone (an older
 * API, a run stored before the zone was), and is read as it always was.
 */
export type UtcOffset = number | ZoneClock

const QUARTER_MS = 15 * 60_000
const DAY_MS = 86_400_000
/** Offsets kept before the memo is emptied: a week of hours at a dozen places fits many times over. */
const MEMO_MAX = 20_000

const formats = new Map<string, Intl.DateTimeFormat | null>()
const memo = new Map<string, number>()
const clocks = new Map<string, ZoneClock>()

function formatFor(timeZone: string): Intl.DateTimeFormat | null {
  const known = formats.get(timeZone)
  if (known !== undefined) return known
  let format: Intl.DateTimeFormat | null
  try {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
    })
  } catch {
    format = null
  }
  formats.set(timeZone, format)
  return format
}

/** Whether this runtime can read the zone. */
export function isTimeZone(timeZone: unknown): timeZone is string {
  return typeof timeZone === 'string' && timeZone !== '' && formatFor(timeZone) !== null
}

/** Seconds to add to `ms` for the wall clock in `timeZone`; null for a zone `Intl` does not know. */
export function zoneOffsetAt(ms: number, timeZone: string): number | null {
  if (!Number.isFinite(ms)) return null
  // Every offset in use changes on a quarter hour of UTC, so one answer holds for all of it.
  const quarter = Math.floor(ms / QUARTER_MS)
  const key = `${timeZone}|${quarter}`
  const known = memo.get(key)
  if (known !== undefined) return known
  const format = formatFor(timeZone)
  if (format === null) return null
  const at = quarter * QUARTER_MS
  const parts = format.formatToParts(at)
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  const seconds = (Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - at) / 1000
  if (!Number.isFinite(seconds)) return null
  if (memo.size >= MEMO_MAX) memo.clear()
  memo.set(key, seconds)
  return seconds
}

/**
 * The clock a response carries. The same object for the same place, so a
 * component can list it as a dependency.
 */
export function placeClock(utcOffsetSeconds: number, timeZone: string | null | undefined): UtcOffset {
  if (!isTimeZone(timeZone)) return utcOffsetSeconds
  const key = `${timeZone}|${utcOffsetSeconds}`
  const known = clocks.get(key)
  if (known !== undefined) return known
  const clock: ZoneClock = { timeZone, fallbackSeconds: utcOffsetSeconds }
  clocks.set(key, clock)
  return clock
}

/** `placeClock` for any response that carries the pair. `time_zone` is absent from an older API. */
export function placeClockOf(from: { readonly utc_offset_seconds: number; readonly time_zone?: string | null }): UtcOffset {
  return placeClock(from.utc_offset_seconds, from.time_zone)
}

/** `placeClockOf` for a response that may not be in yet. Null while there is none. */
export function placeClockOrNull(from: Parameters<typeof placeClockOf>[0] | null | undefined): UtcOffset | null {
  return from == null ? null : placeClockOf(from)
}

/** The offset in force at `ms`. NaN when neither the zone nor the number can be read. */
export function offsetSecondsAt(ms: number, offset: UtcOffset): number {
  // Not `=== 'number'`: a response without the field gives `undefined` here, which reads as NaN and so as a gap.
  if (typeof offset !== 'object') return offset
  return zoneOffsetAt(ms, offset.timeZone) ?? offset.fallbackSeconds
}

/**
 * The instant shifted onto the place's wall clock: **read it with the `getUTC*`
 * methods or `toISOString`, never as an instant.** Null when the instant or the
 * offset cannot be read, so a caller never formats an `Invalid Date`.
 */
export function wallTimeAt(ms: number, offset: UtcOffset): Date | null {
  const shifted = new Date(ms + offsetSecondsAt(ms, offset) * 1000)
  return Number.isFinite(shifted.getTime()) ? shifted : null
}

/** The local hour, 0 to 23, or null. */
export function wallHourAt(ms: number, offset: UtcOffset): number | null {
  return wallTimeAt(ms, offset)?.getUTCHours() ?? null
}

/** The local calendar date, `YYYY-MM-DD`, or null. */
export function wallDateAt(ms: number, offset: UtcOffset): string | null {
  return wallTimeAt(ms, offset)?.toISOString().slice(0, 10) ?? null
}

/**
 * The instant a local date starts, or null. Where the clocks go forward at
 * midnight the date starts at 01:00, and that instant is returned.
 */
export function localMidnight(ymd: string, offset: UtcOffset): number | null {
  const wall = Date.parse(`${ymd}T00:00:00Z`)
  if (!Number.isFinite(wall)) return null
  // The offset is asked on both sides of the midnight wanted; a change that day makes them differ.
  const found = [offsetSecondsAt(wall - DAY_MS / 2, offset), offsetSecondsAt(wall + DAY_MS / 2, offset)]
    .map((seconds) => wall - seconds * 1000)
    .filter((ms) => Number.isFinite(ms))
    .sort((a, b) => a - b)
  const exact = found.find((ms) => wallTimeAt(ms, offset)?.getTime() === wall)
  return exact ?? found.find((ms) => wallDateAt(ms, offset) === ymd) ?? null
}

import {
  REWETTING_PRECIP_MM,
  clock12,
  localMidnight,
  offsetSecondsAt,
  placeClock,
  wallTimeAt,
  type HourlyReadings,
  type RecentPrecip,
  type RecentPrecipHour,
  type RockReading,
  type UtcOffset,
} from '@weatherteam6/types'

/**
 * The rock's state by local hour stamp, from `/hourly`'s readings: the history
 * before the window (`rock_history`) and the window's own hours. **`null` when
 * there is nothing to draw** — no readings yet, an older API without the
 * history, or a location the model does not read (a city, a gap) — so a
 * surface shows no rock at all rather than a row of "no reading".
 *
 * Keyed on the same `YYYY-MM-DDTHH:mm` local stamps the precipitation hours
 * carry, so `utcOffsetSeconds` is **that response's** fixed offset
 * (`/recent-precip`'s), never `/hourly`'s or the viewer's (#33): the two can
 * have been fetched on either side of a clock change.
 */
export function rockByStamp(
  readings: HourlyReadings | undefined,
  utcOffsetSeconds: number,
): ReadonlyMap<string, RockReading | null> | null {
  if (readings === undefined || readings.unavailable_reason !== null || readings.rock_history === undefined) {
    return null
  }
  const offset = Number.isFinite(utcOffsetSeconds) ? utcOffsetSeconds : 0
  const stamp = (iso: string) => new Date(Date.parse(iso) + offset * 1000).toISOString().slice(0, 16)
  const out = new Map<string, RockReading | null>()
  for (const h of readings.rock_history) out.set(stamp(h.valid_at), h.rock)
  for (const h of readings.hours) out.set(stamp(h.valid_at), h.rock)
  return out
}

/**
 * What the Precip tab says about the days just past, from `/recent-precip`:
 * when the last real rain ended, the window's total and wet hours, and every
 * hour laid out as a day-by-hour grid. Pure, so every rule here is reachable
 * by a test.
 *
 * **Every figure is a model estimate.** The past hours are the models' own
 * analysis, not a gauge, so nothing here is called "observed" and nothing
 * claims a confidence, a storm track or an uncertainty the response does not
 * carry.
 */

/** Rain, snow, or both in the same event or day: one type for every surface (`packages/types`). */
import type { PrecipKind } from '@weatherteam6/types'
export type { PrecipKind }

const HOUR_MS = 60 * 60 * 1000

/**
 * How many dry hours may sit inside one event. One: a single dry hour in a
 * storm is a lull, and splitting there lists one afternoon as two events.
 */
const MAX_LULL_HOURS = 1

/**
 * The clock the precipitation hours are **shown** on. Their stamps are not on
 * it: `/recent-precip` stamps every hour with the one offset in force when it
 * answered, so an hour before a clock change is stamped an hour off (measured
 * 2026-12-22). Lengths of time are right on the stamps as sent, since they step
 * evenly; a date or an hour printed goes through `wallHours` or `wallStamp`.
 */
export function recentClock(recent: Pick<RecentPrecip, 'utc_offset_seconds' | 'time_zone'>): UtcOffset {
  return placeClock(fixedOffset(recent), recent.time_zone)
}

function fixedOffset(recent: Pick<RecentPrecip, 'utc_offset_seconds'>): number {
  return Number.isFinite(recent.utc_offset_seconds) ? recent.utc_offset_seconds : 0
}

/** One sent stamp, on the place's own clock. A stamp that cannot be read comes back as sent. */
export function wallStamp(validAtLocal: string, recent: Pick<RecentPrecip, 'utc_offset_seconds' | 'time_zone'>): string {
  const wall = wallTimeAt(localMs(validAtLocal) - fixedOffset(recent) * 1000, recentClock(recent))
  return wall === null ? validAtLocal : wall.toISOString().slice(0, 16)
}

type Window = Pick<RecentPrecip, 'hours' | 'utc_offset_seconds' | 'time_zone'>

/**
 * The hours the window is about, stamps as sent. For a week after the spring
 * change the first one really fell at 11 PM on the day before the window; one
 * hour is not a day anyone checked, so it joins no day and **no total either**,
 * or the gauges would not add up to the tile.
 */
export function windowHours(recent: Window): RecentPrecipHour[] {
  const first = recent.hours[0]?.valid_at_local.slice(0, 10) ?? ''
  return recent.hours.filter((h) => wallStamp(h.valid_at_local, recent) >= first)
}

/** `windowHours` stamped on the place's own clock: 23 on the day it springs forward, two at 1 AM on the day it falls back. */
export function wallHours(recent: Window): RecentPrecipHour[] {
  return windowHours(recent).map((h) => ({ ...h, valid_at_local: wallStamp(h.valid_at_local, recent) }))
}

/** Stamps the date holds: 24, or 23 or 25 where the clock changes. */
export function hoursInDay(ymd: string, clock: UtcOffset): number {
  const next = new Date(Date.parse(`${ymd}T00:00:00Z`) + 24 * HOUR_MS)
  const from = localMidnight(ymd, clock)
  const to = Number.isFinite(next.getTime()) ? localMidnight(next.toISOString().slice(0, 10), clock) : null
  return from === null || to === null ? 24 : Math.round((to - from) / HOUR_MS)
}

/** `YYYY-MM-DDTHH:mm` local, as a sortable number. The `Z` is a device, not a claim about UTC. */
function localMs(validAtLocal: string): number {
  return Date.parse(`${validAtLocal}Z`)
}

function isWet(h: RecentPrecipHour): boolean {
  return h.precip_mm > 0
}

/** Rain that restarts the drying clock — the same line `hourlyConditions` draws. */
export function isRealRain(h: RecentPrecipHour): boolean {
  return h.precip_mm >= REWETTING_PRECIP_MM
}

/**
 * One wet hour's kind, or `null` when the response cannot say. **Unknown is
 * never rain**: an older API sends no `rain_mm`/`snowfall_cm`, and calling snow
 * rain is the attribution defect this repo keeps shipping.
 */
export function hourKind(h: RecentPrecipHour): PrecipKind | null {
  const rain = h.rain_mm ?? null
  const snow = h.snowfall_cm ?? null
  if (rain === null || snow === null) return null
  if (snow > 0) return rain > 0 ? 'mix' : 'snow'
  return 'rain'
}

/** The kind of a set of wet hours: one unknown hour makes the whole set unknown. */
function combinedKind(hours: readonly RecentPrecipHour[]): PrecipKind | null {
  const kinds = new Set<PrecipKind>()
  for (const h of hours) {
    if (!isWet(h)) continue
    const k = hourKind(h)
    if (k === null) return null
    kinds.add(k)
  }
  if (kinds.size === 0) return null
  if (kinds.size === 1) return [...kinds][0] ?? null
  return 'mix'
}

export type PrecipEvent = {
  /** Local `YYYY-MM-DDTHH:mm`. The first wet hour's stamp less one hour — a stamp closes the hour it describes. */
  startLocal: string
  /** Local stamp of the last wet hour: the precipitation had ended by then. */
  endLocal: string
  totalMm: number
  /** Hours from start to end, lulls included. */
  spanHours: number
  kind: PrecipKind | null
}

/** Wet hours grouped into events, **newest first**. */
export function precipEvents(hours: readonly RecentPrecipHour[]): PrecipEvent[] {
  const groups: RecentPrecipHour[][] = []
  let current: RecentPrecipHour[] = []
  let lastWetMs: number | null = null

  for (const h of hours) {
    if (!isWet(h)) continue
    const at = localMs(h.valid_at_local)
    if (lastWetMs !== null && at - lastWetMs > (MAX_LULL_HOURS + 1) * HOUR_MS) {
      groups.push(current)
      current = []
    }
    current.push(h)
    lastWetMs = at
  }
  if (current.length > 0) groups.push(current)

  return groups
    .map((g) => {
      const first = g[0] as RecentPrecipHour
      const last = g[g.length - 1] as RecentPrecipHour
      const start = localMs(first.valid_at_local) - HOUR_MS
      return {
        startLocal: new Date(start).toISOString().slice(0, 16),
        endLocal: last.valid_at_local,
        totalMm: g.reduce((sum, h) => sum + h.precip_mm, 0),
        spanHours: Math.round((localMs(last.valid_at_local) - start) / HOUR_MS),
        kind: combinedKind(g),
      }
    })
    .reverse()
}

export type PrecipDay = {
  localDate: string
  /** `null` when the response held no hours for this date — a gap, not a dry day. */
  totalMm: number | null
}

/**
 * One entry per local date from the window's first hour to its last, **gaps
 * included**. A date the response skipped is `totalMm: null`, never `0`: a
 * dry-looking total over a day nobody reported is defect class 1.
 */
export function precipDays(hours: readonly RecentPrecipHour[]): PrecipDay[] {
  const first = hours[0]
  const last = hours[hours.length - 1]
  if (first === undefined || last === undefined) return []

  const byDate = new Map<string, number>()
  for (const h of hours) {
    const date = h.valid_at_local.slice(0, 10)
    byDate.set(date, (byDate.get(date) ?? 0) + h.precip_mm)
  }

  const days: PrecipDay[] = []
  const end = Date.parse(`${last.valid_at_local.slice(0, 10)}T00:00Z`)
  for (let t = Date.parse(`${first.valid_at_local.slice(0, 10)}T00:00Z`); t <= end; t += 24 * HOUR_MS) {
    const date = new Date(t).toISOString().slice(0, 10)
    days.push({ localDate: date, totalMm: byDate.get(date) ?? null })
  }
  return days
}

/**
 * One cell of the day-by-hour grid. `ahead` is an hour after the window's
 * newest stamp — today's hours still to come; `missing` is an hour inside the
 * window the response did not carry; `skipped` is the hour the clocks jump over
 * in spring, which never happened. None is a dry hour.
 */
export type HourCell =
  | { state: 'value'; hour: RecentPrecipHour }
  | { state: 'missing' }
  | { state: 'skipped' }
  | { state: 'ahead' }

/** Two hours on one stamp, as one: the 1 AM the clocks repeat in autumn. What either cannot say, neither does. */
function bothHours(a: RecentPrecipHour, b: RecentPrecipHour): RecentPrecipHour {
  const sum = (x: number | null | undefined, y: number | null | undefined) => (x == null || y == null ? undefined : x + y)
  const rain = sum(a.rain_mm, b.rain_mm)
  const snow = sum(a.snowfall_cm, b.snowfall_cm)
  return {
    valid_at_local: a.valid_at_local,
    precip_mm: a.precip_mm + b.precip_mm,
    ...(rain === undefined ? {} : { rain_mm: rain }),
    ...(snow === undefined ? {} : { snowfall_cm: snow }),
  }
}

/** 24 cells per day in `days`, stamped `00:00`–`23:00` on that date. `hours` are `wallHours`' on `clock`. */
export function hourGrid(days: readonly PrecipDay[], hours: readonly RecentPrecipHour[], clock: UtcOffset): HourCell[][] {
  const byStamp = new Map<string, RecentPrecipHour>()
  for (const h of hours) {
    const same = byStamp.get(h.valid_at_local)
    byStamp.set(h.valid_at_local, same === undefined ? h : bothHours(same, h))
  }
  const newest = hours[hours.length - 1]?.valid_at_local ?? ''
  return days.map((d) =>
    Array.from({ length: 24 }, (_, i): HourCell => {
      const stamp = `${d.localDate}T${String(i).padStart(2, '0')}:00`
      const hour = byStamp.get(stamp)
      if (hour !== undefined) return { state: 'value', hour }
      if (skipped(stamp, clock)) return { state: 'skipped' }
      return stamp > newest ? { state: 'ahead' } : { state: 'missing' }
    }),
  )
}

/** Whether the clocks jump over this wall time: no instant reads as it. */
function skipped(stamp: string, clock: UtcOffset): boolean {
  if (typeof clock === 'number') return false
  const wall = localMs(stamp)
  // A change moves the clock by at most a few hours, so the offsets either side of it are the only ones in play.
  return [wall - 24 * HOUR_MS, wall + 24 * HOUR_MS].every((near) => {
    const at = wall - offsetSecondsAt(near, clock) * 1000
    return wallTimeAt(at, clock)?.getTime() !== wall
  })
}

export type PrecipSummary = {
  totalMm: number
  wetHours: number
  /**
   * The last hour with any rain or snow at all, or `null` when none fell in the
   * window. **What "Last rain" names** (owner, 2026-11-02): headlining only real
   * rain read "2 days ago" above "today 0.03 in".
   */
  lastWet: RecentPrecipHour | null
  /** Whole hours from the end of that hour to now, on the location's clock. */
  hoursSinceWet: number | null
  /** The event the last wet hour belongs to — the newest. */
  lastWetEvent: PrecipEvent | null
  /** The last hour at or above `REWETTING_PRECIP_MM`, or `null` when none fell in the window. */
  lastReal: RecentPrecipHour | null
  /** Whole hours from the end of that hour to now, on the location's clock. */
  hoursSinceReal: number | null
  /** The event the last real hour belongs to. */
  lastRealEvent: PrecipEvent | null
  /** The newest hour in the window — what "to" names. */
  endingLocal: string | null
}

export function precipSummary(recent: RecentPrecip, nowMs: number): PrecipSummary {
  const hours = windowHours(recent)
  let totalMm = 0
  let wetHours = 0
  let lastRealIndex = -1
  let lastWetIndex = -1
  hours.forEach((h, i) => {
    totalMm += h.precip_mm
    if (isWet(h)) {
      wetHours += 1
      lastWetIndex = i
    }
    if (isRealRain(h)) lastRealIndex = i
  })
  const lastReal = hours[lastRealIndex] ?? null
  const lastWet = hours[lastWetIndex] ?? null

  // The stamps are on the response's one fixed offset, so now is put on it too
  // (issue #33): both sides of the subtraction, whatever the clocks have done.
  const offset = fixedOffset(recent)
  const localNow = nowMs + offset * 1000
  const since = (h: RecentPrecipHour | null) =>
    h === null ? null : Math.max(0, Math.floor((localNow - localMs(h.valid_at_local)) / HOUR_MS))
  const events = precipEvents(hours)
  const eventOf = (h: RecentPrecipHour | null) =>
    h === null
      ? null
      : (events.find((e) => e.startLocal < h.valid_at_local && h.valid_at_local <= e.endLocal) ?? null)

  return {
    totalMm,
    wetHours,
    lastWet,
    hoursSinceWet: since(lastWet),
    lastWetEvent: eventOf(lastWet),
    lastReal,
    hoursSinceReal: since(lastReal),
    lastRealEvent: eventOf(lastReal),
    endingLocal: hours[hours.length - 1]?.valid_at_local ?? null,
  }
}

/**
 * Whether the rain in the window's newest hour is still falling. Only while
 * that hour is the one just gone: on an answer held for hours it is when the
 * record stops, not now. Under two whole hours, `readingNow`'s 90 minutes.
 */
export function fallingAtEnd(summary: PrecipSummary): boolean {
  const { lastWet, hoursSinceWet, endingLocal } = summary
  return lastWet !== null && hoursSinceWet !== null && lastWet.valid_at_local === endingLocal && hoursSinceWet < 2
}

/** `12h`, or `2d 4h` from two days. */
export function formatSince(hours: number): string {
  if (hours < 48) return `${hours}h`
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}

/** `9pm`, from a local `YYYY-MM-DDTHH:MM` stamp. */
export function clockOf(validAtLocal: string): string {
  return clock12(Number(validAtLocal.slice(11, 13)), 'compact')
}

/** `Tue`, read from the date itself — never the viewer's timezone. */
export function weekdayOf(localDate: string): string {
  const t = Date.parse(`${localDate.slice(0, 10)}T00:00Z`)
  if (!Number.isFinite(t)) return localDate
  return new Date(t).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
}

/** `Today` on the location's own date, else `Tue`. */
export function dayLabel(localDate: string, today: string): string {
  return localDate.slice(0, 10) === today ? 'Today' : weekdayOf(localDate)
}

/**
 * What radar changed in the window (issue #468): the models' rain it saw none
 * of at the crag, and the rain it saw beyond the models. `/recent-precip` marks
 * every hour radar changed with `model_precip_mm`; an hour without it is one
 * radar left alone or never checked, and counts toward neither.
 *
 * `removedLast` is the newest hour radar dried, so the tab can say when.
 */
export type RadarOverrule = {
  removedMm: number
  removedLast: string | null
  addedMm: number
}

export function radarOverrule(hours: readonly RecentPrecipHour[]): RadarOverrule {
  let removedMm = 0
  let removedLast: string | null = null
  let addedMm = 0
  for (const h of hours) {
    const model = h.model_precip_mm
    if (model === undefined || !Number.isFinite(model)) continue
    if (h.precip_mm < model) {
      removedMm += model - h.precip_mm
      if (removedLast === null || h.valid_at_local > removedLast) removedLast = h.valid_at_local
    } else {
      addedMm += h.precip_mm - model
    }
  }
  return { removedMm, removedLast, addedMm }
}

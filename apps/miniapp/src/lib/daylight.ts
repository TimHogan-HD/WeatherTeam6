import { solarPosition } from '@weatherteam6/types'

/**
 * Sunrise and sunset for the Crag tab's sun dial (WT6 UI Fix mockup, owner
 * 2026-12-06), from the crag's coordinates and `solarPosition`, the one sun
 * the app and the API share. Astronomy, not a forecast: it says nothing about
 * cloud, and the walls' own sun comes from their skylines.
 *
 * Minutes past the crag's local midnight, on the offset `/hourly` answered
 * with. Rise and set are where the sun's centre crosses -0.833°, the usual
 * allowance for refraction and the sun's radius.
 */
export type Daylight = { riseMin: number; setMin: number }

const HORIZON_DEG = -0.833
const MINUTES_IN_DAY = 24 * 60

/**
 * Null when the inputs are not numbers, or the sun does not both rise and set
 * that day (polar day or night): a dial without both ends would draw a guess.
 */
export function daylightOn(ymd: string, lat: number, lon: number, utcOffsetSeconds: number): Daylight | null {
  const midnightUtc = Date.parse(`${ymd}T00:00:00Z`)
  if (!Number.isFinite(midnightUtc) || !Number.isFinite(utcOffsetSeconds)) return null
  const start = midnightUtc - utcOffsetSeconds * 1000
  const up = (min: number): boolean | null => {
    const sun = solarPosition(new Date(start + min * 60_000), lat, lon)
    return sun === null ? null : sun.elevationDeg > HORIZON_DEG
  }
  let riseMin: number | null = null
  let setMin: number | null = null
  let prev = up(0)
  if (prev === null) return null
  for (let m = 1; m <= MINUTES_IN_DAY; m++) {
    const now = up(m)
    if (now === null) return null
    if (!prev && now && riseMin === null) riseMin = m
    if (prev && !now && riseMin !== null) setMin = m
    prev = now
  }
  return riseMin === null || setMin === null ? null : { riseMin, setMin }
}

/** Seconds to add to `t` for the wall clock in `timeZone`; null for a zone Intl does not know. */
function zoneOffsetAt(t: number, timeZone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(t)
    const n = (type: string) => Number(parts.find((p) => p.type === type)?.value)
    const wall = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'))
    return Number.isFinite(wall) ? Math.round((wall - Math.floor(t / 1000) * 1000) / 1000) : null
  } catch {
    return null
  }
}

/**
 * The crag's UTC offset on the day `ymd`, for `daylightOn`. `/hourly`'s
 * `utc_offset_seconds` is the offset now, and a day across a DST change is on
 * the other one: sunrise would print an hour off (review of #730).
 *
 * In order: the crag's IANA zone at that day's local noon (after any 2 AM
 * change, so it is the offset the daylight is on); else the day's own hours
 * from `/hourly`, whose local midnight and 11 PM pin it (the later one on a
 * change day); else, for today only, `/hourly`'s offset. Null otherwise: no
 * dial, rather than a guessed clock.
 */
export function dayOffsetSeconds(
  ymd: string,
  {
    timeZone,
    hours,
    today,
    todayOffsetSeconds,
  }: {
    timeZone: string | null
    hours: readonly { valid_at: string; local_date: string }[]
    today: string
    todayOffsetSeconds: number | null
  },
): number | null {
  const noonUtc = Date.parse(`${ymd}T12:00:00Z`)
  if (!Number.isFinite(noonUtc)) return null
  if (timeZone !== null) {
    const rough = zoneOffsetAt(noonUtc, timeZone)
    const atNoon = rough === null ? null : zoneOffsetAt(noonUtc - rough * 1000, timeZone)
    if (atNoon !== null) return atNoon
  }
  const fromHours = offsetFromHours(ymd, hours)
  if (fromHours !== null) return fromHours
  return ymd === today ? todayOffsetSeconds : null
}

const HOUR_MS = 3_600_000

/** The day's offset from its local midnight and 11 PM rows, only when both edges are proven by a neighbour an hour away. */
function offsetFromHours(ymd: string, hours: readonly { valid_at: string; local_date: string }[]): number | null {
  const at = hours.map((h) => Date.parse(h.valid_at))
  const first = hours.findIndex((h) => h.local_date === ymd)
  if (first <= 0) return null
  let last = first
  while (last + 1 < hours.length && hours[last + 1]?.local_date === ymd) last++
  const before = at[first - 1]
  const start = at[first]
  const end = at[last]
  const after = at[last + 1]
  if (before === undefined || start === undefined || end === undefined || after === undefined) return null
  if (start - before !== HOUR_MS || after - end !== HOUR_MS) return null
  const atMidnight = (Date.parse(`${ymd}T00:00:00Z`) - start) / 1000
  const atEleven = (Date.parse(`${ymd}T23:00:00Z`) - end) / 1000
  if (!Number.isFinite(atMidnight) || !Number.isFinite(atEleven)) return null
  // A change day's daylight is after its 2 AM change.
  return atEleven
}

/** `7:42 AM` from minutes past midnight. */
export function clockOfMinutes(min: number): string {
  const m = Math.round(min)
  const h = Math.floor(m / 60) % 24
  const mm = m % 60
  return `${h % 12 || 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

const span = (min: number): string => {
  const d = Math.max(0, Math.round(min))
  return `${Math.floor(d / 60)} h ${String(d % 60).padStart(2, '0')} min`
}

/**
 * The line under the dial's time: the light left between sunrise and sunset,
 * the wait for sunrise before it, and no count after sunset (the dial knows
 * only this day's sun, so it does not guess tomorrow's).
 */
export function lightNote(fromMin: number, { riseMin, setMin }: Daylight): string {
  if (fromMin < riseMin) return `${span(riseMin - fromMin)} to sunrise`
  if (fromMin > setMin) return 'After sunset'
  return `${span(setMin - fromMin)} of light left`
}

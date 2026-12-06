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

/** `7:42 AM` from minutes past midnight. */
export function clockOfMinutes(min: number): string {
  const m = Math.round(min)
  const h = Math.floor(m / 60) % 24
  const mm = m % 60
  return `${h % 12 || 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/** `8 h 05 min`, the dial's light left. */
export function lightLeft(fromMin: number, setMin: number): string {
  const d = Math.max(0, Math.round(setMin - fromMin))
  return `${Math.floor(d / 60)} h ${String(d % 60).padStart(2, '0')} min of light left`
}

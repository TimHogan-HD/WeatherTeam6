import { logger } from '../logger.js'
import { fetchWithRetry } from './openMeteo.js'
import { readMrmsPoints, type LatLon } from './mrmsGrib.js'
import { RAIN_NOW_MAX_AGE_MS, parseNumericRequired, type RainNow } from '@weatherteam6/types'

/**
 * NOAA MRMS radar rain rate (PrecipRate, mm/hr), a CONUS frame every 2 minutes
 * on AWS Open Data, landing about 3 minutes after its valid time. Owner
 * decision on #313 (2026-10-26): "raining now" is said from radar, never from
 * the forecast.
 */
const BUCKET = 'https://noaa-mrms-pds.s3.amazonaws.com'
const PRODUCT = 'CONUS/PrecipRate_00.00'

/** How far back the listing starts; wide enough to find a frame when the newest few are late. */
const LIST_WINDOW_MS = 20 * 60_000
/** A fetched frame serves every request on this instance for this long; the next frame is 2 minutes away. */
const REUSE_MS = 2 * 60_000

type Frame = { validAt: Date; file: Buffer; fetchedAt: number }
let cached: Frame | null = null
/** The download under way, so a second request on this instance waits for it instead of fetching the file again. */
let pending: Promise<Frame | null> | null = null
/**
 * Points already read from the cached frame. A crag's screen asks for its rate
 * three times (the pill, `/conditions` and `/hourly`, whose hour covering now
 * takes it), and decoding the frame costs ~150 ms of CPU each time.
 */
let readPoints: { validAt: number; values: Map<string, number | null> } | null = null
const pointKey = (p: LatLon): string => `${p.lat},${p.lon}`

const KEY_TIME = /_(\d{8})-(\d{6})\.grib2\.gz$/

function keyFor(t: Date): string {
  const iso = t.toISOString()
  const stamp = `${iso.slice(0, 10).replaceAll('-', '')}-${iso.slice(11, 19).replaceAll(':', '')}`
  return `${PRODUCT}/${stamp.slice(0, 8)}/MRMS_PrecipRate_00.00_${stamp}.grib2.gz`
}

export function validTimeOfKey(key: string): Date | null {
  const m = KEY_TIME.exec(key)
  if (!m) return null
  const [d, t] = [m[1]!, m[2]!]
  const time = Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4)}Z`)
  return Number.isFinite(time) ? new Date(time) : null
}

/** One day's keys after `startAfter`, or null when the listing failed. */
async function listDay(prefix: string, startAfter: string | null): Promise<string[] | null> {
  const after = startAfter === null ? '' : `&start-after=${encodeURIComponent(startAfter)}`
  const res = await fetchWithRetry(`${BUCKET}/?list-type=2&prefix=${encodeURIComponent(prefix)}${after}`, 3)
  if (!res.ok) {
    logger.warn({ statusCode: res.status }, '[mrmsRate] listing non-ok')
    return null
  }
  return [...(await res.text()).matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]!).filter((k) => KEY_TIME.test(k))
}

/**
 * The newest frame's key, or null when the listing failed or held nothing
 * recent. Frames are filed by UTC day, so a window that crosses midnight
 * lists both days — otherwise the new day's frames go unseen until 00:20 UTC.
 */
async function newestKey(now: Date): Promise<string | null> {
  const from = keyFor(new Date(now.getTime() - LIST_WINDOW_MS))
  const dayOf = (key: string) => key.slice(0, key.lastIndexOf('/') + 1)
  const today = dayOf(keyFor(now))
  const lists = await Promise.all(
    dayOf(from) === today ? [listDay(today, from)] : [listDay(dayOf(from), from), listDay(today, null)],
  )
  if (lists.some((l) => l === null)) return null
  return lists.flatMap((l) => l!).sort().at(-1) ?? null
}

async function latestFrame(now: Date): Promise<Frame | null> {
  if (cached !== null && now.getTime() - cached.fetchedAt < REUSE_MS) return cached
  // Cleared however it ends, so a failure is asked again rather than remembered.
  pending ??= fetchLatestFrame(now).finally(() => {
    pending = null
  })
  return pending
}

async function fetchLatestFrame(now: Date): Promise<Frame | null> {
  const key = await newestKey(now)
  const validAt = key === null ? null : validTimeOfKey(key)
  if (key === null || validAt === null) return null
  if (cached !== null && cached.validAt.getTime() === validAt.getTime()) {
    cached = { ...cached, fetchedAt: now.getTime() }
    return cached
  }
  const res = await fetchWithRetry(`${BUCKET}/${key}`, 3)
  if (!res.ok) {
    logger.warn({ statusCode: res.status }, '[mrmsRate] frame non-ok')
    return null
  }
  cached = { validAt, file: Buffer.from(await res.arrayBuffer()), fetchedAt: now.getTime() }
  return cached
}

export type RainRates = {
  validAt: Date
  /** mm/hr at each point, in order; null where radar has no coverage. */
  ratesMmH: (number | null)[]
}

/**
 * Radar rain rate at each point from the newest frame, or null when there is
 * no frame younger than `RAIN_NOW_MAX_AGE_MS` — "no radar", never "no rain".
 */
export async function fetchRainRates(points: readonly LatLon[], now: Date = new Date()): Promise<RainRates | null> {
  let frame: Frame | null
  try {
    frame = await latestFrame(now)
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, '[mrmsRate] fetch failed after retries')
    return null
  }
  if (frame === null || now.getTime() - frame.validAt.getTime() > RAIN_NOW_MAX_AGE_MS) return null
  if (readPoints === null || readPoints.validAt !== frame.validAt.getTime()) {
    readPoints = { validAt: frame.validAt.getTime(), values: new Map() }
  }
  const memo = readPoints.values
  const missing = points.filter((p) => !memo.has(pointKey(p)))
  let values: (number | null)[]
  try {
    if (missing.length > 0) {
      const read = readMrmsPoints(frame.file, missing)
      missing.forEach((p, i) => memo.set(pointKey(p), read[i] ?? null))
    }
    values = points.map((p) => memo.get(pointKey(p)) ?? null)
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, '[mrmsRate] frame unreadable')
    cached = null
    readPoints = null
    return null
  }
  // MRMS marks "no coverage" and "missing" with negatives.
  return { validAt: frame.validAt, ratesMmH: values.map((v) => (v === null || v < 0 ? null : v)) }
}

/** Tests only. */
export function clearRainRateCache(): void {
  cached = null
  pending = null
  readPoints = null
}

/**
 * `GET /rain-now`'s body for the reader's places (#313), shared with
 * `GET /list`. `null` when there is no recent frame: an answer, not a fault,
 * since MRMS runs late often enough that an error would read as the app broken.
 */
export async function rainNowFor(
  places: readonly { id: string; lat: string; lon: string }[],
  now: Date = new Date(),
): Promise<RainNow | null> {
  // `lat`/`lon` are numeric columns and arrive from the driver as strings.
  const rates = await fetchRainRates(
    places.map((p) => ({ lat: parseNumericRequired(p.lat), lon: parseNumericRequired(p.lon) })),
    now,
  )
  if (rates === null) return null
  return {
    valid_at: rates.validAt.toISOString(),
    places: places.map((p, i) => ({ location_id: p.id, rate_mm_h: rates.ratesMmH[i] ?? null })),
  }
}

/**
 * One place's live rate out of `rainNowFor`'s answer, for the drying clock's
 * hour covering now (`toWeatherHours`). Null when there was no recent frame
 * or the place is not in it.
 */
export function placeRate(rainNow: RainNow | null, locationId: string): { valid_at: string; rate_mm_h: number | null } | null {
  const place = rainNow?.places.find((p) => p.location_id === locationId)
  return rainNow == null || place === undefined ? null : { valid_at: rainNow.valid_at, rate_mm_h: place.rate_mm_h }
}

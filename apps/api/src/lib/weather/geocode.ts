import type { GeocodeResult } from '@weatherteam6/types'
import { logger } from '../logger.js'
import { FETCH_BUDGET_MS, fetchWithRetry } from './openMeteo.js'
import { searchClimbingAreas } from './climbingAreas.js'

const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search'

/** Open-Meteo returns an empty result for a 1-character query, so don't spend a request on it. */
export const MIN_QUERY_LENGTH = 2
const DEFAULT_COUNT = 10
const MAX_COUNT = 20

type RawPlace = Record<string, unknown>

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/**
 * Row-level validation, matching the element-validation rule the Open-Meteo
 * forecast parsers follow: a row missing a name or usable coordinates is dropped
 * rather than passed through with nulls, because every field the client needs to
 * *identify* a place would then be missing. `elevation` is different — it is
 * genuinely optional (applyLapseRate skips the correction when it is null), so a
 * row without it is still useful and is kept.
 */
export function parseGeocodeResults(raw: unknown): GeocodeResult[] {
  const results = (raw as { results?: unknown } | null)?.results
  if (!Array.isArray(results)) return []

  const out: GeocodeResult[] = []
  let dropped = 0
  for (const entry of results) {
    if (typeof entry !== 'object' || entry === null) {
      dropped++
      continue
    }
    const place = entry as RawPlace
    const name = str(place['name'])
    const lat = num(place['latitude'])
    const lon = num(place['longitude'])
    const id = num(place['id'])
    if (name === null || lat === null || lon === null || id === null) {
      dropped++
      continue
    }
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      dropped++
      continue
    }
    out.push({
      id,
      name,
      lat,
      lon,
      elevation_m: num(place['elevation']),
      admin1: str(place['admin1']),
      country: str(place['country']),
      timezone: str(place['timezone']),
      feature_code: str(place['feature_code']),
    })
  }

  if (dropped > 0) {
    logger.warn({ dropped }, '[geocode] dropped unusable result rows')
  }
  return out
}

async function fetchPlaces(q: string, count: number, deadline: number): Promise<GeocodeResult[]> {
  const url = new URL(GEOCODE_URL)
  url.searchParams.set('name', q)
  url.searchParams.set('count', String(Math.min(Math.max(count, 1), MAX_COUNT)))
  url.searchParams.set('language', 'en')
  url.searchParams.set('format', 'json')

  logger.debug({ q }, '[geocode] searching places')

  const res = await fetchWithRetry(url.toString(), undefined, undefined, deadline)
  if (!res.ok) {
    // Body is logged at debug only, and truncated — same handling as the other
    // Open-Meteo callers, so a verbose upstream error can't land in prod logs.
    const body = await res.text().catch(() => '')
    logger.debug(
      { statusCode: res.status, body: body.slice(0, 200) },
      '[geocode] error response',
    )
    throw new Error(`Open-Meteo geocoding API returned ${res.status}`)
  }

  // A no-match search is a 200 with the `results` key absent entirely, not an
  // empty array — parseGeocodeResults treats both as [].
  return parseGeocodeResults(await res.json())
}

/**
 * Place-name search, proxied server-side so it obeys the same retry/backoff as
 * every other external call. Keyless — Open-Meteo geocoding needs no credential,
 * which is why it adds nothing to `.env.example` (§12.2).
 *
 * **Open-Meteo's own matching is comma-sensitive for "City State" queries.**
 * Measured live: `Minneapolis, MN` returns a match and the plain `Minneapolis MN`
 * does not, for the identical two words — confirmed from a real device, where a
 * user typed the comma-less form first and got "no place found". A query with an
 * internal space and no comma gets one retry with a comma inserted before the
 * last word before giving up; it only fires on a genuinely empty first result,
 * so it can never override or second-guess a match that already came back.
 *
 * @throws {Error} on HTTP failure after exhausting fetchWithRetry's 4 attempts.
 */
export async function searchPlaces(query: string, count = DEFAULT_COUNT): Promise<GeocodeResult[]> {
  const q = query.trim()
  if (q.length < MIN_QUERY_LENGTH) return []

  // Climbing areas first: the geocoder ranks by population. If the geocoder is
  // down the areas still answer — they are local data and were never at risk.
  const areas = searchClimbingAreas(q)
  let places: GeocodeResult[]
  try {
    places = await geocodePlaces(q, count)
  } catch (err) {
    if (areas.length === 0) throw err
    logger.warn('[geocode] place search failed; returning climbing areas only')
    places = []
  }
  return [...areas, ...places]
}

async function geocodePlaces(q: string, count: number): Promise<GeocodeResult[]> {
  // Shared by both searches: they run in turn, inside one request.
  const deadline = Date.now() + FETCH_BUDGET_MS
  const results = await fetchPlaces(q, count, deadline)
  if (results.length > 0) return results

  const lastSpace = q.lastIndexOf(' ')
  if (lastSpace <= 0 || q.includes(',')) return results

  const withComma = `${q.slice(0, lastSpace)},${q.slice(lastSpace)}`
  return fetchPlaces(withComma, count, deadline)
}

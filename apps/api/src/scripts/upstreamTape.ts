/**
 * Record the API's upstream weather calls once, then replay them, so `check:ui`
 * can run in CI without Open-Meteo's shared-IP rate limits or today's weather.
 *
 * A replayed response is moved forward by the days since it was recorded: every
 * date, date-time and epoch timestamp within `NEAR_DAYS` of the recording day
 * shifts by that many days, and the same rule turns request URLs into keys
 * (`start_date=@D-7`), so a request made on the replay day finds the one made on
 * the recording day. Dates further away (the 1991-2020 normals) stay literal.
 * Times of day do not move: an observation recorded at 14:00 replays at 14:00.
 */

const NEAR_DAYS = 400
const DAY_MS = 86_400_000

/** The tape's day is Minnesota's, where the checked crags are. */
const TAPE_TIME_ZONE = 'America/Chicago'

export interface TapeEntry {
  key: string
  status: number
  contentType: string | null
  body: string
}

export interface Tape {
  recordedOn: string
  entries: TapeEntry[]
}

export function tapeDay(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TAPE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

function dayNumber(isoDay: string): number {
  return Math.round(Date.UTC(Number(isoDay.slice(0, 4)), Number(isoDay.slice(5, 7)) - 1, Number(isoDay.slice(8, 10))) / DAY_MS)
}

function isoDayOf(n: number): string {
  return new Date(n * DAY_MS).toISOString().slice(0, 10)
}

export function daysBetween(fromDay: string, toDay: string): number {
  return dayNumber(toDay) - dayNumber(fromDay)
}

// Not `\b`: `2026-10-21T00:00` has no word boundary between the day and the T.
const DATE = /(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/g
// The look-behind skips the fraction digits of a coordinate.
const EPOCH_MS = /(?<![\d.])\d{13}(?!\d)/g
const EPOCH_SEC = /(?<![\d.])\d{10}(?!\d)/g

// A point picked on the map lands wherever the zoom animation settled, a little
// different each run (#403), so the place-naming calls key on ~1 km, not the
// exact fix. Only those two: a forecast keeps its exact point. A cell has edges,
// and a click that settles beside one lands in the next cell: `nearestPlace`.
const NAMES_A_POINT = /nominatim\.openstreetmap\.org\/reverse|\/v1\/elevation\?/
const COORD = /([?&](?:lat|lon|latitude|longitude)=)(-?\d+\.\d+)/g

function roundPoint(key: string): string {
  return NAMES_A_POINT.test(key) ? key.replace(COORD, (_, name: string, v: string) => `${name}${Number(v).toFixed(2)}`) : key
}

/** How far a replayed click may be from the recorded one and still be the same place, km. */
const SAME_PLACE_KM = 2

function pointOf(key: string): { lat: number; lon: number } | null {
  const found: Partial<Record<'lat' | 'lon', number>> = {}
  for (const [, name, v] of key.matchAll(COORD)) found[name!.includes('lat') ? 'lat' : 'lon'] = Number(v)
  return found.lat === undefined || found.lon === undefined ? null : { lat: found.lat, lon: found.lon }
}

/**
 * The recording of the same place-naming call nearest to `key`'s point, or
 * undefined when none is within `SAME_PLACE_KM`. Rounding alone failed runs at
 * random: the map's click settles near 45.415, so one run asked for 45.41 and
 * the next for 45.42, which the tape did not hold.
 */
function nearestPlace(key: string, entries: TapeEntry[]): TapeEntry | undefined {
  if (!NAMES_A_POINT.test(key)) return undefined
  const at = pointOf(key)
  if (at === null) return undefined
  const call = key.replace(COORD, '$1')
  let best: { entry: TapeEntry; km: number } | undefined
  for (const entry of entries) {
    const p = pointOf(entry.key)
    if (p === null || entry.key.replace(COORD, '$1') !== call) continue
    const km = 111.2 * Math.hypot(p.lat - at.lat, (p.lon - at.lon) * Math.cos((at.lat * Math.PI) / 180))
    if (km <= SAME_PLACE_KM && (best === undefined || km < best.km)) best = { entry, km }
  }
  return best?.entry
}

// A clock time after a date in a URL (`T00%3A02%3A01.799Z`): a window "the last 15 days to
// now" names the second it was asked, so a replay could never match it (USGS, 2026-12-16).
const URL_CLOCK = /(?<=@D[+-]\d+)T\d{2}(?::|%3A)\d{2}(?:(?::|%3A)\d{2}(?:\.\d+)?)?(?:Z|%2B00(?::|%3A)?00)?/gi

const IEM_DAY = /year([12])=(\d{4})&month\1=(\d{1,2})&day\1=(\d{1,2})/g
const IEM_MONTH = /(?<=[?&])year=(\d{4})&month=(\d{1,2})(?!\d)/g

/** `@D+3`: an offset in days, signed. */
function dayOffset(offset: number): string {
  return `${offset >= 0 ? '+' : ''}${offset}`
}

/**
 * `url` with each date near `anchorDay` written as its offset, the same on any day the
 * request is made. A date's clock time is dropped, and an epoch-seconds stamp near the
 * anchor (Wisconet's `start_time=`) becomes its day offset, for the same reason: such
 * windows end at the moment they were asked.
 */
export function tapeKey(url: string, anchorDay: string): string {
  const anchor = dayNumber(anchorDay)
  return roundPoint(url)
    // IEM's `year1=2026&month1=11&day1=4` (asos.py) as one date the next rule moves, and
    // its `year=2026&month=11` (daily.json) as a month offset.
    .replace(IEM_DAY, (_, n: string, y: string, m: string, d: string) => `ymd${n}=${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`)
    .replace(IEM_MONTH, (_, y: string, m: string) => {
      const [ay, am] = anchorDay.split('-').map(Number) as [number, number]
      return `month=@M${dayOffset((Number(y) - ay) * 12 + (Number(m) - am))}`
    })
    .replace(DATE, (whole) => {
      const offset = dayNumber(whole) - anchor
      return Math.abs(offset) <= NEAR_DAYS ? `@D${dayOffset(offset)}` : whole
    })
    .replace(URL_CLOCK, 'T*')
    .replace(EPOCH_SEC, (sec) => {
      const offset = Math.floor(Number(sec) / 86_400) - anchor
      return Math.abs(offset) <= NEAR_DAYS ? `@E${dayOffset(offset)}` : sec
    })
}

/** `body` with every date and epoch timestamp near `anchorDay` moved `days` later. */
export function shiftBody(body: string, anchorDay: string, days: number): string {
  if (days === 0) return body
  const anchor = dayNumber(anchorDay)
  const anchorSec = anchor * 86_400
  const near = (sec: number): boolean => Math.abs(sec - anchorSec) <= NEAR_DAYS * 86_400
  return body
    .replace(DATE, (whole) => {
      const n = dayNumber(whole)
      return Math.abs(n - anchor) <= NEAR_DAYS ? isoDayOf(n + days) : whole
    })
    .replace(EPOCH_MS, (ms) => (near(Number(ms) / 1000) ? String(Number(ms) + days * DAY_MS) : ms))
    .replace(EPOCH_SEC, (sec) => (near(Number(sec)) ? String(Number(sec) + days * 86_400) : sec))
}

/** Prefer a success: a recording that retried past a 5xx keeps the answer the app went on to use. */
export function addEntry(tape: Tape, entry: TapeEntry): void {
  const i = tape.entries.findIndex((e) => e.key === entry.key)
  if (i === -1) tape.entries.push(entry)
  else if (entry.status < 400 || tape.entries[i]!.status >= 400) tape.entries[i] = entry
}

export function isUpstream(url: string): boolean {
  const { hostname } = new URL(url)
  return hostname !== 'localhost' && hostname !== '127.0.0.1'
}

/**
 * Upstreams the tape cannot hold, asked live in every mode. MRMS radar (#313):
 * its frames are binary, its listing URL changes by the minute, and a replayed
 * frame is hours old, which the app rightly withholds. It is keyless AWS Open
 * Data with no allowance to protect, and has not failed a nightly.
 *
 * IEM's rain gauge archives (#479) were here too until 2026-12-16, when `tapeKey`
 * learned their `year1=…&day1=…` and `year=…&month=…` dates: a down IEM failed
 * nightlies that had nothing to do with the app.
 */
const OFF_TAPE = /^https:\/\/noaa-mrms-pds\.s3\.amazonaws\.com\//

function onTape(url: string): boolean {
  return isUpstream(url) && !OFF_TAPE.test(url)
}

export function requestUrl(input: Parameters<typeof fetch>[0]): string {
  return typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
}

/**
 * Wraps `realFetch` so every non-local request is written to `tape`. Local
 * requests (the API, vite) pass through untouched.
 */
export function recordingFetch(realFetch: typeof fetch, tape: Tape): typeof fetch {
  return async (input, init) => {
    const url = requestUrl(input)
    const res = await realFetch(input, init)
    if (!onTape(url)) return res
    const body = await res.clone().text()
    addEntry(tape, { key: tapeKey(url, tape.recordedOn), status: res.status, contentType: res.headers.get('content-type'), body })
    return res
  }
}

/** A `daily.json` key: one station's volunteer reports for one month (`cocorahsGauge.ts`). */
const IEM_MONTH_KEY = /\/api\/1\/daily\.json\?.*month=@M[+-]\d+/

/**
 * A month of a station's volunteer reports, rebuilt from every month of that station
 * the tape holds: each recorded body moved `days` later, its rows pooled and kept to
 * the month asked. The app asks one `daily.json` per month its six-day window touches,
 * so a tape recorded mid-month holds one month while a replay on the 1st to the 6th
 * asks for two; keying on the month alone made those days fail every run. Null when
 * the tape holds no month of that station.
 */
function volunteerMonth(url: string, key: string, tape: Tape, days: number): Response | null {
  const station = key.replace(/month=@M[+-]\d+/, '')
  const recorded = tape.entries.filter((e) => e.status === 200 && IEM_MONTH_KEY.test(e.key) && e.key.replace(/month=@M[+-]\d+/, '') === station)
  if (recorded.length === 0) return null
  const q = new URL(url).searchParams
  const prefix = `${q.get('year') ?? ''}-${(q.get('month') ?? '').padStart(2, '0')}-`
  const seen = new Set<string>()
  const rows: unknown[] = []
  for (const e of recorded) {
    const body = JSON.parse(shiftBody(e.body, tape.recordedOn, days)) as { data?: unknown }
    if (!Array.isArray(body.data)) continue
    for (const row of body.data as { date?: unknown }[]) {
      const date = typeof row.date === 'string' ? row.date : ''
      if (!date.startsWith(prefix) || seen.has(date)) continue
      seen.add(date)
      rows.push(row)
    }
  }
  return new Response(JSON.stringify({ data: rows }), { status: 200, headers: { 'content-type': 'application/json' } })
}

/** NOAA's hourly station file, one per station and UTC year (`hourlyUrl`, `uscrn.ts`). */
const STATION_YEAR = /\/uscrn\/products\/hourly02\/(\d{4})\/CRNH0203-\1-(.+)\.txt$/

/**
 * A station's hourly file for the year asked, rebuilt from every year of that station the
 * tape holds: its rows moved `days` later (their `YYYYMMDD` dates are not ones `shiftBody`
 * knows) and kept to that year. The year is in the URL, so a tape recorded in December
 * failed every run from the first UTC hour of January. A year with no rows yet is NCEI's
 * own 404 for a file it has not created. Null when the tape holds no file of that station.
 */
function stationYear(year: string, station: string, tape: Tape, days: number): Response | null {
  const recorded = tape.entries.filter((e) => e.status === 206 && STATION_YEAR.exec(e.key)?.[2] === station)
  if (recorded.length === 0) return null
  const rows = new Set<string>()
  for (const e of recorded) {
    // The first line of a tail is cut mid-row.
    for (const line of e.body.split('\n').slice(1)) {
      // Station, UTC date and time, local date and time, then the readings.
      const moved = line.replace(/^(\s*\d+\s+)(\d{8})(\s+\d{4}\s+)(\d{8})/, (_, a: string, utc: string, b: string, local: string) => `${a}${moveCompact(utc, days)}${b}${moveCompact(local, days)}`)
      if (moved.trim().split(/\s+/)[1]?.startsWith(year)) rows.add(moved)
    }
  }
  if (rows.size === 0) return new Response('not created yet', { status: 404 })
  return new Response(['cut row', ...[...rows].sort(), ''].join('\n'), { status: 206, headers: { 'content-type': 'text/plain' } })
}

/** `YYYYMMDD` moved `days` later. */
function moveCompact(date: string, days: number): string {
  return isoDayOf(dayNumber(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`) + days).replaceAll('-', '')
}

/**
 * `key` with every instant's day offset (`@D-14T*`, `@E+1`) moved by `by`. Those
 * instants are UTC and the key's anchor day is Minnesota's, so the same "last 15 days
 * to now" window keys one day apart depending on whether UTC has passed midnight:
 * a tape recorded on a Minnesota evening missed every replay made before one
 * (#777, USGS and Wisconet). All of a URL's instants come from one clock, so they
 * move together; a bare date (Open-Meteo's local `start_date`) does not move.
 */
export function shiftInstants(key: string, by: number): string {
  const move = (n: string) => dayOffset(Number(n) + by)
  return key
    .replace(/@D([+-]\d+)(?=T\*)/g, (_, n: string) => `@D${move(n)}`)
    .replace(/@E([+-]\d+)/g, (_, n: string) => `@E${move(n)}`)
}

/**
 * Serves non-local requests from `tape`, moved to `today`. A request the tape
 * does not hold gets a 404, which the app does not retry, and its URL goes on
 * `misses` for the run to fail on.
 */
export function replayingFetch(realFetch: typeof fetch, tape: Tape, today: string, misses: Set<string>): typeof fetch {
  const days = daysBetween(tape.recordedOn, today)
  // Keys recorded before `roundPoint` hold the exact fix; rounding them here is a no-op on the rest.
  const byKey = new Map(tape.entries.map((e) => [roundPoint(e.key), e]))
  return async (input, init) => {
    const url = requestUrl(input)
    if (!onTape(url)) return realFetch(input, init)
    const key = tapeKey(url, today)
    if (IEM_MONTH_KEY.test(key)) {
      const month = volunteerMonth(url, key, tape, days)
      if (month !== null) return month
      misses.add(url)
      return new Response('not on the tape', { status: 404 })
    }
    const file = STATION_YEAR.exec(url)
    const hourly = file === null ? null : stationYear(file[1]!, file[2]!, tape, days)
    if (hourly !== null) return hourly
    const entry = byKey.get(key) ?? byKey.get(shiftInstants(key, 1)) ?? byKey.get(shiftInstants(key, -1)) ?? nearestPlace(url, tape.entries)
    if (!entry) {
      misses.add(url)
      return new Response('not on the tape', { status: 404 })
    }
    return new Response(shiftBody(entry.body, tape.recordedOn, days), {
      status: entry.status,
      headers: entry.contentType ? { 'content-type': entry.contentType } : {},
    })
  }
}

/**
 * Parse a Govee app CSV export (owner, 2026-11-29). The thermometer talks to
 * the phone over Bluetooth, so Govee's cloud, and `collect-sensors`, sees it
 * only while the app is open nearby; the device keeps its own minute-by-minute
 * history, which the app exports. `npm run sensors:import` loads one.
 *
 * An export's timestamps are wall-clock time with no zone. The caller names
 * the zone the phone was in, and each row becomes a UTC instant here. Pure, for
 * the tests.
 */

export type ExportReading = { recorded_at: Date; temp_c: number | null; humidity_pct: number | null }

export type ParsedExport = { readings: ExportReading[]; skipped: { line: number; text: string }[] }

const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
const STAMP = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/

/** Offset of `timeZone` from UTC at `instant`, in ms (Chicago in winter: −6 h). */
function offsetMs(timeZone: string, instant: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant))
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return asUtc - Math.floor(instant / 1000) * 1000
}

/**
 * The UTC instants a wall-clock time can mean in `timeZone`: one normally, two
 * in the repeated hour when clocks fall back, none in the skipped spring hour.
 */
export function localCandidates(wallClockAsUtcMs: number, timeZone: string): number[] {
  const out = new Set<number>()
  for (const probe of [wallClockAsUtcMs - 12 * HOUR_MS, wallClockAsUtcMs + 12 * HOUR_MS]) {
    const candidate = wallClockAsUtcMs - offsetMs(timeZone, probe)
    if (candidate + offsetMs(timeZone, candidate) === wallClockAsUtcMs) out.add(candidate)
  }
  return [...out].sort((a, b) => a - b)
}

/** Throws on an unknown zone, so a typo fails before anything is written. */
export function assertTimeZone(timeZone: string): void {
  new Intl.DateTimeFormat('en-US', { timeZone })
}

function numberOrNull(field: string | undefined): number | null {
  if (field === undefined || field.trim() === '') return null
  const v = Number(field)
  return Number.isFinite(v) ? v : null
}

/**
 * Rows in file order. The export is chronological, so in the repeated
 * fall-back hour the earliest instant after the previous row is taken. A row
 * that cannot be read is reported in `skipped`, never guessed.
 */
export function parseGoveeExport(csv: string, timeZone: string): ParsedExport {
  assertTimeZone(timeZone)
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/)
  const header = (lines[0] ?? '').split(',').map((h) => h.trim().toLowerCase())
  const tempCol = header.findIndex((h) => h.startsWith('temperature'))
  const humidityCol = header.findIndex((h) => h.includes('humidity'))
  if (!header[0]?.startsWith('timestamp') || tempCol < 0 || humidityCol < 0) {
    throw new Error(`Not a Govee export: header is "${lines[0] ?? ''}"`)
  }
  const fahrenheit = header[tempCol]!.includes('fahrenheit')
  if (!fahrenheit && !header[tempCol]!.includes('celsius')) {
    throw new Error(`Temperature column names no unit: "${header[tempCol]}"`)
  }

  const readings: ExportReading[] = []
  const skipped: ParsedExport['skipped'] = []
  let previous = -Infinity
  for (const [i, raw] of lines.entries()) {
    if (i === 0 || raw.trim() === '') continue
    const fields = raw.split(',')
    const m = STAMP.exec((fields[0] ?? '').trim())
    const temp = numberOrNull(fields[tempCol])
    const rawHumidity = numberOrNull(fields[humidityCol])
    // As `parseGoveeState`: a humidity outside 0–100 is not a reading.
    const humidity = rawHumidity !== null && rawHumidity >= 0 && rawHumidity <= 100 ? rawHumidity : null
    if (m === null || (temp === null && humidity === null)) {
      skipped.push({ line: i + 1, text: raw })
      continue
    }
    const wall = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]))
    const candidates = localCandidates(wall, timeZone)
    const instant = candidates.find((c) => c > previous) ?? candidates[0]
    if (instant === undefined) {
      skipped.push({ line: i + 1, text: raw })
      continue
    }
    previous = instant
    readings.push({
      recorded_at: new Date(Math.floor(instant / MINUTE_MS) * MINUTE_MS),
      temp_c: temp === null ? null : fahrenheit ? ((temp - 32) * 5) / 9 : temp,
      humidity_pct: humidity,
    })
  }
  return { readings, skipped }
}

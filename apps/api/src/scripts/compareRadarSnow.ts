/**
 * **Does radar's veto erase real snow?** (#787 item 4.)
 *
 * `npm run compare:radar-snow --workspace=apps/api -- <cache.jsonl> [2025-01-05] [2025-02-14]`
 *
 * At 28 US airports, over a past winter, this compares the drying clock's rain
 * with radar's veto on every hour (the rule from 2026-11-02 to 2026-12-21) and
 * with the snow exception the app ships (`radarChecked`). The truth is the
 * airport's own heated gauge, run through the same Crag A clock.
 *
 * - Gauge, air and present weather: NCEI `global-hourly`, which stops in
 *   August 2025. Its successor (GHCNh) mixes 3 and 6 hour totals into the hourly
 *   column from April 2026 and lacks most winter weather codes: do not swap it in.
 * - Radar: MRMS Pass2, the product the app collects, cached in the file named.
 *   A re-run fetches only the hours missing from it. About four minutes a winter.
 * - Models: Open-Meteo's archive of past runs, through `rainMedian`.
 *
 * Results, 5 Jan to 14 Feb 2025: of 1,117 hours where the airport reported snow
 * with 0.2 mm or more in its gauge, the veto zeroed 18.2%. Wet rock read dry:
 *
 * | rock           | veto on snow | snow exception |
 * | -------------- | ------------ | -------------- |
 * | quartzite      | 44.2%        | 35.1%          |
 * | limestone      | 18.0%        | 14.3%          |
 * | quartz arenite | 21.9%        | 17.8%          |
 *
 * Dry rock read wet 0.3 to 0.6 points more often on those three, 1.5 on
 * `sandstone`. A heated gauge under-catches snow, so the truth itself is a
 * little dry. It says nothing about rock anyone touched.
 *
 * Network only, no database. Its output is the result.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import type { RockType } from '@weatherteam6/types'
import { THERMAL_MODEL, toWeatherHours } from '../lib/runs/hourlyReadings.js'
import { evaluateCragA } from '../lib/scoring/cragModel.js'
import { readMrmsPoints } from '../lib/weather/mrmsGrib.js'
import { fetchDeterministicHourly, fetchWithRetry, type HourlyPoint } from '../lib/weather/openMeteo.js'
import { RAIN_MODELS, radarChecked, rainMedian, wettingShare } from '../lib/weather/rainMedian.js'

/** NCEI station ids. */
const STATIONS: Record<string, string> = {
  MSP: '72658014922', DLH: '72745014913', STC: '72655014926', RST: '72644014925', INL: '72747014918',
  FAR: '72753014914', MKE: '72640014839', GRB: '72645014898', MSN: '72641014837', LSE: '72643014920',
  BTV: '72617014742', CON: '72605014745', ALB: '72518014735', SYR: '72519014771', BUF: '72528014733',
  PWM: '72606014764', DEN: '72565003017', COS: '72466093037', SLC: '72572024127', LEX: '72422093820',
  CHA: '72324013882', AVL: '72315003812', TYS: '72326013891', CRW: '72414013866', PIT: '72520094823',
  DSM: '72546014933', FSD: '72651014944', GRR: '72635094860',
}
const ROCKS: RockType[] = ['quartzite', 'limestone', 'sandstone', 'sandstone_quartz_arenite']
const BUCKET = 'https://noaa-mrms-pds.s3.amazonaws.com/CONUS/MultiSensor_QPE_01H_Pass2_00.00'
const HOUR = 3_600_000
const DAY = 24 * HOUR
const WARMUP_HOURS = 7 * 24
const RADAR_LANES = 4
/** A station with fewer of its hours reported is left out, never read as dry. */
const MIN_COVERAGE = 0.93

type Gauge = { lat: number; lon: number; mm: Map<number, number>; snowing: Set<number> }
const isoDate = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

/** The airport's routine hourly reports (`FM-15`, near :53), keyed by the hour's end. */
async function gauge(id: string, from: number, to: number): Promise<Gauge> {
  const res = await fetchWithRetry(
    `https://www.ncei.noaa.gov/access/services/data/v1?dataset=global-hourly&stations=${id}&startDate=${isoDate(from)}` +
      `&endDate=${isoDate(to + DAY)}&format=csv&dataTypes=AA1,AW1,MW1&includeStationLocation=1`,
  )
  if (!res.ok) throw new Error(`${res.status} from NCEI`)
  const rows = (await res.text()).trim().split('\n').map((l) =>
    [...l.matchAll(/("[^"]*"|[^,]*)(,|$)/g)].map((m) => (m[1] ?? '').replace(/"/g, '')),
  )
  const head = rows[0] ?? []
  const col = (r: string[], name: string): string => r[head.indexOf(name)] ?? ''
  const out: Gauge = { lat: NaN, lon: NaN, mm: new Map(), snowing: new Set() }
  for (const r of rows.slice(1)) {
    if (col(r, 'REPORT_TYPE') !== 'FM-15') continue
    const at = new Date(`${col(r, 'DATE')}Z`)
    if (at.getUTCMinutes() < 45) continue
    out.lat = Number(col(r, 'LATITUDE'))
    out.lon = Number(col(r, 'LONGITUDE'))
    const end = Math.floor(at.getTime() / HOUR) * HOUR + HOUR
    // A METAR with no precipitation group measured none. '2' is a trace, read as 0.1 mm.
    const [hours, tenths, condition] = col(r, 'AA1').split(',')
    if (!hours) out.mm.set(end, 0)
    else if (hours === '01' && tenths !== undefined && tenths !== '9999') out.mm.set(end, condition === '2' ? 0.1 : Number(tenths) / 10)
    // WMO present weather: 70s are snow, 85 and 86 snow showers.
    if ([col(r, 'AW1'), col(r, 'MW1')].some((w) => /^(7\d|8[56])/.test(w))) out.snowing.add(end)
  }
  return out
}

/** Radar at every station, by hour's end, read through the cache file. An hour not fetched stays absent. */
async function radar(cache: string, from: number, to: number, points: { lat: number; lon: number }[]) {
  const out = new Map<number, (number | null)[]>()
  if (existsSync(cache)) {
    for (const line of readFileSync(cache, 'utf8').split('\n').filter(Boolean)) {
      const r = JSON.parse(line) as { h: string; v: (number | null)[] }
      if (r.v.length !== points.length) throw new Error(`${cache} was written for other stations`)
      out.set(Date.parse(`${r.h}:00:00Z`), r.v)
    }
  }
  const todo: number[] = []
  for (let t = from; t < to + DAY; t += HOUR) if (!out.has(t)) todo.push(t)
  let failed = 0
  const lane = async (): Promise<void> => {
    for (let t = todo.shift(); t !== undefined; t = todo.shift()) {
      const h = new Date(t).toISOString().slice(0, 13)
      const day = h.slice(0, 10).replaceAll('-', '')
      try {
        const res = await fetchWithRetry(`${BUCKET}/${day}/MRMS_MultiSensor_QPE_01H_Pass2_00.00_${day}-${h.slice(11)}0000.grib2.gz`)
        if (!res.ok) throw new Error(String(res.status))
        const v = readMrmsPoints(Buffer.from(await res.arrayBuffer()), points).map((x) => (x === null || x < 0 ? null : Math.round(x * 100) / 100))
        out.set(t, v)
        appendFileSync(cache, `${JSON.stringify({ h, v })}\n`)
      } catch {
        failed++
      }
    }
  }
  await Promise.all(Array.from({ length: RADAR_LANES }, lane))
  if (failed > 0) console.error(`${failed} radar hours not fetched; run again to retry them`)
  return out
}

type ModelHour = HourlyPoint & { at: number; rain: number | null; snow: number | null }

/** The four models' archive for the span, a week at a time (longer spans hang), with their rain and snow medians. */
async function modelled(lat: number, lon: number, from: number, to: number): Promise<ModelHour[]> {
  const byModel = new Map<string, HourlyPoint[]>()
  let last: Awaited<ReturnType<typeof fetchDeterministicHourly>> | null = null
  for (let t = from; t <= to; t += 7 * DAY) {
    last = await fetchDeterministicHourly({ lat, lon, elevation_m: null }, RAIN_MODELS, 0, 0, {
      start: isoDate(t),
      end: isoDate(Math.min(to, t + 6 * DAY)),
    })
    for (const m of last.models) byModel.set(m.model, [...(byModel.get(m.model) ?? []), ...m.hours])
  }
  const thermal = byModel.get(THERMAL_MODEL)
  if (last === null || thermal === undefined) throw new Error(`${THERMAL_MODEL} did not answer`)
  const median = rainMedian({ ...last, models: [...byModel].map(([model, hours]) => ({ model, hours, probability_is_shared: null })) })
  if (median === null) throw new Error('too few models for a rain median')
  return thermal.map((h) => ({
    ...h,
    at: Date.parse(`${h.valid_at_local}:00Z`),
    rain: median.byLocal.get(h.valid_at_local) ?? null,
    snow: median.snowByLocal.get(h.valid_at_local) ?? null,
  }))
}

type Tally = { miss: number; wet: number; falseWet: number; dry: number }
const pct = (a: number, b: number): string => (b === 0 ? '—' : `${((100 * a) / b).toFixed(1)}%`)

async function main(): Promise<void> {
  const [cache, start = '2025-01-05', end = '2025-02-14'] = process.argv.slice(2)
  if (!cache) throw new Error('usage: compare:radar-snow -- <cache.jsonl> [from] [to]')
  const from = Date.parse(`${start}T00:00:00Z`)
  const to = Date.parse(`${end}T00:00:00Z`)
  const names = Object.keys(STATIONS)
  const gauges = await Promise.all(names.map((n) => gauge(STATIONS[n]!, from, to)))
  const unplaced = names.filter((_, i) => !Number.isFinite(gauges[i]!.lat))
  if (unplaced.length > 0) throw new Error(`no hourly reports from ${unplaced.join(', ')}; global-hourly stops in August 2025`)
  const byHour = await radar(cache, from, to, gauges)

  const snow = { hours: 0, vetoed: 0, mm: 0, vetoedMm: 0 }
  const tallies = new Map<string, Tally>()
  let used = 0
  for (const [i, name] of names.entries()) {
    const g = gauges[i]!
    let hours: ModelHour[]
    try {
      hours = await modelled(g.lat, g.lon, from, to)
    } catch (err) {
      console.log(`  ${name}: skipped, ${err instanceof Error ? err.message : String(err)}`)
      continue
    }
    const coverage = hours.filter((h) => g.mm.has(h.at)).length / hours.length
    if (coverage < MIN_COVERAGE) {
      console.log(`  ${name}: skipped, its gauge reported ${pct(coverage, 1)} of hours`)
      continue
    }
    used++
    const radarAt = (ms: number) => byHour.get(ms)?.[i]
    // Snow passed as none is the rule before the exception: the veto on every hour.
    const sources: Record<string, (h: ModelHour) => number | null> = {
      'veto on snow': (h) => radarChecked(h.rain, h.at, radarAt, 0).precip_mm,
      'snow exception (shipped)': (h) => radarChecked(h.rain, h.at, radarAt, h.snow).precip_mm,
      'models alone': (h) => h.rain,
    }
    for (const h of hours) {
      const mm = g.mm.get(h.at)
      if (mm === undefined || mm < 0.2 || h.rain === null || !g.snowing.has(h.at)) continue
      const checked = radarChecked(h.rain, h.at, radarAt, 0)
      snow.hours++
      snow.mm += mm
      if (checked.byRadar && checked.precip_mm === 0) {
        snow.vetoed++
        snow.vetoedMm += mm
      }
    }
    const fetchedAt = new Date()
    const base = toWeatherHours(
      {
        model: THERMAL_MODEL,
        hours: hours.map(({ valid_at_local: _local, snowfall_cm: _snow, at, rain, snow: snowMm, ...rest }) => ({
          ...rest,
          valid_at: new Date(at),
          rain_median_mm: rain,
          snow_median_mm: snowMm,
        })),
        probability_is_shared: null,
        rain_models: [...RAIN_MODELS],
        fetched_at: fetchedAt,
        checked_at: fetchedAt,
      },
      null,
      null,
      0,
    ).hours
    const utcOffset = Math.round(g.lon / 15)
    for (const rockType of ROCKS) {
      const levels = (rain: (h: ModelHour) => number | null) =>
        evaluateCragA(
          base.map((b, k) => {
            const h = hours[k]!
            const mm = rain(h)
            return { ...b, precip_mm: mm, rain_mm: mm === null ? null : mm * wettingShare(h.rain, h.snow, h.temp_c) }
          }),
          { rockType, lat: g.lat, lon: g.lon },
        ).map((h) => h.rock?.level)
      // The few hours the gauge missed read radar's, else the models'.
      const truth = levels((h) => g.mm.get(h.at) ?? radarAt(h.at) ?? h.rain)
      for (const [source, rain] of Object.entries(sources)) {
        const key = `${rockType}|${source}`
        const t = tallies.get(key) ?? { miss: 0, wet: 0, falseWet: 0, dry: 0 }
        tallies.set(key, t)
        levels(rain).forEach((level, k) => {
          const real = truth[k]
          const local = (new Date(hours[k]!.at).getUTCHours() + utcOffset + 24) % 24
          if (k < WARMUP_HOURS || local < 8 || local > 18 || real === undefined || level === undefined) return
          if (real === 'dry') {
            t.dry++
            if (level !== 'dry') t.falseWet++
          } else {
            t.wet++
            if (level === 'dry') t.miss++
          }
        })
      }
    }
  }

  console.log(`\n=== compare:radar-snow === ${start} to ${end}, ${used} of ${names.length} airports, ${byHour.size} radar hours\n`)
  console.log(`  Hours the airport reported snow, 0.2 mm or more in its gauge: ${snow.hours}`)
  console.log(`  Zeroed by the veto: ${pct(snow.vetoed, snow.hours)} of the hours, ${pct(snow.vetoedMm, snow.mm)} of the water\n`)
  console.log(`  ${'rock'.padEnd(26)}${'rain from'.padEnd(28)}wet read dry   dry read wet`)
  for (const [key, t] of tallies) {
    const [rock = '', source = ''] = key.split('|')
    console.log(`  ${rock.padEnd(26)}${source.padEnd(28)}${pct(t.miss, t.wet).padStart(12)}${pct(t.falseWet, t.dry).padStart(15)}`)
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})

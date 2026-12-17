/**
 * **Does real ice outlive the week of history? Replayed over past winters.**
 *
 * `npm run compare:ice-history --workspace=apps/api [-- --winters 2025,2024] [--rock sandstone_soft]`
 *
 * Issue #787 item 2. Water on a frozen face is held as ice, but only while the
 * storm that brought it is inside the series: production reads `TRAILING_DAYS`
 * of history, and past that the walk starts from its assumed soak, which the
 * floor dries. A crag can then read Dry, and Good, on ice.
 *
 * For each cold known crag (one per `facts` entry, latitude 40° N or more) it
 * fetches a winter, 15 October to 31 March, from Open-Meteo's archive of past
 * model runs, with the same models, rain median and snow split `collect-runs`
 * and `/hourly` use (`toWeatherHours`, no radar). Each "now" every
 * `STEP_HOURS` is read twice: from `TRAILING_DAYS` behind it, as production
 * does, and from the whole season (`replayIceHistory`). It prints how often
 * the week reads Good inside the climbing hours where the season reads under
 * Good, how often with air at or below freezing, and each such run.
 *
 * The long read is the reference, not the truth: it carries the model's own
 * analysis rain and the freeze lock's guesses (`scoring.md`). The archive
 * stores each model's runs, not `collect-runs`' copies, so a gap here is the
 * archive's. Network only, no database. Its output is the result.
 */
import { KNOWN_CRAGS, ROCK_TYPES, type RockType } from '@weatherteam6/types'
import { TRAILING_DAYS } from '../lib/runs/deterministicFetch.js'
import { THERMAL_MODEL, toWeatherHours } from '../lib/runs/hourlyReadings.js'
import type { RunHour } from '../lib/runs/latestRuns.js'
import type { WeatherHour } from '../lib/scoring/hourlyConditions.js'
import { fetchDeterministicHourly, localTimeToUtc } from '../lib/weather/openMeteo.js'
import { RAIN_MODELS, rainMedian } from '../lib/weather/rainMedian.js'
import { replayIceHistory, type IceTally } from './iceHistory.js'

const STEP_HOURS = 3
/** Days of season behind the first replayed "now". */
const LEAD_DAYS = 30
const MIN_LAT = 40

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? undefined : process.argv[i + 1]
}

async function winterSeries(
  lat: number,
  lon: number,
  winter: number,
): Promise<{ hours: WeatherHour[]; offset: number } | null> {
  const res = await fetchDeterministicHourly({ lat, lon, elevation_m: null }, RAIN_MODELS, 0, 0, {
    start: `${winter}-10-15`,
    end: `${winter + 1}-03-31`,
  })
  const rain = rainMedian(res)
  const thermal = res.models.find((m) => m.model === THERMAL_MODEL)
  if (thermal === undefined || rain === null) return null
  const hours: RunHour[] = []
  for (const h of thermal.hours) {
    const at = localTimeToUtc(h.valid_at_local, res.utc_offset_seconds)
    if (at === null) continue
    const { valid_at_local: _local, snowfall_cm: _snow, ...rest } = h
    hours.push({
      ...rest,
      valid_at: at,
      rain_median_mm: rain.byLocal.get(h.valid_at_local) ?? null,
      snow_median_mm: rain.snowByLocal.get(h.valid_at_local) ?? null,
    })
  }
  const run = {
    model: THERMAL_MODEL,
    hours,
    probability_is_shared: null,
    rain_models: rain.models,
    fetched_at: res.fetched_at,
    checked_at: res.fetched_at,
  }
  return { hours: toWeatherHours(run, null, null, 0).hours, offset: res.utc_offset_seconds }
}

const pct = (k: number, n: number): string => (n === 0 ? '—' : `${((100 * k) / n).toFixed(1)}%`)
const f = (c: number | null): string => (c === null ? '—' : `${Math.round((c * 9) / 5 + 32)}°F`)

async function main(): Promise<void> {
  const winters = (arg('winters') ?? '2025').split(',').map(Number)
  const rockArg = arg('rock')
  if (rockArg !== undefined && !(ROCK_TYPES as readonly string[]).includes(rockArg)) {
    throw new Error(`--rock must be one of ${ROCK_TYPES.join(', ')}`)
  }
  const seen = new Set<string>()
  const crags = KNOWN_CRAGS.filter((c) => {
    const lat = (c.bbox.south + c.bbox.north) / 2
    if (lat < MIN_LAT || seen.has(c.facts)) return false
    seen.add(c.facts)
    return true
  })
  const total: IceTally = { n: 0, dryOnWet: 0, climbN: 0, goodOnNotGood: 0, goodOnNotGoodFrozen: 0, wetterShort: 0, episodes: [] }

  console.log(`\n=== compare:ice-history === (production reads ${TRAILING_DAYS} days back)\n`)
  console.log('  Climbing-hour "now"s the week reads Good and the season reads under Good.\n')
  for (const winter of winters) {
    for (const crag of crags) {
      const lat = (crag.bbox.south + crag.bbox.north) / 2
      const lon = (crag.bbox.west + crag.bbox.east) / 2
      const rockType = (rockArg ?? crag.rock_type) as RockType
      let series: Awaited<ReturnType<typeof winterSeries>>
      try {
        series = await winterSeries(lat, lon, winter)
      } catch (err) {
        console.log(`  ${winter} ${crag.name}: fetch failed — ${err instanceof Error ? err.message : String(err)}`)
        continue
      }
      if (series === null) {
        console.log(`  ${winter} ${crag.name}: no thermal run or rain median`)
        continue
      }
      const t = replayIceHistory(series.hours, { rockType, lat, lon }, {
        trailingHours: TRAILING_DAYS * 24,
        stepHours: STEP_HOURS,
        leadHours: LEAD_DAYS * 24,
        utcOffsetSeconds: series.offset,
      })
      for (const k of ['n', 'dryOnWet', 'climbN', 'goodOnNotGood', 'goodOnNotGoodFrozen', 'wetterShort'] as const) total[k] += t[k]
      total.episodes.push(...t.episodes)
      console.log(
        `  ${winter} ${crag.name.slice(0, 28).padEnd(28)} ${rockType.padEnd(24)} ` +
          `Good on not Good ${String(t.goodOnNotGood).padStart(3)}/${t.climbN} ${pct(t.goodOnNotGood, t.climbN).padStart(6)}` +
          `  frozen ${String(t.goodOnNotGoodFrozen).padStart(3)}  Dry on not Dry ${pct(t.dryOnWet, t.n).padStart(6)}  wetter ${pct(t.wetterShort, t.n).padStart(6)}`,
      )
      for (const e of t.episodes) {
        console.log(`      ${e.from.slice(0, 13)} → ${e.to.slice(0, 13)}Z  season ≤ ${e.longMax}, week ≥ ${e.shortMin}, air ${f(e.airC)}`)
      }
    }
  }
  console.log('\n  All crags:')
  console.log(`    Good on not Good  ${total.goodOnNotGood}/${total.climbN} = ${pct(total.goodOnNotGood, total.climbN)}, ${total.goodOnNotGoodFrozen} of them at or below freezing`)
  console.log(`    Dry on not Dry    ${total.dryOnWet}/${total.n} = ${pct(total.dryOnWet, total.n)}`)
  console.log(`    Week wetter       ${total.wetterShort}/${total.n} = ${pct(total.wetterShort, total.n)}  (the assumed soak's withholding)`)
  console.log(`    Runs              ${total.episodes.length}`)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})

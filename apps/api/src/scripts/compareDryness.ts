/**
 * **Which rain should the drying clock read? Measured against rain gauges.**
 *
 * `npm run compare:dryness --workspace=apps/api` (append `-- DLL POU` for only those stations)
 *
 * Issue #209: the dryness reading used `gfs_seamless`'s own rain while the chart
 * beside it drew the ensemble, and the two disagreed about whether it had
 * rained. This is the evidence behind `lib/weather/rainMedian.ts`.
 *
 * For each ASOS station below, over the past `PAST_DAYS`, it runs the real
 * Crag A clock (`evaluateCragA`) once per rain source and once on the
 * station's own hourly gauge (`p01i`, from the Iowa Environmental Mesonet),
 * with every other input from `gfs_seamless`. It then scores each source
 * against the gauge on daytime hours (08-18 local). `not dry` means wet or
 * drying.
 *
 * - **miss%** — of the hours the gauge's clock said not dry, the share this
 *   source called dry. The error that sends someone to wet rock.
 * - **false%** — of the hours the gauge's clock said dry, the share this source
 *   called not dry. The error that costs a day.
 * - **Peirce** — hit rate minus false-alarm rate. It ignores how rare wet hours
 *   are, which raw agreement does not: most hours are dry, so a source that
 *   never saw rain would agree ~90% of the time.
 *
 * **Every source is scored on the same hours** — those where the gauge and
 * every source gave a reading. One missing rain hour makes the clock withhold
 * until the rock could have dried, and when rain follows, that runs on through
 * exactly the wet stretches. Scoring each source on its own hours once made a
 * source look better for having gaps.
 *
 * **What the gauge is not.** A tipping bucket at an airport, up to tens of
 * kilometres from any crag, that undercatches drizzle and reports a trace as
 * `T` (counted here as 0.1 mm). It is the only hourly measurement of rain there
 * is, and it scores a point forecast at a point. The ensemble is absent because
 * Open-Meteo keeps ~4 days of its past hours; the archive (ERA5) is present
 * for comparison and runs days behind, so it cannot drive a live reading.
 *
 * **Lead time (issue #324).** Past hours are analysis or very short lead,
 * where the models already agree on when it rains. A second table scores rain
 * *rules* on what each model forecast one and two days ahead
 * (`precipitation_previous_dayN` from Open-Meteo's Previous Runs API), with lead
 * 0 from the same API as the baseline. Crag A re-wets at `WET_MM` (0.05 mm), so a
 * per-hour median rarely misses the rain; it shrinks it. When the models put a
 * shower in different hours, the median's storm total is a fraction of each
 * model's, and the clock, which sizes the drying window from the storm total,
 * dries the rock early. Every candidate keeps the amount:
 *
 * - **median, hourly (before)** — the rule before #324, as the baseline.
 * - **rainMedian (shipped)** — the function the clock reads, called as is.
 * - **rolling, N h** — the median of each model's centred N-hour mean. A mean, not
 *   a sum, so a storm keeps its total. `rolling, 6 h` is what shipped, strict
 *   about gaps; the shipped one differs only at a series' ends and gaps.
 * - **vote, ±N h** — when at least 2 models reach `REWETTING_PRECIP_MM` within ±N
 *   hours, the mean of those models' ±N-hour means; otherwise the median.
 *
 * A third table scores whole days: the rock at the hour `dayRepresentative`
 * picks, which is what a day tile reads. That table decided #324.
 *
 * **Volunteer gauges (#463).** Red Wing, Two Harbors and Boulder have no
 * airport gauge that reads rain (`STUCK_GAUGES`), so a last table scores the
 * same rules at their crags against CoCoRaHS volunteers: whether each rule's
 * total over a report's 24 hours reaches what the volunteer measured. One
 * reading a day cannot run the clock, so it scores the rain, not the rock.
 * `-- VOLUNTEER` runs only that table.
 *
 * Network only — no database. Its output is the result.
 */
import { placeClockOf, REWETTING_PRECIP_MM, type RockType } from '@weatherteam6/types'
import { dayRepresentative, evaluateCragA, rockLevelA } from '../lib/scoring/cragModel.js'
import type { RockLevel, WeatherHour } from '../lib/scoring/hourlyConditions.js'
import {
  DETERMINISTIC_MODELS,
  fetchDeterministicHourly,
  GLOBAL_DETERMINISTIC_MODELS,
  localTimeToUtc,
} from '../lib/weather/openMeteo.js'
import {
  fetchVolunteerReports,
  nearestVolunteerGauges,
  reportForDay,
  type VolunteerReport,
} from '../lib/weather/cocorahsGauge.js'
import { rainMedian } from '../lib/weather/rainMedian.js'
import {
  gauge,
  hourKey,
  previousRuns,
  shippedMedian,
  STATIONS,
  text,
  windowRain,
  zonedHourToUtc,
  type ByModel,
  type HourKey,
} from './rainGauges.js'

const PAST_DAYS = 90
/** The clock treats its first hour as soaked; a week clears every rock type's window. */
const WARMUP_HOURS = 7 * 24
const DAY_FIRST_HOUR = 8
const DAY_LAST_HOUR = 18
const ROCKS: RockType[] = ['quartzite', 'sandstone', 'limestone']

type Source = { name: string; rain: (key: HourKey) => number | null }

async function archive(lat: number, lon: number, from: Date, to: Date) {
  const day = (d: Date) => d.toISOString().slice(0, 10)
  const body = JSON.parse(
    await text(
      `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}` +
        `&start_date=${day(from)}&end_date=${day(to)}&hourly=precipitation&timezone=GMT`,
    ),
  ) as { hourly: { time: string[]; precipitation: (number | null)[] } }
  return new Map(body.hourly.time.map((t, i) => [t.slice(0, 13), body.hourly.precipitation[i] ?? null]))
}

const LEADS = [0, 1, 2] as const

const shift = (key: HourKey, hours: number): HourKey =>
  hourKey(new Date(new Date(`${key}:00:00Z`).getTime() + hours * 3_600_000))

function median(v: readonly number[]): number {
  const s = [...v].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

/** A model's mean rain over the hours `offsets` away from `key`, or null if any is unknown. */
function windowMean(series: Map<HourKey, number | null>, key: HourKey, offsets: readonly number[]): number | null {
  let sum = 0
  for (const o of offsets) {
    const v = series.get(shift(key, o))
    if (v == null) return null
    sum += v
  }
  return sum / offsets.length
}

const range = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)

/** Fewer than this many models at an hour is a gap, as in `rainMedian`. */
const MIN_MODELS = 3

type Rule = { name: string; rain: (byModel: ByModel, key: HourKey) => number | null }

function medianOver(byModel: ByModel, value: (series: Map<HourKey, number | null>) => number | null) {
  const known = [...byModel.values()].map(value).filter((v): v is number => v !== null)
  return known.length >= MIN_MODELS ? median(known) : null
}

const rolling = (label: string, offsets: number[]): Rule => ({
  name: `rolling, ${label}`,
  rain: (byModel, key) => medianOver(byModel, (s) => windowMean(s, key, offsets)),
})

const vote = (n: number): Rule => ({
  name: `vote, ±${n} h`,
  rain: (byModel, key) => {
    const hourly = medianOver(byModel, (s) => s.get(key) ?? null)
    if (hourly === null) return null
    const offsets = range(-n, n)
    const voters = [...byModel.values()].flatMap((s) => {
      const mean = windowMean(s, key, offsets)
      const reached = offsets.some((o) => (s.get(shift(key, o)) ?? 0) >= REWETTING_PRECIP_MM)
      return mean !== null && reached ? [mean] : []
    })
    return voters.length >= 2 ? voters.reduce((a, b) => a + b, 0) / voters.length : hourly
  },
})

/** The shipped `rainMedian` itself, on one lead's series stamped in UTC. */
function shippedRule(): Rule {
  const cache = new WeakMap<ByModel, ReadonlyMap<string, number | null>>()
  return {
    name: 'rainMedian (shipped)',
    rain: (byModel, key) => {
      let byLocal = cache.get(byModel)
      if (!byLocal) {
        byLocal = shippedMedian(byModel)
        cache.set(byModel, byLocal)
      }
      return byLocal.get(`${key}:00`) ?? null
    },
  }
}

const RULES: Rule[] = [
  { name: 'median, hourly (before)', rain: (byModel, key) => medianOver(byModel, (s) => s.get(key) ?? null) },
  shippedRule(),
  rolling('3 h', range(-1, 1)),
  rolling('6 h', range(-3, 2)),
  vote(1),
  vote(2),
]

/**
 * **The wetting threshold**, measured on the shipped rule: its rain below each of
 * these, mm/h, is read as none. `WET_MM` (0.05) is what ships. It was set when
 * an hour of rain was 0 or ≥ 0.1, but the six-hour mean spreads a shower into
 * hours of a few hundredths, each of which re-wets the rock and scores 0
 * (owner, Barn Bluff 2026-10-25: about 0.03 in forecast over an afternoon that
 * stayed dry, scored 0 from noon).
 *
 * **Measured 2026-10-26, 17 gauges, 90 days: raising it buys back fewer lost
 * days than the wet days it calls dry.** Limestone one day ahead, per day: 0.05
 * missed 17% of wet days and called 13% of dry days not dry; 0.1 missed 23% and
 * called 10%; 0.2 missed 32% and called 8%. Peirce was best at 0.05 or 0.1 on
 * every rock and lead, against either truth, and fell from 0.2 up. 0.05 stays.
 */
const WET_THRESHOLDS = [0.05, 0.1, 0.2, 0.3, 0.5] as const
const THRESHOLD_LEADS = [0, 1] as const
/**
 * Below this a gauge hour is a trace, which `gauge` counts as 0.1 mm. The
 * gauge's clock wets on a trace too, which favours a low threshold, so the
 * threshold table also scores against a truth that ignores traces.
 */
const TRACE_MM = 0.2

type Tally = { hit: number; miss: number; falseAlarm: number; correctDry: number }
const tallies = new Map<string, Tally>()
function count(key: string, truthWet: boolean, sourceWet: boolean): void {
  const t = tallies.get(key) ?? { hit: 0, miss: 0, falseAlarm: 0, correctDry: 0 }
  if (truthWet) {
    if (sourceWet) t.hit++
    else t.miss++
  } else if (sourceWet) t.falseAlarm++
  else t.correctDry++
  tallies.set(key, t)
}

async function run(): Promise<void> {
  const to = new Date()
  const from = new Date(to.getTime() - PAST_DAYS * 86_400_000)
  const order: string[] = []

  console.log(`\n=== compare:dryness — rain sources against ASOS gauges, past ${PAST_DAYS} days ===\n`)

  // `npm run compare:dryness -- DLL POU` runs only those stations.
  const only = process.argv.slice(2).map((s) => s.toUpperCase())
  for (const [station, near] of STATIONS.filter(([id]) => only.length === 0 || only.includes(id))) {
    try {
      const { rain: gauged, lat, lon } = await gauge(station, from, to)
      if (!Number.isFinite(lat)) throw new Error('no reports')
      const det = await fetchDeterministicHourly(
        { lat, lon, elevation_m: null },
        DETERMINISTIC_MODELS,
        1,
        PAST_DAYS,
      )
      const thermal = det.models.find((m) => m.model === 'gfs_seamless')
      if (!thermal) throw new Error('gfs_seamless did not answer')
      const utc = (local: string) => localTimeToUtc(local, det.utc_offset_seconds)

      const byModel = new Map(
        det.models.map((m) => [
          m.model,
          new Map(m.hours.flatMap((h) => {
            const at = utc(h.valid_at_local)
            return at ? [[hourKey(at), h.precip_mm] as const] : []
          })),
        ]),
      )
      const all = [...byModel.keys()]
      const at = (names: readonly string[], key: HourKey) => {
        const v = names.map((n) => byModel.get(n)?.get(key))
        return v.some((x) => x == null) ? null : (v as number[])
      }
      const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
      const shipped = rainMedian(det)
      const shippedByKey = new Map<HourKey, number | null>()
      for (const [local, mm] of shipped?.byLocal ?? []) {
        const when = utc(local)
        if (when) shippedByKey.set(hourKey(when), mm)
      }
      const reanalysis = await archive(lat, lon, from, to)
      const own = (n: string) => (k: HourKey) => byModel.get(n)?.get(k) ?? null

      const sources: Source[] = [
        { name: 'gfs_seamless (before #209)', rain: own('gfs_seamless') },
        { name: 'median, global (shipped)', rain: (k) => shippedByKey.get(k) ?? null },
        ...all.filter((n) => n !== 'gfs_seamless').map((n) => ({ name: n, rain: own(n) })),
        { name: 'median, all six', rain: (k) => { const v = at(all, k); return v && median(v) } },
        { name: 'mean, global', rain: (k) => { const v = at(GLOBAL_DETERMINISTIC_MODELS, k); return v && mean(v) } },
        { name: 'mean, all six', rain: (k) => { const v = at(all, k); return v && mean(v) } },
        { name: 'mean, all six, <0.2 mm = 0', rain: (k) => { const v = at(all, k); return v && (mean(v) < 0.2 ? 0 : mean(v)) } },
        { name: 'archive (ERA5)', rain: (k) => reanalysis.get(k) ?? null },
      ]
      for (const s of sources) if (!order.includes(s.name)) order.push(s.name)

      const base = thermal.hours.flatMap((h) => {
        const when = utc(h.valid_at_local)
        if (!when) return []
        const weather: WeatherHour = {
          valid_at: when.toISOString(),
          air_temp_c: h.temp_c,
          dewpoint_c: h.dewpoint_c,
          wind_kmh: h.wind_kmh,
          cloud_pct: h.cloud_pct,
          shortwave_wm2: h.shortwave_wm2,
          precip_mm: null,
        }
        return [{
          key: hourKey(when),
          localDate: h.valid_at_local.slice(0, 10),
          localHour: Number(h.valid_at_local.slice(11, 13)),
          weather,
        }]
      })
      const levels = (rain: (k: HourKey) => number | null, rock: RockType): (RockLevel | null)[] =>
        evaluateCragA(
          base.map((b) => ({ ...b.weather, precip_mm: rain(b.key) })),
          { rockType: rock, lat, lon },
        ).map((h) => rockLevelA(h.diagnostics.wetness_factor, rock))
      const warmEnd = base[WARMUP_HOURS]?.localDate ?? ''
      /** Per local date past the warm-up, the rock at the day's representative hour; null if it has none. */
      const dayLevels = (rain: (k: HourKey) => number | null, rock: RockType): Map<string, RockLevel | null> => {
        const hours = evaluateCragA(
          base.map((b) => ({ ...b.weather, precip_mm: rain(b.key) })),
          { rockType: rock, lat, lon },
        )
        const byDate = new Map<string, typeof hours>()
        base.forEach((b, i) => {
          if (b.localDate <= warmEnd) return
          byDate.set(b.localDate, [...(byDate.get(b.localDate) ?? []), hours[i]!])
        })
        return new Map([...byDate].map(([date, day]) => {
          const rep = dayRepresentative(day, placeClockOf(det))
          return [date, rep && rockLevelA(rep.diagnostics.wetness_factor, rock)]
        }))
      }

      for (const rock of ROCKS) {
        const truth = levels((k) => gauged.get(k) ?? null, rock)
        const bySource = sources.map((s) => levels(s.rain, rock))
        base.forEach((b, i) => {
          if (i < WARMUP_HOURS || b.localHour < DAY_FIRST_HOUR || b.localHour > DAY_LAST_HOUR) return
          const t = truth[i]
          if (t == null || bySource.some((l) => l[i] == null)) return
          sources.forEach((s, si) => count(`${rock}|${s.name}`, t !== 'dry', bySource[si]![i] !== 'dry'))
        })
      }

      // Every lead and rule on the same hours, so a rule with more gaps cannot look better.
      const runs = await previousRuns(lat, lon, from, to, LEADS)
      const leadRules = LEADS.flatMap((lead) =>
        RULES.map((rule) => ({ key: leadKey(lead, rule.name), rain: (k: HourKey) => rule.rain(runs.get(lead)!, k) })),
      )
      for (const rock of ROCKS) {
        const truth = levels((k) => gauged.get(k) ?? null, rock)
        const byRule = leadRules.map((r) => levels(r.rain, rock))
        base.forEach((b, i) => {
          if (i < WARMUP_HOURS || b.localHour < DAY_FIRST_HOUR || b.localHour > DAY_LAST_HOUR) return
          const t = truth[i]
          if (t == null || byRule.some((l) => l[i] == null)) return
          leadRules.forEach((r, ri) => count(`${rock}|${r.key}`, t !== 'dry', byRule[ri]![i] !== 'dry'))
        })

        // The app's day: the rock at the hour `dayRepresentative` picks, as a day tile shows it.
        const dayTruth = dayLevels((k) => gauged.get(k) ?? null, rock)
        const dayByRule = leadRules.map((r) => dayLevels(r.rain, rock))
        for (const [date, t] of dayTruth) {
          if (t == null || dayByRule.some((d) => d.get(date) == null)) continue
          leadRules.forEach((r, ri) => count(`${rock}|day|${r.key}`, t !== 'dry', dayByRule[ri]!.get(date) !== 'dry'))
        }
      }

      const shipped6h = shippedRule()
      const thresholdRules = THRESHOLD_LEADS.flatMap((lead) =>
        WET_THRESHOLDS.map((mm) => ({
          lead,
          mm,
          rain: (k: HourKey) => {
            const v = shipped6h.rain(runs.get(lead)!, k)
            return v !== null && v < mm ? 0 : v
          },
        })),
      )
      const truths = [
        { name: 'gauge', rain: (k: HourKey) => gauged.get(k) ?? null },
        {
          name: 'gauge, no traces',
          rain: (k: HourKey) => {
            const v = gauged.get(k) ?? null
            return v !== null && v < TRACE_MM ? 0 : v
          },
        },
      ]
      for (const rock of ROCKS) {
        const byRule = thresholdRules.map((r) => levels(r.rain, rock))
        const dayByRule = thresholdRules.map((r) => dayLevels(r.rain, rock))
        for (const truthSource of truths) {
          const truth = levels(truthSource.rain, rock)
          base.forEach((b, i) => {
            if (i < WARMUP_HOURS || b.localHour < DAY_FIRST_HOUR || b.localHour > DAY_LAST_HOUR) return
            const t = truth[i]
            if (t == null || byRule.some((l) => l[i] == null)) return
            thresholdRules.forEach((r, ri) =>
              count(`${rock}|hour|${thresholdKey(r.lead, truthSource.name, r.mm)}`, t !== 'dry', byRule[ri]![i] !== 'dry'),
            )
          })
          for (const [date, t] of dayLevels(truthSource.rain, rock)) {
            if (t == null || dayByRule.some((d) => d.get(date) == null)) continue
            thresholdRules.forEach((r, ri) =>
              count(`${rock}|day|${thresholdKey(r.lead, truthSource.name, r.mm)}`, t !== 'dry', dayByRule[ri]!.get(date) !== 'dry'),
            )
          }
        }
      }
      const wetHours = [...gauged.values()].filter((mm) => mm !== null && mm >= 0.05).length
      console.log(`  ${station.padEnd(4)} ${near.padEnd(20)} ${String(wetHours).padStart(4)} wet hours on the gauge`)
    } catch (err) {
      console.log(`  ${station.padEnd(4)} ${near.padEnd(20)} skipped: ${(err as Error).message}`)
    }
  }

  for (const rock of ROCKS) {
    console.log(`\n  ${rock}`)
    table(rock, order, true)
  }
  console.log(`\n=== by lead (issue #324) — rules on the four global models, as forecast N days ahead ===`)
  for (const rock of ROCKS) {
    for (const lead of LEADS) {
      console.log(`\n  ${rock}, lead ${lead} day${lead === 1 ? '' : 's'}`)
      table(rock, RULES.map((r) => leadKey(lead, r.name)), false)
    }
  }
  console.log(`\n=== by lead, per day — the rock at the hour dayRepresentative picks; "hours" counts days ===`)
  for (const rock of ROCKS) {
    for (const lead of LEADS) {
      console.log(`\n  ${rock}, lead ${lead} day${lead === 1 ? '' : 's'}`)
      table(rock, RULES.map((r) => `day|${leadKey(lead, r.name)}`), false)
    }
  }
  console.log(`\n=== wetting threshold — the shipped rule with its rain below N mm/h read as none ===`)
  for (const span of ['hour', 'day'] as const) {
    for (const rock of ROCKS) {
      for (const lead of THRESHOLD_LEADS) {
        console.log(`\n  ${rock}, lead ${lead} day${lead === 1 ? '' : 's'}, per ${span}`)
        table(
          rock,
          ['gauge', 'gauge, no traces'].flatMap((truth) => WET_THRESHOLDS.map((mm) => `${span}|${thresholdKey(lead, truth, mm)}`)),
          false,
        )
      }
    }
  }
  if (only.length === 0 || only.includes('VOLUNTEER')) await volunteerTables(from, to)
  console.log('')
}

/**
 * **Crags whose airport gauge is stuck at zero** (`STUCK_GAUGES`), scored
 * against volunteer gauges instead (#463). Coordinates are the crags', to the
 * nearest few hundred metres; the volunteers are the nearest that report
 * (`nearestVolunteerGauges`).
 */
const VOLUNTEER_SITES: [name: string, lat: number, lon: number, tz: string][] = [
  ['Barn Bluff, Red Wing MN', 44.569, -92.522, 'America/Chicago'],
  ['Shovel Point MN', 47.318, -91.207, 'America/Chicago'],
  ['Eldorado Canyon CO', 39.931, -105.289, 'America/Denver'],
]

/**
 * A report window is wet at these totals: 0.254 mm is 0.01 in, the least a
 * volunteer writes down (a trace is below it), and 2.54 mm is 0.1 in.
 */
const VOLUNTEER_WET_MM = [0.254, 2.54] as const

/**
 * **The rain rules against volunteer gauges, one report at a time.** A volunteer
 * reads once a day, so this cannot run the clock: it asks whether each rule's
 * forecast total over the report's own 24 hours (usually 7 am to 7 am) reaches
 * the threshold when the gauge's did. Each day takes the nearest volunteer whose
 * report stands for it (`reportForDay`), as the trip look back does; a skipped
 * report is no truth. Every lead and rule is scored on the same reports.
 *
 * **Measured 2026-11-03, three crags, 263 reports over 90 days: the shipped
 * rule holds.** One day ahead, `rainMedian` had the best Peirce at 0.254 mm
 * (0.621; it missed 19% of wet reports) and was within 0.02 of the best at
 * 2.54 mm (0.766, `rolling, 3 h` 0.779). The hourly median it replaced trailed
 * at every lead.
 */
async function volunteerTables(from: Date, to: Date): Promise<void> {
  console.log(
    `\n=== volunteer gauges (#463) — rain rules over each report's 24 hours, where the airport gauge is stuck; ` +
      `"hours" counts reports, "not dry" the wet ones ===\n`,
  )
  const keys = LEADS.flatMap((lead) => RULES.map((r) => leadKey(lead, r.name)))
  const days: string[] = []
  for (let t = from.getTime() + 86_400_000; t < to.getTime() - 86_400_000; t += 86_400_000) {
    days.push(new Date(t).toISOString().slice(0, 10))
  }
  for (const [name, lat, lon, tz] of VOLUNTEER_SITES) {
    try {
      const candidates = nearestVolunteerGauges(lat, lon)
      if (candidates.length === 0) throw new Error('no volunteer gauge reports within reach')
      const reports = new Map<string, VolunteerReport[]>()
      for (const c of candidates) {
        try {
          reports.set(c.station, await fetchVolunteerReports(c.station, days))
        } catch (err) {
          console.log(`  ${name}: ${c.station} skipped: ${(err as Error).message}`)
        }
      }
      const runs = await previousRuns(lat, lon, from, to, LEADS)
      let scored = 0
      for (const day of days) {
        const report = candidates
          .map((c) => reportForDay(day, reports.get(c.station) ?? []))
          .find((r) => r !== null)
        if (!report || report.obs_hour === null) continue
        const end = zonedHourToUtc(report.report_date, report.obs_hour, tz)
        const totals = LEADS.flatMap((lead) =>
          RULES.map((rule) => windowRain((k) => rule.rain(runs.get(lead)!, k), end)),
        )
        if (totals.some((v) => v === null)) continue
        scored++
        for (const mm of VOLUNTEER_WET_MM) {
          keys.forEach((key, i) =>
            count(`volunteer|${mm}|${key}`, report.rain_mm >= mm, totals[i]! >= mm),
          )
        }
      }
      const stations = candidates.map((c) => `${c.station} ${c.distance_km} km`).join(', ')
      console.log(`  ${name.padEnd(24)} ${String(scored).padStart(4)} reports scored (${stations})`)
    } catch (err) {
      console.log(`  ${name.padEnd(24)} skipped: ${(err as Error).message}`)
    }
  }
  for (const mm of VOLUNTEER_WET_MM) {
    for (const lead of LEADS) {
      console.log(`\n  wet at ${mm} mm, lead ${lead} day${lead === 1 ? '' : 's'}`)
      table(`volunteer|${mm}`, RULES.map((r) => leadKey(lead, r.name)), false)
    }
  }
}

const leadKey = (lead: number, rule: string) => `lead ${lead}|${rule}`
const thresholdKey = (lead: number, truth: string, mm: number) => `lead ${lead}|vs ${truth}, wet at ${mm} mm`

/** `prefix` is a rock, or `volunteer|<mm>` for the volunteer tables. */
function table(prefix: string, names: readonly string[], sortByPeirce: boolean): void {
  const pct = (a: number, b: number) => (b === 0 ? '—' : ((100 * a) / b).toFixed(1)).padStart(7)
  console.log(`  ${'source'.padEnd(30)}  miss%  false%  Peirce   hours  not dry`)
  const rows = names.flatMap((name) => {
    const t = tallies.get(`${prefix}|${name}`)
    return t ? [{ name, t, peirce: t.hit / (t.hit + t.miss) - t.falseAlarm / (t.falseAlarm + t.correctDry) }] : []
  })
  if (sortByPeirce) rows.sort((a, b) => b.peirce - a.peirce)
  for (const { name, t, peirce } of rows) {
    const wet = t.hit + t.miss
    const dry = t.falseAlarm + t.correctDry
    const label = name.split('|').at(-1)!
    console.log(
      `  ${label.padEnd(30)}${pct(t.miss, wet)}${pct(t.falseAlarm, dry)}${peirce.toFixed(3).padStart(8)}${String(wet + dry).padStart(8)}${String(wet).padStart(9)}`,
    )
  }
}

run().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exitCode = 1
})

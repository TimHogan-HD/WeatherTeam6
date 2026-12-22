import { describe, expect, it } from 'vitest'
import type {
  ForecastSnapshot,
  RecentPrecip,
  HourlyReading,
  HourlySample,
  HourlySeries,
  ReadingsDay,
} from '@weatherteam6/types'
import {
  LIKELY_RAIN_PCT,
  chartHourAt,
  dayChance,
  dayTitle,
  nextDays,
  lastRainText,
  nextLikelyRain,
  rainDueText,
  shortDate,
  shortDay,
  shortSpan,
  chartWindow,
  rainSplitShown,
  rainSplitText,
  hourCovering,
  sourceParts,
} from './overview.js'
import { readingNow } from '@weatherteam6/types'
import { precipDays, precipSummary } from './precipHistory.js'

// Red Wing in September: UTC-5.
const OFFSET = -5 * 3600

const sample = (valid_at: string, local_date: string, over: Partial<HourlySample> = {}) =>
  ({ valid_at, local_date, temp_c: 15, precip_chance_pct: 0, ...over }) as HourlySample

const reading = (valid_at: string, over: Partial<HourlyReading> = {}): HourlyReading => ({
  valid_at,
  rock: { level: 'dry', qualified: true },
  friction: { level: 'great', condensing: false, qualified: true },
  score: 90,
  t_surface_c: 18,
  condensation_margin_c: 6,
  ...over,
})

// Partial fixtures: only the fields these functions read are set, so the
// cast stands in for a full `HourlySeries` the tests have no use for.
const series = (hours: HourlySample[], readingHours: HourlyReading[] = []): HourlySeries =>
  ({
    utc_offset_seconds: OFFSET,
    hours,
    readings: { model: 'gfs_seamless', unavailable_reason: null, hours: readingHours, days: [] },
  }) as unknown as HourlySeries

describe('chartWindow', () => {
  const H = 3_600_000
  // Local midnight on 9/28 is 05:00Z. The series starts there, as the API's does, and runs two days.
  const start = Date.parse('2026-09-28T05:00:00Z')
  const hours = Array.from({ length: 48 }, (_, i) =>
    sample(new Date(start + i * H).toISOString(), i < 24 ? '2026-09-28' : '2026-09-29'),
  )
  /** The `valid_at` of a local hour on 9/28; past 23 runs into 9/29. */
  const local = (hour: number) => new Date(start + hour * H).toISOString()

  it('runs sixteen hours on from the hour read as now, across midnight, and nothing before it', () => {
    // 20:40 local reads as the 21:00 hour, so 20:00 is past and not drawn.
    const nowMs = Date.parse(local(20)) + 40 * 60_000
    const w = chartWindow(series(hours), nowMs, false)
    expect(w?.hours[0]?.valid_at).toBe(readingNow(hours, nowMs)?.valid_at)
    expect(w?.hours.map((h) => h.hour)).toEqual([21, 22, 23, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])
    expect(w?.hours.at(-1)?.local_date).toBe('2026-09-29')
    expect(w?.fromMs).toBe(Date.parse(local(21)))
    expect(w?.toMs).toBe(Date.parse(local(37)))
  })

  it('moves with the clock, turning at the half hour', () => {
    const at = (hour: number, min: number) =>
      chartWindow(series(hours), Date.parse(local(hour)) + min * 60_000, false)?.hours[0]?.hour
    expect([at(0, 0), at(13, 29), at(13, 31), at(19, 59)]).toEqual([0, 13, 14, 20])
  })

  it('keeps every figure it was given, and a missing one as null rather than 0', () => {
    const given = [
      sample(local(10), '2026-09-28', { temp_c: 12, dewpoint_c: 10, wind_kmh: 8, precip_chance_pct: 20 }),
      sample(local(11), '2026-09-28', { temp_c: null, precip_chance_pct: null }),
    ]
    const [ten, eleven] = chartWindow(series(given), Date.parse(local(10)), false)?.hours ?? []
    expect(ten).toMatchObject({ tempC: 12, dewC: 10, windKmh: 8, chancePct: 20 })
    expect(eleven?.tempC).toBeNull()
    expect(eleven?.chancePct).toBeNull()
  })

  it('joins scores by instant, and scores nothing for a city', () => {
    // Listed out of order: a positional join would swap them.
    const rs = [reading(local(21), { score: 52 }), reading(local(15), { score: 8 })]
    const now = Date.parse(local(15))
    const scored = chartWindow(series(hours, rs), now, true)?.hours ?? []
    expect(scored.find((h) => h.valid_at === local(15))?.score).toBe(8)
    expect(scored.find((h) => h.valid_at === local(21))?.score).toBe(52)
    expect(scored.filter((h) => h.score !== null)).toHaveLength(2)
    expect(chartWindow(series(hours, rs), now, false)?.hours.every((h) => h.score === null)).toBe(true)
  })

  it('tolerates a response from an API older than the readings field', () => {
    const old = { utc_offset_seconds: OFFSET, hours } as unknown as HourlySeries
    expect(chartWindow(old, Date.parse(local(15)), true)?.hours.every((h) => h.score === null)).toBe(true)
  })

  it('has no window for a series with no hours', () => {
    expect(chartWindow(series([]), Date.parse(local(15)), false)).toBeNull()
  })
})

describe('chartHourAt', () => {
  const H = 3_600_000
  const base = Date.parse('2026-09-28T05:00:00Z')
  const at = (hour: number) => ({
    valid_at: String(hour),
    ms: base + hour * H,
    hour,
    local_date: '2026-09-28',
    tempC: null,
    dewC: null,
    chancePct: null,
    windKmh: null,
    score: null, dryness: null,
  })
  const t = (hour: number) => base + hour * H
  // 13:00 is missing from the run.
  const hours = [at(6), at(7), at(12), at(14), at(22)]

  it('selects the hour covering the moment, not the nearest mark', () => {
    expect(chartHourAt(hours, t(14.9))?.hour).toBe(14)
    expect(chartHourAt(hours, t(7.2))?.hour).toBe(7)
  })

  it('steps past a missing hour to the nearest one carried, and clamps at the ends', () => {
    expect(chartHourAt(hours, t(13.5))?.hour).toBe(12)
    expect(chartHourAt(hours, t(3))?.hour).toBe(6)
    expect(chartHourAt(hours, t(23.5))?.hour).toBe(22)
  })

  it('has nothing to select on an empty chart', () => {
    expect(chartHourAt([], t(12))).toBeNull()
  })
})

describe('dayChance', () => {
  it('is the day’s highest hourly chance, and unknown rather than 0% when no hour has one', () => {
    const hs = [
      sample('a', '2026-09-29', { precip_chance_pct: 6 }),
      sample('b', '2026-09-29', { precip_chance_pct: 24 }),
      sample('c', '2026-09-30', { precip_chance_pct: 90 }),
      sample('d', '2026-10-01', { precip_chance_pct: null }),
    ]
    expect(dayChance(hs, '2026-09-29')).toBe(24)
    expect(dayChance(hs, '2026-10-01')).toBeNull()
    expect(dayChance(hs, '2026-10-02')).toBeNull()
  })
})
describe('nextDays', () => {
  const row = (forecast_date: string, over: Partial<ForecastSnapshot> = {}) =>
    ({ forecast_date, temp_c_min: 8, temp_c_max: 19, score: 12, ...over }) as ForecastSnapshot

  const day = (local_date: string, score: number | null): ReadingsDay => ({
    local_date,
    window: null,
    best: score === null ? null : reading(`${local_date}T18:00:00Z`, { score }),
  })

  const forecast = [
    row('2026-09-27'),
    row('2026-09-28', { is_today: true }),
    row('2026-09-30'),
    row('2026-09-29'),
    row('2026-10-01'),
    row('2026-10-02'),
  ]

  const readings = (days: ReadingsDay[]) => ({ days, utcOffsetSeconds: OFFSET })

  it('lists the three days after today in date order', () => {
    const out = nextDays(forecast, '2026-09-28', null)
    expect(out.map((d) => d.local_date)).toEqual(['2026-09-29', '2026-09-30', '2026-10-01'])
    expect(out[0]?.title).toBe('Tuesday · 9/29')
  })

  it('starts at today when asked, for the Overview’s Today column', () => {
    const out = nextDays(forecast, '2026-09-28', null, 3, true)
    expect(out.map((d) => d.local_date)).toEqual(['2026-09-28', '2026-09-29', '2026-09-30'])
  })

  it('takes the score from the readings joined on date, never the forecast row’s own', () => {
    // Reversed: a positional join would give 9/29 the score of 10/01.
    const out = nextDays(
      forecast,
      '2026-09-28',
      readings([day('2026-10-01', 40), day('2026-09-30', 70), day('2026-09-29', 88)]),
    )
    expect(out.map((d) => d.score)).toEqual([88, 70, 40])
    expect(out.some((d) => d.score === 12)).toBe(false)
  })

  it('carries the day’s good hours, None when it has none, and nothing for a city', () => {
    const out = nextDays(forecast, '2026-09-28', readings([day('2026-09-29', 88)]))
    expect(out.map((d) => d.window)).toEqual(['None', null, null])
    expect(nextDays(forecast, '2026-09-28', null).every((d) => d.window === null)).toBe(true)
  })

  it('gives no score to a city or to a day the readings do not reach', () => {
    expect(nextDays(forecast, '2026-09-28', null).every((d) => d.score === null)).toBe(true)
    const partial = nextDays(forecast, '2026-09-28', readings([day('2026-09-29', 88)]))
    expect(partial.map((d) => d.score)).toEqual([88, null, null])
  })
})

describe('nextLikelyRain', () => {
  const now = Date.parse('2026-09-28T18:30:00Z')
  const h = (valid_at: string, local_date: string, pct: number | null) =>
    sample(valid_at, local_date, { precip_chance_pct: pct })

  it('names the first day with an hour at or above the threshold, and that day’s peak', () => {
    const out = nextLikelyRain(
      [
        h('2026-09-29T15:00:00Z', '2026-09-29', 20),
        h('2026-09-30T15:00:00Z', '2026-09-30', LIKELY_RAIN_PCT),
        h('2026-09-30T18:00:00Z', '2026-09-30', 71),
        h('2026-10-01T18:00:00Z', '2026-10-01', 95),
      ],
      now,
    )
    // Starts at the first likely hour, not the day's peak.
    expect(out).toEqual({ kind: 'likely', local_date: '2026-09-30', chancePct: 71, from_valid_at: '2026-09-30T15:00:00Z' })
  })

  it('ignores hours that have already happened', () => {
    const out = nextLikelyRain(
      [h('2026-09-28T18:00:00Z', '2026-09-28', 90), h('2026-09-28T19:00:00Z', '2026-09-28', 10)],
      now,
    )
    expect(out).toEqual({ kind: 'none', throughDate: '2026-09-28', peak: { local_date: '2026-09-28', chancePct: 10 } })
  })

  it('counts the hour in progress', () => {
    const out = nextLikelyRain([h('2026-09-28T19:00:00Z', '2026-09-28', 60)], now)
    expect(out.kind).toBe('likely')
  })

  it('says unknown, not dry, when no coming hour carries a chance', () => {
    const out = nextLikelyRain(
      [h('2026-09-29T15:00:00Z', '2026-09-29', null), h('2026-09-27T15:00:00Z', '2026-09-27', 0)],
      now,
    )
    expect(out).toEqual({ kind: 'unknown' })
  })

  it('reports how far the dry answer reaches, skipping null hours at the end', () => {
    const out = nextLikelyRain(
      [
        h('2026-09-29T15:00:00Z', '2026-09-29', 5),
        h('2026-10-01T15:00:00Z', '2026-10-01', 30),
        h('2026-10-02T15:00:00Z', '2026-10-02', null),
      ],
      now,
    )
    expect(out).toEqual({ kind: 'none', throughDate: '2026-10-01', peak: { local_date: '2026-10-01', chancePct: 30 } })
  })

  it('names the highest chance under the threshold, the earlier day on a tie, and none when every hour is 0%', () => {
    const out = nextLikelyRain(
      [
        h('2026-09-29T15:00:00Z', '2026-09-29', 12),
        h('2026-09-30T15:00:00Z', '2026-09-30', 38),
        h('2026-10-01T15:00:00Z', '2026-10-01', 38),
        h('2026-10-02T15:00:00Z', '2026-10-02', 21),
      ],
      now,
    )
    expect(out).toEqual({ kind: 'none', throughDate: '2026-10-02', peak: { local_date: '2026-09-30', chancePct: 38 } })
    const dry = nextLikelyRain([h('2026-09-29T15:00:00Z', '2026-09-29', 0), h('2026-09-30T15:00:00Z', '2026-09-30', 0)], now)
    expect(dry).toEqual({ kind: 'none', throughDate: '2026-09-30', peak: null })
  })
})

describe('date labels', () => {
  it('formats a row title and a short day, and says Today for today', () => {
    expect(dayTitle('2026-09-24')).toBe('Thursday · 9/24')
    expect(dayTitle('not-a-date')).toBeNull()
    expect(shortDay('2026-09-26', '2026-09-24')).toBe('Sat')
    expect(shortDay('2026-09-24', '2026-09-24')).toBe('Today')
  })
})

describe('shortDate', () => {
  it('dates a day a week out, so a Tuesday cannot read as yesterday', () => {
    expect(shortDate('2026-10-06', '2026-09-30')).toBe('Tue 10/6')
    expect(shortDate('2026-09-30', '2026-09-30')).toBe('Today')
    expect(shortDate('not-a-date', '2026-09-30')).toBe('not-a-date')
  })
})

describe('rainDueText', () => {
  // 2:30pm local on 9/28 (UTC-5). The hour stamped 16:00 local holds 3–4pm's rain.
  const now = Date.parse('2026-09-28T19:30:00Z')
  const at = (localHour: number, pct: number | null) =>
    sample(`2026-09-28T${String(localHour + 5).padStart(2, '0')}:00:00.000Z`, '2026-09-28', { precip_chance_pct: pct })

  it('names the hour rain starts, from the stamp that closes it', () => {
    expect(rainDueText([at(15, 10), at(16, LIKELY_RAIN_PCT), at(17, 90)], now, OFFSET)).toBe('Rain due 3pm')
  })

  it('says now when the likely hour is the one in progress', () => {
    expect(rainDueText([at(14, 90), at(15, 90)], now, OFFSET)).toBe('Rain due now')
  })

  it('says nothing past the window, below the line, or with no chance known', () => {
    expect(rainDueText([at(18, 90)], now, OFFSET)).toBeNull()
    expect(rainDueText([at(16, LIKELY_RAIN_PCT - 1)], now, OFFSET)).toBeNull()
    expect(rainDueText([at(16, null)], now, OFFSET)).toBeNull()
  })

  it('ignores an hour already over', () => {
    expect(rainDueText([at(13, 90), at(14, 0)], now, OFFSET)).toBeNull()
  })
})

describe('lastRainText', () => {
  /** Two local days of dry hours, with `wet` overriding chosen stamps. */
  function recent(wet: Record<string, number>): RecentPrecip {
    const hours = []
    for (const day of ['2026-09-29', '2026-09-30']) {
      for (let h = 0; h < 24; h++) {
        const stamp = `${day}T${String(h).padStart(2, '0')}:00`
        if (stamp > '2026-09-30T05:00') break
        hours.push({ valid_at_local: stamp, precip_mm: wet[stamp] ?? 0, rain_mm: wet[stamp] ?? 0, snowfall_cm: 0 })
      }
    }
    return { hours, utc_offset_seconds: OFFSET, from_date: '2026-09-29', models: [] }
  }
  // 05:00 on the 30th at UTC-5.
  const NOW = Date.parse('2026-09-30T10:00:00Z')
  const text = (r: RecentPrecip) => lastRainText(precipSummary(r, NOW), precipDays(r.hours).length)

  it('says Now for rain in the newest hour, and not from an answer held since', () => {
    const wet = recent({ '2026-09-30T05:00': 1 })
    expect(text(wet)).toBe('Now')
    expect(lastRainText(precipSummary(wet, NOW + 3 * 3_600_000), 2)).toBe('3h ago')
  })

  it('counts from the hour the rain ended, not the end of its day', () => {
    // 1 mm in one hour clears the real-rain line but not the old drying
    // model's 2 mm day, which is why the Overview no longer reads that model.
    expect(text(recent({ '2026-09-29T19:00': 1 }))).toBe('10h ago')
  })

  it('counts a shower below the real-rain line, as the Precip tab does (owner, 2026-11-02)', () => {
    expect(text(recent({ '2026-09-29T19:00': 1, '2026-09-30T02:00': 0.1 }))).toBe('3h ago')
    expect(text(recent({ '2026-09-30T05:00': 0.1 }))).toBe('Now')
  })

  it('says none in the window, naming the window', () => {
    expect(text(recent({}))).toBe('None in 2 days')
  })

  it('says now while real rain is in the newest hour', () => {
    expect(text(recent({ '2026-09-30T05:00': 2 }))).toBe('Now')
  })

  it('says nothing when the window has no hours', () => {
    expect(text({ hours: [], utc_offset_seconds: OFFSET, from_date: null })).toBeNull()
  })
})

describe('shortSpan', () => {
  // UTC-5: 16:00Z is 11 AM at the crag.
  const span = (from: string, to: string, hours: number) =>
    shortSpan({ from, to, hours, min_score: 80, qualified: true }, -5 * 3600)

  it('names the span on the crag’s own short clock, not the viewer’s', () => {
    expect(span('2026-09-28T16:00:00Z', '2026-09-28T19:00:00Z', 4)).toBe('11a–2p')
  })

  it('says one hour once, all day as words, and no window as None', () => {
    expect(span('2026-09-28T16:00:00Z', '2026-09-28T16:00:00Z', 1)).toBe('11a')
    expect(span('2026-09-28T05:00:00Z', '2026-09-29T04:00:00Z', 24)).toBe('All day')
    expect(shortSpan(null, 0)).toBe('None')
  })

  it('falls back to the length rather than printing a clock it cannot read', () => {
    expect(span('not a time', '2026-09-28T19:00:00Z', 4)).toBe('4h')
  })
})
describe('rainSplitShown', () => {
  const at = (score: number, rain_split?: ReadingsDay['rain_split']): ReadingsDay[] => [
    { local_date: '2026-09-22', window: null, best: reading('2026-09-22T15:00:00Z', { score }), ...(rain_split === undefined ? {} : { rain_split }) },
  ]

  it('shows two or more wet models on a day scored 70 or more', () => {
    expect(rainSplitShown(at(70, { wet: 2, models: 4 }), '2026-09-22')).toEqual({ wet: 2, models: 4 })
    expect(rainSplitShown(at(79, { wet: 2, models: 4 }), '2026-09-22')).toEqual({ wet: 2, models: 4 })
    expect(rainSplitShown(at(100, { wet: 2, models: 3 }), '2026-09-22')).toEqual({ wet: 2, models: 3 })
  })

  it('stays quiet under 70, with one wet model, and for a field an older API never sent', () => {
    expect(rainSplitShown(at(69, { wet: 4, models: 4 }), '2026-09-22')).toBeNull()
    expect(rainSplitShown(at(95, { wet: 1, models: 4 }), '2026-09-22')).toBeNull()
    expect(rainSplitShown(at(95, null), '2026-09-22')).toBeNull()
    expect(rainSplitShown(at(95), '2026-09-22')).toBeNull()
    expect(rainSplitShown(undefined, '2026-09-22')).toBeNull()
    expect(rainSplitShown(at(95, { wet: 2, models: 4 }), '2026-09-23')).toBeNull()
  })

  it('reads aloud as a count', () => {
    expect(rainSplitText({ wet: 3, models: 4 })).toBe("3 of 4 weather models say it'll be wet")
  })
})

describe('hourCovering', () => {
  const H = 3_600_000
  const t0 = Date.parse('2026-09-28T15:00:00Z')
  const cols = [{ startMs: Number.NaN }, { startMs: t0 }, { startMs: t0 + H }]

  it('takes the column that starts at or before now and ends after it', () => {
    expect(hourCovering(cols, t0)).toBe(cols[1])
    expect(hourCovering(cols, t0 + H - 1)).toBe(cols[1])
    // The end belongs to the next hour, never to both.
    expect(hourCovering(cols, t0 + H)).toBe(cols[2])
  })

  it('is null outside every column, and a column with no readable start covers nothing', () => {
    expect(hourCovering(cols, t0 - 1)).toBeNull()
    expect(hourCovering(cols, t0 + 2 * H)).toBeNull()
    expect(hourCovering([{ startMs: Number.NaN }], t0)).toBeNull()
  })
})

describe('sourceParts', () => {
  const now = Date.parse('2026-09-28T15:10:00Z')
  const withModel = (model: string | null, hrrr_through: string | null = null): HourlySeries =>
    ({ ...series([sample('2026-09-28T15:00:00Z', '2026-09-28')]), model, hrrr_through }) as unknown as HourlySeries

  it('says nothing it was not told: no series and no rain models is no line', () => {
    expect(sourceParts(undefined, null, false, now)).toEqual([])
    expect(sourceParts(undefined, [], true, now)).toEqual([])
  })

  it('names the air model only when the series names one and has an hour near now', () => {
    expect(sourceParts(withModel('ecmwf_ifs025'), null, false, now)).toEqual(['Air: ECMWF'])
    expect(sourceParts(withModel(null), null, false, now)).toEqual([])
    const farFromNow = Date.parse('2026-09-30T15:00:00Z')
    expect(sourceParts(withModel('ecmwf_ifs025'), null, false, farFromNow)).toEqual([])
  })

  it('calls gfs_seamless HRRR inside hrrr_through and GFS past it', () => {
    expect(sourceParts(withModel('gfs_seamless', '2026-09-29T00:00:00Z'), null, false, now)).toEqual(['Air: HRRR'])
    expect(sourceParts(withModel('gfs_seamless', '2026-09-28T12:00:00Z'), null, false, now)).toEqual(['Air: GFS'])
  })

  it('names one rain model, or the median of several, each once', () => {
    expect(sourceParts(undefined, ['gfs_seamless'], false, now)).toEqual(['rain: GFS'])
    expect(sourceParts(undefined, ['gfs_seamless', 'gfs_global', 'ecmwf_ifs025'], false, now)).toEqual([
      'rain: median of GFS, ECMWF',
    ])
  })

  it('names radar only when the response says it decided an hour, and only beside the rain models', () => {
    expect(sourceParts(undefined, ['gfs_seamless'], true, now)).toEqual(['rain: GFS, checked against NOAA radar'])
    expect(sourceParts(withModel('ecmwf_ifs025'), null, true, now)).toEqual(['Air: ECMWF'])
  })
})

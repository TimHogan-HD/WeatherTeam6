import { describe, expect, it } from 'vitest'
import type { HourlyReading, HourlyReadings, HourlySample, HourlySeries, ReadingsDay, SkyDay, SkySeries } from '@weatherteam6/types'
import { skyToday, toConditionsReadings } from './conditionsReadings.js'

const hour = (validAt: string, score: number): HourlyReading => ({
  valid_at: validAt,
  rock: { level: 'dry', qualified: true },
  friction: { level: 'good', condensing: false, qualified: true },
  score,
  t_surface_c: 18,
  condensation_margin_c: 4,
})

const day = (localDate: string): ReadingsDay => ({
  local_date: localDate,
  window: {
    from: `${localDate}T13:00:00.000Z`,
    to: `${localDate}T16:00:00.000Z`,
    hours: 4,
    min_score: 70,
    qualified: true,
  },
  best: hour(`${localDate}T15:00:00.000Z`, 88),
})

const readings = (over: Partial<HourlyReadings> = {}): HourlyReadings => ({
  model: 'gfs_seamless',
  unavailable_reason: null,
  hours: [
    hour('2026-09-21T14:00:00.000Z', 80),
    hour('2026-09-21T15:00:00.000Z', 88),
    hour('2026-09-22T15:00:00.000Z', 60),
  ],
  days: [day('2026-09-21'), day('2026-09-22')],
  ...over,
})

const sample = (validAt: string, localDate: string, precipMm: number | null = 0): HourlySample => ({
  valid_at: validAt,
  local_date: localDate,
  temp_c: null,
  dewpoint_c: null,
  humidity_pct: null,
  precip_mm: null,
  wind_kmh: null,
  wind_gust_kmh: null,
  wind_dir_deg: null,
  cloud_pct: null,
  pressure_hpa: null,
  temp_c_p10: null,
  temp_c_p50: null,
  temp_c_p90: null,
  wind_kmh_p10: null,
  wind_kmh_p50: null,
  wind_kmh_p90: null,
  precip_mm_mean: precipMm,
  precip_mm_p10: null,
  precip_mm_p90: null,
  precip_chance_pct: null,
  member_count: 143,
})

/** The fields of the series this reads. `-6h` so a UTC offset would show. */
const series = (
  r: HourlyReadings = readings(),
  checkedAt?: string | null,
  hours: HourlySample[] = [],
): Pick<HourlySeries, 'readings' | 'utc_offset_seconds' | 'checked_at' | 'hours' | 'sky'> => ({
  readings: r,
  hours,
  utc_offset_seconds: -6 * 3600,
  ...(checkedAt === undefined ? {} : { checked_at: checkedAt }),
})

describe('toConditionsReadings', () => {
  /**
   * The Conditions list's week (owner, 2026-12-06): every day the readings
   * cover, and a strip per day by the same rule Daily draws. At UTC−6, 14:00Z
   * is 8 AM local: its column carries that hour's score, and the 15:00Z stamp's
   * rain is 9 AM's, read from the end of the hour, never 8 AM's.
   */
  it('carries the week as days and hour strips, on the location clock', () => {
    const out = toConditionsReadings(
      series(readings(), null, [
        sample('2026-09-21T14:00:00.000Z', '2026-09-21'),
        sample('2026-09-21T15:00:00.000Z', '2026-09-21'),
        sample('2026-09-21T16:00:00.000Z', '2026-09-21', 0.5),
      ]),
      '2026-09-21',
      new Date('2026-09-21T15:10:00.000Z'),
    )
    expect(out.days?.map((d) => d.local_date)).toEqual(['2026-09-21', '2026-09-22'])
    expect(out.strips?.map((s) => s.local_date)).toEqual(['2026-09-21', '2026-09-22'])
    const today = out.strips?.[0]?.marks ?? []
    expect(today.find((m) => m.hour === 8)).toEqual({ hour: 8, kind: 'score', score: 80 })
    expect(today.find((m) => m.hour === 9)).toEqual({ hour: 9, kind: 'rain' })
    // No row for 10 AM: a gap, never a score.
    expect(today.find((m) => m.hour === 10)).toEqual({ hour: 10, kind: 'gap' })
    // The second day has no hourly rows at all here: every column is a gap.
    expect(out.strips?.[1]?.marks.every((m) => m.kind === 'gap')).toBe(true)
  })

  /** The strips span the reader's climbing hours plus one each side (owner, 2026-12-07), not a fixed 7 to 7. */
  it('cuts the strips to the reader’s climbing hours, an hour either side', () => {
    const s = series(readings(), null, [sample('2026-09-21T14:00:00.000Z', '2026-09-21')])
    const at = new Date('2026-09-21T15:10:00.000Z')
    const hoursOf = (climbHours?: { first: number; last: number }) =>
      toConditionsReadings(s, '2026-09-21', at, climbHours).strips?.[0]?.marks.map((m) => m.hour)
    expect(hoursOf()).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19])
    expect(hoursOf({ first: 9, last: 12 })).toEqual([8, 9, 10, 11, 12, 13])
  })

  it('carries the model and picks the hour covering now', () => {
    const out = toConditionsReadings(
      series(),
      '2026-09-21',
      new Date('2026-09-21T15:10:00.000Z'),
    )
    expect(out.model).toBe('gfs_seamless')
    expect(out.now?.valid_at).toBe('2026-09-21T15:00:00.000Z')
    expect(out.today?.local_date).toBe('2026-09-21')
    // The clock travels with the readings. Without it a surface would format a
    // window's times against whatever offset it had to hand — issue #33.
    expect(out.utc_offset_seconds).toBe(-6 * 3600)
  })

  it("carries the run's checked time, and null rather than absent when it had none", () => {
    const at = new Date('2026-09-21T15:10:00.000Z')
    expect(toConditionsReadings(series(readings(), '2026-09-21T14:55:00.000Z'), '2026-09-21', at).checked_at).toBe(
      '2026-09-21T14:55:00.000Z',
    )
    expect(toConditionsReadings(series(readings(), null), '2026-09-21', at).checked_at).toBeNull()
    expect(toConditionsReadings(series(), '2026-09-21', at).checked_at).toBeNull()
  })

  /**
   * The join is on `local_date`, not on position. `days[0]` is today in every
   * response the builder produces today — which is exactly why a positional
   * pick would look correct until the first window that started a day late.
   */
  it('finds today by date rather than by taking the first day', () => {
    const out = toConditionsReadings(
      series(readings({ days: [day('2026-09-20'), day('2026-09-21')] })),
      '2026-09-21',
      new Date('2026-09-21T15:00:00.000Z'),
    )
    expect(out.today?.local_date).toBe('2026-09-21')
  })

  it('reports no day rather than the wrong one when today is absent', () => {
    const out = toConditionsReadings(
      series(readings({ days: [day('2026-09-22')] })),
      '2026-09-21',
      new Date('2026-09-21T15:00:00.000Z'),
    )
    expect(out.today).toBeNull()
  })

  /**
   * A run that stops before now has nothing to say about this moment. The day's
   * best hour is right there and substituting it would put the sunniest hour of
   * a wet morning on screen as the current reading.
   */
  it('does not fall back to the day best when the run does not reach now', () => {
    const out = toConditionsReadings(
      series(),
      '2026-09-21',
      new Date('2026-09-23T15:00:00.000Z'),
    )
    expect(out.now).toBeNull()
    expect(out.today?.best?.score).toBe(88)
  })

  it('passes an unavailable reason straight through with nothing beside it', () => {
    const out = toConditionsReadings(
      series({ model: null, unavailable_reason: 'insufficient_history', hours: [], days: [] }),
      '2026-09-21',
      new Date('2026-09-21T15:00:00.000Z'),
    )
    expect(out.unavailable_reason).toBe('insufficient_history')
    expect(out.now).toBeNull()
    expect(out.today).toBeNull()
  })
})

describe('skyToday', () => {
  const skyDay = (local_date: string, summary: SkyDay['summary']): SkyDay => ({
    local_date,
    summary,
    sun_min: null,
    sun_windows: null,
    sun_by_model: [],
  })
  const sky = (days: SkyDay[]): SkySeries => ({ model: 'gfs_seamless', hours: [], sun: [], days })

  it("reads the day with today's date, not the first day", () => {
    const s = { sky: sky([skyDay('2026-09-20', 'cloudy'), skyDay('2026-09-21', 'sunny_morning')]) }
    expect(skyToday(s, '2026-09-21')).toBe('sunny_morning')
  })

  it('is null when the series does not reach today', () => {
    expect(skyToday({ sky: sky([skyDay('2026-09-22', 'sunny')]) }, '2026-09-21')).toBeNull()
  })

  it('passes a gap day through as null, never a word', () => {
    expect(skyToday({ sky: sky([skyDay('2026-09-21', null)]) }, '2026-09-21')).toBeNull()
  })

  it('is null with no sky block at all', () => {
    expect(skyToday({}, '2026-09-21')).toBeNull()
  })
})

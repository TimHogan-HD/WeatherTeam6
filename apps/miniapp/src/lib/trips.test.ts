import { describe, expect, it } from 'vitest'
import type { HourlyReading, OutlookDay, ReadingsDay, TripOutlook, TripDayTrend, TripTrendPoint } from '@weatherteam6/types'
import {
  dayChangeCaption,
  dayTrendMarks,
  dayTrendSpan,
  hasDayTrend,
  coverageLabel,
  forecastOpens,
  formatTripDates,
  highChangeChip,
  outlookState,
  planAgainDraft,
  rainChangeChip,
  rainCompared,
  splitTrips,
  tripDates,
  tripDayTiles,
  tripTiming,
  trendMarks,
} from './trips.js'
import type { DayReadings } from './overview.js'

function outlookDay(local_date: string, over: Partial<OutlookDay> = {}): OutlookDay {
  return {
    local_date,
    is_today: false,
    temp_c_max: 16,
    temp_c_min: 8,
    precip_mm_mean: 0.5,
    members_wet: 9,
    member_count: 50,
    models: ['gfs_seamless'],
    ...over,
  }
}

function reading(score: number): HourlyReading {
  return {
    valid_at: '2026-10-08T18:00:00Z',
    rock: { level: 'dry', qualified: true },
    friction: { level: 'great', condensing: false, qualified: true },
    score,
    t_surface_c: 12,
    condensation_margin_c: 4,
  }
}

function readingsDay(local_date: string, score: number): ReadingsDay {
  return { local_date, window: null, best: reading(score) }
}

function readings(days: ReadingsDay[], over: Partial<DayReadings> = {}): DayReadings {
  return { days, utcOffsetSeconds: -18000, ...over }
}

const DATES = ['2026-10-08', '2026-10-09', '2026-10-10']
const TODAY = '2026-10-02'

describe('tripDayTiles', () => {
  it('joins the readings and the outlook on local_date, not on position', () => {
    // Both lists out of order and with an extra day either side.
    const tiles = tripDayTiles({
      dates: DATES,
      today: '2026-10-03',
      isCrag: true,
      outlook: [
        outlookDay('2026-10-10', { temp_c_max: 14 }),
        outlookDay('2026-10-08', { temp_c_max: 16 }),
        outlookDay('2026-10-11', { temp_c_max: 99 }),
      ],
      readings: readings([readingsDay('2026-10-09', 60), readingsDay('2026-10-08', 86), readingsDay('2026-10-07', 11)]),
    })
    expect(tiles.map((t) => t.kind)).toEqual(['scored', 'scored', 'unscored'])
    const [thu, fri, sat] = tiles
    expect(thu?.kind === 'scored' && thu.summary.score).toBe(86)
    expect(thu?.weather?.highC).toBe(16)
    // Fri is scored but the outlook has no row for it: its weather is a gap, not Sat's.
    expect(fri?.kind === 'scored' && fri.summary.score).toBe(60)
    expect(fri?.weather).toBeNull()
    expect(sat?.weather?.highC).toBe(14)
  })

  it('takes its words from the readings, and the chance from the members', () => {
    const [thu] = tripDayTiles({
      dates: ['2026-10-08'],
      today: TODAY,
      isCrag: true,
      outlook: [outlookDay('2026-10-08')],
      readings: readings([readingsDay('2026-10-08', 86)]),
    })
    expect(thu?.kind === 'scored' && thu.summary.readings.map((f) => f.value).join(' · ')).toBe('Dry')
    expect(thu?.weather?.chance).toBe(0.18)
  })


  it('says when an unscored day will be scored, and nothing once that date has come', () => {
    const tiles = tripDayTiles({ dates: DATES, today: TODAY,
      isCrag: true, outlook: [], readings: null })
    expect(tiles.map((t) => (t.kind === 'unscored' ? t.scoredFrom : 'scored'))).toEqual([
      // Thu 8 enters the readings on Fri 2, which is today: no promise to make.
      null,
      '2026-10-03',
      '2026-10-04',
    ])
  })

  it('promises no date at a location that is not a crag', () => {
    const tiles = tripDayTiles({ dates: DATES, today: TODAY, outlook: [], readings: null, isCrag: false })
    expect(tiles.map((t) => t.kind === 'unscored' && t.scoredFrom)).toEqual([null, null, null])
  })

  it('scores nothing without readings, even for a day inside the window', () => {
    const tiles = tripDayTiles({
      dates: ['2026-10-03'],
      today: TODAY,
      isCrag: true,
      outlook: [outlookDay('2026-10-03')],
      readings: null,
    })
    expect(tiles[0]).toMatchObject({ kind: 'unscored', scoredFrom: null })
  })
})

describe('outlookState', () => {
  const base = { locationId: 'a', trip_days: 3 }
  it('reads days: null as a failure and [] as not in range yet', () => {
    const failed: TripOutlook = { ...base, utc_offset_seconds: null, days: null, rain_total: null, high_c_range: null }
    const notYet: TripOutlook = { ...base, utc_offset_seconds: 0, days: [], rain_total: null, high_c_range: null }
    expect(outlookState(failed).kind).toBe('unavailable')
    expect(outlookState(notYet).kind).toBe('notYet')
    expect(outlookState(undefined).kind).toBe('unavailable')
    expect(
      outlookState({ ...base, utc_offset_seconds: 0, days: [outlookDay('2026-10-08')], rain_total: null, high_c_range: null })
        .kind,
    ).toBe('days')
  })
})

function point(recorded_at: string, over: Partial<TripTrendPoint> = {}): TripTrendPoint {
  return {
    recorded_at,
    mean_mm: 5,
    p10_mm: 1,
    p90_mm: 10,
    days_covered: 3,
    trip_days: 3,
    high_c_max: 15,
    ...over,
  }
}

describe('trendMarks', () => {
  it('marks a point that covered only part of the trip, and one with no coverage', () => {
    const marks = trendMarks([
      point('2026-10-02T12:00:00Z', { days_covered: 3 }),
      point('2026-10-01T12:00:00Z', { days_covered: 2 }),
      point('2026-10-03T12:00:00Z', { days_covered: null, mean_mm: null, p10_mm: null, p90_mm: null }),
    ])
    expect(marks.map((m) => m.partial)).toEqual([true, false, true])
    expect(marks.map((m) => new Date(m.ms).toISOString().slice(0, 10))).toEqual(['2026-10-01', '2026-10-02', '2026-10-03'])
  })
})

/** A point over the trip days `first` to `last` of October. */
function over(recorded_at: string, first: number, last: number, extra: Partial<TripTrendPoint> = {}): TripTrendPoint {
  const iso = (d: number) => `2026-10-${String(d).padStart(2, '0')}`
  const span = { first: iso(first), last: iso(last), days: last - first + 1 }
  return point(recorded_at, { days_covered: span.days, rain_span: span, high_span: span, ...extra })
}

describe('change chips', () => {
  it('compare the newest point with the oldest that covered the same days', () => {
    const points = [
      over('2026-09-30T12:00:00Z', 8, 9, { mean_mm: 1, high_c_max: 10 }),
      over('2026-10-01T12:00:00Z', 8, 10, { mean_mm: 8.636, high_c_max: 14 }),
      over('2026-10-02T12:00:00Z', 8, 10, { mean_mm: 4.572, high_c_max: 16.8 }),
    ]
    expect(rainChangeChip(points)).toBe('Rain: down 0.16 in')
    expect(highChangeChip(points)).toBe('High: up 5°')
  })

  it('withhold a change across coverage, or from one point', () => {
    const across = [over('2026-10-01T12:00:00Z', 8, 9), over('2026-10-02T12:00:00Z', 8, 10)]
    expect(rainChangeChip(across)).toBeNull()
    expect(highChangeChip([over('2026-10-02T12:00:00Z', 8, 10)])).toBeNull()
  })

  it('never set the trip’s first day against its last (WEB-08)', () => {
    // A dry warm first day and a wet cold last one, each forecast never changing.
    // Entering the forecast range and ending both cover one day of three.
    const points = [
      over('2026-09-23T12:00:00Z', 8, 8, { mean_mm: 0, high_c_max: 20 }),
      over('2026-09-24T12:00:00Z', 8, 9, { mean_mm: 0, high_c_max: 20 }),
      over('2026-09-25T12:00:00Z', 8, 10, { mean_mm: 20, high_c_max: 20 }),
      over('2026-10-09T12:00:00Z', 9, 10, { mean_mm: 20, high_c_max: 15 }),
      over('2026-10-10T12:00:00Z', 10, 10, { mean_mm: 20, high_c_max: 5 }),
    ]
    expect(rainChangeChip(points)).toBeNull()
    expect(highChangeChip(points)).toBeNull()
    expect(rainCompared(points)).toBeNull()
  })

  it('are withheld when the API does not say which days a point covered', () => {
    const unknown = [point('2026-10-01T12:00:00Z'), point('2026-10-02T12:00:00Z', { mean_mm: 9, high_c_max: 20 })]
    expect(rainChangeChip(unknown)).toBeNull()
    expect(highChangeChip(unknown)).toBeNull()
  })

  it('compare each figure over its own days', () => {
    const points = [
      over('2026-10-01T12:00:00Z', 8, 10, { high_c_max: 14 }),
      over('2026-10-02T12:00:00Z', 8, 10, { rain_span: null, high_c_max: 14 }),
    ]
    expect(rainChangeChip(points)).toBeNull()
    expect(highChangeChip(points)).toBe('High: no change')
  })
})

describe('trip labels', () => {
  it('formats the dates within and across a month', () => {
    expect(formatTripDates('2026-10-08', '2026-10-10')).toBe('Thu 8 – Sat 10 Oct')
    expect(formatTripDates('2026-09-30', '2026-10-03')).toBe('Wed 30 Sep – Sat 3 Oct')
    expect(tripDates('2026-09-30', '2026-10-02')).toEqual(['2026-09-30', '2026-10-01', '2026-10-02'])
  })

  it('says when the trip is and when its forecast opens', () => {
    const trip = { startDate: '2026-10-08', endDate: '2026-10-10' }
    expect(tripTiming(trip, TODAY)).toBe('in 6 days')
    expect(tripTiming(trip, '2026-10-09')).toBe('underway')
    expect(tripTiming(trip, '2026-10-11')).toBe('ended')
    expect(forecastOpens('2026-10-30', TODAY)).toBe('2026-10-15')
    expect(forecastOpens('2026-10-17', TODAY)).toBeNull()
  })

  it('says how much of the trip a total covers', () => {
    expect(coverageLabel(3, 3)).toBe('All 3 days')
    expect(coverageLabel(2, 3)).toBe('2 of 3 days')
  })
})

describe('the by-day trend', () => {
  const at = (recorded_at: string, precip_mm_mean: number | null, temp_c_max: number | null) => ({
    recorded_at,
    precip_mm_mean,
    temp_c_max,
  })
  const day = (local_date: string, first: ReturnType<typeof at> | null, last: ReturnType<typeof at> | null): TripDayTrend => ({
    local_date,
    first,
    last,
  })

  it('names each end\'s date only when every day drawn at that end shares it', () => {
    const same = [
      day('2026-10-16', at('2026-10-04T12:00:00Z', 1, 10), at('2026-10-13T12:00:00Z', 0, 12)),
      day('2026-10-17', at('2026-10-04T12:00:00Z', 1, 10), at('2026-10-13T12:00:00Z', 0, 12)),
    ]
    expect(dayTrendSpan(same)).toEqual({ first: '2026-10-04', last: '2026-10-13' })

    const differ = [...same, day('2026-10-18', at('2026-10-05T12:00:00Z', 1, 10), at('2026-10-13T12:00:00Z', 0, 12))]
    expect(dayTrendSpan(differ).first).toBeNull()

    // An ended trip: each day was last recorded on itself, so no one date is "the latest".
    const ended = [
      day('2026-10-16', at('2026-10-04T12:00:00Z', 1, 10), at('2026-10-16T12:00:00Z', 0, 12)),
      day('2026-10-17', at('2026-10-04T12:00:00Z', 1, 10), at('2026-10-17T12:00:00Z', 0, 12)),
    ]
    expect(dayTrendSpan(ended)).toEqual({ first: '2026-10-04', last: null })

    // A day with one recording compares nothing, so its date does not split the caption.
    const once = at('2026-10-09T12:00:00Z', 1, 10)
    expect(dayTrendSpan([...same, day('2026-10-18', once, once)]).first).toBe('2026-10-04')
    expect(dayTrendSpan([day('2026-10-18', null, null)])).toEqual({ first: null, last: null })
  })

  it('compares each figure only where both ends carry it', () => {
    const [both, rainOnly, single] = dayTrendMarks([
      day('2026-10-16', at('2026-10-04T12:00:00Z', 2.54, 10), at('2026-10-13T12:00:00Z', 2.54, 12)),
      day('2026-10-17', at('2026-10-04T12:00:00Z', 0, null), at('2026-10-13T12:00:00Z', 1.27, 12)),
      day('2026-10-18', at('2026-10-13T12:00:00Z', 1, 10), at('2026-10-13T12:00:00Z', 1, 10)),
    ])
    expect(both && dayChangeCaption(both)).toBe('0.00 in · +4°')
    expect(rainOnly && dayChangeCaption(rainOnly)).toBe('+0.05 in')
    expect(single?.single).toBe(true)
    expect(single && dayChangeCaption(single)).toBeNull()
  })

  it('draws no first figure beside a missing latest one', () => {
    const [m] = dayTrendMarks([day('2026-10-16', at('2026-10-04T12:00:00Z', 2.54, 10), at('2026-10-13T12:00:00Z', null, null))])
    expect(m).toMatchObject({ firstRainMm: null, lastRainMm: null, firstHighC: null, lastHighC: null })
    expect(m && dayChangeCaption(m)).toBeNull()
  })

  it('has nothing to draw until some day is recorded, and nothing from an older API', () => {
    expect(hasDayTrend(null)).toBe(false)
    expect(hasDayTrend([day('2026-10-16', null, null)])).toBe(false)
    expect(hasDayTrend([day('2026-10-16', null, at('2026-10-13T12:00:00Z', 0, 10))])).toBe(true)
  })
})

describe('splitTrips', () => {
  const trip = (id: string, startDate: string, endDate: string) => ({ id, startDate, endDate })
  const today = '2026-11-03'

  it('keeps coming and underway trips in the API order and puts ended ones apart', () => {
    const { coming, past } = splitTrips(
      [
        trip('old', '2026-09-01', '2026-09-03'),
        trip('underway', '2026-11-02', '2026-11-04'),
        trip('ends-today', '2026-11-01', '2026-11-03'),
        trip('next', '2026-11-20', '2026-11-22'),
      ],
      today,
    )
    expect(coming.map((t) => t.id)).toEqual(['underway', 'ends-today', 'next'])
    expect(past.map((t) => t.id)).toEqual(['old'])
  })

  it('lists ended trips by the day they ended, latest first, whatever the API order', () => {
    const { past } = splitTrips(
      [
        trip('sept', '2026-09-01', '2026-09-03'),
        // Started earlier but ended later than 'oct-short': ordered by its end.
        trip('long', '2026-09-20', '2026-10-30'),
        trip('oct-short', '2026-10-10', '2026-10-11'),
        trip('yesterday', '2026-11-02', '2026-11-02'),
      ],
      today,
    )
    expect(past.map((t) => t.id)).toEqual(['yesterday', 'long', 'oct-short', 'sept'])
  })

  it('breaks a tie on the end day by the later start', () => {
    const { past } = splitTrips(
      [trip('three-day', '2026-10-08', '2026-10-10'), trip('one-day', '2026-10-10', '2026-10-10')],
      today,
    )
    expect(past.map((t) => t.id)).toEqual(['one-day', 'three-day'])
  })

  it('does not reorder the array it was given', () => {
    const input = [trip('a', '2026-09-01', '2026-09-02'), trip('b', '2026-10-01', '2026-10-02')]
    splitTrips(input, today)
    expect(input.map((t) => t.id)).toEqual(['a', 'b'])
  })
})

describe('planAgainDraft', () => {
  it('takes the name, crags and hours and leaves the dates to pick', () => {
    const draft = planAgainDraft({
      name: 'Red Wing weekend',
      locations: [
        { id: '1', tripId: 't', locationId: 'a', createdAt: '2026-10-01T00:00:00Z' },
        { id: '2', tripId: 't', locationId: 'b', createdAt: '2026-10-01T00:00:00Z' },
      ],
      climbHours: { first: 9, last: 16 },
    })
    expect(draft).toEqual({
      name: 'Red Wing weekend',
      start: '',
      end: '',
      locationIds: ['a', 'b'],
      climbHours: { first: 9, last: 16 },
    })
  })

  it('reads an older API without climbHours or locations as Profile hours and no crags', () => {
    // What an older API sends: neither field, though the type says `climbHours` is always there.
    const draft = planAgainDraft({ name: 'Old trip' } as Parameters<typeof planAgainDraft>[0])
    expect(draft.climbHours).toBeNull()
    expect(draft.locationIds).toEqual([])
  })
})

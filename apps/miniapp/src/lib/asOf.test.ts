import { describe, expect, it } from 'vitest'
import type { Conditions, ForecastSnapshot, HourlySeries, ReadingsDay } from '@weatherteam6/types'
import { conditionsAsOf, forecastAsOf, hourlyAsOf, isCurrentHour, localToday, readingTime } from './asOf.js'
import { findToday } from './forecast.js'
import { cragWeek } from './listWeek.js'
import { dayChips } from './hourlyDay.js'

/** UTC −6, the crag's clock here. */
const OFFSET = -6 * 3600
/** Mon Dec 21, 7 PM at the crag: when these answers were fetched. */
const EVENING = Date.parse('2026-12-22T01:00:00.000Z')
/** Tue Dec 22, 9 AM at the crag. */
const MORNING = Date.parse('2026-12-22T15:00:00.000Z')

const row = (date: string, isToday: boolean) => ({ forecast_date: date, is_today: isToday, temp_c_max: 1 }) as ForecastSnapshot
const rows = [row('2026-12-21', true), row('2026-12-22', false), row('2026-12-23', false)]

const day = (date: string): ReadingsDay => ({ local_date: date, window: null, best: null })
const conditions = {
  location_id: 'loc',
  forecast_date: '2026-12-21',
  sky_today: { word: 'Clear' },
  readings: {
    model: 'gfs_seamless',
    unavailable_reason: null,
    utc_offset_seconds: OFFSET,
    now: { valid_at: '2026-12-22T01:00:00.000Z', score: 82 },
    today: day('2026-12-21'),
    days: [day('2026-12-21'), day('2026-12-22')],
    strips: [],
  },
} as unknown as Conditions

const series = {
  utc_offset_seconds: OFFSET,
  days: [{ local_date: '2026-12-21' }, { local_date: '2026-12-22' }],
} as unknown as HourlySeries

describe('an answer while its day is still today', () => {
  it('comes back as the same object', () => {
    expect(forecastAsOf(rows, localToday(EVENING, OFFSET))).toBe(rows)
    expect(conditionsAsOf(conditions, EVENING)).toBe(conditions)
    expect(hourlyAsOf(series, EVENING)).toBe(series)
  })

  it("uses the crag's clock: 1 AM UTC on the 22nd is still the 21st there", () => {
    expect(localToday(EVENING, OFFSET)).toBe('2026-12-21')
  })

  it('is never moved back by a slow clock', () => {
    const yesterday = EVENING - 24 * 3_600_000
    expect(forecastAsOf(rows, localToday(yesterday, OFFSET))).toBe(rows)
    expect(conditionsAsOf(conditions, yesterday)).toBe(conditions)
    expect(hourlyAsOf(series, yesterday)).toBe(series)
  })
})

describe('an answer held past midnight at the crag', () => {
  it('has today on the new day, never on the one that is over', () => {
    const moved = forecastAsOf(rows, localToday(MORNING, OFFSET))
    expect(findToday(moved)?.forecast_date).toBe('2026-12-22')
    expect(moved.map((r) => r.forecast_date)).toEqual(['2026-12-22', '2026-12-23'])
    expect(dayChips(hourlyAsOf(series, MORNING).days.map((d) => ({ ...d }))).map((c) => [c.local_date, c.label])).toEqual([
      ['2026-12-22', 'Today'],
    ])
  })

  it("reads the new day's window and keeps the last hour read as it was", () => {
    const moved = conditionsAsOf(conditions, MORNING)
    expect(moved.forecast_date).toBe('2026-12-22')
    expect(moved.readings.today?.local_date).toBe('2026-12-22')
    expect(moved.readings.now).toBe(conditions.readings.now)
    expect(moved.sky_today).toBeNull()
    expect(cragWeek(moved)?.[0]?.local_date).toBe('2026-12-22')
  })

  it('withholds a day it never reached', () => {
    const late = Date.parse('2026-12-28T15:00:00.000Z')
    expect(conditionsAsOf(conditions, late).readings.today).toBeNull()
    expect(findToday(forecastAsOf(rows, localToday(late, OFFSET)))).toBeNull()
    expect(hourlyAsOf(series, late).days).toEqual([])
  })

  it('leaves an answer alone when the offset is unknown', () => {
    expect(localToday(MORNING, null)).toBeNull()
    expect(localToday(MORNING, Number.NaN)).toBeNull()
    expect(forecastAsOf(rows, null)).toBe(rows)
  })

  it('passes a missing answer through', () => {
    expect(forecastAsOf(undefined, '2026-12-22')).toBeUndefined()
    expect(conditionsAsOf(null, MORNING)).toBeNull()
    expect(conditionsAsOf(undefined, MORNING)).toBeUndefined()
    expect(hourlyAsOf(undefined, MORNING)).toBeUndefined()
  })
})

describe('the hour a reading is for', () => {
  const at = '2026-12-22T01:00:00.000Z'
  it('is now while it covers now, and not three hours on', () => {
    expect(isCurrentHour(at, EVENING + 60 * 60_000)).toBe(true)
    expect(isCurrentHour(at, EVENING + 3 * 3_600_000)).toBe(false)
  })

  it('carries its weekday once its day is over at the crag', () => {
    expect(readingTime(at, OFFSET, EVENING + 3 * 3_600_000)).toBe('7pm')
    expect(readingTime(at, OFFSET, MORNING)).toBe('Mon 7pm')
  })
})

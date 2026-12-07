import { describe, expect, it } from 'vitest'
import type { Conditions, HourlyReading, ReadingsDay, StripMark } from '@weatherteam6/types'
import { FULL_STRIP_SPAN, cragWeek, hasGoodHours, markScore, marksSpan } from './listWeek.js'

/** UTC −5, the crag's clock in these fixtures. */
const OFFSET = -5 * 3600

const best = (localDate: string, score: number | null): HourlyReading => ({
  valid_at: `${localDate}T18:00:00.000Z`,
  rock: { level: 'dry', qualified: true },
  friction: { level: 'good', condensing: false, qualified: true },
  score,
  t_surface_c: null,
  condensation_margin_c: null,
})

const day = (localDate: string, score: number | null, window = true): ReadingsDay => ({
  local_date: localDate,
  // 14:00Z to 21:00Z is 9 AM to 4 PM at UTC −5.
  window: window
    ? { from: `${localDate}T14:00:00.000Z`, to: `${localDate}T21:00:00.000Z`, hours: 8, min_score: 70, qualified: true }
    : null,
  best: best(localDate, score),
})

const marks: StripMark[] = [
  { hour: 12, kind: 'score', score: 40 },
  { hour: 13, kind: 'score', score: 0 },
  { hour: 14, kind: 'rain' },
]

function conditions(over: Partial<Conditions['readings']> = {}, forecastDate: string | null = '2026-12-07'): Conditions {
  return {
    location_id: 'loc',
    forecast_date: forecastDate,
    readings: {
      model: 'gfs_seamless',
      unavailable_reason: null,
      utc_offset_seconds: OFFSET,
      now: null,
      today: null,
      days: [day('2026-12-06', 50), day('2026-12-07', 88), day('2026-12-08', null, false)],
      strips: [{ local_date: '2026-12-07', marks }],
      ...over,
    },
  }
}

describe('cragWeek', () => {
  it("starts at the crag's own today, not at the first day the run carries", () => {
    const week = cragWeek(conditions())
    expect(week?.map((d) => d.local_date)).toEqual(['2026-12-07', '2026-12-08'])
    expect(week?.[0]?.score).toBe(88)
    expect(week?.[0]?.marks).toEqual(marks)
  })

  it('joins strips on the date: a day with no strip has no marks, never a neighbour’s', () => {
    expect(cragWeek(conditions())?.[1]?.marks).toBeNull()
  })

  it('withholds a day score the model did not read', () => {
    expect(cragWeek(conditions())?.[1]?.score).toBeNull()
  })

  it('is null for an older API, a failed reading, or no conditions', () => {
    expect(cragWeek(conditions({ days: undefined }))).toBeNull()
    expect(cragWeek(conditions({ strips: undefined }))).toBeNull()
    expect(cragWeek(conditions({}, null))).toBeNull()
    expect(cragWeek(undefined)).toBeNull()
  })
})

describe('markScore', () => {
  it('keeps 0 as a score and gives rain or an undrawn hour none', () => {
    expect(markScore(marks, 13)).toBe(0)
    expect(markScore(marks, 14)).toBeNull()
    expect(markScore(marks, 19)).toBeNull()
    expect(markScore(null, 13)).toBeNull()
  })
})

describe('hasGoodHours', () => {
  it('dots a day only when it has a good window', () => {
    const week = cragWeek(conditions())
    expect(hasGoodHours(week, 0)).toBe(true)
    expect(hasGoodHours(week, 1)).toBe(false)
    expect(hasGoodHours(null, 0)).toBe(false)
  })
})

describe('marksSpan', () => {
  const score = (hour: number) => ({ hour, kind: 'score' as const, score: 80 })
  const gap = (hour: number) => ({ hour, kind: 'gap' as const })

  it('names the hours the strips draw, gaps included, across every strip', () => {
    // Climbing hours 6 AM to 3 PM: the API draws 5 AM to 4 PM, unread ends and all.
    expect(marksSpan([[gap(5), score(9), gap(16)], null, [score(5), score(16)]])).toEqual({ from: 5, to: 16 })
  })

  it('falls back to 7 AM to 7 PM with nothing to read', () => {
    expect(marksSpan([])).toEqual(FULL_STRIP_SPAN)
    expect(marksSpan([null, []])).toEqual(FULL_STRIP_SPAN)
    expect(FULL_STRIP_SPAN).toEqual({ from: 7, to: 19 })
  })
})

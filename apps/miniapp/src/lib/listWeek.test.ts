import { describe, expect, it } from 'vitest'
import type { Conditions, HourlyReading, ReadingsDay, StripMark } from '@weatherteam6/types'
import { FULL_STRIP_SPAN, cragWeek, hasGoodHours, inSpan, lightSpan, markScore } from './listWeek.js'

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

describe('lightSpan', () => {
  const dark = (hour: number) => ({ hour, kind: 'dark' as const })
  const score = (hour: number, s = 80) => ({ hour, kind: 'score' as const, score: s })
  const gap = (hour: number) => ({ hour, kind: 'gap' as const })

  it('drops the dark hours at both ends, across every strip on the screen', () => {
    // December: one crag lit 8–16, another 7–15. The page draws 7–16.
    const a = [dark(7), score(8), score(16), dark(17), dark(18), dark(19)]
    const b = [score(7), score(15), dark(16), dark(17)]
    expect(lightSpan([a, null, b])).toEqual({ from: 7, to: 16 })
  })

  it('does not let unread hours stretch the span', () => {
    // A December day beside one the readings stop short of: all gaps, no dark marks.
    const december = [dark(7), score(8), score(16), dark(17), dark(18), dark(19)]
    const unread = [gap(7), gap(12), gap(19)]
    expect(lightSpan([december, unread])).toEqual({ from: 8, to: 16 })
    expect(lightSpan([[gap(7), score(9), { hour: 15, kind: 'rain' as const }, gap(18)]])).toEqual({ from: 9, to: 15 })
  })

  it('draws the full span when nothing is lit or nothing was given', () => {
    expect(lightSpan([[dark(7), gap(12), dark(19)]])).toEqual(FULL_STRIP_SPAN)
    expect(lightSpan([])).toEqual(FULL_STRIP_SPAN)
  })

  it('cuts a strip to the span, keeping a dark hour inside it', () => {
    const marks = [dark(7), score(8), dark(12), score(16), dark(17)]
    expect(inSpan(marks, { from: 8, to: 16 }).map((m) => m.hour)).toEqual([8, 12, 16])
  })
})

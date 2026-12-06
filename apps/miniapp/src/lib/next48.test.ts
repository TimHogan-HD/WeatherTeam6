import { describe, expect, it } from 'vitest'
import type { HourlySample } from '@weatherteam6/types'
import { AHEAD_HOURS, HOUR_MS, hoursAhead, next48Figures } from './next48.js'

const T0 = Date.UTC(2026, 11, 6, 0)

function hour(i: number, mean: number | null, chance: number | null): HourlySample {
  return {
    valid_at: new Date(T0 + i * HOUR_MS).toISOString(),
    local_date: '2026-12-06',
    precip_mm_mean: mean,
    precip_chance_pct: chance,
  } as HourlySample
}

describe('hoursAhead', () => {
  it('starts at the hour in progress, stamped after now, and ends 48 hours on', () => {
    const hours = Array.from({ length: 60 }, (_, i) => hour(i, 0, 0))
    const ahead = hoursAhead(hours, T0 + 9.5 * HOUR_MS)
    expect(ahead).toHaveLength(AHEAD_HOURS)
    expect(ahead[0]?.valid_at).toBe(new Date(T0 + 10 * HOUR_MS).toISOString())
    expect(ahead[ahead.length - 1]?.valid_at).toBe(new Date(T0 + 57 * HOUR_MS).toISOString())
  })
})

describe('next48Figures', () => {
  const full = (f: (i: number) => [number | null, number | null]) =>
    Array.from({ length: AHEAD_HOURS }, (_, i) => hour(i + 1, ...f(i)))

  it('sums the mean, takes the wettest hour and the likeliest hour', () => {
    const hours = full((i) => [i === 5 ? 2 : i === 9 ? 1 : 0, i === 9 ? 80 : i === 30 ? 80 : 10])
    const f = next48Figures(hours)
    expect(f.totalMm).toBe(3)
    expect(f.wettestMm).toBe(2)
    // The first of two equal hours: the earlier one is named.
    expect(f.highest).toEqual({ pct: 80, stampMs: T0 + 10 * HOUR_MS })
  })

  it('withholds the total over an unread hour or a short run, never sums the rest', () => {
    const gap = full((i) => [i === 3 ? null : 1, 10])
    expect(next48Figures(gap).totalMm).toBeNull()
    expect(next48Figures(gap).wettestMm).toBe(1)
    expect(next48Figures(full(() => [1, 10]).slice(1)).totalMm).toBeNull()
  })

  it('names no likeliest hour when no hour has a chance, and nothing for no hours', () => {
    expect(next48Figures(full(() => [0, null])).highest).toBeNull()
    expect(next48Figures([])).toEqual({ highest: null, totalMm: null, wettestMm: null })
  })
})

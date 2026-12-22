import { describe, expect, it } from 'vitest'
import { MAX_TRIP_DAYS, tripDayCount, tripTooLong } from './limits.js'

describe('trip length', () => {
  it('counts both ends, across a clock change', () => {
    expect(tripDayCount({ startDate: '2026-10-08', endDate: '2026-10-08' })).toBe(1)
    expect(tripDayCount({ startDate: '2026-10-31', endDate: '2026-11-02' })).toBe(3)
  })

  it('allows the limit and refuses one day more', () => {
    expect(MAX_TRIP_DAYS).toBe(60)
    expect(tripTooLong({ startDate: '2027-01-01', endDate: '2027-03-01' })).toBe(false)
    expect(tripTooLong({ startDate: '2027-01-01', endDate: '2027-03-02' })).toBe(true)
    expect(tripTooLong({ startDate: '0206-01-01', endDate: '2026-01-01' })).toBe(true)
  })

  it('lets a saved trip over the limit move or shrink, never grow', () => {
    const saved = { startDate: '2027-01-01', endDate: '2027-04-10' } // 100 days
    expect(tripTooLong(saved, saved)).toBe(false)
    expect(tripTooLong({ startDate: '2027-01-08', endDate: '2027-04-17' }, saved)).toBe(false)
    expect(tripTooLong({ startDate: '2027-01-01', endDate: '2027-04-01' }, saved)).toBe(false)
    expect(tripTooLong({ startDate: '2027-01-01', endDate: '2027-04-11' }, saved)).toBe(true)
  })

  it('gives a saved short trip the limit, not its own length', () => {
    const saved = { startDate: '2027-01-01', endDate: '2027-01-03' }
    expect(tripTooLong({ startDate: '2027-01-01', endDate: '2027-03-01' }, saved)).toBe(false)
    expect(tripTooLong({ startDate: '2027-01-01', endDate: '2027-03-02' }, saved)).toBe(true)
  })
})

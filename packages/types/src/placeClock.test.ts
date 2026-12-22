import { describe, expect, it } from 'vitest'
import { placeClockOf, placeClockOrNull, wallDateAt, wallHourAt, localMidnight, offsetSecondsAt, placeClock, wallTimeAt } from './placeClock.js'

const CST = -6 * 3600
const CDT = -5 * 3600
const chicago = placeClock(CST, 'America/Chicago')
const at = (iso: string) => Date.parse(iso)

describe('a clock with a zone', () => {
  it('reads each instant on the offset in force then, across the spring change', () => {
    // 2027-03-14: 01:59 CST is followed by 03:00 CDT, at 08:00Z.
    expect(offsetSecondsAt(at('2027-03-14T07:59:59Z'), chicago)).toBe(CST)
    expect(offsetSecondsAt(at('2027-03-14T08:00:00Z'), chicago)).toBe(CDT)
    expect(wallHourAt(at('2027-03-14T07:00:00Z'), chicago)).toBe(1)
    expect(wallHourAt(at('2027-03-14T08:00:00Z'), chicago)).toBe(3)
    expect(wallHourAt(at('2027-03-15T13:00:00Z'), chicago)).toBe(8)
  })

  it('reads the repeated hour twice in autumn', () => {
    // 2026-11-01: 01:59 CDT is followed by 01:00 CST, at 07:00Z.
    expect(wallHourAt(at('2026-11-01T06:00:00Z'), chicago)).toBe(1)
    expect(wallHourAt(at('2026-11-01T07:00:00Z'), chicago)).toBe(1)
    expect(wallHourAt(at('2026-11-01T08:00:00Z'), chicago)).toBe(2)
  })

  it('puts an hour near midnight on its own date', () => {
    expect(wallDateAt(at('2027-03-16T04:30:00Z'), chicago)).toBe('2027-03-15')
    expect(wallDateAt(at('2027-03-16T05:30:00Z'), chicago)).toBe('2027-03-16')
    // The fixed offset it replaces called this the 15th.
    expect(wallDateAt(at('2027-03-16T05:30:00Z'), CST)).toBe('2027-03-15')
  })

  it('reads zones whose offset is not a whole hour', () => {
    expect(offsetSecondsAt(at('2026-12-22T00:00:00Z'), placeClock(0, 'Asia/Kathmandu'))).toBe(20_700)
    // Lord Howe moves by half an hour.
    const howe = placeClock(0, 'Australia/Lord_Howe')
    expect(offsetSecondsAt(at('2026-12-22T00:00:00Z'), howe) - offsetSecondsAt(at('2026-07-01T00:00:00Z'), howe)).toBe(1800)
  })
})

describe('a clock without a zone', () => {
  it('is the fixed offset, as before', () => {
    expect(placeClock(CST, null)).toBe(CST)
    expect(placeClock(CST, 'Not/AZone')).toBe(CST)
    expect(placeClockOf({ utc_offset_seconds: CST })).toBe(CST)
    expect(wallHourAt(at('2027-03-15T13:00:00Z'), CST)).toBe(7)
  })

  it('answers null, never a made-up hour, for what it cannot read', () => {
    expect(wallHourAt(NaN, chicago)).toBeNull()
    expect(wallDateAt(at('2027-03-15T13:00:00Z'), NaN)).toBeNull()
    expect(wallTimeAt(NaN, CST)).toBeNull()
    expect(localMidnight('not a date', chicago)).toBeNull()
  })
})

it('gives the same object for the same place', () => {
  expect(placeClock(CST, 'America/Chicago')).toBe(chicago)
})

describe('localMidnight', () => {
  it('starts the days around a change on their own offsets', () => {
    expect(localMidnight('2027-03-14', chicago)).toBe(at('2027-03-14T06:00:00Z'))
    expect(localMidnight('2027-03-15', chicago)).toBe(at('2027-03-15T05:00:00Z'))
    expect(localMidnight('2026-11-01', chicago)).toBe(at('2026-11-01T05:00:00Z'))
    expect(localMidnight('2026-11-02', chicago)).toBe(at('2026-11-02T06:00:00Z'))
  })

  it('starts a day with no midnight at its first instant', () => {
    // Santiago goes forward at midnight: 2026-09-06 starts at 01:00 local, 04:00Z.
    expect(localMidnight('2026-09-06', placeClock(0, 'America/Santiago'))).toBe(at('2026-09-06T04:00:00Z'))
  })

  it('reads a response that sent no offset as a gap, never a crash or a guess', () => {
    const none = placeClockOf({} as Parameters<typeof placeClockOf>[0])
    expect(wallHourAt(at('2027-03-15T13:00:00Z'), none)).toBeNull()
    expect(wallDateAt(at('2027-03-15T13:00:00Z'), none)).toBeNull()
    expect(placeClockOrNull(undefined)).toBeNull()
  })

  it('subtracts a fixed offset', () => {
    expect(localMidnight('2027-03-15', CST)).toBe(at('2027-03-15T06:00:00Z'))
  })
})

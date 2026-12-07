import { describe, expect, it } from 'vitest'
import { clockOfMinutes, dayOffsetSeconds, daylightOn, lightNote } from './daylight.js'

// Red Wing, Minnesota; Central time.
const LAT = 44.56
const LON = -92.53
const CDT = -5 * 3600
const CST = -6 * 3600

describe('daylightOn', () => {
  it('finds sunrise and sunset on the crag’s own clock', () => {
    // NOAA's calculator: 2026-06-21 at Red Wing, about 5:26 AM and 9:00 PM CDT.
    const june = daylightOn('2026-06-21', LAT, LON, CDT)
    expect(june).not.toBeNull()
    expect(Math.abs((june?.riseMin ?? 0) - (5 * 60 + 26))).toBeLessThanOrEqual(3)
    expect(Math.abs((june?.setMin ?? 0) - (21 * 60))).toBeLessThanOrEqual(3)
    // And 2026-12-21, about 7:44 AM and 4:33 PM CST.
    const december = daylightOn('2026-12-21', LAT, LON, CST)
    expect(Math.abs((december?.riseMin ?? 0) - (7 * 60 + 44))).toBeLessThanOrEqual(3)
    expect(Math.abs((december?.setMin ?? 0) - (16 * 60 + 33))).toBeLessThanOrEqual(3)
  })

  it('moves with the offset it is given, never the viewer’s clock', () => {
    // The same sunrise, an hour earlier on a clock an hour behind.
    const cdt = daylightOn('2026-06-21', LAT, LON, CDT)
    const cst = daylightOn('2026-06-21', LAT, LON, CST)
    expect((cdt?.riseMin ?? 0) - (cst?.riseMin ?? 0)).toBe(60)
    expect((cdt?.setMin ?? 0) - (cst?.setMin ?? 0)).toBe(60)
    // On UTC the sun sets before it rises in that day, so there is no daylight to draw: null, not a guess.
    expect(daylightOn('2026-06-21', LAT, LON, 0)).toBeNull()
  })

  it('is null when the sun does not both rise and set, or the inputs are not numbers', () => {
    // Polar night and polar day at Svalbard.
    expect(daylightOn('2026-12-21', 78.2, 15.6, 3600)).toBeNull()
    expect(daylightOn('2026-06-21', 78.2, 15.6, 7200)).toBeNull()
    expect(daylightOn('not a date', LAT, LON, CDT)).toBeNull()
    expect(daylightOn('2026-06-21', LAT, LON, Number.NaN)).toBeNull()
  })
})

describe('clockOfMinutes', () => {
  it('prints the 12-hour clock with noon and midnight named by their side', () => {
    expect(clockOfMinutes(0)).toBe('12:00 AM')
    expect(clockOfMinutes(7 * 60 + 5)).toBe('7:05 AM')
    expect(clockOfMinutes(12 * 60)).toBe('12:00 PM')
    expect(clockOfMinutes(23 * 60 + 59.6)).toBe('12:00 AM')
  })
})

describe('lightNote', () => {
  const day = { riseMin: 7 * 60 + 32, setMin: 16 * 60 + 31 }
  it('counts to sunset in daylight, down to none at sunset', () => {
    expect(lightNote(10 * 60, day)).toBe('6 h 31 min of light left')
    expect(lightNote(day.setMin, day)).toBe('0 h 00 min of light left')
  })
  it('counts to sunrise before it', () => {
    expect(lightNote(6 * 60, day)).toBe('1 h 32 min to sunrise')
  })
  it('claims no light after sunset (10:17 PM read 4 h 30 min left, owner 2026-12-06)', () => {
    expect(lightNote(22 * 60 + 17, day)).toBe('After sunset')
  })
})

describe('dayOffsetSeconds', () => {
  // A run of hours on Central time across 2027-03-14's 2 AM change, as /hourly stamps them.
  const hoursAcross = (): { valid_at: string; local_date: string }[] => {
    const out: { valid_at: string; local_date: string }[] = []
    for (let t = Date.parse('2027-03-12T06:00:00Z'); t < Date.parse('2027-03-16T07:00:00Z'); t += 3_600_000) {
      const off = t >= Date.parse('2027-03-14T08:00:00Z') ? CDT : CST
      out.push({ valid_at: new Date(t).toISOString(), local_date: new Date(t + off * 1000).toISOString().slice(0, 10) })
    }
    return out
  }
  const base = { hours: [], today: '2027-03-10', todayOffsetSeconds: CST }

  it('reads the picked day’s offset from the zone, not today’s', () => {
    // Today is on CST; Sunday the 14th is CDT from 2 AM, so its daylight is on CDT.
    expect(dayOffsetSeconds('2027-03-14', { ...base, timeZone: 'America/Chicago' })).toBe(CDT)
    expect(dayOffsetSeconds('2027-03-13', { ...base, timeZone: 'America/Chicago' })).toBe(CST)
    expect(dayOffsetSeconds('2026-11-01', { ...base, timeZone: 'America/Chicago' })).toBe(CST)
  })

  it('pins a day from its own hours when no zone is known', () => {
    const hours = hoursAcross()
    expect(dayOffsetSeconds('2027-03-13', { ...base, timeZone: null, hours })).toBe(CST)
    expect(dayOffsetSeconds('2027-03-14', { ...base, timeZone: null, hours })).toBe(CDT)
    expect(dayOffsetSeconds('2027-03-15', { ...base, timeZone: null, hours })).toBe(CDT)
  })

  it('draws no dial for a day nothing pins', () => {
    const hours = hoursAcross()
    // The window's first day has no hour before its midnight; with a gap the edges are unproven.
    expect(dayOffsetSeconds('2027-03-12', { ...base, timeZone: null, hours })).toBeNull()
    const gappy = hours.filter((h) => h.valid_at !== '2027-03-15T05:00:00.000Z')
    expect(dayOffsetSeconds('2027-03-14', { ...base, timeZone: null, hours: gappy })).toBeNull()
    expect(dayOffsetSeconds('2027-03-14', { ...base, timeZone: 'Not/AZone', hours: [] })).toBeNull()
  })

  it('falls back to /hourly’s offset for today alone', () => {
    expect(dayOffsetSeconds('2027-03-10', { ...base, timeZone: null })).toBe(CST)
  })
})

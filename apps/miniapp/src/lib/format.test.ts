import { describe, expect, it } from 'vitest'
import { placeClock } from '@weatherteam6/types'
import { formatLocalClock, formatLocalHour, formatLocalHourShort, formatRunAge, formatTempRangeF, formatUpdatedAt } from './format.js'
import { toCssFamilyName } from '../theme/fonts.js'

describe('formatTempRangeF', () => {
  it('writes low to high with one unit', () => {
    expect(formatTempRangeF(8.3, 18.9)).toBe('47–66°F')
  })

  it('needs both ends', () => {
    // A lone figure beside a range icon reads as a range of one.
    expect(formatTempRangeF(null, 18.9)).toBe('—')
    expect(formatTempRangeF(8.3, null)).toBe('—')
  })

  it('keeps a real 0 °C as 32°F rather than treating it as missing', () => {
    expect(formatTempRangeF(0, 10)).toBe('32–50°F')
  })
})

describe('toCssFamilyName', () => {
  it('splits every token family into the name Google Fonts serves', () => {
    expect(toCssFamilyName('BarlowCondensed')).toBe('Barlow Condensed')
    expect(toCssFamilyName('Barlow')).toBe('Barlow')
    // The acronym is the case the one-regex version got wrong: "IBMPlex Mono".
    expect(toCssFamilyName('IBMPlexMono')).toBe('IBM Plex Mono')
  })
})

const NOW = Date.parse('2026-08-25T12:00:00.000Z')

describe('formatUpdatedAt', () => {
  it('renders nothing before anything has loaded', () => {
    // dataUpdatedAt is 0 until the first success — "Updated 56 years ago" is
    // what a naive subtraction produces here.
    expect(formatUpdatedAt(0, NOW)).toBeNull()
  })

  it('crosses each boundary once', () => {
    expect(formatUpdatedAt(NOW, NOW)).toBe('Updated just now')
    expect(formatUpdatedAt(NOW - 59_000, NOW)).toBe('Updated just now')
    expect(formatUpdatedAt(NOW - 60_000, NOW)).toBe('Updated 1 min ago')
    expect(formatUpdatedAt(NOW - 12 * 60_000, NOW)).toBe('Updated 12 min ago')
    expect(formatUpdatedAt(NOW - 59 * 60_000, NOW)).toBe('Updated 59 min ago')
    expect(formatUpdatedAt(NOW - 60 * 60_000, NOW)).toBe('Updated 1 h ago')
    expect(formatUpdatedAt(NOW - 5 * 60 * 60_000, NOW)).toBe('Updated 5 h ago')
  })
})

describe('formatRunAge', () => {
  const iso = (offsetMs: number) => new Date(NOW - offsetMs).toISOString()
  const checked = (offsetMs: number) => ({ fetched_at: iso(5 * 3_600_000), checked_at: iso(offsetMs) })

  it('crosses each boundary once', () => {
    expect(formatRunAge(checked(0), NOW)).toBe('Updated just now')
    expect(formatRunAge(checked(60_000), NOW)).toBe('Updated 1 min ago')
    expect(formatRunAge(checked(59 * 60_000), NOW)).toBe('Updated 59 min ago')
    expect(formatRunAge(checked(60 * 60_000), NOW)).toBe('Updated 1 h ago')
  })

  it('prints the check time, not a fetch hours older', () => {
    // A slow model is refetched only when upstream publishes, so its fetch is
    // routinely hours old while the forecast is current.
    expect(formatRunAge(checked(10 * 60_000), NOW)).toBe('Updated 10 min ago')
  })

  it('falls back to the fetch time for an API without checked_at', () => {
    expect(formatRunAge({ fetched_at: iso(20 * 60_000) }, NOW)).toBe('Updated 20 min ago')
  })

  it('says nothing for a run that did not carry a timestamp', () => {
    // Null is unknown. A freshness claim is worse than no line at all.
    expect(formatRunAge({ fetched_at: null, checked_at: null }, NOW)).toBeNull()
    expect(formatRunAge({ fetched_at: null }, NOW)).toBeNull()
  })

  it('says nothing for a timestamp it cannot read', () => {
    expect(formatRunAge({ fetched_at: null, checked_at: 'never' }, NOW)).toBeNull()
  })

  it('says nothing for a run stamped in the future', () => {
    // Clock skew between the device and the server. "-3 min ago" is the naive
    // answer and it renders as a measurement.
    expect(formatRunAge(checked(-3 * 60_000), NOW)).toBeNull()
  })
})

describe('formatLocalHour', () => {
  const NOON_UTC = Date.UTC(2026, 8, 14, 12)

  it('reads the clock at the location, not in UTC and not on the viewer', () => {
    // Red Wing in September is UTC-5. Noon UTC is 7 AM there, and the whole
    // point of carrying `utc_offset_seconds` on the response is that neither
    // side re-derives this (issue #33).
    expect(formatLocalHour(NOON_UTC, -5 * 3600)).toBe('7 AM')
    expect(formatLocalHour(NOON_UTC, 0)).toBe('12 PM')
    // Across the date line, where using the viewer's clock would be a day out.
    expect(formatLocalHour(NOON_UTC, 13 * 3600)).toBe('1 AM')
    // With the zone, the offset is the one in force that hour: an hour after 14 March 2027 is in daylight time.
    const chicago = placeClock(-6 * 3600, 'America/Chicago')
    expect(formatLocalHour(Date.parse('2027-03-13T14:00:00Z'), chicago)).toBe('8 AM')
    expect(formatLocalHour(Date.parse('2027-03-15T13:00:00Z'), chicago)).toBe('8 AM')
    expect(formatLocalClock(Date.parse('2027-03-15T13:00:00Z'), chicago)).toBe('08:00')
    expect(formatLocalHourShort(Date.parse('2026-11-02T14:00:00Z'), placeClock(-5 * 3600, 'America/Chicago'))).toBe('8a')
  })

  it('writes both twelves as 12, never as 0', () => {
    expect(formatLocalHour(Date.UTC(2026, 8, 14, 0), 0)).toBe('12 AM')
    expect(formatLocalHour(Date.UTC(2026, 8, 14, 12), 0)).toBe('12 PM')
  })

  it('handles an offset that is not a whole hour', () => {
    // Kathmandu is +5:45; Adelaide +9:30. An implementation dividing by 3600
    // and rounding would put these on the wrong hour.
    expect(formatLocalHour(NOON_UTC, 5 * 3600 + 45 * 60)).toBe('5 PM')
    expect(formatLocalHour(Date.UTC(2026, 8, 14, 3, 0), 9 * 3600 + 30 * 60)).toBe('12 PM')
  })

  it('returns null rather than a label built from an unreadable input', () => {
    // `new Date(NaN).getUTCHours()` is NaN, which would render "NaN AM".
    expect(formatLocalHour(Number.NaN, 0)).toBeNull()
    expect(formatLocalHour(NOON_UTC, Number.NaN)).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import { type HourlyReadings, type RecentPrecip, type RecentPrecipHour } from '@weatherteam6/types'
import {
  clockOf,
  dayLabel,
  formatSince,
  hourGrid,
  hourKind,
  precipDays,
  precipEvents,
  precipSummary,
  radarOverrule,
  recentClock,
  rockByStamp,
  wallHours,
  wallStamp,
} from './precipHistory.js'

describe('rockByStamp', () => {
  const readings: HourlyReadings = {
    model: 'gfs_seamless',
    unavailable_reason: null,
    hours: [
      {
        valid_at: '2026-09-22T06:00:00.000Z',
        rock: { level: 'drying', qualified: false },
        friction: null,
        score: null,
        t_surface_c: null,
        condensation_margin_c: null,
      },
    ],
    days: [],
    rock_history: [
      { valid_at: '2026-09-21T05:00:00.000Z', rock: null },
      { valid_at: '2026-09-21T06:00:00.000Z', rock: { level: 'wet', qualified: true } },
    ],
  }

  it('keys the history and the window by the location’s local stamp, gaps kept as null', () => {
    // UTC-6: 06:00Z is 00:00 local.
    const map = rockByStamp(readings, -6 * 3600)
    expect(map?.get('2026-09-21T00:00')).toEqual({ level: 'wet', qualified: true })
    expect(map?.get('2026-09-20T23:00')).toBeNull()
    expect(map?.get('2026-09-22T00:00')).toEqual({ level: 'drying', qualified: false })
  })

  it('draws nothing when there is nothing to read, rather than a row of gaps', () => {
    expect(rockByStamp(undefined, 0)).toBeNull()
    // An API from before the history existed.
    const { rock_history: _unused, ...older } = readings
    expect(rockByStamp(older, 0)).toBeNull()
    expect(rockByStamp({ ...readings, unavailable_reason: 'not_a_climbing_location' }, 0)).toBeNull()
  })
})

function h(at: string, mm: number, over: Partial<RecentPrecipHour> = {}): RecentPrecipHour {
  return { valid_at_local: at, precip_mm: mm, rain_mm: mm, snowfall_cm: 0, ...over }
}

describe('precipEvents', () => {
  it('merges across a one-hour lull and splits across two dry hours', () => {
    const events = precipEvents([
      h('2026-09-22T10:00', 1),
      h('2026-09-22T11:00', 0),
      h('2026-09-22T12:00', 2),
      h('2026-09-22T13:00', 0),
      h('2026-09-22T14:00', 0),
      h('2026-09-22T15:00', 0.5),
    ])
    // Newest first; a span runs from an hour before the first stamp.
    expect(events.map((e) => [e.startLocal, e.endLocal, e.spanHours])).toEqual([
      ['2026-09-22T14:00', '2026-09-22T15:00', 1],
      ['2026-09-22T09:00', '2026-09-22T12:00', 3],
    ])
    expect(events[1]?.totalMm).toBe(3)
  })

  it('measures the lull by the stamps, so missing hours count like dry ones', () => {
    // The API drops a null hour: two wet stamps three hours apart are two events.
    expect(precipEvents([h('2026-09-22T10:00', 1), h('2026-09-22T13:00', 1)])).toHaveLength(2)
  })

  it('names rain, snow and a mix, and withholds the kind when any hour is unknown', () => {
    expect(precipEvents([h('2026-09-22T10:00', 1)])[0]?.kind).toBe('rain')
    expect(precipEvents([h('2026-09-22T10:00', 1, { rain_mm: 0, snowfall_cm: 1.4 })])[0]?.kind).toBe('snow')
    expect(
      precipEvents([h('2026-09-22T10:00', 1), h('2026-09-22T11:00', 1, { rain_mm: 0, snowfall_cm: 1 })])[0]?.kind,
    ).toBe('mix')
    // A response from an API that predates the fields: unknown, never rain.
    const legacy: RecentPrecipHour = { valid_at_local: '2026-09-22T10:00', precip_mm: 1 }
    expect(precipEvents([legacy])[0]?.kind).toBeNull()
    expect(hourKind(legacy)).toBeNull()
  })
})

describe('precipDays', () => {
  it('keeps a skipped date as a gap rather than a dry day', () => {
    expect(precipDays([h('2026-09-20T12:00', 0), h('2026-09-22T12:00', 1.5)])).toEqual([
      { localDate: '2026-09-20', totalMm: 0 },
      { localDate: '2026-09-21', totalMm: null },
      { localDate: '2026-09-22', totalMm: 1.5 },
    ])
  })

  it('returns nothing for an empty window', () => {
    expect(precipDays([])).toEqual([])
  })
})

describe('hourGrid', () => {
  it('lays each date out as 24 stamps, telling a skipped hour from one still to come', () => {
    const hours = [h('2026-09-22T00:00', 0), h('2026-09-22T02:00', 1.2), h('2026-09-22T03:00', 0)]
    const [row] = hourGrid(precipDays(hours), hours, -6 * 3600)
    expect(row).toHaveLength(24)
    expect(row?.[0]).toEqual({ state: 'value', hour: hours[0] })
    // 01:00 sits inside the window with no hour behind it: a gap, not dry.
    expect(row?.[1]).toEqual({ state: 'missing' })
    expect(row?.[2]).toEqual({ state: 'value', hour: hours[1] })
    // After the newest stamp the hours have not happened yet.
    expect(row?.[4]).toEqual({ state: 'ahead' })
    expect(row?.[23]).toEqual({ state: 'ahead' })
  })
})

describe('a week the clocks change in', () => {
  const HOUR = 3_600_000
  /** `n` hours from `firstUtc`, stamped as Open-Meteo does: on one offset throughout. */
  function answer(firstUtc: string, n: number, offsetHours: number, wetUtc: Record<string, number>, zone: string | null = 'America/Chicago'): RecentPrecip {
    const from = Date.parse(firstUtc)
    const hours = Array.from({ length: n }, (_, i) => {
      const utc = new Date(from + i * HOUR).toISOString().slice(0, 16)
      return h(new Date(from + (i + offsetHours) * HOUR).toISOString().slice(0, 16), wetUtc[utc] ?? 0)
    })
    return { hours, utc_offset_seconds: offsetHours * 3600, time_zone: zone, from_date: null, models: [] } as unknown as RecentPrecip
  }

  it('shows an hour before the spring change on the clock it fell on, read after the change', () => {
    // Asked on 15 March (CDT, UTC-5) about rain at 05:00Z on 14 March, 11 PM CST on the 13th.
    const recent = answer('2027-03-13T06:00', 60, -5, { '2027-03-14T05:00': 3 })
    const wet = recent.hours.find((x) => x.precip_mm > 0)!
    expect(wet.valid_at_local).toBe('2027-03-14T00:00')
    expect(wallStamp(wet.valid_at_local, recent)).toBe('2027-03-13T23:00')
    expect(clockOf(wallStamp(wet.valid_at_local, recent))).toBe('11pm')
    expect(precipDays(wallHours(recent)).map((d) => [d.localDate, d.totalMm])).toEqual([
      ['2027-03-13', 3],
      ['2027-03-14', 0],
      ['2027-03-15', 0],
    ])
    // Without the zone the answer reads as it was sent.
    expect(wallStamp(wet.valid_at_local, { ...recent, time_zone: null })).toBe('2027-03-14T00:00')
  })

  it('keeps a seven-day window seven days, with totals that add up, in the week after the spring change', () => {
    // Read on 15 March: the first sent stamp, 9 March 00:00, fell at 11 PM on the 8th, and it was wet.
    const recent = answer('2027-03-09T05:00', 6 * 24 + 12, -5, { '2027-03-09T05:00': 4, '2027-03-12T18:00': 1 })
    expect(recent.hours[0]?.valid_at_local).toBe('2027-03-09T00:00')
    const days = precipDays(wallHours(recent))
    expect(days.map((d) => d.localDate)).toEqual(['09', '10', '11', '12', '13', '14', '15'].map((d) => `2027-03-${d}`))
    const { totalMm, wetHours } = precipSummary(recent, Date.parse('2027-03-15T17:00:00Z'))
    expect({ totalMm, wetHours }).toEqual({ totalMm: 1, wetHours: 1 })
    expect(days.reduce((sum, d) => sum + (d.totalMm ?? 0), 0)).toBe(totalMm)
    // Without the zone there is nothing to move, so every hour stays.
    expect(precipSummary({ ...recent, time_zone: null }, Date.parse('2027-03-15T17:00:00Z')).totalMm).toBe(5)
  })

  it('leaves the hour the clocks jump over empty, and calls no hour that day missing', () => {
    const recent = answer('2027-03-14T06:00', 24, -5, {})
    const shown = wallHours(recent)
    const [row] = hourGrid(precipDays(shown), shown, recentClock(recent))
    expect(row?.[2]).toEqual({ state: 'skipped' })
    expect(row?.filter((c) => c.state === 'value')).toHaveLength(23)
    expect(row?.some((c) => c.state === 'missing')).toBe(false)
  })

  it('adds the two 1 AMs in autumn into one cell, so no rain is lost from the day', () => {
    // 06:00Z is 1 AM CDT and 07:00Z is 1 AM CST.
    const recent = answer('2026-11-01T05:00', 26, -6, { '2026-11-01T06:00': 1, '2026-11-01T07:00': 2 })
    const shown = wallHours(recent)
    const days = precipDays(shown)
    const [row] = hourGrid(days, shown, recentClock(recent))
    const cell = row?.[1]
    expect(cell?.state === 'value' ? cell.hour.precip_mm : null).toBe(3)
    expect(days[0]).toEqual({ localDate: '2026-11-01', totalMm: 3 })
    expect(row?.every((c) => c.state === 'value')).toBe(true)
  })

  it('counts the hours since rain that passed, not the ones the clock shows', () => {
    const recent = answer('2027-03-13T06:00', 60, -5, { '2027-03-14T05:00': 3 })
    expect(precipSummary(recent, Date.parse('2027-03-14T15:00:00Z')).hoursSinceReal).toBe(10)
  })
})

describe('precipSummary', () => {
  // UTC-6: 15:00Z is 09:00 on the location's clock.
  const offset = -6 * 3600
  const now = Date.UTC(2026, 8, 28, 15, 0)

  it('dates the last real rain from the hour that restarts Dryness, not from a trace after it', () => {
    const s = precipSummary(
      {
        hours: [
          h('2026-09-27T18:00', 0.3),
          h('2026-09-27T19:00', 0.6),
          h('2026-09-27T20:00', 0.5),
          h('2026-09-27T21:00', 0.1),
          h('2026-09-27T22:00', 0),
          h('2026-09-28T06:00', 0.2),
          h('2026-09-28T09:00', 0),
        ],
        utc_offset_seconds: offset,
        from_date: '2026-09-22',
      },
      now,
    )
    // 0.5 mm is the line itself, so 20:00 counts; 21:00 and 06:00 do not.
    expect(s.lastReal?.valid_at_local).toBe('2026-09-27T20:00')
    // 20:00 → 09:00 the next day on the location's clock. Read in UTC it would be 19.
    expect(s.hoursSinceReal).toBe(13)
    expect(s.lastRealEvent).toMatchObject({ startLocal: '2026-09-27T17:00', endLocal: '2026-09-27T21:00', spanHours: 4 })
    // "Last rain" is the 06:00 shower after it, a separate event, three hours before 09:00.
    expect(s.lastWet?.valid_at_local).toBe('2026-09-28T06:00')
    expect(s.hoursSinceWet).toBe(3)
    expect(s.lastWetEvent).toMatchObject({ startLocal: '2026-09-28T05:00', endLocal: '2026-09-28T06:00', spanHours: 1 })
    expect(s.lastWetEvent).not.toBe(s.lastRealEvent)
    expect(s.wetHours).toBe(5)
    expect(s.totalMm).toBeCloseTo(1.7)
    expect(s.endingLocal).toBe('2026-09-28T09:00')
  })

  it('reports no last real rain, not a zero, when only showers fell', () => {
    const s = precipSummary(
      { hours: [h('2026-09-28T06:00', 0.4), h('2026-09-28T09:00', 0)], utc_offset_seconds: offset, from_date: null },
      now,
    )
    expect(s.lastReal).toBeNull()
    expect(s.hoursSinceReal).toBeNull()
    expect(s.lastRealEvent).toBeNull()
    // The shower is still the last rain.
    expect(s.lastWet?.valid_at_local).toBe('2026-09-28T06:00')
    expect(s.wetHours).toBe(1)
  })

  it('names one event both last rain and last real rain when nothing fell since', () => {
    const s = precipSummary(
      { hours: [h('2026-09-28T05:00', 0.8), h('2026-09-28T06:00', 0.2), h('2026-09-28T09:00', 0)], utc_offset_seconds: offset, from_date: null },
      now,
    )
    expect(s.lastWet?.valid_at_local).toBe('2026-09-28T06:00')
    expect(s.lastReal?.valid_at_local).toBe('2026-09-28T05:00')
    expect(s.lastWetEvent).toBe(s.lastRealEvent)
  })

  it('has no last rain at all in a dry window', () => {
    const s = precipSummary({ hours: [h('2026-09-28T09:00', 0)], utc_offset_seconds: offset, from_date: null }, now)
    expect(s.lastWet).toBeNull()
    expect(s.hoursSinceWet).toBeNull()
    expect(s.lastWetEvent).toBeNull()
  })
})

describe('formatting', () => {
  it('switches to days at 48 hours', () => {
    expect(formatSince(47)).toBe('47h')
    expect(formatSince(52)).toBe('2d 4h')
  })

  it('names the location’s own today', () => {
    expect(dayLabel('2026-09-29T13:00', '2026-09-29')).toBe('Today')
    expect(dayLabel('2026-09-28T13:00', '2026-09-29')).toBe('Mon')
  })
})

describe('radarOverrule (#468)', () => {
  const h = (valid_at_local: string, precip_mm: number, model_precip_mm?: number): RecentPrecipHour =>
    model_precip_mm === undefined ? { valid_at_local, precip_mm } : { valid_at_local, precip_mm, model_precip_mm }

  it('sums the rain radar dried and the rain it added, and names the newest dried hour', () => {
    const out = radarOverrule([
      h('2026-11-02T14:00', 0, 3),
      h('2026-11-02T15:00', 0, 4.6),
      h('2026-11-02T16:00', 1.2),
      h('2026-11-03T09:00', 2.5, 1),
    ])
    expect(out.removedMm).toBeCloseTo(7.6)
    expect(out.removedLast).toBe('2026-11-02T15:00')
    expect(out.addedMm).toBeCloseTo(1.5)
  })

  it('reads an hour without the models’ figure as untouched: an older API changes nothing', () => {
    expect(radarOverrule([h('2026-11-02T14:00', 3), h('2026-11-02T15:00', 0)])).toEqual({
      removedMm: 0,
      removedLast: null,
      addedMm: 0,
    })
  })
})

import { describe, expect, it } from 'vitest'
import type { HourlyReading, HourlySample, HourlySeries } from './hourly.js'
import type { SunHour } from './sky.js'
import { STRIP_FROM_HOUR, STRIP_TO_HOUR, dayStrip, dayStrips, stripHours } from './dayStrip.js'

const HOUR_MS = 3_600_000

/**
 * The hour strip Daily and the Conditions list draw: which sample each mark reads, and that a gap is a stub,
 * never a bar. The fixture runs at UTC −5, so a wrong clock would move every mark.
 */
const OFFSET_S = -5 * 3600
const DAY = '2026-12-07'
/** Local midnight of DAY, as a UTC instant. */
const T0 = Date.UTC(2026, 11, 7, 5)
const at = (localHour: number) => new Date(T0 + localHour * HOUR_MS).toISOString()

function sample(localHour: number, mean: number | null = 0): HourlySample {
  return {
    valid_at: at(localHour),
    local_date: localHour < 24 ? DAY : '2026-12-08',
    temp_c: null,
    dewpoint_c: null,
    humidity_pct: null,
    precip_mm: null,
    wind_kmh: null,
    wind_gust_kmh: null,
    wind_dir_deg: null,
    cloud_pct: null,
    pressure_hpa: null,
    temp_c_p10: null,
    temp_c_p50: null,
    temp_c_p90: null,
    wind_kmh_p10: null,
    wind_kmh_p50: null,
    wind_kmh_p90: null,
    precip_mm_mean: mean,
    precip_mm_p10: null,
    precip_mm_p90: null,
    precip_chance_pct: 0,
    member_count: 143,
  }
}

const reading = (localHour: number, score: number | null): HourlyReading => ({
  valid_at: at(localHour),
  rock: null,
  friction: null,
  score,
  t_surface_c: null,
  condensation_margin_c: null,
})

/** Sun hours are stamped at the end of the hour: the 4 PM row reads the 5 PM stamp. */
const sun = (endLocalHour: number, daylight: boolean): SunHour => ({
  valid_at: at(endLocalHour),
  local_date: DAY,
  daylight,
  sun_min: null,
  shortwave_wm2: null,
  cloud_pct: null,
})

function series(over: { hours?: HourlySample[]; readings?: HourlyReading[]; sun?: SunHour[] } = {}): HourlySeries {
  return {
    location_id: 'loc',
    utc_offset_seconds: OFFSET_S,
    fetched_at: at(0),
    model: 'gfs_seamless',
    unavailable_models: [],
    readings: { model: 'gfs_seamless', unavailable_reason: null, hours: over.readings ?? [], days: [] },
    hours: over.hours ?? Array.from({ length: 25 }, (_, h) => sample(h)),
    days: [],
    sky: { model: 'gfs_seamless', hours: [], sun: over.sun ?? [], days: [] },
  }
}

describe('dayStrip', () => {
  it('draws 7 AM to 7 PM on the location’s clock, one mark an hour', () => {
    const marks = dayStrip(series({ readings: [reading(7, 80), reading(19, 20)] }), DAY)
    expect(marks.map((m) => m.hour)).toEqual(Array.from({ length: STRIP_TO_HOUR - STRIP_FROM_HOUR + 1 }, (_, i) => STRIP_FROM_HOUR + i))
    expect(marks[0]).toEqual({ hour: 7, kind: 'score', score: 80 })
    expect(marks[marks.length - 1]).toEqual({ hour: 19, kind: 'score', score: 20 })
  })

  it('reads rain from the end of the hour, so a shower is never drawn an hour early', () => {
    const hours = Array.from({ length: 25 }, (_, h) => sample(h, h === 11 ? 0.4 : 0))
    const marks = dayStrip(series({ hours, readings: [reading(10, 90), reading(11, 90)] }), DAY)
    // The 11:00 stamp holds 10 to 11 AM's rain: the 10 AM column is rain, 11 AM is not.
    expect(marks.find((m) => m.hour === 10)).toEqual({ hour: 10, kind: 'rain' })
    expect(marks.find((m) => m.hour === 11)).toEqual({ hour: 11, kind: 'score', score: 90 })
  })

  it('overlays rain on the score it would have hidden, with its amount (owner, 2026-12-09)', () => {
    const hours = Array.from({ length: 25 }, (_, h) => ({ ...sample(h, h === 11 ? 0.4 : h === 12 ? 0.2 : 0), temp_c_p50: h === 11 ? 3 : 0.5 }))
    const marks = dayStrip(series({ hours, readings: [reading(10, 58), reading(11, null)] }), DAY, stripHours(), 'overlay')
    // 10 to 11 AM: 0.4 mm at 3 °C keeps its 58 and says rain.
    expect(marks.find((m) => m.hour === 10)).toEqual({ hour: 10, kind: 'score', score: 58, precip: { mm: 0.4, cold: false } })
    // 11 to noon: unread stays a gap, and 0.5 °C reads near freezing.
    expect(marks.find((m) => m.hour === 11)).toEqual({ hour: 11, kind: 'gap', precip: { mm: 0.2, cold: true } })
    // A dry hour carries no precip at all.
    expect(marks.find((m) => m.hour === 9)).toEqual({ hour: 9, kind: 'gap' })
  })

  it('leaves the cold flag unknown when the hour has no temperature', () => {
    const hours = Array.from({ length: 25 }, (_, h) => sample(h, h === 11 ? 1 : 0))
    const mark = dayStrip(series({ hours, readings: [reading(10, 80)] }), DAY, stripHours(), 'overlay').find((m) => m.hour === 10)
    expect(mark).toEqual({ hour: 10, kind: 'score', score: 80, precip: { mm: 1, cold: null } })
  })

  it('reads exactly 1 °C as near freezing and 1.1 °C as not', () => {
    const at1 = (t: number) =>
      dayStrip(
        series({ hours: Array.from({ length: 25 }, (_, h) => ({ ...sample(h, h === 11 ? 1 : 0), temp_c_p50: t })), readings: [reading(10, 80)] }),
        DAY,
        stripHours(),
        'overlay',
      ).find((m) => m.hour === 10)
    expect(at1(1)).toMatchObject({ precip: { cold: true } })
    expect(at1(1.1)).toMatchObject({ precip: { cold: false } })
  })

  it('takes a trace under 0.1 mm as no rain', () => {
    const hours = Array.from({ length: 25 }, (_, h) => sample(h, h === 11 ? 0.09 : 0))
    expect(dayStrip(series({ hours, readings: [reading(10, 90)] }), DAY).find((m) => m.hour === 10)).toEqual({ hour: 10, kind: 'score', score: 90 })
  })

  it('shows a dark hour’s score: no blank bars after a December sunset', () => {
    const marks = dayStrip(series({ readings: [reading(17, 70)], sun: [sun(18, false)] }), DAY)
    expect(marks.find((m) => m.hour === 17)).toEqual({ hour: 17, kind: 'score', score: 70 })
  })

  it('spans the reader’s climbing hours plus one hour each side', () => {
    expect(stripHours()).toEqual({ from: 7, to: 19 })
    expect(stripHours({ first: 10, last: 14 })).toEqual({ from: 9, to: 15 })
    // A window at the day's edges stays inside the day.
    expect(stripHours({ first: 0, last: 23 })).toEqual({ from: 0, to: 23 })
    const marks = dayStrip(series({ readings: [reading(9, 40), reading(15, 60), reading(16, 90)] }), DAY, stripHours({ first: 10, last: 14 }))
    expect(marks.map((m) => m.hour)).toEqual([9, 10, 11, 12, 13, 14, 15])
    expect(marks[0]).toEqual({ hour: 9, kind: 'score', score: 40 })
    expect(marks[6]).toEqual({ hour: 15, kind: 'score', score: 60 })
  })

  it('passes the span to every day', () => {
    const s = series({ readings: [reading(6, 50)] })
    s.readings.days = [{ local_date: DAY } as (typeof s.readings.days)[number]]
    const [day] = dayStrips(s, stripHours({ first: 7, last: 12 }))
    expect(day?.marks.map((m) => m.hour)).toEqual([6, 7, 8, 9, 10, 11, 12, 13])
    expect(day?.marks[0]).toEqual({ hour: 6, kind: 'score', score: 50 })
  })

  it('stubs an unread hour and a missing row as gaps, never a score', () => {
    const hours = Array.from({ length: 25 }, (_, h) => sample(h)).filter((_, h) => h !== 9)
    const marks = dayStrip(series({ hours, readings: [reading(8, null)] }), DAY)
    expect(marks.find((m) => m.hour === 8)).toEqual({ hour: 8, kind: 'gap' })
    expect(marks.find((m) => m.hour === 9)).toEqual({ hour: 9, kind: 'gap' })
  })

  it('keeps a 0 as a score: 0 is wet rock, not a gap', () => {
    expect(dayStrip(series({ readings: [reading(12, 0)] }), DAY).find((m) => m.hour === 12)).toEqual({ hour: 12, kind: 'score', score: 0 })
  })
})

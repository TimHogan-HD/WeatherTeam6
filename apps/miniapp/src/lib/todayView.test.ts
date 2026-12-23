import { describe, expect, it } from 'vitest'
import type { HourlyReading, HourlySample, HourlySeries, PrecipKind, ScoreLimit, SunHour } from '@weatherteam6/types'
import { dayParts, fallingNow, liveWindow, spanPrecipLabel, sunHoursText, sunLevel, todayHours, todayVerdict, windowRuns } from './todayView.js'

const HOUR_MS = 3_600_000
const DATE = '2026-12-09'
// UTC-6: local midnight is 06:00Z.
const OFFSET = -6 * 3600
const MIDNIGHT = Date.parse(`${DATE}T06:00:00.000Z`)
const at = (hour: number): string => new Date(MIDNIGHT + hour * HOUR_MS).toISOString()

function sample(hour: number, rainMm = 0): HourlySample {
  return {
    valid_at: at(hour),
    local_date: hour < 24 ? DATE : '2026-12-10',
    temp_c: 5,
    dewpoint_c: -5,
    humidity_pct: 50,
    precip_mm: 0,
    wind_kmh: 10,
    wind_gust_kmh: 20,
    wind_dir_deg: null,
    cloud_pct: null,
    pressure_hpa: null,
    temp_c_p10: null,
    temp_c_p50: 5,
    temp_c_p90: null,
    wind_kmh_p10: null,
    wind_kmh_p50: 10,
    wind_kmh_p90: null,
    precip_mm_mean: rainMm,
    precip_mm_p10: null,
    precip_mm_p90: null,
    precip_chance_pct: 0,
    member_count: 100,
  }
}

function reading(hour: number, score: number, held: ScoreLimit[] = []): HourlyReading {
  return {
    valid_at: at(hour),
    rock: { level: 'dry', qualified: true },
    friction: { level: 'great', condensing: false, qualified: true },
    score,
    t_surface_c: null,
    condensation_margin_c: null,
    held_back_by: held,
  }
}

function sun(endHour: number, sunMin: number | null, daylight = true): SunHour {
  return { valid_at: at(endHour), local_date: DATE, daylight, sun_min: sunMin, shortwave_wm2: null } as SunHour
}

type Opts = { scores?: Record<number, number>; held?: Record<number, ScoreLimit[]>; rain?: number[]; sun?: SunHour[] }

function series(o: Opts = {}): Pick<HourlySeries, 'hours' | 'utc_offset_seconds' | 'readings' | 'sky'> {
  // Rain is stamped at the end of its hour, so rain "in" hour h sits on the h+1 sample.
  const wet = new Set((o.rain ?? []).map((h) => h + 1))
  return {
    utc_offset_seconds: OFFSET,
    hours: Array.from({ length: 30 }, (_, h) => sample(h, wet.has(h) ? 0.5 : 0)),
    readings: {
      model: 'gfs_seamless',
      unavailable_reason: null,
      hours: Object.entries(o.scores ?? {}).map(([h, s]) => reading(Number(h), s, o.held?.[Number(h)] ?? [])),
      days: [],
    },
    sky: o.sun === undefined ? undefined : ({ sun: o.sun, hours: [], days: [] } as unknown as HourlySeries['sky']),
  }
}

const span = { from: 9, to: 14 }
const all = (score: number): Record<number, number> => Object.fromEntries([9, 10, 11, 12, 13, 14].map((h) => [h, score]))

describe('todayHours', () => {
  it('takes an hour’s score from its start and its rain from its end', () => {
    const hours = todayHours(series({ scores: { 9: 80 }, rain: [10] }), DATE, span)
    expect(hours[0]).toMatchObject({ hour: 9, score: 80, rain: false })
    expect(hours[1]).toMatchObject({ hour: 10, score: null, rain: true })
    expect(hours[2]).toMatchObject({ hour: 11, rain: false })
  })

  it('leaves rain unknown, never dry, where the mean or the hour itself is missing (audit WEB-09)', () => {
    const s = series({ scores: all(80) })
    const gap = todayHours({ ...s, hours: s.hours.map((h) => (h.valid_at === at(10) ? { ...h, precip_mm_mean: null } : h)) }, DATE, span)
    expect(gap.map((h) => h.rain)).toEqual([null, false, false, false, false, false])
    const cut = todayHours({ ...s, hours: s.hours.filter((h) => h.valid_at !== at(12)) }, DATE, span)
    expect(cut.find((h) => h.hour === 12)?.rain).toBeNull()
    expect(cut.find((h) => h.hour === 11)?.rain).toBeNull()
  })

  it('takes an hour’s chance of rain from the stamp at its end, as its rain', () => {
    const s = series()
    const hours = todayHours({ ...s, hours: s.hours.map((h) => (h.valid_at === at(10) ? { ...h, precip_chance_pct: 55 } : h)) }, DATE, span)
    expect(hours[0]?.chance).toBe(55)
    expect(hours[1]?.chance).toBe(0)
  })

  it('leaves an hour the series lacks unread, never a neighbour’s', () => {
    const s = series({ scores: all(80) })
    const hours = todayHours({ ...s, hours: s.hours.filter((h) => h.valid_at !== at(12)) }, DATE, span)
    expect(hours.find((h) => h.hour === 12)).toMatchObject({ score: null, sample: null })
    expect(Number.isNaN(hours.find((h) => h.hour === 12)!.startMs)).toBe(true)
  })
})

describe('windowRuns', () => {
  it('joins hours that read alike and names a run by its own cause, never a band of the number', () => {
    const runs = windowRuns(
      todayHours(series({ scores: { ...all(80), 9: 40, 10: 45 }, held: { 9: ['cold'], 10: ['cold'] }, rain: [14] }), DATE, span),
    )
    expect(runs.map((r) => [r.label, r.from, r.to, r.worst])).toEqual([
      ['Cold', 9, 10, 40],
      // Rain at 14 keeps its 80: rain never hides a score.
      ['Good', 11, 14, 80],
    ])
  })

  it('names an unread rain hour Rain, not No reading', () => {
    const runs = windowRuns(todayHours(series({ scores: { 9: 80 }, rain: [10, 11] }), DATE, span))
    expect(runs.map((r) => [r.label, r.from, r.to])).toEqual([
      ['Good', 9, 9],
      ['Rain', 10, 11],
      ['No reading', 12, 14],
    ])
  })

  it('gives a run with an unread hour no score', () => {
    const runs = windowRuns(todayHours(series({ scores: { 9: 80, 10: 70 } }), DATE, span))
    expect(runs[0]).toMatchObject({ label: 'Good', worst: 70 })
    expect(runs[1]).toMatchObject({ label: 'No reading', from: 11, to: 14, worst: null })
  })
})

describe('dayParts', () => {
  it('scores a part by its worst hour', () => {
    const parts = dayParts(todayHours(series({ scores: { ...all(90), 11: 62 } }), DATE, span))
    expect(parts.map((p) => [p.name, p.from, p.to, p.score, p.note])).toEqual([
      ['Morning', 9, 9, 90, 'good'],
      ['Midday', 10, 12, 62, 'good'],
      ['Afternoon', 13, 14, 90, 'good'],
    ])
  })

  it('withholds a part with an unread hour, even when the rest read well', () => {
    const scores = all(90)
    delete scores[13]
    const afternoon = dayParts(todayHours(series({ scores }), DATE, span)).find((p) => p.name === 'Afternoon')
    expect(afternoon).toMatchObject({ score: null, note: 'no reading' })
  })

  it('names the first rain hour in a part', () => {
    const midday = dayParts(todayHours(series({ scores: all(90), rain: [11] }), DATE, span)).find((p) => p.name === 'Midday')
    expect(midday?.note).toBe('rain 11a')
  })
})

describe('sun', () => {
  it('reads each hour’s minutes from the stamp at its end, and a missing answer as a gap', () => {
    const hours = todayHours(series({ sun: [sun(10, 50), sun(11, 20), sun(12, 5), sun(13, null), sun(14, 0, false)] }), DATE, span)
    expect(hours.map(sunLevel)).toEqual(['sun', 'some', 'little', 'gap', 'dark', 'gap'])
  })

  it('writes the day’s sun in half hours, and nothing for no answer', () => {
    expect(sunHoursText(270)).toBe('4½ h of sun')
    expect(sunHoursText(120)).toBe('2 h of sun')
    expect(sunHoursText(20)).toBe('½ h of sun')
    expect(sunHoursText(10)).toBe('Under ½ h of sun')
    expect(sunHoursText(null)).toBeNull()
  })
})

describe('todayVerdict', () => {
  // 14:00-17:00 local.
  const window = { from: at(14), to: at(17), hours: 4, min_score: 70, qualified: true }
  const base = { reading: null, rainingNow: false, utcOffsetSeconds: OFFSET }
  const nowAt = (hour: number): number => MIDNIGHT + hour * HOUR_MS + 10 * 60_000

  it('says Climbable now inside the window at a good score', () => {
    expect(todayVerdict({ ...base, nowMs: nowAt(15), score: 80, window })).toEqual({
      head: 'Climbable now',
      line: 'Good 2 PM to 5 PM, 4 hours.',
    })
  })

  it('names the hour’s top cause before the window, and when it starts', () => {
    const r = reading(10, 40, ['wet_rock', 'cold'])
    expect(todayVerdict({ ...base, reading: { ...r, rock: { level: 'wet', qualified: true } }, nowMs: nowAt(10), score: 40, window })).toEqual({
      head: 'Wet rock now',
      line: 'Good from 2 PM, 4 hours.',
    })
    expect(todayVerdict({ ...base, reading: r, nowMs: nowAt(10), score: 40, window }).head).toBe('Drying now')
  })

  it('says Raining now under radar’s Raining pill, though the score’s hour missed the frame', () => {
    const r = { ...reading(15, 80, ['cold']), falling: null }
    expect(todayVerdict({ ...base, reading: r, radarRaining: true, nowMs: nowAt(15), score: 80, window })).toEqual({
      head: 'Raining now',
      line: 'Good 2 PM to 5 PM, 4 hours.',
    })
  })

  it('says rain first when it is raining', () => {
    expect(todayVerdict({ ...base, rainingNow: true, nowMs: nowAt(10), score: 0, window }).head).toBe('Raining now')
  })

  it('says Raining now inside the good hours at a good score, never Climbable', () => {
    // Barn Bluff, 2026-12-12 3:28 PM: score 62 in a one-hour window under radar rain.
    expect(todayVerdict({ ...base, rainingNow: true, nowMs: nowAt(15), score: 80, window })).toEqual({
      head: 'Raining now',
      line: 'Good 2 PM to 5 PM, 4 hours.',
    })
  })

  it('says nothing of now from a score three hours old, whatever it scored', () => {
    const verdict = todayVerdict({ ...base, reading: reading(12, 80, []), nowMs: nowAt(15), score: 80, window })
    expect(verdict).toEqual({ head: 'Earlier score', line: 'Good 2 PM to 5 PM, 4 hours.' })
    // Held into a day it has no window for: a gap, never "No good hours left today."
    expect(todayVerdict({ ...base, reading: reading(12, 80, []), nowMs: nowAt(15), score: 80, window: null }).line).toBeNull()
  })

  it('reads a window already over as none left', () => {
    expect(todayVerdict({ ...base, nowMs: nowAt(18), score: 50, window }).line).toBe('No good hours left today.')
    expect(liveWindow(window, nowAt(17))).toBe(window)
    expect(liveWindow(window, nowAt(18))).toBeNull()
  })

  it('never headlines Climbable over a score under the good line', () => {
    expect(todayVerdict({ ...base, nowMs: nowAt(15), score: 50, window })).toEqual({
      head: 'Not in good hours',
      line: 'Good 2 PM to 5 PM, 4 hours.',
    })
  })

  it('says No score now with no reading, never a word from a missing number', () => {
    expect(todayVerdict({ ...base, nowMs: nowAt(10), score: null, window: null })).toEqual({
      head: 'No score now',
      line: null,
    })
  })
})

describe('snow is not rain (owner, 2026-12-12)', () => {
  /** Rain in hour `h` (stamped at h+1), with the models' kind on the same stamp. */
  const withKind = (rain: number[], kind: PrecipKind | null) => {
    const s = series({ scores: { 9: 80 }, rain })
    const ends = new Set(rain.map((h) => at(h + 1)))
    return { ...s, hours: s.hours.map((h) => (ends.has(h.valid_at) ? { ...h, precip_kind: kind } : h)) }
  }

  it('reads each hour’s kind from the stamp at its end, as its rain', () => {
    const hours = todayHours(withKind([10], 'snow'), DATE, span)
    expect(hours.find((h) => h.hour === 10)?.kind).toBe('snow')
    expect(hours.find((h) => h.hour === 9)?.kind).toBeNull()
  })

  it('names an unread snowy hour Snow, a mixed one Rain and snow, and an unknown one Rain', () => {
    const label = (kind: PrecipKind | null) =>
      windowRuns(todayHours(withKind([10, 11], kind), DATE, span)).find((r) => r.from === 10)?.label
    expect(label('snow')).toBe('Snow')
    expect(label('mix')).toBe('Rain and snow')
    expect(label('rain')).toBe('Rain')
    expect(label(null)).toBe('Rain')
  })

  it('names a part’s first snow, not rain', () => {
    const morning = dayParts(todayHours(withKind([9], 'snow'), DATE, { from: 7, to: 9 })).find((p) => p.name === 'Morning')
    expect(morning?.note).toBe('snow 9a')
  })

  it('says Snowing now, or Rain and snow now, when that is what falls', () => {
    const window = { from: at(14), to: at(17), hours: 4, min_score: 70, qualified: true }
    const v = (fallingKind: PrecipKind | null | undefined) =>
      todayVerdict({ reading: null, rainingNow: true, utcOffsetSeconds: OFFSET, nowMs: MIDNIGHT + 15 * HOUR_MS, score: 80, window, fallingKind }).head
    expect(v('snow')).toBe('Snowing now')
    expect(v('mix')).toBe('Rain and snow now')
    expect(v('rain')).toBe('Raining now')
    expect(v(null)).toBe('Raining now')
    expect(v(undefined)).toBe('Raining now')
  })

  it('labels a span by every known hour in it, so a slider never changes it', () => {
    expect(spanPrecipLabel([{ kind: null }, { kind: 'rain' }])).toBe('Rain')
    expect(spanPrecipLabel([{ kind: 'snow' }, { kind: null }])).toBe('Snow')
    expect(spanPrecipLabel([{ kind: 'rain' }, { kind: 'snow' }])).toBe('Rain or snow')
    expect(spanPrecipLabel([])).toBe('Rain')
  })
})

describe('fallingNow', () => {
  const r = reading(5, 81)
  const wetColumn = { rain: true, kind: null }

  it('follows the score’s own falling, not the forecast column or radar (2026-12-23: 81 under Raining now)', () => {
    expect(fallingNow({ nowMs: Date.parse(r.valid_at), reading: { ...r, falling: null }, column: wetColumn, radarRaining: true })).toEqual({ raining: false, kind: null })
    expect(fallingNow({ nowMs: Date.parse(r.valid_at), reading: { ...r, falling: 'rain' }, column: { rain: false, kind: null }, radarRaining: false }).raining).toBe(true)
  })

  it('names snow from the score when the models’ kind is unknown, never rain at 30 °F', () => {
    expect(fallingNow({ nowMs: Date.parse(r.valid_at), reading: { ...r, precip_kind: null, falling: 'snow' }, column: null, radarRaining: false })).toEqual({ raining: true, kind: 'snow' })
    expect(fallingNow({ nowMs: Date.parse(r.valid_at), reading: { ...r, precip_kind: 'mix', falling: 'snow' }, column: null, radarRaining: false }).kind).toBe('mix')
  })

  it('keeps the earlier rule against an older API with no falling field', () => {
    expect(fallingNow({ nowMs: Date.parse(r.valid_at), reading: r, column: { rain: true, kind: 'snow' }, radarRaining: false })).toEqual({ raining: true, kind: 'snow' })
    expect(fallingNow({ nowMs: Date.parse(r.valid_at), reading: r, column: null, radarRaining: true }).raining).toBe(true)
    expect(fallingNow({ nowMs: Date.parse(r.valid_at), reading: null, column: null, radarRaining: false }).raining).toBe(false)
  })

  it('never says an earlier hour’s falling of now', () => {
    const later = Date.parse(r.valid_at) + 3 * HOUR_MS
    expect(fallingNow({ nowMs: later, reading: { ...r, falling: 'rain' }, column: { rain: false, kind: null }, radarRaining: false }).raining).toBe(false)
  })
})

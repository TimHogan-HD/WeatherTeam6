import { describe, expect, it } from 'vitest'
import type { HourlySample, PrecipKind, ReadingsDay, ScoreLimit, StripMark } from '@weatherteam6/types'
import { dayLowReason } from './dayReason.js'

/**
 * Daily's low-day words. What would pass every gate while wrong on screen: a
 * reason on a day that scored fine, a reason invented when the API named no
 * cause, and rain named for a day whose rock was wet from the night before.
 */

const DATE = '2026-12-18'

/** A day whose scored hour is `bestHour` local (UTC offset 0), held back by `limits`. */
function day(limits: readonly string[] | null | undefined, bestHour = 14, rock: 'dry' | 'drying' | 'wet' = 'dry'): ReadingsDay {
  return {
    local_date: DATE,
    window: null,
    best: {
      valid_at: `${DATE}T${String(bestHour).padStart(2, '0')}:00:00.000Z`,
      rock: { level: rock, qualified: true },
      friction: null,
      score: 40,
      t_surface_c: 5,
      condensation_margin_c: 3,
      ...(limits === undefined ? {} : { held_back_by: limits as ScoreLimit[] | null }),
    },
  }
}

/** Hours 7..19, scored, with measurable rain in `wet` (cold when listed in `cold`). */
function marks(wet: readonly number[] = [], cold: readonly number[] = []): StripMark[] {
  return Array.from({ length: 13 }, (_, i) => {
    const hour = 7 + i
    return wet.includes(hour)
      ? { hour, kind: 'score' as const, score: 40, precip: { mm: 1, cold: cold.includes(hour) } }
      : { hour, kind: 'score' as const, score: 40 }
  })
}

/** The run's hour stamped at local `hour` (the end of the hour before it), carrying `kind`. */
function stamp(hour: number, kind: PrecipKind | null): HourlySample {
  return {
    valid_at: `${DATE}T${String(hour).padStart(2, '0')}:00:00.000Z`,
    local_date: DATE,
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
    precip_mm_mean: 1,
    precip_mm_p10: null,
    precip_mm_p90: null,
    precip_chance_pct: null,
    member_count: 143,
    precip_kind: kind,
  }
}

const full = (score: number | null, d: ReadingsDay | null, m: StripMark[] = marks(), hours: HourlySample[] = []) =>
  dayLowReason({ score, day: d, marks: m, hours, utcOffsetSeconds: 0 })
const reason = (score: number | null, d: ReadingsDay | null, m: StripMark[] = marks(), hours: HourlySample[] = []) =>
  full(score, d, m, hours)?.words ?? null

describe('dayLowReason', () => {
  it('speaks only under 60: 59 has words, 60 has none', () => {
    expect(reason(59, day(['cold']))).toBe('Cold')
    expect(reason(60, day(['cold']))).toBeNull()
  })

  it('withholds when there is no score, no scored hour, or no cause from the API', () => {
    expect(reason(null, day(['cold']))).toBeNull()
    expect(reason(30, null)).toBeNull()
    expect(reason(30, { local_date: DATE, window: null, best: null })).toBeNull()
    expect(reason(30, day(undefined))).toBeNull()
    expect(reason(30, day(null))).toBeNull()
    expect(reason(30, day([]))).toBeNull()
    // An older API's `condensation` is no cause any more, and has no words.
    expect(reason(30, day(['condensation']))).toBeNull()
  })

  it('names each cause in a word or two', () => {
    expect(reason(30, day(['heat']))).toBe('Hot')
    expect(reason(30, day(['humidity']))).toBe('Humid')
    expect(reason(30, day(['snow']))).toBe('Snow on ground')
    expect(reason(30, day(['raining']))).toBe('Raining')
    expect(reason(30, day(['snowing']))).toBe('Snowing')
    expect(reason(30, day(['wet_rock'], 14, 'wet'))).toBe('Wet rock')
    expect(reason(30, day(['wet_rock'], 14, 'drying'))).toBe('Rock drying')
  })

  it('names only the most limiting cause, so the line stays one row', () => {
    expect(reason(30, day(['cold', 'humidity']))).toBe('Cold')
    expect(reason(30, day(['humidity', 'cold']))).toBe('Humid')
    expect(reason(30, day(['condensation', 'heat']))).toBe('Hot')
  })

  it('tags each word with its cause for its colour', () => {
    expect(full(30, day(['cold']))?.tone).toBe('cold')
    expect(full(30, day(['heat']))?.tone).toBe('heat')
    expect(full(30, day(['humidity']))?.tone).toBe('humid')
    expect(full(30, day(['snow']))?.tone).toBe('snow')
    expect(full(30, day(['raining']))?.tone).toBe('rain')
    expect(full(30, day(['snowing']))?.tone).toBe('snow')
    expect(full(30, day(['wet_rock'], 14, 'wet'))?.tone).toBe('wet')
    expect(full(30, day(['wet_rock'], 14, 'drying'))?.tone).toBe('drying')
    expect(full(30, day(['wet_rock'], 14, 'wet'), marks([13]))?.tone).toBe('rain')
  })

  it('names rain with its part of the day when it falls in the climbing hours by the scored hour', () => {
    expect(reason(30, day(['wet_rock'], 17, 'wet'), marks([16, 17]))).toBe('Evening rain')
    expect(reason(30, day(['wet_rock'], 11, 'wet'), marks([9, 10]))).toBe('Morning rain')
    expect(reason(30, day(['wet_rock'], 14, 'wet'), marks([13]))).toBe('Afternoon rain')
    expect(reason(30, day(['wet_rock'], 14, 'wet'), marks([9, 13]))).toBe('Rain')
  })

  it('leaves the rock’s word when the rain is outside the climbing hours, after the scored hour, or near freezing', () => {
    // 7 AM and 7 PM are the strip's extra hours, not climbing hours.
    expect(reason(30, day(['wet_rock'], 10, 'wet'), marks([7]))).toBe('Wet rock')
    // Evening rain cannot have wet a 10 AM hour.
    expect(reason(30, day(['wet_rock'], 10, 'drying'), marks([16, 17]))).toBe('Rock drying')
    expect(reason(30, day(['wet_rock'], 14, 'wet'), marks([13], [13]))).toBe('Wet rock')
  })

  it('never calls snow or a mix rain, above freezing too; rain and unknown kinds stay rain', () => {
    // The 1 PM hour's precipitation is stamped at 2 PM.
    expect(reason(30, day(['wet_rock'], 14, 'wet'), marks([13]), [stamp(14, 'snow')])).toBe('Wet rock')
    expect(reason(30, day(['wet_rock'], 14, 'wet'), marks([13]), [stamp(14, 'mix')])).toBe('Wet rock')
    expect(reason(30, day(['wet_rock'], 14, 'wet'), marks([13]), [stamp(14, 'rain')])).toBe('Afternoon rain')
    expect(reason(30, day(['wet_rock'], 14, 'wet'), marks([13]), [stamp(14, null)])).toBe('Afternoon rain')
    // Snow stamped at the hour's start belongs to the hour before, not this one.
    expect(reason(30, day(['wet_rock'], 14, 'wet'), marks([13]), [stamp(13, 'snow')])).toBe('Afternoon rain')
  })
})

import { describe, expect, it } from 'vitest'
import type { DeterministicResult, HourlyPoint, RecentPrecipByModel } from './openMeteo.js'
import { WET_SNOW_MIN_C, liquidShare, radarChecked, radarCheckedRecent, rainMedian, recentPrecipMedian, wettingShare } from './rainMedian.js'

/** Hourly local stamps from 2026-09-25T04:00. */
const stamp = (i: number) => new Date(Date.UTC(2026, 8, 25, 4 + i)).toISOString().slice(0, 16)
const T = [stamp(0), stamp(1)]

function hour(valid_at_local: string, precip_mm: number | null): HourlyPoint {
  return {
    valid_at_local,
    temp_c: 12,
    dewpoint_c: 10,
    humidity_pct: 90,
    precip_mm,
    wind_kmh: 5,
    wind_gust_kmh: 8,
    wind_dir_deg: 180,
    cloud_pct: 100,
    precip_prob_pct: null,
    pressure_hpa: 1010,
    shortwave_wm2: 0,
    sunshine_s: null,
    snowfall_cm: null,
    snow_depth_m: null,
  }
}

function result(series: Record<string, (number | null)[]>): DeterministicResult {
  return {
    models: Object.entries(series).map(([model, values]) => ({
      model,
      hours: values.map((v, i) => hour(stamp(i), v)),
      probability_is_shared: null,
    })),
    unavailable_models: [],
    utc_offset_seconds: -18000,
    time_zone: null,
    model_elevation_m: null,
    fetched_at: new Date('2026-09-25T12:00:00Z'),
  }
}

describe('wettingShare: what falls as rain would (owner, 2026-12-12)', () => {
  it('counts snow whole from WET_SNOW_MIN_C, and only its rain a tenth below', () => {
    expect(wettingShare(2, 2, WET_SNOW_MIN_C)).toBe(1)
    expect(wettingShare(2, 2, WET_SNOW_MIN_C - 0.1)).toBe(0)
    expect(wettingShare(2, 0.5, -3)).toBeCloseTo(0.75)
  })
  it('falls back to liquidShare when the air is unknown', () => {
    expect(wettingShare(2, 2, null)).toBe(0)
    expect(wettingShare(2, 2, Number.NaN)).toBe(0)
  })
})

describe('liquidShare (2026-12-09)', () => {
  it('is the part of the precipitation that is not snow', () => {
    expect(liquidShare(2, 0)).toBe(1)
    expect(liquidShare(2, 0.5)).toBeCloseTo(0.75)
    expect(liquidShare(2, 2)).toBe(0)
  })

  it('never goes outside 0-1 when the two medians disagree', () => {
    expect(liquidShare(1, 3)).toBe(0)
    expect(liquidShare(1, -1)).toBe(1)
  })

  it('reads unknown snow as rain, the direction to be wrong in', () => {
    expect(liquidShare(2, null)).toBe(1)
    expect(liquidShare(null, 1)).toBe(1)
    expect(liquidShare(0, 0)).toBe(1)
  })
})

describe('rainMedian', () => {
  it("medians each model's snow as water beside its total (7 cm of snow is 10 mm)", () => {
    const withSnow = (snowCm: (number | null)[]) => (r: DeterministicResult, model: string) => {
      const m = r.models.find((x) => x.model === model)!
      m.hours.forEach((h, i) => (h.snowfall_cm = snowCm[i] ?? null))
    }
    const r = result({ gfs_seamless: [1, 1], ecmwf_ifs025: [1, 1], icon_seamless: [1, 1], gem_seamless: [1, 1] })
    withSnow([0.7, 0.7])(r, 'gfs_seamless')
    withSnow([0.7, 0.7])(r, 'ecmwf_ifs025')
    withSnow([0.7, 0.7])(r, 'icon_seamless')
    withSnow([null, null])(r, 'gem_seamless')
    const out = rainMedian(r)!
    expect(out.byLocal.get(T[0]!)).toBeCloseTo(1)
    expect(out.snowByLocal.get(T[0]!)).toBeCloseTo(1)
    // Two models answering snowfall is too few for a median: unknown, never 0.
    withSnow([null, null])(r, 'icon_seamless')
    expect(rainMedian(r)!.snowByLocal.get(T[0]!)).toBeNull()
  })

  it("takes the middle of the four global models' means, over the hours a series has", () => {
    const out = rainMedian(
      result({
        gfs_seamless: [0, 0],
        ecmwf_ifs025: [0.4, 0],
        icon_seamless: [1.2, 0],
        gem_seamless: [3, 0.2],
      }),
    )!
    expect(out.models).toEqual(['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless', 'gem_seamless'])
    // Two hours: each model's mean is over both. Means 0, 0.2, 0.6, 1.6; even
    // count takes the middle two, so one wet outlier cannot decide it.
    expect(out.byLocal.get(T[0]!)).toBeCloseTo(0.4)
    expect(out.byLocal.get(T[1]!)).toBeCloseTo(0.4)
  })

  /** 24 hours of zeros with `mm` at the given hours. */
  const day = (rain: Record<number, number>) => Array.from({ length: 24 }, (_, i) => rain[i] ?? 0)
  const total = (m: ReadonlyMap<string, number | null>) => [...m.values()].reduce<number>((a, v) => a + (v ?? 0), 0)

  it('keeps a shower the models put in different hours (issue #324, Sandstone 4 Oct)', () => {
    // The issue's table, 14:00-20:00: three models wet, each peaking at its own hour.
    const out = rainMedian(
      result({
        gfs_seamless: day({ 16: 5.8, 17: 0.4, 20: 2.5 }),
        ecmwf_ifs025: day({ 14: 1.8, 15: 1.8, 16: 1.8, 17: 0.9, 18: 0.9 }),
        icon_seamless: day({ 15: 0.7, 16: 0.3, 17: 2.2, 18: 0.8, 20: 0.1 }),
        gem_seamless: day({}),
      }),
    )!
    // The wet models total 8.7, 7.2 and 4.1 mm; the hour-by-hour median kept 2.5.
    expect(total(out.byLocal)).toBeGreaterThan(4)
  })

  it('spreads a storm the models agree on without changing its total', () => {
    const storm = day({ 12: 6 })
    const out = rainMedian(
      result({ gfs_seamless: storm, ecmwf_ifs025: storm, icon_seamless: storm, gem_seamless: storm }),
    )!
    expect(total(out.byLocal)).toBeCloseTo(6)
    // Rain at hour 12 reaches the hours whose window holds it: 10 through 15.
    expect(out.byLocal.get(stamp(9))).toBe(0)
    expect(out.byLocal.get(stamp(10))).toBeCloseTo(1)
    expect(out.byLocal.get(stamp(15))).toBeCloseTo(1)
    expect(out.byLocal.get(stamp(16))).toBe(0)
  })

  it('does not fill a model gap from its neighbours', () => {
    const wet = day({ 11: 3, 13: 3 })
    const gappy: (number | null)[] = [...wet]
    gappy[12] = null
    const out = rainMedian(
      result({ gfs_seamless: gappy, ecmwf_ifs025: [...gappy], icon_seamless: wet, gem_seamless: wet }),
    )!
    expect(out.byLocal.get(stamp(12))).toBeNull()
  })

  it('leaves the US-only models out, so a crag abroad gets the same statistic', () => {
    const out = rainMedian(
      result({
        gfs_seamless: [0, 0],
        ecmwf_ifs025: [0, 0],
        icon_seamless: [0, 0],
        ncep_hrrr_conus: [9, 9],
        ncep_nbm_conus: [9, 9],
      }),
    )!
    expect(out.models).toEqual(['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless'])
    expect(out.byLocal.get(T[0]!)).toBe(0)
  })

  it('is a gap at an hour fewer than three models answered, not a median of two', () => {
    const out = rainMedian(
      result({
        gfs_seamless: [0, 0],
        ecmwf_ifs025: [null, 0],
        icon_seamless: [null, 0],
        gem_seamless: [2, 0],
      }),
    )!
    expect(out.byLocal.get(T[0]!)).toBeNull()
    expect(out.byLocal.get(T[1]!)).toBe(0)
  })

  it('returns nothing when fewer than three models answered at all', () => {
    expect(
      rainMedian(
        result({ gfs_seamless: [0, 0], ecmwf_ifs025: [1, 1], icon_seamless: [null, null] }),
      ),
    ).toBeNull()
  })
})

describe('recentPrecipMedian', () => {
  type Part = { precip: number; rain?: number | null; snow?: number | null }
  function byModel(series: Record<string, (Part | null)[]>): RecentPrecipByModel {
    return {
      models: Object.entries(series).map(([model, parts]) => ({
        model,
        hours: parts.flatMap((p, i) =>
          p === null
            ? []
            : [{ valid_at_local: T[i]!, precip_mm: p.precip, rain_mm: p.rain === undefined ? p.precip : p.rain, snowfall_cm: p.snow ?? 0 }],
        ),
      })),
      utc_offset_seconds: -18000,
      time_zone: null,
      from_date: '2026-09-25',
    }
  }

  it('draws the median, so one dry model cannot hide a storm the others saw', () => {
    // The shape of the 2026-09-29 gauge check: GFS (HRRR) dry while the rest were wet.
    const out = recentPrecipMedian(
      byModel({
        gfs_seamless: [{ precip: 0 }, { precip: 0 }],
        ecmwf_ifs025: [{ precip: 4 }, { precip: 0 }],
        icon_seamless: [{ precip: 5 }, { precip: 0 }],
        gem_seamless: [{ precip: 6 }, { precip: 0.2 }],
      }),
    )
    expect(out.hours.map((h) => h.precip_mm)).toEqual([4.5, 0])
    expect(out.models).toEqual(['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless', 'gem_seamless'])
    expect(out.utc_offset_seconds).toBe(-18000)
    expect(out.from_date).toBe('2026-09-25')
  })

  it('leaves out an hour fewer than three models answered, rather than calling it dry', () => {
    const out = recentPrecipMedian(
      byModel({
        gfs_seamless: [{ precip: 0 }, { precip: 1 }],
        ecmwf_ifs025: [null, { precip: 1 }],
        icon_seamless: [null, { precip: 1 }],
        gem_seamless: [{ precip: 0 }, null],
      }),
    )
    expect(out.hours.map((h) => h.valid_at_local)).toEqual([T[1]])
  })

  it('names only the models that answered, and none when no hour could be formed', () => {
    const answered = recentPrecipMedian(
      byModel({
        gfs_seamless: [{ precip: 0 }, { precip: 0 }],
        ecmwf_ifs025: [{ precip: 0 }, { precip: 0 }],
        icon_seamless: [{ precip: 0 }, { precip: 0 }],
        gem_seamless: [null, null],
      }),
    )
    expect(answered.models).toEqual(['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless'])

    const tooFew = recentPrecipMedian(
      byModel({ gfs_seamless: [{ precip: 1 }, { precip: 1 }], ecmwf_ifs025: [{ precip: 1 }, { precip: 1 }] }),
    )
    expect(tooFew.hours).toEqual([])
    expect(tooFew.models).toEqual([])
  })

  it('keeps the kind of precipitation unknown when too few models could say', () => {
    const out = recentPrecipMedian(
      byModel({
        gfs_seamless: [{ precip: 2, rain: null, snow: 1 }, { precip: 0 }],
        ecmwf_ifs025: [{ precip: 2, rain: null, snow: 1 }, { precip: 0 }],
        icon_seamless: [{ precip: 2, rain: 0, snow: 1.4 }, { precip: 0 }],
        gem_seamless: [{ precip: 2, rain: 0.5, snow: 0.8 }, { precip: 0 }],
      }),
    )
    expect(out.hours[0]?.rain_mm).toBeNull()
    expect(out.hours[0]?.snowfall_cm).toBe(1)
  })
})

describe('radarChecked: radar overrules the median, cautiously (owner, 2026-11-02)', () => {
  const T0 = Date.UTC(2026, 10, 1, 12)
  const H = 3_600_000
  /** Radar for the six hours the median averages (T0-3h..T0+2h); `at` overrides one hour. */
  const radar = (mm: number, at: Record<number, number | null> = {}) => (ms: number) => {
    const o = (ms - T0) / H
    if (o < -3 || o > 2) return undefined
    return o in at ? at[o] : mm
  }

  it('zeroes the hour when radar read no rain across the whole window', () => {
    expect(radarChecked(1.2, T0, radar(0), 0)).toEqual({ precip_mm: 0, byRadar: true })
  })

  it('counts the window as dry only under 0.1 mm in total, not per hour', () => {
    // 0.02 mm in each of six hours is 0.12 mm: rain fell, so the median stands.
    expect(radarChecked(1.2, T0, radar(0.02), 0)).toEqual({ precip_mm: 1.2, byRadar: true })
    expect(radarChecked(1.2, T0, radar(0.01), 0)).toEqual({ precip_mm: 0, byRadar: true })
  })

  it('takes the larger of radar’s hour and the median when radar saw rain', () => {
    expect(radarChecked(0.4, T0, radar(0, { 0: 3 }), 0)).toEqual({ precip_mm: 3, byRadar: true })
    // Radar under the median never takes the models' rain away on a wet day.
    expect(radarChecked(2, T0, radar(0, { 0: 0.5 }), 0)).toEqual({ precip_mm: 2, byRadar: true })
    // Rain elsewhere in the window, none this hour: the median stands.
    expect(radarChecked(2, T0, radar(0, { [-3]: 1 }), 0)).toEqual({ precip_mm: 2, byRadar: true })
  })

  it('leaves the median alone when any hour of the window has no radar, at either end', () => {
    for (const o of [-3, 0, 2]) {
      expect(radarChecked(1.2, T0, radar(0, { [o]: null }), 0)).toEqual({ precip_mm: 1.2, byRadar: false })
    }
    // The newest hours: their window reaches past the newest radar hour.
    expect(radarChecked(1.2, T0, (ms) => (ms > T0 ? undefined : 0), 0)).toEqual({ precip_mm: 1.2, byRadar: false })
  })

  it('never zeroes an hour the models call snow, which radar under-reads (#787)', () => {
    expect(radarChecked(0.4, T0, radar(0), 0.01)).toEqual({ precip_mm: 0.4, byRadar: false })
    // Snow radar did see still takes the larger of the two.
    expect(radarChecked(0.4, T0, radar(0, { 0: 3 }), 0.4)).toEqual({ precip_mm: 3, byRadar: true })
    // No snow, or snow nobody could say: radar's dry stands.
    expect(radarChecked(0.4, T0, radar(0), 0)).toEqual({ precip_mm: 0, byRadar: true })
    expect(radarChecked(0.4, T0, radar(0), null)).toEqual({ precip_mm: 0, byRadar: true })
  })

  it('keeps a gap a gap: no median, no reading, whatever radar says', () => {
    expect(radarChecked(null, T0, radar(5), 0)).toEqual({ precip_mm: null, byRadar: false })
  })
})

describe('radarCheckedRecent: the Precip tab reads the radar-checked rain the clock does (#468)', () => {
  /** Central Standard Time: a local stamp is six hours behind its UTC end. */
  const OFFSET = -6 * 3600
  /** Local stamps 2026-11-01T00:00 onward, and each one's UTC end. */
  const local = (i: number) => new Date(Date.UTC(2026, 10, 1, i)).toISOString().slice(0, 16)
  const endMs = (i: number) => Date.UTC(2026, 10, 1, i) - OFFSET * 1000
  const recent = (mm: number[], snowfall_cm = 0) => ({
    hours: mm.map((precip_mm, i) => ({ valid_at_local: local(i), precip_mm, rain_mm: precip_mm, snowfall_cm })),
    utc_offset_seconds: OFFSET,
    time_zone: null,
    from_date: '2026-11-01',
    models: ['ecmwf_ifs025', 'gfs_global', 'icon_global', 'gem_global'],
  })
  /** Radar for local hours 0..`through`, keyed by each hour's UTC end. */
  const radar = (through: number, at: Record<number, number> = {}) =>
    new Map(Array.from({ length: through + 1 }, (_, i) => [endMs(i), at[i] ?? 0] as const))

  it('dries an hour the models wet and radar saw nothing in, keeping the models’ figure', () => {
    // Model rain at local 15:00; radar has every hour through 20:00, all dry.
    const mm = Array.from({ length: 21 }, (_, i) => (i === 15 ? 7.6 : 0))
    const out = radarCheckedRecent(recent(mm), radar(20))
    expect(out.rain_radar).toBe(true)
    expect(out.hours[15]).toEqual({
      valid_at_local: local(15),
      precip_mm: 0,
      rain_mm: 0,
      snowfall_cm: 0,
      model_precip_mm: 7.6,
    })
    // An hour radar agreed with is passed through untouched, with no model figure.
    expect(out.hours[10]).toEqual(recent(mm).hours[10])
  })

  it('keeps an hour the models call snow, as the clock does (#787)', () => {
    const mm = Array.from({ length: 21 }, (_, i) => (i === 15 ? 0.6 : 0))
    const out = radarCheckedRecent(recent(mm, 0.5), radar(20))
    expect(out.hours[15]).toEqual(recent(mm, 0.5).hours[15])
  })

  it('keeps the rain just before a changeover to snow, whose snow the clock’s six hours reach (#787)', () => {
    // Rain at 15:00, snow from 17:00: 15:00's window ends at 17:00, 14:00's at 16:00.
    const mm = Array.from({ length: 21 }, (_, i) => (i === 14 || i === 15 || i >= 17 ? 0.6 : 0))
    const r = recent(mm)
    const hours = r.hours.map((h, i) => (i >= 17 ? { ...h, rain_mm: 0, snowfall_cm: 0.4 } : h))
    const out = radarCheckedRecent({ ...r, hours }, radar(20))
    expect(out.hours[15]).toEqual(hours[15])
    expect(out.hours[14]).toMatchObject({ precip_mm: 0, model_precip_mm: 0.6 })
  })

  it('reads radar at the hour’s UTC end, not its local stamp', () => {
    // Radar rain keyed at local 15:00's true end: the hour is wet and raised to radar's amount.
    const mm = Array.from({ length: 21 }, (_, i) => (i === 15 ? 1 : 0))
    const out = radarCheckedRecent(recent(mm, 0.5), radar(20, { 15: 4 }))
    expect(out.hours[15]).toMatchObject({ precip_mm: 4, model_precip_mm: 1, rain_mm: 1, snowfall_cm: 0.5 })
    // Read at the local stamp as if it were UTC, the same radar would sit six hours off and veto it.
    const wrong = new Map([...radar(26, {})].map(([ms, v]) => [ms, ms === Date.UTC(2026, 10, 1, 15) ? 4 : v]))
    expect(radarCheckedRecent(recent(mm), wrong).hours[15]?.precip_mm).toBe(0)
  })

  it('leaves the newest hours to the models when their window reaches past the radar', () => {
    const mm = Array.from({ length: 21 }, () => 2)
    const out = radarCheckedRecent(recent(mm), radar(18))
    // Hour 16's window ends at 18: checked. Hour 17's reaches 19: the median stands.
    expect(out.hours[16]).toMatchObject({ precip_mm: 0, model_precip_mm: 2 })
    expect(out.hours[17]).toEqual(recent(mm).hours[17])
    expect(out.hours[20]).toEqual(recent(mm).hours[20])
  })

  it('outside the radar grid or after a failed read, changes nothing and names no radar', () => {
    const r = recent([0, 3, 0])
    expect(radarCheckedRecent(r, null)).toEqual({ ...r, rain_radar: false })
  })

  it('names radar only when it decided an hour', () => {
    // Radar stored, but only far from these hours: every window has a hole.
    const far = new Map([[endMs(100), 0]])
    expect(radarCheckedRecent(recent([0, 3, 0]), far).rain_radar).toBe(false)
  })
})

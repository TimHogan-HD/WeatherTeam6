import { describe, it, expect } from 'vitest'
import { SCORE_MODEL_FACTS, fToC, sunWallsFor, type RockType, type SunWall } from '@weatherteam6/types'
import { RAIN_WINDOW } from '../weather/rainMedian.js'
import { RED_WING_ONE_PM, redWing20261019 } from './redWing20261019.fixture.js'
import {
  DAY_FIRST_HOUR,
  DAY_LAST_HOUR,
  DAY_RUN_HOURS,
  DEW_START_C,
  FALLING_RAIN_MM,
  FULL_SOAK_IN,
  HEAT_SCALE_C,
  HEAT_START_C,
  SNOW_FLOOR,
  SNOW_FULL_IN,
  snowFactorA,
  fallingFactorA,
  FALLING_MAX_SCORE,
  condensationMarginA,
  dayRepresentative,
  drynessTrack,
  evaluateCragA,
  evaluateWallA,
  faceTemperatureC,
  FREEZE_FACE_C,
  frictionFactorA,
  iceCanSublimate,
  maxDryingRate,
  heldBackBy,
  rockLevelA,
  scoreA,
  shelterScale,
  sunWarmingC,
  WET_MM,
} from './cragModel.js'
import { CONDENSATION_CLEAR_MARGIN_C, dryingWindowHours, evaluateHourlyConditions, type HourlyConditions, type WeatherHour } from './hourlyConditions.js'
import { DEFAULT_WINDOW_MIN_SCORE } from '../runs/hourlyReadings.js'

describe('SCORE_MODEL_FACTS', () => {
  it('states the rules the model actually runs on', () => {
    expect(fToC(SCORE_MODEL_FACTS.dewStartF)).toBeCloseTo(DEW_START_C, 9)
    expect(SCORE_MODEL_FACTS.condensationClearMarginC).toBe(CONDENSATION_CLEAR_MARGIN_C)
    expect(SCORE_MODEL_FACTS.dayRunHours).toBe(DAY_RUN_HOURS)
    expect(SCORE_MODEL_FACTS.dayFirstHour).toBe(DAY_FIRST_HOUR)
    expect(SCORE_MODEL_FACTS.dayLastHour).toBe(DAY_LAST_HOUR)
    expect(SCORE_MODEL_FACTS.goodHoursMinScore).toBe(DEFAULT_WINDOW_MIN_SCORE)
    expect(SCORE_MODEL_FACTS.tempFadeScaleF).toBeCloseTo((HEAT_SCALE_C * 9) / 5, 9)
    expect(SCORE_MODEL_FACTS.fullSoakIn).toBe(FULL_SOAK_IN)
    expect(SCORE_MODEL_FACTS.fallingRainInPerHour).toBeCloseTo(FALLING_RAIN_MM / 25.4, 2)
    expect(SCORE_MODEL_FACTS.rainLeadHours).toBe(RAIN_WINDOW.after)
    expect(SCORE_MODEL_FACTS.snowFullIn).toBe(SNOW_FULL_IN)
    expect(SCORE_MODEL_FACTS.fallingMaxScore).toBe(FALLING_MAX_SCORE)
    expect(FALLING_MAX_SCORE).toBe(DEFAULT_WINDOW_MIN_SCORE - 1)
  })
})

const HOUR_MS = 3_600_000
const START = Date.parse('2026-10-01T07:00:00Z') // local midnight at UTC-7
const LAT = 36.13
const LON = -115.43

/** A mild, dry, still series; `over` edits individual hours by index. */
function series(n: number, over: (i: number, h: WeatherHour) => Partial<WeatherHour> = () => ({})): WeatherHour[] {
  return Array.from({ length: n }, (_, i) => {
    const lh = i % 24
    const base: WeatherHour = {
      valid_at: new Date(START + i * HOUR_MS).toISOString(),
      air_temp_c: 12 + 4 * Math.cos((2 * Math.PI * (lh - 15)) / 24),
      dewpoint_c: 0,
      wind_kmh: 8,
      cloud_pct: 10,
      shortwave_wm2: lh > 6 && lh < 19 ? 700 * Math.sin((Math.PI * (lh - 6)) / 13) : 0,
      precip_mm: 0,
    }
    return { ...base, ...over(i, base) }
  })
}

const crag = (hours: WeatherHour[], rockType: RockType = 'granite') =>
  evaluateCragA(hours, { rockType, lat: LAT, lon: LON })

describe('frictionFactorA', () => {
  it('is 1 on a cool dry day', () => {
    expect(frictionFactorA(12, 0)).toBeCloseTo(1, 6)
  })

  it('falls with heat, humidity and cold', () => {
    expect(frictionFactorA(30, 0)!).toBeLessThan(0.31)
    expect(frictionFactorA(20, 20)!).toBeLessThan(0.6)
    expect(frictionFactorA(-10, -20)!).toBeLessThan(0.5)
  })

  it('keeps its own 30–60 °F range when the reader has none', () => {
    // 60 °F is 15.56 °C: just under it is full grip, a degree over is not.
    expect(frictionFactorA(15.5, 0)).toBeCloseTo(1, 6)
    expect(frictionFactorA(16.6, 0)!).toBeLessThan(1)
    // 30 °F is -1.11 °C.
    expect(frictionFactorA(-1, -20)).toBeCloseTo(1, 6)
    expect(frictionFactorA(-2.2, -20)!).toBeLessThan(1)
  })

  it('moves the heat and cold edges to the reader’s range', () => {
    const warm = { lowC: -1.11, highC: 26.7 } // 30–80 °F
    expect(frictionFactorA(24, 0, warm)).toBeCloseTo(1, 6)
    expect(frictionFactorA(24, 0)!).toBeLessThan(0.6)
    const cold = { lowC: -17.8, highC: 10 } // 0–50 °F
    expect(frictionFactorA(-10, -20, cold)).toBeCloseTo(1, 6)
    expect(frictionFactorA(15, 0, cold)!).toBeLessThan(1)
  })

  it('withholds rather than defaulting a missing input', () => {
    expect(frictionFactorA(null, 0)).toBeNull()
    expect(frictionFactorA(12, null)).toBeNull()
  })
})

describe('condensationMarginA', () => {
  it('is the median wall’s margin', () => {
    expect(condensationMarginA(11.5, 10, [0])).toBeCloseTo(1.5, 10)
    // Middle walls at +1 and +3 °C over the dew point: the median is 2.
    expect(condensationMarginA(10, 10, [1, 1, 1, 1, 3, 3, 3, 3])).toBeCloseTo(2, 10)
    expect(condensationMarginA(5, 10, [0, -1])).toBeCloseTo(-5.5, 10)
  })

  it('withholds when any wall is missing', () => {
    expect(condensationMarginA(10, 8, [0, null])).toBeNull()
    expect(condensationMarginA(10, 8, [0, NaN])).toBeNull()
    expect(condensationMarginA(10, 8, [])).toBeNull()
  })
})

describe('condensation is published and never scored (owner, 2026-11-27)', () => {
  // Dew point held over the rock mass all day (a constructed case: above the air at night),
  // so every hour the old penalty would have halved now reads condensing.
  const muggy = series(6 * 24, () => ({ dewpoint_c: 13 }))
  const dry = series(6 * 24)
  const night = 4 * 24 + 4
  const afternoon = 4 * 24 + 14

  it('flags the hours below the dew point', () => {
    const out = crag(muggy)
    expect(out[night]!.condensation_margin_c!).toBeLessThan(0)
    expect(out[night]!.friction?.condensing).toBe(true)
    expect(out[afternoon]!.condensation_margin_c!).toBeGreaterThan(0)
    expect(out[afternoon]!.friction?.condensing).toBe(false)
  })

  it('scores a condensing hour exactly as its humidity, heat and cold alone say', () => {
    const out = crag(muggy)
    const h = out[night]!
    expect(h.friction?.condensing).toBe(true)
    const p = h.diagnostics.penalties!
    expect(Object.keys(p).sort()).toEqual(['cold', 'heat', 'humidity', 'raining', 'snow', 'snowing', 'wet_rock'])
    expect(Object.keys(p)).not.toContain('condensation')
  })

  it('moves no grip when only the margin moves', () => {
    // A dew point that puts every hour under the rock and one that keeps every hour clear of it,
    // at a dew point under the humidity penalty's edge both times: the scores must match.
    const lowDew = DEW_START_C - 0.5
    const grey = { air_temp_c: lowDew - 1, shortwave_wm2: 0, cloud_pct: 100 }
    const cold = series(6 * 24, () => ({ ...grey, dewpoint_c: lowDew }))
    const clear = series(6 * 24, () => ({ ...grey, dewpoint_c: -20 }))
    const a = crag(cold)
    const b = crag(clear)
    expect(a[afternoon]!.friction?.condensing).toBe(true)
    expect(b[afternoon]!.friction?.condensing).toBe(false)
    expect(a.map((h) => h.diagnostics.friction_factor)).toEqual(b.map((h) => h.diagnostics.friction_factor))
    expect(a[afternoon]!.diagnostics.friction_factor).not.toBeNull()
    expect(crag(dry)[afternoon]!.score).not.toBeNull()
  })
})

describe('the published condensation margin', () => {
  it('adds the sun and nothing else: a warming morning does not chill the rock below its mass (#534)', () => {
    // Overcast, no sun at all, air swinging 16 °C a day. The lagged surface trails the air
    // all morning, so `T_surface − air` would put the rock below its own mass.
    const grey = series(6 * 24, (i) => {
      const lh = i % 24
      return { air_temp_c: 12 + 8 * Math.cos((2 * Math.PI * (lh - 15)) / 24), shortwave_wm2: 0, cloud_pct: 100, dewpoint_c: 3 }
    })
    const out = crag(grey)
    const morning = 4 * 24 + 10
    const h = out[morning]!
    expect(h.t_surface_c!).toBeLessThan(grey[morning]!.air_temp_c! - 0.5)
    for (const x of out.slice(4 * 24)) {
      expect(x.condensation_margin_c!).toBeCloseTo(x.diagnostics.t_mass_c! - 3, 10)
    }
  })

  it('never reads a wall below its mass: the gain only lifts it, sunny or not (#534)', () => {
    const out = crag(series(6 * 24, () => ({ dewpoint_c: 8 })))
    for (const x of out.slice(4 * 24)) {
      expect(x.condensation_margin_c!).toBeGreaterThanOrEqual(x.diagnostics.t_mass_c! - 8 - 1e-9)
    }
    // The published gain is the median wall's, the one the margin read, not the horizontal one.
    for (const x of out.slice(4 * 24)) {
      expect(x.condensation_margin_c!).toBeCloseTo(x.diagnostics.t_mass_c! + x.diagnostics.solar_gain_c! - 8, 10)
    }
    // And the sun still lifts it: early afternoon is clear of the mass alone.
    const afternoon = out[4 * 24 + 14]!
    expect(afternoon.condensation_margin_c!).toBeGreaterThan(afternoon.diagnostics.t_mass_c! - 8 + 1)
  })

  it('publishes the shaded wall’s margin as T_mass − dew, with no sun on a sunny afternoon (#713)', () => {
    const out = crag(series(6 * 24, () => ({ dewpoint_c: 8 })))
    for (const x of out.slice(4 * 24)) {
      expect(x.shade_margin_c!).toBeCloseTo(x.diagnostics.t_mass_c! - 8, 10)
    }
    // The sun lifts the median wall's margin and leaves the shaded one where it was.
    const afternoon = out[4 * 24 + 14]!
    expect(afternoon.condensation_margin_c! - afternoon.shade_margin_c!).toBeGreaterThan(1)
    // Too little history for T_mass: no margin, never 0.
    expect(out[0]!.diagnostics.t_mass_c).toBeNull()
    expect(out[0]!.shade_margin_c).toBeNull()
  })

  it('publishes Wall A’s margin as T_mass + that wall’s lagged gain − dew', () => {
    const hours = series(6 * 24, () => ({ dewpoint_c: 8 }))
    const out = evaluateWallA(hours, { rockType: 'granite', wall: { lat: LAT, lon: LON, aspectDeg: 90, cliffAngleDeg: 0 } })
    for (const x of out.slice(4 * 24)) {
      expect(x.condensation_margin_c!).toBeCloseTo(x.diagnostics.t_mass_c! + x.diagnostics.solar_gain_c! - 8, 10)
    }
  })
})

describe('scoreA', () => {
  it('is 100 × dryness × friction, with no exponent on either (#536)', () => {
    expect(scoreA(1, 0.5)).toBe(50)
    // Half the drying window done is dryness 0.25: the score keeps the ramp's curve.
    // Under the old dryness^0.55 this was 47.
    expect(scoreA(0.25, 1)).toBe(25)
    expect(scoreA(0.25, 0.5)).toBe(13)
    expect(scoreA(null, 1)).toBeNull()
    expect(scoreA(1, null)).toBeNull()
  })
})

describe('shelterScale', () => {
  it('only shelters a wall overhanging by 5° or more, and never below 10%', () => {
    expect(shelterScale(0)).toBe(1)
    expect(shelterScale(30)).toBe(1)
    expect(shelterScale(-4)).toBe(1)
    expect(shelterScale(-15)).toBeCloseTo(0.5)
    expect(shelterScale(-60)).toBe(0.1)
  })
})

describe('rockLevelA', () => {
  it('is dry only at full dryness and wet below the rock type’s MIN share', () => {
    expect(rockLevelA(1, 'granite')).toBe('dry')
    expect(rockLevelA(0.5, 'granite')).toBe('drying')
    expect(rockLevelA(0, 'granite')).toBe('wet')
    expect(rockLevelA(null, 'granite')).toBeNull()
  })
})

describe('evaluateCragA — the drying clock', () => {
  it('treats the start of the series as soaked and dries from there', () => {
    const out = crag(series(96))
    expect(out[0]!.diagnostics.wetness_factor).toBe(0)
    expect(out[95]!.diagnostics.wetness_factor).toBe(1)
    expect(out[95]!.rock?.level).toBe('dry')
  })

  it('sets the clock back by the rain’s size: drizzle dents, more rain dents further', () => {
    const at = (mm: number) => crag(series(144, (i) => (i === 130 ? { precip_mm: mm } : {})))[130]!
    // v2 kept drying through drizzle; it must still cost something.
    expect(at(0.1).diagnostics.wetness_factor!).toBeLessThan(1)
    expect(at(0.1).diagnostics.wetness_factor!).toBeGreaterThan(0.5)
    expect(at(0.3).diagnostics.wetness_factor!).toBeLessThan(at(0.1).diagnostics.wetness_factor!)
    // Just under the falling-rain line is still a dent, not a zero.
    expect(at(FALLING_RAIN_MM - 0.01).diagnostics.wetness_factor!).toBeGreaterThan(0)
  })

  it('reads rain still falling at FALLING_RAIN_MM as wet, however small the storm', () => {
    const out = crag(series(144, (i) => (i === 130 ? { precip_mm: FALLING_RAIN_MM } : {})))
    expect(out[129]!.diagnostics.wetness_factor).toBe(1)
    expect(out[130]!.diagnostics.wetness_factor).toBe(0)
    expect(out[130]!.score).toBe(0)
    // Once it stops, the small storm's dent is all that is left.
    expect(out[131]!.diagnostics.wetness_factor!).toBeGreaterThan(0.5)
  })

  it('reads rock that breaks when wet as Wet and 0 under any rain, and other rock as Drying', () => {
    // Six hours of 0.4 mm/h drizzle, just under the falling-rain line.
    const drizzle = series(144, (i) => (i >= 124 && i < 130 ? { precip_mm: FALLING_RAIN_MM - 0.1 } : {}))
    const arenite = crag(drizzle, 'sandstone_quartz_arenite')
    const granite = crag(drizzle, 'granite')
    for (let i = 124; i < 130; i++) {
      expect(arenite[i]!.rock?.level).toBe('wet')
      // Owner, 2026-12-12: never Wet and climbable at once (Sandstone read 62 and Wet).
      expect(arenite[i]!.score).toBe(0)
      expect(arenite[i]!.diagnostics.penalties?.wet_rock).toBe(0)
    }
    // Once it stops the clock's own dent stands, not a zero.
    expect(arenite[130]!.rock?.level).toBe('drying')
    expect(arenite[130]!.score!).toBeGreaterThan(0)
    // Rock that does not break when wet keeps its drizzle score.
    expect(granite[127]!.rock?.level).toBe('drying')
    expect(granite[127]!.score!).toBeGreaterThan(0)
  })

  it('zeroes fragile rock only from WET_MM of rain up', () => {
    const at = (mm: number) =>
      crag(series(144, (i) => (i === 127 ? { precip_mm: mm } : {})), 'sandstone_quartz_arenite')[127]!
    expect(at(WET_MM).score).toBe(0)
    expect(at(WET_MM - 0.01).score!).toBeGreaterThan(0)
  })

  it('reaches zero only on a full soak', () => {
    // Fragile rock dries one hour per hour, so the hour after the rain shows the dent itself.
    const after = (mm: number) =>
      crag(series(144, (i) => (i >= 126 && i < 130 ? { precip_mm: mm } : {})), 'sandstone_quartz_arenite')[130]!
    // 0.4" over four hours needs the whole 48-hour window: one hour on, (1/48)².
    expect(after(2.54).diagnostics.wetness_factor!).toBeLessThan(0.001)
    // Four hours of mist needs a fraction of it.
    expect(after(0.1).diagnostics.wetness_factor!).toBeGreaterThan(0.5)
  })

  it('a small shower after a big storm does not erase the big soak', () => {
    // 20 mm over the first night, then a 0.2 mm shower two days later.
    const big = (i: number) => (i >= 24 && i < 28 ? { precip_mm: 5 } : i === 72 ? { precip_mm: 0.2 } : {})
    const withShower = crag(series(120, (i) => big(i)), 'sandstone_eolian')
    const bigOnly = crag(series(120, (i) => (i >= 24 && i < 28 ? { precip_mm: 5 } : {})), 'sandstone_eolian')
    // The shower can only make it wetter, never drier than the big storm alone.
    for (let i = 72; i < 120; i++) {
      expect(withShower[i]!.diagnostics.wetness_factor!).toBeLessThanOrEqual(bigOnly[i]!.diagnostics.wetness_factor!)
    }
  })

  // Arenite breaks when wet, so it dries exactly one hour per hour and the sums below are exact.
  const soak = (i: number) => (i >= 100 && i < 104 ? { precip_mm: 5 } : {})
  const dry = (out: HourlyConditions[], i: number) => out[i]!.diagnostics.wetness_factor!

  it('adds a trace after a soak to what is left, and keeps the drying already done (2026-11-09)', () => {
    // 20 mm, seventeen dry hours, then 0.3 mm in the eighteenth.
    const out = crag(series(160, (i) => (i === 121 ? { precip_mm: 0.3 } : soak(i))), 'sandstone_quartz_arenite')
    // 17 of 48 hours done: (17/48)².
    expect(dry(out, 120)).toBeCloseTo(0.1254, 3)
    // 31 h left is 4.24 mm of the 10.16 mm full soak; 4.54 mm needs 32.1 h: (15.9/48)².
    // The storm total (20.3 mm) restarted the whole window here and read 0.
    expect(dry(out, 121)).toBeCloseTo(0.11, 2)
  })

  it('has no step in how long after a soak the next rain falls', () => {
    // The same 0.3 mm, one to sixty hours after the soak: the reading in its hour.
    const atTrace = Array.from({ length: 60 }, (_, k) => {
      const at = 104 + k
      return dry(crag(series(170, (i) => (i === at ? { precip_mm: 0.3 } : soak(i))), 'sandstone_quartz_arenite'), at)
    })
    for (let k = 1; k < atTrace.length; k++) {
      expect(atTrace[k]!).toBeGreaterThanOrEqual(atTrace[k - 1]!)
      // An hour's drying is at most 2/48 of the squared ramp; a 24-hour storm rule jumped 0.2 here.
      expect(atTrace[k]! - atTrace[k - 1]!).toBeLessThan(0.05)
    }
    // Once the soak has dried, the trace costs what it costs on dry rock.
    const alone = dry(crag(series(170, (i) => (i === 163 ? { precip_mm: 0.3 } : {})), 'sandstone_quartz_arenite'), 163)
    expect(atTrace[59]!).toBeCloseTo(alone, 9)
  })

  it('adds rain more than a day after a soak, even when it is the smaller of the two', () => {
    // 20 mm on a 96-hour rock, then 0.4 mm thirty hours on: less than what is left, and still more water.
    const both = crag(series(260, (i) => (i === 134 ? { precip_mm: 0.4 } : soak(i))), 'sandstone_eolian')
    const soakOnly = crag(series(260, soak), 'sandstone_eolian')
    expect(dry(soakOnly, 133)).toBe(dry(both, 133))
    // The wet hour itself earns no drying, which alone puts it one hour behind. The added
    // water is 2.7 h more (66 h left is 4.8 mm; 5.2 mm needs 68.7 h), so it runs over two behind.
    for (let i = 136; i < 190; i++) expect(dry(both, i)).toBeLessThan(dry(soakOnly, i - 2))
    // It dries later, not never.
    expect(dry(both, 259)).toBe(1)
  })

  it('withholds an hour of unknown rain and every hour after it until a full window has dried', () => {
    const out = crag(series(192, (i) => (i === 120 ? { precip_mm: null } : {})))
    expect(out[119]!.score).not.toBeNull()
    expect(out[120]!.score).toBeNull()
    expect(out[121]!.score).toBeNull()
    expect(out[191]!.score).not.toBeNull()
  })

  it('scores friction against the range it is handed', () => {
    // A hot, dry series: 30 °C (86 °F) afternoons.
    // Hour 111 is 15:00 on day 5, once the rock mass has the history it needs.
    const hot = series(120, (_, h) => ({ air_temp_c: (h.air_temp_c ?? 0) + 18 }))
    const own = crag(hot)
    const warmLover = evaluateCragA(hot, { rockType: 'granite', lat: LAT, lon: LON, range: { lowC: -1.11, highC: 29.4 } })
    expect(own[111]!.diagnostics.friction_factor).not.toBeNull()
    expect(warmLover[111]!.diagnostics.friction_factor!).toBeGreaterThan(own[111]!.diagnostics.friction_factor!)
    expect(warmLover[111]!.score!).toBeGreaterThan(own[111]!.score!)
  })

  it('never dries fragile rock faster than the clock on the wall (F17)', () => {
    // Half an inch over the first night, then sunny, dry days.
    const wet = (i: number) => (i >= 24 && i < 29 ? { precip_mm: 2.54 } : {})
    // Both have a 48-hour window; only the arenite breaks when wet.
    const arenite = crag(series(120, wet), 'sandstone_quartz_arenite')
    const arkose = crag(series(120, wet), 'sandstone_arkose')
    // 24 elapsed hours of a 48-hour window can leave the rock no drier than (24/48)².
    expect(arenite[28 + 24]!.diagnostics.wetness_factor!).toBeLessThanOrEqual(0.25)
    // The weather's speed-up still applies to a rock that only softens.
    expect(arkose[28 + 24]!.diagnostics.wetness_factor!).toBeGreaterThan(0.25)
    const eolian = crag(series(120, wet), 'sandstone_eolian')
    expect(eolian[28 + 48]!.diagnostics.wetness_factor!).toBeLessThanOrEqual(0.25)
  })

  it('reads any rock dry once its full window of real time has passed, however damp and still (2026-11-02)', () => {
    // A full soak, then cold, overcast, still, near-saturated days that would barely dry anything.
    const gloom = series(160, (i) =>
      i >= 24 && i < 29
        ? { precip_mm: 5 }
        : i >= 29
          ? { air_temp_c: 4, dewpoint_c: 3.5, wind_kmh: 0, cloud_pct: 100, shortwave_wm2: 0 }
          : {},
    )
    for (const rock of ['granite', 'sandstone_quartz_arenite', 'unknown'] as const) {
      const max = dryingWindowHours(rock, 0).maxHours
      const out = crag(gloom, rock)
      expect(out[28 + max - 1]!.diagnostics.wetness_factor!).toBeLessThan(1)
      expect(out[28 + max]!.diagnostics.wetness_factor).toBe(1)
    }
  })

})

describe('snow (owner, 2026-12-09)', () => {
  const fullM = (SNOW_FULL_IN * 2.54) / 100

  it('takes nothing without snow, and unknown depth is no snow', () => {
    expect(snowFactorA(0)).toBe(1)
    expect(snowFactorA(null)).toBe(1)
    expect(snowFactorA(undefined)).toBe(1)
    expect(snowFactorA(Number.NaN)).toBe(1)
  })

  it('falls without a step from 1 to the floor at full depth, and never below it', () => {
    let previous = 1
    for (let k = 1; k <= 150; k++) {
      const f = snowFactorA((fullM * k) / 100)
      expect(previous - f).toBeLessThan(0.01)
      expect(f).toBeLessThanOrEqual(previous)
      previous = f
    }
    expect(snowFactorA(fullM)).toBeCloseTo(SNOW_FLOOR, 9)
    expect(snowFactorA(fullM * 5)).toBeCloseTo(SNOW_FLOOR, 9)
  })

  it('takes points off a dry crag while snow lies, names it, and leaves the rock dry', () => {
    // Dry for three days, with a model snowpack of half the full depth from hour 72.
    const hours = series(120, (i) => (i >= 72 ? { snow_depth_m: fullM / 2 } : {}))
    const out = crag(hours)
    const bare = crag(series(120))
    const at = 100
    expect(bare[at]!.score).not.toBeNull()
    expect(out[at]!.score).toBe(Math.round(bare[at]!.score! * snowFactorA(fullM / 2)))
    expect(out[at]!.score!).toBeGreaterThan(0)
    expect(out[at]!.diagnostics.wetness_factor).toBe(bare[at]!.diagnostics.wetness_factor)
    expect(out[at]!.rock?.level).toBe(bare[at]!.rock?.level)
    expect(heldBackBy(out[at]!.diagnostics.penalties)).toContain('snow')
    expect(heldBackBy(bare[at]!.diagnostics.penalties) ?? []).not.toContain('snow')
  })

  // Barn Bluff, 2026-12-16: 71 and Good under "Snowing now" at 28 °F, with dry rock and no depth yet.
  it('caps an hour with snow falling one under Good, names it, and leaves the rock dry (2026-12-16)', () => {
    const at = 100
    const bare = crag(series(120))
    expect(bare[at]!.score!).toBeGreaterThan(FALLING_MAX_SCORE)
    const out = crag(series(120, (i) => (i === at ? { falling: 'snow' } : {})))
    expect(out[at]!.score).toBe(FALLING_MAX_SCORE)
    expect(heldBackBy(out[at]!.diagnostics.penalties)![0]).toBe('snowing')
    expect(out[at]!.rock?.level).toBe(bare[at]!.rock?.level)
    // Only the falling hour: the next one scores as before.
    expect(out[at + 1]!.score).toBe(bare[at + 1]!.score)
    expect(heldBackBy(bare[at]!.diagnostics.penalties) ?? []).not.toContain('snowing')
  })

  // Light rain on dry rock read 81 under "Raining now" (2026-12-16): under the line that zeroes the hour.
  it('caps an hour with light rain falling one under Good and names it raining, not snowing', () => {
    const at = 100
    const bare = crag(series(120))
    expect(bare[at]!.score!).toBeGreaterThan(FALLING_MAX_SCORE)
    const out = crag(series(120, (i) => (i === at ? { precip_mm: 0.2, falling: 'rain' } : {})))
    expect(out[at]!.score!).toBeGreaterThan(0)
    expect(out[at]!.score!).toBeLessThanOrEqual(FALLING_MAX_SCORE)
    const limits = heldBackBy(out[at]!.diagnostics.penalties)!
    expect(limits).toContain('raining')
    expect(limits).not.toContain('snowing')
  })

  it('leaves an hour already under the cap alone, and never zeroes it', () => {
    for (const kind of ['rain', 'snow'] as const) {
      expect(fallingFactorA(kind, 40)).toBe(1)
      expect(fallingFactorA(kind, 59.4)).toBe(1)
      expect(Math.round(59.6 * fallingFactorA(kind, 59.6))).toBe(FALLING_MAX_SCORE)
      expect(Math.round(100 * fallingFactorA(kind, 100))).toBe(FALLING_MAX_SCORE)
      expect(fallingFactorA(kind, null)).toBe(1)
    }
    expect(fallingFactorA(null, 100)).toBe(1)
    expect(fallingFactorA(undefined, 100)).toBe(1)
  })

  it('no longer stores sub-freezing precipitation to melt back onto the rock at the thaw', () => {
    // A wet hour at -3 °C, a day below freezing, then a sunny thaw. The melt
    // model wetted the rock again at the thaw; now nothing does, so once the
    // storm hour is past the rock only dries.
    const hours = series(144, (i, h) =>
      i === 48 ? { precip_mm: 3, air_temp_c: -3 } : i > 48 && i < 72 ? { air_temp_c: -3 } : i >= 72 ? { air_temp_c: h.air_temp_c! + 5 } : {},
    )
    const out = crag(hours)
    for (let i = 50; i < 144; i++) {
      const was = out[i - 1]!.diagnostics.wetness_factor
      const now = out[i]!.diagnostics.wetness_factor
      if (was === null || now === null) continue
      expect(now).toBeGreaterThanOrEqual(was)
    }
  })
})

describe('evaluateCragA — rock in sun and in shade', () => {
  const day4 = (localHour: number) => 4 * 24 + localHour

  it('splits the sunny side from the shaded one on a clear afternoon', () => {
    const pair = crag(series(6 * 24))[day4(15)]!.rock_sun_shade!
    expect(pair.sun_c - pair.shade_c).toBeGreaterThan(5)
  })

  it('reads every face alike at night', () => {
    const pair = crag(series(6 * 24))[day4(2)]!.rock_sun_shade!
    expect(pair.sun_c - pair.shade_c).toBeLessThan(0.5)
  })

  it('withholds the pair when the sun was not measured, rather than reading a sunless afternoon', () => {
    const hours = series(6 * 24, (i) => (i === day4(15) ? { shortwave_wm2: null } : {}))
    expect(crag(hours)[day4(15)]!.rock_sun_shade).toBeNull()
  })
})

describe('evaluateWallA', () => {
  const wall = (cliffAngleDeg: number) => ({ lat: LAT, lon: LON, aspectDeg: 180, cliffAngleDeg })

  it('keeps an overhang dry through drizzle an open wall gets wet in', () => {
    const hours = series(96, (i) => (i === 80 ? { precip_mm: 0.3 } : {}))
    const open = evaluateWallA(hours, { rockType: 'granite', wall: wall(0) })
    const roof = evaluateWallA(hours, { rockType: 'granite', wall: wall(-30) })
    expect(open[80]!.diagnostics.wetness_factor!).toBeLessThan(1)
    expect(roof[80]!.diagnostics.wetness_factor).toBe(1)
  })

  it('scores the wall it is handed, not the crag', () => {
    // A north wall in the same weather dries on its own clock, not the eight-wall median.
    // Granite, rained on at 10am: rock that breaks when wet dries at elapsed time on every
    // wall alike, and so does any rock overnight, when no wall dries faster than that.
    const hours = series(144, (i) => (i === 106 ? { precip_mm: 5 } : {}))
    const north = evaluateWallA(hours, { rockType: 'granite', wall: { ...wall(0), aspectDeg: 0 } })
    const whole = crag(hours, 'granite')
    expect(north.slice(106).map((h) => h.diagnostics.wetness_factor)).not.toEqual(
      whole.slice(106).map((h) => h.diagnostics.wetness_factor),
    )
  })
})

describe('evaluateWallA — sun on the wall', () => {
  const south = { lat: LAT, lon: LON, aspectDeg: 180, cliffAngleDeg: 0 }
  const day4 = (localHour: number) => 4 * 24 + localHour
  const heatOf = (h: HourlyConditions) => h.diagnostics.penalties!.heat
  const coldOf = (h: HourlyConditions) => h.diagnostics.penalties!.cold
  const warm = series(6 * 24, (_, h) => ({ air_temp_c: h.air_temp_c! + 10 }))

  it('charges a sunlit wall heat the same wall under trees does not pay', () => {
    const lit = evaluateWallA(warm, { rockType: 'granite', wall: south })[day4(13)]!
    const trees = evaluateWallA(warm, { rockType: 'granite', wall: south, treeShaded: true })[day4(13)]!
    expect(heatOf(lit)).toBeLessThan(heatOf(trees) - 0.1)
    // Under trees the wall reads air temperature, exactly as Crag A does.
    const air = warm[day4(13)]!.air_temp_c!
    expect(heatOf(trees)).toBeCloseTo(Math.exp(-Math.max(0, air - HEAT_START_C) / HEAT_SCALE_C), 10)
    expect(lit.score!).toBeLessThan(trees.score!)
  })

  it('warms a cold wall, so a sunny face beats a shaded one in winter air', () => {
    const cold = series(6 * 24, (_, h) => ({ air_temp_c: h.air_temp_c! - 24, dewpoint_c: -20 }))
    const lit = evaluateWallA(cold, { rockType: 'granite', wall: south })[day4(13)]!
    const trees = evaluateWallA(cold, { rockType: 'granite', wall: south, treeShaded: true })[day4(13)]!
    expect(coldOf(lit)).toBeGreaterThan(coldOf(trees) + 0.1)
    expect(lit.score!).toBeGreaterThan(trees.score!)
  })

  it('fades after sunset, and reads none on a face the sun is behind', () => {
    // The lag carries a little of the afternoon into the night, as T_surface's does.
    expect(sunWarmingC(warm, south)[day4(2)]!).toBeLessThan(0.5)
    const north = sunWarmingC(warm, { ...south, aspectDeg: 0 })
    expect(north[day4(13)]).toBe(0)
  })

  it('takes no warming where the skyline hides the sun', () => {
    const walled: SunWall = { name: 'Pit', aspect_deg: 180, height_m: 10, foot: { lat: LAT, lon: LON }, horizon_deg: Array.from({ length: 360 }, () => 89) }
    expect(sunWarmingC(warm, south, walled).every((c) => c === 0)).toBe(true)
  })

  it('warms little under cloud: the cloud is already in the shortwave', () => {
    const overcast = warm.map((h) => ({ ...h, shortwave_wm2: h.shortwave_wm2! * 0.15, cloud_pct: 100 }))
    const clear = sunWarmingC(warm, south)[day4(13)]!
    expect(clear).toBeGreaterThan(5)
    expect(sunWarmingC(overcast, south)[day4(13)]!).toBeLessThan(clear * 0.15)
  })

  it('withholds an hour whose sun was not measured, under trees too', () => {
    const gap = warm.map((h, i) => (i === day4(13) ? { ...h, shortwave_wm2: null } : h))
    expect(sunWarmingC(gap, south)[day4(13)]).toBeNull()
    expect(sunWarmingC(gap, south, null, true)[day4(13)]).toBe(0)
    expect(evaluateWallA(gap, { rockType: 'granite', wall: south })[day4(13)]!.score).toBeNull()
    // Trees take the heat term's sun away, but condensation still reads the wall's modelled sun.
    expect(evaluateWallA(gap, { rockType: 'granite', wall: south, treeShaded: true })[day4(13)]!.score).toBeNull()
  })

  // `redWing20261019.fixture.ts` says where the day comes from. Winter Wall's skyline is the real lidar one.
  it('Red Wing, 2026-10-19: Winter Wall in sun is too hot, the shaded side is good', () => {
    const walls = sunWallsFor('red-wing')!.walls
    const winter = walls.find((w) => w.name === 'Winter Wall')!
    const roof = walls.find((w) => w.name === 'Large Roof Area')!
    const { lat, lon } = winter.foot
    const hours = redWing20261019(lat, lon)
    const orient = (w: SunWall) => ({ lat: w.foot.lat, lon: w.foot.lon, aspectDeg: w.aspect_deg, cliffAngleDeg: 0 })
    const onePm = RED_WING_ONE_PM
    const winterWall = evaluateWallA(hours, { rockType: 'carbonate_cherty', wall: orient(winter), skyline: winter })[onePm]!
    const shaded = evaluateWallA(hours, { rockType: 'carbonate_cherty', wall: orient(roof), skyline: roof, treeShaded: true })[onePm]!
    const cragA = evaluateCragA(hours, { rockType: 'carbonate_cherty', lat, lon })[onePm]!
    expect(cragA.score).toBeGreaterThanOrEqual(90)
    expect(shaded.score).toBeGreaterThanOrEqual(90)
    expect(winterWall.score!).toBeLessThan(40)
  })
})

describe('dayRepresentative', () => {
  const OFFSET = -7 * 3600
  const at = (lh: number, score: number | null): HourlyConditions =>
    ({ valid_at: new Date(START + lh * HOUR_MS).toISOString(), score }) as HourlyConditions

  it('is the worst hour of the best three-hour run between 8 am and 6 pm', () => {
    const hours = [at(6, 100), at(7, 100), at(8, 90), at(9, 40), at(10, 70), at(11, 80), at(12, 75), at(13, 30)]
    expect(dayRepresentative(hours, OFFSET)?.score).toBe(70)
  })

  it('does not let one mild morning hour carry the day', () => {
    const hours = [at(8, 95), at(9, 30), at(10, 20), at(11, 20)]
    expect(dayRepresentative(hours, OFFSET)?.score).toBe(20)
  })

  it('skips a run containing an unscored hour, and is null when none qualifies', () => {
    expect(dayRepresentative([at(8, 90), at(9, null), at(10, 90)], OFFSET)).toBeNull()
    expect(dayRepresentative([at(8, 90), at(10, 90), at(11, 90)], OFFSET)).toBeNull()
  })

  // #401: a perfect morning scored 100 for someone who only climbs after noon.
  it("reads the day from the reader's climbing hours, both ends included", () => {
    const hours = [at(8, 100), at(9, 100), at(10, 100), at(11, 40), at(12, 50), at(13, 60), at(14, 55)]
    expect(dayRepresentative(hours, OFFSET)?.score).toBe(100)
    expect(dayRepresentative(hours, OFFSET, { first: 12, last: 14 })?.score).toBe(50)
    // The last hour counts: 12-14 holds exactly one run, 12-13 none.
    expect(dayRepresentative(hours, OFFSET, { first: 12, last: 13 })).toBeNull()
  })
})

describe('heldBackBy', () => {
  const clear = { wet_rock: 1, raining: 1, snowing: 1, snow: 1, heat: 1, humidity: 1, cold: 1 }

  it('names the penalties most limiting first', () => {
    expect(heldBackBy({ ...clear, humidity: 0.8, heat: 0.6 })).toEqual(['heat', 'humidity'])
  })

  it('names a penalty only when it alone would take a point off a perfect score', () => {
    expect(heldBackBy({ ...clear, cold: 0.996 })).toEqual([])
    expect(heldBackBy({ ...clear, cold: 0.994 })).toEqual(['cold'])
  })

  it('names the largest of several small penalties that together cost a point', () => {
    const small = { wet_rock: 0.997, raining: 1, snowing: 1, snow: 1, heat: 0.996, humidity: 0.998, cold: 0.999 }
    expect(heldBackBy(small)).toEqual(['heat'])
  })

  it('names both of two penalties at zero, rock first', () => {
    expect(heldBackBy({ ...clear, heat: 0, wet_rock: 0 })).toEqual(['wet_rock', 'heat'])
  })

  it('is null when the score was not computed', () => {
    expect(heldBackBy(null)).toBeNull()
  })

  it('reads penalties that multiply back to the score on every scored hour', () => {
    // Hot and humid throughout, with a shower once the rock has dried.
    const hours = crag(
      series(144, (i, h) => ({ air_temp_c: h.air_temp_c! + 18, dewpoint_c: 17, ...(i === 130 ? { precip_mm: 1 } : {}) })),
    )
    const named = new Set<string>()
    for (const h of hours) {
      const p = h.diagnostics.penalties
      if (h.score === null) {
        expect(p).toBeNull()
        continue
      }
      expect(p).not.toBeNull()
      const product = p!.wet_rock * p!.raining * p!.snowing * p!.snow * p!.heat * p!.humidity * p!.cold
      expect(Math.round(100 * product)).toBe(h.score)
      expect(heldBackBy(p)!.length > 0).toBe(h.score < 100)
      for (const l of heldBackBy(p) ?? []) named.add(l)
    }
    expect(named).toContain('wet_rock')
    expect(named).toContain('heat')
    expect(named).toContain('humidity')
  })
})

describe('the freeze lock (owner, 2026-12-12)', () => {
  /** Rain for the first four hours, then a still night in `air` and `dew`, no sun. */
  const coldNight = (air: number, dew: number, n = 60) =>
    series(n, (i) => ({ air_temp_c: air, dewpoint_c: dew, shortwave_wm2: 0, cloud_pct: 100, precip_mm: i < 4 ? 3 : 0 }))
  const track = (hours: WeatherHour[], rockType: RockType, face?: (number | null)[]) => {
    const ev = evaluateHourlyConditions(hours, { rockType, cliffAngleDeg: 0, wall: null })
    return drynessTrack(hours, ev, dryingWindowHours(rockType, 0).maxHours, WET_MM, maxDryingRate(rockType), face)
  }
  const at = (xs: (number | null)[], i: number) => xs[i] ?? NaN

  it('dries ice at the weather’s own rate, without the one-hour floor', () => {
    const hours = coldNight(-4, -20)
    const floor = track(hours, 'carbonate_cherty')
    const ice = track(hours, 'carbonate_cherty', faceTemperatureC(hours, hours.map(() => 0)))
    // The floor dries 0.4" on cherty carbonate in its 24-hour window, however cold.
    expect(at(floor, 30)).toBe(1)
    // Ice still sublimates into dry air, but slower than one hour an hour.
    expect(at(ice, 30)).toBeLessThan(at(floor, 30))
    expect(at(ice, 50)).toBeGreaterThan(at(ice, 10))
  })

  it('credits nothing at ice saturation, or for a face it cannot read', () => {
    // Dew point -4.5 °C over a -5 °C face: the air holds more than 95% of what ice would.
    expect(iceCanSublimate(-4.5, -5)).toBe(false)
    expect(iceCanSublimate(-20, -5)).toBe(true)
    expect(iceCanSublimate(null, -5)).toBe(false)
    expect(iceCanSublimate(-20, null)).toBe(false)
    const humid = coldNight(-5, -4.5)
    const locked = track(humid, 'carbonate_cherty', faceTemperatureC(humid, humid.map(() => 0)))
    expect(at(locked, 50)).toBe(at(locked, 5))
    const unknown = track(coldNight(-4, -20), 'carbonate_cherty', coldNight(-4, -20).map(() => null))
    expect(at(unknown, 50)).toBe(at(unknown, 5))
  })

  it('freezes at FREEZE_FACE_C and not a tenth above it', () => {
    // Dew point -0.2 °C: saturated against ice at 0 °C, so a frozen face is locked.
    const hours = coldNight(-0.1, -0.2)
    const face = (c: number) => track(hours, 'carbonate_cherty', hours.map(() => c))
    expect(at(face(FREEZE_FACE_C), 40)).toBe(at(face(FREEZE_FACE_C), 5))
    // A tenth above, the floor is back: dry within the window.
    expect(at(face(FREEZE_FACE_C + 0.1), 30)).toBe(1)
  })

  it('holds sandstone’s water while frozen, so its full wait runs after the thaw', () => {
    const hours = series(140, (i) => ({ precip_mm: i < 4 ? 3 : 0, dewpoint_c: i < 40 ? -1 : 0 }))
    // Frozen and saturated for 36 hours after the rain, then above freezing.
    const face = hours.map((h, i) => (i >= 4 && i < 40 ? -1.2 : h.air_temp_c))
    const locked = track(hours, 'sandstone_quartz_arenite', face)
    const open = track(hours, 'sandstone_quartz_arenite')
    expect(at(locked, 39)).toBe(at(locked, 4))
    // Arenite dries exactly an hour an hour above freezing, so the lock is a 36-hour delay.
    for (const i of [45, 60, 80, 100]) expect(at(locked, i + 36)).toBeCloseTo(at(open, i), 9)
    expect(at(locked, 80)).toBeLessThan(1)
  })

  it('never freezes the assumed first-hour soak: a dry cold week reads dry within the window', () => {
    // No rain at all, a saturated frozen face: only the walk's assumed soak (#176) is wet.
    const hours = series(60, () => ({ air_temp_c: -5, dewpoint_c: -5, shortwave_wm2: 0, cloud_pct: 100, precip_mm: 0 }))
    const frozen = track(hours, 'carbonate_cherty', hours.map(() => -5))
    const open = track(hours, 'carbonate_cherty')
    expect(at(frozen, 30)).toBe(1)
    expect(frozen).toEqual(open)
  })

  it('freezes a trace on the assumed soak as a trace, not the soak (#787)', () => {
    // A 0.06 mm hour twenty hours in, then a still, saturated freeze: no sublimation at all.
    const hours = series(240, (i) => ({ air_temp_c: -8, dewpoint_c: -8, shortwave_wm2: 0, cloud_pct: 100, precip_mm: i === 20 ? 0.06 : 0 }))
    const face = hours.map(() => -8)
    const trace = track(hours, 'sandstone_soft', face)
    const maxHours = dryingWindowHours('sandstone_soft', 0).maxHours
    // The trace alone needs maxHours × √(0.06 mm / full soak); frozen, that much stays.
    const traceNeed = maxHours * Math.sqrt(0.06 / (FULL_SOAK_IN * 25.4))
    const traceDry = Math.pow((maxHours - traceNeed) / maxHours, 2)
    for (const i of [130, 180, 239]) {
      expect(at(trace, i)).toBeCloseTo(traceDry, 6)
      expect(rockLevelA(at(trace, i), 'sandstone_soft')).not.toBe('wet')
    }
  })

  it('a real soak leaves none of the assumed soak to dry on the floor (#787)', () => {
    // 20 mm, past a full soak, then a saturated freeze: all of it is real, so all of it is ice.
    const hours = series(100, (i) => ({ air_temp_c: -8, dewpoint_c: -8, shortwave_wm2: 0, cloud_pct: 100, precip_mm: i < 4 ? 5 : 0 }))
    const held = track(hours, 'carbonate_cherty', hours.map(() => -8))
    expect(at(held, 90)).toBe(at(held, 4))
    expect(rockLevelA(at(held, 90), 'carbonate_cherty')).toBe('wet')
  })

  it('the walk from dry rock matches the soaked one once a real soak resets it (#787)', () => {
    const hours = series(100, (i) => ({ air_temp_c: -8, dewpoint_c: -8, precip_mm: i >= 30 && i < 34 ? 5 : 0, shortwave_wm2: 0, cloud_pct: 100 }))
    const ev = evaluateHourlyConditions(hours, { rockType: 'carbonate_cherty', cliffAngleDeg: 0, wall: null })
    const run = (start: 'soaked' | 'dry') =>
      drynessTrack(hours, ev, 24, WET_MM, maxDryingRate('carbonate_cherty'), hours.map(() => -8), start)
    const soaked = run('soaked')
    const fromDry = run('dry')
    expect(at(fromDry, 10)).toBe(1)
    expect(at(soaked, 10)).toBeLessThan(1)
    expect(soaked.slice(34)).toEqual(fromDry.slice(34))
  })

  it('reads a face as its air plus the sun on it; unmeasured sun as none', () => {
    const hours = series(3, () => ({ air_temp_c: -3 }))
    expect(faceTemperatureC(hours, [0, 5, null])).toEqual([-3, 2, -3])
    expect(faceTemperatureC(series(1, () => ({ air_temp_c: null })), [5])).toEqual([null])
  })

  it('thaws a sunny wall in sub-freezing air and keeps a tree-shaded one locked', () => {
    const winter = sunWallsFor('red-wing')!.walls.find((w) => w.name === 'Winter Wall')!
    const start = Date.parse('2026-12-12T06:00:00Z') // local midnight, UTC-6
    const hours: WeatherHour[] = Array.from({ length: 48 }, (_, i) => {
      const lh = i % 24
      return {
        valid_at: new Date(start + (i + 1) * HOUR_MS).toISOString(),
        // Wet snow at 1 °C overnight, a full soak so none of the walk's assumed soak is left
        // (#787: that part never freezes), then a clear day at -3 °C in dry air.
        air_temp_c: i < 6 ? 1 : -3,
        dewpoint_c: i < 6 ? 0 : -14,
        wind_kmh: 8,
        cloud_pct: i < 6 ? 100 : 0,
        shortwave_wm2: i >= 6 && lh > 8 && lh < 16 ? 400 * Math.sin((Math.PI * (lh - 8)) / 8) : 0,
        precip_mm: i < 6 ? 3 : 0,
      }
    })
    const wall = { lat: winter.foot.lat, lon: winter.foot.lon, aspectDeg: winter.aspect_deg, cliffAngleDeg: 0 }
    const sunny = evaluateWallA(hours, { rockType: 'carbonate_cherty', wall, skyline: winter })
    const shaded = evaluateWallA(hours, { rockType: 'carbonate_cherty', wall, skyline: winter, treeShaded: true })
    const dry = (xs: HourlyConditions[], i: number) => xs[i]?.diagnostics.wetness_factor ?? NaN
    // 3 PM local the next day.
    expect(dry(sunny, 38)).toBeGreaterThan(dry(shaded, 38))
    expect(dry(sunny, 38)).toBeGreaterThan(dry(sunny, 30))
  })
})

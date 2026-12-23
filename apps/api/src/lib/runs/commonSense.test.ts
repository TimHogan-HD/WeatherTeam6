import { describe, expect, it } from 'vitest'
import { saturationVapourPressureKpa } from '../scoring/rockThermal.js'
import { THERMAL_MODEL, buildHourlyReadings } from './hourlyReadings.js'
import type { RunHour } from './latestRuns.js'
import type { RockType } from '@weatherteam6/types'

/**
 * **What a climber would say, checked on every scoring change** (owner,
 * 2026-12-16: "there's a level of common sense that we need to have in play").
 *
 * Every other scoring test checks a piece of the model against its own rule,
 * which proves the code agrees with itself (`defect-patterns.md` §11). Snow at
 * 28 °F passed all of them while the screen said 71 and Good under "Snowing
 * now", and Dry the hour it stopped. These are outcomes in plain words, through
 * the same path `/hourly` takes, and they hold whatever the model's insides
 * become. **A scoring change that breaks one is wrong, or the owner changes the
 * line in words first.** Add a line when the field finds a screen that says
 * something no climber would.
 */

const NOW = new Date('2026-12-16T12:00:00Z')
const HOUR = 3_600_000
const GOOD = 60

function dewPointC(tempC: number, rhPct: number): number {
  const es = saturationVapourPressureKpa(tempC)!
  const ln = Math.log((es * rhPct) / 100 / 0.6108)
  return (237.3 * ln) / (17.27 - ln)
}

type Weather = { tempC?: number; rhPct?: number; sun?: boolean; rainMm?: number; snowMm?: number }

/** Five days back and two ahead of NOW, dry and still; `at(h)` is the weather `h` hours from NOW. */
function story(at: (h: number) => Weather = () => ({})): RunHour[] {
  const out: RunHour[] = []
  for (let h = -120; h <= 48; h++) {
    const w = { tempC: 8, rhPct: 50, sun: true, rainMm: 0, snowMm: 0, ...at(h) }
    const daylight = ((h % 24) + 24) % 24 < 6 || ((h % 24) + 24) % 24 > 20 ? false : w.sun
    const water = w.rainMm + w.snowMm
    out.push({
      valid_at: new Date(NOW.getTime() + h * HOUR),
      temp_c: w.tempC,
      dewpoint_c: dewPointC(w.tempC, w.rhPct),
      humidity_pct: w.rhPct,
      precip_mm: water,
      wind_kmh: 8,
      wind_gust_kmh: 12,
      wind_dir_deg: 200,
      cloud_pct: daylight ? 0 : 100,
      precip_prob_pct: water > 0 ? 90 : 0,
      pressure_hpa: 1012,
      shortwave_wm2: daylight ? 400 : 0,
      sunshine_s: daylight ? 3600 : 0,
      rain_median_mm: water,
      snow_median_mm: w.snowMm,
      snow_depth_m: 0,
    })
  }
  return out
}

/** The reading for the hour `h` hours from NOW. */
function readAt(hours: RunHour[], h: number, rockType: RockType = 'granite') {
  const out = buildHourlyReadings({
    deterministic: {
      models: [
        {
          model: THERMAL_MODEL,
          hours,
          probability_is_shared: false,
          rain_models: ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless'],
          fetched_at: NOW,
          checked_at: NOW,
        },
      ],
      unavailable_models: [],
      utc_offset_seconds: 0,
      time_zone: null,
      fetched_at: NOW,
      checked_at: NOW,
    },
    dates: ['2026-12-16', '2026-12-17', '2026-12-18'],
    utcOffsetSeconds: 0,
    rockType,
    lat: 44.57,
    lon: -92.53,
    now: NOW,
  })
  const iso = new Date(NOW.getTime() + h * HOUR).toISOString()
  const reading = out.hours.find((r) => r.valid_at === iso)
  if (reading === undefined) throw new Error(`no reading at ${iso}: ${out.unavailable_reason}`)
  return reading
}

/** Snow, rain or slush from `from` to `to` hours from NOW, in `tempC` air under cloud. */
const falling = (from: number, to: number, w: Weather) => (h: number): Weather =>
  h >= from && h <= to ? { sun: false, rhPct: 95, ...w } : {}

describe('common sense (owner, 2026-12-16)', () => {
  it('snowing now at 28 °F on rock that was dry: not Good', () => {
    const r = readAt(story(falling(0, 3, { tempC: -2, snowMm: 0.5 })), 2)
    expect(r.precip_kind).toBe('snow')
    expect(r.score!).toBeLessThan(GOOD)
    expect(r.score!).toBeGreaterThan(0)
  })

  it('a first light hour of snow on dry rock: not Good', () => {
    const r = readAt(story(falling(0, 0, { tempC: -2, snowMm: 0.12 })), 0)
    expect(r.score!).toBeLessThan(GOOD)
  })

  it('two hours after a snow at 28 °F, still freezing and grey: not Dry, not Good', () => {
    const after = (h: number): Weather => (h > 3 ? { tempC: -2, rhPct: 85, sun: false } : {})
    const hours = story((h) => ({ ...after(h), ...falling(0, 3, { tempC: -2, snowMm: 0.8 })(h) }))
    const r = readAt(hours, 5)
    expect(r.rock?.level).not.toBe('dry')
    expect(r.score!).toBeLessThan(GOOD)
  })

  it('light rain falling now on rock that was dry: not Good', () => {
    // 0.1 to 0.4 mm/h: under the line that zeroes the hour, over the one the screen calls rain.
    for (const rainMm of [0.1, 0.2, 0.4]) {
      const r = readAt(story(falling(0, 2, { tempC: 8, rainMm })), 0)
      expect(r.precip_kind).toBe('rain')
      expect(r.score!).toBeLessThan(GOOD)
    }
  })

  it('raining hard now: 0', () => {
    expect(readAt(story(falling(0, 3, { tempC: 8, rainMm: 3 })), 2).score).toBe(0)
  })

  it('slush at 34 °F coming down now: 0', () => {
    expect(readAt(story(falling(0, 3, { tempC: 1, snowMm: 3 })), 2).score).toBe(0)
  })

  it('a dry, sunny, 46 °F afternoon after a dry week: Dry and Good', () => {
    const r = readAt(story(), 3)
    expect(r.rock?.level).toBe('dry')
    expect(r.score!).toBeGreaterThanOrEqual(GOOD)
  })

  it('an hour the app calls raining or snowing never scores Good', () => {
    // 2026-12-23, Taylors Falls: 81 under "Raining now" at storm onset. The hero now says
    // Raining only from `falling`, so `falling` must be the cap's own hour.
    const stories = [
      falling(0, 3, { tempC: -2, snowMm: 0.5 }),
      falling(0, 0, { tempC: -2, snowMm: 0.12 }),
      falling(0, 2, { tempC: 8, rainMm: 0.2 }),
      falling(0, 3, { tempC: 8, rainMm: 3 }),
      falling(1, 6, { tempC: -1, snowMm: 0.3 }),
    ]
    let seen = 0
    for (const at of stories) {
      for (let h = -2; h <= 8; h++) {
        const r = readAt(story(at), h)
        if (r.falling == null) continue
        seen++
        expect(r.score!, `${h}h`).toBeLessThan(GOOD)
      }
    }
    expect(seen).toBeGreaterThan(10)
    expect(readAt(story(), 3).falling).toBeNull()
  })

  it('a trace of snow on dry sandstone in a freezing week: not Wet days later', () => {
    // #787: one 0.06 mm hour made the walk's assumed soak real, and it froze for a week.
    const cold = (h: number): Weather => ({ tempC: -8, rhPct: 92, sun: false, ...(h === -110 ? { snowMm: 0.06 } : {}) })
    for (const h of [0, 12, 24]) expect(readAt(story(cold), h, 'sandstone_soft').rock?.level).not.toBe('wet')
  })
})

import { describe, expect, it } from 'vitest'
import type { HourlyPoint } from '../weather/openMeteo.js'
import { snowDepthUnanswered } from './deterministicFetch.js'
import { THERMAL_MODEL } from './hourlyReadings.js'

function hour(temp_c: number | null, snow_depth_m: number | null): HourlyPoint {
  return {
    valid_at_local: '2026-12-09T12:00',
    temp_c,
    dewpoint_c: null,
    humidity_pct: null,
    precip_mm: null,
    wind_kmh: null,
    wind_gust_kmh: null,
    wind_dir_deg: null,
    cloud_pct: null,
    precip_prob_pct: null,
    pressure_hpa: null,
    shortwave_wm2: null,
    sunshine_s: null,
    snowfall_cm: null,
    snow_depth_m,
  }
}

const run = (model: string, hours: HourlyPoint[]) => ({ models: [{ model, hours, probability_is_shared: null }] })

describe('snowDepthUnanswered', () => {
  it('flags a thermal run that answered the weather but never the snow depth', () => {
    expect(snowDepthUnanswered(run(THERMAL_MODEL, [hour(1, null), hour(2, null)]))).toBe(true)
  })

  it('is quiet when any hour answered it, 0 included', () => {
    expect(snowDepthUnanswered(run(THERMAL_MODEL, [hour(1, null), hour(2, 0)]))).toBe(false)
  })

  it('is quiet when the model answered nothing at all, which is a different gap', () => {
    expect(snowDepthUnanswered(run(THERMAL_MODEL, [hour(null, null)]))).toBe(false)
    expect(snowDepthUnanswered(run('ecmwf_ifs025', [hour(1, null)]))).toBe(false)
  })
})

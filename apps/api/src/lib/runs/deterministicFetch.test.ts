import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HourlyPoint } from '../weather/openMeteo.js'
import { fetchForecastOnlyRuns, fetchThermalRun, snowDepthUnanswered } from './deterministicFetch.js'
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

/**
 * Three answers that stored no deterministic run and threw nothing (W3-03),
 * through the real fetch: the collector counts a point by `missing`.
 */
describe('missing models', () => {
  const POINT = { lat: 45, lon: -92, elevation_m: null }
  const ALL = ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless', 'gem_seamless']
  const time = ['2026-12-22T00:00']
  const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })
  const answer = (fn: (models: string) => Response): void => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => fn(new URL(url).searchParams.get('models') ?? '')))
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    ['an error object in a 200', { error: true, reason: 'Unexpected' }],
    ['a 200 with an empty hourly block', { hourly: {} }],
    ['columns with no hours in them', { hourly: { time: [], ...Object.fromEntries(ALL.map((m) => [`temperature_2m_${m}`, []])) } }],
  ])('names every model for %s', async (_, body) => {
    answer(() => json(body))
    expect((await fetchThermalRun(POINT)).missing).toEqual(ALL)
  })

  it('names the ones whose one-model re-ask failed', async () => {
    answer((models) => {
      if (models === 'icon_seamless') return json({ utc_offset_seconds: 0, hourly: { time, temperature_2m: [1] } })
      return models.includes(',') ? json({ utc_offset_seconds: 0, hourly: { time, temperature_2m: [1] } }) : json({ reason: 'broken' }, 403)
    })
    const run = await fetchThermalRun(POINT)
    expect(run.result.models).toEqual([])
    expect(run.missing).toEqual(['gfs_seamless', 'ecmwf_ifs025', 'gem_seamless'])
  })

  it('refuses hours with no offset, and drops only the model whose own answer lacks one', async () => {
    const hourly = { time, temperature_2m: [1] }
    answer(() => json({ hourly: { time, temperature_2m_gfs_seamless: [1], temperature_2m_ecmwf_ifs025: [1] } }))
    await expect(fetchThermalRun(POINT)).rejects.toThrow('utc_offset_seconds')
    answer((models) => json(models === 'icon_seamless' ? { hourly } : { utc_offset_seconds: -21600, hourly }))
    const run = await fetchThermalRun(POINT)
    expect(run.result.utc_offset_seconds).toBe(-21600)
    expect(run.missing).toEqual(['icon_seamless'])
  })

  it('names one missing column, and none of a full answer', async () => {
    const columns = (models: string[]) => ({ utc_offset_seconds: 0, hourly: { time, ...Object.fromEntries(models.map((m) => [`temperature_2m_${m}`, [1]])) } })
    answer(() => json(columns(ALL.slice(1))))
    expect((await fetchThermalRun(POINT)).missing).toEqual(['gfs_seamless'])
    answer(() => json(columns(ALL)))
    expect((await fetchThermalRun(POINT)).missing).toEqual([])
  })

  it('does not call HRRR or NBM missing: outside the US they never answer', async () => {
    answer(() => json({ reason: 'No data is available for this location' }, 400))
    const run = await fetchForecastOnlyRuns(POINT, ['ncep_hrrr_conus', 'ncep_nbm_conus'])
    expect(run.result.unavailable_models).toEqual(['ncep_hrrr_conus', 'ncep_nbm_conus'])
    expect(run.missing).toEqual([])
  })
})

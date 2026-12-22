import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HourlyPoint } from '../weather/openMeteo.js'

/**
 * What a run is written with when parts of it are missing. The SQL is
 * `check:weather-runs`' job; the database here only keeps the values.
 */

const inserted: unknown[] = []
const updates: unknown[] = []
const tx = {
  insert: () => ({
    values: (v: unknown) => {
      inserted.push(v)
      return {
        onConflictDoUpdate: (c: { set: unknown }) => {
          updates.push(c.set)
          return Object.assign(Promise.resolve(), { returning: async () => [{ id: 'run' }] })
        },
      }
    },
  }),
}
vi.mock('../../db/index.js', () => ({
  db: { transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) },
  pool: {},
}))

const { storeDeterministicRun } = await import('./storeRun.js')
const { THERMAL_MODEL } = await import('./hourlyReadings.js')

const EMPTY: Omit<HourlyPoint, 'valid_at_local'> = {
  temp_c: null,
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
  snow_depth_m: null,
}
const at = (h: number): string => `2026-12-22T0${h}:00`

const store = (hours: HourlyPoint[], rain: Map<string, number | null>) =>
  storeDeterministicRun(
    'k',
    {
      models: [{ model: THERMAL_MODEL, hours, probability_is_shared: null }],
      unavailable_models: [],
      utc_offset_seconds: 0,
      time_zone: null,
      model_elevation_m: null,
      fetched_at: new Date('2026-12-22T00:00:00Z'),
    },
    { models: [THERMAL_MODEL], byLocal: rain, snowByLocal: new Map() },
  )

beforeEach(() => {
  inserted.length = 0
  updates.length = 0
})

describe('storeDeterministicRun', () => {
  it('keeps an hour the thermal model skipped when the other models had rain in it (S2-02)', async () => {
    await store(
      [
        { valid_at_local: at(0), ...EMPTY, temp_c: 1 },
        { valid_at_local: at(1), ...EMPTY },
        { valid_at_local: at(2), ...EMPTY },
      ],
      new Map([[at(1), 4]]),
    )
    // 02:00 has nothing from anyone, so it is not stored.
    expect(inserted[1]).toEqual([
      expect.objectContaining({ temp_c: 1, rain_median_mm: null, snow_median_mm: null }),
      expect.objectContaining({ temp_c: null, precip_mm: null, rain_median_mm: 4, snow_median_mm: null }),
    ])
  })

  it('writes an unknown model elevation as null, never sea level', async () => {
    await store([{ valid_at_local: at(0), ...EMPTY, temp_c: 1 }], new Map())
    expect(inserted[0]).toMatchObject({ model_elevation_m: null })
    expect(updates[0]).toMatchObject({ model_elevation_m: null })
  })
})

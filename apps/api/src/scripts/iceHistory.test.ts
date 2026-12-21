import { describe, expect, it } from 'vitest'
import type { WeatherHour } from '../lib/scoring/hourlyConditions.js'
import { replayIceHistory } from './iceHistory.js'

const START = Date.parse('2026-01-01T06:00:00Z') // local midnight at UTC-6
const crag = { rockType: 'granite' as const, lat: 44.57, lon: -92.53 }
const opts = { trailingHours: 168, stepHours: 1, leadHours: 200, utcOffsetSeconds: -6 * 3600 }

/** A storm in the first hours, then `airC` air saturated against ice under full cloud: no sun, no sublimation. */
function season(airC: number, stormMm = 8, n = 420): WeatherHour[] {
  return Array.from({ length: n }, (_, i) => ({
    valid_at: new Date(START + i * 3_600_000).toISOString(),
    air_temp_c: airC,
    dewpoint_c: airC,
    wind_kmh: 5,
    cloud_pct: 100,
    shortwave_wm2: 0,
    precip_mm: i >= 10 && i < 14 ? stormMm / 4 : 0,
  }))
}

describe('replayIceHistory (#787 item 2)', () => {
  it('counts ice the week forgot: Good from seven days, under Good from the season', () => {
    const t = replayIceHistory(season(-3), crag, opts)
    // The storm leaves the week at hour 182; every climbing "now" after it reads Good short.
    expect(t.goodOnNotGood).toBeGreaterThan(0)
    expect(t.goodOnNotGoodFrozen).toBe(t.goodOnNotGood)
    expect(t.dryOnWet).toBeGreaterThan(0)
    expect(t.episodes.length).toBeGreaterThan(0)
    for (const e of t.episodes) expect(e.longMax).toBeLessThan(60)
  })

  it('counts nothing above freezing, where the season and the week agree', () => {
    const t = replayIceHistory(season(5), crag, opts)
    expect(t.n).toBeGreaterThan(0)
    expect(t.goodOnNotGood).toBe(0)
    expect(t.dryOnWet).toBe(0)
  })

  it('counts nothing in a dry freeze: no storm, no ice to forget', () => {
    const t = replayIceHistory(season(-3, 0), crag, opts)
    expect(t.n).toBeGreaterThan(0)
    expect(t.goodOnNotGood).toBe(0)
  })
})

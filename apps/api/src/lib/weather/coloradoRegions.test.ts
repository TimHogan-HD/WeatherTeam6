import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { CO_CLIMBING_AREAS } from './climbingAreasCo.js'
import { resolveRockType } from '../locations/resolveRockType.js'

/**
 * **`.claude/docs/colorado-regions.json` stays a map of the snapshot it describes.**
 * The file groups every top-level OpenBeta Colorado area into a region, names the
 * key crags, and lists the areas OpenBeta pins outside the state. Nothing in the
 * app reads it; this test is what keeps a `climbing:pull` from leaving it stale.
 */
type Regions = {
  regions: {
    id: string
    top_level_areas: { area_id: string; name: string }[]
    key_crags: { area_id: string; name: string; confidence: string; app_rock_type: string | null }[]
  }[]
  pins_outside_colorado: { area_ids: { area_id: string }[] }
}

const MAP = JSON.parse(
  readFileSync(new URL('../../../../../.claude/docs/colorado-regions.json', import.meta.url), 'utf8'),
) as Regions

const BY_ID = new Map(CO_CLIMBING_AREAS.map((a) => [a.uuid, a]))

describe('colorado-regions.json', () => {
  it('puts every top-level Colorado area in exactly one region, under its current name', () => {
    const listed = MAP.regions.flatMap((r) => r.top_level_areas)
    const ids = listed.map((a) => a.area_id)
    expect(new Set(ids).size, 'an area is in two regions').toBe(ids.length)
    const topLevel = CO_CLIMBING_AREAS.filter((a) => a.parent_id === null)
    expect([...ids].sort()).toEqual(topLevel.map((a) => a.uuid).sort())
    for (const a of listed) expect(a.name, a.area_id).toBe(BY_ID.get(a.area_id)?.name)
  })

  it('names only key crags the snapshot has, each with a confidence tag', () => {
    for (const region of MAP.regions) {
      for (const crag of region.key_crags) {
        expect(BY_ID.has(crag.area_id), `${crag.name} (${region.id}) is not in the snapshot`).toBe(true)
        expect(['High', 'Medium', 'Low']).toContain(crag.confidence)
      }
    }
  })

  it('records the rock type /add actually stores for each key crag', () => {
    for (const crag of MAP.regions.flatMap((r) => r.key_crags)) {
      const area = BY_ID.get(crag.area_id)!
      const stored = resolveRockType({ lat: area.lat, lon: area.lon, is_climbing_location: true, rock_type: null })
      expect(stored.rock_type, crag.name).toBe(crag.app_rock_type)
    }
  })

  it('lists exactly the areas pinned outside Colorado', () => {
    // Colorado is 37–41 N, 102.04–109.06 W; 0.02° of margin keeps border crags in.
    const outside = CO_CLIMBING_AREAS.filter(
      (a) => a.lat < 36.98 || a.lat > 41.02 || a.lon < -109.08 || a.lon > -102.02,
    ).map((a) => a.uuid)
    expect(MAP.pins_outside_colorado.area_ids.map((a) => a.area_id).sort()).toEqual(outside.sort())
  })
})

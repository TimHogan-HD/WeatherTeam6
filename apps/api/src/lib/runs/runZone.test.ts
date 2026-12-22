import { describe, expect, it } from 'vitest'
import { zoneColumn, zoneFromColumn } from './runZone.js'

describe('the zone kept with a run', () => {
  it('reads back what was stored', () => {
    expect(zoneFromColumn(zoneColumn('America/Denver'))).toBe('America/Denver')
    expect(zoneFromColumn(zoneColumn(null))).toBeNull()
  })

  it('is null for anything that is not a zone, so the run falls back to its offset', () => {
    for (const raw of [null, undefined, 'America/Denver', 5, {}, { timezone: 5 }, { timezone: '' }, { timezone: 'Mars/Olympus' }]) {
      expect(zoneFromColumn(raw)).toBeNull()
    }
  })
})

import { describe, expect, it } from 'vitest'
import { localCandidates, parseGoveeExport } from './goveeExport.js'

// Header and rows as the Govee app exported the owner's H5171 on 2026-11-28,
// BOM and all.
const HEADER = '\uFEFFTimestamp for sample frequency every 1 min min,Temperature_Fahrenheit,Relative_Humidity'
const CHICAGO = 'America/Chicago'

describe('parseGoveeExport', () => {
  it('reads Central wall-clock time as UTC and Fahrenheit as Celsius', () => {
    const csv = `${HEADER}\r\n2026-11-28 14:10:00,47.84,51.1\r\n2026-11-28 14:11:00,32,56\r\n`
    const { readings, skipped } = parseGoveeExport(csv, CHICAGO)
    expect(skipped).toEqual([])
    // CST is UTC−6 in November.
    expect(readings.map((r) => r.recorded_at.toISOString())).toEqual([
      '2026-11-28T20:10:00.000Z',
      '2026-11-28T20:11:00.000Z',
    ])
    expect(readings[0]!.temp_c).toBeCloseTo(8.8, 5)
    expect(readings[1]!.temp_c).toBe(0)
    expect(readings[1]!.humidity_pct).toBe(56)
  })

  it('uses daylight time in summer', () => {
    const { readings } = parseGoveeExport(`${HEADER}\n2026-07-01 12:00:00,70,50`, CHICAGO)
    expect(readings[0]!.recorded_at.toISOString()).toBe('2026-07-01T17:00:00.000Z')
  })

  it('keeps the repeated fall-back hour in order, not folded onto itself', () => {
    // 2026-11-01: Chicago repeats 01:00–01:59, first as CDT then as CST.
    const csv = [HEADER, '2026-11-01 01:59:00,50,50', '2026-11-01 01:00:00,50,50', '2026-11-01 01:01:00,50,50'].join('\n')
    const { readings } = parseGoveeExport(csv, CHICAGO)
    expect(readings.map((r) => r.recorded_at.toISOString())).toEqual([
      '2026-11-01T06:59:00.000Z',
      '2026-11-01T07:00:00.000Z',
      '2026-11-01T07:01:00.000Z',
    ])
  })

  it('reports a time the clock skipped, rather than guessing one', () => {
    // 2026-03-08 02:30 never happened in Chicago.
    const { readings, skipped } = parseGoveeExport(`${HEADER}\n2026-03-08 02:30:00,50,50`, CHICAGO)
    expect(readings).toEqual([])
    expect(skipped).toEqual([{ line: 2, text: '2026-03-08 02:30:00,50,50' }])
  })

  it('keeps a missing figure as null, never 0, and skips a row with neither', () => {
    const csv = [HEADER, '2026-11-28 14:10:00,,51', '2026-11-28 14:11:00,47,140', '2026-11-28 14:12:00,,', 'garbage'].join('\n')
    const { readings, skipped } = parseGoveeExport(csv, CHICAGO)
    expect(readings.map((r) => [r.temp_c, r.humidity_pct])).toEqual([
      [null, 51],
      [((47 - 32) * 5) / 9, null],
    ])
    expect(skipped.map((s) => s.line)).toEqual([4, 5])
  })

  it('reads a Celsius export as Celsius', () => {
    const csv = 'Timestamp for sample frequency every 1 min min,Temperature_Celsius,Relative_Humidity\n2026-11-28 14:10:00,8.5,51'
    expect(parseGoveeExport(csv, CHICAGO).readings[0]!.temp_c).toBe(8.5)
  })

  it('refuses a file that is not an export, and an unknown zone', () => {
    expect(() => parseGoveeExport('a,b,c\n1,2,3', CHICAGO)).toThrow(/Not a Govee export/)
    expect(() => parseGoveeExport(`${HEADER}\n`, 'America/Chicgo')).toThrow()
  })
})

describe('localCandidates', () => {
  it('finds one instant normally, two when the hour repeats, none when it is skipped', () => {
    expect(localCandidates(Date.UTC(2026, 10, 28, 14, 10), CHICAGO)).toHaveLength(1)
    expect(localCandidates(Date.UTC(2026, 10, 1, 1, 30), CHICAGO)).toHaveLength(2)
    expect(localCandidates(Date.UTC(2026, 2, 8, 2, 30), CHICAGO)).toHaveLength(0)
  })
})

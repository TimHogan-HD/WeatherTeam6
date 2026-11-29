import { describe, expect, it } from 'vitest'
import { DAMP_WORD, dampDay, dampLine, dampOf, isWallKey, wallKeyOf } from './wallDamp.js'

describe('dampOf — the margin’s three words and a gap (#713)', () => {
  it('is damp at and under 0, near under 2, clear from 2', () => {
    expect(dampOf(-0.4)).toBe('damp')
    expect(dampOf(0)).toBe('damp')
    expect(dampOf(0.01)).toBe('near')
    expect(dampOf(1.99)).toBe('near')
    expect(dampOf(2)).toBe('clear')
    expect(dampOf(14)).toBe('clear')
  })

  it('is no reading, never clear, for a missing or non-finite margin', () => {
    expect(dampOf(null)).toBe('none')
    expect(dampOf(undefined)).toBe('none')
    expect(dampOf(Number.NaN)).toBe('none')
    expect(DAMP_WORD[dampOf(null)]).toBe('No reading')
  })
})

describe('dampDay — the worst climbing hour of one local day', () => {
  // UTC−5: local 8 AM is 13:00Z. Climbing hours 8–18 include both ends: eleven hours.
  const OFFSET = -5 * 3600
  const at = (localHour: number, day = '2026-11-29') =>
    new Date(Date.parse(`${day}T00:00:00.000Z`) + (localHour * 3600 - OFFSET) * 1000).toISOString()
  const day = (margins: Record<number, number | null>, extra: { valid_at: string; shade_margin_c: number | null }[] = []) => [
    ...Array.from({ length: 11 }, (_, i) => ({ valid_at: at(8 + i), shade_margin_c: 8 + i in margins ? (margins[8 + i] ?? null) : 5 })),
    ...extra,
  ]

  it('reads every climbing hour on the crag’s clock, and the day is its worst', () => {
    const d = dampDay(day({ 9: 1, 10: -1 }), '2026-11-29', OFFSET)
    expect(d.hours.map((h) => h.hour)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18])
    expect(d.hours.map((h) => h.level).slice(0, 3)).toEqual(['clear', 'near', 'damp'])
    expect(d.level).toBe('damp')
    expect(dampLine(d)).toBe('Rock under the dew point for 1 of your 11 climbing hours, between 10 am and 11 am.')
  })

  it('counts the last climbing hour, as the score does (both ends included)', () => {
    const d = dampDay(day({ 18: -0.5 }), '2026-11-29', OFFSET)
    expect(d.level).toBe('damp')
    expect(dampLine(d)).toBe('Rock under the dew point for 1 of your 11 climbing hours, between 6 pm and 7 pm.')
  })

  it('ignores a damp hour outside the climbing hours, and on another day', () => {
    const outside = [
      { valid_at: at(6), shade_margin_c: -3 },
      { valid_at: at(19), shade_margin_c: -3 },
      { valid_at: at(10, '2026-11-30'), shade_margin_c: -3 },
    ]
    const d = dampDay(day({}, outside), '2026-11-29', OFFSET)
    expect(d.level).toBe('clear')
    expect(dampLine(d)).toBe('Rock stays well over the dew point through your climbing hours.')
  })

  it('is no reading when one climbing hour is unread or absent, even beside a damp one', () => {
    expect(dampDay(day({ 9: -2, 12: null }), '2026-11-29', OFFSET).level).toBe('none')
    const missingRow = day({ 9: -2 }).filter((h) => h.valid_at !== at(15))
    const d = dampDay(missingRow, '2026-11-29', OFFSET)
    expect(d.level).toBe('none')
    expect(d.hours).toHaveLength(11)
    expect(d.hours.find((h) => h.hour === 15)?.level).toBe('none')
  })

  it('reads an older API, with no shaded margin at all, as no reading', () => {
    const old = Array.from({ length: 11 }, (_, i) => ({ valid_at: at(8 + i) }))
    expect(dampDay(old, '2026-11-29', OFFSET).level).toBe('none')
  })

  it('has no hours and no line for a day the readings do not reach', () => {
    const d = dampDay(day({}), '2026-12-05', OFFSET)
    expect(d).toEqual({ level: 'none', hours: [] })
    expect(dampLine(d)).toBeNull()
  })

  it('follows the reader’s climbing hours', () => {
    const d = dampDay(day({ 8: -1 }), '2026-11-29', OFFSET, { first: 10, last: 14 })
    expect(d.hours.map((h) => h.hour)).toEqual([10, 11, 12, 13, 14])
    expect(d.level).toBe('clear')
  })
})

describe('isWallKey', () => {
  it('takes the three kinds the app spells, and nothing else', () => {
    expect(isWallKey(wallKeyOf.face('Relationship Wall'))).toBe(true)
    expect(isWallKey(wallKeyOf.openBeta('6a1f'))).toBe(true)
    expect(isWallKey(wallKeyOf.own('00000000-0000-0000-0000-000000000001'))).toBe(true)
    expect(isWallKey('route:1')).toBe(false)
    expect(isWallKey('face:')).toBe(false)
    expect(isWallKey('face: leading space')).toBe(false)
    expect(isWallKey('face:a\nb')).toBe(false)
    expect(isWallKey(`face:${'x'.repeat(300)}`)).toBe(false)
    expect(isWallKey(42)).toBe(false)
  })
})

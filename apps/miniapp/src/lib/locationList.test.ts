import { describe, expect, it } from 'vitest'
import type {
  ConditionsReadings,
  Conditions,
  HourlyReading,
  Location,
} from '@weatherteam6/types'
import { cardSummary, scoreTone, sortLocations } from './locationList.js'

const reading = (over: Partial<HourlyReading> = {}): HourlyReading => ({
  valid_at: '2026-09-28T18:00:00Z',
  rock: { level: 'dry', qualified: true },
  friction: { level: 'great', condensing: false, qualified: true },
  score: 91,
  t_surface_c: 18,
  condensation_margin_c: 6,
  ...over,
})

const conditions = (now: HourlyReading | null): Conditions => {
  const readings: ConditionsReadings = {
    model: 'gfs_seamless',
    unavailable_reason: null,
    utc_offset_seconds: -18000,
    now,
    today: null,
  }
  // Only `readings` is read; the five-component fields are dead (Phase 5).
  return { readings } as Conditions
}

const loc = (id: string, name: string): Location => ({ id, name }) as Location

describe('cardSummary', () => {
  it('prints nothing for a location whose conditions were never asked for', () => {
    expect(cardSummary(undefined)).toBeNull()
  })

  it('prints nothing for a response from an API older than the readings', () => {
    // Absent is "the server did not send it", not "the model could not read it".
    expect(cardSummary({} as Conditions)).toBeNull()
  })

  // Owner, 2026-10-29: alerts no longer withhold the score, so the card's
  // number does not depend on them at all.
  it('carries the score and the readings', () => {
    const s = cardSummary(conditions(reading()))
    expect(s?.score).toBe(91)
    expect(s?.readings.map((f) => f.value)).toEqual(['Dry'])
  })
})

describe('scoreTone', () => {
  it('uses the SCORE_BANDS rungs, inclusive at each floor', () => {
    expect(scoreTone(100)).toBe('good')
    expect(scoreTone(60)).toBe('good')
    expect(scoreTone(59)).toBe('fair')
    expect(scoreTone(40)).toBe('fair')
    expect(scoreTone(39)).toBe('poor')
    expect(scoreTone(0)).toBe('poor')
  })
})

describe('sortLocations', () => {
  const list = [loc('a', 'red wing'), loc('b', 'Baraboo'), loc('c', 'Willow River'), loc('d', 'Chicago')]

  it('keeps the added order, as a copy', () => {
    const out = sortLocations(list, 'added', null)
    expect(out.map((l) => l.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(out).not.toBe(list)
  })

  it('sorts by name ignoring case, without touching its input', () => {
    expect(sortLocations(list, 'name', null).map((l) => l.name)).toEqual([
      'Baraboo',
      'Chicago',
      'red wing',
      'Willow River',
    ])
    expect(list.map((l) => l.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('ranks by score, highest first, with the unscored after in added order', () => {
    // `d` (a city) and `a` (a withheld number) have nothing to rank by. Ranking
    // them as 0 would put them below `b`, which reads as hopeless.
    const scores = new Map<string, number | null>([
      ['a', null],
      ['b', 0],
      ['c', 99],
      ['d', null],
    ])
    expect(sortLocations(list, 'score', scores).map((l) => l.id)).toEqual(['c', 'b', 'a', 'd'])
  })

  it('keeps the added order while scores are still settling', () => {
    expect(sortLocations(list, 'score', null).map((l) => l.id)).toEqual(['a', 'b', 'c', 'd'])
  })
})

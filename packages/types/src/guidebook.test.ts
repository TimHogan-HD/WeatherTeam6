import { describe, expect, it } from 'vitest'
import {
  bandCounts,
  gradeBand,
  gradeSortKey,
  type GuidebookRoute,
  type RouteKind,
} from './guidebook.js'

const route = (over: Partial<GuidebookRoute> & { name?: string } = {}): GuidebookRoute => ({
  id: over.name ?? 'r',
  name: 'r',
  yds: null,
  french: null,
  vscale: null,
  kinds: ['sport'] as RouteKind[],
  first_ascent: null,
  safety: null,
  left_right: null,
  mp_id: null,
  description: null,
  ...over,
})

const yds = (g: string) => route({ yds: g, name: g })

describe('gradeBand', () => {
  it('bands every YDS spelling the Minnesota data carries', () => {
    expect(gradeBand(yds('5.7+'))).toBe('5.9')
    expect(gradeBand(yds('5.9'))).toBe('5.9')
    expect(gradeBand(yds('Easy 5th'))).toBe('5.9')
    expect(gradeBand(yds('5.10-'))).toBe('5.10')
    expect(gradeBand(yds('5.11a/b'))).toBe('5.11')
    expect(gradeBand(yds('5.12c'))).toBe('5.12')
    expect(gradeBand(yds('5.13b/c'))).toBe('5.13')
    expect(gradeBand(yds('5.14-'))).toBe('5.13')
  })

  it('reads 5.1x as a two-digit number, not as 5.1', () => {
    // A single-character read of "5.12c" would band it with 5.1 — the easiest.
    expect(gradeBand(yds('5.12c'))).not.toBe('5.9')
  })

  it('calls a boulder problem a boulder even when it carries a YDS grade', () => {
    expect(gradeBand(route({ kinds: ['boulder'], vscale: 'V4', yds: '5.12' }))).toBe('boulder')
    expect(gradeBand(route({ kinds: [], vscale: 'V2' }))).toBe('boulder')
  })

  it('bands an ungradeable route nowhere rather than as the easiest', () => {
    expect(gradeBand(route({ yds: null, vscale: null }))).toBeNull()
    expect(gradeBand(yds('unknown'))).toBeNull()
  })
})

describe('gradeSortKey', () => {
  const order = (grades: string[]) =>
    grades.map((g) => gradeSortKey(yds(g))).every((k, i, all) => i === 0 || (k ?? 0) > (all[i - 1] ?? 0))

  it('orders letters, slashes and signs within a number grade', () => {
    expect(order(['5.10a', '5.10-', '5.10a/b', '5.10b', '5.10', '5.10c', '5.10+', '5.10d'])).toBe(true)
  })

  it('orders across number grades, including the sub-5.10 signs', () => {
    expect(order(['5.6', '5.7-', '5.7', '5.7+', '5.9', '5.10a', '5.11d', '5.12a', '5.14-'])).toBe(true)
  })

  it('puts boulders after every roped route and orders V grades', () => {
    const v = (g: string) => gradeSortKey(route({ kinds: ['boulder'], vscale: g })) ?? 0
    expect(v('V-easy')).toBeGreaterThan(gradeSortKey(yds('5.15a')) ?? 0)
    expect(v('V0')).toBeGreaterThan(v('V-easy'))
    expect(v('V3-4')).toBe(v('V3'))
    expect(v('V10')).toBeGreaterThan(v('V9+'))
  })
})

describe('bandCounts', () => {
  it('counts each band and leaves ungradeable routes out of every one', () => {
    const counts = bandCounts([yds('5.9'), yds('5.10a'), yds('5.10d'), route(), route({ kinds: ['boulder'], vscale: 'V1' })])
    expect(counts).toEqual({ '5.9': 1, '5.10': 2, '5.11': 0, '5.12': 0, '5.13': 0, boulder: 1 })
  })
})

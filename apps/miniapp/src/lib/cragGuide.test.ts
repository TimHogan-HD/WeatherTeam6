import { describe, expect, it } from 'vitest'
import type { Guidebook, GuidebookRoute, GuidebookWall, RouteKind } from '@weatherteam6/types'
import { cragStats, gradeBars, uniqueRoutes, wallRoutesLine } from './cragGuide.js'

const route = (id: string, yds: string | null, kinds: RouteKind[] = ['sport'], vscale: string | null = null): GuidebookRoute => ({
  id,
  name: id,
  yds,
  french: null,
  vscale,
  kinds,
  first_ascent: null,
  safety: null,
  left_right: null,
  mp_id: null,
  description: null,
})
const wall = (id: string, routes: GuidebookRoute[]): GuidebookWall => ({ id, name: id, lat: null, lon: null, mp_id: null, routes, ordered: false })
const book = (walls: GuidebookWall[]): Guidebook => ({
  snapshot_date: '2026-12-01',
  crag: { id: 'c', name: 'Crag', path: [], lat: 0, lon: 0, mp_id: null, route_count: 0 },
  walls,
})

describe('uniqueRoutes', () => {
  it('counts a route once when a parent wall’s subtree holds it too', () => {
    const a = route('a', '5.8')
    expect(uniqueRoutes(book([wall('parent', [a, route('b', '5.9')]), wall('child', [a])]))).toHaveLength(2)
  })
})

describe('cragStats', () => {
  it('counts routes, walls with routes, and each type with a route, in the mockup’s order', () => {
    const g = book([
      wall('w1', [route('a', '5.8', ['trad']), route('b', '5.10a', ['sport'])]),
      wall('w2', [route('c', '5.11', ['sport'])]),
      wall('empty', []),
    ])
    expect(cragStats(g)).toEqual({
      stats: [
        { label: 'Routes', count: 3 },
        { label: 'Walls', count: 2 },
        { label: 'Sport', count: 2 },
        { label: 'Trad', count: 1 },
      ],
      multiType: false,
    })
  })

  it('says when a route is more than one type, so the types can add past the total', () => {
    const { stats, multiType } = cragStats(book([wall('w', [route('a', '5.8', ['trad', 'tr'])])]))
    expect(multiType).toBe(true)
    expect(stats.map((s) => s.label)).toEqual(['Routes', 'Walls', 'Trad', 'Top rope'])
  })

  it('folds aid into the total only', () => {
    const { stats } = cragStats(book([wall('w', [route('a', '5.8', ['aid'])])]))
    expect(stats).toEqual([
      { label: 'Routes', count: 1 },
      { label: 'Walls', count: 1 },
    ])
  })
})

describe('gradeBars', () => {
  it('draws every roped band, a gap as 0, and leaves an ungraded route out', () => {
    const bars = gradeBars(book([wall('w', [route('a', '5.7'), route('b', '5.12b'), route('c', null)])]))
    expect(bars).toEqual([
      { band: '5.9', count: 1 },
      { band: '5.10', count: 0 },
      { band: '5.11', count: 0 },
      { band: '5.12', count: 1 },
      { band: '5.13', count: 0 },
    ])
  })

  it('adds boulders only where there is one', () => {
    const bars = gradeBars(book([wall('w', [route('p', null, ['boulder'], 'V4')])]))
    expect(bars.at(-1)).toEqual({ band: 'boulder', count: 1 })
  })
})

describe('wallRoutesLine', () => {
  it('spans the easiest to the hardest by grade, not by string', () => {
    // As strings 5.11 sorts before 5.6; by grade it is the hardest.
    expect(wallRoutesLine([route('a', '5.11a'), route('b', '5.6'), route('c', '5.9+')])).toBe('3 routes · 5.6–5.11')
  })

  it('prints one grade once, and singular for one route', () => {
    expect(wallRoutesLine([route('a', '5.8')])).toBe('1 route · 5.8')
    expect(wallRoutesLine([route('a', '5.10a'), route('b', '5.10d')])).toBe('2 routes · 5.10')
  })

  it('counts an ungraded route but never guesses its grade', () => {
    expect(wallRoutesLine([route('a', null), route('b', null)])).toBe('2 routes')
    expect(wallRoutesLine([route('a', null), route('b', '5.9')])).toBe('2 routes · 5.9')
  })

  it('is null with no routes', () => {
    expect(wallRoutesLine([])).toBeNull()
  })
})

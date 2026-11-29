import { describe, expect, it } from 'vitest'
import type { Feedback, ForecastStop, Guidebook, GuidebookWall, SunWalls, Wall } from '@weatherteam6/types'
import { checksAtWall, cragWalls, findCragWall } from './cragWalls.js'

const ob = (id: string, name: string): GuidebookWall => ({ id, name, lat: null, lon: null, mp_id: null, routes: [], ordered: false })

const guidebook = (walls: GuidebookWall[]): Guidebook => ({
  snapshot_date: '2026-11-16',
  crag: { id: 'c', name: 'Robinson Park', path: [], lat: 0, lon: 0, mp_id: null, route_count: 0 },
  walls,
})

const sunWalls = (names: { name: string; aspect_deg: number }[]): SunWalls =>
  ({ computed: '2026-11-16', time_zone: 'America/Chicago', walls: names }) as unknown as SunWalls

const own = (id: string, name: string, aspectDeg = 45): Wall => ({
  id,
  locationId: 'loc',
  name,
  aspectDeg,
  aspectSource: 'manual',
  angleDeg: 0,
  angleBand: 'vertical',
  routeCount: null,
  createdAt: '2026-11-29T00:00:00.000Z',
})

describe('cragWalls — one list from three sources (#713)', () => {
  const list = cragWalls({
    sunWalls: sunWalls([
      { name: 'Relationship Wall', aspect_deg: 45 },
      { name: 'Main Wall', aspect_deg: 180 },
    ]),
    guidebook: guidebook([ob('ob-z', 'Zebra Slab'), ob('ob-rel', 'relationship wall '), ob('ob-a', 'Alcove')]),
    own: [own('w-2', 'Upper Seep'), own('w-1', 'Harvest Moon')],
  })

  it('lists measured faces in data order, then unmeasured OpenBeta walls A–Z, then the reader’s own A–Z', () => {
    expect(list.map((w) => w.name)).toEqual(['Relationship Wall', 'Main Wall', 'Alcove', 'Zebra Slab', 'Harvest Moon', 'Upper Seep'])
    expect(list.map((w) => w.key)).toEqual([
      'face:Relationship Wall',
      'face:Main Wall',
      'ob:ob-a',
      'ob:ob-z',
      'own:w-1',
      'own:w-2',
    ])
  })

  it('merges an OpenBeta wall into the face named after it, whatever its case and spacing', () => {
    expect(list[0]?.openBeta?.id).toBe('ob-rel')
    expect(list[1]?.openBeta).toBeNull()
    expect(list.filter((w) => w.openBeta?.id === 'ob-rel')).toHaveLength(1)
  })

  it('gives a facing only where one was measured or entered, and sun hours only to a face', () => {
    expect(list[0]?.faces).toBe('faces NE')
    expect(list[2]?.faces).toBeNull()
    expect(list[4]?.faces).toBe('faces NE')
    expect(list.filter((w) => w.face !== null).map((w) => w.name)).toEqual(['Relationship Wall', 'Main Wall'])
  })

  it('finds a wall by key, and by the bare OpenBeta id an older link carries', () => {
    expect(findCragWall(list, 'own:w-1')?.name).toBe('Harvest Moon')
    expect(findCragWall(list, 'ob-rel')?.name).toBe('Relationship Wall')
    expect(findCragWall(list, 'ob:gone')).toBeNull()
  })

  it('lists no OpenBeta wall while the guidebook is loading or failed, and keeps the rest', () => {
    const bare = cragWalls({ sunWalls: null, guidebook: undefined, own: [own('w-1', 'Harvest Moon')] })
    expect(bare.map((w) => w.key)).toEqual(['own:w-1'])
  })
})

describe('checksAtWall', () => {
  const stop = (over: Partial<ForecastStop>): ForecastStop =>
    ({
      started_at: '2026-11-20T15:00:00.000Z',
      wall: null,
      wall_id: null,
      area_id: null,
      area_name: null,
      route_picks: [],
      routes: null,
      rock: null,
      ...over,
    }) as ForecastStop
  const check = (id: string, locationId: string, stops: ForecastStop[], kind: Feedback['kind'] = 'forecast'): Feedback =>
    ({ id, kind, location_id: locationId, stops }) as unknown as Feedback
  const [face, mine] = cragWalls({
    sunWalls: sunWalls([{ name: 'Relationship Wall', aspect_deg: 45 }]),
    guidebook: guidebook([ob('ob-rel', 'Relationship Wall')]),
    own: [own('w-1', 'Harvest Moon')],
  })

  it('matches by OpenBeta id, then by name, at this crag only, newest first', () => {
    const feedback = [
      check('f1', 'loc', [stop({ wall_id: 'ob-rel', started_at: '2026-11-20T15:00:00.000Z' })]),
      check('f2', 'loc', [stop({ wall: 'harvest moon', started_at: '2026-11-21T15:00:00.000Z' })]),
      check('f3', 'loc', [stop({ area_id: 'ob-rel', started_at: '2026-11-22T15:00:00.000Z' })]),
      check('f4', 'other', [stop({ wall_id: 'ob-rel' })]),
    ]
    expect(checksAtWall(feedback, 'loc', face!).map((c) => c.feedbackId)).toEqual(['f3', 'f1'])
    expect(checksAtWall(feedback, 'loc', mine!).map((c) => c.feedbackId)).toEqual(['f2'])
  })

  it('does not take an area’s name for a wall when the stop named a wall by id', () => {
    const feedback = [check('f1', 'loc', [stop({ wall_id: 'ob-other', area_name: 'Harvest Moon' })])]
    expect(checksAtWall(feedback, 'loc', mine!)).toEqual([])
  })
})

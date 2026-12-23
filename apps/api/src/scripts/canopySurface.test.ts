import { describe, expect, it } from 'vitest'
import { gridLatLon, MAX_TREE_M, quadkey, treeSurface, type Canopy } from './canopySurface.js'
import { utm, type Grid } from './lidarSkyline.js'

const SIZE = 9
const CENTRE = { lat: 44.5694, lon: -92.526 }

function flat(z: number): Grid {
  const p = utm(CENTRE, 15)
  return {
    centre: CENTRE,
    zone: 15,
    x0: Math.floor(p.x - 860),
    y0: Math.floor(p.y + 860),
    size: SIZE,
    z: new Float32Array(SIZE * SIZE).fill(z),
  }
}

const WHOLE = { c0: 0, r0: 0, c1: SIZE, r1: SIZE }
const at = (c: number, r: number) => r * SIZE + c

/** A canopy read everywhere at `z`, but for the cells named, which had no return. */
function canopy(z: number, missing: number[] = []): Canopy {
  const top = new Float32Array(SIZE * SIZE).fill(z)
  for (const k of missing) top[k] = Number.NaN
  return { top, note: [] }
}

describe('treeSurface', () => {
  it('stands trees on the ground, and never cuts below it', () => {
    const c = canopy(199)
    c.top[at(4, 4)] = 215
    const { open, shut, gaps } = treeSurface(flat(200), WHOLE, c)
    expect(open.z[at(4, 4)]).toBe(215)
    expect(open.z[at(1, 1)]).toBe(200)
    expect([...shut.z]).toEqual([...open.z])
    expect(gaps).toBe(0)
  })

  it('gives one empty cell its highest neighbour, not bare ground', () => {
    const c = canopy(200, [at(4, 4)])
    c.top[at(5, 5)] = 220
    const { open, gaps } = treeSurface(flat(200), WHOLE, c)
    expect(open.z[at(4, 4)]).toBe(220)
    expect(gaps).toBe(0)
  })

  it('leaves a real hole open in one surface and shut in the other, so it cannot pass as no trees', () => {
    const block = [3, 4, 5].flatMap((r) => [3, 4, 5].map((c) => at(c, r)))
    const { open, shut, gaps } = treeSurface(flat(200), WHOLE, canopy(210, block))
    expect(gaps).toBe(1)
    expect(open.z[at(4, 4)]).toBe(200)
    expect(shut.z[at(4, 4)]).toBe(200 + MAX_TREE_M)
  })

  it('refuses a hole in the bare earth, even with a canopy over it', () => {
    const g = flat(200)
    g.z[at(4, 4)] = Number.NaN
    expect(() => treeSurface(g, WHOLE, canopy(215))).toThrow('hole')
  })

  it('leaves the ground alone outside the window', () => {
    const { open } = treeSurface(flat(200), { c0: 0, r0: 0, c1: 4, r1: SIZE }, canopy(230))
    expect(open.z[at(3, 4)]).toBe(230)
    expect(open.z[at(4, 4)]).toBe(200)
  })
})

it('gridLatLon puts a grid position back where the projection has it, out to the edge', () => {
  const g = flat(200)
  for (const [c, r] of [[0, 0], [1721, 0], [0, 1721], [1721, 1721]] as const) {
    const p = utm(gridLatLon(g, c, r), g.zone)
    expect(p.x).toBeCloseTo(g.x0 + c, 2)
    expect(p.y).toBeCloseTo(g.y0 - r, 2)
  }
})

it('quadkey names the canopy tile Red Wing is on', () => {
  expect(quadkey(CENTRE)).toBe('021333102')
})

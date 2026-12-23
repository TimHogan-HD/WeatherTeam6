/**
 * Tree-inclusive surfaces over a bare-earth lidar `Grid`, for
 * `compareTreeShade.ts` only. Build time only: nothing here is reachable from a
 * request or the client. Sources, licences and survey dates are in
 * `.claude/docs/api-sources.md` § "Tree canopy".
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fromUrl } from 'geotiff'
import { createLazPerf } from 'laz-perf'
import { fetchWithRetry } from '../lib/weather/openMeteo.js'
import { cellLatLon, DEG, offset, utm, type Grid, type LatLon } from './lidarSkyline.js'

const MERC_R = 6378137

/** A window of the ground grid, in its cells: columns `c0`..`c1`, rows `r0`..`r1`, ends excluded. */
export type Window = { c0: number; r0: number; c1: number; r1: number }

/** `top` is the highest return per ground-grid cell, NaN where none; one entry per cell of the whole grid. */
export type Canopy = { top: Float32Array; note: string[] }

export function mercator({ lat, lon }: LatLon): { x: number; y: number } {
  return { x: lon * DEG * MERC_R, y: Math.log(Math.tan(Math.PI / 4 + (lat * DEG) / 2)) * MERC_R }
}

/**
 * Where grid position (`c`, `r`) is, corners being whole numbers. `cellLatLon`
 * lays the grid out flat and true north, which is up to 5 m wrong at this
 * window's edge; trees are read from other projections, so this takes that out.
 */
export function gridLatLon(g: Grid, c: number, r: number): LatLon {
  let p = cellLatLon(g, c - 0.5, r - 0.5)
  for (let i = 0; i < 3; i++) {
    const u = utm(p, g.zone)
    p = offset(p, g.x0 + c - u.x, g.y0 - r - u.y)
  }
  return p
}

// ── 3DEP point cloud, as Entwine Point Tiles ──────────────────────────────────

const EPT = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public'

/** The octree level read to: about 0.5 m between points per level here, 13 or more points a square metre in all. */
export const EPT_DEPTH = 10

/** ASPRS noise classes, low and high. */
const NOISE: ReadonlySet<number> = new Set([7, 18])
/** Higher above the ground than any tree here: a bird or a stray return. */
export const MAX_TREE_M = 45

/** Fewer points than this per square metre is not coverage of the window. */
const MIN_POINTS_PER_M2 = 2

type Ept = { bounds: [number, number, number, number, number, number] }

async function getJson<T>(url: string): Promise<T> {
  const res = await fetchWithRetry(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return (await res.json()) as T
}

/** One LAZ node, kept in the temp directory so a second run downloads nothing. */
async function node(survey: string, key: string): Promise<Uint8Array> {
  const dir = join(tmpdir(), 'wt6-ept', survey)
  const file = join(dir, `${key}.laz`)
  if (existsSync(file)) return readFileSync(file)
  const res = await fetchWithRetry(`${EPT}/${survey}/ept-data/${key}.laz`)
  if (!res.ok) throw new Error(`${survey} ${key}: HTTP ${res.status}`)
  const buf = new Uint8Array(await res.arrayBuffer())
  mkdirSync(dir, { recursive: true })
  writeFileSync(`${file}.part`, buf)
  renameSync(`${file}.part`, file)
  return buf
}

/** The nodes down to `depth` that touch a mercator box. */
async function nodesIn(survey: string, box: readonly [number, number, number, number], depth: number): Promise<string[]> {
  const { bounds: b } = await getJson<Ept>(`${EPT}/${survey}/ept.json`)
  const side = b[3] - b[0]
  const load = (key: string) => getJson<Record<string, number>>(`${EPT}/${survey}/ept-hierarchy/${key}.json`)
  const out: string[] = []
  const walk = async (d: number, x: number, y: number, z: number, had: Record<string, number>): Promise<void> => {
    const s = side / 2 ** d
    const x0 = b[0] + x * s
    const y0 = b[1] + y * s
    if (d > depth || x0 > box[2] || x0 + s < box[0] || y0 > box[3] || y0 + s < box[1]) return
    const key = `${d}-${x}-${y}-${z}`
    if (had[key] === undefined) return
    // -1 says the subtree is listed in a file of its own.
    const h = had[key] === -1 ? await load(key) : had
    if ((h[key] ?? 0) > 0) out.push(key)
    await Promise.all(
      [0, 1, 2, 3, 4, 5, 6, 7].map((i) => walk(d + 1, 2 * x + (i & 1), 2 * y + ((i >> 1) & 1), 2 * z + (i >> 2), h)),
    )
  }
  await walk(0, 0, 0, 0, await load('0-0-0-0'))
  return out
}

/**
 * The highest first return or vegetation point in each 1 m cell of `w`. Noise
 * classes and anything over `MAX_TREE_M` above the ground are dropped. The
 * survey's own ground points are checked against `g` before its trees are
 * believed: a wrong unit or datum fails here, not in a sun hour.
 */
export async function lidarCanopy(g: Grid, survey: string, w: Window, depth = EPT_DEPTH): Promise<Canopy | null> {
  const corner = (c: number, r: number) => mercator(gridLatLon(g, c, r))
  const [nw, ne, sw, se] = [corner(w.c0, w.r0), corner(w.c1, w.r0), corner(w.c0, w.r1), corner(w.c1, w.r1)]
  const box = [Math.min(nw.x, sw.x), Math.min(sw.y, se.y), Math.max(ne.x, se.x), Math.max(nw.y, ne.y)] as const
  const keys = await nodesIn(survey, box, depth)

  // Mercator to grid cells is affine to a few centimetres over this window.
  const [ax, ay, bx, by] = [ne.x - nw.x, ne.y - nw.y, sw.x - nw.x, sw.y - nw.y]
  const det = ax * by - bx * ay
  const wide = w.c1 - w.c0
  const tall = w.r1 - w.r0

  const top = new Float32Array(g.size * g.size).fill(Number.NaN)
  const ground: { c: number; r: number; z: number }[] = []
  const days = new Map<string, number>()
  let kept = 0
  let groundSeen = 0
  let overCanopy = 0
  let reachedGround = 0
  const laz = await createLazPerf()
  const read = (file: Uint8Array) => {
    const ptr = laz._malloc(file.length)
    laz.HEAPU8.set(file, ptr)
    const reader = new laz.LASZip()
    reader.open(ptr, file.length)
    if (reader.getPointFormat() > 5) throw new Error(`${survey}: LAS point format ${reader.getPointFormat()} is not read here`)
    const head = new DataView(file.buffer, file.byteOffset)
    const [sx, sy, sz, ox, oy, oz] = [131, 139, 147, 155, 163, 171].map((o) => head.getFloat64(o, true)) as [
      number, number, number, number, number, number,
    ]
    const at = laz._malloc(reader.getPointLength())
    const n = reader.getCount()
    for (let i = 0; i < n; i++) {
      reader.getPoint(at)
      // Made per point: a WASM heap that grows leaves an older view detached.
      const p = new DataView(laz.HEAPU8.buffer, at)
      const dx = p.getInt32(0, true) * sx + ox - nw.x
      const dy = p.getInt32(4, true) * sy + oy - nw.y
      const u = (dx * by - dy * bx) / det
      const v = (ax * dy - ay * dx) / det
      if (u < 0 || v < 0 || u >= 1 || v >= 1) continue
      const cls = p.getUint8(15) & 31
      if (NOISE.has(cls)) continue
      const c = w.c0 + Math.floor(u * wide)
      const r = w.r0 + Math.floor(v * tall)
      const z = p.getInt32(8, true) * sz + oz
      const bare = g.z[r * g.size + c] ?? Number.NaN
      if (cls === 2 && groundSeen++ % 50 === 0) ground.push({ c, r, z })
      if (!(z - bare <= MAX_TREE_M)) continue
      kept++
      const ret = p.getUint8(14) & 7
      const of = (p.getUint8(14) >> 3) & 7
      if (ret === of && of > 1) {
        overCanopy++
        if (cls === 2) reachedGround++
      }
      if (kept % 1000 === 0) {
        // Adjusted standard GPS time: seconds since 1980-01-06, less a billion.
        const day = new Date((p.getFloat64(20, true) + 1e9 - 18) * 1000 + Date.UTC(1980, 0, 6)).toISOString().slice(0, 10)
        days.set(day, (days.get(day) ?? 0) + 1)
      }
      if (ret !== 1 && (cls < 3 || cls > 5)) continue
      const k = r * g.size + c
      if (!(z <= (top[k] ?? Number.NaN))) top[k] = z
    }
    laz._free(at)
    reader.delete()
    laz._free(ptr)
  }
  let next = 0
  await Promise.all(
    Array.from({ length: 16 }, async () => {
      for (let key = keys[next++]; key !== undefined; key = keys[next++]) read(await node(survey, key))
    }),
  )
  // A survey that only grazes the window has no canopy to give; the caller says so.
  if (kept < MIN_POINTS_PER_M2 * wide * tall) return null

  const miss = (dc: number, dr: number) => {
    const d = ground.map((q) => q.z - (g.z[(q.r + dr) * g.size + q.c + dc] ?? Number.NaN)).filter(Number.isFinite)
    const mid = median(d)
    return { mid, spread: median(d.map((x) => Math.abs(x - mid))) }
  }
  const here = miss(0, 0)
  if (!(Math.abs(here.mid) < 0.5)) throw new Error(`${survey}: its ground is ${here.mid.toFixed(2)} m off the 1 m DEM`)
  let best = { dc: 0, dr: 0, spread: here.spread }
  for (let dr = -3; dr <= 3; dr++) {
    for (let dc = -3; dc <= 3; dc++) {
      const { spread } = miss(dc, dr)
      if (spread < best.spread) best = { dc, dr, spread }
    }
  }
  const area = wide * tall
  const total = [...days.values()].reduce((a, b) => a + b, 0)
  return {
    top,
    note: [
      `${keys.length} nodes, ${kept} points kept, ${(kept / area).toFixed(0)} per m²`,
      `ground against the 1 m DEM: median ${here.mid.toFixed(2)} m, spread ${here.spread.toFixed(2)} m; best fit ${best.dc} m east, ${best.dr} m south`,
      `flown ${[...days].sort().map(([d, n]) => `${d} (${((100 * n) / total).toFixed(0)}%)`).join(', ')}`,
      `last of several returns that reached the ground: ${((100 * reachedGround) / overCanopy).toFixed(0)}%`,
    ],
  }
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)] ?? Number.NaN
}

// ── Meta / WRI canopy height ──────────────────────────────────────────────────

const CHM = 'https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float'

/** These files are cut in one-row strips: the default block size asks for each row by itself. */
const STRIPS = { maxRanges: 0, blockSize: 2 ** 20 }

/** Bing quadkey of the zoom-9 tile Meta's files are cut on. */
export function quadkey({ lat, lon }: LatLon, zoom = 9): string {
  const m = mercator({ lat, lon })
  const half = Math.PI * MERC_R
  const x = Math.floor(((m.x + half) / (2 * half)) * 2 ** zoom)
  const y = Math.floor(((half - m.y) / (2 * half)) * 2 ** zoom)
  let key = ''
  for (let i = zoom - 1; i >= 0; i--) key += String(((x >> i) & 1) + 2 * ((y >> i) & 1))
  return key
}

/**
 * Meta's canopy height, whole metres, stood on the bare earth, and NaN under the
 * source image's cloud. **The mask reads the opposite way to Meta's readme**,
 * which has 0 as no data: 0 covers 99.97% of Red Wing's tile, with good heights
 * under it, so 0 is clear here and anything else is cloud.
 */
export async function metaCanopy(g: Grid, w: Window): Promise<Canopy> {
  const key = quadkey(g.centre)
  const img = await (await fromUrl(`${CHM}/chm/${key}.tif`, STRIPS)).getImage()
  const mask = await (await fromUrl(`${CHM}/msk/${key}.tif.msk`, STRIPS)).getImage()
  const [ox, oy] = img.getOrigin() as [number, number]
  const [rx, ry] = img.getResolution() as [number, number]
  const px = (c: number, r: number) => {
    const m = mercator(gridLatLon(g, c, r))
    return { x: Math.floor((m.x - ox) / rx), y: Math.floor((m.y - oy) / ry) }
  }
  const corners = [px(w.c0, w.r0), px(w.c1, w.r0), px(w.c0, w.r1), px(w.c1, w.r1)]
  const x0 = Math.min(...corners.map((p) => p.x)) - 1
  const y0 = Math.min(...corners.map((p) => p.y)) - 1
  const x1 = Math.max(...corners.map((p) => p.x)) + 2
  const y1 = Math.max(...corners.map((p) => p.y)) + 2
  if (x0 < 0 || y0 < 0 || x1 > img.getWidth() || y1 > img.getHeight()) throw new Error(`${key}: the window leaves the tile`)
  const window = [x0, y0, x1, y1]
  const [h] = (await img.readRasters({ window })) as unknown as [Uint8Array]
  const [cloud] = (await mask.readRasters({ window })) as unknown as [Uint8Array]
  const top = new Float32Array(g.size * g.size).fill(Number.NaN)
  for (let r = w.r0; r < w.r1; r++) {
    for (let c = w.c0; c < w.c1; c++) {
      const p = px(c + 0.5, r + 0.5)
      const i = (p.y - y0) * (x1 - x0) + p.x - x0
      if ((cloud[i] ?? 1) !== 0) continue
      top[r * g.size + c] = (g.z[r * g.size + c] ?? Number.NaN) + (h[i] ?? Number.NaN)
    }
  }
  return { top, note: [`tile ${key}`] }
}

// ── the surface ───────────────────────────────────────────────────────────────

/**
 * The ground with `canopy` stood on it inside `w`. An empty cell beside a read
 * one takes its highest neighbour. A cell with no reading near it is a gap, and
 * the two surfaces disagree there: `open` leaves it bare, `shut` stands a
 * `MAX_TREE_M` tree in it. Where both give a wall the same sun the gaps cannot
 * matter; where they do not, the wall's tree shade is withheld.
 */
export function treeSurface(g: Grid, w: Window, canopy: Canopy): { open: Grid; shut: Grid; gaps: number } {
  const open = Float32Array.from(g.z)
  const shut = Float32Array.from(g.z)
  let gaps = 0
  for (let r = w.r0; r < w.r1; r++) {
    for (let c = w.c0; c < w.c1; c++) {
      const k = r * g.size + c
      const bare = g.z[k] ?? Number.NaN
      // The two surfaces would agree on Terrarium's bare ground here, and pass as measured.
      if (Number.isNaN(bare)) throw new Error(`the bare earth has a hole at column ${c}, row ${r}: no tree shade from it`)
      let t = canopy.top[k] ?? Number.NaN
      if (Number.isNaN(t)) {
        let best = -Infinity
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const n = canopy.top[k + dr * g.size + dc] ?? Number.NaN
            if (n > best) best = n
          }
        }
        if (best > -Infinity) t = best
      }
      if (Number.isNaN(t)) {
        gaps++
        shut[k] = bare + MAX_TREE_M
      } else if (t > bare) {
        open[k] = t
        shut[k] = t
      }
    }
  }
  return { open: { ...g, z: open }, shut: { ...g, z: shut }, gaps }
}

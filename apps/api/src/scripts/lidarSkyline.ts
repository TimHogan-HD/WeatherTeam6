/**
 * The bare-earth lidar grid and the skyline walk, shared by `buildSunWalls.ts`
 * (which writes the committed skylines) and `compareTreeShade.ts` (which repeats
 * them with trees), so the two cannot differ in method. Build time only.
 */
import { inflateSync } from 'node:zlib'
import { fromUrl, type GeoTIFFImage } from 'geotiff'
import type { KnownCrag } from '@weatherteam6/types'
import { fetchWithRetry } from '../lib/weather/openMeteo.js'

export const DEG = Math.PI / 180
const EARTH_R = 6_371_000
/** Standard refraction coefficient: the curvature drop is scaled by 1 − k. */
const REFRACTION_K = 0.13
/** A climber's eye at the base. */
const EYE_M = 1.5
const HORIZON_KM = 20

const TNM =
  'https://tnmaccess.nationalmap.gov/api/v1/products?datasets=' +
  encodeURIComponent('Digital Elevation Model (DEM) 1 meter')

export type LatLon = { lat: number; lon: number }

// ── geometry ──────────────────────────────────────────────────────────────────

/** NAD83 / WGS84 lat-lon to UTM metres in `zone` (north). The two datums agree to a metre here. */
export function utm({ lat, lon }: LatLon, zone: number): { x: number; y: number } {
  const a = 6378137
  const f = 1 / 298.257222101
  const k0 = 0.9996
  const e2 = f * (2 - f)
  const ep2 = e2 / (1 - e2)
  const phi = lat * DEG
  const lam0 = (zone * 6 - 183) * DEG
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2)
  const T = Math.tan(phi) ** 2
  const C = ep2 * Math.cos(phi) ** 2
  const A = Math.cos(phi) * (lon * DEG - lam0)
  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 ** 2) / 64) * phi -
      ((3 * e2) / 8 + (3 * e2 ** 2) / 32) * Math.sin(2 * phi) +
      ((15 * e2 ** 2) / 256) * Math.sin(4 * phi))
  return {
    x: 500000 + k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T * T) * A ** 5) / 120),
    y: k0 * (M + N * Math.tan(phi) * ((A * A) / 2 + ((5 - T + 9 * C) * A ** 4) / 24)),
  }
}

/** The point `e` metres east and `n` north of `p`. Flat-earth, fine within a few km. */
export function offset(p: LatLon, e: number, n: number): LatLon {
  return { lat: p.lat + n / EARTH_R / DEG, lon: p.lon + e / EARTH_R / DEG / Math.cos(p.lat * DEG) }
}

export function metresBetween(a: LatLon, b: LatLon): number {
  return Math.hypot((a.lat - b.lat) * DEG * EARTH_R, (a.lon - b.lon) * DEG * EARTH_R * Math.cos(a.lat * DEG))
}

// ── Terrarium tiles, for the distant skyline ───────────────────────────────────

type Png = { w: number; px: Uint8Array; ch: number }

/** The PNGs Terrarium serves: 8-bit RGB or RGBA, not interlaced. */
function decodePng(buf: Buffer): Png {
  let p = 8
  let w = 0
  let h = 0
  let ch = 3
  const idat: Buffer[] = []
  while (p < buf.length) {
    const len = buf.readUInt32BE(p)
    const type = buf.toString('ascii', p + 4, p + 8)
    const data = buf.subarray(p + 8, p + 8 + len)
    if (type === 'IHDR') {
      w = data.readUInt32BE(0)
      h = data.readUInt32BE(4)
      ch = data[9] === 6 ? 4 : 3
    }
    if (type === 'IDAT') idat.push(data)
    p += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = w * ch
  const px = new Uint8Array(h * stride)
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)]
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? (px[y * stride + x - ch] ?? 0) : 0
      const b = y > 0 ? (px[(y - 1) * stride + x] ?? 0) : 0
      const c = x >= ch && y > 0 ? (px[(y - 1) * stride + x - ch] ?? 0) : 0
      let v = row[x] ?? 0
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const pp = a + b - c
        const pa = Math.abs(pp - a)
        const pb = Math.abs(pp - b)
        const pc = Math.abs(pp - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      px[y * stride + x] = v & 255
    }
  }
  return { w, px, ch }
}

const tiles = new Map<string, Promise<Png>>()

function tile(z: number, x: number, y: number): Promise<Png> {
  const key = `${z}/${x}/${y}`
  let got = tiles.get(key)
  if (got === undefined) {
    got = fetchWithRetry(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${key}.png`).then(async (res) => {
      if (!res.ok) throw new Error(`Terrarium tile ${key}: HTTP ${res.status}`)
      return decodePng(Buffer.from(await res.arrayBuffer()))
    })
    tiles.set(key, got)
  }
  return got
}

/** Terrarium elevation in metres, bilinear between pixel centres. */
export async function terrarium(p: LatLon, z: number): Promise<number> {
  const n = 2 ** z
  const fx = ((p.lon + 180) / 360) * n * 256
  const fy = ((1 - Math.log(Math.tan(p.lat * DEG) + 1 / Math.cos(p.lat * DEG)) / Math.PI) / 2) * n * 256
  const at = async (gx: number, gy: number) => {
    const t = await tile(z, Math.floor(gx / 256), Math.floor(gy / 256))
    const i = ((gy % 256) * t.w + (gx % 256)) * t.ch
    return (t.px[i] ?? 0) * 256 + (t.px[i + 1] ?? 0) + (t.px[i + 2] ?? 0) / 256 - 32768
  }
  const x0 = Math.floor(fx - 0.5)
  const y0 = Math.floor(fy - 0.5)
  const tx = fx - 0.5 - x0
  const ty = fy - 0.5 - y0
  const [a, b, c, d] = await Promise.all([at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)])
  return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty
}

// ── lidar ─────────────────────────────────────────────────────────────────────

/** A square of 1 m lidar centred on `centre`, rows north to south. NaN where no file had data. */
export type Grid = { centre: LatLon; zone: number; x0: number; y0: number; size: number; z: Float32Array }

type TnmItem = { title: string; downloadURL: string; publicationDate: string }

function utmZoneOf(img: GeoTIFFImage): number | null {
  const code = (img.getGeoKeys() as { ProjectedCSTypeGeoKey?: number }).ProjectedCSTypeGeoKey
  // EPSG 269xx is NAD83 / UTM zone xx north, the projection 3DEP's 1 m tiles use.
  return code !== undefined && code > 26900 && code < 26961 ? code - 26900 : null
}

export async function readLidar(crag: KnownCrag, centre: LatLon, half: number): Promise<Grid> {
  const { south, north, west, east } = crag.bbox
  const res = await fetchWithRetry(`${TNM}&bbox=${west},${south},${east},${north}&max=50&outputFormat=JSON`)
  if (!res.ok) throw new Error(`National Map products: HTTP ${res.status}`)
  const items = ((await res.json()) as { items: TnmItem[] }).items
    .filter((i) => i.downloadURL.endsWith('.tif'))
    .sort((a, b) => b.publicationDate.localeCompare(a.publicationDate))
  if (items.length === 0) throw new Error(`${crag.slug}: no 1 m lidar listed`)

  const size = Math.round(2 * half)
  const z = new Float32Array(size * size).fill(Number.NaN)
  let zone: number | null = null
  let x0 = 0
  let y0 = 0
  for (const item of items) {
    const img = await (await fromUrl(item.downloadURL)).getImage()
    const itemZone = utmZoneOf(img)
    const [rx, ry] = img.getResolution()
    if (itemZone === null || rx !== 1 || ry !== -1) {
      console.log(`  skip ${item.title}: not 1 m NAD83 UTM`)
      continue
    }
    if (zone === null) {
      zone = itemZone
      const p = utm(centre, zone)
      x0 = Math.floor(p.x - half)
      y0 = Math.floor(p.y + half)
    } else if (itemZone !== zone) {
      console.log(`  skip ${item.title}: zone ${itemZone}, not ${zone}`)
      continue
    }
    const [ox, oy] = img.getOrigin() as [number, number]
    const c0 = Math.round(x0 - ox)
    const r0 = Math.round(oy - y0)
    const [band] = (await img.readRasters({ window: [c0, r0, c0 + size, r0 + size], fillValue: -9999 })) as unknown as [
      Float32Array,
    ]
    let filled = 0
    for (let i = 0; i < z.length; i++) {
      const v = band[i] ?? -9999
      if (Number.isNaN(z[i] ?? 0) && v > -1000) {
        z[i] = v
        filled++
      }
    }
    console.log(`  ${item.title}: ${filled} cells`)
    if (!z.some((v) => Number.isNaN(v))) break
  }
  if (zone === null) throw new Error(`${crag.slug}: no usable lidar file`)
  return { centre, zone, x0, y0, size, z }
}

export function cell(g: Grid, c: number, r: number): number {
  return c < 0 || r < 0 || c >= g.size || r >= g.size ? Number.NaN : (g.z[r * g.size + c] ?? Number.NaN)
}

/** Lidar elevation at a point, bilinear, or null off the grid or in a gap. */
export function lidarAt(g: Grid, p: LatLon): number | null {
  const u = utm(p, g.zone)
  const c = u.x - g.x0 - 0.5
  const r = g.y0 - u.y - 0.5
  const ci = Math.floor(c)
  const ri = Math.floor(r)
  const tx = c - ci
  const ty = r - ri
  const v =
    cell(g, ci, ri) * (1 - tx) * (1 - ty) +
    cell(g, ci + 1, ri) * tx * (1 - ty) +
    cell(g, ci, ri + 1) * (1 - tx) * ty +
    cell(g, ci + 1, ri + 1) * tx * ty
  return Number.isFinite(v) ? v : null
}

/** A cell's centre as lat-lon, through its offset from the grid's centre. */
export function cellLatLon(g: Grid, c: number, r: number): LatLon {
  const p = utm(g.centre, g.zone)
  return offset(g.centre, g.x0 + c + 0.5 - p.x, g.y0 - r - 0.5 - p.y)
}

// ── skyline ───────────────────────────────────────────────────────────────────

/**
 * The height above level, in degrees, of whatever stands on each azimuth from
 * the eye at `foot`. The eye always stands on the ground (`g`); `surface` is
 * what the rays meet, the ground itself unless a caller passes one with trees.
 * A `surface` must be complete wherever `g` is: a hole in it reads Terrarium's
 * bare ground, which is no shade. `eyeM` is the eye's height over the foot.
 */
export async function skyline(
  g: Grid,
  foot: LatLon,
  half: number,
  surface: Grid = g,
  eyeM = EYE_M,
): Promise<number[]> {
  const footZ = lidarAt(g, foot)
  if (footZ === null) throw new Error(`no lidar at the foot ${foot.lat}, ${foot.lon}`)
  const eye = footZ + eyeM
  const out: number[] = []
  for (let az = 0; az < 360; az++) {
    let best = -90
    for (let d = 3; d <= HORIZON_KM * 1000; d += d < half ? 2 : d < 6000 ? 60 : 150) {
      const p = offset(foot, d * Math.sin(az * DEG), d * Math.cos(az * DEG))
      const h = (d < half ? lidarAt(surface, p) : null) ?? (await terrarium(p, d < 2000 ? 15 : 12))
      const drop = ((d * d) / (2 * EARTH_R)) * (1 - REFRACTION_K)
      best = Math.max(best, Math.atan2(h - eye - drop, d) / DEG)
    }
    out.push(Math.round(best * 10) / 10)
  }
  return out
}

/**
 * Regenerates `packages/types/src/sunWallsData.ts` — the cliff faces and
 * skylines behind the Crag tab's wall sun hours (#415) — for every
 * `KNOWN_CRAGS` entry with `sun_confirmed`.
 *
 *   npm run sun:walls --workspace=apps/api
 *
 * **Computed once and committed, never at request time:** a skyline reads
 * millions of elevation samples, and the client then needs only the sun's
 * position against 360 numbers. Re-run it when a crag gains `sun_confirmed`.
 *
 * Per crag:
 * 1. **USGS 1 m lidar** (3DEP, public domain) over the crag's box plus a
 *    margin. Every file the National Map lists is read and merged, newest
 *    first, because the first file listed can be blank over a crag (Sandstone's
 *    was, 2026-10-27).
 * 2. **Faces**: cells steeper than `FACE_SLOPE_DEG`, grouped while their facing
 *    stays within one compass point, kept when big and tall enough and within
 *    `NEAR_GUIDEBOOK_M` of an OpenBeta wall — one face per wall name, the
 *    nearest. OpenBeta's points are wrong on the ground (owner, 2026-09-29), so
 *    the name is a pointer; the owner chose to show every face under it
 *    (2026-10-27).
 * 3. **The foot**: walk out from the face's middle the way it faces until the
 *    ground flattens. Its height is the input that matters most — Google's
 *    237 m at Winter Wall was 25 m low, and that flipped an afternoon from shade
 *    to sun.
 * 4. **The skyline** from 1.5 m above the foot: lidar out to the window's edge,
 *    then AWS Terrarium tiles (the map's own terrain source) to 20 km, with
 *    earth curvature and standard refraction.
 */
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { KNOWN_CRAGS, type KnownCrag, type SunWall, type SunWalls } from '@weatherteam6/types'
import { mnGuidebook } from '../lib/guidebook/guidebookMn.js'
import { fetchWithRetry } from '../lib/weather/openMeteo.js'
import { cell, cellLatLon, DEG, lidarAt, metresBetween, offset, readLidar, skyline, type Grid, type LatLon } from './lidarSkyline.js'

/** Margin around the crag's box read from lidar, and the least half-width read, in metres. */
const MARGIN_M = 300
const MIN_HALF_M = 600
/** Steeper than this over 2 m is cliff. */
const FACE_SLOPE_DEG = 60
/** A face is at least this many square metres of cliff... */
const MIN_FACE_CELLS = 40
/** ...and this tall. */
const MIN_FACE_HEIGHT_M = 6
/** A face further than this from every OpenBeta wall is not a climbing wall here. */
const NEAR_GUIDEBOOK_M = 200
/** The ground has flattened once it drops less than this slope per metre. */
const FOOT_SLOPE_DEG = 30

// ── faces ─────────────────────────────────────────────────────────────────────

type Face = { cells: number[]; aspectDeg: number; mid: LatLon; heightM: number }

function findFaces(g: Grid): Face[] {
  const n = g.size
  const sector = new Int8Array(n * n).fill(-1)
  const aspect = new Float32Array(n * n)
  for (let r = 1; r < n - 1; r++) {
    for (let c = 1; c < n - 1; c++) {
      const gx = (cell(g, c + 1, r) - cell(g, c - 1, r)) / 2
      const gy = (cell(g, c, r - 1) - cell(g, c, r + 1)) / 2
      if (!Number.isFinite(gx) || !Number.isFinite(gy)) continue
      if (Math.atan(Math.hypot(gx, gy)) / DEG < FACE_SLOPE_DEG) continue
      const asp = (Math.atan2(-gx, -gy) / DEG + 360) % 360
      aspect[r * n + c] = asp
      sector[r * n + c] = Math.round(asp / 22.5) % 16
    }
  }

  const seen = new Uint8Array(n * n)
  const faces: Face[] = []
  for (let i = 0; i < n * n; i++) {
    const s = sector[i] ?? -1
    if (s < 0 || seen[i] === 1) continue
    const stack = [i]
    const cells: number[] = []
    seen[i] = 1
    while (stack.length > 0) {
      const j = stack.pop() as number
      cells.push(j)
      const c = j % n
      const r = Math.floor(j / n)
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (c + dc < 0 || c + dc >= n || r + dr < 0 || r + dr >= n) continue
          const k = (r + dr) * n + c + dc
          const sk = sector[k] ?? -1
          if (seen[k] === 1 || sk < 0) continue
          const d = Math.abs(sk - s) % 16
          if (Math.min(d, 16 - d) <= 1) {
            seen[k] = 1
            stack.push(k)
          }
        }
      }
    }
    if (cells.length < MIN_FACE_CELLS) continue
    let sx = 0
    let sy = 0
    let sc = 0
    let sr = 0
    let lo = Infinity
    let hi = -Infinity
    for (const j of cells) {
      const a = (aspect[j] ?? 0) * DEG
      sx += Math.sin(a)
      sy += Math.cos(a)
      sc += j % n
      sr += Math.floor(j / n)
      lo = Math.min(lo, g.z[j] ?? lo)
      hi = Math.max(hi, g.z[j] ?? hi)
    }
    faces.push({
      cells,
      aspectDeg: (Math.atan2(sx, sy) / DEG + 360) % 360,
      mid: cellLatLon(g, sc / cells.length, sr / cells.length),
      heightM: hi - lo,
    })
  }
  return faces.filter((f) => f.heightM >= MIN_FACE_HEIGHT_M)
}

/** Walk out from the face the way it looks until the ground stops falling steeply. */
function footOf(g: Grid, face: Face): LatLon {
  const step = { e: Math.sin(face.aspectDeg * DEG), n: Math.cos(face.aspectDeg * DEG) }
  let foot = face.mid
  let prev = lidarAt(g, foot) ?? 0
  for (let s = 1; s <= 40; s++) {
    const p = offset(face.mid, s * step.e, s * step.n)
    const h = lidarAt(g, p)
    if (h === null) break
    foot = p
    if (prev - h < Math.tan(FOOT_SLOPE_DEG * DEG)) break
    prev = h
  }
  return foot
}

// ── per crag ──────────────────────────────────────────────────────────────────

/** Roped rock: a route that is not a boulder problem or ice. */
const ROPED_ROCK: ReadonlySet<string> = new Set(['tr', 'trad', 'sport', 'aid'])

/**
 * OpenBeta's walls near the crag: areas with a point, no sub-area, and at least
 * one roped rock route. Sandstone's ice park lists walls with no routes beside
 * the rock walls, and a boulder has no one face to time (owner, 2026-11-16:
 * only the rock walls).
 */
function guidebookWalls(centre: LatLon, half: number): { name: string; at: LatLon }[] {
  const parents = new Set(mnGuidebook().map((a) => a.parent))
  return mnGuidebook().flatMap((a) =>
    a.lat === null ||
    a.lon === null ||
    parents.has(a.id) ||
    !a.routes.some((r) => r.kinds.some((k) => ROPED_ROCK.has(k))) ||
    metresBetween(centre, { lat: a.lat, lon: a.lon }) > half * 1.5
      ? []
      : [{ name: a.name, at: { lat: a.lat, lon: a.lon } }],
  )
}

async function wallsFor(crag: KnownCrag): Promise<SunWall[]> {
  const { south, north, west, east } = crag.bbox
  const centre = { lat: (south + north) / 2, lon: (west + east) / 2 }
  const half = Math.max(MIN_HALF_M, metresBetween({ lat: south, lon: west }, { lat: north, lon: east }) / 2 + MARGIN_M)
  const named = guidebookWalls(centre, half)
  if (named.length === 0) throw new Error(`${crag.slug}: no OpenBeta walls near it`)

  const g = await readLidar(crag, centre, half)
  const nearest = new Map<string, { face: Face; d: number }>()
  for (const face of findFaces(g)) {
    const pick = named
      .map((w) => ({ name: w.name, d: metresBetween(w.at, face.mid) }))
      .sort((a, b) => a.d - b.d)[0]
    if (pick === undefined || pick.d > NEAR_GUIDEBOOK_M) continue
    const had = nearest.get(pick.name)
    if (had === undefined || pick.d < had.d) nearest.set(pick.name, { face, d: pick.d })
  }

  const walls: SunWall[] = []
  for (const [name, { face, d }] of [...nearest].sort(([a], [b]) => a.localeCompare(b))) {
    const foot = footOf(g, face)
    console.log(`  ${name}: faces ${face.aspectDeg.toFixed(0)}°, ${face.heightM.toFixed(0)} m, ${d.toFixed(0)} m from its OpenBeta point`)
    walls.push({
      name,
      aspect_deg: Math.round(face.aspectDeg),
      height_m: Math.round(face.heightM),
      foot: { lat: Number(foot.lat.toFixed(5)), lon: Number(foot.lon.toFixed(5)) },
      horizon_deg: await skyline(g, foot, half),
    })
  }
  return walls
}

/** The crag's IANA zone, from Open-Meteo's own answer — the zone every forecast here is read in. */
async function timeZoneOf(crag: KnownCrag): Promise<string> {
  const lat = (crag.bbox.south + crag.bbox.north) / 2
  const lon = (crag.bbox.west + crag.bbox.east) / 2
  const res = await fetchWithRetry(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=1&daily=sunrise`,
  )
  const zone = res.ok ? ((await res.json()) as { timezone?: string }).timezone : undefined
  if (zone === undefined) throw new Error(`${crag.slug}: no time zone (HTTP ${res.status})`)
  return zone
}

async function main(): Promise<void> {
  const out: Record<string, SunWalls> = {}
  const computed = new Date().toISOString().slice(0, 10)
  for (const crag of KNOWN_CRAGS.filter((c) => c.sun_confirmed === true)) {
    console.log(crag.name)
    out[crag.slug] = { time_zone: await timeZoneOf(crag), computed, walls: await wallsFor(crag) }
  }

  const body = Object.entries(out)
    .map(([slug, s]) => {
      const walls = s.walls.map((w) => `      ${JSON.stringify(w)},`).join('\n')
      return `  ${JSON.stringify(slug)}: {\n    time_zone: ${JSON.stringify(s.time_zone)},\n    computed: ${JSON.stringify(s.computed)},\n    walls: [\n${walls}\n    ],\n  },`
    })
    .join('\n')
  const file = `/**
 * The cliff faces and skylines behind the Crag tab's wall sun hours
 * (#415), for every \`KNOWN_CRAGS\` entry with \`sun_confirmed\`. Generated by
 * \`npm run sun:walls\` (\`apps/api\`) from USGS 3DEP 1 m lidar (public domain)
 * and AWS Terrarium tiles — do not edit by hand. \`SunWall\` says what each field is.
 */
import type { SunWalls } from './sun.js'

export const SUN_WALLS: Readonly<Record<string, SunWalls>> = {
${body}
}
`
  const target = fileURLToPath(new URL('../../../../packages/types/src/sunWallsData.ts', import.meta.url))
  writeFileSync(target, file)
  console.log(`wrote ${target}`)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})

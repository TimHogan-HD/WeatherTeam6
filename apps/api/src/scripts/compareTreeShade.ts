/**
 * How much sun Red Wing's walls lose to trees, by two canopy sources, against
 * the bare-earth skylines the app ships and the owner's `tree_shaded` list.
 *
 *   npm run compare:tree-shade --workspace=apps/api
 *
 * **Research only: it writes nothing the app reads.** `sunWallsData.ts`,
 * `KnownCrag.tree_shaded` and every score are untouched, and the owner's list
 * wins where it and this disagree.
 *
 * Each `SUN_WALLS` face keeps its committed foot and facing. Its skyline is
 * walked again by `buildSunWalls.ts`'s own `skyline`, over the bare earth, over
 * the 3DEP point cloud's highest returns, and over Meta's canopy height stood on
 * the bare earth. **A canopy is a solid column from its top to the ground here**,
 * so a wall under trees reads the most shade those trees could give, not the
 * light that comes through or under them.
 *
 * Trees are read within `WINDOW_M` of the walls' feet and nowhere else. Point
 * cloud tiles are kept in the temp directory (about 180 MB; `-- --depth 11`
 * reads a denser level of the point cloud, about four times as much).
 */
import {
  knownCragBySlug,
  localDayInstants,
  sunSpans,
  sunWallsFor,
  type SunWall,
} from '@weatherteam6/types'
import { EPT_DEPTH, lidarCanopy, metaCanopy, treeSurface, type Canopy, type Window } from './canopySurface.js'
import { metresBetween, readLidar, skyline, utm, type Grid } from './lidarSkyline.js'

const CRAG = 'red-wing'
/** How far past the walls' feet trees are read: a 25 m tree this far off stands under 5° high. */
const WINDOW_M = 300
/** As `buildSunWalls.ts` reads it, so the bare-earth walk is the same walk. */
const MARGIN_M = 300
const MIN_HALF_M = 600

/** Asked in this order; the first to cover the window is used. The Wisconsin survey only grazes it. */
const SURVEYS = ['WI_StWide_2_Pierce_2021', 'MN_GoodhueCo_1_2020'] as const

const DAYS = [
  { label: 'Summer solstice', ymd: '2026-06-21' },
  { label: 'Equinox', ymd: '2026-03-20' },
  { label: 'Winter solstice', ymd: '2026-12-21' },
] as const

function sunHours(wall: SunWall, horizon: readonly number[], ymd: string, zone: string): number {
  const spans = sunSpans({ ...wall, horizon_deg: horizon }, localDayInstants(ymd, zone))
  return spans.reduce((sum, s) => sum + (s.to - s.from), 0) / 3_600_000
}

/** Sun hours on each of `DAYS`; null where a hole in the canopy data could change the answer. */
type Hours = (number | null)[]

async function main(): Promise<void> {
  const asked = process.argv.indexOf('--depth')
  const depth = asked === -1 ? EPT_DEPTH : Number(process.argv[asked + 1])
  if (!Number.isInteger(depth) || depth < 1) throw new Error('--depth takes a whole number')
  const crag = knownCragBySlug(CRAG)
  const sun = sunWallsFor(CRAG)
  if (crag === null || sun === null) throw new Error(`${CRAG} has no skylines`)
  const listed = new Set(crag.tree_shaded ?? [])

  const { south, north, west, east } = crag.bbox
  const centre = { lat: (south + north) / 2, lon: (west + east) / 2 }
  const half = Math.max(MIN_HALF_M, metresBetween({ lat: south, lon: west }, { lat: north, lon: east }) / 2 + MARGIN_M)
  const g: Grid = await readLidar(crag, centre, half)

  const feet = sun.walls.map((w) => utm(w.foot, g.zone))
  const cols = feet.map((p) => p.x - g.x0)
  const rows = feet.map((p) => g.y0 - p.y)
  const window: Window = {
    c0: Math.max(0, Math.floor(Math.min(...cols) - WINDOW_M)),
    r0: Math.max(0, Math.floor(Math.min(...rows) - WINDOW_M)),
    c1: Math.min(g.size, Math.ceil(Math.max(...cols) + WINDOW_M)),
    r1: Math.min(g.size, Math.ceil(Math.max(...rows) + WINDOW_M)),
  }
  console.log(`Trees read over ${window.c1 - window.c0} × ${window.r1 - window.r0} m`)

  const canopies: { label: string; canopy: Canopy }[] = []
  for (const survey of SURVEYS) {
    const canopy = await lidarCanopy(g, survey, window, depth)
    if (canopy === null) {
      console.log(`${survey}: does not cover the window`)
      continue
    }
    canopies.push({ label: `lidar ${survey}`, canopy })
    break
  }
  canopies.push({ label: 'Meta canopy height', canopy: await metaCanopy(g, window) })

  const surfaces = canopies.map(({ label, canopy }) => {
    const s = treeSurface(g, window, canopy)
    console.log(`${label}: ${canopy.note.join('; ')}; ${s.gaps} cells with no reading`)
    return { label, ...s }
  })

  /** Every source's hours with the eye at `eyeM(wall)`, or the script's own eye height. */
  const measure = async (wall: SunWall, eyeM?: number): Promise<Hours[]> => {
    const hours = (h: readonly number[]) => DAYS.map((d) => sunHours(wall, h, d.ymd, sun.time_zone))
    const out: Hours[] = [hours(await skyline(g, wall.foot, half, g, eyeM))]
    for (const s of surfaces) {
      const open = hours(await skyline(g, wall.foot, half, s.open, eyeM))
      const shut = hours(await skyline(g, wall.foot, half, s.shut, eyeM))
      out.push(open.map((v, i) => (v === shut[i] ? v : null)))
    }
    return out
  }

  const cellText = (v: number | null | undefined) => (v === null || v === undefined ? 'withheld' : v.toFixed(1))
  const sources = ['bare', ...surfaces.map((s) => s.label.split(' ')[0] ?? s.label)].join(' / ')
  const table = async (title: string, eyeOf: (w: SunWall) => number | undefined) => {
    console.log(`\n### ${title}\n\nSun hours, ${sources}\n`)
    console.log(`| Wall | Faces | Owner's list | ${DAYS.map((d) => d.label).join(' | ')} |`)
    console.log(`| --- | --- | --- | ${DAYS.map(() => '---').join(' | ')} |`)
    for (const wall of sun.walls) {
      const all = await measure(wall, eyeOf(wall))
      const days = DAYS.map((_, i) => all.map((h) => cellText(h[i])).join(' / '))
      console.log(`| ${wall.name} | ${wall.aspect_deg}° | ${listed.has(wall.name) ? 'trees' : ''} | ${days.join(' | ')} |`)
    }
  }

  console.log('\nBare earth walked again, against the committed skylines (sun hours apart, worst day):')
  for (const wall of sun.walls) {
    const again = await skyline(g, wall.foot, half)
    const apart = DAYS.map((d) =>
      Math.abs(sunHours(wall, again, d.ymd, sun.time_zone) - sunHours(wall, wall.horizon_deg, d.ymd, sun.time_zone)),
    )
    console.log(`  ${wall.name}: ${Math.max(...apart).toFixed(2)} h`)
  }

  await table('At the foot, as the app measures it', () => undefined)
  await table('Half way up the wall', (w) => w.height_m / 2)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})

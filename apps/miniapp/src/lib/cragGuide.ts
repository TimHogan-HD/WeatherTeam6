import {
  GRADE_BANDS,
  bandCounts,
  gradeBand,
  gradeSortKey,
  type GradeBand,
  type Guidebook,
  type GuidebookRoute,
  type RouteKind,
} from '@weatherteam6/types'

/**
 * The Crag tab's guidebook figures (WT6 UI Fix mockup, owner 2026-12-06):
 * routes and walls counted, routes by type, routes by grade, and each wall's
 * one line. All from the OpenBeta snapshot, which records far less than a
 * guidebook page implies (`packages/types/src/guidebook.ts`): a route with no
 * grade is counted as a route and left out of the grades, never guessed into one.
 */

/** Every route at the crag once: a route sits in its wall's subtree and may sit in a parent wall's too. */
export function uniqueRoutes(guidebook: Guidebook): GuidebookRoute[] {
  const byId = new Map<string, GuidebookRoute>()
  for (const wall of guidebook.walls) for (const route of wall.routes) byId.set(route.id, route)
  return [...byId.values()]
}

/** The types the tab names, in the mockup's order. Aid, ice and mixed are rare here and folded into the total only. */
const KIND_LABEL: readonly [RouteKind, string][] = [
  ['sport', 'Sport'],
  ['trad', 'Trad'],
  ['tr', 'Top rope'],
  ['boulder', 'Boulder'],
]

export type CragStat = { label: string; count: number }

/**
 * Routes, walls, then each type with at least one route. A route can be more
 * than one type, so the types can add up past the total; `multiType` says when.
 */
export function cragStats(guidebook: Guidebook): { stats: CragStat[]; multiType: boolean } {
  const routes = uniqueRoutes(guidebook)
  const walls = guidebook.walls.filter((w) => w.routes.length > 0).length
  const kinds = KIND_LABEL.map(([kind, label]) => ({ label, count: routes.filter((r) => r.kinds.includes(kind)).length })).filter(
    (s) => s.count > 0,
  )
  return {
    stats: [{ label: 'Routes', count: routes.length }, ...(walls > 0 ? [{ label: 'Walls', count: walls }] : []), ...kinds],
    multiType: routes.some((r) => KIND_LABEL.filter(([k]) => r.kinds.includes(k)).length > 1),
  }
}

/** Routes per grade band. Boulder only where there is one; every roped band always, so a gap reads as none. */
export function gradeBars(guidebook: Guidebook): { band: GradeBand; count: number }[] {
  const counts = bandCounts(uniqueRoutes(guidebook))
  return GRADE_BANDS.filter((b) => b !== 'boulder' || counts.boulder > 0).map((band) => ({ band, count: counts[band] }))
}

/** `5.10` from `5.10c`, `V4` from `V4-5`: the grade without its letter or range, as the wall line prints it. */
function shortGrade(route: GuidebookRoute): string | null {
  if (gradeBand(route) === 'boulder') return /^V(\d+|-?easy)/i.exec(route.vscale ?? '')?.[0] ?? null
  return /^5\.\d+/.exec(route.yds?.trim() ?? '')?.[0] ?? null
}

/**
 * A wall's routes and the span of their grades: `14 routes · 5.6–5.11`, or
 * `1 route · 5.8`, or `3 routes` when none is graded. Null with no routes.
 */
export function wallRoutesLine(routes: readonly GuidebookRoute[]): string | null {
  if (routes.length === 0) return null
  const count = `${routes.length} ${routes.length === 1 ? 'route' : 'routes'}`
  const graded = routes
    .map((r) => ({ key: gradeSortKey(r), label: shortGrade(r) }))
    .filter((g): g is { key: number; label: string } => g.key !== null && g.label !== null)
    .sort((a, b) => a.key - b.key)
  const lo = graded[0]
  const hi = graded[graded.length - 1]
  if (lo === undefined || hi === undefined) return count
  return lo.label === hi.label ? `${count} · ${lo.label}` : `${count} · ${lo.label}–${hi.label}`
}

import { bottomNav } from '@weatherteam6/design/tokens'

export type NavTab = (typeof bottomNav.tabs)[number]
export type SectionKey = NavTab['key']

/**
 * Which section a path belongs to, and whether the bar shows over it.
 *
 * A saved location and its guidebook screens are inside Conditions, which is
 * where they are opened from. `/add`, `/feedback`, `/welcome` and a location's
 * editor are tasks you finish and leave (`miniapp-design-v1.md` §2), so they carry their
 * own back control and no bar; `null` is that answer. Anything unrecognised is
 * Conditions, because `App` sends an unknown path to `/`.
 */
export function sectionFor(pathname: string): SectionKey | null {
  if (
    pathname === '/add' ||
    pathname === '/feedback' ||
    pathname === '/trips/new' ||
    pathname === '/welcome' ||
    /^\/(location|trips)\/[^/]+\/edit$/.test(pathname)
  ) {
    return null
  }
  for (const tab of bottomNav.tabs) {
    if (tab.route !== '/' && (pathname === tab.route || pathname.startsWith(`${tab.route}/`))) return tab.key
  }
  return 'conditions'
}

/**
 * Whether the app bar gives way to a crag's own dock (owner, 2026-10-19): only on
 * a saved location's own screen, which is opened from the list and left by back,
 * and its walls and routes, which open inside its Crag tab (Phase 4a). Its
 * editor has no bar at all.
 */
export function barGivesWay(pathname: string): boolean {
  return /^\/location\/[^/]+(\/wall\/[^/]+(\/route\/[^/]+)?)?\/?$/.test(pathname)
}

/** A section's first screen: the path its tab opens. */
export function isSectionRoot(pathname: string): boolean {
  return bottomNav.tabs.some((t) => t.route === pathname)
}

/**
 * Where a screen opens, given the scroll position it was last left at.
 *
 * A section's first screen keeps its place however you come back to it, as a
 * phone app's tabs do: the list after a location, by the lit tab or by the
 * phone's back. Any other screen keeps its place only on back (`POP`) and
 * otherwise opens at its top, so a wall opened from far down the Crag tab
 * does not land halfway down its own route list.
 */
export function arrivalScrollY(pathname: string, navigation: 'POP' | 'PUSH' | 'REPLACE', saved: number | undefined): number {
  if (saved === undefined) return 0
  return navigation === 'POP' || isSectionRoot(pathname) ? saved : 0
}

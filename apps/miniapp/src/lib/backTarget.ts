/**
 * Where "back" goes, as data rather than as three copies of an `if`.
 *
 * Until Phase 2 of the leave-Telegram migration (PR #169) this was Telegram's
 * `BackButton`, registered per route by `useBackButton`. There is no
 * `BackButton` in an ordinary browser, so the in-app arrow that
 * `miniapp-design-v1.md` §2 and §8 forbade is now required — but the per-route
 * table in §2 is unchanged and is what this encodes:
 *
 * | Route | Back |
 * | --- | --- |
 * | `/` list | hidden |
 * | `/location/:id` | `/` — or `/map` when a pin opened it |
 * | `/add` search | `/` — or the trip form it was opened from |
 * | `/add` save form | the search or browse level it was picked from, intact |
 * | `/add` save form opened from the map | `/map` |
 * | `/add` browsing a state | one level up; the state list returns to the search |
 * | `/feedback` | the trip it was opened from, else the location, else `/` |
 * | `/location/:id/edit` | that location |
 * | `/trips/new`, `/trips/:tripId` | `/trips` |
 * | `/trips/:tripId/crag/:locationId`, `/trips/:tripId/edit` | that trip |
 *
 * A saved location's back returns to the list, or to the map when a pin opened
 * it (hybrid look, owner 2026-10-19): the app bar slides away while a crag is
 * open, so back is the only way out. Its walls and routes open inside its Crag
 * tab (Phase 4a), so back from one leaves the crag too; the crumb at the top
 * of a wall or route is what steps up a level. A tab
 * change is state inside the route, so the old Hourly-to-Daily step is the
 * Daily tab.
 *
 * The add save form is not a navigation at all: it is state inside `/add`, and
 * sending it to a URL discards the search the user can see on screen. That is
 * why this returns an *action* rather than a path — a function returning
 * `string | null` cannot express it.
 *
 * Pure on purpose. `vitest.config.ts` is `environment: 'node'` with no DOM and
 * components are checked with `renderToStaticMarkup`, so each decision is
 * reachable by a test only if it is separable from the click that triggers it.
 */

import type { DetailTab } from '../components/DetailView.js'

/** Which screen the user is looking at, including the in-route state back must see. */
export type BackContext =
  | { route: 'list' }
  | { route: 'add'; confirming: boolean; browsing: boolean; fromMap: boolean; forTrip: string | null }
  | { route: 'feedback'; fromLocationId: string | null; fromTripId?: string | null }
  | { route: 'location'; fromMap: boolean }
  | { route: 'edit'; locationId: string }
  | { route: 'tripNew' }
  | { route: 'trip' }
  | { route: 'tripCrag'; tripId: string }
  | { route: 'tripEdit'; tripId: string }

/**
 * `null` means no back affordance at all — the list is the root, and the app
 * has nowhere above it to go. It is not "go to `/`"; rendering a control that
 * navigates to the screen already showing is the second-affordance bug §2
 * describes, just with the destination wrong instead of the count.
 */
export type Navigate = { kind: 'navigate'; to: string }
export type AddBack = Navigate | { kind: 'closeSaveForm' } | { kind: 'browseUp' }

export type BackAction = null | AddBack

/**
 * Overloaded so each route is handed **only the actions it can receive**, and
 * the `if`/`switch` at the call site is therefore exhaustive without saying so.
 *
 * The single-signature version returned the whole union, so a route's dispatch
 * ended in an `if` that silently did nothing for any kind it did not know
 * about. Adding a fourth action would have compiled everywhere and produced a
 * back control that looks ordinary and does not respond — the failure class
 * this repo keeps finding, where correct-looking code says nothing at all. With
 * these signatures it is a type error in the route that has not been updated.
 */
export function backTarget(context: { route: 'list' }): null
export function backTarget(context: {
  route: 'add'
  confirming: boolean
  browsing: boolean
  fromMap: boolean
  /** The trip form's path when a trip's "Add a crag" opened the search, else null. */
  forTrip: string | null
}): AddBack
export function backTarget(context: {
  route: 'feedback'
  fromLocationId: string | null
  /** An ended trip's "How was it?" opened the check (`checkInPath`). */
  fromTripId?: string | null
}): Navigate
export function backTarget(context: {
  route: 'location'
  /** The map's pin opened the crag (`OPENED_FROM_MAP` in the router state). */
  fromMap: boolean
}): Navigate
export function backTarget(context: { route: 'edit'; locationId: string }): Navigate
export function backTarget(context: { route: 'tripNew' }): Navigate
export function backTarget(context: { route: 'trip' }): Navigate
export function backTarget(context: { route: 'tripCrag'; tripId: string }): Navigate
export function backTarget(context: { route: 'tripEdit'; tripId: string }): Navigate
export function backTarget(context: BackContext): BackAction {
  switch (context.route) {
    case 'list':
      return null
    case 'add':
      // A point long-pressed on the map opened the form directly, with no
      // search behind it to return to.
      if (context.confirming && context.fromMap) return { kind: 'navigate', to: '/map' }
      // The save form closes first, onto the browse level it was picked from.
      if (context.confirming) return { kind: 'closeSaveForm' }
      return context.browsing ? { kind: 'browseUp' } : { kind: 'navigate', to: context.forTrip ?? '/' }
    case 'feedback':
      // Opened from an ended trip's day, back returns to the trip; from a
      // crag's "Check this forecast", to that crag, rather than the list.
      if (context.fromTripId != null) return { kind: 'navigate', to: tripPath(context.fromTripId) }
      return { kind: 'navigate', to: context.fromLocationId === null ? '/' : `/location/${context.fromLocationId}` }
    // A crag's app bar has slid away, so back is the only way to the section it
    // was opened from. Anything but a map pin returns to the list.
    case 'location':
      return { kind: 'navigate', to: context.fromMap ? '/map' : '/' }
    case 'edit':
      return { kind: 'navigate', to: `/location/${context.locationId}` }
    case 'tripNew':
    case 'trip':
      return { kind: 'navigate', to: '/trips' }
    // One crag of a several-crag trip steps back to the trip's grid, not the list.
    case 'tripCrag':
    case 'tripEdit':
      return { kind: 'navigate', to: tripPath(context.tripId) }
  }
}

/** Router state a map pin sets when it opens a crag, so back returns to the map. */
export const OPENED_FROM_MAP = { from: 'map' } as const

export const openedFromMap = (state: unknown): boolean =>
  typeof state === 'object' && state !== null && (state as { from?: unknown }).from === OPENED_FROM_MAP.from

export const tripPath = (tripId: string): string => `/trips/${tripId}`
export const editTripPath = (tripId: string): string => `${tripPath(tripId)}/edit`
export const tripCragPath = (tripId: string, locationId: string): string => `${tripPath(tripId)}/crag/${locationId}`
export const NEW_TRIP_PATH = '/trips/new'

/** The forecast check for one crag on one past trip day, which returns to the trip (`Feedback`). */
export const checkInPath = (tripId: string, locationId: string, localDate: string): string =>
  `/feedback?location=${encodeURIComponent(locationId)}&day=${localDate}&trip=${encodeURIComponent(tripId)}`

/** A crag's Hourly tab, opened on one day. */
export const hourlyDayPath = (locationId: string, localDate: string): string =>
  `${detailTabPath(locationId, 'hourly')}&date=${localDate}`

/**
 * The Crag tab and a wall's page, spelled once. A wall draws inside the Crag
 * tab but keeps a URL of its own, so it can be reloaded. The Crag tab is
 * `?tab=crag`, which the detail screen reads as its opening tab; `?day=` is
 * the day the Walls card had picked, so the page and the list read one day.
 * A wall key holds a colon and, for a measured face, its name, so it is encoded.
 */
export const cragTabPath = (locationId: string, day?: string): string =>
  `${detailTabPath(locationId, 'crag')}${day === undefined ? '' : `&day=${day}`}`
export const wallPath = (locationId: string, wallKey: string, day?: string): string =>
  `/location/${locationId}/wall/${encodeURIComponent(wallKey)}${day === undefined ? '' : `?day=${day}`}`
export const editPath = (locationId: string): string => `/location/${locationId}/edit`
export const detailTabPath = (locationId: string, tab: DetailTab): string => `/location/${locationId}?tab=${tab}`

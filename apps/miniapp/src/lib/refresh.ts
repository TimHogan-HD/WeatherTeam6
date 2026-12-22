import type { Query, QueryClient } from '@tanstack/react-query'
import { LIST_KEY, coveredByList } from '../hooks/useWeather.js'

/** The queries whose answers are dated on screen: forecasts, readings and the saved places and trips they hang on. */
const DATED: ReadonlySet<unknown> = new Set([
  'forecast',
  'conditions',
  'hourly',
  'alerts',
  'recent-precip',
  'river-gauges',
  'rain-gauges',
  'soil',
  'locations',
  'location',
  'trips',
  'trip',
  'trip-forecast',
  'trip-trend',
  'trip-summary',
])

const clockHour = (ms: number): number => new Date(ms).setMinutes(0, 0, 0)

/**
 * Whether coming back to the app asks for this answer again: it is from an
 * earlier clock hour, when the readings' "now" was another hour, or its last
 * try failed (owner decision 4 of the December audit, 2026-12-22). Within the
 * hour nothing is asked, so flicking between apps costs no requests.
 */
export function dueOnReturn(state: { dataUpdatedAt: number; status: string }, nowMs: number): boolean {
  if (state.status === 'error') return true
  return state.dataUpdatedAt > 0 && clockHour(state.dataUpdatedAt) !== clockHour(nowMs)
}

/** Refetches what `dueOnReturn` names among the dated queries on screen, the list's parts through the list alone. */
export function refetchOnReturn(queryClient: QueryClient, nowMs: number): Promise<void> {
  const list = queryClient.getQueryCache().find({ queryKey: LIST_KEY, exact: true })
  // Left to the list only when the list is itself asked for again: a part that failed
  // after a good list, in the same hour, has nothing else to fetch it.
  const listAsked = list?.isActive() === true && dueOnReturn(list.state, nowMs)
  return queryClient.refetchQueries(
    {
      type: 'active',
      predicate: (q) =>
        (DATED.has(q.queryKey[0]) || q.queryKey[0] === LIST_KEY[0]) &&
        dueOnReturn(q.state, nowMs) &&
        !(listAsked && coveredByList(queryClient, q.queryKey)),
    },
    { cancelRefetch: false },
  )
}

export type HeldState = {
  /** The oldest answer on screen whose last refresh failed; null when none did. */
  failedFrom: number | null
  /** The oldest dated answer on screen; null when none is held. */
  oldest: number | null
  /** A failed refresh is being tried again. */
  retrying: boolean
}

/**
 * What the queries on screen hold, for the one line that dates it. On screen is
 * any query a component is reading, enabled or not: the list switches its cards'
 * queries off while `/list` is asked again, and the line must not go while its
 * own retry runs. That request counts as the retry for them.
 */
export function heldState(queries: readonly Pick<Query, 'queryKey' | 'state'>[]): HeldState {
  const held = queries.filter((q) => DATED.has(q.queryKey[0]) && q.state.data !== undefined && q.state.dataUpdatedAt > 0)
  const failed = held.filter((q) => q.state.status === 'error')
  const oldestOf = (qs: typeof held): number | null =>
    qs.length === 0 ? null : Math.min(...qs.map((q) => q.state.dataUpdatedAt))
  return {
    failedFrom: oldestOf(failed),
    oldest: oldestOf(held),
    retrying:
      failed.length > 0 &&
      [...failed, ...queries.filter((q) => q.queryKey[0] === LIST_KEY[0])].some((q) => q.state.fetchStatus === 'fetching'),
  }
}

/** `From 5 min ago`, `From 2 h ago`. Null for a stamp in the future (a wrong clock). */
export function heldAge(updatedAt: number, nowMs: number): string | null {
  const minutes = Math.floor((nowMs - updatedAt) / 60_000)
  if (!Number.isFinite(minutes) || minutes < 0) return null
  if (minutes < 60) return `From ${Math.max(1, minutes)} min ago`
  return `From ${Math.floor(minutes / 60)} h ago`
}

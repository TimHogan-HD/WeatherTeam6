import type { UseQueryResult } from '@tanstack/react-query'

type FirstTry = Pick<UseQueryResult, 'isPending' | 'fetchStatus' | 'failureCount'>

/**
 * Whether a query has had its first try: it answered, or failed once and is
 * retrying, or is waiting for the phone to be back online. What a screen waits
 * for before it draws a stack of cards, so none arrives late and pushes the
 * ones under it down, and a failing API never holds the screen back.
 */
export function triedOnce(q: FirstTry): boolean {
  return !q.isPending || q.fetchStatus === 'paused' || q.failureCount > 0
}

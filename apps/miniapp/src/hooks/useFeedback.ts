import { useMutation, useQuery, useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query'
import type { CreateFeedbackInput, Feedback, FeedbackFromAnyone } from '@weatherteam6/types'
import { apiDelete, apiGet, apiPost } from '../lib/api.js'
import { TRIP_SUMMARY_KEY } from './useTrips.js'
import { VISITS_KEY } from './useWeather.js'

const feedbackKey = ['feedback'] as const
/** Under `feedbackKey`, so resolving or saving refreshes both lists. */
const allFeedbackKey = ['feedback', 'all'] as const

/** The caller's own feedback, newest first — `GET /feedback`. `enabled` false asks nothing (a crag screen off its wall pages). */
export function useFeedbackList(enabled = true): UseQueryResult<Feedback[]> {
  return useQuery({
    queryKey: feedbackKey,
    queryFn: () => apiGet<Feedback[]>('/feedback'),
    enabled,
  })
}

/**
 * What a saved check makes stale: both feedback lists, and every trip
 * summary, whose `checked_in` it may have just set. Without the second, an
 * ended trip opened from the check showed its cached "How was it?" for the
 * query's whole stale time, and a second tap saved a duplicate check. And
 * every visits list, which marks the check on the Gauges card (#589).
 * Returned so the mutation waits for it before its caller navigates.
 */
export function invalidateAfterFeedback(queryClient: QueryClient): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: feedbackKey }),
    queryClient.invalidateQueries({ queryKey: [TRIP_SUMMARY_KEY] }),
    queryClient.invalidateQueries({ queryKey: [VISITS_KEY] }),
  ])
}

export function useCreateFeedback() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateFeedbackInput) => apiPost<Feedback>('/feedback', input),
    onSuccess: () => invalidateAfterFeedback(queryClient),
  })
}

/** Deletes one of the reader's own items — `DELETE /feedback/:id`. The quick row's Undo (#766). */
export function useDeleteFeedback() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiDelete(`/feedback/${encodeURIComponent(id)}`),
    onSuccess: () => invalidateAfterFeedback(queryClient),
  })
}

/** Marks one item acted on — `POST /feedback/:id/resolve`. It then leaves the list. */
export function useResolveFeedback() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiPost<null>(`/feedback/${encodeURIComponent(id)}/resolve`, {}),
    // Returned, so the item stays "Marking…" until the refetch drops it rather
    // than flashing back to "Done".
    onSuccess: () => queryClient.invalidateQueries({ queryKey: feedbackKey }),
  })
}

/**
 * Every account's open feedback, newest first — `GET /feedback/all`. Mount or enable it
 * for the owner only (`can_read_all_feedback`): anyone else gets a 403.
 */
export function useAllFeedback(enabled = true): UseQueryResult<FeedbackFromAnyone[]> {
  return useQuery({
    queryKey: allFeedbackKey,
    queryFn: () => apiGet<FeedbackFromAnyone[]>('/feedback/all'),
    enabled,
  })
}

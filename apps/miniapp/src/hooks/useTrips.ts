import { useMutation, useQuery, useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query'
import type { CreateTripInput, Trip, TripOutlook, TripSummary, TripTrend, UpdateTripInput } from '@weatherteam6/types'
import { apiDelete, apiGet, apiPatch, apiPost } from '../lib/api.js'

/** Every trip summary's key starts with this; a saved check invalidates them all. */
export const TRIP_SUMMARY_KEY = 'trip-summary'

export const tripKeys = {
  all: ['trips'] as const,
  one: (id: string) => ['trip', id] as const,
  forecast: (id: string) => ['trip-forecast', id] as const,
  trend: (id: string) => ['trip-trend', id] as const,
  summary: (id: string) => [TRIP_SUMMARY_KEY, id] as const,
}

/** Everything cached about any trip: which crags it has, their outlooks, trends and summaries. */
const TRIP_ROOTS = new Set<unknown>([
  tripKeys.all[0],
  tripKeys.one('')[0],
  tripKeys.forecast('')[0],
  tripKeys.trend('')[0],
  TRIP_SUMMARY_KEY,
])

/** Marks every cached trip answer stale, for a change that can reach any of them. */
export function invalidateTrips(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ predicate: (q) => TRIP_ROOTS.has(q.queryKey[0]) })
}

export function useTrips(): UseQueryResult<Trip[]> {
  return useQuery({ queryKey: tripKeys.all, queryFn: () => apiGet<Trip[]>('/trips') })
}

/** Seeded from the list, the same `mapTrip` row, so a trip opens on its name at once. */
export function useTrip(id: string | undefined): UseQueryResult<Trip> {
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: tripKeys.one(id ?? ''),
    queryFn: () => apiGet<Trip>(`/trips/${id ?? ''}`),
    enabled: id !== undefined && id !== '',
    initialData: () => queryClient.getQueryData<Trip[]>(tripKeys.all)?.find((t) => t.id === id),
    initialDataUpdatedAt: () => queryClient.getQueryState(tripKeys.all)?.dataUpdatedAt,
  })
}

/** The 16-day outlook per trip location: weather only, never a score. Not asked for once the trip is over. */
export function useTripForecast(id: string | undefined, enabled = true): UseQueryResult<TripOutlook[]> {
  return useQuery({
    queryKey: tripKeys.forecast(id ?? ''),
    queryFn: () => apiGet<TripOutlook[]>(`/trips/${id ?? ''}/forecast`),
    enabled: enabled && id !== undefined && id !== '',
  })
}

/** How each trip day turned out, beside what the forecast said. Stored, so asked for only once the trip is over. */
export function useTripSummary(id: string | undefined, enabled: boolean): UseQueryResult<TripSummary[]> {
  return useQuery({
    queryKey: tripKeys.summary(id ?? ''),
    queryFn: () => apiGet<TripSummary[]>(`/trips/${id ?? ''}/summary`),
    enabled: enabled && id !== undefined && id !== '',
  })
}

/** The recorded rain totals and highs per trip location, oldest first. */
export function useTripTrend(id: string | undefined): UseQueryResult<TripTrend[]> {
  return useQuery({
    queryKey: tripKeys.trend(id ?? ''),
    queryFn: () => apiGet<TripTrend[]>(`/trips/${id ?? ''}/trend`),
    enabled: id !== undefined && id !== '',
  })
}

export function useCreateTrip() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateTripInput) => apiPost<Trip>('/trips', input),
    onSuccess: (created) => {
      queryClient.setQueryData(tripKeys.one(created.id), created)
      void queryClient.invalidateQueries({ queryKey: tripKeys.all })
    },
  })
}

export function useUpdateTrip(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateTripInput) => apiPatch<Trip>(`/trips/${id}`, input),
    onSuccess: (updated) => {
      queryClient.setQueryData(tripKeys.one(id), updated)
      for (const key of [tripKeys.all, tripKeys.forecast(id), tripKeys.trend(id), tripKeys.summary(id)]) {
        void queryClient.invalidateQueries({ queryKey: key })
      }
    },
  })
}

export function useDeleteTrip() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiDelete(`/trips/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tripKeys.all })
    },
  })
}

/**
 * Drop a deleted trip's cached queries. Only the inactive ones: removing a query
 * the trip screen still observes makes it refetch at once, and the trip is gone,
 * so the caller leaves the screen first.
 */
export function forgetTrip(queryClient: QueryClient, id: string): void {
  for (const key of [tripKeys.one(id), tripKeys.forecast(id), tripKeys.trend(id), tripKeys.summary(id)]) {
    queryClient.removeQueries({ queryKey: key, type: 'inactive' })
  }
}

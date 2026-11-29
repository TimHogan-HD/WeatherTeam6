import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import type { CreateWallInput, Wall, WallKey, WallWatchInput } from '@weatherteam6/types'
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api.js'
import { wallsQuery } from './useWalls.js'

/**
 * The walls this reader watches for damp at one crag (#713) —
 * `GET /wall-watches/:locationId`, as `WallKey`s. Per account. Climbing
 * locations only, like `useWalls`.
 *
 * **A failed read is not "watching nothing"**: the Walls card and the wall page
 * say the watches could not load, because a watched wall with no damp word
 * reads as a clear one.
 */
const watchesKey = (id: string) => ['wallWatches', id] as const

export function useWallWatches(
  id: string | undefined,
  isClimbingLocation: boolean | undefined,
): UseQueryResult<WallKey[]> {
  return useQuery({
    queryKey: watchesKey(id ?? ''),
    queryFn: () => apiGet<WallKey[]>(`/wall-watches/${id ?? ''}`),
    enabled: id !== undefined && id !== '' && isClimbingLocation === true,
  })
}

/** Watch or stop watching one wall. The answer is the whole list, written straight into the cache. */
export function useSetWallWatch(locationId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: WallWatchInput) => apiPut<WallKey[]>(`/wall-watches/${locationId}`, input),
    onSuccess: (keys) => queryClient.setQueryData(watchesKey(locationId), keys),
  })
}

/** Add a wall of the reader's own (`POST /walls`). */
export function useAddWall(locationId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateWallInput) => apiPost<Wall>('/walls', input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: wallsQuery(locationId, true).queryKey }),
  })
}

/** Delete a wall of the reader's own; the API takes its watch with it. */
export function useDeleteWall(locationId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (wallId: string) => apiDelete(`/walls/${encodeURIComponent(wallId)}`),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: wallsQuery(locationId, true).queryKey }),
        queryClient.invalidateQueries({ queryKey: watchesKey(locationId) }),
      ]),
  })
}

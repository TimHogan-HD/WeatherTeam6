import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { AreaPosition, RecordPositionInput } from '@weatherteam6/types'
import { apiPut } from '../lib/api.js'

/**
 * Record where a wall or boulder is. The position lives on the guidebook
 * response, so every cached guidebook is refetched: two saved locations can
 * sit on the same crag, and both must show the new position.
 *
 * The logbook's ticks and to-dos left the app with #713 (owner, 2026-11-29:
 * hidden, their rows kept); the API's `/logbook` routes still answer.
 */
export function useRecordPosition() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ areaId, fix }: { areaId: string; fix: RecordPositionInput }) =>
      apiPut<AreaPosition>(`/guidebook/areas/${encodeURIComponent(areaId)}/position`, fix),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['guidebook'] }),
  })
}

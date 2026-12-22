import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { PULL_MIN_REFRESH_MS, PULL_OUTCOME_MS, type PullPhase } from '../lib/pullToRefresh.js'
import { refreshQueries } from '../lib/refresh.js'

/** The pull's refresh as a button's: the same queries, the same phases, for a reader who cannot pull. */
export function useRefresh(skip?: (queryKey: readonly unknown[]) => boolean): { phase: PullPhase; refresh: () => void } {
  const queryClient = useQueryClient()
  const [phase, setPhase] = useState<PullPhase>({ kind: 'idle' })
  const busy = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      window.clearTimeout(timer.current)
    }
  }, [])
  const refresh = useCallback(() => {
    if (busy.current) return
    busy.current = true
    setPhase({ kind: 'refreshing' })
    const minimum = new Promise((resolve) => setTimeout(resolve, PULL_MIN_REFRESH_MS))
    void Promise.all([refreshQueries(queryClient, skip).catch(() => false), minimum]).then(([ok]) => {
      busy.current = false
      if (!live.current) return
      setPhase({ kind: 'settled', ok })
      timer.current = window.setTimeout(() => {
        if (!busy.current) setPhase({ kind: 'idle' })
      }, PULL_OUTCOME_MS)
    })
  }, [queryClient, skip])
  return { phase, refresh }
}

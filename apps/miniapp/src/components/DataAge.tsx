import { useCallback, useSyncExternalStore } from 'react'
import { notifyManager, useQueryClient } from '@tanstack/react-query'
import { colorsV2 } from '@weatherteam6/design/tokens'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton } from '../theme/styles.js'
import { useNow } from '../hooks/useNow.js'
import { useOnline } from '../hooks/useOnline.js'
import { heldAge, heldState } from '../lib/refresh.js'

const line = { ...typeV2.rowSmall, color: colorsV2.txt2, margin: 0 }

/**
 * One line that dates what a screen still shows after a refresh failed or the
 * network went (owner decision 5 of the December audit, 2026-12-22): the
 * readings stay up, and this says how old they are. Nothing while the last
 * refresh worked. One tap asks again for every part that failed; offline there
 * is nothing to tap, since the parts are asked for when the network is back.
 *
 * The age is the **oldest** of the parts it speaks for, so no figure on screen
 * is older than the line says.
 */
export function DataAge() {
  const queryClient = useQueryClient()
  const cache = queryClient.getQueryCache()
  const now = useNow()
  const online = useOnline()
  const subscribe = useCallback((onChange: () => void) => cache.subscribe(notifyManager.batchCalls(onChange)), [cache])
  const held = () => JSON.stringify(heldState(cache.findAll({ predicate: (q) => q.getObserversCount() > 0 })))
  // Read as text, so the store hands React the same value until something it prints changes.
  const { failedFrom, oldest, retrying } = JSON.parse(
    useSyncExternalStore(subscribe, held, held),
  ) as ReturnType<typeof heldState>
  const retry = useCallback(
    () => void queryClient.refetchQueries({ type: 'active', predicate: (q) => q.state.status === 'error' }),
    [queryClient],
  )
  return (
    <DataAgeLine
      online={online}
      age={online ? (failedFrom === null ? null : (heldAge(failedFrom, now) ?? '')) : oldest === null ? null : heldAge(oldest, now)}
      retrying={retrying}
      onRetry={retry}
    />
  )
}

/** The line itself. `age` null means nothing failed; empty means it failed and its age cannot be read. */
export function DataAgeLine({
  online,
  age,
  retrying,
  onRetry,
}: {
  online: boolean
  age: string | null
  retrying: boolean
  onRetry: () => void
}) {
  if (!online) {
    return (
      <p role="status" data-data-age="offline" style={line}>
        {age === null || age === '' ? 'Offline' : `Offline. ${age}`}
      </p>
    )
  }
  if (age === null) return null
  return (
    <button
      type="button"
      data-data-age="failed"
      onClick={onRetry}
      disabled={retrying}
      style={{ ...bareButton, ...line, minHeight: '44px', textAlign: 'left' }}
    >
      {['Couldn’t update.', age === '' ? null : `${age}.`, retrying ? 'Trying again…' : 'Tap to retry.'].filter((p) => p !== null).join(' ')}
    </button>
  )
}

/** The offline half alone, for a form or a settings screen with no dated reading on it. */
export function OfflineLine() {
  return useOnline() ? null : <DataAgeLine online={false} age={null} retrying={false} onRetry={() => undefined} />
}

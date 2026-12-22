import { useCallback, useEffect, useState } from 'react'
import { ARMED_FOR_MS, secondTapOutcome } from '../lib/secondTap.js'

/**
 * A button that acts on its second tap (`lib/secondTap.ts` has the timing).
 *
 * `scope` names what the button would act on and where it stands. A tap armed
 * in one scope means nothing in the next: the crag switcher and the tabs keep
 * the screen mounted, and an armed remove must not carry to another crag, or
 * wait on a tab the reader has left.
 */
export function useSecondTap(scope: string, onConfirm: () => void): { armed: boolean; tap: () => void } {
  const [armedTap, setArmedTap] = useState<{ scope: string; at: number } | null>(null)
  const armedAt = armedTap !== null && armedTap.scope === scope ? armedTap.at : null

  useEffect(() => {
    if (armedTap === null) return
    const timer = window.setTimeout(() => setArmedTap(null), ARMED_FOR_MS)
    return () => window.clearTimeout(timer)
  }, [armedTap])
  // On leaving the scope, so coming straight back does not find it still armed.
  useEffect(() => () => setArmedTap(null), [scope])

  const tap = useCallback(() => {
    const now = Date.now()
    switch (secondTapOutcome(armedAt, now)) {
      case 'arm':
        setArmedTap({ scope, at: now })
        return
      case 'ignore':
        return
      case 'confirm':
        setArmedTap(null)
        onConfirm()
    }
  }, [armedAt, scope, onConfirm])

  return { armed: armedAt !== null, tap }
}

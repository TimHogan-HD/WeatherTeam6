import { useEffect, useState } from 'react'

/** The longest a screen holds its cards back for the slowest of them. */
const HOLD_MS = 4_000

/**
 * True once everything a screen draws has had its first try, and from then on:
 * a stack drawn in one go does not move under a thumb. A slow answer holds it
 * back `HOLD_MS` at most, after which the late card arrives on its own.
 */
export function useDrawTogether(ready: boolean): boolean {
  const [drawn, setDrawn] = useState(ready)
  if (ready && !drawn) setDrawn(true)
  useEffect(() => {
    if (drawn) return
    const timer = window.setTimeout(() => setDrawn(true), HOLD_MS)
    return () => window.clearTimeout(timer)
  }, [drawn])
  return drawn || ready
}

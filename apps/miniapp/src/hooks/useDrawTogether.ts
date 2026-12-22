import { useEffect, useState } from 'react'
import { fontsReady, whenFontsReady } from '../lib/fontsReady.js'

/** The longest a screen holds its cards back for the slowest of them. */
const HOLD_MS = 4_000

/**
 * True once everything a screen draws has had its first try, and the fonts it
 * is measured in have, and from then on: a stack drawn in one go does not move
 * under a thumb. A slow answer holds it back `HOLD_MS` at most, after which
 * the late card arrives on its own.
 */
export function useDrawTogether(ready: boolean): boolean {
  const [lettered, setLettered] = useState(fontsReady)
  const now = ready && lettered
  const [drawn, setDrawn] = useState(now)
  if (now && !drawn) setDrawn(true)
  useEffect(() => {
    if (lettered) return
    let live = true
    void whenFontsReady().then(() => {
      if (live) setLettered(true)
    })
    return () => {
      live = false
    }
  }, [lettered])
  useEffect(() => {
    if (drawn) return
    const timer = window.setTimeout(() => setDrawn(true), HOLD_MS)
    return () => window.clearTimeout(timer)
  }, [drawn])
  return drawn || now
}

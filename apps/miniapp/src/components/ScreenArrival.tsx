import { useEffect, useRef } from 'react'
import { useLocation as useRouterLocation } from 'react-router-dom'
import { screenOf } from '../lib/pageTitle.js'

/** How long a heading still loading its name is waited for. */
const HEADING_WAIT_MS = 15_000

/**
 * Moves focus to the new screen's heading when the screen changes, so a screen
 * reader says where it landed and Tab starts at the top of the new screen. The
 * button that was pressed is gone by then, and focus would fall to the page.
 *
 * Not on the first load, which the browser announces itself. A heading that
 * arrives late, or is replaced when the crag's own header loads, is followed
 * for a while, but never once the reader has touched anything or focus has
 * gone somewhere else.
 */
export function ScreenArrival() {
  const screen = screenOf(useRouterLocation().pathname)
  const last = useRef(screen)

  useEffect(() => {
    if (last.current === screen) return
    last.current = screen
    const before = document.activeElement
    let heading: HTMLElement | null = null

    const settle = () => {
      if (heading?.isConnected === true) return
      const active = document.activeElement
      if (active !== null && active !== document.body && active !== before) return stop()
      const next = document.querySelector<HTMLElement>('#root h1')
      if (next === null) return
      heading = next
      next.tabIndex = -1
      next.focus({ preventScroll: true })
    }
    const observer = new MutationObserver(settle)
    const stop = () => {
      observer.disconnect()
      window.clearTimeout(timer)
      window.removeEventListener('pointerdown', stop, true)
      window.removeEventListener('keydown', stop, true)
    }
    const timer = window.setTimeout(stop, HEADING_WAIT_MS)
    observer.observe(document.getElementById('root') ?? document.body, { childList: true, subtree: true })
    window.addEventListener('pointerdown', stop, true)
    window.addEventListener('keydown', stop, true)
    settle()
    return stop
  }, [screen])
  return null
}

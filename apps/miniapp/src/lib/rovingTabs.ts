import type { KeyboardEvent } from 'react'

/**
 * Where an arrow key moves in a row of `count` tabs, or null for a key the row
 * leaves alone: Left and Right wrap round the ends, Home and End jump to them
 * (WAI-ARIA's tabs pattern, which `role="tablist"` promises).
 */
export function nextTabIndex(key: string, index: number, count: number): number | null {
  if (count === 0) return null
  if (key === 'ArrowRight') return (index + 1) % count
  if (key === 'ArrowLeft') return (index - 1 + count) % count
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return null
}

/**
 * One tab's part in its row: the chosen tab alone is a Tab stop, and the arrow
 * keys choose and focus another. Spread on every `role="tab"` button.
 */
export function rovingTab<T extends string>(options: readonly T[], value: T, active: T, onChange: (next: T) => void) {
  return {
    tabIndex: value === active ? 0 : -1,
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const index = nextTabIndex(e.key, options.indexOf(value), options.length)
      const next = index === null ? undefined : options[index]
      if (index === null || next === undefined) return
      e.preventDefault()
      const tab = e.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLElement>('[role="tab"]')[index]
      if (next !== active) onChange(next)
      tab?.focus({ preventScroll: true })
    },
  }
}

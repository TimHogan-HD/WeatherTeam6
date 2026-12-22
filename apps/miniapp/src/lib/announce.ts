/**
 * What the app's one live region says (`LiveStatus` in `App.tsx`): that
 * something on screen is loading, and every load that failed.
 *
 * A screen reader speaks a change inside a live region it already knew, and
 * often says nothing about a region that arrives with its text in it. So a
 * skeleton and an error line register here instead of each being a region of
 * its own, and three cards loading at once are said once.
 */
export type Announcement = { kind: 'loading' } | { kind: 'failed'; text: string }

/** Failures first, each once, then whether anything is still on its way. */
export function announcementText(current: readonly Announcement[]): string {
  const failed = new Set<string>()
  for (const a of current) if (a.kind === 'failed') failed.add(a.text)
  const loading = current.some((a) => a.kind === 'loading')
  return [...failed, ...(loading ? ['Loading'] : [])].join(' ')
}

const current = new Set<Announcement>()
const listeners = new Set<() => void>()
let text = ''

const settle = () => {
  const next = announcementText([...current])
  if (next === text) return
  text = next
  for (const listener of listeners) listener()
}

/** Adds one announcement; the returned function takes it away again. */
export function announce(a: Announcement): () => void {
  current.add(a)
  settle()
  return () => {
    current.delete(a)
    settle()
  }
}

export const currentAnnouncement = (): string => text

export function subscribeToAnnouncements(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

import { useEffect } from 'react'
import { announce, type Announcement } from '../lib/announce.js'

/** Puts a line in the app's live region (`lib/announce.ts`) for as long as the caller is on screen. */
export function useAnnouncement(kind: Announcement['kind'], text = ''): void {
  useEffect(() => announce(kind === 'loading' ? { kind } : { kind, text }), [kind, text])
}

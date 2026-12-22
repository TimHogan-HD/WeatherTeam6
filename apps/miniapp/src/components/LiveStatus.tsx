import { useSyncExternalStore } from 'react'
import { currentAnnouncement, subscribeToAnnouncements } from '../lib/announce.js'
import { visuallyHidden } from '../theme/styles.js'

/** The app's one live region, always on the page: what is loading and what failed to (`lib/announce.ts`). */
export function LiveStatus() {
  const text = useSyncExternalStore(subscribeToAnnouncements, currentAnnouncement, () => '')
  return (
    <p role="status" data-loading-status="" style={visuallyHidden}>
      {text}
    </p>
  )
}

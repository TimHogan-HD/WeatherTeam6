import { useEffect } from 'react'
import { APP_NAME, pageTitle } from '../lib/pageTitle.js'

/** Names the browser tab after the screen while it is up; `null` until the screen knows its name. */
export function usePageTitle(title: string | null): void {
  useEffect(() => {
    document.title = pageTitle(title)
    return () => {
      document.title = APP_NAME
    }
  }, [title])
}

import type { QueryClient } from '@tanstack/react-query'
import { getToken, subscribeToToken } from './authToken.js'
import { forgetCards } from './rememberedCards.js'
import { forgetLocations } from './rememberedLocations.js'

/**
 * Cached responses outlive the session that fetched them. Two partners sharing
 * a household tablet: the second one signs in and sees the first one's crags on
 * the list for as long as the cache lives, with their own valid token, so
 * nothing 401s and nothing refetches.
 *
 * **On any change of token, not only its going**: opening an invite link or
 * `/login` while someone is signed in goes straight from one token to the next.
 *
 * Subscribed by `App.tsx` at module scope rather than in an effect inside
 * `RequireAuth`. The component that notices the token is gone is also the
 * component being unmounted by the redirect, and whether its cleanup wins that
 * race is a question about React's effect ordering rather than about this app.
 * The store outlives every screen, so this cannot be missed.
 */
export function forgetOnTokenChange(queryClient: QueryClient): () => void {
  let last = getToken()
  return subscribeToToken(() => {
    const token = getToken()
    if (token === last) return
    last = token
    queryClient.clear()
    forgetLocations()
    forgetCards()
  })
}

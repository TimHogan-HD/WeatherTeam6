import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Re-imported per test: `authToken.ts` reads storage once, at load. */
async function signedInAs(token: string) {
  vi.resetModules()
  const map = new Map([
    ['wt6.session.token', token],
    ['wt6.locations', '[{"id":"a-crag"}]'],
    ['wt6.cards', '{}'],
  ])
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    },
  })
  const auth = await import('./authToken.js')
  const { forgetOnTokenChange } = await import('./sessionCache.js')
  const client = new QueryClient()
  client.setQueryData(['locations'], [{ id: 'a-crag' }])
  stop = forgetOnTokenChange(client)
  const held = () => ({
    cached: client.getQueryData(['locations']) !== undefined,
    list: map.has('wt6.locations'),
    cards: map.has('wt6.cards'),
  })
  return { auth, held }
}

let stop: () => void = () => {}
beforeEach(() => {
  stop = () => {}
})
afterEach(() => {
  stop()
  vi.unstubAllGlobals()
})

const NOTHING = { cached: false, list: false, cards: false }

describe('forgetOnTokenChange', () => {
  it('forgets one account when another signs in over it, with no sign-out between', async () => {
    const { auth, held } = await signedInAs('token-a')
    auth.setToken('token-b')
    expect(held()).toEqual(NOTHING)
  })

  it('forgets on sign-out', async () => {
    const { auth, held } = await signedInAs('token-a')
    auth.clearToken()
    expect(held()).toEqual(NOTHING)
  })

  it('keeps everything while the token is the same one', async () => {
    const { auth, held } = await signedInAs('token-a')
    auth.setToken('token-a')
    expect(held()).toEqual({ cached: true, list: true, cards: true })
  })
})

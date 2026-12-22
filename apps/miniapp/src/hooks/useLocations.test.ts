import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { forgetLocation, locationKeys } from './useLocations.js'
import { tripKeys } from './useTrips.js'

describe('forgetLocation', () => {
  it('asks again for the list and every cached trip answer, and for no other crag', () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
    const stale = [
      locationKeys.all,
      tripKeys.all,
      tripKeys.one('t1'),
      tripKeys.forecast('t1'),
      tripKeys.trend('t1'),
      tripKeys.summary('t1'),
    ]
    for (const key of stale) client.setQueryData(key, [])
    client.setQueryData(locationKeys.one('gone'), {})
    client.setQueryData(locationKeys.one('kept'), {})
    client.setQueryData(['hourly', 'kept'], {})

    forgetLocation(client, 'gone')

    for (const key of stale) expect(client.getQueryState(key)?.isInvalidated, key.join('/')).toBe(true)
    expect(client.getQueryState(locationKeys.one('gone'))).toBeUndefined()
    expect(client.getQueryState(locationKeys.one('kept'))?.isInvalidated).toBe(false)
    expect(client.getQueryState(['hourly', 'kept'])?.isInvalidated).toBe(false)
  })
})

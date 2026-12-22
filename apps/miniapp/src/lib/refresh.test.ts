import { describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { dueOnReturn, heldAge, heldState, refetchOnReturn } from './refresh.js'
import { LIST_KEY } from '../hooks/useWeather.js'

const at = (hour: number, minute = 0) => new Date(2026, 11, 22, hour, minute).getTime()

describe('dueOnReturn', () => {
  it('asks again only across the clock hour', () => {
    expect(dueOnReturn({ dataUpdatedAt: at(10, 1), status: 'success' }, at(10, 59))).toBe(false)
    expect(dueOnReturn({ dataUpdatedAt: at(10, 59), status: 'success' }, at(11, 0))).toBe(true)
    // The same hour on another day.
    expect(dueOnReturn({ dataUpdatedAt: at(10) - 24 * 3_600_000, status: 'success' }, at(10))).toBe(true)
  })

  it('asks again for what failed, and not for what is still loading', () => {
    expect(dueOnReturn({ dataUpdatedAt: at(10), status: 'error' }, at(10, 1))).toBe(true)
    expect(dueOnReturn({ dataUpdatedAt: 0, status: 'pending' }, at(10))).toBe(false)
  })
})

describe('refetchOnReturn', () => {
  /** A client with each key held from 9 o'clock and on screen, and the keys it was asked for again. */
  async function returnWith(keys: readonly (readonly unknown[])[]): Promise<unknown[]> {
    const client = new QueryClient()
    const asked: unknown[] = []
    const stops = keys.map((queryKey) => {
      client.setQueryData(queryKey, queryKey[0] === 'list' ? 'seeded' : [], { updatedAt: at(9) })
      const queryFn = vi.fn(() => {
        asked.push(queryKey[0])
        return Promise.resolve(queryKey[0] === 'list' ? 'seeded' : [])
      })
      return new QueryObserver(client, { queryKey, queryFn, staleTime: Infinity }).subscribe(() => undefined)
    })
    await refetchOnReturn(client, at(10))
    stops.forEach((stop) => stop())
    client.clear()
    return asked.sort()
  }

  it("leaves the list's parts to the list while it is on screen", async () => {
    expect(await returnWith([LIST_KEY, ['conditions', 'a'], ['forecast', 'a'], ['locations']])).toEqual(['list', 'locations'])
  })

  it('asks for a part that failed after a good list in the same hour, which the list will not', async () => {
    const client = new QueryClient()
    const asked: string[] = []
    const stops = ['list', 'conditions', 'forecast'].map((name) => {
      const queryKey = name === 'list' ? LIST_KEY : [name, 'a']
      client.setQueryData(queryKey, name === 'list' ? 'seeded' : [], { updatedAt: at(10, 5) })
      const queryFn = () => {
        asked.push(name)
        return Promise.resolve([])
      }
      return new QueryObserver(client, { queryKey, queryFn, staleTime: Infinity, retryOnMount: false }).subscribe(() => undefined)
    })
    client.getQueryCache().find({ queryKey: ['conditions', 'a'] })?.setState({ status: 'error', error: new Error('500') })
    await refetchOnReturn(client, at(10, 20))
    stops.forEach((stop) => stop())
    client.clear()
    expect(asked).toEqual(['conditions'])
  })

  it('asks for each part on a crag screen, and never for the reference data', async () => {
    expect(await returnWith([['conditions', 'a'], ['hourly', 'a', 'profile'], ['guidebook', 'a'], ['preferences']])).toEqual([
      'conditions',
      'hourly',
    ])
  })
})

describe('heldState', () => {
  const q = (key: string, status: string, dataUpdatedAt: number, fetchStatus = 'idle') =>
    ({ queryKey: [key, 'a'], state: { status, dataUpdatedAt, fetchStatus, data: dataUpdatedAt > 0 ? [] : undefined } }) as never

  it('dates the line by the oldest part that failed, not by one that worked', () => {
    expect(heldState([q('hourly', 'success', at(8)), q('conditions', 'error', at(9)), q('forecast', 'error', at(10))])).toEqual({
      failedFrom: at(9),
      oldest: at(8),
      retrying: false,
    })
  })

  it('is retrying while the list that carries a failed part is asked again', () => {
    const failed = q('conditions', 'error', at(9))
    expect(heldState([failed, q('list', 'error', at(9), 'fetching')])).toMatchObject({ failedFrom: at(9), retrying: true })
    expect(heldState([q('conditions', 'success', at(9)), q('list', 'success', at(9), 'fetching')])).toMatchObject({ failedFrom: null, retrying: false })
  })

  it('leaves a part that never loaded, and radar with its own age, to say so themselves', () => {
    expect(heldState([q('conditions', 'error', 0), q('rain-now', 'error', at(9))])).toEqual({
      failedFrom: null,
      oldest: null,
      retrying: false,
    })
  })
})

describe('heldAge', () => {
  it('counts minutes, then whole hours', () => {
    expect(heldAge(at(10), at(10))).toBe('From 1 min ago')
    expect(heldAge(at(10), at(10, 59))).toBe('From 59 min ago')
    expect(heldAge(at(10), at(12, 30))).toBe('From 2 h ago')
  })

  it('says nothing for a stamp in the future or none', () => {
    expect(heldAge(at(11), at(10))).toBeNull()
    expect(heldAge(Number.NaN, at(10))).toBeNull()
  })
})

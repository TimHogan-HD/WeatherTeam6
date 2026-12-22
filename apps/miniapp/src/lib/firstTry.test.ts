import { describe, expect, it } from 'vitest'
import { triedOnce } from './firstTry.js'

describe('triedOnce', () => {
  it('waits for a first request still out', () => {
    expect(triedOnce({ isPending: true, fetchStatus: 'fetching', failureCount: 0 })).toBe(false)
  })
  it('waits for a query that has not been asked yet', () => {
    expect(triedOnce({ isPending: true, fetchStatus: 'idle', failureCount: 0 })).toBe(false)
  })
  it('stops waiting on an answer, a first failure, or no connection', () => {
    expect(triedOnce({ isPending: false, fetchStatus: 'idle', failureCount: 0 })).toBe(true)
    expect(triedOnce({ isPending: true, fetchStatus: 'fetching', failureCount: 1 })).toBe(true)
    expect(triedOnce({ isPending: true, fetchStatus: 'paused', failureCount: 0 })).toBe(true)
  })
})

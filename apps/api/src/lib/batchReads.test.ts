import { describe, expect, it, vi } from 'vitest'
import { batchReads } from './batchReads.js'

const lengths = () =>
  vi.fn(async (keys: string[], _at: number) => new Map(keys.filter((k) => k !== 'none').map((k) => [k, k.length])))

describe('batchReads', () => {
  it('answers every call of one turn from one load, each with its own key', async () => {
    const load = lengths()
    const read = batchReads(load)
    await expect(Promise.all([read('a', 1), read('bb', 1), read('a', 1), read('none', 1)])).resolves.toEqual([1, 2, 1, undefined])
    expect(load.mock.calls).toEqual([[['a', 'bb', 'none'], 1]])
  })

  it('batches the second read of callers that waited on the same first one', async () => {
    const first = batchReads(lengths())
    const load = lengths()
    const second = batchReads(load)
    await Promise.all(['a', 'bb', 'ccc'].map(async (k) => {
      await first(k, 1)
      await Promise.resolve()
      return second(k, 1)
    }))
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('never shares an answer between two bounds', async () => {
    const load = lengths()
    const read = batchReads(load)
    await Promise.all([read('a', 1), read('a', 2)])
    expect(load.mock.calls).toEqual([[['a'], 1], [['a'], 2]])
  })

  it('reads again on a later turn, and keeps no failure', async () => {
    const load = lengths()
    load.mockRejectedValueOnce(new Error('connection terminated'))
    const read = batchReads(load)
    const both = await Promise.allSettled([read('a', 1), read('bb', 1)])
    expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected'])
    await expect(read('a', 1)).resolves.toBe(1)
  })
})

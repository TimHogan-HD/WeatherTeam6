/**
 * Turns reads of one key each into one read of them all: every call made in the
 * same turn of the event loop, with the same `at`, shares one `load`.
 *
 * `GET /list` asks the same questions of every crag at once, and one query per
 * crag per question was 94 queries over up to 9 connections for 13 crags
 * (PERF-04, 2026-12-22). The callers stay written for one place, so a crag's own screen
 * and the list still read through the same functions.
 *
 * `at` is the instant the read is bounded by (a cutoff, or now), so two readers
 * with different bounds never share an answer. A key `load` does not return
 * resolves to `undefined`: nothing stored, which is not a failure. **A failed
 * `load` rejects every caller in the batch**, so nobody reads a fault as nothing stored.
 */
export function batchReads<V>(
  load: (keys: string[], at: number) => Promise<ReadonlyMap<string, V>>,
): (key: string, at: number) => Promise<V | undefined> {
  type Batch = { keys: Set<string>; answer: Promise<ReadonlyMap<string, V>> }
  const open = new Map<number, Batch>()

  return async (key, at) => {
    let batch = open.get(at)
    if (batch === undefined) {
      const keys = new Set<string>()
      const answer = settled().then(() => {
        open.delete(at)
        return load([...keys], at)
      })
      batch = { keys, answer }
      open.set(at, batch)
    }
    batch.keys.add(key)
    return (await batch.answer).get(key)
  }
}

/**
 * After every promise already resolved has run its callbacks, so callers that
 * wait on one shared read and then ask for more still land in one batch.
 */
function settled(): Promise<void> {
  return new Promise((resolve) => {
    void Promise.resolve().then(() => process.nextTick(resolve))
  })
}

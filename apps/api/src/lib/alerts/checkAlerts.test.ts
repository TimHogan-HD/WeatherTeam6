import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Covers `runAlertsCheck`'s orchestration only — the fan-out, the failure
 * reporting, and the `null`-means-unavailable branch. The Drizzle calls are
 * stubbed, so nothing here says anything about the SQL; that is what
 * `check:*` scripts are for.
 *
 * The concurrency test is the point of the file. Locations used to run
 * sequentially, each carrying up to ~7s of `fetchWithRetry` backoff, so an NWS
 * outage across ~10 locations blew the function's 60s limit and killed the
 * request partway down the list, leaving the locations after the slow one on
 * whatever rows the previous run wrote (issue #27 part 3). A serial regression
 * here would not fail a typecheck and would not fail any assertion about
 * output, so the overlap is asserted directly.
 */

const fetchNwsAlerts = vi.fn()

// Chainable stubs shaped like the Drizzle builder calls this module makes:
//   await db.select({...}).from(t)
// and, inside `storeAlerts`' transaction:
//   await tx.select({...}).from(t).where(w).for(strength)
//   await one.insert(t).values(v).onConflictDoUpdate(s)   (a savepoint each)
//   await tx.delete(t).where(w)
//   await tx.update(t).set(v).where(w)
const selectFrom = vi.fn()
const upsert = vi.fn((_set: unknown) => Promise.resolve(undefined))
const deleteWhere = vi.fn((_where: unknown) => Promise.resolve(undefined))
const updateWhere = vi.fn((_where: unknown) => Promise.resolve(undefined))
const updateSet = vi.fn((_values: { alerts_checked_at: Date }) => ({ where: updateWhere }))
const lockedPlace = vi.fn<() => Promise<{ checkedAt: Date | null }[]>>()
type Tx = Record<'select' | 'insert' | 'delete' | 'update', unknown> & {
  transaction: (work: (tx: Tx) => Promise<unknown>) => Promise<unknown>
}
const tx: Tx = {
  select: () => ({ from: () => ({ where: () => ({ for: lockedPlace }) }) }),
  insert: () => ({ values: () => ({ onConflictDoUpdate: upsert }) }),
  delete: () => ({ where: deleteWhere }),
  update: () => ({ set: updateSet }),
  transaction: (work) => work(tx),
}
const db = { select: () => ({ from: selectFrom }), transaction: tx.transaction }

vi.mock('../../db/index.js', () => ({ db, pool: {} }))
vi.mock('../weather/nwsAlerts.js', () => ({ fetchNwsAlerts }))

const { runAlertsCheck } = await import('./checkAlerts.js')

const LOCATIONS = [
  { id: 'loc-a', lat: '36.1', lon: '-115.4' },
  { id: 'loc-b', lat: '34.0', lon: '-116.1' },
  { id: 'loc-c', lat: '38.0', lon: '-109.5' },
]

beforeEach(() => {
  vi.clearAllMocks()
  selectFrom.mockResolvedValue(LOCATIONS)
  lockedPlace.mockResolvedValue([{ checkedAt: null }])
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('runAlertsCheck', () => {
  it('processes every location', async () => {
    fetchNwsAlerts.mockResolvedValue([])
    await runAlertsCheck()
    expect(fetchNwsAlerts).toHaveBeenCalledTimes(3)
  })

  it('returns early when there are no locations', async () => {
    selectFrom.mockResolvedValue([])
    await expect(runAlertsCheck()).resolves.toEqual({ locations: 0, checked: 0, unavailable: [], failed: [] })
    expect(fetchNwsAlerts).not.toHaveBeenCalled()
  })

  it('fetches locations concurrently, not one after another', async () => {
    // Each call records a start, waits a beat, then records an end. Run in
    // parallel every start lands before any end; run serially the log strictly
    // alternates start/end. Asserting the ordering — rather than gating the
    // resolution on all three having started — means a serial regression FAILS
    // here in ~60ms instead of deadlocking and hanging CI.
    const events: string[] = []

    fetchNwsAlerts.mockImplementation(async (lat: number) => {
      events.push(`start:${lat}`)
      await new Promise((resolve) => setTimeout(resolve, 20))
      events.push(`end:${lat}`)
      return []
    })

    await runAlertsCheck()

    expect(events).toHaveLength(6)
    expect(events.slice(0, 3).every((e) => e.startsWith('start:'))).toBe(true)
  })

  it('one location failing does not stop the others', async () => {
    fetchNwsAlerts
      .mockRejectedValueOnce(new Error('NWS exploded'))
      .mockResolvedValue([])

    await expect(runAlertsCheck()).resolves.toEqual({ locations: 3, checked: 2, unavailable: [], failed: ['loc-a'] })
    // The rejection is reported, but every location was still attempted —
    // that is what Promise.allSettled buys over Promise.all.
    expect(fetchNwsAlerts).toHaveBeenCalledTimes(3)
  })

  it('names every location that failed', async () => {
    fetchNwsAlerts
      .mockRejectedValueOnce(new Error('first failed'))
      .mockRejectedValueOnce(new Error('second failed'))
      .mockResolvedValue([])

    await expect(runAlertsCheck()).resolves.toMatchObject({ checked: 1, failed: ['loc-a', 'loc-b'] })
  })

  it('counts a null NWS result as unavailable, apart from a failure to store', async () => {
    // `null` means the fetch could not be trusted — distinct from `[]`, which
    // means NWS confirmed no active alerts and triggers the pruning delete. An
    // NWS that answered nobody read as a clean run until 2026-12-22 (W3-04).
    fetchNwsAlerts.mockResolvedValue(null)
    await expect(runAlertsCheck()).resolves.toEqual({
      locations: 3,
      checked: 0,
      unavailable: ['loc-a', 'loc-b', 'loc-c'],
      failed: [],
    })
  })

  // The three below are the assertions the comment above was already making in
  // prose. Without them, replacing `if (alerts === null)` with `if (true)` —
  // i.e. never trusting NWS at all, never pruning anything — left this whole
  // file green. Found by mutation testing.

  it('does NOT prune when the fetch was unavailable', async () => {
    // The prune deletes stored rows, so a location whose fetch failed would be
    // left with no alerts at all — which every surface reads as "none active".
    // A failed fetch must never reach it.
    fetchNwsAlerts.mockResolvedValue(null)
    await runAlertsCheck()
    expect(deleteWhere).not.toHaveBeenCalled()
  })

  it('DOES prune when NWS confirms there are no active alerts', async () => {
    // `[]` is a measurement, not a gap: NWS was asked and said none. Anything
    // still stored has been cancelled and must go.
    fetchNwsAlerts.mockResolvedValue([])
    await runAlertsCheck()
    expect(deleteWhere).toHaveBeenCalledTimes(LOCATIONS.length)
  })

  it('scopes the prune to the alerts NWS did not return, not to the whole location', async () => {
    // The `activeIds.length > 0` branch matters: taking the empty-set path with
    // active alerts present would delete the rows just upserted, so a live
    // warning would vanish from every screen that shows it.
    fetchNwsAlerts.mockResolvedValue([])
    await runAlertsCheck()
    const wholeLocation = boundValues(deleteWhere.mock.calls[0]?.[0])

    vi.clearAllMocks()
    selectFrom.mockResolvedValue(LOCATIONS)
    fetchNwsAlerts.mockResolvedValue([
      {
        nws_alert_id: 'urn:oid:2.49.0.1.840.0.abc123',
        event: 'Flash Flood Warning',
        severity: 'Severe',
        certainty: 'Likely',
        headline: 'Flash Flood Warning',
        description: 'Water',
        instruction: null,
        effective: null,
        expires: null,
        ends: null,
      },
    ])
    await runAlertsCheck()
    const scoped = boundValues(deleteWhere.mock.calls[0]?.[0])

    expect(scoped).not.toEqual(wholeLocation)
    expect(scoped).toContain('urn:oid:2.49.0.1.840.0.abc123')
  })

  // alerts_checked_at is what lets a screen tell "no warnings" from "not checked".
  // It must vouch only for a location whose warnings are all stored.

  it('stamps alerts_checked_at on every location NWS answered', async () => {
    fetchNwsAlerts.mockResolvedValue([])
    await runAlertsCheck()
    expect(updateWhere).toHaveBeenCalledTimes(LOCATIONS.length)
  })

  it('stamps when NWS was asked, not when its answer was stored', async () => {
    // Two overlapping runs are ordered by this stamp (`storeAlerts`), so a slow
    // answer must not carry a later time than a quicker answer to a later question.
    let answeredAt = 0
    fetchNwsAlerts.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
      answeredAt = Date.now()
      return []
    })
    await runAlertsCheck()
    const stamp = updateSet.mock.calls[0]?.[0].alerts_checked_at
    expect(stamp?.getTime()).toBeLessThan(answeredAt - 10)
  })

  it('drops an answer older than the one already stored', async () => {
    lockedPlace.mockResolvedValue([{ checkedAt: new Date(Date.now() + 60_000) }])
    fetchNwsAlerts.mockResolvedValue([])
    await runAlertsCheck()
    expect(deleteWhere).not.toHaveBeenCalled()
    expect(updateWhere).not.toHaveBeenCalled()
  })

  it('does not stamp a location whose fetch was unavailable', async () => {
    fetchNwsAlerts.mockResolvedValueOnce(null).mockResolvedValue([])
    await runAlertsCheck()
    expect(updateWhere).toHaveBeenCalledTimes(LOCATIONS.length - 1)
  })

  it('does not stamp a location whose warning failed to store', async () => {
    fetchNwsAlerts.mockResolvedValue([
      {
        nws_alert_id: 'urn:oid:2.49.0.1.840.0.abc123',
        event: 'Flash Flood Warning',
        severity: 'Severe',
        certainty: 'Likely',
        headline: 'Flash Flood Warning',
        description: 'Water',
        instruction: null,
        effective: null,
        expires: null,
        ends: null,
      },
    ])
    upsert.mockRejectedValueOnce(new Error('disk full'))
    await expect(runAlertsCheck()).resolves.toMatchObject({ checked: 2, failed: ['loc-a'] })
    expect(updateWhere).toHaveBeenCalledTimes(LOCATIONS.length - 1)
  })
})

/**
 * The literal values Drizzle bound into a `where` clause.
 *
 * Walks `SQL.queryChunks` rather than serialising the object: a Drizzle SQL
 * node holds a reference to its table, and the table's columns point back at
 * it, so `JSON.stringify` throws on the cycle.
 */
function boundValues(clause: unknown): unknown[] {
  const out: unknown[] = []
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) visit(child)
      return
    }
    if (node === null || typeof node !== 'object') return
    const rec = node as { queryChunks?: unknown; value?: unknown }
    if (rec.queryChunks !== undefined) visit(rec.queryChunks)
    else if ('value' in rec) out.push(rec.value)
  }
  visit(clause)
  return out.flat()
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Two saved places. The locations read is held open by `locationsGate` so a
// snapshot can be taken before the points are known.
let releaseLocations: () => void = () => {}
// The newest stored run per point and model, as `newestFetches` reads it.
let storedRows: { point_key: string; model: string; fetched_at: Date }[] = []
const rows = [
  { lat: '44.0000', lon: '-92.0000', elevation_m: '300' },
  { lat: '45.0000', lon: '-93.0000', elevation_m: '400' },
]
const db = {
  select: () => ({
    from: () =>
      new Promise<typeof rows>((resolve) => {
        releaseLocations = () => resolve(rows)
      }),
  }),
  selectDistinctOn: () => ({
    from: () => ({ where: () => ({ orderBy: async () => storedRows }) }),
  }),
}
vi.mock('../../db/index.js', () => ({ db, pool: {} }))

// What each point's plan asks for: the ensemble alone unless a test says so.
let planned: string[] = ['ensemble']
vi.mock('../weather/modelMetadata.js', () => ({
  fetchAvailability: async () => ({ runs: new Map(), unreadable: [] }),
  planCollection: () => ({ fetch: planned, confirm: [] }),
  staleSources: () => [],
}))
const fetchThermalRun = vi.fn()
vi.mock('./deterministicFetch.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  FORECAST_ONLY_MODELS: [],
  fetchForecastOnlyRuns: vi.fn(),
  fetchThermalRun,
}))

// Each point's ensemble fetch settles only when the test says so, keyed by
// the point's latitude.
const ensembleGates = new Map<number, { resolve: () => void; reject: (e: Error) => void }>()
vi.mock('../weather/openMeteo.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchEnsembleRun: (point: { lat: number }) =>
    new Promise((resolve, reject) => {
      ensembleGates.set(point.lat, { resolve: () => resolve({ fake: true }), reject })
    }),
}))
const storeDeterministicRun = vi.fn()
const storeEnsembleRun = vi.fn(async (): Promise<{ hours: number } | null> => ({ hours: 48 }))
vi.mock('./storeRun.js', () => ({
  storeDeterministicRun,
  storeEnsembleRun,
  confirmRuns: async () => 0,
}))

const { ENSEMBLE_FETCHES_PER_RUN, pickEnsembleFetches, startCollection } = await import('./collectRuns.js')
const { pointKeyForPlace } = await import('./pointKey.js')

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

describe('startCollection snapshot', () => {
  beforeEach(() => {
    ensembleGates.clear()
  })

  it('reports no pending list before the points are known, never an empty one', async () => {
    const c = startCollection(new Date('2026-11-30T09:00:00Z'))
    const s = c.snapshot()
    expect(s.pending).toBeNull()
    expect(s.complete).toBe(false)
    releaseLocations()
    await settle()
    ensembleGates.forEach((g) => g.resolve())
    await c.done
  })

  it('counts a settled point while naming the one still fetching', async () => {
    const c = startCollection(new Date('2026-11-30T09:00:00Z'))
    releaseLocations()
    await settle()
    expect(ensembleGates.size).toBe(2)

    const before = c.snapshot()
    expect(before.points).toBe(2)
    expect(before.pending).toHaveLength(2)

    ensembleGates.get(44)!.resolve()
    await settle()
    const mid = c.snapshot()
    expect(mid.complete).toBe(false)
    expect(mid.runsStored).toBe(1)
    expect(mid.hoursStored).toBe(48)
    expect(mid.pending).toEqual([before.pending!.find((k) => k.startsWith('pt:45'))])

    ensembleGates.get(45)!.reject(new Error('HTTP 429'))
    const result = await c.done
    const end = c.snapshot()
    expect(end.complete).toBe(true)
    expect(end.pending).toEqual([])
    // Only the ensemble was attempted, so its failure fails the whole point.
    expect(result.failed).toHaveLength(1)
    expect(result.failed[0]).toMatch(/^pt:45/)
    expect(end.runsStored).toBe(1)
  })

  it('does not let a later snapshot alter an earlier one', async () => {
    const c = startCollection(new Date('2026-11-30T09:00:00Z'))
    releaseLocations()
    await settle()
    const early = c.snapshot()
    ensembleGates.forEach((g) => g.reject(new Error('down')))
    await c.done
    expect(early.failed).toEqual([])
    expect(early.pending).toHaveLength(2)
  })
})

describe('request and rate-limit counts (#600)', () => {
  beforeEach(() => {
    ensembleGates.clear()
  })

  it('counts every ensemble asked and the ones that ended on a 429, even when the point fails whole', async () => {
    const { UpstreamStatusError } = await import('../weather/openMeteo.js')
    const c = startCollection(new Date('2026-11-30T09:00:00Z'))
    releaseLocations()
    await settle()
    // As `fetchEnsembleBlock` throws it: its own message, the 429 as the cause.
    ensembleGates.get(44)!.reject(
      new Error('Open-Meteo ensemble returned 429: Minutely API request limit exceeded.', {
        cause: new UpstreamStatusError(429, 'Minutely API request limit exceeded.'),
      }),
    )
    ensembleGates.get(45)!.reject(new Error('fetch failed', { cause: new Error('ECONNRESET') }))
    const result = await c.done

    // Both points attempted only the ensemble and lost it, so both fail whole.
    expect(result.failed).toHaveLength(2)
    expect(result.fetches).toEqual({ thermal: 0, forecastOnly: 0, ensemble: 2 })
    expect(result.rateLimited).toEqual({ thermal: 0, forecastOnly: 0, ensemble: 1 })
  })

  it('counts nothing for a model not asked, and no 429 for a fetch that answered', async () => {
    const c = startCollection(new Date('2026-11-30T09:00:00Z'))
    releaseLocations()
    await settle()
    ensembleGates.forEach((g) => g.resolve())
    const result = await c.done
    expect(result.failed).toEqual([])
    expect(result.fetches).toEqual({ thermal: 0, forecastOnly: 0, ensemble: 2 })
    expect(result.rateLimited).toEqual({ thermal: 0, forecastOnly: 0, ensemble: 0 })
  })
})

describe('an answer that stored nothing without throwing (W3-03)', () => {
  const run = (missing: string[]) => ({ result: { models: [], unavailable_models: [] }, rain: null, missing })
  const KEYS = [/^pt:44/, /^pt:45/]

  beforeEach(() => {
    ensembleGates.clear()
  })
  afterEach(() => {
    planned = ['ensemble']
    storeEnsembleRun.mockImplementation(async () => ({ hours: 48 }))
  })

  async function collect(): Promise<Awaited<ReturnType<typeof startCollection>['done']>> {
    const c = startCollection(new Date('2026-12-22T09:00:00Z'))
    releaseLocations()
    await settle()
    ensembleGates.forEach((g) => g.resolve())
    return c.done
  }
  const expectPoints = (keys: string[]): void => {
    expect([...keys].sort()).toEqual(KEYS.map((k) => expect.stringMatching(k) as string))
  }

  it('fails the whole point when it was all the point asked for', async () => {
    planned = ['gfs_seamless']
    fetchThermalRun.mockResolvedValue(run(['gfs_seamless', 'icon_seamless']))
    storeDeterministicRun.mockResolvedValue([])
    const result = await collect()
    expectPoints(result.failed)
    expect(result.runsStored).toBe(0)
  })

  it('names the point in deterministicFailed when the ensemble was stored', async () => {
    planned = ['gfs_seamless', 'ensemble']
    fetchThermalRun.mockResolvedValue(run(['gfs_seamless']))
    storeDeterministicRun.mockResolvedValue([])
    const result = await collect()
    expectPoints(result.deterministicFailed)
    expect(result.failed).toEqual([])
    expect(result.runsStored).toBe(2)
  })

  it('names it when GFS was stored but a rain model was lost', async () => {
    planned = ['gfs_seamless']
    fetchThermalRun.mockResolvedValue(run(['icon_seamless']))
    storeDeterministicRun.mockResolvedValue([{ hours: 336 }])
    const result = await collect()
    expectPoints(result.deterministicFailed)
    expect(result.failed).toEqual([])
    expect(result.hoursStored).toBe(672)
  })

  it('is clean when nothing was missing, even with nothing to store', async () => {
    planned = ['gfs_seamless']
    fetchThermalRun.mockResolvedValue(run([]))
    storeDeterministicRun.mockResolvedValue([])
    const result = await collect()
    expect([...result.failed, ...result.deterministicFailed]).toEqual([])
  })

  it('counts an ensemble that came back but was not stored', async () => {
    storeEnsembleRun.mockResolvedValue(null)
    expectPoints((await collect()).failed)
  })
})

describe('isRateLimited', () => {
  it('finds a 429 on the error or down its cause chain, and nothing else', async () => {
    const { UpstreamStatusError } = await import('../weather/openMeteo.js')
    const { isRateLimited } = await import('./collectRuns.js')
    expect(isRateLimited(new UpstreamStatusError(429, null))).toBe(true)
    expect(isRateLimited(new Error('outer', { cause: new UpstreamStatusError(429, 'x') }))).toBe(true)
    expect(isRateLimited(new UpstreamStatusError(503, null))).toBe(false)
    expect(isRateLimited(new Error('HTTP 429'))).toBe(false)
    expect(isRateLimited('429')).toBe(false)
    expect(isRateLimited(null)).toBe(false)
  })
})

describe('ensemble ration (#600)', () => {
  const at = (iso: string): Date => new Date(iso)

  it('takes the oldest copies first, a point with none before any, then by key', () => {
    const picked = pickEnsembleFetches(
      [
        // Key order would pick a, b, c: age has to win, then key breaks the tie.
        { key: 'a', fetchedAt: at('2026-12-18T10:00:00Z') },
        { key: 'e', fetchedAt: at('2026-12-18T08:00:00Z') },
        { key: 'b', fetchedAt: null },
        { key: 'd', fetchedAt: at('2026-12-18T08:00:00Z') },
        { key: 'c', fetchedAt: at('2026-12-18T09:00:00Z') },
      ],
      3,
    )
    expect([...picked].sort()).toEqual(['b', 'd', 'e'])
  })

  it('asks for every due point under the limit, and none at a limit of 0', () => {
    const due = [{ key: 'a', fetchedAt: null }, { key: 'b', fetchedAt: null }]
    expect(pickEnsembleFetches(due, 8).size).toBe(2)
    expect(pickEnsembleFetches(due, 0).size).toBe(0)
  })

  it('fetches only the ration and names the rest deferred, not failed', async () => {
    const saved = rows.splice(0, rows.length)
    const points = Array.from({ length: ENSEMBLE_FETCHES_PER_RUN + 2 }, (_, i) => ({
      lat: `${40 + i}.0000`,
      lon: '-92.0000',
      elevation_m: '300',
    }))
    rows.push(...points)
    const keyOf = (p: (typeof points)[number]): string =>
      pointKeyForPlace({ lat: parseFloat(p.lat), lon: parseFloat(p.lon), elevation_m: parseFloat(p.elevation_m) })
    // The first two points hold the freshest copies, so they are the ones left
    // for the next collection, against key order.
    storedRows = points.map((p, i) => ({
      point_key: keyOf(p),
      model: 'ensemble',
      fetched_at: new Date(Date.UTC(2026, 11, 18, 0, 59 - i)),
    }))
    ensembleGates.clear()
    try {
      const c = startCollection(new Date('2026-12-18T12:00:00Z'))
      releaseLocations()
      await settle()
      expect(ensembleGates.size).toBe(ENSEMBLE_FETCHES_PER_RUN)
      ensembleGates.forEach((g) => g.resolve())
      const result = await c.done
      expect(result.fetches.ensemble).toBe(ENSEMBLE_FETCHES_PER_RUN)
      expect(result.ensembleDeferred).toEqual(points.slice(0, 2).map(keyOf).sort())
      expect(result.ensembleFailed).toEqual([])
      expect(result.failed).toEqual([])
      expect(c.snapshot().ensembleDeferred).toEqual(result.ensembleDeferred)
    } finally {
      rows.splice(0, rows.length, ...saved)
      storedRows = []
    }
  })
})

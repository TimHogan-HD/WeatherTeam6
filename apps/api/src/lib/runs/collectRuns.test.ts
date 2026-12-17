import { beforeEach, describe, expect, it, vi } from 'vitest'

// Two saved places. The locations read is held open by `locationsGate` so a
// snapshot can be taken before the points are known.
let releaseLocations: () => void = () => {}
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
    from: () => ({ where: () => ({ orderBy: async () => [] }) }),
  }),
}
vi.mock('../../db/index.js', () => ({ db, pool: {} }))

vi.mock('../weather/modelMetadata.js', () => ({
  fetchAvailability: async () => ({ runs: new Map(), unreadable: [] }),
  planCollection: () => ({ fetch: ['ensemble'], confirm: [] }),
  staleSources: () => [],
}))
vi.mock('./deterministicFetch.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  FORECAST_ONLY_MODELS: [],
  fetchForecastOnlyRuns: vi.fn(),
  fetchThermalRun: vi.fn(),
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
vi.mock('./storeRun.js', () => ({
  storeDeterministicRun: vi.fn(),
  storeEnsembleRun: async () => ({ hours: 48 }),
  confirmRuns: async () => 0,
}))

const { startCollection } = await import('./collectRuns.js')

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

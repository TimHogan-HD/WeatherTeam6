import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { locations, tripDayGauges, tripDayOutcomes, tripDayRecords, tripRainRecords, trips } from '../../db/schema.js'

/**
 * What the trip recorder refuses to save, and what may not hold its save up
 * (TST-02, DB-01). The rows it builds are `tripDayRows.test.ts` and its
 * siblings; the SQL is `check:record-trips`, which `ci` replays from a tape.
 */

const NOW = new Date('2026-12-22T13:10:00Z')

let tripRows: Record<string, unknown>[] = []
/** Every table written, in order. */
let written: unknown[] = []
const insert = (table: unknown) => ({
  values: () => ({
    onConflictDoUpdate: async () => {
      written.push(table)
    },
  }),
})
/** What the save rereads under its locks: the trips, the crag, and the trips it is still on. All unchanged. */
const reread = (table: unknown): unknown[] =>
  table === trips
    ? tripRows.map((r) => ({ id: r.tripId, start: r.start, end: r.end }))
    : table === locations
      ? [{ id: 'still here' }]
      : tripRows.map((r) => ({ trip_id: r.tripId }))
const tx = {
  insert,
  select: () => ({
    from: (table: unknown) => ({
      where: () =>
        Object.assign(Promise.resolve(reread(table)), {
          orderBy: () => ({ for: async () => reread(table) }),
          for: async () => reread(table),
        }),
    }),
  }),
}
const db = {
  select: () => ({ from: () => ({ innerJoin: () => ({ innerJoin: () => ({ where: async () => tripRows }) }) }) }),
  insert,
  transaction: async (work: (t: typeof tx) => Promise<unknown>) => work(tx),
}
vi.mock('../../db/index.js', () => ({ db, pool: {} }))
vi.mock('../preferences/preferences.js', () => ({
  readerScoringFor: async () => ({ climbHours: { first: 8, last: 20 } }),
}))
const getScoredSeries = vi.fn()
vi.mock('../runs/fetchHourlySeries.js', () => ({ getScoredSeries }))
const getStoredRewet = vi.fn()
vi.mock('../runs/latestRuns.js', () => ({ getStoredRewet }))
const fetchOutlook = vi.fn()
vi.mock('../weather/ensembleOutlook.js', () => ({ fetchOutlook }))
const fetchGaugeDays = vi.fn()
vi.mock('../weather/asosGauge.js', () => ({ nearestGauge: () => ({ station: 'RGK' }), fetchGaugeDays }))
const fetchVolunteerReports = vi.fn()
vi.mock('../weather/cocorahsGauge.js', () => ({ nearestVolunteerGauges: () => [{ station: 'WI-PC-38' }], fetchVolunteerReports }))
vi.mock('./tripDayRows.js', async (importOriginal) => ({ ...(await importOriginal<object>()), tripDayRows: vi.fn(() => [{}, {}]) }))
vi.mock('./tripRainRows.js', () => ({ tripRainRows: ({ trips: [first] }: { trips: { id: string }[] }) => [{ trip_id: first?.id }] }))
vi.mock('./tripOutcomeRows.js', () => ({ OUTCOME_DAYS: 3, tripOutcomeRows: () => [{ local_date: '2026-12-21' }] }))

const { GAUGES_DONE_BY_MS, recordTripDays } = await import('./recordTripDays.js')
const { tripDayRows } = await import('./tripDayRows.js')

function tripAt(id: string, hours: [number, number] | null = null): Record<string, unknown> {
  return {
    tripId: `trip-${id}-${String(hours?.[0] ?? 'profile')}`,
    start: '2026-12-20',
    end: '2026-12-26',
    climb_first_hour: hours?.[0] ?? null,
    climb_last_hour: hours?.[1] ?? null,
    location: {
      id,
      user_id: 'user',
      lat: '45.0',
      lon: '-92.0',
      elevation_m: null,
      is_climbing_location: true,
      rock_type: 'sandstone',
      aspect: null,
      cliff_angle: null,
    },
  }
}

const series = (fetchedAt: string, unavailable: string | null = null) => ({
  readingsFetchedAt: new Date(fetchedAt),
  series: {
    utc_offset_seconds: -21600,
    readings: { model: 'gfs_seamless', unavailable_reason: unavailable, days: [], past_days: [] },
  },
})

beforeEach(() => {
  vi.clearAllMocks()
  tripRows = [tripAt('a')]
  written = []
  fetchOutlook.mockResolvedValue({ days: [], dates: [], utc_offset_seconds: -21600 })
  getScoredSeries.mockResolvedValue(series('2026-12-22T12:00:00.000Z'))
  getStoredRewet.mockResolvedValue(null)
  fetchGaugeDays.mockResolvedValue([{ local_date: '2026-12-21' }])
  fetchVolunteerReports.mockResolvedValue([])
})

afterEach(() => {
  vi.useRealTimers()
})

describe('recordTripDays', () => {
  it('writes the day records, the trend and the outcomes, then the gauges', async () => {
    const result = await recordTripDays(NOW)
    expect(written).toEqual([tripDayRecords, tripRainRecords, tripDayOutcomes, tripDayGauges])
    expect(result).toMatchObject({ locations: 1, rowsWritten: 2, trendRowsWritten: 1, outcomeRowsWritten: 1, gaugeRowsWritten: 1, failed: [] })
  })

  it('writes nothing for a location whose readings are unavailable', async () => {
    getScoredSeries.mockResolvedValue(series('2026-12-22T12:00:00.000Z', 'no_run'))
    const result = await recordTripDays(NOW)
    expect(written).toEqual([])
    expect(result.failed).toEqual(['a'])
  })

  it('writes nothing when two trips’ hours were scored from different runs', async () => {
    tripRows = [tripAt('a', [6, 10]), { ...tripAt('a', [12, 18]), start: '2026-12-27', end: '2026-12-28' }]
    getScoredSeries
      .mockResolvedValueOnce(series('2026-12-22T06:00:00.000Z'))
      .mockResolvedValueOnce(series('2026-12-22T12:00:00.000Z'))
    const result = await recordTripDays(NOW)
    expect(getScoredSeries).toHaveBeenCalledTimes(2)
    expect(written).toEqual([])
    expect(result.failed).toEqual(['a'])
  })

  it('writes nothing for a location whose outlook failed, and still records the others', async () => {
    tripRows = [tripAt('a'), tripAt('b')]
    fetchOutlook.mockRejectedValueOnce(new Error('upstream 503'))
    const result = await recordTripDays(NOW)
    expect(result).toMatchObject({ locations: 2, rowsWritten: 2, failed: ['a'] })
    expect(written.filter((t) => t === tripDayRecords)).toHaveLength(1)
  })

  it('saves the records without the rewet chance when its read fails', async () => {
    getStoredRewet.mockRejectedValue(new Error('connection terminated'))
    const result = await recordTripDays(NOW)
    expect(result).toMatchObject({ rowsWritten: 2, failed: [] })
    expect(tripDayRows).toHaveBeenCalledWith(expect.objectContaining({ rewet: null }))
  })

  it('has saved the records while a gauge is still being read, and gives the gauges one deadline', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    let answer: (v: unknown[]) => void = () => {}
    fetchGaugeDays.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    fetchOutlook.mockImplementation(async () => {
      vi.setSystemTime(NOW.getTime() + 40_000)
      return { days: [], dates: [], utc_offset_seconds: -21600 }
    })
    const run = recordTripDays(NOW)
    await vi.waitFor(() => expect(fetchGaugeDays).toHaveBeenCalled())
    expect(written).toEqual([tripDayRecords, tripRainRecords, tripDayOutcomes])
    // From the start of the run, not from when the gauges were reached.
    const deadline = NOW.getTime() + GAUGES_DONE_BY_MS
    expect(fetchGaugeDays.mock.calls[0]?.[2]).toBe(deadline)
    expect(fetchVolunteerReports.mock.calls[0]?.[2]).toBe(deadline)
    expect(GAUGES_DONE_BY_MS).toBeLessThan(60_000)
    answer([])
    await expect(run).resolves.toMatchObject({ gaugeRowsWritten: 0, failed: [] })
  })
})

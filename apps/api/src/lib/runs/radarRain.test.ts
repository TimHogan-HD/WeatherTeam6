import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * `collectRadarRain`'s time limit and its counts (W3-07). The SQL is
 * `check:radar-rain`'s job; the database here answers one crag with no hours.
 */

const selects: unknown[][] = []
const inserted: unknown[] = []
const db = {
  select: () => ({ from: () => ({ where: async () => selects.shift() ?? [] }) }),
  insert: () => ({
    values: (rows: unknown[]) => {
      inserted.push(...rows)
      return { onConflictDoUpdate: async () => undefined }
    },
  }),
  delete: () => ({ where: async () => ({ rowCount: 0 }) }),
}
vi.mock('../../db/index.js', () => ({ db, pool: {} }))

const publishedQpeHours = vi.fn<(from: number, to: number, deadline?: number) => Promise<Set<number> | null>>()
const fetchQpeHour = vi.fn<(t: Date, points: unknown, deadline?: number) => Promise<(number | null)[] | null>>()
vi.mock('../weather/mrmsQpe.js', () => ({ inMrmsGrid: () => true, publishedQpeHours, fetchQpeHour }))

const { RADAR_FILES_PER_RUN, collectRadarRain } = await import('./radarRain.js')
const { FETCH_BUDGET_MS } = await import('../weather/openMeteo.js')

const NOW = new Date('2026-12-22T12:02:00Z')
const HOUR = 3_600_000

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  vi.clearAllMocks()
  inserted.length = 0
  selects.splice(0, selects.length, [{ lat: '45', lon: '-92' }], [])
  publishedQpeHours.mockImplementation(async (_from, to) => new Set(Array.from({ length: 20 }, (_, i) => to - i * HOUR)))
  fetchQpeHour.mockResolvedValue([0])
})

afterEach(() => {
  vi.useRealTimers()
})

describe('collectRadarRain', () => {
  it('gives the listing and every file one deadline, inside one budget', async () => {
    const result = await collectRadarRain(NOW)
    const deadline = NOW.getTime() + FETCH_BUDGET_MS
    expect(publishedQpeHours.mock.calls[0]?.[2]).toBe(deadline)
    expect(fetchQpeHour).toHaveBeenCalledTimes(RADAR_FILES_PER_RUN)
    expect(new Set(fetchQpeHour.mock.calls.map((c) => c[2]))).toEqual(new Set([deadline]))
    expect(result).toMatchObject({ hoursStored: 12, hoursFailed: [], hoursRemaining: 8 })
  })

  it('starts no batch once the time is spent, and counts its hours as remaining, not failed', async () => {
    let calls = 0
    fetchQpeHour.mockImplementation(async () => {
      calls += 1
      if (calls === 4) vi.setSystemTime(NOW.getTime() + 44_000)
      return [0]
    })
    const result = await collectRadarRain(NOW)
    expect(fetchQpeHour).toHaveBeenCalledTimes(4)
    expect(result).toMatchObject({ hoursStored: 4, hoursFailed: [], hoursRemaining: 16 })
  })

  it.each([
    ['a value the file marks missing', [null]],
    ['a file short of a value', []],
  ])('stores %s as null, never as a dry hour', async (_label, values) => {
    publishedQpeHours.mockImplementation(async (_from, to) => new Set([to]))
    fetchQpeHour.mockResolvedValue(values)
    await collectRadarRain(NOW)
    expect(inserted).toEqual([expect.objectContaining({ precip_mm: null })])
  })

  it('says a failed listing failed', async () => {
    publishedQpeHours.mockResolvedValue(null)
    await expect(collectRadarRain(NOW)).resolves.toMatchObject({ listingFailed: true, hoursStored: 0 })
  })
})

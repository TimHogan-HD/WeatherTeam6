import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('./mrmsGrib.js', () => ({ readMrmsPoints: vi.fn() }))

const { readMrmsPoints } = await import('./mrmsGrib.js')
const { fetchRainRates, clearRainRateCache, validTimeOfKey } = await import('./mrmsRate.js')

const read = vi.mocked(readMrmsPoints)
const NOW = new Date('2026-10-26T21:20:00Z')
const key = (hhmmss: string, day = '20261026') =>
  `CONUS/PrecipRate_00.00/${day}/MRMS_PrecipRate_00.00_${day}-${hhmmss}.grib2.gz`
const listing = (keys: string[]) =>
  `<?xml version="1.0"?><ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join('')}</ListBucketResult>`
const answer = (status: number, body = ''): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
    arrayBuffer: async () => new ArrayBuffer(8),
  }) as Response
const POINTS = [{ lat: 44.57, lon: -92.53 }, { lat: 45.02, lon: -92.68 }, { lat: 60, lon: -150 }]

describe('fetchRainRates', () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

  beforeEach(() => {
    vi.useFakeTimers()
    clearRainRateCache()
    read.mockReset()
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('reads the newest frame in the listing, and a negative as no coverage', async () => {
    fetchMock
      .mockResolvedValueOnce(answer(200, listing([key('211400'), key('211800'), key('211600')])))
      .mockResolvedValueOnce(answer(200))
    read.mockReturnValueOnce([0.5, 0, -3])
    await expect(fetchRainRates(POINTS, NOW)).resolves.toEqual({
      validAt: new Date('2026-10-26T21:18:00Z'),
      ratesMmH: [0.5, 0, null],
    })
    expect(String(fetchMock.mock.calls[1]![0])).toContain(key('211800'))
  })

  it('lists from 20 minutes back, and both days when that crosses midnight UTC', async () => {
    const after = new Date('2026-10-27T00:16:00Z')
    fetchMock.mockImplementation(async (input) => {
      const u = new URL(String(input))
      if (u.searchParams.get('prefix')?.endsWith('20261026/')) return answer(200, listing([key('235800')]))
      if (u.searchParams.has('prefix')) return answer(200, listing([key('001200', '20261027'), key('001000', '20261027')]))
      return answer(200)
    })
    read.mockReturnValue([0.5, 0, 0])
    // A 00:12 frame is 4 minutes old; looking only at yesterday found 23:58, 18 minutes old, and withheld.
    await expect(fetchRainRates(POINTS, after)).resolves.toMatchObject({ validAt: new Date('2026-10-27T00:12:00Z') })
    const lists = fetchMock.mock.calls.slice(0, 2).map((c) => new URL(String(c[0])).searchParams)
    expect(lists.map((p) => [p.get('prefix'), p.get('start-after')])).toEqual([
      ['CONUS/PrecipRate_00.00/20261026/', key('235600')],
      ['CONUS/PrecipRate_00.00/20261027/', null],
    ])
  })

  it('is null when either day of a midnight listing fails', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, listing([key('235800')]))).mockResolvedValueOnce(answer(403))
    await expect(fetchRainRates(POINTS, new Date('2026-10-27T00:16:00Z'))).resolves.toBeNull()
  })

  it('is null when the newest frame is more than 15 minutes old — no radar, not "no rain"', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, listing([key('210400')]))).mockResolvedValueOnce(answer(200))
    read.mockReturnValueOnce([0, 0, 0])
    await expect(fetchRainRates(POINTS, NOW)).resolves.toBeNull()
  })

  it('is null when the listing holds no frame', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, listing([])))
    await expect(fetchRainRates(POINTS, NOW)).resolves.toBeNull()
  })

  it('is null on a listing 4xx', async () => {
    fetchMock.mockResolvedValueOnce(answer(403))
    await expect(fetchRainRates(POINTS, NOW)).resolves.toBeNull()
  })

  it('is null when the frame cannot be fetched', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, listing([key('211800')]))).mockResolvedValueOnce(answer(404))
    await expect(fetchRainRates(POINTS, NOW)).resolves.toBeNull()
  })

  it('is null once every retry has failed', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))
    const result = fetchRainRates(POINTS, NOW)
    await vi.runAllTimersAsync()
    await expect(result).resolves.toBeNull()
  })

  it('is null when the frame does not decode, and asks again next time', async () => {
    fetchMock
      .mockResolvedValueOnce(answer(200, listing([key('211800')])))
      .mockResolvedValueOnce(answer(200))
      .mockResolvedValueOnce(answer(200, listing([key('211800')])))
      .mockResolvedValueOnce(answer(200))
    read.mockImplementationOnce(() => {
      throw new Error('not GRIB2')
    })
    read.mockReturnValueOnce([1, 1, 1])
    await expect(fetchRainRates(POINTS, NOW)).resolves.toBeNull()
    await expect(fetchRainRates(POINTS, NOW)).resolves.not.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  // A list and a crag's screen opened together each fetched the ~1 MB file (PERF-06).
  it('downloads the file once for two requests at the same time', async () => {
    fetchMock.mockImplementation(async (input) =>
      new URL(String(input)).searchParams.has('prefix') ? answer(200, listing([key('211800')])) : answer(200),
    )
    read.mockReturnValue([0.5, 0, 0])
    const both = await Promise.all([fetchRainRates(POINTS, NOW), fetchRainRates(POINTS, NOW)])
    expect(both.map((r) => r?.ratesMmH)).toEqual([[0.5, 0, 0], [0.5, 0, 0]])
    expect(fetchMock.mock.calls.filter((c) => !String(c[0]).includes('list-type'))).toHaveLength(1)
  })

  it('asks again after a shared download fails', async () => {
    fetchMock.mockResolvedValueOnce(answer(403))
    await expect(Promise.all([fetchRainRates(POINTS, NOW), fetchRainRates(POINTS, NOW)])).resolves.toEqual([null, null])
    fetchMock.mockResolvedValueOnce(answer(200, listing([key('211800')]))).mockResolvedValueOnce(answer(200))
    read.mockReturnValue([0.5, 0, 0])
    await expect(fetchRainRates(POINTS, NOW)).resolves.not.toBeNull()
  })

  it('decodes a point once per frame, and again on a new frame', async () => {
    fetchMock
      .mockResolvedValueOnce(answer(200, listing([key('211800')])))
      .mockResolvedValueOnce(answer(200))
      .mockResolvedValueOnce(answer(200, listing([key('212000')])))
      .mockResolvedValueOnce(answer(200))
    read.mockImplementation((_file, points) => points.map((p) => p.lat / 100))
    const [a, b] = [POINTS[0]!, POINTS[1]!]
    await fetchRainRates([a, b], NOW)
    // The second asks for one point read and one new: only the new one is decoded, and the answer keeps the order asked.
    await expect(fetchRainRates([b, POINTS[2]!], NOW)).resolves.toMatchObject({ ratesMmH: [b.lat / 100, 0.6] })
    expect(read.mock.calls.map((c) => c[1])).toEqual([[a, b], [POINTS[2]]])
    await fetchRainRates([a], new Date(NOW.getTime() + 150_000))
    expect(read).toHaveBeenCalledTimes(3)
    expect(read.mock.calls[2]![1]).toEqual([a])
  })

  it('reuses a frame for two minutes, then lists again', async () => {
    fetchMock
      .mockResolvedValueOnce(answer(200, listing([key('211800')])))
      .mockResolvedValueOnce(answer(200))
      .mockResolvedValueOnce(answer(200, listing([key('212000')])))
      .mockResolvedValueOnce(answer(200))
    read.mockReturnValue([0, 0, 0])
    await fetchRainRates(POINTS, NOW)
    await fetchRainRates(POINTS, new Date(NOW.getTime() + 60_000))
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const later = await fetchRainRates(POINTS, new Date(NOW.getTime() + 150_000))
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(later?.validAt).toEqual(new Date('2026-10-26T21:20:00Z'))
  })

  it('does not fetch the same frame twice when the listing has nothing newer', async () => {
    fetchMock
      .mockResolvedValueOnce(answer(200, listing([key('211800')])))
      .mockResolvedValueOnce(answer(200))
      .mockResolvedValueOnce(answer(200, listing([key('211800')])))
    read.mockReturnValue([0, 0, 0])
    await fetchRainRates(POINTS, NOW)
    await expect(fetchRainRates(POINTS, new Date(NOW.getTime() + 150_000))).resolves.not.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})

describe('validTimeOfKey', () => {
  it('reads the valid time from the file name', () => {
    expect(validTimeOfKey(key('211800'))).toEqual(new Date('2026-10-26T21:18:00Z'))
  })
  it('is null for a name without one', () => {
    expect(validTimeOfKey('CONUS/PrecipRate_00.00/20261026/README.txt')).toBeNull()
  })
})

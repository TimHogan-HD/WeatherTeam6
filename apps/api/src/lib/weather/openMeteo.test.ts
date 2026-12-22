import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  computePercentile,
  parseEnsemble,
  fetchEnsembleRun,
  fetchRecentHourlyPrecip,
  fetchWithRetry,
  UpstreamStatusError,
  FETCH_BUDGET_MS,
  FETCH_TIMEOUT_MS,
  MIN_ATTEMPT_MS,
  type ForecastLocation,
} from './openMeteo.js'

describe('computePercentile', () => {
  it('refuses an empty array rather than answering 0', () => {
    expect(() => computePercentile([], 50)).toThrow(RangeError)
  })

  it('returns the single value for a one-element array', () => {
    expect(computePercentile([7], 50)).toBe(7)
    expect(computePercentile([7], 10)).toBe(7)
    expect(computePercentile([7], 90)).toBe(7)
  })

  it('returns the middle value for an odd-length array at p50', () => {
    expect(computePercentile([1, 3, 5, 7, 9], 50)).toBe(5)
  })

  it('interpolates correctly for p10 and p90', () => {
    const sorted = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18]
    expect(computePercentile(sorted, 10)).toBeCloseTo(1.8)
    expect(computePercentile(sorted, 90)).toBeCloseTo(16.2)
  })
})

const SUFFIX = '_ncep_gefs_seamless'

function makeTimes(date: string, hours = 24): string[] {
  return Array.from({ length: hours }, (_, h) => {
    const hStr = String(h).padStart(2, '0')
    return `${date}T${hStr}:00`
  })
}

function buildSyntheticHourly(
  memberCount: number,
  date: string,
  suffix = SUFFIX,
): Record<string, unknown> {
  const times = makeTimes(date)
  const hourly: Record<string, unknown> = { time: times }

  for (let m = 1; m <= memberCount; m++) {
    const tag = `member${String(m).padStart(2, '0')}`
    hourly[`precipitation_${tag}${suffix}`] = Array(24).fill(m)
    hourly[`temperature_2m_${tag}${suffix}`] = Array(24).fill(20 + m)
    hourly[`windspeed_10m_${tag}${suffix}`] = Array(24).fill(10 + m)
    hourly[`relativehumidity_2m_${tag}${suffix}`] = Array(24).fill(50 + m)
    hourly[`dewpoint_2m_${tag}${suffix}`] = Array(24).fill(5 + m)
    hourly[`shortwave_radiation_${tag}${suffix}`] = Array(24).fill(200 + m * 10)
  }

  return hourly
}

/** The same members under three models' suffixes, as a full enough answer carries them. */
function threeModels(memberCount: number, date: string): Record<string, unknown> {
  return Object.assign(
    {},
    ...[SUFFIX, '_ecmwf_ifs025_ensemble', '_gem_global_ensemble'].map((s) => buildSyntheticHourly(memberCount, date, s)),
  ) as Record<string, unknown>
}

const ZERO_LOC: ForecastLocation = { lat: 34, lon: -116, elevation_m: null }

describe('parseEnsemble', () => {
  it('returns one DailyForecast per date and populates model_sources with gfs_seamless', () => {
    const hourly = buildSyntheticHourly(3, '2025-06-01')
    const result = parseEnsemble(hourly)

    expect(result.days).toHaveLength(1)
    expect(result.days[0]?.date).toBe('2025-06-01')
    expect(result.model_sources).toContain('gfs_seamless')
  })

  it('pools members from all four models and names each one it read', () => {
    // The four models are requested AND read (changed 2026-08-26). This
    // previously listed ecmwf/icon/gem as sources whenever their keys were
    // merely present, while every extraction filtered to GFS — three models
    // named that moved no number on screen. Now they genuinely move numbers.
    //
    // The suffixes are the real ones, verified against the live ensemble API:
    // they are not the model names and cannot be derived from them.
    const hourly = buildSyntheticHourly(3, '2025-06-01')
    for (const suffix of ['_ecmwf_ifs025_ensemble', '_icon_seamless_eps', '_gem_global_ensemble']) {
      hourly[`precipitation_member01${suffix}`] = Array(24).fill(0)
      hourly[`temperature_2m_member01${suffix}`] = Array(24).fill(40)
    }

    const result = parseEnsemble(hourly)

    expect(result.model_sources).toEqual([
      'gfs_seamless',
      'ecmwf_ifs025',
      'icon_seamless_eps',
      'gem_global',
    ])
    // GFS members are flat 21/22/23; the three added members are flat 40. Six
    // member-highs sorted → [21,22,23,40,40,40]. `computePercentile` interpolates,
    // so p50 sits between indices 2 and 3: 23 + (40-23) * 0.5 = 31.5. A GFS-only
    // parse would have said 23, so this pins the pooling and not just the label.
    expect(result.days[0]?.temp_c_max).toBe(31.5)
  })

  it('drops a model from the attribution when it returned no members', () => {
    // A partial upstream response must not be reported as a full ensemble.
    const hourly = buildSyntheticHourly(2, '2025-06-01')
    hourly['precipitation_member01_gem_global_ensemble'] = Array(24).fill(1)

    const result = parseEnsemble(hourly)

    expect(result.model_sources).toEqual(['gfs_seamless', 'gem_global'])
  })

  it('counts a control run as a member, not just the perturbed ones', () => {
    // `precipitation_<model>` with no `_memberNN` is the unperturbed control
    // run. The old filter matched on the literal `_member` prefix and dropped it.
    const hourly = buildSyntheticHourly(1, '2025-06-01')
    hourly['temperature_2m_ncep_gefs_seamless'] = Array(24).fill(31)

    // One perturbed member at 21, one control at 31 → median of [21,31] is 26.
    expect(parseEnsemble(hourly).days[0]?.temp_c_max).toBe(26)
  })

  it('reports no model sources when the payload carries no members at all', () => {
    const result = parseEnsemble({ time: makeTimes('2025-06-01') })
    expect(result.model_sources).toEqual([])
  })

  it('satisfies p10 <= p50 <= p90 ordering on precipitation', () => {
    const hourly = buildSyntheticHourly(10, '2025-06-01')
    const result = parseEnsemble(hourly)
    const day = result.days[0]
    expect(day).toBeDefined()
    if (!day) return

    // Ten members at 24 to 240 mm: the 10th, 50th and 90th percentiles between them.
    expect(day.precip_mm_p10).toBeCloseTo(45.6)
    expect(day.precip_mm_p50).toBeCloseTo(132)
    expect(day.precip_mm_p90).toBeCloseTo(218.4)
  })

  it('aggregates dewpoint and shortwave as daily means', () => {
    const hourly = buildSyntheticHourly(3, '2025-06-01')
    const result = parseEnsemble(hourly)
    const day = result.days[0]
    expect(day).toBeDefined()
    if (!day) return

    // members 1,2,3 with values 5+m and 200+m*10 → means are 7 and 220
    expect(day.dewpoint_c).toBeCloseTo(7)
    expect(day.shortwave_wm2).toBeCloseTo(220)
  })

  it('reads a day no member reported as null, never 0', () => {
    const times = makeTimes('2025-06-02')
    const hourly: Record<string, unknown> = {
      time: times,
      [`precipitation_member01${SUFFIX}`]: Array(24).fill(null),
      [`temperature_2m_member01${SUFFIX}`]: Array(24).fill(null),
      [`windspeed_10m_member01${SUFFIX}`]: Array(24).fill(null),
      [`relativehumidity_2m_member01${SUFFIX}`]: Array(24).fill(null),
    }
    const result = parseEnsemble(hourly)
    const day = result.days[0]
    expect(day).toBeDefined()
    if (!day) return

    expect(day).toEqual({
      date: '2025-06-02',
      precip_mm_p10: null,
      precip_mm_p50: null,
      precip_mm_p90: null,
      temp_c_min: null,
      temp_c_max: null,
      wind_kmh_max: null,
      humidity_pct: null,
      dewpoint_c: null,
      shortwave_wm2: null,
    })
  })

  it('leaves out a member with a gap in the day, instead of counting its missing hours as dry', () => {
    const hourly = buildSyntheticHourly(2, '2025-06-02')
    // A third member, dry for the one hour it reported.
    hourly[`precipitation_member03${SUFFIX}`] = [0, ...Array(23).fill(null)]
    hourly[`temperature_2m_member03${SUFFIX}`] = [-40, ...Array(23).fill(null)]
    const day = parseEnsemble(hourly).days[0]
    // Members 1 and 2 rain 24 and 48 mm; three members with a zero would read 24.
    expect(day?.precip_mm_p50).toBe(36)
    expect(day?.temp_c_min).toBe(21.5)
  })

  it('keeps time/value index alignment when the time axis contains malformed slots', () => {
    const hourly: Record<string, unknown> = {
      time: ['2025-06-04T00:00', null, '2025-06-04T01:00'],
      [`precipitation_member01${SUFFIX}`]: [1, 99, 2],
    }
    const result = parseEnsemble(hourly)
    const day = result.days[0]
    expect(day).toBeDefined()
    if (!day) return

    // The malformed slot (value 99) is skipped, not shifted onto 01:00.
    expect(day.precip_mm_p50).toBe(3)
  })

  it('treats string sentinels, NaN, and undefined in member arrays as missing — no NaN leaks', () => {
    const times = makeTimes('2025-06-03', 4)
    const hourly: Record<string, unknown> = {
      time: times,
      [`precipitation_member01${SUFFIX}`]: [1, 'M', NaN, undefined],
      [`precipitation_member02${SUFFIX}`]: [1, 0, 0, 2],
      [`temperature_2m_member01${SUFFIX}`]: ['-', 20, NaN, 22],
      [`temperature_2m_member02${SUFFIX}`]: [20, 21, 22, 21],
      [`windspeed_10m_member01${SUFFIX}`]: [NaN, 'T', 15, undefined],
      [`relativehumidity_2m_member01${SUFFIX}`]: ['NaN', NaN, 60, 70],
    }
    const result = parseEnsemble(hourly)
    const day = result.days[0]
    expect(day).toBeDefined()
    if (!day) return

    // Member 1 has gaps in every variable, so only member 2's whole day counts.
    expect(day.precip_mm_p50).toBe(3)
    expect(day.temp_c_min).toBe(20)
    expect(day.temp_c_max).toBe(22)
    expect(day.wind_kmh_max).toBeNull()
    expect(day.humidity_pct).toBeNull()
    for (const v of Object.values(day)) {
      if (typeof v === 'number') expect(isNaN(v)).toBe(false)
    }
  })
})

/** The daily half of an ensemble run — what the forecast and the stored run both carry. */
const ensembleDaily = async (loc: ForecastLocation) => (await fetchEnsembleRun(loc)).daily

describe('fetchEnsembleRun — daily figures', () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

  beforeEach(() => {
    vi.useFakeTimers()
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('constructs URL with correct lat, lon, models, and hourly params', async () => {
    const mockHourly = threeModels(2, '2025-06-01')
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ latitude: 34.0, longitude: -116.0, utc_offset_seconds: 0, hourly: mockHourly }),
    } as Response)

    await ensembleDaily(ZERO_LOC)

    const calledUrl = fetchMock.mock.calls[0]?.[0]
    expect(typeof calledUrl).toBe('string')
    if (typeof calledUrl !== 'string') return
    expect(calledUrl).toContain('latitude=34')
    expect(calledUrl).toContain('longitude=-116')
    expect(calledUrl).toContain('models=')
    expect(calledUrl).toContain('hourly=')
    expect(calledUrl).toContain('dewpoint_2m')
    expect(calledUrl).toContain('shortwave_radiation')
  })

  it('sums a day past a clock change over that day\'s own hours', async () => {
    const time = Array.from({ length: 48 }, (_, i) => new Date(Date.parse('2027-03-13T00:00Z') + i * 3_600_000).toISOString().slice(0, 16))
    // 23:00 on Friday's clock is midnight on 15 March, a day this answer does not hold.
    const rain = time.map((t) => (t === '2027-03-14T22:00' ? 2 : t === '2027-03-14T23:00' ? 7 : 0))
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        utc_offset_seconds: -6 * 3600,
        timezone: 'America/Chicago',
        hourly: {
          time,
          precipitation_ncep_gefs_seamless: rain,
          precipitation_ecmwf_ifs025_ensemble: rain,
          precipitation_gem_global_ensemble: rain,
          temperature_2m_ncep_gefs_seamless: time.map(() => 10),
        },
      }),
    } as Response)

    const { daily, hours } = await fetchEnsembleRun(ZERO_LOC)
    expect(daily.time_zone).toBe('America/Chicago')
    expect(daily.days.map((d) => [d.date, d.precip_mm_p50])).toEqual([
      ['2027-03-13', 0],
      ['2027-03-14', 2],
    ])
    // The hours keep the stamps as sent: that is what turns them into instants.
    expect(hours[hours.length - 1]?.valid_at_local).toBe('2027-03-14T23:00')
  })

  it('returns parsed OpenMeteoResult on success', async () => {
    const mockHourly = threeModels(3, '2025-06-01')
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ latitude: 34.0, longitude: -116.0, utc_offset_seconds: 0, hourly: mockHourly }),
    } as Response)

    const result = await ensembleDaily(ZERO_LOC)

    expect(result.days).toHaveLength(1)
    expect(result.model_sources).toContain('gfs_seamless')
    // Every member rains 1-3 mm an hour, so each re-wets the rock.
    expect(result.rewet).toEqual([{ local_date: '2025-06-01', members_rewet: 9, member_count: 9 }])
  })

  it('applies lapse-rate correction when crag elevation differs from model grid', async () => {
    const mockHourly = threeModels(3, '2025-06-01')
    // Members 1,2,3 → temperature_2m values 21,22,23. Min=21, Max=23.
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        latitude: 34.0,
        longitude: -116.0,
        utc_offset_seconds: 0,
        elevation: 500,
        hourly: mockHourly,
      }),
    } as Response)

    const result = await ensembleDaily({ lat: 34, lon: -116, elevation_m: 2000 })
    const day = result.days[0]
    expect(day).toBeDefined()
    if (!day) return

    // Members 1,2,3 each hold a flat 21/22/23 °C, so every member's daily high
    // equals its low and the ensemble median of both is the middle member: 22.
    // This used to assert 23/21 — the max and min across every member *and*
    // hour, i.e. the most extreme member rather than the central estimate.
    // elevationDelta = 2000 - 500 = 1500m → correction = 1500 * 0.0065 = 9.75°C reduction
    expect(day.temp_c_max).toBeCloseTo(22 - 9.75, 2)
    expect(day.temp_c_min).toBeCloseTo(22 - 9.75, 2)
  })

  it('skips lapse-rate correction when location elevation_m is null', async () => {
    const mockHourly = threeModels(3, '2025-06-01')
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        latitude: 34.0,
        longitude: -116.0,
        utc_offset_seconds: 0,
        elevation: 500,
        hourly: mockHourly,
      }),
    } as Response)

    const result = await ensembleDaily({ lat: 34, lon: -116, elevation_m: null })
    const day = result.days[0]
    expect(day).toBeDefined()
    if (!day) return

    // Members 1,2,3 with flat temps 21,22,23 → the median member is 22 for both
    // the high and the low, and no lapse-rate correction is applied.
    expect(day.temp_c_max).toBe(22)
    expect(day.temp_c_min).toBe(22)
  })

  it('lapse-rate is applied to temp only — precip, wind, dewpoint, shortwave unchanged', async () => {
    const mockHourly = threeModels(3, '2025-06-01')
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        latitude: 34.0,
        longitude: -116.0,
        utc_offset_seconds: 0,
        elevation: 500,
        hourly: mockHourly,
      }),
    } as Response)

    const corrected = await ensembleDaily({ lat: 34, lon: -116, elevation_m: 2000 })

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        latitude: 34.0,
        longitude: -116.0,
        utc_offset_seconds: 0,
        elevation: 500,
        hourly: mockHourly,
      }),
    } as Response)
    const uncorrected = await ensembleDaily({ lat: 34, lon: -116, elevation_m: 500 })

    const a = corrected.days[0]
    const b = uncorrected.days[0]
    expect(a).toBeDefined()
    expect(b).toBeDefined()
    if (!a || !b) return

    expect(a.precip_mm_p50).toBe(b.precip_mm_p50)
    expect(a.wind_kmh_max).toBe(b.wind_kmh_max)
    expect(a.dewpoint_c).toBe(b.dewpoint_c)
    expect(a.shortwave_wm2).toBe(b.shortwave_wm2)
    expect(a.humidity_pct).toBe(b.humidity_pct)
  })

  const answer = (body: unknown) =>
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => body } as Response)

  it('refuses a 200 in which fewer than three models reported any rain figure', async () => {
    const hourly = threeModels(2, '2025-06-01')
    // GEM's columns are there, with nothing in them.
    for (const key of Object.keys(hourly)) if (key.includes('gem_global')) hourly[key] = Array(24).fill(null)
    answer({ utc_offset_seconds: 0, hourly })
    await expect(fetchEnsembleRun(ZERO_LOC)).rejects.toThrow('2 of 4 models')
  })

  it('refuses a response with no offset, rather than stamping local hours as UTC', async () => {
    answer({ hourly: threeModels(2, '2025-06-01') })
    await expect(fetchEnsembleRun(ZERO_LOC)).rejects.toThrow('utc_offset_seconds')
  })

  it('refuses a run with no temperatures, which would replace a good stored one', async () => {
    const hourly = threeModels(2, '2025-06-01')
    for (const key of Object.keys(hourly)) if (key.startsWith('temperature')) delete hourly[key]
    answer({ utc_offset_seconds: 0, hourly })
    await expect(fetchEnsembleRun(ZERO_LOC)).rejects.toThrow('no temperatures')
  })

  it('throws after exhausting retries on persistent 5xx', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 503,
      text: async () => 'Service Unavailable',
    } as Response)

    const settled = fetchEnsembleRun(ZERO_LOC).catch((e: unknown) => e)
    await vi.runAllTimersAsync()
    const result = await settled

    expect(result).toBeInstanceOf(Error)
    expect((result as Error).message).toContain('HTTP 503')
    expect((result as Error).message).toContain('0 of 4 models')
    // Four attempts at the four-model request, then two at each model alone.
    expect(fetchMock).toHaveBeenCalledTimes(4 + 4 * 2)
  })
})

describe('fetchEnsembleRun — one model at a time when the four-model request fails', () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

  beforeEach(() => {
    vi.useFakeTimers()
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const failure = { ok: false, status: 500, text: async () => '{"reason":"Something went wrong."}' } as Response

  /**
   * Live shape (2026-10-13): Open-Meteo 500s the whole request when one model is
   * broken, and answers a one-model request with unsuffixed columns. Member counts
   * differ per model so the pooled counts show which model each came from.
   */
  function upstream(opts: { broken: string[]; members: Record<string, number>; date?: Record<string, string> }) {
    fetchMock.mockImplementation(async (input) => {
      const models = new URL(String(input)).searchParams.get('models') ?? ''
      if (models.includes(',') || opts.broken.includes(models)) return failure
      const hourly = buildSyntheticHourly(opts.members[models] ?? 1, opts.date?.[models] ?? '2025-06-01', '')
      return {
        ok: true,
        status: 200,
        json: async () => ({ elevation: 100, utc_offset_seconds: -21600, hourly }),
      } as Response
    })
  }

  async function run() {
    const settled = fetchEnsembleRun(ZERO_LOC).catch((e: unknown) => e)
    await vi.runAllTimersAsync()
    return settled
  }

  it('pools the three models that answered and names only them', async () => {
    upstream({
      broken: ['icon_seamless_eps'],
      members: { gfs_seamless: 2, ecmwf_ifs025: 3, gem_global: 4 },
    })

    const result = await run()
    if (result instanceof Error) throw result
    const { daily, hours } = result as Awaited<ReturnType<typeof fetchEnsembleRun>>

    expect(daily.model_sources).toEqual(['gfs_seamless', 'ecmwf_ifs025', 'gem_global'])
    expect(daily.utc_offset_seconds).toBe(-21600)
    expect(hours[0]?.model_member_counts).toEqual({ gfs_seamless: 2, ecmwf_ifs025: 3, gem_global: 4 })
    expect(hours[0]?.member_count).toBe(9)
  })

  it('withholds the forecast when two models are down', async () => {
    upstream({ broken: ['icon_seamless_eps', 'gem_global'], members: {} })

    const result = await run()
    expect(result).toBeInstanceOf(Error)
    expect((result as Error).message).toContain('2 of 4 models')
  })

  it('drops a model whose time axis differs rather than aligning it', async () => {
    upstream({ broken: [], members: { gem_global: 4 }, date: { gem_global: '2025-06-02' } })

    const result = await run()
    if (result instanceof Error) throw result
    const { daily } = result as Awaited<ReturnType<typeof fetchEnsembleRun>>
    expect(daily.model_sources).toEqual(['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless_eps'])
  })

  it('does not fan out on a 4xx, which every one-model request would get too', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 400, text: async () => 'bad' } as Response)

    const result = await run()
    expect(result).toBeInstanceOf(Error)
    expect((result as Error).message).toContain('400')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not fan out on a rate limit, which one-model requests would only deepen', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429, text: async () => 'slow down' } as Response)

    const result = await run()
    expect(result).toBeInstanceOf(Error)
    expect((result as Error).message).toContain('429')
    // fetchWithRetry's own four attempts at the four-model request, and nothing after.
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('names which limit a 429 hit, from the body Open-Meteo sends (#600)', async () => {
    const body = JSON.stringify({ error: true, reason: 'Minutely API request limit exceeded. Please try again in one minute.' })
    fetchMock.mockImplementation(async () => ({ ok: false, status: 429, text: async () => body }) as Response)

    const result = await run()
    expect((result as Error).message).toBe(
      'Open-Meteo ensemble returned 429: Minutely API request limit exceeded. Please try again in one minute.',
    )
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('names the cause of a network failure, not only "fetch failed" (#629)', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }))

    const result = await run()
    expect((result as Error).message).toContain('fetch failed')
    expect((result as Error).message).toContain('ECONNRESET')
  })
})

describe('fetchWithRetry — the reason an upstream gives', () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>
  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  const failWith = (status: number, text: string) =>
    fetchMock.mockImplementation(async () => ({ ok: false, status, text: async () => text }) as Response)
  const thrown = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e)

  it('keeps a JSON body’s reason, flattened and cut to length', async () => {
    failWith(429, JSON.stringify({ error: true, reason: `Hourly API request\nlimit ${'x'.repeat(400)}` }))
    const err = await thrown(fetchWithRetry('https://example.test', 1))
    expect(err).toBeInstanceOf(UpstreamStatusError)
    const { status, reason, message } = err as UpstreamStatusError
    expect(status).toBe(429)
    expect(reason).not.toContain('\n')
    expect(reason?.startsWith('Hourly API request limit x')).toBe(true)
    expect(reason).toHaveLength(160)
    expect(message).toBe(`HTTP 429: ${reason}`)
  })

  it('says only the status for a body with no reason: an error page never reaches a log', async () => {
    for (const body of ['<html>502 Bad Gateway</html>', '{"error":true}', '{"reason":42}', '{"reason":"  "}', 'null', '']) {
      failWith(502, body)
      const err = await thrown(fetchWithRetry('https://example.test', 1))
      expect((err as Error).message).toBe('HTTP 502')
      expect((err as UpstreamStatusError).reason).toBeNull()
    }
  })

  it('says only the status when the body cannot be read', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 503, text: async () => { throw new Error('aborted') } }) as unknown as Response)
    const err = await thrown(fetchWithRetry('https://example.test', 1))
    expect((err as Error).message).toBe('HTTP 503')
  })
})

describe('fetchWithRetry — total time budget', () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>
  /** The per-attempt timeout each call asked for, in call order. */
  let timeouts: number[]

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-03T12:00:00Z'))
    timeouts = []
    // AbortSignal.timeout runs on a real timer; record the limit and let the hung fetch
    // below spend exactly that much fake time, as a connection that never answers would.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
      timeouts.push(ms)
      return new AbortController().signal
    })
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  /** An upstream that accepts the connection and never answers. */
  function hang() {
    fetchMock.mockImplementation(async () => {
      vi.setSystemTime(Date.now() + (timeouts.at(-1) ?? 0))
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    })
  }

  async function settle<T>(p: Promise<T>): Promise<T | Error> {
    const caught = p.catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))))
    await vi.runAllTimersAsync()
    return caught
  }

  it('stops retrying a hung upstream inside the budget, not after four full timeouts', async () => {
    hang()
    const start = Date.now()

    const result = await settle(fetchWithRetry('https://example.test/'))

    expect(result).toBeInstanceOf(Error)
    // 25 s, 1 s backoff, then only the 19 s left; no room for a third attempt.
    expect(timeouts).toEqual([FETCH_TIMEOUT_MS, FETCH_BUDGET_MS - FETCH_TIMEOUT_MS - 1_000])
    expect(Date.now() - start).toBeLessThanOrEqual(FETCH_BUDGET_MS)
  })

  it('makes no attempt once a shared deadline has passed', async () => {
    const result = await settle(fetchWithRetry('https://example.test/', 4, undefined, Date.now() + MIN_ATTEMPT_MS - 1))

    expect(result).toBeInstanceOf(Error)
    expect((result as Error).message).toBe('fetch budget spent')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('still makes all four attempts when each fails fast', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503 } as Response)

    const result = await settle(fetchWithRetry('https://example.test/'))

    expect((result as Error).message).toBe('HTTP 503')
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('keeps the ensemble request and its one-model fallback inside one budget', async () => {
    hang()
    const start = Date.now()

    const result = await settle(fetchEnsembleRun(ZERO_LOC))

    // The four-model request spends the budget; the fallback finds none left and withholds.
    expect(result).toBeInstanceOf(Error)
    expect((result as Error).message).toContain('no time left to ask the models alone')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(Date.now() - start).toBeLessThanOrEqual(FETCH_BUDGET_MS)
  })
})

describe('fetchRecentHourlyPrecip', () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('asks for the kind of precipitation and keeps an unknown half as unknown', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        utc_offset_seconds: -21600,
        hourly: {
          time: ['2026-09-22T00:00', '2026-09-22T01:00', '2026-09-22T02:00', '2026-09-22T03:00'],
          precipitation_gfs_seamless: [1.2, 0.8, 0.5, null],
          rain_gfs_seamless: [1.0, 0, 0.5, null],
          showers_gfs_seamless: [0.2, 0, null, null],
          snowfall_gfs_seamless: [0, 0.56, 0, null],
          precipitation_ecmwf_ifs025: [3, 0, 0, 0],
          rain_ecmwf_ifs025: [3, 0, 0, 0],
          showers_ecmwf_ifs025: [0, 0, 0, 0],
          snowfall_ecmwf_ifs025: [0, 0, 0, 0],
        },
      }),
    } as Response)

    const result = await fetchRecentHourlyPrecip(39.9, -105.3, 6, ['gfs_seamless', 'ecmwf_ifs025'])

    const url = String(fetchMock.mock.calls[0]?.[0])
    expect(url).toContain('hourly=precipitation%2Crain%2Cshowers%2Csnowfall')
    expect(url).toContain('models=gfs_seamless%2Cecmwf_ifs025')
    expect(url).toContain('past_days=6')
    expect(result.models.map((m) => m.model)).toEqual(['gfs_seamless', 'ecmwf_ifs025'])
    expect(result.models[0]?.hours).toEqual([
      // Liquid is rain plus showers.
      { valid_at_local: '2026-09-22T00:00', precip_mm: 1.2, rain_mm: 1.2, snowfall_cm: 0 },
      { valid_at_local: '2026-09-22T01:00', precip_mm: 0.8, rain_mm: 0, snowfall_cm: 0.56 },
      // No showers figure: the liquid part is unknown, not the rain alone.
      { valid_at_local: '2026-09-22T02:00', precip_mm: 0.5, rain_mm: null, snowfall_cm: 0 },
      // A null precipitation hour is dropped.
    ])
    // Each model reads its own suffixed columns, not another's.
    expect(result.models[1]?.hours.map((h) => h.precip_mm)).toEqual([3, 0, 0, 0])
  })

  it('reads a single model from its unsuffixed columns', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        utc_offset_seconds: 0,
        hourly: { time: ['2026-09-22T00:00'], precipitation: [2], rain: [2], showers: [0], snowfall: [0] },
      }),
    } as Response)

    const result = await fetchRecentHourlyPrecip(39.9, -105.3, 6, ['gfs_seamless'])

    expect(result.models[0]?.hours).toEqual([
      { valid_at_local: '2026-09-22T00:00', precip_mm: 2, rain_mm: 2, snowfall_cm: 0 },
    ])
  })
})

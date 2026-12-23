import { describe, it, expect, vi } from 'vitest'
import { TODAY_SCORE_ENDS_HOUR } from '@weatherteam6/types'
import {
  DEFAULT_WINDOW_MIN_SCORE,
  THERMAL_MODEL,
  buildHourlyReadings,
  waitForRainNow,
  type BuildReadingsInput,
} from './hourlyReadings.js'
import type { DeterministicRuns, ModelRun, RunHour } from './latestRuns.js'
import { saturationVapourPressureKpa } from '../scoring/rockThermal.js'
import { FALLING_MAX_SCORE } from '../scoring/cragModel.js'

/**
 * Every fixture here is built from real instants on a real clock, because the
 * two things this module can get wrong are both about time: which hours feed
 * the calculation, and which come back out. A fixture of three synthetic hours
 * could not reach either — `defect-patterns.md` §11.
 */

function dewPointC(tempC: number, rhPct: number): number {
  const es = saturationVapourPressureKpa(tempC)!
  const ln = Math.log((es * rhPct) / 100 / 0.6108)
  return (237.3 * ln) / (17.27 - ln)
}

const OFFSET = 0
const NOW = new Date('2026-09-21T12:00:00Z')

/** Hours running from `hoursBack` before NOW to `hoursForward` after it. */
function runHours(
  hoursBack: number,
  hoursForward: number,
  over: Partial<RunHour> = {},
): RunHour[] {
  const out: RunHour[] = []
  for (let i = -hoursBack; i <= hoursForward; i++) {
    out.push({
      valid_at: new Date(NOW.getTime() + i * 3_600_000),
      temp_c: 14,
      dewpoint_c: dewPointC(14, 45),
      humidity_pct: 45,
      precip_mm: 0,
      wind_kmh: 10,
      wind_gust_kmh: 15,
      wind_dir_deg: 200,
      cloud_pct: 0,
      precip_prob_pct: 0,
      pressure_hpa: 1010,
      shortwave_wm2: 0,
      sunshine_s: null,
      rain_median_mm: 0,
      snow_median_mm: null,
      snow_depth_m: null,
      ...over,
    })
  }
  return out
}

/** The models behind an ordinary run's median; null is a run too few of them answered for. */
const MEDIAN_MODELS = ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless', 'gem_seamless']

function model(name: string, hours: RunHour[], rainModels: string[] | null = MEDIAN_MODELS): ModelRun {
  return {
    model: name,
    hours,
    probability_is_shared: false,
    rain_models: rainModels,
    fetched_at: NOW,
    checked_at: NOW,
  }
}

function deterministic(models: ModelRun[]): DeterministicRuns {
  return {
    models,
    unavailable_models: [],
    utc_offset_seconds: OFFSET,
    time_zone: null,
    fetched_at: NOW,
    checked_at: NOW,
  }
}

/** The local dates a 7-day window covers from NOW at UTC. */
const DATES = [
  '2026-09-21',
  '2026-09-22',
  '2026-09-23',
  '2026-09-24',
  '2026-09-25',
  '2026-09-26',
  '2026-09-27',
]

const input = (over: Partial<BuildReadingsInput> = {}): BuildReadingsInput => ({
  deterministic: deterministic([model(THERMAL_MODEL, runHours(120, 48))]),
  dates: DATES,
  utcOffsetSeconds: OFFSET,
  rockType: 'granite',
  lat: 36.13,
  lon: -115.43,
  now: NOW,
  ...over,
})

describe('which model the readings come from', () => {
  it('derives them from the thermal model and names it', () => {
    const out = buildHourlyReadings(input())
    expect(out.model).toBe(THERMAL_MODEL)
    expect(out.unavailable_reason).toBeNull()
    expect(out.hours.length).toBeGreaterThan(0)
  })

  /**
   * The attribution rule, and the reason this is not just "use whichever model
   * the series picked". `gem_seamless` reports shortwave ~3x too high past day
   * 4 (issue #155), so irradiance comes from one model — and if that model is
   * not here, the honest answer is no reading, not another model's numbers.
   */
  it('withholds entirely when the thermal model did not answer, even if others did', () => {
    const out = buildHourlyReadings(
      input({
        deterministic: deterministic([
          model('gem_seamless', runHours(120, 48)),
          model('icon_seamless', runHours(120, 48)),
        ]),
      }),
    )
    expect(out.unavailable_reason).toBe('model_unavailable')
    expect(out.model).toBeNull()
    expect(out.hours).toEqual([])
    expect(out.days).toEqual([])
  })

  it('withholds when the thermal model is present but carried no hours', () => {
    const out = buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, [])]) }),
    )
    expect(out.unavailable_reason).toBe('model_unavailable')
  })
})

describe('the trailing history', () => {
  /**
   * The property `collect-runs`' `past_days` exists for. `T_mass` refuses a
   * series under 96 hours, so a run with only forecast hours scores nothing —
   * and that is a different answer from "these are bad days".
   */
  it('reports insufficient_history rather than a run of unscored hours', () => {
    const out = buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, runHours(0, 48))]) }),
    )
    expect(out.unavailable_reason).toBe('insufficient_history')
    expect(out.hours).toEqual([])
  })

  it('scores once there is enough history behind the window', () => {
    const out = buildHourlyReadings(input())
    expect(out.unavailable_reason).toBeNull()
    expect(out.hours.some((h) => h.score !== null)).toBe(true)
  })

  /**
   * The history is an input, not output. A past hour that reached the response
   * would be a forecast surface showing yesterday — and worse, it would shift
   * every index if a client ever joined by position.
   */
  it('never returns an hour from before the window', () => {
    const out = buildHourlyReadings(input())
    const earliest = Math.min(...out.hours.map((h) => Date.parse(h.valid_at)))
    expect(earliest).toBeGreaterThanOrEqual(Date.parse('2026-09-21T00:00:00Z'))
    // And the 120 hours of history really were supplied — otherwise this test
    // passes for the wrong reason.
    expect(out.hours.length).toBeLessThan(120 + 48)
  })

  /**
   * The Precip tab draws the rock under the past week's rain, so the history
   * comes back — as the rock's state only, beside `hours` rather than in it.
   */
  it('returns the history before the window as rock state alone, in order', () => {
    const out = buildHourlyReadings(input())
    const history = out.rock_history ?? []
    // 120 hours back from 12:00 on the 21st: everything before its midnight.
    expect(history).toHaveLength(120 - 12)
    expect(history.every((h) => Date.parse(h.valid_at) < Date.parse('2026-09-21T00:00:00Z'))).toBe(true)
    expect(history.map((h) => h.valid_at)).toEqual([...history.map((h) => h.valid_at)].sort())
    // Nothing but the instant and the rock: a past hour carries no score.
    for (const h of history) expect(Object.keys(h).sort()).toEqual(['rock', 'valid_at'])
    // The window's own hours never repeat in the history.
    const inWindow = new Set(out.hours.map((h) => h.valid_at))
    expect(history.some((h) => inWindow.has(h.valid_at))).toBe(false)
  })

  it('publishes the day before the window as full readings, for a check entered the next day', () => {
    const out = buildHourlyReadings(input())
    const yesterday = out.yesterday_hours ?? []
    // The 20th, the day before the window's first date, and nothing else.
    expect(yesterday.length).toBeGreaterThan(0)
    expect(yesterday.every((h) => h.valid_at.startsWith('2026-09-20'))).toBe(true)
    // A full reading, score included, unlike the rock-only history.
    expect(yesterday.every((h) => 'score' in h && 'friction' in h)).toBe(true)
    expect(yesterday.some((h) => h.score !== null)).toBe(true)
    // Every published hour has a known rock state; the history agrees hour by hour.
    const history = new Map((out.rock_history ?? []).map((h) => [h.valid_at, h.rock]))
    for (const h of yesterday) expect(history.get(h.valid_at)).toEqual(h.rock)
  })

  it('leaves out of the day before the window any hour whose rock rests on the walk’s starting guess', () => {
    // History starts at 12:00 on the 19th on slow-drying rock, so the walk's
    // "it just rained" start is still drying through yesterday: those hours are
    // the guess talking, and the history publishes them as unread.
    const out = buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, runHours(48, 48))]), rockType: 'sandstone' }),
    )
    const history = (out.rock_history ?? []).filter((h) => h.valid_at.startsWith('2026-09-20'))
    const unread = history.filter((h) => h.rock === null).map((h) => h.valid_at)
    expect(unread.length).toBeGreaterThan(0)
    const published = new Set((out.yesterday_hours ?? []).map((h) => h.valid_at))
    for (const at of unread) expect(published.has(at)).toBe(false)
  })

  it('does not take a shower on the walk’s starting guess as a reset (#787)', () => {
    // 0.6 mm, over the old "real rain" line, early in a short history on slow rock: since #533
    // rain adds to what the guess left, so the hours after it still rest on the guess.
    const hours = runHours(48, 48).map((h) =>
      h.valid_at.getTime() === Date.parse('2026-09-19T14:00:00Z') ? { ...h, rain_median_mm: 0.6, precip_mm: 0.6 } : h,
    )
    const out = buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, hours, ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless'])]), rockType: 'sandstone' }),
    )
    const history = (out.rock_history ?? []).filter((h) => h.valid_at > '2026-09-19T14:00:00.000Z')
    expect(history.length).toBeGreaterThan(0)
    expect(history.every((h) => h.rock === null || h.rock.level === 'dry')).toBe(true)
    expect((out.yesterday_hours ?? []).every((h) => h.rock?.level === 'dry')).toBe(true)
  })

  it('keeps an hour the model could not read as null, never as dry', () => {
    const history = buildHourlyReadings(input()).rock_history ?? []
    // The first hours of the walk precede T_mass's span: there is no reading yet.
    expect(history[0]?.rock).toBeNull()
    expect(history.some((h) => h.rock !== null)).toBe(true)
  })

  it('reports rain in the history as wet rock', () => {
    // A soaking two days before NOW, inside the history.
    const hours = runHours(120, 48).map((h) =>
      h.valid_at.getTime() >= Date.parse('2026-09-19T08:00:00Z') && h.valid_at.getTime() <= Date.parse('2026-09-19T11:00:00Z')
        ? { ...h, rain_median_mm: 3, precip_mm: 3, humidity_pct: 95 }
        : h,
    )
    const out = buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, hours, ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless'])]) }),
    )
    const at = (iso: string) => out.rock_history?.find((h) => h.valid_at === iso)?.rock?.level
    expect(at('2026-09-19T11:00:00.000Z')).toBe('wet')
    // Before that rain the clock was still running on its starting guess
    // ("it just rained"): wet or drying there would be the guess talking.
    const before = (out.rock_history ?? []).filter((h) => h.valid_at < '2026-09-19T08:00:00.000Z')
    expect(before.every((h) => h.rock === null || h.rock.level === 'dry')).toBe(true)
  })

  it('wets rock through snow as through the same amount of rain, whatever the air (2026-12-16)', () => {
    const storm = (snow: number | null, tempC = -1) =>
      runHours(120, 48).map((h) =>
        h.valid_at.getTime() >= Date.parse('2026-09-19T08:00:00Z') && h.valid_at.getTime() <= Date.parse('2026-09-19T11:00:00Z')
          ? { ...h, rain_median_mm: 3, snow_median_mm: snow, precip_mm: 3, humidity_pct: 95, temp_c: tempC }
          : h,
      )
    const read = (snow: number | null, tempC?: number) =>
      buildHourlyReadings(
        input({ deterministic: deterministic([model(THERMAL_MODEL, storm(snow, tempC), ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless'])]) }),
      ).rock_history?.find((h) => h.valid_at === '2026-09-19T11:00:00.000Z')?.rock?.level
    expect(read(0)).toBe('wet')
    // Unknown snow is rain.
    expect(read(null)).toBe('wet')
    // All snow, at -1 °C and at -10 °C: Barn Bluff read Dry the hour 28 °F snow stopped.
    expect(read(3)).toBe('wet')
    expect(read(3, -10)).toBe('wet')
  })

  it('names each published hour rain, snow or a mix from the same medians (2026-12-12)', () => {
    const at = (iso: string) => Date.parse(iso)
    const hours = runHours(120, 48).map((h) => {
      const t = h.valid_at.getTime()
      if (t === at('2026-09-22T02:00:00Z')) return { ...h, rain_median_mm: 1, snow_median_mm: 0 }
      if (t === at('2026-09-22T03:00:00Z')) return { ...h, rain_median_mm: 1, snow_median_mm: 0.5 }
      if (t === at('2026-09-22T04:00:00Z')) return { ...h, rain_median_mm: 1, snow_median_mm: 1 }
      if (t === at('2026-09-22T05:00:00Z')) return { ...h, rain_median_mm: 0.05, snow_median_mm: 0.05 }
      return h
    })
    const out = buildHourlyReadings(input({ deterministic: deterministic([model(THERMAL_MODEL, hours)]) }))
    const kind = (iso: string) => out.hours.find((h) => h.valid_at === iso)?.precip_kind
    expect(kind('2026-09-22T02:00:00.000Z')).toBe('rain')
    expect(kind('2026-09-22T03:00:00.000Z')).toBe('mix')
    expect(kind('2026-09-22T04:00:00.000Z')).toBe('snow')
    // A trace says nothing about its kind, and a dry hour is not rain.
    expect(kind('2026-09-22T05:00:00.000Z')).toBeNull()
    expect(kind('2026-09-22T06:00:00.000Z')).toBeNull()
  })

  it('caps an hour the readings call snowing, by the same medians as its `precip_kind` (2026-12-16)', () => {
    const at = (iso: string) => Date.parse(iso)
    const hours = runHours(120, 48).map((h) => {
      const t = h.valid_at.getTime()
      // A first light hour of snow at -2 °C on dry rock, a mix, and a trace too small to name.
      if (t === at('2026-09-22T14:00:00Z')) return { ...h, rain_median_mm: 0.12, snow_median_mm: 0.12, temp_c: -2 }
      if (t === at('2026-09-22T15:00:00Z')) return { ...h, rain_median_mm: 1, snow_median_mm: 0.5, temp_c: -2 }
      if (t === at('2026-09-22T16:00:00Z')) return { ...h, rain_median_mm: 0.05, snow_median_mm: 0.05, temp_c: -2 }
      return h
    })
    const models = ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless']
    const out = buildHourlyReadings(input({ deterministic: deterministic([model(THERMAL_MODEL, hours, models)]) }))
    const reading = (iso: string) => out.hours.find((h) => h.valid_at === iso)!
    const bare = buildHourlyReadings(input({ deterministic: deterministic([model(THERMAL_MODEL, runHours(120, 48), models)]) }))
    const snow = reading('2026-09-22T14:00:00.000Z')
    expect(snow.precip_kind).toBe('snow')
    expect(bare.hours.find((h) => h.valid_at === snow.valid_at)!.score!).toBeGreaterThan(FALLING_MAX_SCORE)
    expect(snow.score).toBe(FALLING_MAX_SCORE)
    expect(snow.held_back_by).toContain('snowing')
    // A mix lands snow too; its rain wets the rock as well, which may already hold it lower.
    const mix = reading('2026-09-22T15:00:00.000Z')
    expect(mix.precip_kind).toBe('mix')
    expect(mix.score!).toBeLessThanOrEqual(FALLING_MAX_SCORE)
    const trace = reading('2026-09-22T16:00:00.000Z')
    expect(trace.precip_kind).toBeNull()
    expect(trace.held_back_by ?? []).not.toContain('snowing')
  })

  it('passes the readings model’s snow depth to the score, and names snow as a cause', () => {
    const hours = runHours(120, 48).map((h) => ({ ...h, snow_depth_m: 0.1 }))
    const snowy = buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, hours, ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless'])]) }),
    )
    const bare = buildHourlyReadings(input())
    const scored = snowy.hours.find((h) => h.score !== null)!
    const same = bare.hours.find((h) => h.valid_at === scored.valid_at)!
    expect(scored.held_back_by).toContain('snow')
    expect(scored.score!).toBeLessThan(same.score!)
    expect(scored.score!).toBeGreaterThan(0)
  })

  it('reads each whole day before the window by the forecast day rule, and leaves out the day the walk began in', () => {
    const out = buildHourlyReadings(input())
    // 120 hours back from 12:00 on the 21st starts at 12:00 on the 16th: that day is half a day.
    expect(out.past_days?.map((d) => d.local_date)).toEqual(['2026-09-17', '2026-09-18', '2026-09-19', '2026-09-20'])
    const last = out.past_days?.at(-1)
    expect(last?.rain_mm).toBe(0)
    expect(last?.temp_c_max).toBe(14)
    expect(last?.best?.rock?.level).toBe('dry')
    expect(last?.best?.score).not.toBeNull()
  })

  it('sums the day’s rain from the median the clock walked, and scores a soaked day wet', () => {
    const hours = runHours(120, 48).map((h) =>
      h.valid_at.getTime() >= Date.parse('2026-09-20T08:00:00Z') && h.valid_at.getTime() <= Date.parse('2026-09-20T18:00:00Z')
        ? { ...h, rain_median_mm: 3, precip_mm: 9, humidity_pct: 95 }
        : h,
    )
    const out = buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, hours, ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless'])]) }),
    )
    const day = out.past_days?.find((d) => d.local_date === '2026-09-20')
    expect(day?.rain_mm).toBe(33)
    expect(day?.best?.rock?.level).toBe('wet')
  })

  it('withholds a day’s score while its rock still rests on the walk’s starting guess', () => {
    // Humid and sunless from the start, and no rain resets the clock. Every dry hour still
    // credits one (2026-11-02), so the guess lasts the rock's full window: 120 hours for
    // `sandstone`, which reaches past the 20th from the walk's start on the 16th.
    const hours = runHours(120, 48, { humidity_pct: 99, dewpoint_c: 13.9 })
    const out = buildHourlyReadings(input({ rockType: 'sandstone', deterministic: deterministic([model(THERMAL_MODEL, hours)]) }))
    // The 20th is past T_mass's span, so only the guess can withhold it.
    const day = out.past_days?.find((d) => d.local_date === '2026-09-20')
    expect(day?.best).toBeNull()
    expect(day?.rain_mm).toBe(0)
    // Granite's six-hour window is long worked off by then: the guess no longer holds it.
    const granite = buildHourlyReadings(input({ deterministic: deterministic([model(THERMAL_MODEL, hours)]) }))
    expect(granite.past_days?.find((d) => d.local_date === '2026-09-20')?.best?.rock?.level).toBe('dry')
  })

  it('credits rain stamped at midnight to the day that ended, since the stamp closes its hour', () => {
    const hours = runHours(120, 48).map((h) =>
      h.valid_at.toISOString() === '2026-09-20T00:00:00.000Z' ? { ...h, rain_median_mm: 5, precip_mm: 5 } : h,
    )
    const out = buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, hours, ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless'])]) }),
    )
    const rain = (date: string) => out.past_days?.find((d) => d.local_date === date)?.rain_mm
    expect(rain('2026-09-19')).toBe(5)
    expect(rain('2026-09-20')).toBe(0)
  })

  it('puts a missing hour back as a gap, so its day has no figures rather than a sum of what is there (S2-02)', () => {
    const hours = runHours(120, 48).filter((h) => h.valid_at.toISOString() !== '2026-09-19T05:00:00.000Z')
    const out = buildHourlyReadings(input({ deterministic: deterministic([model(THERMAL_MODEL, hours)]) }))
    const day = out.past_days?.find((d) => d.local_date === '2026-09-19')
    expect(day).toMatchObject({ rain_mm: null, temp_c_max: null, temp_c_min: null })
    expect(out.past_days?.find((d) => d.local_date === '2026-09-18')?.rain_mm).toBe(0)
  })

  it('withholds the rock after an hour the run dropped, which may have held rain (S2-02)', () => {
    const at = (out: ReturnType<typeof buildHourlyReadings>) => out.hours.find((h) => h.valid_at === '2026-09-21T11:00:00.000Z')
    const hours = runHours(120, 48)
    const holed = hours.filter((h) => h.valid_at.toISOString() !== '2026-09-21T10:00:00.000Z')
    expect(at(buildHourlyReadings(input({ deterministic: deterministic([model(THERMAL_MODEL, hours)]) })))?.rock?.level).toBe('dry')
    const out = at(buildHourlyReadings(input({ deterministic: deterministic([model(THERMAL_MODEL, holed)]) })))
    expect(out?.rock).toBeNull()
    expect(out?.score).toBeNull()
  })

  it('promises a wait only for short history, never for figures that will not arrive (S2-03)', () => {
    const reason = (hours: RunHour[]) =>
      buildHourlyReadings(input({ deterministic: deterministic([model(THERMAL_MODEL, hours)]) })).unavailable_reason
    expect(reason(runHours(120, 48, { rain_median_mm: null }))).toBe('model_unavailable')
    expect(reason(runHours(120, 48, { temp_c: null }))).toBe('model_unavailable')
    expect(reason(runHours(0, 48))).toBe('insufficient_history')
  })

  it('withholds a figure when any hour of the day lacks it, never summing past a gap', () => {
    const hours = runHours(120, 48).map((h) =>
      h.valid_at.toISOString() === '2026-09-20T03:00:00.000Z' ? { ...h, rain_median_mm: null, temp_c: null } : h,
    )
    const out = buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, hours, ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless'])]) }),
    )
    const day = out.past_days?.find((d) => d.local_date === '2026-09-20')
    expect(day?.rain_mm).toBeNull()
    expect(day?.temp_c_max).toBeNull()
    expect(day?.temp_c_min).toBeNull()
  })

  it('sends an empty history, not an absent one, when there are no readings', () => {
    const out = buildHourlyReadings(input({ deterministic: deterministic([model('gem_seamless', runHours(120, 48))]) }))
    expect(out.rock_history).toEqual([])
  })
})

describe('what reaches the response', () => {
  it('publishes the readings and the two measurements, and no factors', () => {
    const out = buildHourlyReadings(input())
    const hour = out.hours.find((h) => h.score !== null)
    expect(hour).toBeDefined()
    // The fence from the owner's decision: words and ordering, never a
    // magnitude. `diagnostics` exists on the internal type and must not survive
    // the projection.
    expect(Object.keys(hour!).sort()).toEqual([
      'condensation_margin_c',
      // Rain or snow falling by the cap's rule: a word the hero says, not a factor (2026-12-23).
      'falling',
      'friction',
      'held_back_by',
      // Rain, snow or a mix: a word, not a factor (owner, 2026-12-12).
      'precip_kind',
      'rock',
      'rock_sun_shade',
      'score',
      // A temperature interval like condensation_margin_c (#713), not a factor.
      'shade_margin_c',
      't_surface_c',
      'valid_at',
    ])
    // The penalties reach the response as names in order, never as their values.
    expect(hour!.held_back_by!.every((l) => typeof l === 'string')).toBe(true)
    // Two modelled temperatures, like t_surface_c — not factors.
    expect(Object.keys(hour!.rock_sun_shade ?? {}).sort()).toEqual(['shade_c', 'sun_c'])
  })

  it('carries one day entry per window date, in order, even for days it cannot score', () => {
    const out = buildHourlyReadings(input())
    expect(out.days.map((d) => d.local_date)).toEqual(DATES)
    // The model run only reaches 48 hours out; the later dates have no hours at
    // all and must still appear, saying so.
    const last = out.days[out.days.length - 1]!
    expect(last.best).toBeNull()
    expect(last.window).toBeNull()
  })

  it("picks the day's best hour server-side, not its first or its mean", () => {
    // One hour of the first day is made clearly worse by putting the wall below
    // its dew point. The day's `best` must not be it.
    const hours = runHours(120, 48)
    const bad = hours.find((h) => h.valid_at.toISOString() === '2026-09-21T15:00:00.000Z')!
    bad.dewpoint_c = 30

    const out = buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, hours)]) }),
    )
    const day = out.days.find((d) => d.local_date === '2026-09-21')!
    expect(day.best).not.toBeNull()
    expect(day.best!.valid_at).not.toBe('2026-09-21T15:00:00.000Z')
    const worst = out.hours.find((h) => h.valid_at === '2026-09-21T15:00:00.000Z')!
    expect(day.best!.score!).toBeGreaterThan(worst.score!)
  })
})

describe('the day window', () => {
  it('finds a run of hours clearing the minimum', () => {
    const out = buildHourlyReadings(input())
    const day = out.days.find((d) => d.local_date === '2026-09-22')!
    expect(day.window).not.toBeNull()
    expect(day.window!.min_score).toBeGreaterThanOrEqual(DEFAULT_WINDOW_MIN_SCORE)
    expect(day.window!.hours).toBeGreaterThan(0)
  })

  it('reports no window on a day whose hours are all below the minimum', () => {
    // A wall sitting under its dew point all day: dry rock, no grip, no window.
    const out = buildHourlyReadings(
      input({
        deterministic: deterministic([
          model(THERMAL_MODEL, runHours(120, 48, { dewpoint_c: 30, temp_c: 14 })),
        ]),
      }),
    )
    const day = out.days.find((d) => d.local_date === '2026-09-22')!
    expect(day.window).toBeNull()
    expect(day.best!.friction!.condensing).toBe(true)
  })

  it('honours a caller-supplied minimum rather than the default', () => {
    const strict = buildHourlyReadings(input({ windowMinScore: 101 }))
    expect(strict.days.every((d) => d.window === null)).toBe(true)
    const loose = buildHourlyReadings(input({ windowMinScore: 0 }))
    expect(loose.days.some((d) => d.window !== null)).toBe(true)
  })

  /**
   * With every hour clearing the minimum, the run is the whole day unless the
   * climbing hours bound it: the live list printed "Good 9p–11p" on 2026-12-07.
   * Checked at a non-zero offset so a UTC reading of the hours would fail.
   */
  it('finds good hours only inside the climbing hours, on the local clock', () => {
    const localHour = (iso: string, offset: number) => new Date(Date.parse(iso) + offset * 1000).getUTCHours()
    for (const offset of [0, -5 * 3600]) {
      const out = buildHourlyReadings(input({ windowMinScore: 0, utcOffsetSeconds: offset }))
      const day = out.days.find((d) => d.local_date === '2026-09-22')!
      expect(day.window).not.toBeNull()
      expect(localHour(day.window!.from, offset)).toBeGreaterThanOrEqual(8)
      expect(localHour(day.window!.to, offset)).toBeLessThanOrEqual(18)
      const narrow = buildHourlyReadings(
        input({ windowMinScore: 0, utcOffsetSeconds: offset, climbHours: { first: 10, last: 12 } }),
      )
      const w = narrow.days.find((d) => d.local_date === '2026-09-22')!.window!
      expect(localHour(w.from, offset)).toBe(10)
      expect(w.hours).toBeLessThanOrEqual(3)
    }
  })

  /**
   * A dry morning that has already passed must not carry a wet afternoon.
   * NOW is 12:00; rain from 12:00 on leaves no hour still to come that clears
   * the minimum, so today has no window and its score comes from after NOW.
   */
  it('counts only the hours not yet over for today', () => {
    const hours = runHours(120, 48).map((h) =>
      h.valid_at.getTime() >= NOW.getTime() ? { ...h, rain_median_mm: 3 } : h,
    )
    const out = buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, hours)]) }),
    )
    const today = out.days.find((d) => d.local_date === '2026-09-21')!
    expect(today.window).toBeNull()
    expect(Date.parse(today.best!.valid_at)).toBeGreaterThanOrEqual(NOW.getTime())
    expect(today.best!.rock!.level).not.toBe('dry')
    // The past hours are still published for the charts.
    expect(out.hours.some((h) => h.valid_at === '2026-09-21T09:00:00.000Z')).toBe(true)
  })

  it('takes today’s score away at the hour the explainer names, to the minute (S2-04)', () => {
    const endsMs = Date.parse('2026-09-21T00:00:00Z') + TODAY_SCORE_ENDS_HOUR * 3_600_000 - OFFSET * 1000
    const todayAt = (ms: number) =>
      buildHourlyReadings(input({ now: new Date(ms) })).days.find((d) => d.local_date === '2026-09-21')
    expect(todayAt(endsMs - 60_000)?.best?.score).toEqual(expect.any(Number))
    expect(todayAt(endsMs)?.best ?? null).toBeNull()
  })
})

describe('the rain the drying clock reads (issue #209)', () => {
  const RAIN_MODELS = ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless', 'gem_seamless']
  const RAINED = new Set(['2026-09-21T09:00:00.000Z', '2026-09-21T10:00:00.000Z'])
  /** Heavy rain at 09:00-10:00 in one column and none in the other. */
  const hoursWithRainIn = (column: 'precip_mm' | 'rain_median_mm'): RunHour[] =>
    runHours(120, 48).map((h) =>
      RAINED.has(h.valid_at.toISOString()) ? { ...h, [column]: 6 } : h,
    )
  const rockAt = (out: ReturnType<typeof buildHourlyReadings>, iso: string) =>
    out.hours.find((h) => h.valid_at === iso)?.rock?.level

  it('reads the median and names its models, ignoring the thermal model’s own rain', () => {
    const wetMedian = buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, hoursWithRainIn('rain_median_mm'), RAIN_MODELS)]) }),
    )
    const wetOwn = buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, hoursWithRainIn('precip_mm'), RAIN_MODELS)]) }),
    )
    expect(rockAt(wetMedian, '2026-09-21T12:00:00.000Z')).not.toBe('dry')
    expect(rockAt(wetOwn, '2026-09-21T12:00:00.000Z')).toBe('dry')
    expect(wetMedian.rain_models).toEqual(RAIN_MODELS)
    // The rock figures still come from one model; only the rain was pooled.
    expect(wetMedian.model).toBe(THERMAL_MODEL)
  })

  /**
   * A missing median is a gap. Filling it with the thermal model's own rain
   * would mix two sources under one `rain_models`, and the thermal model is
   * the one measured to miss most rain.
   */
  it('withholds after an hour with no median rather than falling back to the run’s own rain', () => {
    const hours = runHours(120, 48).map((h) =>
      h.valid_at.toISOString() === '2026-09-21T10:00:00.000Z' ? { ...h, rain_median_mm: null } : h,
    )
    const out = buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, hours, RAIN_MODELS)]) }),
    )
    expect(out.hours.find((h) => h.valid_at === '2026-09-21T11:00:00.000Z')?.rock).toBeNull()
  })
})

describe('radar overrules the median (owner, 2026-11-02)', () => {
  const RAIN_MODELS = ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless', 'gem_seamless']
  /** The median put 6 mm at 09:00 and 10:00; the rock reads wet at noon without radar. */
  const wetMedianHours = runHours(120, 48).map((h) =>
    ['2026-09-21T09:00:00.000Z', '2026-09-21T10:00:00.000Z'].includes(h.valid_at.toISOString())
      ? { ...h, rain_median_mm: 6 }
      : h,
  )
  /** Radar read every hour from 120 h back to `last`, all at `mm`. */
  const radarUpTo = (last: Date, mm: number) => {
    const m = new Map<number, number | null>()
    for (let t = NOW.getTime() - 120 * 3_600_000; t <= last.getTime(); t += 3_600_000) m.set(t, mm)
    return m
  }
  const build = (radarRain: ReadonlyMap<number, number | null> | null) =>
    buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, wetMedianHours, RAIN_MODELS)]), radarRain }),
    )
  const rockAtNoon = (out: ReturnType<typeof buildHourlyReadings>) =>
    out.hours.find((h) => h.valid_at === '2026-09-21T12:00:00.000Z')?.rock?.level

  it('reads the rock dry where radar saw no rain, and says radar decided', () => {
    const out = build(radarUpTo(NOW, 0))
    expect(rockAtNoon(out)).toBe('dry')
    expect(out.rain_radar).toBe(true)
    expect(out.rain_models).toEqual(RAIN_MODELS)
  })

  /**
   * Radar saw a trace where the models put 6 mm. Radar alone would read the
   * rock dry at noon; the rule keeps the models' rain, so it stays wet.
   */
  it('keeps the models’ rain where radar saw only a trace of it', () => {
    const trace = radarUpTo(NOW, 0)
    for (const iso of ['2026-09-21T09:00:00.000Z', '2026-09-21T10:00:00.000Z']) trace.set(Date.parse(iso), 0.1)
    const radarOnly = buildHourlyReadings(
      input({
        deterministic: deterministic([
          model(
            THERMAL_MODEL,
            wetMedianHours.map((h) => ({ ...h, rain_median_mm: trace.get(h.valid_at.getTime()) ?? h.rain_median_mm })),
            RAIN_MODELS,
          ),
        ]),
      }),
    )
    expect(rockAtNoon(radarOnly)).toBe('dry')
    const out = build(trace)
    expect(rockAtNoon(out)).not.toBe('dry')
    expect(out.rain_radar).toBe(true)
  })

  it('caps a past hour the models call snow though radar saw nothing, and not one they call rain (#787)', () => {
    // Real rain three days before grounds the history, so `yesterday_hours` publishes the snow hour.
    const fell = (snowMm: number, tempC: number) => runHours(120, 48).map((h) => {
      const iso = h.valid_at.toISOString()
      if (iso === '2026-09-17T14:00:00.000Z') return { ...h, rain_median_mm: 6 }
      if (iso === '2026-09-20T14:00:00.000Z') return { ...h, rain_median_mm: 0.12, snow_median_mm: snowMm, temp_c: tempC }
      return h
    })
    const read = (hours: RunHour[], radarRain: ReadonlyMap<number, number | null> | null) =>
      buildHourlyReadings(input({ deterministic: deterministic([model(THERMAL_MODEL, hours, RAIN_MODELS)]), radarRain }))
        .yesterday_hours?.find((h) => h.valid_at === '2026-09-20T14:00:00.000Z')
    // Until #787 radar's dry took the snow away too (2026-12-16): radar under-reads snow.
    expect(read(fell(0.12, -2), radarUpTo(NOW, 0))?.held_back_by).toContain('snowing')
    expect(read(fell(0, 8), null)?.held_back_by).toContain('raining')
    const radarDry = read(fell(0, 8), radarUpTo(NOW, 0))
    expect(radarDry?.score).not.toBeNull()
    expect(radarDry?.held_back_by ?? []).not.toContain('raining')
  })

  it('reads the median alone without radar, and with radar that stops before the rain', () => {
    expect(rockAtNoon(build(null))).not.toBe('dry')
    expect(build(null).rain_radar).toBe(false)
    expect(rockAtNoon(build(radarUpTo(new Date('2026-09-21T06:00:00Z'), 0)))).not.toBe('dry')
  })
})

/**
 * Fewer than three rain models answered, so the run carries no median (owner,
 * 2026-12-22): the thermal model's rain corrected by radar, or no score.
 */
describe('a run with too few rain models for a median', () => {
  const HOUR = 3_600_000
  const NOON = '2026-09-21T12:00:00.000Z'
  /** Radar for every hour from 120 h back to `lagHours` before now, dry but for `over`. */
  const radar = (lagHours = 2, over: Record<string, number | null> = {}) => {
    const m = new Map<number, number | null>()
    for (let t = NOW.getTime() - 120 * HOUR; t <= NOW.getTime() - lagHours * HOUR; t += HOUR) m.set(t, 0)
    for (const [iso, mm] of Object.entries(over)) m.set(Date.parse(iso), mm)
    return m
  }
  const rained = (iso: string, mm: number) =>
    runHours(120, 48, { rain_median_mm: null }).map((h) => (h.valid_at.toISOString() === iso ? { ...h, precip_mm: mm } : h))
  const dry = runHours(120, 48, { rain_median_mm: null })
  const build = (hours: RunHour[], radarRain: ReadonlyMap<number, number | null> | null, over: Partial<BuildReadingsInput> = {}) =>
    buildHourlyReadings(input({ deterministic: deterministic([model(THERMAL_MODEL, hours, null)]), radarRain, ...over }))
  const at = (out: ReturnType<typeof buildHourlyReadings>, iso: string) => out.hours.find((h) => h.valid_at === iso)

  it('scores from the model and radar together, and names both', () => {
    const out = build(dry, radar())
    expect(at(out, NOON)?.score).toBe(100)
    expect(out.rain_models).toEqual([THERMAL_MODEL])
    expect(out.rain_radar).toBe(true)
  })

  it('reads wet rock where radar saw rain the model missed', () => {
    const out = build(dry, radar(2, { '2026-09-21T09:00:00.000Z': 6 }))
    expect(at(out, NOON)?.rock?.level).not.toBe('dry')
    expect(at(out, NOON)?.score).toBeLessThan(100)
  })

  it('never lets a dry radar take the model’s rain away: that rule was measured on the median', () => {
    expect(at(build(rained('2026-09-21T09:00:00.000Z', 6), radar()), NOON)?.rock?.level).not.toBe('dry')
  })

  it('shows no score on any day without radar, and does not promise one', () => {
    const stale = radar(5)
    const empty = new Map<number, number | null>()
    const noCoverage = new Map([...radar()].map(([ms]) => [ms, null] as const))
    for (const missing of [null, empty, noCoverage, stale]) {
      const out = build(dry, missing)
      expect(out.unavailable_reason).toBe('model_unavailable')
      expect(out.days).toEqual([])
    }
    // One missed collection is not a missing radar.
    expect(build(dry, radar(4)).unavailable_reason).toBeNull()
  })

  it('withholds after a past hour radar has no value for', () => {
    const out = build(dry, radar(2, { '2026-09-21T08:00:00.000Z': null }))
    expect(at(out, '2026-09-21T07:00:00.000Z')?.score).toBe(100)
    expect(at(out, NOON)?.score).toBeNull()
  })

  it('reads forecast rain from the model, which radar cannot have seen', () => {
    const out = build(rained('2026-09-22T09:00:00.000Z', 6), radar())
    expect(at(out, '2026-09-22T09:00:00.000Z')?.score).toBe(0)
    expect(at(out, '2026-09-22T08:00:00.000Z')?.score).toBe(100)
  })

  it('takes radar’s live rate in the hour covering now', () => {
    const out = build(dry, radar(), { rainNow: { valid_at: NOW.toISOString(), rate_mm_h: 1.5 } })
    expect(at(out, NOON)?.score).toBe(0)
  })

  it('leaves a missing hour of the model’s own rain a gap, whatever radar read', () => {
    const hours = dry.map((h) => (h.valid_at.toISOString() === '2026-09-21T09:00:00.000Z' ? { ...h, precip_mm: null } : h))
    expect(at(build(hours, radar()), NOON)?.score).toBeNull()
  })
})

/**
 * Radar's live rate in the hour covering now (2026-12-12). Barn Bluff at 3:28 PM
 * scored 62 under 1.5 mm/h of radar rain: stored radar stopped two hours back,
 * so the hour read the models' median, 0.3 mm, under the line that zeroes it.
 * The fixture is that case: the median's 0.3 mm in the noon hour only, radar
 * stored, all dry, up to 10:00.
 */
describe('radar’s live rate in the hour covering now', () => {
  const RAIN_MODELS = ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless', 'gem_seamless']
  const NOON = '2026-09-21T12:00:00.000Z'
  const ONE = '2026-09-21T13:00:00.000Z'
  const mist = (over: Partial<RunHour> = {}) =>
    runHours(120, 48).map((h) => (h.valid_at.toISOString() === NOON ? { ...h, rain_median_mm: 0.3, ...over } : h))
  const storedRadar = new Map<number, number | null>()
  for (let t = NOW.getTime() - 120 * 3_600_000; t <= NOW.getTime() - 2 * 3_600_000; t += 3_600_000) storedRadar.set(t, 0)
  const frame = (minutesBeforeNow: number, rate: number | null) => ({
    valid_at: new Date(NOW.getTime() - minutesBeforeNow * 60_000).toISOString(),
    rate_mm_h: rate,
  })
  const build = (
    rainNow: { valid_at: string; rate_mm_h: number | null } | null,
    hours: RunHour[] = mist(),
    now: Date = NOW,
  ) =>
    buildHourlyReadings(
      input({ deterministic: deterministic([model(THERMAL_MODEL, hours, RAIN_MODELS)]), radarRain: storedRadar, rainNow, now }),
    )
  const at = (out: ReturnType<typeof buildHourlyReadings>, iso: string) => out.hours.find((h) => h.valid_at === iso)

  it('scores the hour covering now as wet rock while radar rains on it', () => {
    const before = at(build(null), NOON)
    // The defect: drying, and a climbable score under 1.5 mm/h. Since 2026-12-16 the median's
    // 0.3 mm alone caps the hour under Good, but only radar's rate puts it at 0.
    expect(before?.rock?.level).toBe('drying')
    expect(before?.score).toBeGreaterThan(0)
    expect(before?.held_back_by).toContain('raining')
    const out = build(frame(4, 1.5))
    expect(at(out, NOON)?.score).toBe(0)
    expect(at(out, NOON)?.rock?.level).toBe('wet')
    expect(out.rain_radar).toBe(true)
  })

  it('adds rain under the falling line too, so a drizzle the median missed still costs points', () => {
    const dry = mist({ rain_median_mm: 0 })
    const without = at(build(null, dry), NOON)?.score
    const withDrizzle = at(build(frame(4, 0.3), dry), NOON)?.score
    expect(without).toBe(100)
    expect(withDrizzle).toBeLessThan(100)
    expect(withDrizzle).toBeGreaterThan(0)
  })

  it('wets the next stamp when it is nearer, as `readingNow` reads it', () => {
    const out = build({ valid_at: '2026-09-21T12:36:00.000Z', rate_mm_h: 1.5 }, mist(), new Date('2026-09-21T12:40:00Z'))
    expect(at(out, ONE)?.score).toBe(0)
    expect(at(out, NOON)?.score).toBe(at(build(null), NOON)?.score)
  })

  it('changes nothing for no frame, a stale frame, no coverage or a rate under measurable', () => {
    const base = build(null).hours
    expect(build(frame(30, 1.5)).hours).toEqual(base)
    expect(build(frame(4, null)).hours).toEqual(base)
    expect(build(frame(4, 0.05)).hours).toEqual(base)
    expect(build(frame(4, 0)).hours).toEqual(base)
  })

  it('never lowers the hour’s rain: a median above the rate stands', () => {
    const soaked = mist({ rain_median_mm: 6 })
    expect(build(frame(4, 1), soaked).hours).toEqual(build(null, soaked).hours)
  })

  it('leaves every hour before now as it was', () => {
    const before = build(null).hours.filter((h) => h.valid_at < NOON)
    expect(before.length).toBeGreaterThan(0)
    expect(build(frame(4, 1.5)).hours.filter((h) => h.valid_at < NOON)).toEqual(before)
  })

  it('puts a snow squall’s water on the clock, but never zeroes the hour in freezing air (2026-12-16)', () => {
    const snow = mist({ snow_median_mm: 0.3, temp_c: -1 })
    const squall = at(build(frame(4, 1.5), snow), NOON)?.score
    expect(squall!).toBeLessThan(at(build(null, snow), NOON)!.score!)
    expect(squall!).toBeGreaterThan(0)
  })

  it('keeps wet snow above freezing in, so slush under radar zeroes the hour (2026-12-12)', () => {
    const slush = mist({ snow_median_mm: 0.3, temp_c: 1 })
    expect(at(build(frame(4, 1.5), slush), NOON)?.score).toBe(0)
  })
})

/**
 * `rain_split`: each good day's weather models that leave the rock wet. The
 * thermal run carries the median (zero here); each model's own rain is what
 * splits the count. The fixture's shower lands on the 22nd at 04:00-06:00,
 * before the day's climbing hours, heavy enough that a model with it reads the
 * rock wet through the morning — and the median of four models, two of them
 * dry, never sees it.
 */
describe('rain_split', () => {
  const RAIN = ['gfs_seamless', 'ecmwf_ifs025', 'icon_seamless', 'gem_seamless']
  const shower = (hours: RunHour[]): RunHour[] =>
    hours.map((h) => {
      const iso = h.valid_at.toISOString()
      return iso >= '2026-09-22T04' && iso < '2026-09-22T07' ? { ...h, precip_mm: 8 } : h
    })
  const thermal = (rain = false) => model(THERMAL_MODEL, rain ? shower(runHours(120, 48)) : runHours(120, 48), RAIN)
  const other = (name: string, rain = false) => model(name, rain ? shower(runHours(12, 48)) : runHours(12, 48))
  const day = (out: ReturnType<typeof buildHourlyReadings>, date: string) => out.days.find((d) => d.local_date === date)

  it('counts the models whose own rain leaves a good day wet', () => {
    const out = buildHourlyReadings(
      input({
        rainSplit: true, rockType: 'sandstone',
        deterministic: deterministic([thermal(), other('ecmwf_ifs025'), other('icon_seamless', true), other('gem_seamless', true)]),
      }),
    )
    const d = day(out, '2026-09-22')!
    expect(d.best?.score ?? 0).toBeGreaterThanOrEqual(80)
    expect(d.rain_split).toEqual({ wet: 2, models: 4 })
  })

  it('is left off when the caller did not ask', () => {
    const out = buildHourlyReadings(
      input({ rockType: 'sandstone', deterministic: deterministic([thermal(), other('ecmwf_ifs025'), other('icon_seamless', true), other('gem_seamless', true)]) }),
    )
    expect(day(out, '2026-09-22')).not.toHaveProperty('rain_split')
  })

  it('counts three models when one did not answer, and withholds with two', () => {
    const three = buildHourlyReadings(
      input({ rainSplit: true, rockType: 'sandstone', deterministic: deterministic([thermal(), other('icon_seamless', true), other('gem_seamless', true)]) }),
    )
    expect(day(three, '2026-09-22')!.rain_split).toEqual({ wet: 2, models: 3 })

    const two = buildHourlyReadings(
      input({ rainSplit: true, rockType: 'sandstone', deterministic: deterministic([thermal(), other('icon_seamless', true)]) }),
    )
    expect(day(two, '2026-09-22')!.rain_split).toBeNull()
  })

  it('withholds a model whose rain has a gap, never reading it as dry', () => {
    const gappy = model(
      'ecmwf_ifs025',
      runHours(12, 48).map((h) => (h.valid_at.toISOString().startsWith('2026-09-22T10') ? { ...h, precip_mm: null } : h)),
    )
    const out = buildHourlyReadings(
      input({ rainSplit: true, rockType: 'sandstone', deterministic: deterministic([thermal(), gappy, other('icon_seamless', true), other('gem_seamless', true)]) }),
    )
    expect(day(out, '2026-09-22')!.rain_split).toEqual({ wet: 2, models: 3 })
  })

  it('reads the week before today as the median, not each model', () => {
    const pastShower = (name: string) =>
      model(
        name,
        runHours(120, 48).map((h) => (h.valid_at.toISOString().startsWith('2026-09-20T1') ? { ...h, precip_mm: 30 } : h)),
      )
    const out = buildHourlyReadings(
      input({
        rainSplit: true, rockType: 'sandstone',
        deterministic: deterministic([thermal(), pastShower('ecmwf_ifs025'), pastShower('icon_seamless'), pastShower('gem_seamless')]),
      }),
    )
    expect(day(out, '2026-09-21')!.rain_split).toEqual({ wet: 0, models: 4 })
  })

  it('is null on a day the median itself scores under RAIN_SPLIT_MIN_SCORE (70)', () => {
    const wetMedian = model(
      THERMAL_MODEL,
      runHours(120, 48).map((h) => (h.valid_at.toISOString().startsWith('2026-09-22T0') ? { ...h, rain_median_mm: 8 } : h)),
      RAIN,
    )
    const out = buildHourlyReadings(
      input({ rainSplit: true, rockType: 'sandstone', deterministic: deterministic([wetMedian, other('ecmwf_ifs025', true), other('icon_seamless', true), other('gem_seamless', true)]) }),
    )
    const d = day(out, '2026-09-22')!
    expect(d.best?.score ?? 0).toBeLessThan(70)
    expect(d.rain_split).toBeNull()
  })
})

describe('waitForRainNow: the readings never wait long on a radar frame', () => {
  const frame = { valid_at: '2026-12-12T21:30:00Z', rate_mm_h: 1.5 }

  it('passes an answer inside the limit through', async () => {
    const misses: string[] = []
    await expect(waitForRainNow(async () => frame, 50, (r) => misses.push(r))).resolves.toEqual(frame)
    expect(misses).toEqual([])
  })

  it('reads a stalled frame as none once the limit passes, and says so', async () => {
    vi.useFakeTimers()
    try {
      const misses: string[] = []
      const stalled = new Promise<typeof frame>(() => {})
      const result = waitForRainNow(() => stalled, 4_000, (r) => misses.push(r))
      await vi.advanceTimersByTimeAsync(3_999)
      expect(misses).toEqual([])
      await vi.advanceTimersByTimeAsync(1)
      await expect(result).resolves.toBeNull()
      expect(misses).toEqual(['timed_out'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads a rejection, or a synchronous throw, as none', async () => {
    const misses: string[] = []
    await expect(waitForRainNow(() => Promise.reject(new Error('s3')), 50, (r) => misses.push(r))).resolves.toBeNull()
    await expect(
      waitForRainNow(() => {
        throw new Error('sync')
      }, 50, (r) => misses.push(r)),
    ).resolves.toBeNull()
    expect(misses).toEqual(['failed', 'failed'])
  })
})

import {
  MEASURABLE_PRECIP_MM,
  REWETTING_PRECIP_MM,
  isTimeZone,
  placeClock,
  wallTimeAt,
  type RecentPrecipHour,
  type UtcOffset,
} from '@weatherteam6/types'
import { describeError } from '../http.js'
import { logger } from '../logger.js'
import { DAY_LAST_HOUR } from '../scoring/cragModel.js'
import { limitedHost, takeSlot } from './requestSlots.js'

/** One local day of the pooled ensemble. A figure no member reported for the whole day is null, never 0. */
export type DailyForecast = {
  date: string // YYYY-MM-DD
  precip_mm_p10: number | null
  precip_mm_p50: number | null
  precip_mm_p90: number | null
  temp_c_min: number | null
  temp_c_max: number | null
  wind_kmh_max: number | null
  humidity_pct: number | null
  dewpoint_c: number | null
  shortwave_wm2: number | null
}

/** One ensemble model's own view of the same days, and how many members it ran. */
export type EnsembleModelDays = {
  model: string
  /** Members that reported precipitation — the axis `model_sources` is keyed on. */
  member_count: number
  days: DailyForecast[]
}

export type OpenMeteoResult = {
  days: DailyForecast[]
  model_sources: string[]
  /**
   * The same days computed **per model** instead of pooled, for the bot's
   * model-disagreement views. `parseEnsemble` used to flatten the per-model
   * grouping it had already built and throw the attribution away.
   *
   * Absent on results that have no ensemble behind them at all —
   * **a missing value is unknown here, not "one model"**.
   */
  by_model?: EnsembleModelDays[]
  /**
   * Models that returned precipitation members but not all six variables, so no
   * honest daily row can be built for them. Named rather than dropped: silently
   * omitting one makes `by_model` look like the whole ensemble.
   */
  partial_models?: string[]
  /**
   * The stricter rain chance per day (`parseRewetDays`), for the trip recorder.
   * Absent on a run stored before it existed, and on results with no members.
   */
  rewet?: RewetDay[]
  /**
   * The location's offset from UTC, as Open-Meteo resolved it from the
   * coordinates (`timezone=auto`). A fetch without one throws (`offsetOf`).
   *
   * Carried out of here because `date` on every `DailyForecast` is now a **local**
   * calendar day, so the caller cannot work out which of them is "today" from
   * `new Date()` alone — see issue #33.
   */
  utc_offset_seconds: number
  /** The IANA zone the coordinates are in (`zoneOf`), or null when the upstream did not name one. */
  time_zone: string | null
}

export type ForecastLocation = {
  lat: number
  lon: number
  elevation_m: number | null
}

type EnsembleResponse = {
  latitude: number
  longitude: number
  elevation?: number
  utc_offset_seconds?: number
  timezone?: unknown
  hourly: Record<string, unknown>
}

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast'
/** The archive of past model runs, for harnesses that replay a past season (`compare:ice-history`, `compare:radar-snow`). */
const HISTORICAL_FORECAST_URL = 'https://historical-forecast-api.open-meteo.com/v1/forecast'

/** UTC dates, inclusive, `YYYY-MM-DD`: a past span from the archive instead of days around now. */
export type DateRange = { readonly start: string; readonly end: string }
export const ENSEMBLE_URL = 'https://ensemble-api.open-meteo.com/v1/ensemble'
/**
 * All four models are requested **and all four are read** (2026-08-26). Until
 * that date `parseEnsemble` filtered every array to GFS, so three quarters of
 * the payload was downloaded, parsed and discarded while the sources footer
 * named all four.
 */
export const ENSEMBLE_MODELS = 'gfs_seamless,ecmwf_ifs025,icon_seamless_eps,gem_global'

/**
 * The suffix Open-Meteo appends to each model's member keys. Verified against
 * the live API 2026-08-26 — they are **not** the model names from
 * `ENSEMBLE_MODELS` and cannot be derived from them (`gfs_seamless` →
 * `_ncep_gefs_seamless`, `ecmwf_ifs025` → `_ecmwf_ifs025_ensemble`).
 *
 * Keys are the names reported in `model_sources`, so they must stay the
 * `ENSEMBLE_MODELS` spelling that a reader would recognise.
 */
export const ENSEMBLE_MODEL_SUFFIXES: Record<string, string> = {
  gfs_seamless: '_ncep_gefs_seamless',
  ecmwf_ifs025: '_ecmwf_ifs025_ensemble',
  icon_seamless_eps: '_icon_seamless_eps',
  gem_global: '_gem_global_ensemble',
}
const HOURLY_VARS =
  'precipitation,temperature_2m,windspeed_10m,relativehumidity_2m,dewpoint_2m,shortwave_radiation'
const LAPSE_RATE_C_PER_M = 0.0065

/**
 * Per-attempt ceiling. Without one, an upstream that accepts the connection and
 * never answers holds the function until Vercel kills it at `maxDuration`, and
 * the retry loop below never gets a turn. Generous on purpose: the ensemble
 * response is several MB and must not be cut off on a slow but healthy day.
 */
export const FETCH_TIMEOUT_MS = 25_000

/**
 * Ceiling on one `fetchWithRetry` call, attempts and backoff together. Four
 * attempts at `FETCH_TIMEOUT_MS` would be 100 s plus 7 s of backoff, and the API
 * function dies at `maxDuration: 60` (`apps/api/vercel.json`): a hung upstream
 * would kill the request instead of failing one fetch the caller can withhold.
 * Left short of 60 s for the work after the fetch.
 */
export const FETCH_BUDGET_MS = 45_000

/** An attempt with less time than this left is not started: it could only time out. */
export const MIN_ATTEMPT_MS = 2_000

/** Longest `reason` an error message carries: enough for Open-Meteo's sentences, short of a page. */
const REASON_MAX_CHARS = 160

/**
 * A 429 or 5xx that was still failing when `fetchWithRetry` ran out of attempts.
 * The message is `HTTP <status>`, then the body's own `reason` when it names one:
 * Open-Meteo's 429 says which limit was hit ("Minutely API request limit
 * exceeded"), which a bare status cannot, and that decides between our own volume
 * and an allowance shared with everyone on the same outgoing address (#600).
 */
export class UpstreamStatusError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string | null,
  ) {
    super(reason === null ? `HTTP ${status}` : `HTTP ${status}: ${reason}`)
    this.name = 'UpstreamStatusError'
  }
}

/**
 * The `reason` of an Open-Meteo-style JSON error body (`{"error":true,"reason":"..."}`),
 * or null for any other body. Only that one field is kept, flattened and cut short,
 * so an error page or a whole response never reaches a log.
 */
async function errorReason(res: Response): Promise<string | null> {
  try {
    const parsed: unknown = JSON.parse(await res.text())
    if (typeof parsed !== 'object' || parsed === null) return null
    const reason = (parsed as { reason?: unknown }).reason
    if (typeof reason !== 'string') return null
    const flat = reason.replace(/\s+/g, ' ').trim()
    return flat === '' ? null : flat.slice(0, REASON_MAX_CHARS)
  } catch {
    return null
  }
}

/** The same response with its body already read, so nothing is still arriving. */
async function withBody(res: Response): Promise<Response> {
  if (!res.body) return res
  return new Response(await res.arrayBuffer(), { status: res.status, statusText: res.statusText, headers: res.headers })
}

/**
 * @param deadline epoch ms after which no attempt starts and none runs on. Defaults
 * to `FETCH_BUDGET_MS` from now; pass one shared deadline when a fallback request
 * follows a failed one, so the pair together stays inside the budget.
 * @throws the last attempt's error, or `fetch budget spent` when the deadline left
 * no room for a first attempt. A 5xx or 429 is retried and then thrown, so a test
 * that mocks 503 to reach a caller's `!res.ok` branch reaches its `catch` instead:
 * mock 403 for that.
 * @param body when given, the request is a POST carrying it (Govee's state call);
 * every other caller GETs, and its request is unchanged.
 *
 * An Open-Meteo attempt (dataset files aside, `limitedHost`) first waits
 * for one of its host's `OPEN_METEO_SLOTS`,
 * inside the same deadline, and holds it until the body has arrived: upstream
 * counts a request as open until it has finished answering. The slot is given
 * back during a backoff.
 */
export async function fetchWithRetry(
  url: string,
  maxAttempts = 4,
  headers?: Record<string, string>,
  deadline: number = Date.now() + FETCH_BUDGET_MS,
  body?: string,
): Promise<Response> {
  let lastErr: Error = new Error('fetch budget spent')
  const host = limitedHost(url)
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (deadline - Date.now() < MIN_ATTEMPT_MS) break
    const release = host === null ? null : await takeSlot(host, deadline - Date.now() - MIN_ATTEMPT_MS)
    if (host !== null && release === null) break
    try {
      const remaining = deadline - Date.now()
      const signal = AbortSignal.timeout(Math.min(FETCH_TIMEOUT_MS, remaining))
      const init: RequestInit = headers ? { headers, signal } : { signal }
      const res = await fetch(url, body === undefined ? init : { ...init, method: 'POST', body })
      if (res.ok || (res.status !== 429 && res.status < 500)) {
        return release === null ? res : await withBody(res)
      }
      lastErr = new UpstreamStatusError(res.status, await errorReason(res))
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err))
    } finally {
      release?.()
    }
    if (attempt < maxAttempts - 1) {
      const delay = Math.pow(2, attempt) * 1000
      // A backoff that leaves no room for the next attempt only delays the failure.
      if (deadline - Date.now() - delay < MIN_ATTEMPT_MS) break
      await new Promise<void>((r) => setTimeout(r, delay))
    }
  }
  throw lastErr
}

// Element-validated extraction: Open-Meteo arrays may carry nulls, and a malformed
// response could carry string sentinels or NaN — anything non-finite becomes null so
// it can never leak into sums, percentiles, or stored snapshots. Coercions of
// actual values (not nulls) are logged: they mean the upstream format changed.
function toNullableNumberArray(record: Record<string, unknown>, key: string): (number | null)[] {
  const val = record[key]
  if (!Array.isArray(val)) return []
  let coerced = 0
  const out = val.map((v): number | null => {
    if (typeof v === 'number' && Number.isFinite(v)) return v
    if (v !== null && v !== undefined) coerced++
    return null
  })
  if (coerced > 0) {
    logger.warn({ key, coerced }, '[openMeteo] non-numeric values coerced to null')
  }
  return out
}

// Preserves array length: time arrays index-align with the value arrays, so a
// malformed slot becomes '' (skipped by consumers) rather than being filtered
// out, which would shift every subsequent index onto the wrong timestamp.
function toStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return []
  return val.map((t): string => (typeof t === 'string' ? t : ''))
}

export function buildDateIndex(times: string[]): Map<string, number[]> {
  const map = new Map<string, number[]>()
  for (let i = 0; i < times.length; i++) {
    const t = times[i]
    if (!t) continue
    const date = t.slice(0, 10)
    const bucket = map.get(date)
    if (bucket) {
      bucket.push(i)
    } else {
      map.set(date, [i])
    }
  }
  return map
}

/** @throws {RangeError} on an empty array: 0 would read as a dry, freezing day (`percentileOrNull`). */
export function computePercentile(sorted: number[], p: number): number {
  if (sorted.length === 0) throw new RangeError('computePercentile needs at least one value')
  const idx = (p / 100) * (sorted.length - 1)
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  const a = sorted[lo] ?? 0
  const b = sorted[hi] ?? 0
  return a + (b - a) * (idx - lo)
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null
  return values.reduce((a, b) => a + b, 0) / values.length
}

/**
 * Every member array for one variable, from one model.
 *
 * Two key shapes are collected, both of which are real members:
 * `precipitation_member01_ncep_gefs_seamless` (a perturbed member) and
 * `precipitation_ncep_gefs_seamless` (the model's **control run** — the
 * unperturbed forecast, which the old GFS-only filter dropped because it
 * matched on the literal `_member` prefix).
 *
 * The suffixes in `ENSEMBLE_MODEL_SUFFIXES` are literal constants with no regex
 * metacharacters, so they are interpolated directly.
 */
export function memberArraysFor(
  hourly: Record<string, unknown>,
  allKeys: string[],
  variable: string,
  suffix: string,
): (number | null)[][] {
  const pattern = new RegExp(`^${variable}(_member\\d+)?${suffix}$`)
  return allKeys.filter((k) => pattern.test(k)).map((k) => toNullableNumberArray(hourly, k))
}

/**
 * The day's hours of each member that reported **every** one of them. A member
 * with a gap is left out, as `parseRewetDays` leaves it out: a missing hour is
 * not 0 mm of rain, and a high read off half a day is not the day's high.
 */
function wholeMemberDays(arrays: (number | null)[][], indices: number[]): number[][] {
  const out: number[][] = []
  for (const vals of arrays) {
    const day = indices.map((i) => vals[i])
    if (day.every((v): v is number => v !== null && v !== undefined)) out.push(day)
  }
  return out
}

/**
 * The ensemble's central estimate for a per-member daily figure.
 *
 * **This is the change that matters for what a user reads.** `temp_c_max` used
 * to be `Math.max()` over every member *and* every hour — i.e. the single
 * hottest hour of the single hottest member. Against 139 live members on
 * 2026-08-26 that read **39.1 °C (102.4 °F)** for Red Rock while the median
 * member's daily high was **37.0 °C (98.6 °F)**: the screen was showing a worst
 * case and labelling it "High". Pooling four models instead of one would have
 * made that strictly worse, since the maximum can only rise as members are
 * added.
 *
 * Taking the median of each member's own daily extreme is the standard ensemble
 * central estimate and is robust to one wild member. `computePercentile` is
 * reused so the interpolation matches the precipitation quantiles. No member,
 * no figure: null.
 */
export function ensembleMedian(perMember: number[]): number | null {
  return percentileOrNull(perMember, 50)
}

/** Member arrays for one variable, grouped by the model that produced them. */
type ModelArrays = { model: string; arrays: (number | null)[][] }

/** The six variables the daily reduction reads, each as a set of member arrays. */
type MemberArrays = {
  precip: (number | null)[][]
  temp: (number | null)[][]
  wind: (number | null)[][]
  humid: (number | null)[][]
  dewpoint: (number | null)[][]
  shortwave: (number | null)[][]
}

/**
 * Reduce a set of member arrays to one `DailyForecast` per local day.
 *
 * Extracted so the pooled ensemble and each individual model go through
 * **exactly** the same reduction — a per-model view computed by a second,
 * similar-looking loop is how two numbers that should agree drift apart.
 */
function computeDays(
  dates: string[],
  dateIndex: Map<string, number[]>,
  arrs: MemberArrays,
): DailyForecast[] {
  const days: DailyForecast[] = []

  for (const date of dates) {
    const indices = dateIndex.get(date) ?? []
    if (indices.length === 0) continue

    // Daily precip total per member → percentiles. Called with every model's
    // members pooled, the p10/p90 spread is what `confidenceFromSpread` reads,
    // so a genuine multi-model disagreement shows up as lower confidence instead
    // of being hidden behind one model's internal agreement. Called with one
    // model's members it is that model's own spread.
    const memberDailySums = wholeMemberDays(arrs.precip, indices).map((v) => v.reduce((a, b) => a + b, 0))
    const temps = wholeMemberDays(arrs.temp, indices)
    const winds = wholeMemberDays(arrs.wind, indices)

    days.push({
      date,
      precip_mm_p10: percentileOrNull(memberDailySums, 10),
      precip_mm_p50: percentileOrNull(memberDailySums, 50),
      precip_mm_p90: percentileOrNull(memberDailySums, 90),
      temp_c_min: ensembleMedian(temps.map((v) => Math.min(...v))),
      temp_c_max: ensembleMedian(temps.map((v) => Math.max(...v))),
      wind_kmh_max: ensembleMedian(winds.map((v) => Math.max(...v))),
      humidity_pct: mean(wholeMemberDays(arrs.humid, indices).flat()),
      dewpoint_c: mean(wholeMemberDays(arrs.dewpoint, indices).flat()),
      shortwave_wm2: mean(wholeMemberDays(arrs.shortwave, indices).flat()),
    })
  }

  return days
}

/**
 * A stricter rain chance for one local day: the share of ensemble members with
 * an hour of rain that re-wets rock (`REWETTING_PRECIP_MM`) between midnight
 * and the end of the climbing day (`DAY_LAST_HOUR`).
 *
 * The trip screen's chance counts a member wet at 0.1 mm over the whole day, so
 * a trace before dawn or after dark reads the same as an afternoon soaking
 * (Red Wing, 2026-10-21: 64% against the score's 100). **Recorded beside that
 * chance, never shown**, until trip outcomes say which of the two predicts a
 * wet day (`.claude/docs/scoring-findings.md` §6e).
 */
export type RewetDay = {
  local_date: string
  members_rewet: number
  /** Members that reported every hour of the window; a member past its horizon is left out. */
  member_count: number
}

/** First and last hour stamps counted. A stamp closes its hour, so 01:00 is the first hour after midnight. */
const REWET_FIRST_STAMP = 1
const REWET_LAST_STAMP = DAY_LAST_HOUR

/**
 * Reduce per-member hourly precipitation, stamped in local time
 * (`YYYY-MM-DDTHH:mm`, through `wallStamps`), to one `RewetDay` per local day. A
 * day no member covered in full is left out rather than written as 0 of 0.
 */
export function parseRewetDays(hourly: Record<string, unknown>): RewetDay[] {
  const times: unknown[] = Array.isArray(hourly['time']) ? hourly['time'] : []
  const keys = Object.keys(hourly)
  const members = Object.values(ENSEMBLE_MODEL_SUFFIXES).flatMap((suffix) =>
    memberArraysFor(hourly, keys, 'precipitation', suffix),
  )

  const hourAt = (i: number): number => Number(String(times[i]).slice(11, 13))
  const windowByDate = new Map<string, number[]>()
  times.forEach((t, i) => {
    if (typeof t !== 'string' || t.length < 13) return
    const hour = hourAt(i)
    if (hour < REWET_FIRST_STAMP || hour > REWET_LAST_STAMP) return
    const date = t.slice(0, 10)
    windowByDate.set(date, [...(windowByDate.get(date) ?? []), i])
  })

  const days: RewetDay[] = []
  for (const [local_date, indices] of windowByDate) {
    // A day the response cut short is not a whole window. Counted by its ends and
    // by having no hour missing between them, because a day the clocks change on
    // has an hour fewer or an hour more.
    const [first, last] = [indices[0]!, indices[indices.length - 1]!]
    const whole = hourAt(first) === REWET_FIRST_STAMP && hourAt(last) === REWET_LAST_STAMP
    if (!whole || last - first + 1 !== indices.length) continue
    let member_count = 0
    let members_rewet = 0
    for (const values of members) {
      const window = indices.map((i) => values[i])
      if (window.some((v) => v === null || v === undefined)) continue
      member_count++
      if (window.some((v) => v != null && v >= REWETTING_PRECIP_MM)) members_rewet++
    }
    if (member_count > 0) days.push({ local_date, members_rewet, member_count })
  }
  return days
}

export function parseEnsemble(hourly: Record<string, unknown>): OpenMeteoResult {
  const times: string[] = toStringArray(hourly['time'])
  const dateIndex = buildDateIndex(times)
  const dates = [...dateIndex.keys()].sort()

  const allKeys = Object.keys(hourly)

  /**
   * **All four models are pooled**, not just GFS (changed 2026-08-26 on the
   * user's call: "I want to be using all the models possible so we have
   * accuracy"). Live member counts: GFS 30, ECMWF 50, ICON 39, GEM 20, plus one
   * control run each — 143 members against 30 before.
   *
   * Members are pooled unweighted, so a model contributes in proportion to how
   * many members it runs and ECMWF carries the most weight. That is the ordinary
   * multi-model ensemble convention, and it is a deliberate choice rather than
   * an oversight — equal-weighting the four models would need a documented
   * reason to override member counts.
   *
   * Extract and validate each member array once: the same arrays are reused for
   * every date, so doing this inside the date loop would redo O(hours)
   * validation per date per key.
   */
  const byVariable = (variable: string): { model: string; arrays: (number | null)[][] }[] =>
    Object.entries(ENSEMBLE_MODEL_SUFFIXES)
      .map(([model, suffix]) => ({
        model,
        arrays: memberArraysFor(hourly, allKeys, variable, suffix),
      }))
      .filter((entry) => entry.arrays.length > 0)

  const precipByModel = byVariable('precipitation')
  const tempByModel = byVariable('temperature_2m')
  const windByModel = byVariable('windspeed_10m')
  const humidByModel = byVariable('relativehumidity_2m')
  const dewpointByModel = byVariable('dewpoint_2m')
  const shortwaveByModel = byVariable('shortwave_radiation')

  const flatten = (entries: ModelArrays[]): (number | null)[][] =>
    entries.flatMap((entry) => entry.arrays)

  /**
   * **What was actually read, never what was asked for.**
   *
   * Rendered verbatim in the Mini App's sources footer and the bot reply, and
   * §3 forbids naming a source that did not contribute. Derived from the models
   * that yielded **precipitation** members specifically — not the union across
   * variables — so a model missing from a partial upstream response drops out of
   * the attribution instead of being claimed. Precipitation is the right axis to
   * key on: it is the variable the score leans on hardest, and under-claiming a
   * model that returned only temperature is the safe direction of error.
   *
   * It previously listed ECMWF, ICON and GEM whenever their keys were merely
   * *present*, while every extraction filtered to GFS — three models named that
   * moved no number on screen. Now they genuinely do.
   */
  const model_sources: string[] = precipByModel.map((entry) => entry.model)

  const days = computeDays(dates, dateIndex, {
    precip: flatten(precipByModel),
    temp: flatten(tempByModel),
    wind: flatten(windByModel),
    humid: flatten(humidByModel),
    dewpoint: flatten(dewpointByModel),
    shortwave: flatten(shortwaveByModel),
  })

  /**
   * The same reduction run per model, so a caller can say **which** models
   * disagree rather than only that the pooled spread is wide.
   *
   * A model is included only when it yielded members for all six variables.
   * A row missing a whole variable would sit beside full ones as if the model
   * had been read; models that fail the test are named in `partial_models`
   * instead of vanishing.
   */
  const arraysFor = (entries: ModelArrays[], model: string): (number | null)[][] =>
    entries.find((e) => e.model === model)?.arrays ?? []

  const by_model: EnsembleModelDays[] = []
  const partial_models: string[] = []

  for (const entry of precipByModel) {
    const model = entry.model
    const arrs: MemberArrays = {
      precip: entry.arrays,
      temp: arraysFor(tempByModel, model),
      wind: arraysFor(windByModel, model),
      humid: arraysFor(humidByModel, model),
      dewpoint: arraysFor(dewpointByModel, model),
      shortwave: arraysFor(shortwaveByModel, model),
    }
    if (Object.values(arrs).some((a) => a.length === 0)) {
      partial_models.push(model)
      continue
    }
    by_model.push({
      model,
      member_count: entry.arrays.length,
      days: computeDays(dates, dateIndex, arrs),
    })
  }

  // Offset and zone are filled in by the caller, which is the only place the envelope is
  // visible. `parseEnsemble` is given `hourly` alone so it stays directly
  // testable against a fixture.
  return { days, model_sources, by_model, partial_models, utc_offset_seconds: 0, time_zone: null }
}

/** °C to add to the upstream's temperatures to move them to the crag's own elevation. */
export function lapseShiftC(cragElevation: number | null, modelElevation: number | undefined): number {
  if (cragElevation === null || modelElevation === undefined) return 0
  return -(cragElevation - modelElevation) * LAPSE_RATE_C_PER_M
}

function applyLapseRate(
  days: DailyForecast[],
  cragElevation: number | null,
  modelElevation: number | undefined,
): void {
  const shift = lapseShiftC(cragElevation, modelElevation)
  if (shift === 0) return
  for (const day of days) {
    if (day.temp_c_min !== null) day.temp_c_min += shift
    if (day.temp_c_max !== null) day.temp_c_max += shift
  }
}

/**
 * Fewest of the four ensemble models a pooled figure may rest on, whether the
 * four-model request answered or each model was asked alone. Three, as for
 * the rain median (`MIN_RAIN_MODELS`): one dead model leaves a forecast, two
 * withhold it.
 */
export const MIN_ENSEMBLE_MODELS = 3

/**
 * The models with at least one rain figure in a four-model block. A 200 can
 * carry a model's columns and nothing in them, or drop the model silently.
 */
function answeringModels(values: Record<string, unknown>): string[] {
  const keys = Object.keys(values)
  return Object.entries(ENSEMBLE_MODEL_SUFFIXES)
    .filter(([, suffix]) =>
      memberArraysFor(values, keys, 'precipitation(?:_sum)?', suffix).some((a) => a.some((v) => v !== null)),
    )
    .map(([model]) => model)
}

/** Attempts per model on the one-at-a-time path. The four-model request has already spent its own. */
const PER_MODEL_ATTEMPTS = 2

type EnsembleBlockResponse = {
  elevation?: number
  utc_offset_seconds?: number
  timezone?: unknown
  hourly?: Record<string, unknown>
  daily?: Record<string, unknown>
}

/**
 * GET an ensemble request for all four `ENSEMBLE_MODELS`; if that fails, ask each
 * model alone and relabel its columns as the four-model response would have.
 *
 * Open-Meteo answers the whole request with a 500 when one model is broken on its
 * side (ICON on 2026-10-13), so one dead model took every forecast with it. A
 * single-model response names its columns without the model suffix
 * (`precipitation_member01`, not `precipitation_member01_ncep_gefs_seamless`,
 * checked live 2026-10-13); appending `ENSEMBLE_MODEL_SUFFIXES` makes the merged
 * block read exactly like the four-model one, so `parseEnsemble` and
 * `parseOutlook` pool what answered and `model_sources` names only those models.
 * A model whose time axis differs from the first one's is dropped, never aligned.
 *
 * @throws {Error} when fewer than `MIN_ENSEMBLE_MODELS` answered, together or alone.
 */
export async function fetchEnsembleBlock<T extends EnsembleBlockResponse>(
  buildUrl: (models: string) => URL,
  block: 'hourly' | 'daily',
  label: string,
): Promise<T> {
  let res: Response | null = null
  let firstError = ''
  // One deadline for the four-model request and the one-model fallback together: two
  // budgets back to back would run past the function's 60 s limit.
  const deadline = Date.now() + FETCH_BUDGET_MS
  try {
    res = await fetchWithRetry(buildUrl(ENSEMBLE_MODELS).toString(), undefined, undefined, deadline)
  } catch (err) {
    // `describeError`, not `.message`: a network failure's message is only "fetch failed",
    // and its cause (ECONNRESET, a refused connection) is what tells one outage from another.
    firstError = describeError(err)
    // `fetchWithRetry` throws a 429 once its attempts are spent. A rate limit is not a
    // broken model, and eight more requests to the same upstream could only deepen it.
    if (err instanceof UpstreamStatusError && err.status === 429) {
      throw new Error(`Open-Meteo ensemble returned 429${err.reason === null ? '' : `: ${err.reason}`}`, { cause: err })
    }
  }
  if (res !== null) {
    if (res.ok) {
      const raw = (await res.json()) as T
      const values = raw[block]
      // No block at all is the caller's to refuse, by name.
      if (!values || typeof values !== 'object') return raw
      const answered = answeringModels(values)
      if (answered.length < MIN_ENSEMBLE_MODELS) {
        throw new Error(`Open-Meteo ensemble answered with ${answered.length} of ${Object.keys(ENSEMBLE_MODEL_SUFFIXES).length} models`)
      }
      return raw
    }
    const body = await res.text().catch(() => '')
    logger.debug({ statusCode: res.status, body: body.slice(0, 200) }, `[${label}] error response`)
    // A 4xx is our request, not a broken model: every one-model request would get it too.
    if (res.status < 500) {
      throw new Error(`Open-Meteo ensemble returned ${res.status}`)
    }
    firstError = `HTTP ${res.status}`
  }

  // A hung four-model request spends the whole shared deadline, so no model is asked
  // alone. Say so: "0 of 4 models answered alone" read as four refusals (nightly
  // check:ui, #627), when none was asked.
  if (deadline - Date.now() < MIN_ATTEMPT_MS) {
    throw new Error(`Open-Meteo ensemble failed (${firstError}); no time left to ask the models alone`)
  }

  const models = ENSEMBLE_MODELS.split(',')
  const answers = await Promise.all(
    models.map(async (model): Promise<T | null> => {
      try {
        const res = await fetchWithRetry(buildUrl(model).toString(), PER_MODEL_ATTEMPTS, undefined, deadline)
        if (!res.ok) return null
        const raw = (await res.json()) as T
        return raw[block] && typeof raw[block] === 'object' ? raw : null
      } catch {
        return null
      }
    }),
  )

  let base: T | null = null
  let baseTime = ''
  const merged: Record<string, unknown> = {}
  const used: string[] = []
  const failed: string[] = []
  for (const [i, model] of models.entries()) {
    const raw = answers[i]
    const suffix = ENSEMBLE_MODEL_SUFFIXES[model]
    const values = raw?.[block]
    if (!raw || !values || !Array.isArray(values.time) || suffix === undefined) {
      failed.push(model)
      continue
    }
    const time = JSON.stringify(values.time)
    if (base === null) {
      base = raw
      baseTime = time
      merged.time = values.time
    } else if (time !== baseTime) {
      failed.push(model)
      continue
    }
    for (const [key, value] of Object.entries(values)) {
      if (key !== 'time') merged[`${key}${suffix}`] = value
    }
    used.push(model)
  }

  const answered = answeringModels(merged)
  if (base === null || answered.length < MIN_ENSEMBLE_MODELS) {
    throw new Error(
      `Open-Meteo ensemble failed (${firstError}); ${answered.length} of ${models.length} models answered alone`,
    )
  }
  logger.warn({ firstError, failed, used }, `[${label}] four-model request failed; pooled the models that answered`)
  return { ...base, [block]: merged }
}

/** The ensemble request for `models`, bucketed into the location's local days. */
function buildEnsembleUrl(location: ForecastLocation, models: string): URL {
  const url = new URL(ENSEMBLE_URL)
  url.searchParams.set('latitude', String(location.lat))
  url.searchParams.set('longitude', String(location.lon))
  url.searchParams.set('models', models)
  url.searchParams.set('hourly', HOURLY_VARS)
  /**
   * **Local days, resolved from the coordinates** (issue #33).
   *
   * This requested `timezone=UTC` until 2026-08-26, so every daily bucket was a
   * UTC day: for anywhere in the Americas "today" rolled over in the late
   * afternoon local time and the screen relabelled tomorrow's high as today's.
   * `timezone=auto` makes Open-Meteo stamp the hourly series in the location's
   * own time and report `utc_offset_seconds` and `timezone` back.
   *
   * `auto` rather than the stored `locations.timezone` deliberately: it works for
   * a location saved without one (a GPS fix or hand-entered coordinates).
   */
  url.searchParams.set('timezone', 'auto')
  return url
}

/**
 * The zone Open-Meteo resolved the coordinates to, or null.
 *
 * **Every stamp in a response carries one offset, today's, even past a clock
 * change** (measured 2026-12-22), so `localTimeToUtc` turns a stamp into the
 * right instant with `utc_offset_seconds` alone, and the zone is what says which
 * local hour and day that instant is.
 */
export function zoneOf(body: { timezone?: unknown }): string | null {
  return isTimeZone(body.timezone) ? body.timezone : null
}

/**
 * A response's hour stamps moved onto the clock the place really keeps, for
 * grouping hours into days. Never use the result as an instant: in autumn an
 * hour repeats.
 *
 * The one hour this pushes past the response's last date (spring) comes back
 * empty and joins no day, so it cannot become a day of its own.
 */
export function wallStamps(times: unknown, utcOffsetSeconds: number, timeZone: string | null): string[] {
  const stamps = toStringArray(times)
  if (timeZone === null) return stamps
  const clock = placeClock(utcOffsetSeconds, timeZone)
  const dates = new Set(stamps.map((s) => s.slice(0, 10)))
  return stamps.map((s) => {
    const at = localTimeToUtc(s, utcOffsetSeconds)
    const wall = at === null ? '' : (wallTimeAt(at.getTime(), clock)?.toISOString().slice(0, 16) ?? '')
    return dates.has(wall.slice(0, 10)) ? wall : ''
  })
}

/**
 * The location's calendar date at an instant. Shifts the epoch and reads the
 * **UTC** date of the result.
 */
export function localDateString(now: Date, utcOffsetSeconds: UtcOffset): string {
  // A non-finite offset would make the shifted Date invalid and `toISOString()`
  // throw — or, if it were merely sliced, put the literal "Invalid Date" into a
  // forecast_date comparison. Treat anything unusable as UTC: that is the old
  // behaviour, which is wrong by at most a day, rather than a crash.
  return (wallTimeAt(now.getTime(), utcOffsetSeconds) ?? now).toISOString().slice(0, 10)
}

// ---------------------------------------------------------------------------
// Recent hourly rainfall — so "when did it last rain" can answer with a clock
// time instead of a calendar day.
// ---------------------------------------------------------------------------

/** The wire shape lives in `packages/types`, because the web app reads it too. */
export type { RecentPrecip, RecentPrecipHour } from '@weatherteam6/types'

/** One model's past hours, before `recentPrecipMedian` reduces them to one series. */
export type RecentPrecipByModel = {
  readonly models: readonly { readonly model: string; readonly hours: readonly RecentPrecipHour[] }[]
  readonly utc_offset_seconds: number
  readonly time_zone: string | null
  readonly from_date: string | null
}

/**
 * Hourly precipitation over the past `pastDays`, from `/v1/forecast`'s
 * `past_days`.
 *
 * **Why this exists at all:** the rainfall record behind the old drying model was
 * a *daily* series — ACIS day totals (no longer called), or the archive API's
 * `precipitation_sum` — so the most it could ever say was "it rained today".
 * That is useless to someone deciding whether the rock has had time to dry: rain that stopped at
 * 3am and rain still falling at 5pm are the same sentence.
 *
 * **The timing and the amount must come from this same series.** The daily
 * lookup at a station can report a different total for the same day (a gauge
 * against a model reanalysis), and quoting one number beside the other's
 * timestamp would put two sources in one sentence — the attribution defect this
 * repo keeps shipping. The caller reports either this series or the daily one,
 * never halves of both.
 *
 * `past_days` is capped at 92 upstream. Anything older is the daily lookup's
 * job, and the caller falls back to it rather than reporting no rain.
 *
 * **Each named model comes back on its own, never Open-Meteo's `best_match`.**
 * In the US that is HRRR, whose past hours caught 43% of the hours an airport
 * gauge recorded rain (14 ASOS stations over 6 days, 2026-09-29) against 71%
 * for the four global models' median. The route reduces these to that median
 * with `recentPrecipMedian` (`rainMedian.ts`), the rain the drying clock reads.
 *
 * @throws {Error} on HTTP failure, like every other fetch here. A caller must
 *   distinguish that from "no rain in the window" (issue #34).
 */
export async function fetchRecentHourlyPrecip(
  lat: number,
  lon: number,
  pastDays: number,
  models: readonly string[],
): Promise<RecentPrecipByModel> {
  const url = new URL(FORECAST_URL)
  url.searchParams.set('latitude', String(lat))
  url.searchParams.set('longitude', String(lon))
  url.searchParams.set('hourly', 'precipitation,rain,showers,snowfall')
  url.searchParams.set('models', models.join(','))
  url.searchParams.set('past_days', String(Math.max(1, Math.min(92, Math.trunc(pastDays)))))
  // One forecast day, not zero: the current hour lives in it, and rain that is
  // falling right now is the case this whole function exists for.
  url.searchParams.set('forecast_days', '1')
  // Local hours, matching every other call. Issue #33.
  url.searchParams.set('timezone', 'auto')

  logger.debug({ lat, lon, pastDays }, '[openMeteo] fetching recent hourly precip')

  const res = await fetchWithRetry(url.toString())
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    logger.debug(
      { statusCode: res.status, body: body.slice(0, 200) },
      '[openMeteo] recent hourly precip error response',
    )
    throw new Error(`Open-Meteo hourly precip returned ${res.status}`)
  }

  const raw = (await res.json()) as {
    hourly?: Record<string, unknown>
    utc_offset_seconds?: unknown
    timezone?: unknown
  }
  const hourly = raw.hourly
  const offset = offsetOf(raw)
  const time_zone = zoneOf(raw)
  if (!hourly) return { models: [], utc_offset_seconds: offset, time_zone, from_date: null }

  const times = toStringArray(hourly['time'])
  // A single-model response leaves its columns unsuffixed; several label theirs.
  const column = (variable: string, model: string) =>
    toNullableNumberArray(hourly, models.length === 1 ? variable : `${variable}_${model}`)

  const perModel = models.map((model) => {
    const precip = column('precipitation', model)
    const rain = column('rain', model)
    const showers = column('showers', model)
    const snowfall = column('snowfall', model)

    const hours: RecentPrecipHour[] = []
    for (let i = 0; i < times.length; i++) {
      const at = times[i]
      const mm = precip[i]
      // A null hour is not a dry hour: keeping it as 0 would assert a dry hour
      // nobody estimated.
      if (!at || mm === null || mm === undefined) continue
      const r = rain[i] ?? null
      const s = showers[i] ?? null
      // The liquid part is known only when both halves are: `rain` alone would
      // call a showery hour dry.
      const rainMm = r === null || s === null ? null : r + s
      hours.push({ valid_at_local: at, precip_mm: mm, rain_mm: rainMm, snowfall_cm: snowfall[i] ?? null })
    }
    return { model, hours }
  })

  return {
    models: perModel,
    utc_offset_seconds: offset,
    time_zone,
    from_date: times[0]?.slice(0, 10) ?? null,
  }
}

// ---------------------------------------------------------------------------
// Deterministic hourly — the data layer behind the bot's per-model tables.
// ---------------------------------------------------------------------------

/**
 * The deterministic models the bot offers, spelled exactly as
 * `.claude/docs/model-matrix.md` measured them.
 *
 * **These are not the ensemble spellings.** The ensemble runs
 * `icon_seamless_eps` and `gem_global`; the deterministic `/v1/forecast`
 * endpoint runs `icon_seamless` and `gem_seamless`. One list for both is how a
 * model gets fetched and silently ignored.
 */
export const GLOBAL_DETERMINISTIC_MODELS = [
  'gfs_seamless',
  'ecmwf_ifs025',
  'icon_seamless',
  'gem_seamless',
] as const

/**
 * CONUS-only, and **the two fail differently outside their domain** — measured
 * 2026-09-21, at Chamonix:
 *
 *   - `ncep_hrrr_conus` → `400 No data is available for this location`, which
 *     `requestDeterministic` reads as `no-coverage`.
 *   - `ncep_nbm_conus` → **`200`** whose body is `{"latitude":nan,…}`. `nan` is
 *     not a JSON literal, so `JSON.parse` throws on an `ok` response, and there
 *     is no `hourly` key behind it in any case.
 *
 * Neither answer is nulls, which is what this comment used to claim. The
 * six-model request is unaffected — asked together, the point's real latitude
 * comes back and both CONUS models are simply absent from the suffixed columns —
 * so the `nan` body is only reachable on the per-model re-ask, where
 * `Promise.allSettled` drops that model. **It drops it without adding it to
 * `unavailable_models`**, so the model goes unnamed rather than misreported; a
 * non-US location is the case to check if that ever needs to be exact.
 */
export const CONUS_DETERMINISTIC_MODELS = ['ncep_hrrr_conus', 'ncep_nbm_conus'] as const

export const DETERMINISTIC_MODELS = [
  ...GLOBAL_DETERMINISTIC_MODELS,
  ...CONUS_DETERMINISTIC_MODELS,
] as const

export type DeterministicModel = (typeof DETERMINISTIC_MODELS)[number]

/**
 * Every hourly variable the deterministic fetch asks for, in the spelling the
 * `/v1/forecast` endpoint uses (`dew_point_2m`, not the ensemble endpoint's
 * `dewpoint_2m`). Each one is a measured column in the model matrix — asking for
 * a name a model rejects fails the **whole** request, not that column.
 */
const DETERMINISTIC_HOURLY_VARS = [
  'temperature_2m',
  'dew_point_2m',
  'relative_humidity_2m',
  'precipitation',
  'wind_speed_10m',
  'wind_gusts_10m',
  'wind_direction_10m',
  'cloud_cover',
  'precipitation_probability',
  'surface_pressure',
  /**
   * **Added for the v2 scoring model** — it is the one input `T_surface` cannot
   * be derived without, and the app was already fetching it on the *ensemble*
   * endpoint and dropping it unread.
   *
   * Every model defines it, measured 2026-09-21 and recorded in
   * `.claude/docs/model-matrix.md`. **Its horizon is not the model's horizon:**
   * NBM carries 42 hours of shortwave against 270 of dew point, so the hours past
   * that come back null on a series the same row fills for everything else. That
   * is a gap to withhold a reading for, never a zero — 0 W/m² is midnight.
   */
  'shortwave_radiation',
  /**
   * Seconds of the **preceding** hour with direct sun of at least 120 W/m² (the
   * WMO definition, so "bright enough to cast a shadow"). Open-Meteo derives it
   * from each model's own radiation; every model in `DETERMINISTIC_MODELS` and
   * the ensemble endpoint answered it, probed 2026-11-03. It shares the
   * shortwave horizon, so NBM and HRRR stop early and their tail is a gap.
   */
  'sunshine_duration',
  /**
   * **Snow, for the score (2026-12-09).** `snowfall` is the hour's snow in cm,
   * which Open-Meteo derives from the model's own precipitation at 7 cm to
   * 10 mm of water: it splits the rain median into the part that wets the face
   * and the part that does not. `snow_depth` is the model's snowpack on flat
   * ground, m, instantaneous: the model runs the melt, so the score never has
   * to. Not probed per model (Open-Meteo answered 429 on the day they were
   * added); a model that does not answer gives nulls, which read as no snow.
   */
  'snowfall',
  'snow_depth',
] as const

/** Open-Meteo's snowfall water equivalent: 7 cm of snow is 10 mm of water. */
export const SNOW_CM_PER_WATER_MM = 0.7

/** One hour of one model's deterministic output. Every field is nullable on purpose. */
export type HourlyPoint = {
  /**
   * Local wall-clock time exactly as Open-Meteo returned it under
   * `timezone=auto` — `YYYY-MM-DDTHH:mm`, with no zone designator. Pair it with
   * `utc_offset_seconds` through `localTimeToUtc` before storing or comparing.
   */
  valid_at_local: string
  temp_c: number | null
  dewpoint_c: number | null
  humidity_pct: number | null
  precip_mm: number | null
  wind_kmh: number | null
  wind_gust_kmh: number | null
  wind_dir_deg: number | null
  cloud_pct: number | null
  precip_prob_pct: number | null
  pressure_hpa: number | null
  /**
   * Downward shortwave radiation on a **horizontal** surface, W/m². Not the
   * wall's irradiance: a vertical face under a high sun receives well below this,
   * and a sun-facing one under a low winter sun can exceed it. The v2 model uses
   * it as a deliberately hot estimate where aspect is unknown — see § Unknown
   * aspect in `docs/handoffs/weatherteam6-scoring-model-handoff-v1.md`.
   */
  shortwave_wm2: number | null
  /**
   * Seconds of bright sun in the hour before the stamp, 0–3600. **0 is a
   * measured dull or dark hour; null is no answer.**
   */
  sunshine_s: number | null
  /**
   * Snow in the hour before the stamp, cm (`snowfall`). Read only to split the
   * rain median; never stored per model.
   */
  snowfall_cm: number | null
  /** Snow on flat ground at the stamp, m (`snow_depth`). Null is no answer. */
  snow_depth_m: number | null
}

export type ModelHourly = {
  model: string
  hours: HourlyPoint[]
  /**
   * **True when this model's `precipitation_probability` series is byte-identical
   * to another model's in the same response**, which means at most one of them is
   * that model's own field and neither can be attributed.
   *
   * Probe A measured exactly this for `ncep_hrrr_conus` and `ncep_nbm_conus`:
   * identical arrays, running 276h against HRRR's 54h horizon. A renderer must
   * not head a probability column with a model name when this is set — that is
   * the attribution defect (`defect-patterns.md` section 3), and it is derived
   * here rather than hardcoded because which models share a series is an
   * upstream decision that can change.
   *
   * **Null means the response could not answer** — it did not carry every
   * model, so there was nothing to compare against (see `collectRuns`).
   */
  probability_is_shared: boolean | null
}

export type DeterministicResult = {
  models: ModelHourly[]
  /**
   * Requested models that returned no series at this point — the coverage signal
   * Phase 3's model row is built from. **Named, never dropped**: a silently
   * omitted model makes a table look like it read everything it asked for.
   */
  unavailable_models: string[]
  utc_offset_seconds: number
  /** See `zoneOf`. */
  time_zone: string | null
  /** The elevation Open-Meteo resolved for the point — one value for the whole request, not per model. */
  model_elevation_m: number | null
  /**
   * When this was fetched. **Not a run initialization time** — Probe A found the
   * API exposes none, so a header may say "fetched 14:05Z" and never "12Z run".
   */
  fetched_at: Date
}

type DeterministicResponse = {
  utc_offset_seconds?: number
  timezone?: unknown
  elevation?: number
  hourly?: Record<string, unknown>
}

/**
 * Convert a local wall-clock timestamp from a `timezone=auto` response into the
 * real UTC instant.
 *
 * Open-Meteo returns `2026-09-01T12:00` with no zone: parsing it directly is
 * implementation-defined, and parsing it as UTC is wrong by the offset. **The
 * offset is the response's own `utc_offset_seconds`, never its zone:** the whole
 * response is stamped with that one number, so this is exact across a clock
 * change, where the zone would repeat an hour.
 *
 * Returns null rather than an `Invalid Date` for an unparseable string — a
 * malformed slot is a gap, and a gap that becomes the epoch is a fabricated
 * measurement.
 */
export function localTimeToUtc(local: string, utcOffsetSeconds: number): Date | null {
  if (!local) return null
  const asUtc = Date.parse(`${local}Z`)
  if (!Number.isFinite(asUtc)) return null
  const offset = Number.isFinite(utcOffsetSeconds) ? utcOffsetSeconds : 0
  return new Date(asUtc - offset * 1000)
}

/**
 * Group one model's hourly arrays into per-hour points.
 *
 * `suffix` is empty when the response came back unsuffixed — see
 * `parseDeterministicHourly` for when that happens and why it is only safe for a
 * single-model request.
 */
function hoursForModel(
  hourly: Record<string, unknown>,
  times: string[],
  suffix: string,
): HourlyPoint[] {
  const col = (variable: string): (number | null)[] =>
    toNullableNumberArray(hourly, `${variable}${suffix}`)

  const temp = col('temperature_2m')
  const dew = col('dew_point_2m')
  const rh = col('relative_humidity_2m')
  const precip = col('precipitation')
  const wind = col('wind_speed_10m')
  const gust = col('wind_gusts_10m')
  const dir = col('wind_direction_10m')
  const cloud = col('cloud_cover')
  const pop = col('precipitation_probability')
  const pressure = col('surface_pressure')
  const shortwave = col('shortwave_radiation')
  const sunshine = col('sunshine_duration')
  const snowfall = col('snowfall')
  const snowDepth = col('snow_depth')

  const out: HourlyPoint[] = []
  for (let i = 0; i < times.length; i++) {
    const valid_at_local = times[i]
    if (!valid_at_local) continue
    out.push({
      valid_at_local,
      // Nullish to null, never to 0: past a model's own horizon these arrays are
      // shorter than `time`, and a missing hour that reads as 0 is a temperature
      // of 0 degrees and a wind of 0 km/h that nothing can tell from a
      // measurement (`defect-patterns.md` section 1).
      temp_c: temp[i] ?? null,
      dewpoint_c: dew[i] ?? null,
      humidity_pct: rh[i] ?? null,
      precip_mm: precip[i] ?? null,
      wind_kmh: wind[i] ?? null,
      wind_gust_kmh: gust[i] ?? null,
      wind_dir_deg: dir[i] ?? null,
      cloud_pct: cloud[i] ?? null,
      precip_prob_pct: pop[i] ?? null,
      pressure_hpa: pressure[i] ?? null,
      shortwave_wm2: shortwave[i] ?? null,
      sunshine_s: sunshine[i] ?? null,
      snowfall_cm: snowfall[i] ?? null,
      snow_depth_m: snowDepth[i] ?? null,
    })
  }
  return out
}

/** Which requested models the response actually carries a suffixed column for. */
function suffixedModels(hourly: Record<string, unknown>, requested: readonly string[]): string[] {
  const keys = new Set(Object.keys(hourly))
  return requested.filter((model) =>
    DETERMINISTIC_HOURLY_VARS.some((variable) => keys.has(`${variable}_${model}`)),
  )
}

function hasUnsuffixedColumns(hourly: Record<string, unknown>): boolean {
  const keys = new Set(Object.keys(hourly))
  return DETERMINISTIC_HOURLY_VARS.some((variable) => keys.has(variable))
}

export type ParsedDeterministic = {
  models: ModelHourly[]
  unavailable: string[]
  /**
   * True when the response cannot be attributed to the models that were
   * requested, so the caller must re-ask one model at a time.
   */
  ambiguous: boolean
}

/**
 * Attribute a multi-model `/v1/forecast` response to the models that were asked for.
 *
 * **Measured 2026-08-31, and it is the trap in this endpoint:** Open-Meteo
 * suffixes hourly keys with the model name (`temperature_2m_gfs_seamless`) only
 * while **more than one** requested model has coverage at the point. Ask for
 * `gfs_seamless,ncep_hrrr_conus` in Chamonix and the answer is a **200** whose
 * only key is a bare `temperature_2m` — HRRR is dropped with no mention of it,
 * and the surviving series is unlabelled. Ask for `ncep_hrrr_conus` alone there
 * and the whole request is a 400.
 *
 * So a bare column is attributable only when exactly one model was requested.
 * Anything else is reported `ambiguous` and re-asked per model, which costs
 * extra requests only in the degraded case.
 */
export function parseDeterministicHourly(
  hourly: Record<string, unknown>,
  requested: readonly string[],
): ParsedDeterministic {
  const times = toStringArray(hourly['time'])
  const withSuffix = suffixedModels(hourly, requested)

  if (withSuffix.length === 0) {
    if (!hasUnsuffixedColumns(hourly)) {
      return { models: [], unavailable: [...requested], ambiguous: false }
    }
    const only = requested.length === 1 ? requested[0] : undefined
    if (only === undefined) return { models: [], unavailable: [], ambiguous: true }
    return {
      models: [
        { model: only, hours: hoursForModel(hourly, times, ''), probability_is_shared: false },
      ],
      unavailable: [],
      ambiguous: false,
    }
  }

  const models: ModelHourly[] = withSuffix.map((model) => ({
    model,
    hours: hoursForModel(hourly, times, `_${model}`),
    probability_is_shared: false,
  }))

  return {
    models,
    unavailable: requested.filter((m) => !withSuffix.includes(m)),
    ambiguous: false,
  }
}

/**
 * Mark every model whose probability series is byte-identical to another's.
 *
 * Two independent models agreeing on several hundred integers to the digit does
 * not happen; a shared upstream series does, and Probe A caught it. Comparing
 * the values is what makes this a measurement rather than a hardcoded list of
 * the two models that happened to share it on the day the probe ran.
 *
 * A model with no probability values at all is left unmarked — an absent series
 * is not a shared one, and it already renders as a gap.
 */
export function markSharedProbability(models: ModelHourly[]): void {
  const seen = new Map<string, string[]>()
  for (const m of models) {
    const values = m.hours.map((h) => h.precip_prob_pct)
    if (values.every((v) => v === null)) continue
    const key = JSON.stringify(values)
    const bucket = seen.get(key)
    if (bucket) bucket.push(m.model)
    else seen.set(key, [m.model])
  }
  const shared = new Set<string>()
  for (const bucket of seen.values()) {
    if (bucket.length > 1) for (const model of bucket) shared.add(model)
  }
  for (const m of models) m.probability_is_shared = shared.has(m.model)
}

const NO_COVERAGE_REASON = 'No data is available for this location'

function buildDeterministicUrl(
  location: ForecastLocation,
  models: readonly string[],
  forecastDays: number,
  pastDays: number,
  range?: DateRange,
): URL {
  const url = new URL(range === undefined ? FORECAST_URL : HISTORICAL_FORECAST_URL)
  url.searchParams.set('latitude', String(location.lat))
  url.searchParams.set('longitude', String(location.lon))
  url.searchParams.set('models', models.join(','))
  url.searchParams.set('hourly', DETERMINISTIC_HOURLY_VARS.join(','))
  if (range !== undefined) {
    // The archive takes a span instead of days around now. UTC, so spans fetched in pieces
    // join without a daylight-saving change between them; the caller supplies local time.
    url.searchParams.set('start_date', range.start)
    url.searchParams.set('end_date', range.end)
    url.searchParams.set('timezone', 'GMT')
    return url
  }
  url.searchParams.set('forecast_days', String(forecastDays))
  // Only sent when a caller asks for it, so the URL every existing caller builds
  // is byte-identical to what it was. The v2 model's T_mass needs days of
  // trailing air temperature and weather_run_hours retains two, so the trailing
  // hours come back in the same request rather than from a second API.
  if (pastDays > 0) {
    url.searchParams.set('past_days', String(Math.max(1, Math.min(92, Math.trunc(pastDays)))))
  }
  // Same reason as the ensemble call (issue #33): local days resolved from the
  // coordinates, so hour buckets and day buckets agree across every fetch here.
  url.searchParams.set('timezone', 'auto')
  return url
}

type DeterministicFetch = { kind: 'ok'; body: DeterministicResponse } | { kind: 'no-coverage' }

/**
 * One `/v1/forecast` request.
 *
 * A 400 whose reason is the coverage message is **not** an error: it is how the
 * API says none of these models reaches this point, and it is the only way it
 * says so. Every other non-ok status throws, as everywhere else in this file.
 */
async function requestDeterministic(
  location: ForecastLocation,
  models: readonly string[],
  forecastDays: number,
  pastDays: number,
  range: DateRange | undefined,
  /** `fetchWithRetry`'s, shared by the re-asks so they and the first request fit one budget. */
  deadline: number,
): Promise<DeterministicFetch> {
  const url = buildDeterministicUrl(location, models, forecastDays, pastDays, range)
  const res = await fetchWithRetry(url.toString(), undefined, undefined, deadline)

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    if (res.status === 400 && body.includes(NO_COVERAGE_REASON)) {
      logger.debug(
        { models: models.join(','), lat: location.lat, lon: location.lon },
        '[openMeteo] no coverage for requested models',
      )
      return { kind: 'no-coverage' }
    }
    logger.debug(
      { statusCode: res.status, body: body.slice(0, 200) },
      '[openMeteo] deterministic error response',
    )
    throw new Error(`Open-Meteo forecast API returned ${res.status}`)
  }

  /**
   * **A 2xx whose body is not JSON gets its body logged, not just its parse
   * error.**
   *
   * Production spent 2026-09-02 failing every deterministic fetch with
   * `Unexpected token 'U', "Unexpected"... is not valid JSON` — a `res.json()`
   * throw on an `ok` response — and the body was nowhere, because the only
   * place that reads it is the `!res.ok` branch above. The message named the
   * symptom and withheld the one fact that identifies the cause.
   *
   * Read as text first, then parse: `res.json()` consumes the body, so there is
   * no second chance at it after a throw.
   */
  const raw = await res.text()
  try {
    return { kind: 'ok', body: JSON.parse(raw) as DeterministicResponse }
  } catch (err) {
    logger.warn(
      {
        statusCode: res.status,
        contentType: res.headers.get('content-type'),
        body: raw.slice(0, 200),
      },
      '[openMeteo] deterministic response was not JSON',
    )
    throw err instanceof Error ? err : new Error(String(err))
  }
}

/**
 * The response's offset. **A missing one is an error, never UTC:** every stamp
 * is local, so a guessed 0 would file each hour of rain and sun hours off.
 */
export function offsetOf(body: { utc_offset_seconds?: unknown }): number {
  const offset = body.utc_offset_seconds
  if (typeof offset !== 'number' || !Number.isFinite(offset)) {
    throw new Error('Open-Meteo response carried no utc_offset_seconds')
  }
  return offset
}

function elevationOf(body: DeterministicResponse): number | null {
  return typeof body.elevation === 'number' && Number.isFinite(body.elevation)
    ? body.elevation
    : null
}

/**
 * Fetch hourly deterministic output for a set of models at one point.
 *
 * Retains the hourly series rather than reducing it to daily values — that is
 * the whole point of this function, and why it exists alongside the ensemble
 * fetch (`fetchEnsembleRun`), whose daily figures scoring keeps consuming.
 *
 * **The upstream payload is not carried out.** Every variable requested becomes
 * a column on `HourlyPoint`, so the parsed hours lose nothing a re-derivation
 * would need — unlike the ensemble, where 143 members collapse into three
 * percentiles. Returning it would mean a multi-model response stored once per
 * model, six times over, to preserve nothing.
 *
 * @throws {Error} on an HTTP failure that is not the coverage 400.
 */
export async function fetchDeterministicHourly(
  location: ForecastLocation,
  models: readonly string[] = DETERMINISTIC_MODELS,
  forecastDays = 7,
  /** Hours of already-observed weather to prepend. 0 keeps the request unchanged. */
  pastDays = 0,
  /** A past span from the archive instead; `forecastDays` and `pastDays` are then unused. Harnesses only. */
  range?: DateRange,
): Promise<DeterministicResult> {
  const fetched_at = new Date()
  const empty = {
    models: [] as ModelHourly[],
    utc_offset_seconds: 0,
    time_zone: null,
    model_elevation_m: null,
    fetched_at,
  }
  if (models.length === 0) return { ...empty, unavailable_models: [] }

  const deadline = Date.now() + FETCH_BUDGET_MS
  const first = await requestDeterministic(location, models, forecastDays, pastDays, range, deadline)
  if (first.kind === 'no-coverage') return { ...empty, unavailable_models: [...models] }

  const parsed = parseDeterministicHourly(first.body.hourly ?? {}, models)

  if (!parsed.ambiguous) {
    markSharedProbability(parsed.models)
    return {
      models: parsed.models,
      unavailable_models: parsed.unavailable,
      // With no hours there is nothing to stamp: the caller counts the models as missing.
      utc_offset_seconds: parsed.models.some((m) => m.hours.length > 0) ? offsetOf(first.body) : 0,
      time_zone: zoneOf(first.body),
      model_elevation_m: elevationOf(first.body),
      fetched_at,
    }
  }

  /**
   * The degraded shape: one model survived and the response cannot say which.
   * Re-ask each model on its own, where a bare column is unambiguous and a 400
   * is a definite "does not reach here". `allSettled` so one model's transport
   * failure does not lose the models that answered — the same rule as
   * `runAlertsCheck`.
   */
  logger.debug(
    { models: models.join(',') },
    '[openMeteo] unsuffixed multi-model response — re-asking per model',
  )

  const settled = await Promise.allSettled(
    models.map(async (model) => ({
      model,
      result: await requestDeterministic(location, [model], forecastDays, pastDays, range, deadline),
    })),
  )

  const out: ModelHourly[] = []
  const unavailable: string[] = []
  let offset = 0
  let time_zone: string | null = null
  let elevation: number | null = null

  for (const entry of settled) {
    if (entry.status === 'rejected') continue
    const { model, result } = entry.value
    if (result.kind === 'no-coverage') {
      unavailable.push(model)
      continue
    }
    const one = parseDeterministicHourly(result.body.hourly ?? {}, [model])
    if (one.models.some((m) => m.hours.length > 0)) {
      try {
        offset = offsetOf(result.body)
      } catch (err) {
        // Its hours cannot be placed, so the model is missing; the others still answer.
        logger.warn({ model, err: describeError(err) }, '[openMeteo] dropped a one-model answer')
        unavailable.push(model)
        continue
      }
      time_zone = zoneOf(result.body)
      elevation = elevationOf(result.body)
      out.push(...one.models)
    }
    unavailable.push(...one.unavailable)
  }

  markSharedProbability(out)
  return {
    models: out,
    unavailable_models: unavailable,
    utc_offset_seconds: offset,
    time_zone,
    model_elevation_m: elevation,
    fetched_at,
  }
}

// ---------------------------------------------------------------------------
// Ensemble, hour by hour
// ---------------------------------------------------------------------------

/** One hour of the pooled ensemble. Percentiles are null when no member reported. */
export type EnsembleHour = {
  valid_at_local: string
  precip_mm_p10: number | null
  precip_mm_p50: number | null
  precip_mm_p90: number | null
  temp_c_p10: number | null
  temp_c_p50: number | null
  temp_c_p90: number | null
  wind_kmh_p10: number | null
  wind_kmh_p50: number | null
  wind_kmh_p90: number | null
  /**
   * The ensemble **mean** hourly accumulation, over the members that reported.
   *
   * Kept alongside the percentiles because it is the only one of the four that
   * adds up: the mean of the members' daily totals is the sum of the hourly
   * means, whereas a sum of hourly medians is not the median of anything.
   * `/rain` totals a step or a day with this and reads the spread from the
   * percentiles.
   */
  precip_mm_mean: number | null
  /**
   * How many members have **measurable** precipitation this hour, i.e. at least
   * `MEASURABLE_PRECIP_MM`.
   *
   * `members_wet / member_count` is a probability computed from the members
   * themselves. It is not `precipitation_probability`, which Probe A measured to
   * be a blended field shared between models and attributable to none of them.
   */
  members_wet: number
  /** Members reporting precipitation at this hour — the count falls as models drop out. */
  member_count: number
  /** The same count split by model, so a reader can say which models still reach this hour. */
  model_member_counts: Record<string, number>
}

export { MEASURABLE_PRECIP_MM }

/**
 * A percentile over the members that actually reported, or null when none did,
 * as past every model's horizon.
 */
function percentileOrNull(values: number[], p: number): number | null {
  if (values.length === 0) return null
  return computePercentile([...values].sort((a, b) => a - b), p)
}

function valuesAtHour(arrays: (number | null)[][], i: number): number[] {
  const out: number[] = []
  for (const vals of arrays) {
    const v = vals[i]
    if (v !== null && v !== undefined) out.push(v)
  }
  return out
}

/**
 * Per-hour percentiles across every ensemble member, pooled over all four models.
 *
 * **Hourly percentiles must never be reused as daily figures.** `temp_c_max`
 * stays the median of each member's own daily extreme (`ensembleMedian`); the
 * p90 of one hour is a different statistic, and confusing the two is how a
 * 143-member median of 99F once reached the screen as 102F.
 */
export function parseEnsembleHourly(hourly: Record<string, unknown>): EnsembleHour[] {
  const times = toStringArray(hourly['time'])
  const allKeys = Object.keys(hourly)

  const byModel = (variable: string): { model: string; arrays: (number | null)[][] }[] =>
    Object.entries(ENSEMBLE_MODEL_SUFFIXES)
      .map(([model, suffix]) => ({
        model,
        arrays: memberArraysFor(hourly, allKeys, variable, suffix),
      }))
      .filter((entry) => entry.arrays.length > 0)

  const precipByModel = byModel('precipitation')
  const precipArrs = precipByModel.flatMap((e) => e.arrays)
  const tempArrs = byModel('temperature_2m').flatMap((e) => e.arrays)
  const windArrs = byModel('windspeed_10m').flatMap((e) => e.arrays)

  const out: EnsembleHour[] = []
  for (let i = 0; i < times.length; i++) {
    const valid_at_local = times[i]
    if (!valid_at_local) continue

    const precip = valuesAtHour(precipArrs, i)
    const temp = valuesAtHour(tempArrs, i)
    const wind = valuesAtHour(windArrs, i)

    const model_member_counts: Record<string, number> = {}
    for (const entry of precipByModel) {
      const n = valuesAtHour(entry.arrays, i).length
      if (n > 0) model_member_counts[entry.model] = n
    }

    out.push({
      valid_at_local,
      precip_mm_p10: percentileOrNull(precip, 10),
      precip_mm_p50: percentileOrNull(precip, 50),
      precip_mm_p90: percentileOrNull(precip, 90),
      temp_c_p10: percentileOrNull(temp, 10),
      temp_c_p50: percentileOrNull(temp, 50),
      temp_c_p90: percentileOrNull(temp, 90),
      wind_kmh_p10: percentileOrNull(wind, 10),
      wind_kmh_p50: percentileOrNull(wind, 50),
      wind_kmh_p90: percentileOrNull(wind, 90),
      // No members left past a model's horizon: a mean of nothing is null, not
      // 0 mm, and 0 wet of 0 members must not become a 0% chance of rain.
      precip_mm_mean: precip.length === 0 ? null : precip.reduce((a, b) => a + b, 0) / precip.length,
      members_wet: precip.filter((v) => v >= MEASURABLE_PRECIP_MM).length,
      member_count: precip.length,
      model_member_counts,
    })
  }
  return out
}

export type EnsembleRun = {
  daily: OpenMeteoResult
  hours: EnsembleHour[]
  fetched_at: Date
}

/**
 * Fetch the ensemble once and keep **both** reductions — the daily figures
 * scoring consumes, and the hourly percentiles the charts draw. `collect-runs`
 * stores both, and the forecast reads the stored days (`getEnsembleDaily`).
 *
 * @throws {Error} when fewer than `MIN_ENSEMBLE_MODELS` answered
 * (`fetchEnsembleBlock`), or the response has no hourly block, no offset or no
 * temperatures.
 */
export async function fetchEnsembleRun(location: ForecastLocation): Promise<EnsembleRun> {
  const fetched_at = new Date()
  const raw = await fetchEnsembleBlock<EnsembleResponse>(
    (models) => buildEnsembleUrl(location, models),
    'hourly',
    'openMeteo',
  )
  if (!raw.hourly || typeof raw.hourly !== 'object') {
    throw new Error('Open-Meteo ensemble carried no hourly block')
  }
  const offset = offsetOf(raw)
  const time_zone = zoneOf(raw)
  const byDay = { ...raw.hourly, time: wallStamps(raw.hourly['time'], offset, time_zone) }
  const daily = parseEnsemble(byDay)
  daily.rewet = parseRewetDays(byDay)
  applyLapseRate(daily.days, location.elevation_m, raw.elevation)
  daily.utc_offset_seconds = offset
  daily.time_zone = time_zone
  // Stored, this run would stand in for the last good one until the next collection.
  if (daily.days.every((d) => d.temp_c_max === null)) {
    throw new Error('Open-Meteo ensemble carried no temperatures')
  }

  return { daily, hours: parseEnsembleHourly(raw.hourly), fetched_at }
}

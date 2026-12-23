import { isCurrentHour } from './asOf.js'
import {
  FALLING_NOW,
  PRECIP_NOUN,
  spanPrecipNoun,
  MEASURABLE_PRECIP_MM,
  SCORE_LIMIT_LABELS,
  SCORE_MODEL_FACTS,
  clock12,
  knownScoreLimits,
  summarizeReadings,
  type ConditionsWindow,
  type HourlyReading,
  type HourlySample,
  type HourlySeries,
  type PrecipKind,
  type StripHours,
  type SunHour,
  type UtcOffset,
  placeClockOf,
  wallHourAt,
} from '@weatherteam6/types'

/**
 * The Today tab's reading of one day (WT6 UI Fix mockup, version K; owner
 * 2026-12-08 "K looks good", 2026-12-09 "push this live").
 *
 * **"Should I go, and when?"** — the day as a few runs of hours, each hour's
 * cell in its own score's colour, one hour read at a time by sliding along the
 * bar (owner, 2026-12-09); Hourly keeps every reading per hour. Every word
 * comes from the readings: a run is named by its hours' own cause
 * (`held_back_by`, the rock), never by a band of the number, and a span of
 * hours given a score is scored by its worst hour (`readings.md`).
 */

const HOUR_MS = 3_600_000

/** One column of the day: the hour that starts at `hour` on the crag's clock. */
export type TodayHour = {
  /** Local clock hour 0–23 the column starts at. */
  hour: number
  /** UTC instant the hour starts at. */
  startMs: number
  /** The reading stamped at the hour's start (`dayStrip`'s rule). Null when there is none. */
  reading: HourlyReading | null
  /** Crag A's score through `summarizeReadings`. Null is no reading, never 0. */
  score: number | null
  /** The ensemble mean puts measurable rain in the hour, read from the stamp at its end. Null is no figure, never "no rain". */
  rain: boolean | null
  /** The ensemble's chance of rain in the hour, from the same end stamp as `rain`. Null is no answer. */
  chance: number | null
  /** Rain, snow or a mix by the models, from the same end stamp. Null is unknown (`precipKindOf`). */
  kind: PrecipKind | null
  /** The weather row at the hour's start, for air and wind. */
  sample: HourlySample | null
  /** The sun over the hour (`SunHour` is stamped at the end of the hour it covers). */
  sun: SunHour | null
}

type Series = Pick<HourlySeries, 'hours' | 'utc_offset_seconds' | 'time_zone'> & {
  readings?: HourlySeries['readings'] | undefined
  sky?: HourlySeries['sky'] | undefined
}

/** The day's columns over `span`, joined on instants, never on position. */
export function todayHours(series: Series, localDate: string, span: StripHours): TodayHour[] {
  const byMs = new Map<number, HourlySample>()
  for (const h of series.hours) {
    const ms = Date.parse(h.valid_at)
    if (Number.isFinite(ms)) byMs.set(ms, h)
  }
  const readingByMs = new Map<number, HourlyReading>()
  for (const r of series.readings?.hours ?? []) {
    const ms = Date.parse(r.valid_at)
    if (Number.isFinite(ms)) readingByMs.set(ms, r)
  }
  const sunByMs = new Map<number, SunHour>()
  for (const s of series.sky?.sun ?? []) {
    const ms = Date.parse(s.valid_at)
    if (Number.isFinite(ms)) sunByMs.set(ms, s)
  }
  const clock = placeClockOf(series)
  const startByHour = new Map<number, number>()
  for (const [ms, h] of byMs) {
    if (h.local_date !== localDate) continue
    const hour = wallHourAt(ms, clock)
    if (hour !== null) startByHour.set(hour, ms)
  }

  const out: TodayHour[] = []
  for (let hour = span.from; hour <= span.to; hour++) {
    const ms = startByHour.get(hour)
    if (ms === undefined) {
      out.push({ hour, startMs: Number.NaN, reading: null, score: null, rain: null, chance: null, kind: null, sample: null, sun: null })
      continue
    }
    const reading = readingByMs.get(ms) ?? null
    const rainMm = byMs.get(ms + HOUR_MS)?.precip_mm_mean ?? null
    const score =
      series.readings === undefined
        ? null
        : summarizeReadings({
            reading,
            window: null,
            utcOffsetSeconds: clock,
            unavailableReason: series.readings.unavailable_reason,
          }).score
    out.push({
      hour,
      startMs: ms,
      reading,
      score,
      rain: rainMm === null ? null : rainMm >= MEASURABLE_PRECIP_MM,
      chance: byMs.get(ms + HOUR_MS)?.precip_chance_pct ?? null,
      kind: byMs.get(ms + HOUR_MS)?.precip_kind ?? null,
      sample: byMs.get(ms) ?? null,
      sun: sunByMs.get(ms + HOUR_MS) ?? null,
    })
  }
  return out
}

/** `9a`: a run's ends, as the strip's axis writes them. */
export const tick = (hour: number): string => clock12(hour, 'tick')

/** A span of columns, first hour to last, as the app writes Good hours (`shortSpan`): `9a–1p`. */
export function spanText(from: number, to: number): string {
  return from === to ? tick(from) : `${tick(from)}–${tick(to)}`
}

export type RunTone = 'score' | 'rain' | 'gap'

/** A run of hours that read alike: one word, one colour, one span. */
export type WindowRun = {
  from: number
  to: number
  label: string
  tone: RunTone
  /** The run's worst score — a span is its worst hour. Null when any hour in it is unread. */
  worst: number | null
}

/**
 * A label for a span of hours: `Rain`, `Snow`, or `Rain or snow` when the
 * models put both in it. One word for the span, so a label beside a slider
 * never changes as the slider moves (`CLAUDE.md`: nothing shifts sideways).
 */
export function spanPrecipLabel(hours: readonly Pick<TodayHour, 'kind'>[]): string {
  const noun = spanPrecipNoun(hours.map((h) => h.kind))
  return noun.charAt(0).toUpperCase() + noun.slice(1)
}

/** An hour's precipitation as a label: `Rain`, `Snow`, `Rain and snow`. Unknown is `Rain`, the word it had before. */
export function precipLabel(kind: PrecipKind | null): string {
  const noun = PRECIP_NOUN[kind ?? 'rain']
  return noun.charAt(0).toUpperCase() + noun.slice(1)
}

/**
 * What one hour is, in a word, from its own reading. Good is the model's own
 * line for good hours (`SCORE_MODEL_FACTS.goodHoursMinScore`, the rule behind
 * the Good hours window); below it, the hour's biggest cost names it.
 */
export function hourWord(h: TodayHour): { label: string; tone: RunTone } {
  // Rain never hides a score (owner, 2026-12-09, on Daily: a trace read a 100 hour as dead).
  // A scored hour keeps its word and colour; its rain is on the lane under it.
  if (h.score === null) return h.rain ? { label: precipLabel(h.kind), tone: 'rain' } : { label: 'No reading', tone: 'gap' }
  if (h.score >= SCORE_MODEL_FACTS.goodHoursMinScore) return { label: 'Good', tone: 'score' }
  const top = knownScoreLimits(h.reading?.held_back_by ?? [])[0]
  if (top === undefined) return { label: 'Held back', tone: 'score' }
  if (top === 'wet_rock') return { label: h.reading?.rock?.level === 'wet' ? 'Wet rock' : 'Drying', tone: 'score' }
  return { label: SCORE_LIMIT_LABELS[top], tone: 'score' }
}

/** The day as runs: neighbouring hours with the same word join. */
export function windowRuns(hours: readonly TodayHour[]): WindowRun[] {
  const out: WindowRun[] = []
  for (const h of hours) {
    const w = hourWord(h)
    const last = out[out.length - 1]
    if (last !== undefined && last.label === w.label && last.tone === w.tone && last.to === h.hour - 1) {
      last.to = h.hour
      last.worst = last.worst === null || h.score === null ? null : Math.min(last.worst, h.score)
      continue
    }
    out.push({ from: h.hour, to: h.hour, label: w.label, tone: w.tone, worst: h.score })
  }
  return out
}

/** How much sun one hour had, from its minutes of bright sunshine. */
export type SunLevel = 'sun' | 'some' | 'little' | 'rain' | 'dark' | 'gap'

/** Minutes of bright sun in an hour that make it sunny, or part sunny. Display only. */
export const SUN_HOUR_MIN = 45
export const SOME_SUN_MIN = 15

export function sunLevel(h: TodayHour): SunLevel {
  if (h.sun === null) return 'gap'
  if (!h.sun.daylight) return 'dark'
  if (h.rain) return 'rain'
  if (h.sun.sun_min === null) return 'gap'
  if (h.sun.sun_min >= SUN_HOUR_MIN) return 'sun'
  if (h.sun.sun_min >= SOME_SUN_MIN) return 'some'
  return 'little'
}

/** `4½ h of sun`, from the day's minutes of bright sun. Null is no answer: the surface writes `Sun —`. */
export function sunHoursText(sunMin: number | null): string | null {
  if (sunMin === null || !Number.isFinite(sunMin)) return null
  const halves = Math.round(sunMin / 30)
  const whole = Math.floor(halves / 2)
  const half = halves % 2 === 1
  if (whole === 0 && !half) return 'Under ½ h of sun'
  return `${whole === 0 ? '' : whole}${half ? '½' : ''} h of sun`
}

export type DayPart = {
  name: string
  from: number
  to: number
  /** The part's worst hour; null when any hour in it is unread. */
  score: number | null
  /** One word under the figure: the worst hour's cause, `good`, or the first rain. */
  note: string
}

const PARTS: readonly (readonly [string, number, number])[] = [
  ['Morning', 7, 9],
  ['Midday', 10, 12],
  ['Afternoon', 13, 16],
  ['Evening', 17, 19],
]

/**
 * The day in four parts, each scored by its worst hour (`readings.md`: a score
 * over a span is its worst hour, and a span with an unread hour has none).
 * Parts are cut to the hours drawn; a part with none of them is left out.
 */
export function dayParts(hours: readonly TodayHour[]): DayPart[] {
  const out: DayPart[] = []
  for (const [name, a, b] of PARTS) {
    const inPart = hours.filter((h) => h.hour >= a && h.hour <= b)
    const first = inPart[0]
    const last = inPart[inPart.length - 1]
    if (first === undefined || last === undefined) continue
    const unread = inPart.some((h) => h.score === null)
    let worst: TodayHour | null = null
    for (const h of inPart) if (h.score !== null && (worst === null || h.score < (worst.score ?? 0))) worst = h
    const score = unread || worst === null ? null : worst.score
    const rainAt = inPart.find((h) => h.rain)
    const note =
      rainAt !== undefined
        ? `${PRECIP_NOUN[rainAt.kind ?? 'rain']} ${tick(rainAt.hour)}`
        : score === null || worst === null
          ? 'no reading'
          : hourWord(worst).label.toLowerCase()
    out.push({ name, from: first.hour, to: last.hour, score, note })
  }
  return out
}

/**
 * Whether rain or snow is falling in the hour now, for the hero's head, and what.
 * The score's own word (`HourlyReading.falling`, 2026-12-23): the forecast's hourly
 * mean once said Raining over an 81 the cap never held, since the score reads the
 * models' six-hour median, radar's live rate already in it. An older API without
 * the field, or a reading held past its hour (its `falling` is another hour's),
 * keeps the earlier rule: the hour's column, or radar's pill.
 */
export function fallingNow(input: {
  reading: HourlyReading | null
  nowMs: number
  column: { rain: boolean | null; kind: PrecipKind | null } | null
  radarRaining: boolean
}): { raining: boolean; kind: PrecipKind | null } {
  const falling = input.reading?.falling
  const kind = input.reading?.precip_kind ?? null
  if (falling === undefined || input.reading === null || !isCurrentHour(input.reading.valid_at, input.nowMs)) {
    return { raining: input.column?.rain === true || input.radarRaining, kind: kind ?? input.column?.kind ?? null }
  }
  return { raining: falling !== null, kind: kind ?? falling }
}

/** The headline beside the score: a few words and one sentence, both from the readings. */
export type Verdict = { head: string; line: string | null }

/**
 * Today's good window, or null once its last hour is over. The server counts only hours not
 * yet over, but a response kept on screen can outlive its last good hour.
 */
export function liveWindow(window: ConditionsWindow | null, nowMs: number): ConditionsWindow | null {
  if (window === null) return null
  const endMs = Date.parse(window.to) + HOUR_MS
  return Number.isFinite(endMs) && endMs <= nowMs ? null : window
}

/**
 * Whether now is inside today's Good hours, and what that means for the day.
 * The window is the server's (`ConditionsWindow`, the hours not yet over), so
 * a window always lies now or later.
 */
export function todayVerdict(input: {
  nowMs: number
  score: number | null
  reading: HourlyReading | null
  window: ConditionsWindow | null
  /** Rain or snow falling in the hour now by the score's own rule (`HourlyReading.falling`). */
  rainingNow: boolean
  /** Radar's pill says Raining. Its word heads, even where the score's hour missed that frame. */
  radarRaining?: boolean
  /** What is falling now by the models, for the head's word: snow is not rain (owner, 2026-12-12). Unknown says Raining. */
  fallingKind?: PrecipKind | null
  /** Every hour left today has a score (`restRead`). False: a missing window may be a missing hour, so "none left" is not said. */
  restRead?: boolean
  utcOffsetSeconds: UtcOffset
}): Verdict {
  const { utcOffsetSeconds } = input
  const window = liveWindow(input.window, input.nowMs)
  const at = (iso: string): string | null => {
    const hour = wallHourAt(Date.parse(iso), utcOffsetSeconds)
    return hour === null ? null : clock12(hour, 'upper')
  }
  const hours = window === null ? null : `${window.hours} ${window.hours === 1 ? 'hour' : 'hours'}`
  const from = window === null ? null : at(window.from)
  const to = window === null ? null : at(window.to)
  const span = from === null || to === null ? null : from === to ? from : `${from} to ${to}`
  const fromMs = window === null ? Number.NaN : Date.parse(window.from)
  const toMs = window === null ? Number.NaN : Date.parse(window.to) + HOUR_MS
  // The hour's own score must agree: a window from one response and a reading from another
  // never headline "Climbable" over a score under the good line.
  const inside =
    Number.isFinite(fromMs) &&
    Number.isFinite(toMs) &&
    input.nowMs >= fromMs &&
    input.nowMs < toMs &&
    input.score !== null &&
    input.score >= SCORE_MODEL_FACTS.goodHoursMinScore

  // An answer held past its hour never headlines now.
  const current = input.reading === null || isCurrentHour(input.reading.valid_at, input.nowMs)

  if (input.score === null) {
    // With no reading now, a missing window may be a missing input: say nothing, never "none left".
    return { head: 'No score now', line: span === null ? null : `Good ${span}, ${hours}.` }
  }
  // Rain is checked before the window (2026-12-12): radar's rain is live and the
  // window is the server's last answer, so "Climbable now" under a Raining pill
  // was the one screen saying both at once.
  if (inside && !input.rainingNow && input.radarRaining !== true && current) return { head: 'Climbable now', line: span === null ? null : `Good ${span}, ${hours}.` }
  const later =
    window === null
      ? input.restRead === false
        ? null
        : 'No good hours left today.'
      : from === null
        ? `Good for ${hours} later today.`
        : input.nowMs >= fromMs
          ? `Good ${span}, ${hours}.`
          : `Good from ${from}, ${hours}.`
  // Radar's pill is newer than the score when a shower starts with the screen open
  // (`/rain-now` refetches, `/conditions` does not): its word heads, never a cause it did not cause.
  if (input.rainingNow || input.radarRaining === true) return { head: FALLING_NOW[input.fallingKind ?? 'rain'], line: later }
  // The score is an earlier hour's: its cause is not said of now, and a day
  // the held answer has no window for is a gap, never "none left".
  if (!current) return { head: 'Earlier score', line: input.window === null ? null : later }
  const top = knownScoreLimits(input.reading?.held_back_by ?? [])[0]
  const cause =
    top === undefined
      ? null
      : top === 'wet_rock'
        ? input.reading?.rock?.level === 'wet'
          ? 'Wet rock'
          : 'Drying'
        : SCORE_LIMIT_LABELS[top]
  return { head: cause === null ? 'Not in good hours' : `${cause} now`, line: later }
}

/**
 * Whether every column from `fromHour` on has a score. "No good hours left" is
 * a claim about all of them, so an unread hour takes it away (audit WEB-10).
 */
export function restRead(hours: readonly TodayHour[], fromHour: number): boolean {
  return hours.every((h) => h.hour < fromHour || h.score !== null)
}

/** The first column at or after `fromHour` whose rock reads dry. Null when none does. */
export function dryFrom(hours: readonly TodayHour[], fromHour: number): number | null {
  for (const h of hours) if (h.hour >= fromHour && h.reading?.rock?.level === 'dry') return h.hour
  return null
}

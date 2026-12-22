import {
  FEEDBACK_CLOCK_SKEW_MS,
  FORECAST_VERDICTS,
  FORECAST_VERDICT_LABEL,
  GRIPS,
  GRIP_LABEL,
  OBSERVED_CONDITIONS,
  OBSERVED_CONDITIONS_LABEL,
  DRYNESS_LABEL,
  SCORE_LABEL,
  feedbackSnapshotFor,
  type Feedback,
  type ForecastVerdict,
  type Grip,
  type ObservedConditions,
} from '@weatherteam6/types'
import { haversineKm } from '../lib/weather/asosGauge.js'
import { ASOS_STATIONS } from '../lib/weather/asosStations.js'
import { GOOD_SCORE, POOR_SCORE } from './tripLead.js'

/**
 * The arithmetic of `compare:checks`: each forecast check beside the Crag A
 * score the app showed for the hour it is about. Pure; `compareChecks.ts` reads
 * the table and prints.
 */

/** A stored check with the place copied onto its row, which outlives the location's deletion. */
export type StoredCheck = Feedback & { lat: number | null; lon: number | null }

/** Why a check is left out. Each is counted on its own, and none is a score of 0. */
export const EXCLUSIONS = ['hour_in_doubt', 'no_reading', 'no_score', 'other_hour'] as const
export type Exclusion = (typeof EXCLUSIONS)[number]

const EXCLUSION_LABEL: Record<Exclusion, string> = {
  hour_in_doubt: 'dated an earlier day at the hour it was entered, so the hour may be wrong (WEB-07)',
  no_reading: 'saved with no app reading',
  no_score: 'reading carries no score',
  other_hour: 'reading is of an hour outside the check',
}

export type ComparedCheck = {
  /** The scored hour: the span's worst (`spanReading`). */
  valid_at: string
  place: string
  tz: string
  score: number
  /** The app's rock word, or null when the reading had none. */
  dryness: string | null
  observed: ObservedConditions
  /** Null on a one-tap check, which asks for none. */
  verdict: ForecastVerdict | null
  /** The one grip every wall that said one agrees on; null when unsaid or split. */
  grip: Grip | null
}

export type CheckComparison = { total: number; compared: ComparedCheck[]; excluded: Record<Exclusion, number> }

/** How long before saving the form may have been opened and still count as "the hour it was entered". */
const FORM_OPEN_MIN = 30
const DAY_MIN = 24 * 60

/** Farthest airport whose time zone may stand for a crag's, km. */
const ZONE_MAX_KM = 150

/**
 * The crag's zone from its nearest airport, else the longitude's solar offset.
 * Not `nearestGauge`: it skips airports whose rain gauge is stuck, Red Wing's
 * among them, and a stuck gauge still keeps the right time.
 */
function zoneOf(check: StoredCheck): string {
  if (check.lat === null || check.lon === null) return 'UTC'
  let nearest = { km: ZONE_MAX_KM, tz: '' }
  for (const [, lat, lon, tz] of ASOS_STATIONS) {
    const km = haversineKm(check.lat, check.lon, lat, lon)
    if (km <= nearest.km) nearest = { km, tz }
  }
  if (nearest.tz !== '') return nearest.tz
  const h = Math.round(check.lon / 15)
  // POSIX sign: Etc/GMT+7 is seven hours behind UTC.
  return h === 0 ? 'UTC' : `Etc/GMT${h < 0 ? '+' : '-'}${Math.abs(h)}`
}

/** Minutes past midnight on `tz`'s clock, which keeps a clock change from hiding a match. */
function clockMinutes(ms: number, tz: string): number {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(ms))
    .split(':')
    .map(Number) as [number, number]
  return h * 60 + m
}

/**
 * Whether a check has the mark WEB-07 left: a start on an earlier day at the
 * clock time the form was open. Until 2026-12-22 moving the day kept the
 * current time, so that start was the form's, not the climber's.
 *
 * It cannot tell that from a climber who really started at that hour, and leaves
 * both out: a lost row costs less than a verdict filed against the wrong hour.
 */
export function hourInDoubt(check: StoredCheck): boolean {
  const saved = Date.parse(check.created_at)
  const tz = zoneOf(check)
  const starts = [check.observed_at, ...check.stops.map((s) => s.started_at)].map((s) => (s === null ? NaN : Date.parse(s)))
  return starts.some((start) => {
    // Not merely across midnight: a check begun at 23:50 and saved at 00:05 is its own hour.
    if (!(saved - start > (DAY_MIN / 2) * 60_000)) return false
    const skew = FEEDBACK_CLOCK_SKEW_MS / 60_000
    const openFor = (clockMinutes(saved, tz) - clockMinutes(start, tz) + skew + DAY_MIN) % DAY_MIN
    return openFor <= FORM_OPEN_MIN + skew
  })
}

/** The snapshot's score, or null when it has none. The value is the text a screen printed. */
function scoreOf(fields: readonly { label: string; value: string }[]): number | null {
  const value = fields.find((f) => f.label === SCORE_LABEL)?.value
  if (value === undefined || !/^\d{1,3}$/.test(value)) return null
  const score = Number(value)
  return score <= 100 ? score : null
}

function compareOne(check: StoredCheck): ComparedCheck | Exclusion {
  if (hourInDoubt(check)) return 'hour_in_doubt'
  const reading = check.app_readings
  if (reading === null || check.observed_at === null || check.observed_conditions === null) return 'no_reading'
  const from = Date.parse(check.observed_at)
  const until = Math.max(from, ...check.stops.map((s) => Date.parse(s.ended_at ?? s.started_at)))
  // The server stores the reading as sent, so the client's own rule is applied again here.
  if (feedbackSnapshotFor(reading, from, until) === null) return 'other_hour'
  const score = scoreOf(reading.fields)
  if (score === null) return 'no_score'
  const grips = [...new Set(check.stops.flatMap((s) => (s.grip === undefined || s.grip === null ? [] : [s.grip])))]
  return {
    valid_at: reading.valid_at,
    place: check.location_name ?? 'Unnamed place',
    tz: zoneOf(check),
    score,
    dryness: reading.fields.find((f) => f.label === DRYNESS_LABEL)?.value ?? null,
    observed: check.observed_conditions,
    verdict: check.verdict,
    grip: grips.length === 1 ? (grips[0] ?? null) : null,
  }
}

/** Every forecast check, compared or counted under the reason it was not. App feedback is ignored. */
export function compareChecks(rows: readonly StoredCheck[]): CheckComparison {
  const checks = rows.filter((r) => r.kind === 'forecast')
  const excluded: Record<Exclusion, number> = { hour_in_doubt: 0, no_reading: 0, no_score: 0, other_hour: 0 }
  const compared: ComparedCheck[] = []
  for (const c of checks) {
    const r = compareOne(c)
    if (typeof r === 'string') excluded[r] += 1
    else compared.push(r)
  }
  compared.sort((a, b) => Date.parse(a.valid_at) - Date.parse(b.valid_at))
  return { total: checks.length, compared, excluded }
}

/** `low`/`median`/`high` are null for an empty group, never 0. */
export type ScoreGroup = {
  n: number
  low: number | null
  median: number | null
  high: number | null
  poor: number
  fair: number
  good: number
}

export function groupScores(scores: readonly number[]): ScoreGroup {
  const s = [...scores].sort((a, b) => a - b)
  const mid = s.length / 2
  const a = s[Math.ceil(mid) - 1]
  const b = s[Math.floor(mid)]
  return {
    n: s.length,
    low: s[0] ?? null,
    median: a === undefined || b === undefined ? null : (a + b) / 2,
    high: s[s.length - 1] ?? null,
    poor: s.filter((x) => x < POOR_SCORE).length,
    fair: s.filter((x) => x >= POOR_SCORE && x < GOOD_SCORE).length,
    good: s.filter((x) => x >= GOOD_SCORE).length,
  }
}

const cell = (v: number | null, width: number) => (v === null ? '—' : String(v)).padStart(width)

function table(title: string, groups: readonly (readonly [string, readonly number[]])[]): string[] {
  return [
    '',
    title,
    `${''.padEnd(12)}    n  low  median  high  <${POOR_SCORE}  ${POOR_SCORE}-${GOOD_SCORE - 1}  ≥${GOOD_SCORE}`,
    ...groups.map(([name, scores]) => {
      const g = groupScores(scores)
      return `${name.padEnd(12)} ${cell(g.n, 4)} ${cell(g.low, 4)} ${cell(g.median, 7)} ${cell(g.high, 5)} ${cell(g.poor, 4)} ${cell(g.fair, 6)} ${cell(g.good, 4)}`
    }),
  ]
}

/** The printed report, the sample size first. */
export function reportLines({ total, compared, excluded }: CheckComparison): string[] {
  const lines = [`${compared.length} of ${total} forecast checks have a score for their hour.`]
  for (const e of EXCLUSIONS) if (excluded[e] > 0) lines.push(`  ${excluded[e]} left out: ${EXCLUSION_LABEL[e]}`)
  if (compared.length === 0) return [...lines, 'Nothing to compare yet.']

  const scoresWhere = (keep: (c: ComparedCheck) => boolean) => compared.filter(keep).map((c) => c.score)
  lines.push(
    ...table('Score by what the climber saw', OBSERVED_CONDITIONS.map((o) => [OBSERVED_CONDITIONS_LABEL[o], scoresWhere((c) => c.observed === o)] as const)),
    ...table('Score by whether the climber said the app matched', [
      ...FORECAST_VERDICTS.map((v) => [FORECAST_VERDICT_LABEL[v], scoresWhere((c) => c.verdict === v)] as const),
      ['Not asked', scoresWhere((c) => c.verdict === null)] as const,
    ]),
    ...table('Score by grip', [
      ...GRIPS.map((g) => [GRIP_LABEL[g], scoresWhere((c) => c.grip === g)] as const),
      ['Unsaid/split', scoresWhere((c) => c.grip === null)] as const,
    ]),
    '',
    'Each check (the scored hour, on the crag’s clock)',
  )
  for (const c of compared) {
    const when = new Date(c.valid_at).toLocaleString('en-US', { timeZone: c.tz, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric' })
    const said = [
      `app: ${c.dryness === null ? '' : `${c.dryness}, `}${c.score}`,
      `saw: ${OBSERVED_CONDITIONS_LABEL[c.observed]}`,
      ...(c.grip === null ? [] : [`grip: ${GRIP_LABEL[c.grip]}`]),
      ...(c.verdict === null ? [] : [FORECAST_VERDICT_LABEL[c.verdict]]),
    ]
    lines.push(`  ${when}  ${c.place}  ${said.join(' · ')}`)
  }
  return lines
}

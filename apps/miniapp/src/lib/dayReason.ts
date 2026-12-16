import {
  CLIMB_HOURS_DEFAULT,
  SCORE_MODEL_FACTS,
  knownScoreLimits,
  type ClimbHours,
  type ReadingsDay,
  type ScoreLimit,
  type StripMark,
} from '@weatherteam6/types'

/**
 * Why a day scores low, in one to three words, for the Daily row's stats line
 * (owner, 2026-12-15: "if the score is below 60 for the day … a 1 or 2 or 3
 * word statement like cold or evening rain").
 *
 * **The model's own verdict, never a client guess.** A day's score is its
 * representative hour's (`ReadingsDay.best`, server-chosen), and that hour's
 * `held_back_by` names what is costing points, most limiting first. The words
 * are those causes; nothing here weighs the weather itself. A day with no
 * score, no representative hour, or an API that sends no causes says nothing
 * (withhold, never inflate).
 *
 * Rain is named, with its part of the day, only when the cause is the rock
 * and measurable rain (`StripMark.precip`) falls inside the reader's climbing
 * hours no later than the drying clock's lead past the day's hour — rain that
 * could be what wet it. Near-freezing precipitation is not called rain
 * (`NEAR_FREEZING_C`: it may be snow or a mix), and rain before the climbing
 * hours leaves the rock's own word, `Wet rock` or `Rock drying`.
 */
export const LOW_DAY_SCORE = SCORE_MODEL_FACTS.goodHoursMinScore

const WORD: Record<Exclude<ScoreLimit, 'wet_rock'>, string> = {
  snow: 'Snow on ground',
  heat: 'Hot',
  humidity: 'Humid',
  cold: 'Cold',
}

/** The day's hour on the location's clock, 0-23, or null. */
function localHourOf(validAt: string, utcOffsetSeconds: number): number | null {
  const t = Date.parse(validAt)
  if (!Number.isFinite(t) || !Number.isFinite(utcOffsetSeconds)) return null
  return new Date(t + utcOffsetSeconds * 1000).getUTCHours()
}

/** `Morning`, `Afternoon`, `Evening`, or null when the hours span more than one. */
function partOfDay(hours: readonly number[]): string | null {
  if (hours.every((h) => h < 12)) return 'Morning'
  if (hours.every((h) => h >= 16)) return 'Evening'
  if (hours.every((h) => h >= 12)) return 'Afternoon'
  return null
}

function rockWords(day: ReadingsDay, marks: readonly StripMark[], climb: ClimbHours, utcOffsetSeconds: number): string {
  const best = day.best
  const bestHour = best === null ? null : localHourOf(best.valid_at, utcOffsetSeconds)
  const rockWord = best?.rock?.level === 'wet' ? 'Wet rock' : 'Rock drying'
  if (bestHour === null) return rockWord
  // A mark's rain is stamped at its hour's end (h + 1); the drying clock counts rain due
  // `rainLeadHours` ahead of the scored hour, so rain ending by then can be the cause.
  const rainHours = marks
    .filter((m) => m.hour >= climb.first && m.hour <= climb.last && m.hour + 1 <= bestHour + SCORE_MODEL_FACTS.rainLeadHours)
    .filter((m) => (m.kind === 'score' || m.kind === 'gap') && m.precip !== undefined && m.precip.cold === false)
    .map((m) => m.hour)
  if (rainHours.length === 0) return rockWord
  const part = partOfDay(rainHours)
  return part === null ? 'Rain' : `${part} rain`
}

function words(limit: ScoreLimit, day: ReadingsDay, marks: readonly StripMark[], climb: ClimbHours, utcOffsetSeconds: number): string {
  return limit === 'wet_rock' ? rockWords(day, marks, climb, utcOffsetSeconds) : WORD[limit]
}

const wordCount = (s: string) => s.split(' ').length

export function dayLowReason(input: {
  score: number | null
  day: ReadingsDay | null
  /** The day's strip, `dayStrip(…, 'overlay')`, for when rain falls. */
  marks: readonly StripMark[]
  climbHours?: ClimbHours | undefined
  utcOffsetSeconds: number
}): string | null {
  const { score, day, marks, utcOffsetSeconds } = input
  const climb = input.climbHours ?? CLIMB_HOURS_DEFAULT
  if (score === null || score >= LOW_DAY_SCORE || day === null || day.best === null) return null
  // Absent (an older API) or null (unscored) says nothing; so does an empty list.
  const limits = knownScoreLimits(day.best.held_back_by ?? [])
  const [first, second] = limits
  if (first === undefined) return null
  const lead = words(first, day, marks, climb, utcOffsetSeconds)
  if (second === undefined) return lead
  const next = words(second, day, marks, climb, utcOffsetSeconds).toLowerCase()
  // One to three words (owner): a second cause only when it still fits.
  return wordCount(lead) + wordCount(next) <= 3 ? `${lead}, ${next}` : lead
}

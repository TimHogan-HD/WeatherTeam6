import {
  CLIMB_HOURS_DEFAULT,
  SCORE_MODEL_FACTS,
  knownScoreLimits,
  type ClimbHours,
  type HourlySample,
  type ReadingsDay,
  type ScoreLimit,
  type StripMark,
} from '@weatherteam6/types'

/**
 * Why a day scores low, in one to three words and the colour of its cause, for the Daily row's stats line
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
 * could be what wet it. Snow is not called rain (owner, 2026-12-12): an hour
 * whose `precip_kind` is snow or a mix, or that is near freezing
 * (`NEAR_FREEZING_C`), leaves the rock's word, and so does rain before the climbing
 * hours leaves the rock's own word, `Wet rock` or `Rock drying`.
 */
export const LOW_DAY_SCORE = SCORE_MODEL_FACTS.goodHoursMinScore

/** What the words are about, for their colour on screen (owner, 2026-12-16: "colors should match the reason"). */
export type DayReasonTone = 'rain' | 'wet' | 'drying' | 'snow' | 'heat' | 'humid' | 'cold'

export type DayReason = { words: string; tone: DayReasonTone }

const WORD: Record<Exclude<ScoreLimit, 'wet_rock'>, DayReason> = {
  raining: { words: 'Raining', tone: 'rain' },
  snowing: { words: 'Snowing', tone: 'snow' },
  snow: { words: 'Snow on ground', tone: 'snow' },
  heat: { words: 'Hot', tone: 'heat' },
  humidity: { words: 'Humid', tone: 'humid' },
  cold: { words: 'Cold', tone: 'cold' },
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

type Ctx = { day: ReadingsDay; marks: readonly StripMark[]; hours: readonly HourlySample[]; climb: ClimbHours; utcOffsetSeconds: number }

/** Snow or a mix in the hour starting at local `hour`, by the stamp at its end (`weather.md`). Unknown reads as rain. */
function frozenAt(ctx: Ctx, hour: number): boolean {
  const end = ctx.hours.find((h) => h.local_date === ctx.day.local_date && localHourOf(h.valid_at, ctx.utcOffsetSeconds) === hour + 1)
  return end?.precip_kind === 'snow' || end?.precip_kind === 'mix'
}

function rockWords(ctx: Ctx): DayReason {
  const { day, marks, climb, utcOffsetSeconds } = ctx
  const best = day.best
  const bestHour = best === null ? null : localHourOf(best.valid_at, utcOffsetSeconds)
  const rockWord: DayReason = best?.rock?.level === 'wet' ? { words: 'Wet rock', tone: 'wet' } : { words: 'Rock drying', tone: 'drying' }
  if (bestHour === null) return rockWord
  // A mark's rain is stamped at its hour's end (h + 1); the drying clock counts rain due
  // `rainLeadHours` ahead of the scored hour, so rain ending by then can be the cause.
  const rainHours = marks
    .filter((m) => m.hour >= climb.first && m.hour <= climb.last && m.hour + 1 <= bestHour + SCORE_MODEL_FACTS.rainLeadHours)
    .filter((m) => (m.kind === 'score' || m.kind === 'gap') && m.precip !== undefined && m.precip.cold === false && !frozenAt(ctx, m.hour))
    .map((m) => m.hour)
  if (rainHours.length === 0) return rockWord
  const part = partOfDay(rainHours)
  return { words: part === null ? 'Rain' : `${part} rain`, tone: 'rain' }
}

export function dayLowReason(input: {
  score: number | null
  day: ReadingsDay | null
  /** The day's strip, `dayStrip(…, 'overlay')`, for when rain falls. */
  marks: readonly StripMark[]
  /** The hourly run's hours, for whether a wet hour's precipitation is snow (`precip_kind`). */
  hours: readonly HourlySample[]
  climbHours?: ClimbHours | undefined
  utcOffsetSeconds: number
}): DayReason | null {
  const { score, day, marks, hours, utcOffsetSeconds } = input
  const climb = input.climbHours ?? CLIMB_HOURS_DEFAULT
  if (score === null || score >= LOW_DAY_SCORE || day === null || day.best === null) return null
  const ctx: Ctx = { day, marks, hours, climb, utcOffsetSeconds }
  // Absent (an older API) or null (unscored) says nothing; so does an empty list.
  const limits = knownScoreLimits(day.best.held_back_by ?? [])
  const first = limits[0]
  if (first === undefined) return null
  // The most limiting cause alone, so the stats line never wraps (owner, 2026-12-16).
  return first === 'wet_rock' ? rockWords(ctx) : WORD[first]
}

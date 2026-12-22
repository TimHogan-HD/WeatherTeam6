import { hour12, meridiem } from './clock.js'
import { wallTimeAt, type UtcOffset } from './placeClock.js'
import { SCORE_MODEL_FACTS } from './readingsCopy.js'
import { FALLING_NOW, type PrecipKind } from './precipKind.js'

/**
 * What radar says is falling at a place now (#313, owner 2026-10-26): the list
 * card's pill and the Overview hero's. Words come from the standard rate bands;
 * the 0.02 in/hr line that zeroes the score decides "Drizzle" from "Raining".
 * No rate, or nothing falling, says nothing — a missing frame is never "dry".
 */

const MM_PER_IN = 25.4

/** A radar frame older than this is not "now": the API withholds it, and so does a screen left open. */
export const RAIN_NOW_MAX_AGE_MS = 15 * 60_000

/** Whether a frame is still "now". An unreadable time is not. */
export function rainNowIsCurrent(validAt: string, nowMs: number): boolean {
  const t = Date.parse(validAt)
  return Number.isFinite(t) && nowMs - t <= RAIN_NOW_MAX_AGE_MS
}

/** Upper edge of each intensity band, in inches an hour, inclusive. */
export const RAIN_RATE_BANDS_IN_PER_HOUR = { light: 0.1, moderate: 0.3 } as const

export type RainNowKind = 'Drizzle' | 'Light' | 'Moderate' | 'Heavy'

export function rainNowKind(rateMmH: number | null): RainNowKind | null {
  if (rateMmH === null || !Number.isFinite(rateMmH) || rateMmH <= 0) return null
  const inH = rateMmH / MM_PER_IN
  if (inH < SCORE_MODEL_FACTS.fallingRainInPerHour) return 'Drizzle'
  if (inH <= RAIN_RATE_BANDS_IN_PER_HOUR.light) return 'Light'
  if (inH <= RAIN_RATE_BANDS_IN_PER_HOUR.moderate) return 'Moderate'
  return 'Heavy'
}

/** `0.11 in/hr`; under a hundredth reads `under 0.01 in/hr`, never `0.00`. */
export function formatRainRate(rateMmH: number): string {
  const inH = rateMmH / MM_PER_IN
  return inH < 0.005 ? 'under 0.01 in/hr' : `${inH.toFixed(2)} in/hr`
}

/** The frame's time at the place: `4:18pm`. */
export function formatRadarTime(validAt: string, utcOffsetSeconds: UtcOffset): string | null {
  const local = wallTimeAt(Date.parse(validAt), utcOffsetSeconds)
  if (local === null) return null
  const h24 = local.getUTCHours()
  return `${hour12(h24)}:${String(local.getUTCMinutes()).padStart(2, '0')}${meridiem(h24, 'compact')}`
}

export type RainNowInput = {
  rateMmH: number | null
  validAt: string
  /** The place's offset; null leaves the radar time off rather than guessing a zone. */
  utcOffsetSeconds: UtcOffset | null
  /**
   * What is falling, by the models' medians for the hour (`HourlyReading.precip_kind`):
   * radar's rate carries no type. Absent or null says rain, as the pill always did.
   */
  precipKind?: PrecipKind | null
}

function radarPart(input: RainNowInput): string | null {
  const at = input.utcOffsetSeconds === null ? null : formatRadarTime(input.validAt, input.utcOffsetSeconds)
  return at === null ? null : `radar ${at}`
}

/** Under the falling-rain line: `Drizzle`, `Light snow`, `Light rain and snow`. */
const LIGHT: Record<PrecipKind, string> = { rain: 'Drizzle', snow: 'Light snow', mix: 'Light rain and snow' }
/** The list card's word: `Raining`, `Snowing`, `Rain and snow`. */
const FALLING: Record<PrecipKind, string> = { rain: 'Raining', snow: 'Snowing', mix: 'Rain and snow' }

/**
 * The list card's pill: `Raining · moderate · radar 4:18pm`, `Drizzle · radar 4:18pm`,
 * `Snowing · light · radar 4:18pm` when the models call the hour snow (owner, 2026-12-12).
 */
export function rainNowCardText(input: RainNowInput): string | null {
  const kind = rainNowKind(input.rateMmH)
  if (kind === null) return null
  const what = input.precipKind ?? 'rain'
  const head = kind === 'Drizzle' ? LIGHT[what] : `${FALLING[what]} · ${kind.toLowerCase()}`
  return [head, radarPart(input)].filter((s) => s !== null).join(' · ')
}

/**
 * The hero's pill: `Raining now · moderate, 0.11 in/hr · radar 4:18pm`, `Drizzle now · under 0.01 in/hr · …`.
 * Snow or a mix says so, and its rate is water: radar measures the melted amount.
 */
export function rainNowHeroText(input: RainNowInput): string | null {
  const kind = rainNowKind(input.rateMmH)
  if (kind === null || input.rateMmH === null) return null
  const what = input.precipKind ?? 'rain'
  const rate = what === 'rain' ? formatRainRate(input.rateMmH) : `${formatRainRate(input.rateMmH)} of water`
  const head = kind === 'Drizzle' ? `${LIGHT[what]} now · ${rate}` : `${FALLING_NOW[what]} · ${kind.toLowerCase()}, ${rate}`
  return [head, radarPart(input)].filter((s) => s !== null).join(' · ')
}

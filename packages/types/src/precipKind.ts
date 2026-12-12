import { MEASURABLE_PRECIP_MM } from './recentPrecip.js'

/** Rain, snow, or both in the same hour, event or day. */
export type PrecipKind = 'rain' | 'snow' | 'mix'

/**
 * **An hour is snow or a mix when the models' snow is a share of their precipitation**
 * (owner, 2026-12-12: "snow isn't rain. It's precipitation, but it's snow"). The four
 * global models' medians, `rain_median_mm` (everything, snow as water) and
 * `snow_median_mm`, stored on every thermal hour since 2026-12-09.
 *
 * At most `RAIN_MAX_SNOW_SHARE` of snow is rain, at least `SNOW_MIN_SHARE` is snow, and
 * between is a mix. A judgement call: a median of each is not one model's split, so a
 * small share either way is read as noise rather than a mix.
 *
 * **Null is unknown, never rain**: no median, or under `MEASURABLE_PRECIP_MM`, where
 * the share of a trace says nothing.
 */
export function precipKindOf(totalMm: number | null | undefined, snowMm: number | null | undefined): PrecipKind | null {
  if (totalMm == null || snowMm == null || !Number.isFinite(totalMm) || !Number.isFinite(snowMm)) return null
  if (totalMm < MEASURABLE_PRECIP_MM) return null
  const share = Math.min(1, Math.max(0, snowMm / totalMm))
  if (share <= RAIN_MAX_SNOW_SHARE) return 'rain'
  if (share >= SNOW_MIN_SHARE) return 'snow'
  return 'mix'
}

export const RAIN_MAX_SNOW_SHARE = 0.2
export const SNOW_MIN_SHARE = 0.8

/** The kind of a set of hours: `mix` when they differ, null when none is known. Unknown hours are left out. */
export function combinePrecipKinds(kinds: readonly (PrecipKind | null | undefined)[]): PrecipKind | null {
  const seen = new Set<PrecipKind>()
  for (const k of kinds) if (k != null) seen.add(k)
  if (seen.size === 0) return null
  if (seen.size === 1) return [...seen][0]!
  return 'mix'
}

/** The noun a label uses: `rain`, `snow`, `rain and snow`. Unknown reads as rain, the word every surface used before. */
export const PRECIP_NOUN: Record<PrecipKind, string> = { rain: 'rain', snow: 'snow', mix: 'rain and snow' }

/** Falling now: `Raining now`, `Snowing now`, `Rain and snow now`. */
export const FALLING_NOW: Record<PrecipKind, string> = { rain: 'Raining now', snow: 'Snowing now', mix: 'Rain and snow now' }

/** A noun for a span that may hold any kind: `rain` when every known hour is rain or none is known, otherwise `rain or snow`. */
export function spanPrecipNoun(kinds: readonly (PrecipKind | null | undefined)[]): string {
  const k = combinePrecipKinds(kinds)
  return k === null || k === 'rain' ? 'rain' : k === 'snow' ? 'snow' : 'rain or snow'
}

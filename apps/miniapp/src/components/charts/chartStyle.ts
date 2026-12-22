import { colors, colorsV2, scoreScale } from '@weatherteam6/design/tokens'
import { SCORE_BANDS } from '@weatherteam6/types'
import { withOpacity } from '../../theme/tokens.css.js'

/**
 * The chart module's colours and geometry, in one place.
 *
 * **Every colour derives from a token** — the same rule the rest of the app
 * follows, applied to marks. Two of the palette's groups are used for what they
 * were defined for: `radar*` is the precipitation intensity ramp, and `sun` is
 * the warm non-status hue.
 *
 * **`good`, `fair` and `poor` are deliberately not used for a data mark.** They
 * are the conditions ladder's status colours and they appear beside a score
 * with a word attached; painting a temperature line amber would say "fair
 * conditions" to anyone who has read the rest of the app.
 *
 * The geometry below is **not** design tokens and is not pretending to be. A
 * viewBox size, a stroke width and a bar gap describe marks, not layout, and
 * `packages/design` defines none of them. They live here so there is still
 * exactly one place to change them.
 */

// ─────────────────────────────────────────────
// GEOMETRY
// ─────────────────────────────────────────────

export const TEMP_VIEW_H = 132

/**
 * Stroke widths are in **CSS pixels, not user units** — every stroked element
 * carries `vectorEffect: non-scaling-stroke`, so a 2px line stays 2px on a wide
 * phone instead of growing with the viewBox.
 */
export const LINE_W = 2

// ─────────────────────────────────────────────
// COLOURS
// ─────────────────────────────────────────────

export const chartColors = {
  /** The temperature line. Warm, and not a status colour. */
  temperature: colors.sun,
  /** A mark whose value could not be read — a visible absence, not a colour. */
  noData: withOpacity(colors.txt1, 0.18),
} as const

/**
 * The crag charts' marks, from the hybrid mockup (owner, 2026-10-19).
 *
 * Air is coloured by each hour's score where there is one (`scoreRampColor`);
 * `air` is its neutral ink for a city, and for hours without a score.
 */
export const chartColorsV2 = {
  air: colorsV2.airNeutral,
  dewPoint: colorsV2.rainMark,
  rain: colorsV2.rainLine,
  humidity: colorsV2.humidity,
  grid: 'rgba(255,255,255,0.06)',
  /**
   * The Sun card's cloud cover, behind the sun bars: faded so the sun reads
   * first, brighter at the read hour. Context, not the figure: the readout
   * prints the exact %. Contrast on `card` is measured in `chartStyle.test.ts`.
   */
  sunCloud: withOpacity(colorsV2.txt1, 0.13),
  sunCloudRead: withOpacity(colorsV2.txt1, 0.26),
} as const

/** Corner radius on a bar — the rounded data-end the dataviz guidance asks for. */
export const BAR_RADIUS = 3.5

/**
 * The shortest a bar may be drawn.
 *
 * A zero-height rect paints nothing, so a measured 0% chance of rain would look
 * identical to an hour the models never reached. A stub says "measured, and it
 * is nothing" — a different statement from silence.
 */
export const BAR_MIN_H = 1.5

/** The ensemble whisker over a bar, in CSS pixels like the other strokes. */
export const WHISKER_W = 1.4

// ─────────────────────────────────────────────
// SCORE RAMP
// ─────────────────────────────────────────────

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/** `#rrggbb` to its three channels. The scale is authored as hex, like `scoreScale`. */
function channels(hex: string): [number, number, number] {
  const v = Number.parseInt(hex.slice(1), 16)
  return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]
}

function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = channels(a)
  const [r2, g2, b2] = channels(b)
  return `rgb(${Math.round(lerp(r1, r2, t))},${Math.round(lerp(g1, g2, t))},${Math.round(lerp(b1, b2, t))})`
}

/**
 * The colour at `v` on a ramp of ascending stops, clamped at both ends and
 * interpolated between. The one implementation behind every continuous ramp.
 */
function rampAt(stops: readonly { at: number; color: string }[], v: number): string {
  const first = stops[0]
  const last = stops[stops.length - 1]
  if (first === undefined || last === undefined || !Number.isFinite(v)) return chartColors.noData
  if (v <= first.at) return mix(first.color, first.color, 0)
  if (v >= last.at) return mix(last.color, last.color, 0)
  for (let i = 0; i < stops.length - 1; i += 1) {
    const a = stops[i]
    const b = stops[i + 1]
    if (a === undefined || b === undefined) continue
    if (v <= b.at) return mix(a.color, b.color, (v - a.at) / (b.at - a.at))
  }
  return mix(last.color, last.color, 0)
}

/**
 * A score on the continuous `scoreScale`, for a mark that draws the score
 * itself. `scoreColor` below stays the stepped ladder the pills and tints use.
 */
export function scoreRampColor(score: number): string {
  return rampAt(
    scoreScale.map((s) => ({ at: s.score, color: s.color })),
    score,
  )
}

/**
 * The conditions ladder's colour for a score.
 *
 * **Driven by `SCORE_BANDS`**, which is now the only thing that constant does:
 * the words it used to share with `stateLabel` are gone, because a phrase
 * derived from the number could only ever be as right as the number. Four rungs
 * onto three colours — the top two share lime, because the palette has three
 * status hues and those two rungs agree about the only thing a colour can say.
 * The words on a surface are the v2 readings and come from `readingsCopy.ts`.
 *
 * This is the one place in the chart module that reaches for `good`/`fair`/
 * `poor` — the ladder is what they are *for*, and it is never a data mark.
 */
export function scoreColor(score: number): string {
  if (score >= SCORE_BANDS.mostlyDry) return colors.good
  if (score >= SCORE_BANDS.mixed) return colors.fair
  return colors.poor
}

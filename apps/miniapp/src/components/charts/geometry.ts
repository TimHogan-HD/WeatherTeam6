/**
 * Pure geometry for the hourly charts — no React, no DOM, no tokens.
 *
 * Everything that decides *where a mark lands* lives here so it can be tested
 * directly. A wrong coordinate is invisible on screen in the worst way: an
 * `M NaN,NaN` path renders nothing at all and throws nothing, so a chart that
 * silently stops drawing looks exactly like a location with no data.
 */

export type Extent = { min: number; max: number }

export type Point = { x: number; y: number }

export type Scale = (value: number) => number

/**
 * The smallest and largest finite value, or `null` when there is not one.
 *
 * **Non-finite values are skipped, not just nulls.** A single `NaN` in the
 * input would otherwise poison `min` and `max`, and every scale built from them
 * would return `NaN` for every point — one bad sample erasing the whole chart.
 */
export function extent(values: readonly (number | null)[]): Extent | null {
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  let seen = false

  for (const value of values) {
    if (value === null || !Number.isFinite(value)) continue
    seen = true
    if (value < min) min = value
    if (value > max) max = value
  }

  return seen ? { min, max } : null
}

/**
 * Pads a domain so marks do not sit on the frame, and gives a flat series a
 * span of its own.
 *
 * A series whose values are all equal has `min === max`, which divides by zero
 * in `linearScale`. That is handled there as well; `minSpan` is what stops a
 * flat line being drawn along the very top of the box, where it reads as a
 * maximum rather than as "this value did not change".
 */
export function padExtent(e: Extent, fraction: number, minSpan: number): Extent {
  const span = e.max - e.min
  const pad = span === 0 ? minSpan / 2 : span * fraction
  return { min: e.min - pad, max: e.max + pad }
}

/**
 * Maps a domain onto a range. `rangeStart` may be greater than `rangeEnd` —
 * that is how a y-axis is inverted, since SVG's y grows downwards.
 *
 * A zero-width domain returns the middle of the range for every input rather
 * than `NaN`: a flat series must draw a flat line, not disappear.
 */
export function linearScale(domain: Extent, rangeStart: number, rangeEnd: number): Scale {
  const span = domain.max - domain.min
  if (span === 0) {
    const middle = (rangeStart + rangeEnd) / 2
    return () => middle
  }
  return (value) => rangeStart + ((value - domain.min) / span) * (rangeEnd - rangeStart)
}

/** Coordinates are rounded for the DOM's sake; 168 hours of full precision is noise. */
function round(n: number): number {
  return Math.round(n * 100) / 100
}

/**
 * An open path through the points, or `''` for fewer than two.
 *
 * **A one-point run draws nothing** — `M x,y` with no line command paints no
 * pixels, whatever the stroke. Callers render those as a dot instead; returning
 * `''` here is what makes that case visible to them rather than silently blank.
 */
export function linePath(points: readonly Point[]): string {
  if (points.length < 2) return ''
  return points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${round(p.x)},${round(p.y)}`)
    .join(' ')
}

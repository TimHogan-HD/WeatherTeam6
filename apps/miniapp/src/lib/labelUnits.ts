import { TEXT_EDGE } from '../theme/styles.js'

/** The width of the box the liquid charts are drawn in, scaled to the card (`LIQUID_W`). */
export const CHART_UNITS = 390
/** No text on screen is smaller (#644). */
export const TEXT_FLOOR_PX = 12

/**
 * A chart label's size in the drawing's own units. The drawing shrinks with the
 * card, so one size drew at 13 px on a 480 px phone and under 9 px on a 320 px
 * one. This is the size asked for, or the one that draws at 12 px where that
 * is larger, for a chart as wide as a section's text; a wider chart's labels
 * draw larger still. `viewUnits` is the viewBox's width, for a chart not drawn
 * in the shared box.
 */
export function labelUnits(units: number, screenPx: number, viewUnits: number = CHART_UNITS): number {
  const chartPx = screenPx - 2 * TEXT_EDGE
  if (!(chartPx > 0)) return units
  return Math.max(units, Math.ceil(((TEXT_FLOOR_PX * viewUnits) / chartPx) * 10) / 10)
}

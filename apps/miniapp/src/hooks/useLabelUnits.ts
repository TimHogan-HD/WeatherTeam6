import { useSyncExternalStore } from 'react'
import { CHART_UNITS, labelUnits } from '../lib/labelUnits.js'

const width = () => document.documentElement.clientWidth
/** The owner's phone, where every label already clears the floor. */
const ASSUMED = () => 480

/**
 * A chart label's size on this screen: give it the size drawn on the design's
 * width and it grows on a narrower phone until it draws at the 12 px floor
 * (`lib/labelUnits.ts`). `viewUnits` is the chart's viewBox width.
 */
export function useLabelUnits(viewUnits: number = CHART_UNITS): (units: number) => number {
  const px = useSyncExternalStore(
    (onChange) => {
      window.addEventListener('resize', onChange)
      return () => window.removeEventListener('resize', onChange)
    },
    width,
    ASSUMED,
  )
  return (units) => labelUnits(units, px, viewUnits)
}

import { describe, expect, it } from 'vitest'
import { MAX_HOURS, MIN_HOURS, type RockType } from '@weatherteam6/types'
import { cometLabels } from './DryingComet.js'

/** Widths of the words at the label's size (12 px), rounded up. */
const RAIN_STOPPED = 72
const EARLIEST = 72
const DRY_BY = 40
const QUICK_HALF = 36

/** The line's width on a 320, 390 and 480 px phone. */
const LINES = [284, 354, 444]

describe('cometLabels', () => {
  for (const rock of Object.keys(MIN_HOURS) as RockType[]) {
    it(`${rock}: no label is printed over another`, () => {
      const l = cometLabels(MIN_HOURS[rock], MAX_HOURS[rock])
      for (const width of LINES) {
        const quick = Math.max(QUICK_HALF, l.quick * width)
        expect(quick - EARLIEST / 2).toBeGreaterThanOrEqual(0)
        if (!l.startBelow) expect(quick - EARLIEST / 2).toBeGreaterThan(RAIN_STOPPED)
        expect(l.slow * width - DRY_BY).toBeGreaterThan(quick + EARLIEST / 2)
      }
    })
  }

  it('keeps the start on the line where there is room, and drops it where there is not', () => {
    expect(cometLabels(24, 48).startBelow).toBe(false)
    expect(cometLabels(1, 6).startBelow).toBe(true)
  })
})

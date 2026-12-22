import { describe, expect, it } from 'vitest'
import { TEXT_EDGE } from '../theme/styles.js'
import { CHART_UNITS, labelUnits } from './labelUnits.js'

const drawnPx = (units: number, screen: number) => (units * (screen - 2 * TEXT_EDGE)) / CHART_UNITS

describe('labelUnits', () => {
  it('leaves the 480 px phone as it was drawn', () => {
    expect(labelUnits(11, 480)).toBe(11)
    expect(labelUnits(13, 480)).toBe(13)
  })
  it('never draws a label under 12 px, whatever the screen', () => {
    for (const screen of [320, 344, 360, 375, 390, 393, 412, 430, 480, 600]) {
      for (const units of [11, 12, 13]) expect(drawnPx(labelUnits(units, screen), screen)).toBeGreaterThanOrEqual(12)
    }
  })
  it('holds the floor in a wider box, as the trip and gauge charts use', () => {
    for (const box of [420, 440]) {
      for (const screen of [320, 360, 390, 430, 480]) {
        expect((labelUnits(12, screen, box) * (screen - 2 * TEXT_EDGE)) / box).toBeGreaterThanOrEqual(12)
      }
    }
  })
  it('keeps the size asked for when the width is not known yet', () => {
    expect(labelUnits(11, 0)).toBe(11)
  })
})

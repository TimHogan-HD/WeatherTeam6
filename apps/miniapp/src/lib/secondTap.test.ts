import { describe, expect, it } from 'vitest'
import { ARMED_FOR_MS, SAME_GESTURE_MS, secondTapOutcome } from './secondTap.js'

const AT = 1_800_000_000_000

describe('secondTapOutcome', () => {
  it('arms on a first tap', () => {
    expect(secondTapOutcome(null, AT)).toBe('arm')
  })

  it('never takes the second half of a double tap as a confirmation', () => {
    expect(secondTapOutcome(AT, AT)).toBe('ignore')
    expect(secondTapOutcome(AT, AT + 100)).toBe('ignore')
    expect(secondTapOutcome(AT, AT + SAME_GESTURE_MS - 1)).toBe('ignore')
  })

  it('confirms on a separate tap while armed', () => {
    expect(secondTapOutcome(AT, AT + SAME_GESTURE_MS)).toBe('confirm')
    expect(secondTapOutcome(AT, AT + ARMED_FOR_MS - 1)).toBe('confirm')
  })

  // The timer that disarms does not run while a phone sleeps, so the clock has to say it too.
  it('only arms again once the first tap has lapsed, or the clock has gone back', () => {
    expect(secondTapOutcome(AT, AT + ARMED_FOR_MS)).toBe('arm')
    expect(secondTapOutcome(AT, AT + 3_600_000)).toBe('arm')
    expect(secondTapOutcome(AT, AT - 1)).toBe('arm')
  })
})

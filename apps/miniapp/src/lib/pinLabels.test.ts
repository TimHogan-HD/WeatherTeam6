import { describe, expect, it } from 'vitest'
import { labelLevels, labelPriority, type PinLayout } from './pinLabels.js'

const g = { dot: 17, chipStart: 14.5, margin: 2 }

/** A pin whose chip is 120 px with its name and 40 px with its score alone, 30 px tall. */
const pin = (id: string, x: number, y: number, scoreWidth: number | null = 40): PinLayout => ({
  id,
  x,
  y,
  fullWidth: 120,
  scoreWidth,
  height: 30,
})

describe('labelLevels (#309)', () => {
  it('names every pin when none come near another', () => {
    const levels = labelLevels([pin('a', 0, 0), pin('b', 0, 100), pin('c', 300, 0)], g)
    expect([...levels.values()]).toEqual(['full', 'full', 'full'])
  })

  it('steps the second of two close pins down to its score when that clears the first', () => {
    // b sits below a, clear of a's chip; c sits to b's right, where b's name would reach.
    const a = pin('a', 0, 0)
    const b = pin('b', 0, 40)
    const c = pin('c', 100, 40)
    const levels = labelLevels([a, b, c], g)
    expect(levels.get('a')).toBe('full')
    // b's full chip (14.5 .. 134.5) covers c's dot at 91.5 .. 108.5; its score chip (14.5 .. 54.5) does not.
    expect(levels.get('b')).toBe('score')
    expect(levels.get('c')).toBe('full')
  })

  it('leaves the dot alone when even the score would collide', () => {
    // b sits just under a's dot, clear of a's chip (from x = 14.5), but its own chip
    // at any width runs over a's (y -15..15 against -3..27).
    const levels = labelLevels([pin('a', 0, 0), pin('b', 0, 12)], g)
    expect(levels.get('a')).toBe('full')
    expect(levels.get('b')).toBe('dot')
  })

  it('never shows a score chip for a pin with no score', () => {
    const a = pin('a', 0, 0)
    const b = pin('b', 0, 40, null)
    const c = pin('c', 100, 40)
    expect(labelLevels([a, b, c], g).get('b')).toBe('dot')
  })

  it('does not count a pin against its own dot', () => {
    // A lone pin's chip starts beside its own dot; reading that as a collision would hide every label.
    expect(labelLevels([pin('a', 0, 0)], g).get('a')).toBe('full')
  })

  it('keeps the margin: chips that only touch within it give way', () => {
    // a's chip spans y -15..15; b's spans 16..46, 1 px apart, inside the 2 px margin.
    const levels = labelLevels([pin('a', 0, 0), pin('b', 0, 31)], g)
    expect(levels.get('b')).not.toBe('full')
    // 3 px apart clears it.
    expect(labelLevels([pin('a', 0, 0), pin('b', 0, 33)], g).get('b')).toBe('full')
  })

  it('gives way to a dot the chip would cover, even before that pin is placed', () => {
    // a's name chip (14.5 .. 134.5) would cover b's dot (71.5 .. 88.5); its score chip
    // (14.5 .. 54.5) clears it.
    const levels = labelLevels([pin('a', 0, 0), pin('b', 80, 0)], g)
    expect(levels.get('a')).toBe('score')
  })
})

describe('labelPriority', () => {
  const p = (id: string, name: string, score: number | null) => ({ id, name, score })

  it('puts the higher score first, then unscored pins, then by name and id', () => {
    const sorted = [p('1', 'B', null), p('2', 'A', 40), p('3', 'C', 90), p('4', 'A', null), p('5', 'A', 90)].sort(labelPriority)
    expect(sorted.map((x) => x.id)).toEqual(['5', '3', '2', '4', '1'])
  })

  it('orders two pins of one name and score by id, so the choice is stable', () => {
    expect([p('b', 'X', 50), p('a', 'X', 50)].sort(labelPriority).map((x) => x.id)).toEqual(['a', 'b'])
  })
})

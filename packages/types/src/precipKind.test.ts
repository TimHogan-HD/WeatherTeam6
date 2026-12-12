import { describe, expect, it } from 'vitest'
import { combinePrecipKinds, precipKindOf, spanPrecipNoun } from './precipKind.js'

describe('precipKindOf', () => {
  it('reads the models’ snow share as rain, mix or snow at the edges', () => {
    expect(precipKindOf(1, 0)).toBe('rain')
    expect(precipKindOf(1, 0.2)).toBe('rain')
    expect(precipKindOf(1, 0.21)).toBe('mix')
    // Barn Bluff, 2026-12-12 22Z: 0.52 mm, 0.32 of it snow.
    expect(precipKindOf(0.52, 0.32)).toBe('mix')
    expect(precipKindOf(1, 0.79)).toBe('mix')
    expect(precipKindOf(1, 0.8)).toBe('snow')
    expect(precipKindOf(0.3, 0.3)).toBe('snow')
  })

  it('is unknown, never rain, for a trace or a missing median', () => {
    expect(precipKindOf(0.09, 0)).toBeNull()
    expect(precipKindOf(0, 0)).toBeNull()
    expect(precipKindOf(null, 0)).toBeNull()
    expect(precipKindOf(1, null)).toBeNull()
    expect(precipKindOf(undefined, undefined)).toBeNull()
    expect(precipKindOf(Number.NaN, 0)).toBeNull()
  })

  it('clamps a snow median above the total to snow', () => {
    expect(precipKindOf(0.2, 0.25)).toBe('snow')
  })
})

describe('combinePrecipKinds and spanPrecipNoun', () => {
  it('names a span by every known hour in it', () => {
    expect(combinePrecipKinds([null, 'rain', undefined])).toBe('rain')
    expect(combinePrecipKinds(['rain', 'snow'])).toBe('mix')
    expect(combinePrecipKinds([null, null])).toBeNull()
    expect(spanPrecipNoun([])).toBe('rain')
    expect(spanPrecipNoun(['rain', null])).toBe('rain')
    expect(spanPrecipNoun(['snow', null])).toBe('snow')
    expect(spanPrecipNoun(['rain', 'mix'])).toBe('rain or snow')
  })
})

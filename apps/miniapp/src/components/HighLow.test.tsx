import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HighLow, highLowSpoken } from './HighLow.js'

/** The figure as read, without `Steady`'s invisible sizer. */
const shown = (highC: number | null, lowC: number | null) =>
  renderToStaticMarkup(<HighLow highC={highC} lowC={lowC} />)
    .replace(/<span data-steady-sizer="".*?<\/span>/g, '')
    .replace(/<[^>]*>/g, '')

describe('HighLow', () => {
  it('prints the high then the low, in °F', () => {
    expect(shown(7.2, -1.7)).toBe('45/29°')
  })

  it('dashes a missing end, and never prints 32° for it', () => {
    expect(shown(null, -1.7)).toBe('—/29°')
    expect(shown(7.2, null)).toBe('45/—')
    expect(shown(null, null)).toBe('—')
  })

  it('reserves the room of a 100° high and of two ends below zero, so no day moves the row', () => {
    const html = renderToStaticMarkup(<HighLow highC={7.2} lowC={-1.7} />)
    const reserved = [...html.matchAll(/<span data-steady-sizer=""[^>]*>([^<]*)</g)].map((m) => m[1])
    expect(reserved).toEqual(['100/88°', '-28/-28°'])
    expect(shown(-23.3, -28.9)).toBe('-10/-20°')
  })

  it('speaks both ends, unknown where there is none', () => {
    expect(highLowSpoken(7.2, null)).toBe('high 45°, low unknown')
  })
})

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

  it('speaks both ends, unknown where there is none', () => {
    expect(highLowSpoken(7.2, null)).toBe('high 45°, low unknown')
  })
})

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PastWeekGauges } from './PastWeekGauges.js'

const day = (localDate: string, totalMm: number | null) => ({ localDate, totalMm })
const render = (days: ReturnType<typeof day>[]) =>
  renderToStaticMarkup(<PastWeekGauges days={days} grid={days.map(() => [])} today="2026-12-22" />)

describe('PastWeekGauges (WEB-12)', () => {
  it('prints a trace as <0.01, a dry day as 0 and a day with no hours as a dash', () => {
    const html = render([day('2026-12-19', 0), day('2026-12-20', 0.1), day('2026-12-21', null), day('2026-12-22', 3)])
    expect(html).toContain('>&lt;0.01<')
    expect(html).toContain('>0<')
    expect(html).toContain('>—<')
    expect(html).toContain('>0.12<')
    expect(html).not.toContain('>0.00<')
  })

  it('opens on the last day that had any rain, a trace included', () => {
    const html = render([day('2026-12-20', 3), day('2026-12-21', 0.1), day('2026-12-22', 0)])
    expect(html).toMatch(/aria-pressed="true" aria-label="[^"]*&lt;0\.01 in"/)
  })
})

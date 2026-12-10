import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { colorsV2 } from '@weatherteam6/design/tokens'
import type { StripMark } from '@weatherteam6/types'
import { DayStrip, PRECIP_LANE, precipTickHeight } from './DayStrip.js'

/** The bar's height in each score group, in order. */
function fillHeights(html: string): number[] {
  return [...html.matchAll(/<g data-strip="score[^"]*">(.*?)<\/g>/g)].map((g) => Number(/data-h="([\d.]+)"/.exec(g[1] ?? '')?.[1]))
}

describe('DayStrip — rain beside the score (owner, 2026-12-09)', () => {
  const marks: StripMark[] = [
    { hour: 12, kind: 'score', score: 60 },
    { hour: 13, kind: 'score', score: 60, precip: { mm: 0.2, cold: true } },
    { hour: 14, kind: 'score', score: 60, precip: { mm: 5, cold: false } },
    { hour: 15, kind: 'gap', precip: { mm: 0.3, cold: null } },
  ]

  it('fills a wet hour to its score, exactly as a dry hour with the same score', () => {
    const [dry, wetCold, wetRain] = fillHeights(renderToStaticMarkup(<DayStrip marks={marks} height={22} precipLane />))
    expect(dry).toBeCloseTo(13.2)
    expect(wetCold).toBe(dry)
    expect(wetRain).toBe(dry)
  })

  it('draws a tick per wet hour, pale near freezing, cyan above it, muted when the temperature is unknown', () => {
    const html = renderToStaticMarkup(<DayStrip marks={marks} height={22} precipLane />)
    expect([...html.matchAll(/data-strip-precip="(\w+)"/g)].map((m) => m[1])).toEqual(['cold', 'rain', 'unknown'])
    expect(html).toContain(`fill="${colorsV2.precipSnow}"`)
    expect(html).toContain(`fill="${colorsV2.rainAmount}"`)
    expect(html).toContain(`fill="${colorsV2.txtMuted}"`)
    // The lane sits above the bars: the svg grows by it.
    expect(html).toContain(`height="${22 + PRECIP_LANE}"`)
  })

  it('keeps a trace tick short and a heavy hour’s tallest', () => {
    expect(precipTickHeight(0.1)).toBeLessThan(precipTickHeight(1))
    expect(precipTickHeight(1)).toBeLessThan(precipTickHeight(4))
    expect(precipTickHeight(0.99)).toBe(precipTickHeight(0.1))
    expect(precipTickHeight(3.99)).toBe(precipTickHeight(1))
    expect(precipTickHeight(40)).toBe(precipTickHeight(4))
  })

  it('draws no lane and no tick without precipLane (the Conditions list, unchanged)', () => {
    const html = renderToStaticMarkup(<DayStrip marks={marks} height={18} />)
    expect(html).not.toContain('data-strip-precip')
    expect(html).toContain('height="18"')
  })
})

describe('DayStrip — guide-line bars (owner, 2026-12-10)', () => {
  const marks: StripMark[] = [
    { hour: 9, kind: 'score', score: 0 },
    { hour: 10, kind: 'score', score: 90 },
    { hour: 11, kind: 'gap' },
  ]

  it('draws no track, guides at thirds on a strip tall enough, and a dashed column for an unread hour', () => {
    const html = renderToStaticMarkup(<DayStrip marks={marks} height={22} />)
    expect(html).not.toContain(`fill="${colorsV2.raised}"`)
    expect(html.match(/data-strip-guide/g)?.length).toBe(2)
    expect(html).toMatch(/<g data-strip="gap"><rect[^>]*fill="none"[^>]*stroke-dasharray/)
    // A 0 still draws a sliver, so it never reads as the unread hour.
    expect(fillHeights(html)[0]).toBe(2)
  })

  it('draws only the baseline on the week grid’s 16 px strip', () => {
    expect(renderToStaticMarkup(<DayStrip marks={marks} width={40} height={16} gap={0.8} />)).not.toContain('data-strip-guide')
  })

  it('puts a soft column behind the selected hour, not an outline', () => {
    const html = renderToStaticMarkup(<DayStrip marks={marks} height={22} selectedHour={10} />)
    expect(html).toMatch(/<g data-strip="score-lit"><rect data-strip-column=""[^>]*fill-opacity="0.07"/)
    expect(html).not.toContain(`stroke="${colorsV2.txt1}"`)
  })
})

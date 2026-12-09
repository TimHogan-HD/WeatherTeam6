import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { colorsV2 } from '@weatherteam6/design/tokens'
import type { StripMark } from '@weatherteam6/types'
import { DayStrip, PRECIP_LANE, precipTickHeight } from './DayStrip.js'

/** The fill rect's height in each score group, in order. */
function fillHeights(html: string): number[] {
  // Each score group is its track, then its fill: the fill is the group's second height.
  return [...html.matchAll(/<g data-strip="score[^"]*">(.*?)<\/g>/g)].map((g) => Number([...(g[1] ?? '').matchAll(/ height="([\d.]+)"/g)][1]?.[1]))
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
    // The lane sits above the meters: the svg grows by it.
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

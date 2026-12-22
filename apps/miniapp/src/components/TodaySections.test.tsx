import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { HourlyReading, HourlySample } from '@weatherteam6/types'
import type { TodayHour } from '../lib/todayView.js'
import { BeforeYouGo, WindowCard } from './TodaySections.js'
import { DayStrip } from './charts/DayStrip.js'
import { scoreRampColor } from './charts/chartStyle.js'
import { withoutSizers } from '../test/steady.js'

// A 7 AM to 7 PM strip: rain 9–10 AM, the morning's rock wet, dry from noon.
function hours(): TodayHour[] {
  return Array.from({ length: 13 }, (_, i) => {
    const hour = 7 + i
    const level = hour < 12 ? 'wet' : 'dry'
    return {
      hour,
      startMs: Date.parse('2026-12-09T13:00:00Z') + i * 3_600_000,
      reading: { rock: { level, qualified: true } } as unknown as HourlyReading,
      score: null,
      rain: hour === 9,
      chance: hour === 7 ? 80 : 5,
      kind: null,
      sample: { temp_c: hour < 10 ? -5 : 5, wind_gust_kmh: 20 } as unknown as HourlySample,
      sun: null,
    }
  })
}

const render = (nowHour: number | null, pastEnd = false): string =>
  renderToStaticMarkup(
    <BeforeYouGo hours={hours()} nowHour={nowHour} pastEnd={pastEnd} rangeF={null} sinceRealRainText={null} nextRainText={null} />,
  )

describe('BeforeYouGo', () => {
  it('reads from the first hour before the strip starts', () => {
    const html = render(null)
    expect(html).toContain('From 9a')
    expect(html).toContain('Wet')
  })

  it('calls a chance “now” only when the strip holds now, and names 7 AM’s by its hour before it (WEB-15)', () => {
    const dry = (nowHour: number | null) =>
      renderToStaticMarkup(
        <BeforeYouGo hours={hours().map((h) => ({ ...h, rain: false }))} nowHour={nowHour} pastEnd={false} rangeF={null} sinceRealRainText={null} nextRainText={null} />,
      )
    expect(dry(null)).toContain('80% chance at 7a')
    expect(dry(null)).not.toContain('chance now')
    expect(dry(7)).toContain('80% chance now')
  })

  it('after the strip ends, calls the morning’s rain over and claims no rock or chance now', () => {
    const html = render(null, true)
    expect(html).not.toContain('From 9a')
    expect(html).toContain('Over')
    expect(html).not.toContain('Wet')
    expect(html).not.toContain('chance now')
    expect(html).not.toContain('until ≈')
  })

  describe('an hour with no figure (audit WEB-09)', () => {
    const tiles = (edit: (h: TodayHour) => TodayHour, nowHour = 10): string =>
      renderToStaticMarkup(
        <BeforeYouGo hours={hours().map((h) => edit({ ...h, rain: false }))} nowHour={nowHour} rangeF={null} sinceRealRainText={null} nextRainText={null} />,
      )

    it('never says None today or Over for rain still to come that is not known', () => {
      expect(tiles((h) => h)).toContain('None today')
      const gapAhead = tiles((h) => (h.hour === 15 ? { ...h, rain: null } : h))
      expect(gapAhead).not.toMatch(/None|Over/)
      expect(tiles((h) => ({ ...h, rain: h.hour === 15 ? null : h.hour === 8 }))).not.toMatch(/None|Over</)
      // A gap already behind leaves the hours ahead known.
      const gapBehind = tiles((h) => (h.hour === 8 ? { ...h, rain: null } : h))
      expect(gapBehind).toContain('None ahead')
      expect(gapBehind).not.toContain('None today')
    })

    it('gives rain no end when the hour after it is unread', () => {
      expect(tiles((h) => ({ ...h, rain: h.hour === 12 }))).toContain('Until ≈ 1p')
      const cut = tiles((h) => ({ ...h, rain: h.hour === 13 ? null : h.hour === 12 }))
      expect(cut).toContain('Still falling at 12p')
      expect(cut).not.toContain('Until')
    })

    it('drops “all day” and “from now” for wind, air and rock when an hour is missing', () => {
      expect(tiles((h) => h)).toContain('mph all day')
      expect(tiles((h) => (h.hour === 14 ? { ...h, sample: null } : h))).not.toContain('mph all day')
      const warm = (gap: boolean) => (h: TodayHour) =>
        gap && h.hour === 14 ? { ...h, sample: null } : { ...h, sample: { temp_c: 15, wind_gust_kmh: 20 } as unknown as HourlySample }
      expect(tiles(warm(false))).toContain('In your range all day')
      expect(tiles(warm(true))).not.toContain('In your range')
      const wet = (gap: boolean) => (h: TodayHour) =>
        gap && h.hour === 14 ? { ...h, reading: null } : { ...h, reading: { rock: { level: 'wet', qualified: true } } as unknown as HourlyReading }
      expect(tiles(wet(false))).toContain('Not dry by 7p')
      expect(tiles(wet(true))).not.toContain('Not dry by')
    })
  })
})

describe('WindowCard', () => {
  // 7 AM to 7 PM, every hour Good, scores rising through the day.
  const scored = (): TodayHour[] =>
    hours().map((h, i) => ({ ...h, score: 61 + i * 3, reading: { ...h.reading, score: 61 + i * 3, held_back_by: [] } as unknown as HourlyReading }))
  const card = (nowHour: number | null): string =>
    withoutSizers(renderToStaticMarkup(<WindowCard hours={scored()} nowHour={nowHour} sunMin={null} summary={null} />))

  it('fills each hour in its own score’s colour, so the hour covering now matches the hero', () => {
    const html = card(16)
    const cells = [...html.matchAll(/data-window-cell="(\d+)" style="[^"]*background:([^;"]+)/g)].map((m) => [Number(m[1]), m[2]])
    expect(cells).toHaveLength(13)
    for (const [score, fill] of cells) expect(fill).toBe(scoreRampColor(score as number))
  })

  it('reads the hour covering now until the reader slides, and names it', () => {
    const html = card(16)
    expect(html).toMatch(/data-window-hour="" style="[^"]*">4 PM<\/b>/)
    expect(html).toMatch(/data-window-score="[^"]*" style="[^"]*">88<\/b>/)
    expect(html).toContain('Good · now')
    expect(html).toContain('role="slider"')
    expect(html).toContain('aria-valuetext="4 PM, score 88, Good"')
  })

  it('holds the read time and score at their widest, so the word after them does not hop as the reader slides', () => {
    const html = renderToStaticMarkup(<WindowCard hours={scored()} nowHour={16} sunMin={null} summary={null} />)
    const sizers = [...html.matchAll(/data-steady-sizer=""[^>]*>([^<]*)</g)].map((m) => m[1])
    expect(sizers).toEqual(['12 AM', '12 PM', '100'])
  })

  it('says how to read an hour when none covers now', () => {
    const html = card(null)
    expect(html).toContain('Slide along the bar')
    expect(html).not.toContain('data-window-score')
  })

  it('labels the hours under the bar', () => {
    const html = card(16)
    for (const t of ['7a', '10a', '1p', '4p', '7p']) expect(html).toContain(`>${t}</span>`)
  })
})

describe('DayStrip hourTicks', () => {
  const marks = Array.from({ length: 13 }, (_, i) => ({ kind: 'score' as const, hour: 7 + i, score: 80 }))
  it('marks every third hour from the first, under the scale’s labels', () => {
    const html = renderToStaticMarkup(<DayStrip marks={marks} hourTicks={3} />)
    expect(html.match(/data-strip-time/g)).toHaveLength(5)
    expect(renderToStaticMarkup(<DayStrip marks={marks} />)).not.toContain('data-strip-time')
  })
})

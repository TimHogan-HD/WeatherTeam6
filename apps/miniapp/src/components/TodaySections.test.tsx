import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { HourlyReading, HourlySample } from '@weatherteam6/types'
import type { TodayHour } from '../lib/todayView.js'
import { BeforeYouGo } from './TodaySections.js'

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

  it('after the strip ends, calls the morning’s rain over and claims no rock or chance now', () => {
    const html = render(null, true)
    expect(html).not.toContain('From 9a')
    expect(html).toContain('Over')
    expect(html).not.toContain('Wet')
    expect(html).not.toContain('chance now')
    expect(html).not.toContain('until ≈')
  })
})

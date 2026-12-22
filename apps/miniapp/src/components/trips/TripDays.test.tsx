import { describe, expect, it } from 'vitest'
import { colors } from '@weatherteam6/design/tokens'
import type { OutlookDay, ReadingsDay, ScoreLimit, TripOutlook } from '@weatherteam6/types'
import { renderInRouter } from '../../test/renderInRouter.js'
import { TripCrags, TripDays, TripRain, buildTripCrag } from './TripDays.js'

const DATES = ['2026-10-03', '2026-10-04']
const SPAN = { from: 8, to: 18 }

function day(local_date: string, precip_mm_mean: number): OutlookDay {
  return {
    local_date,
    is_today: false,
    temp_c_max: 16,
    temp_c_min: 8,
    precip_mm_mean,
    members_wet: 9,
    member_count: 50,
    models: ['gfs_seamless'],
  }
}

const outlook = (days: OutlookDay[] | null): TripOutlook =>
  days === null
    ? { locationId: 'loc', trip_days: DATES.length, utc_offset_seconds: null, days: null, rain_total: null, high_c_range: null }
    : {
        locationId: 'loc',
        trip_days: DATES.length,
        utc_offset_seconds: 0,
        days,
        rain_total: { mean_mm: 2.54, p10_mm: 0, p90_mm: 5.08, member_count: 50, days_covered: 2 },
        high_c_range: null,
      }

const crag = (o: TripOutlook | undefined, scoresFailed: (() => void) | null = null, name = 'Crag') =>
  buildTripCrag({ locationId: name, name, dates: DATES, today: '2026-10-02', outlook: o, readings: null, series: null, isCrag: true, scoresFailed })

describe('TripRain', () => {
  it('draws no bar for a dry day, and a bar for a wet one, on a printed scale', () => {
    const html = renderInRouter(<TripRain crag={crag(outlook([day('2026-10-03', 0), day('2026-10-04', 2.54)]))} tripDays={2} />)
    // A zero is a dry day, never a stub that reads as a trace.
    expect(html.match(/<path /g)).toHaveLength(1)
    expect(html).toContain('0.10')
    expect(html).toContain('0 in')
    expect(html).toContain('likely · range 0.00–0.20 in')
  })

  it('says there is no total rather than printing one, when no run reached every day', () => {
    const o: TripOutlook = { locationId: 'loc', trip_days: 2, utc_offset_seconds: 0, days: [day('2026-10-03', 1)], rain_total: null, high_c_range: null }
    const html = renderInRouter(<TripRain crag={crag(o)} tripDays={2} />)
    expect(html).toContain('no total yet')
    expect(html).not.toContain('likely')
  })
})

describe('high and low beside the score (owner, 2026-12-21)', () => {
  it('draws each day’s own on one crag’s rows, and a dash where the outlook has no day', () => {
    const html = renderInRouter(<TripDays crag={crag(outlook([{ ...day('2026-10-03', 0), temp_c_max: 20 }]))} span={SPAN} onOpenDay={() => {}} />)
    const figures = html.split('data-high-low=""').slice(1)
    expect(figures).toHaveLength(2)
    expect(figures[0]).toContain('>68<')
    expect(figures[1]).not.toContain('>68<')
  })
})

describe('TripCrags', () => {
  it('says which crag’s forecast or scores failed, never a blank row that reads as fine', () => {
    const html = renderInRouter(
      <TripCrags
        crags={[crag(outlook(null), null, 'Alpha'), crag(outlook([day('2026-10-03', 0)]), () => {}, 'Beta')]}
        dates={DATES}
        span={SPAN}
        onOpenCrag={() => {}}
      />,
    )
    expect(html).toContain('Couldn’t load the forecast for Alpha.')
    expect(html).toContain('Couldn&#x27;t load the scores for Beta.')
    expect(html).not.toContain('forecast for Beta')
  })
})

describe('the Good hours', () => {
  const scored = (window: ReadingsDay['window'], held_back_by: ScoreLimit[] = []): string => {
    const day: ReadingsDay = {
      local_date: '2026-10-03',
      window,
      best: {
        valid_at: '2026-10-03T18:00:00Z',
        rock: { level: 'dry', qualified: true },
        friction: { level: 'great', condensing: false, qualified: true },
        score: 60,
        t_surface_c: 12,
        condensation_margin_c: 4,
        held_back_by,
      },
    }
    const one = buildTripCrag({
      locationId: 'loc', name: 'Crag', dates: ['2026-10-03'], today: '2026-10-02', outlook: undefined,
      readings: { days: [day], utcOffsetSeconds: 0 }, series: null, isCrag: true, scoresFailed: null,
    })
    return renderInRouter(<TripDays crag={one} span={SPAN} onOpenDay={() => {}} />)
  }

  it('are green when the day has some, and plain when it has none', () => {
    const some = scored({ from: '2026-10-03T14:00:00Z', to: '2026-10-03T18:00:00Z', hours: 5, min_score: 55, qualified: true })
    expect(some).not.toContain('>None<')
    expect(some).toContain(`color:${colors.good}`)
    const none = scored(null)
    expect(none).toContain('>None<')
    expect(none).not.toContain(`color:${colors.good}`)
  })

  it('say the snow beside dry rock in the row’s short words, as Daily does', () => {
    expect(scored(null, ['snow'])).toContain('>Dry, snow<')
    expect(scored(null)).not.toContain('snow')
  })
})

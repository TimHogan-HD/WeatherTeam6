import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { HourlyReading, HourlySample, HourlySeries } from '@weatherteam6/types'
import { BeforeYouGo } from '../components/TodaySections.js'
import { HourlyDay } from '../components/HourlyDay.js'
import { TodayChart } from '../components/charts/TodayChart.js'
import { withEveryColumn } from './hourlyColumns.js'
import { chartWindow, dayChance, nextLikelyRain } from './overview.js'
import { next48Figures } from './next48.js'
import { todayHours } from './todayView.js'

/**
 * SIMP-01: a response from an API that lacks a column, straight through every
 * reader of the hourly series. The columns are deleted, not nulled: an absent
 * key is what an older API sends.
 */
const HOUR_MS = 3_600_000
const T0 = Date.UTC(2026, 8, 15, 0)
const DATE = '2026-09-15'
const at = (h: number) => new Date(T0 + h * HOUR_MS).toISOString()
const NOW = T0 + 9 * HOUR_MS

const COLUMNS = {
  temp_c: 15, dewpoint_c: 5, humidity_pct: 60, precip_mm: 0, wind_kmh: 16, wind_gust_kmh: 30, wind_dir_deg: 270, cloud_pct: 20, pressure_hpa: 1010,
  temp_c_p10: 12, temp_c_p50: 17, temp_c_p90: 19, wind_kmh_p10: 8, wind_kmh_p50: 24, wind_kmh_p90: 30,
  precip_mm_mean: 0, precip_mm_p10: 0, precip_mm_p90: 0, precip_chance_pct: 0, member_count: 143,
}
const READING: HourlyReading = {
  valid_at: '',
  rock: { level: 'dry', qualified: true },
  friction: { level: 'good', condensing: false, qualified: true },
  score: 80,
  t_surface_c: 18,
  condensation_margin_c: 4,
  held_back_by: [],
}

function response(without: string): HourlySeries {
  const drop = <T extends object>(row: T): T =>
    Object.fromEntries(Object.entries(row).filter(([column]) => column !== without)) as T
  const stamps = Array.from({ length: 72 }, (_, h) => h)
  return {
    location_id: 'loc',
    utc_offset_seconds: 0,
    fetched_at: at(0),
    model: 'gfs_seamless',
    unavailable_models: [],
    hours: stamps.map((h) => drop<HourlySample>({ valid_at: at(h), local_date: at(h).slice(0, 10), ...COLUMNS })),
    days: [{ local_date: DATE, has_deterministic: true, has_ensemble: true }],
    readings: { model: 'gfs_seamless', unavailable_reason: null, days: [], hours: stamps.map((h) => drop({ ...READING, valid_at: at(h) })) },
    sky: {
      model: 'gfs_seamless',
      days: [],
      hours: stamps.map((h) => drop({ valid_at: at(h), local_date: at(h).slice(0, 10), sky: 'sunny' as const })),
      sun: stamps.map((h) => drop({ valid_at: at(h), local_date: at(h).slice(0, 10), daylight: true, sun_min: 60, shortwave_wm2: 400, cloud_pct: 20 })),
    },
  }
}

const COLUMN_NAMES = [...Object.keys(COLUMNS), 'rock', 'friction', 'score', 't_surface_c', 'condensation_margin_c', 'sky', 'sun_min', 'shortwave_wm2']

describe('withEveryColumn', () => {
  it.each(COLUMN_NAMES)('without %s, every screen draws a gap and never NaN', (name) => {
    const series = withEveryColumn(response(name))
    const hours = todayHours(series, DATE, { from: 7, to: 19 })
    const html = [
      renderToStaticMarkup(<BeforeYouGo hours={hours} nowHour={9} rangeF={null} sinceRealRainText={null} nextRainText={null} />),
      renderToStaticMarkup(<TodayChart window={chartWindow(series, NOW, true)!} nowMs={NOW} todayDate={DATE} sky={series.sky!.hours} />),
      renderToStaticMarkup(
        <HourlyDay series={series} selectedDate={DATE} readMs={null} onRead={() => {}} onSelectDate={() => {}} showScore climbHours={{ first: 8, last: 18 }} rangeF={null} />,
      ),
    ].join('')
    expect(html).not.toMatch(/NaN|undefined/)
  })

  it('reads a missing chance as unknown and a missing rain figure as no total, never as dry', () => {
    const noChance = withEveryColumn(response('precip_chance_pct'))
    expect(dayChance(noChance.hours, DATE)).toBeNull()
    expect(nextLikelyRain(noChance.hours, NOW)).toEqual({ kind: 'unknown' })
    expect(next48Figures(withEveryColumn(response('precip_mm_mean')).hours.slice(0, 48)).totalMm).toBeNull()
  })

  it('leaves what the response carries alone, and an absent section absent', () => {
    const full = response('nothing')
    expect(withEveryColumn(full)).toEqual(full)
    const { sky: _sky, readings: _readings, ...old } = full
    expect(Object.keys(withEveryColumn(old as HourlySeries))).not.toContain('readings')
    expect(Object.keys(withEveryColumn(old as HourlySeries))).not.toContain('sky')
  })
})

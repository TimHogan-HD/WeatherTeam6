import { describe, expect, it } from 'vitest'
import type { ForecastSnapshot, HourlyReading, HourlySample, ReadingsDay } from '@weatherteam6/types'
import { slimFigure, type SlimInputs } from './slimHeader.js'

const OFFSET = -5 * 3600

const row = (forecast_date: string, over: Partial<ForecastSnapshot> = {}) =>
  ({ forecast_date, temp_c_min: 8, temp_c_max: 19, ...over }) as ForecastSnapshot

const reading = (valid_at: string, score: number): HourlyReading => ({
  valid_at,
  rock: { level: 'dry', qualified: true },
  friction: { level: 'great', condensing: false, qualified: true },
  score,
  t_surface_c: 18,
  condensation_margin_c: 6,
})

const day = (local_date: string, score: number | null): ReadingsDay => ({
  local_date,
  window: null,
  best: score === null ? null : reading(`${local_date}T18:00:00Z`, score),
})

const sample = (valid_at: string, local_date: string, over: Partial<HourlySample> = {}) =>
  ({ valid_at, local_date, temp_c: 15, dewpoint_c: 5, precip_chance_pct: 0, ...over }) as HourlySample

const NOW = Date.parse('2026-09-28T17:10:00Z')

function inputs(over: Partial<SlimInputs> = {}): SlimInputs {
  return {
    isClimbingLocation: true,
    forecast: [row('2026-09-27'), row('2026-09-28', { is_today: true }), row('2026-09-29'), row('2026-09-30')],
    todayDate: '2026-09-28',
    readings: {
      days: [day('2026-09-27', 99), day('2026-09-28', 61), day('2026-09-29', 88), day('2026-09-30', 88)],
      utcOffsetSeconds: OFFSET,
    },
    hours: [
      sample('2026-09-28T16:00:00Z', '2026-09-28', { precip_chance_pct: 12 }),
      sample('2026-09-28T17:00:00Z', '2026-09-28', { precip_chance_pct: 40 }),
      sample('2026-09-29T17:00:00Z', '2026-09-29', { precip_chance_pct: 95 }),
    ],
    selectedDate: '2026-09-30',
    readMs: null,
    hourReadings: [],
    utcOffsetSeconds: OFFSET,
    nowMs: NOW,
    ...over,
  }
}

describe('slimFigure on Daily', () => {
  it('names the best day from today on, never a past one, and the earlier of a tie', () => {
    const f = slimFigure('daily', inputs())
    expect(f.value).toBe(88)
    expect(f.label).toBe('best day')
    expect(f.line).toBe('Tuesday · no good hours · Dry')
  })

  it('carries a city’s high today instead, since a city has no score', () => {
    const f = slimFigure('daily', inputs({ isClimbingLocation: false, readings: null }))
    expect(f).toMatchObject({ value: 66, unit: '°', label: 'high today', tone: 'plain' })
  })
})

describe('slimFigure on Hourly', () => {
  // 16:00Z is 11 AM at the crag; 17:00Z is noon.
  const READ = Date.parse('2026-09-28T16:00:00Z')
  const hours = [
    sample('2026-09-28T16:00:00Z', '2026-09-28', {
      // The deterministic air and wind differ from the medians the charts draw, and must not print.
      temp_c: 20,
      temp_c_p50: 12.4,
      dewpoint_c: 3.6,
      precip_mm_mean: 0,
      precip_chance_pct: 12,
      humidity_pct: 49.4,
      wind_kmh: 40,
      wind_kmh_p50: 16,
      wind_gust_kmh: 29,
    }),
    sample('2026-09-28T17:00:00Z', '2026-09-28', { precip_chance_pct: 40 }),
    sample('2026-09-29T17:00:00Z', '2026-09-29', { temp_c: 20, precip_chance_pct: 95 }),
  ]
  const hourReadings = [reading('2026-09-28T16:00:00Z', 73), reading('2026-09-28T17:00:00Z', 95)]

  it('is the read hour’s score and its clock, with no line of figures: each chart’s chip carries them', () => {
    const f = slimFigure('hourly', inputs({ hours, hourReadings, readMs: READ }))
    expect(f).toMatchObject({ value: 73, label: 'Today 11 AM', tone: 'score', line: null })
  })

  it('names another day by its weekday', () => {
    const f = slimFigure('hourly', inputs({ hours, hourReadings, readMs: Date.parse('2026-09-29T17:00:00Z') }))
    expect(f.label).toBe('Tue 12 PM')
    // No reading for that hour: a gap, never a borrowed neighbour's score.
    expect(f.value).toBeNull()
  })

  it('dashes a city’s figure with no median air, never the deterministic one', () => {
    const gappy = [sample('2026-09-28T16:00:00Z', '2026-09-28', { temp_c: 12, temp_c_p50: null })]
    const f = slimFigure('hourly', inputs({ isClimbingLocation: false, readings: null, hours: gappy, readMs: READ }))
    expect(f.value).toBeNull()
  })

  it('is the hour’s median air temperature for a city, the temperature chart’s line', () => {
    const f = slimFigure('hourly', inputs({ isClimbingLocation: false, readings: null, hours, readMs: READ }))
    expect(f).toMatchObject({ value: 54, unit: '°', tone: 'plain', label: 'Today 11 AM' })
  })

  it('is a gap while no hour is read', () => {
    const f = slimFigure('hourly', inputs({ hours, hourReadings, readMs: null }))
    expect(f.value).toBeNull()
    expect(f.line).toBeNull()
  })
})

describe('slimFigure on Precip', () => {
  it('is today’s highest hourly chance, not another day’s', () => {
    expect(slimFigure('precip', inputs())).toMatchObject({ value: 40, unit: '%', label: 'chance today' })
  })

  it('is a gap, not 0%, while the hours load', () => {
    expect(slimFigure('precip', inputs({ hours: [] })).value).toBeNull()
  })
})

describe('slimFigure on Crag (the Rock tab’s figure, since #713)', () => {
  it('is the air’s spread over its dew point now, the Condensation chart’s series, never the rock’s modelled margin (#436)', () => {
    // Air 15 °C over dew 5 °C is 18°F; the rock's own 6 °C margin (11°F) must not print.
    const hourReadings = [reading('2026-09-28T16:00:00Z', 70), reading('2026-09-28T17:00:00Z', 80)]
    const f = slimFigure('crag', inputs({ hourReadings }))
    expect(f).toMatchObject({ value: 18, unit: '°', label: 'air above dew' })
  })

  it('has no line: the Rock card under the header already says the Dryness (2026-12-06)', () => {
    // A dry rock reading near now, the input that used to print "Dryness: Dry" here.
    const hourReadings = [reading('2026-09-28T17:00:00Z', 80)]
    expect(slimFigure('crag', inputs({ hourReadings })).line).toBeNull()
  })

  it('prints a saturated hour as 0, and a pair that rounds below dew as 0, never negative', () => {
    const hours = (temp_c: number, dewpoint_c: number) => [sample('2026-09-28T17:00:00Z', '2026-09-28', { temp_c, dewpoint_c })]
    expect(slimFigure('crag', inputs({ hours: hours(8, 8) })).value).toBe(0)
    expect(slimFigure('crag', inputs({ hours: hours(8, 9) })).value).toBe(0)
  })

  it('is a gap when the hour near now lacks its air or dew point, or no hour is near now, never 0', () => {
    const missingDew = [sample('2026-09-28T17:00:00Z', '2026-09-28', { dewpoint_c: null })]
    expect(slimFigure('crag', inputs({ hours: missingDew })).value).toBeNull()
    const missingAir = [sample('2026-09-28T17:00:00Z', '2026-09-28', { temp_c: null })]
    expect(slimFigure('crag', inputs({ hours: missingAir })).value).toBeNull()
    const far = [sample('2026-09-29T17:00:00Z', '2026-09-29')]
    expect(slimFigure('crag', inputs({ hours: far })).value).toBeNull()
    expect(slimFigure('crag', inputs({ hours: [] })).value).toBeNull()
  })

  it('keeps the air figure with no rock reading near now', () => {
    const far = [reading('2026-09-29T17:00:00Z', 80)]
    expect(slimFigure('crag', inputs({ hourReadings: far }))).toMatchObject({ value: 18, line: null })
    const unread = [{ ...reading('2026-09-28T17:00:00Z', 80), condensation_margin_c: null, rock: null }]
    expect(slimFigure('crag', inputs({ hourReadings: unread }))).toMatchObject({ value: 18, line: null })
  })
})


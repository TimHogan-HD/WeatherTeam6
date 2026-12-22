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
      // The air the score uses differs from the median, which must not print (decision 6).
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

  it('dashes a city’s figure with no air, never the median in its place', () => {
    const gappy = [sample('2026-09-28T16:00:00Z', '2026-09-28', { temp_c: null, temp_c_p50: 12 })]
    const f = slimFigure('hourly', inputs({ isClimbingLocation: false, readings: null, hours: gappy, readMs: READ }))
    expect(f.value).toBeNull()
  })

  it('is the hour’s air temperature for a city, the one the Hourly tab prints', () => {
    const f = slimFigure('hourly', inputs({ isClimbingLocation: false, readings: null, hours, readMs: READ }))
    expect(f).toMatchObject({ value: 68, unit: '°', tone: 'plain', label: 'Today 11 AM' })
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

describe('slimFigure on Crag (decision 9)', () => {
  it('is the score of the hour it is, named by that hour', () => {
    const hourReadings = [reading('2026-09-28T16:00:00Z', 70), reading('2026-09-28T17:00:00Z', 80), reading('2026-09-28T18:00:00Z', 90)]
    // No line: the Rock card under the header already says the Dryness.
    expect(slimFigure('crag', inputs({ hourReadings }))).toEqual({ value: 80, unit: null, label: 'score at 12 PM', tone: 'score', line: null })
  })

  it('is a gap, never 0 or another hour’s score, when no hour is near now or the hour is unscored', () => {
    expect(slimFigure('crag', inputs({ hourReadings: [] }))).toMatchObject({ value: null, label: 'score now' })
    expect(slimFigure('crag', inputs({ hourReadings: [reading('2026-09-29T17:00:00Z', 80)] }))).toMatchObject({ value: null, label: 'score now' })
    const unread = [{ ...reading('2026-09-28T17:00:00Z', 80), rock: null, score: null }]
    expect(slimFigure('crag', inputs({ hourReadings: unread }))).toMatchObject({ value: null, label: 'score at 12 PM' })
  })
})


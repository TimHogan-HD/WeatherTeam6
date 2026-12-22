import { describe, expect, it } from 'vitest'
import type { ForecastStop } from '@weatherteam6/types'
import { compareChecks, groupScores, hourInDoubt, reportLines, type StoredCheck } from './checkScores.js'

const stop = (started_at: string, over: Partial<ForecastStop> = {}): ForecastStop => ({
  area_id: null,
  area_name: null,
  wall_id: null,
  wall: null,
  route_picks: [],
  routes: null,
  started_at,
  ended_at: null,
  sun_exposure: null,
  ...over,
})

/** Barn Bluff, 10:00 am Central on 2026-12-10, saved that afternoon, the app at 90. */
const row = (over: Partial<StoredCheck> = {}): StoredCheck => ({
  id: 'x',
  kind: 'forecast',
  location_id: null,
  location_name: 'Barn Bluff',
  lat: 44.569,
  lon: -92.522,
  message: null,
  observed_at: '2026-12-10T16:00:00.000Z',
  observed_conditions: 'dry',
  verdict: 'matched',
  quick: false,
  app_readings: reading('90'),
  stops: [],
  created_at: '2026-12-10T21:00:00.000Z',
  ...over,
})
const reading = (score: string | null, valid_at = '2026-12-10T16:00:00.000Z') => ({
  valid_at,
  model: 'gfs_seamless',
  fields: [{ label: 'Dryness', value: 'Dry' }, ...(score === null ? [] : [{ label: 'Score', value: score }])],
})

describe('hourInDoubt', () => {
  it('is an earlier day at the clock time the form was open', () => {
    expect(hourInDoubt(row({ created_at: '2026-12-11T16:07:00.000Z' }))).toBe(true)
    expect(hourInDoubt(row({ created_at: '2026-12-13T16:00:40.000Z' }))).toBe(true)
  })

  it('is not another hour of an earlier day, nor the same day', () => {
    expect(hourInDoubt(row({ created_at: '2026-12-11T18:00:00.000Z' }))).toBe(false)
    expect(hourInDoubt(row({ created_at: '2026-12-11T15:00:00.000Z' }))).toBe(false)
    expect(hourInDoubt(row({ created_at: '2026-12-10T16:01:00.000Z' }))).toBe(false)
  })

  it('is not a check begun just before midnight and saved just after', () => {
    expect(hourInDoubt(row({ observed_at: '2026-12-11T05:50:00.000Z', created_at: '2026-12-11T06:05:00.000Z' }))).toBe(false)
  })

  it('reads the clock across the end of summer time, and across midnight UTC', () => {
    // 6:13 pm on 31 October (CDT) entered at 6:15 pm on 1 November (CST): 25 hours apart.
    expect(hourInDoubt(row({ observed_at: '2026-10-31T23:13:00.000Z', created_at: '2026-11-02T00:15:00.000Z' }))).toBe(true)
  })

  it('looks at every wall’s start, since each was filled the same way', () => {
    const stops = [stop('2026-12-10T16:00:00.000Z'), stop('2026-12-10T20:00:00.000Z')]
    expect(hourInDoubt(row({ stops, created_at: '2026-12-11T20:05:00.000Z' }))).toBe(true)
    expect(hourInDoubt(row({ stops, created_at: '2026-12-11T22:05:00.000Z' }))).toBe(false)
  })
})

describe('compareChecks', () => {
  it('leaves out a check with no score and never counts it as 0, while a real 0 stays', () => {
    const r = compareChecks([row({ app_readings: null }), row({ app_readings: reading(null) }), row({ app_readings: reading('0') })])
    expect(r.compared.map((c) => c.score)).toEqual([0])
    expect(r.excluded).toMatchObject({ no_reading: 1, no_score: 1 })
    expect(r.total).toBe(3)
  })

  it('refuses a score that is not a whole number from 0 to 100', () => {
    const r = compareChecks(['—', '101', '8.5', ''].map((s) => row({ app_readings: reading(s) })))
    expect(r.excluded.no_score).toBe(4)
  })

  it('takes a reading anywhere in the time climbed, and none outside it', () => {
    const stops = [stop('2026-12-10T16:00:00.000Z', { ended_at: '2026-12-10T20:00:00.000Z' })]
    const late = reading('61', '2026-12-10T20:00:00.000Z')
    expect(compareChecks([row({ stops, app_readings: late })]).compared[0]?.score).toBe(61)
    expect(compareChecks([row({ app_readings: late })]).excluded.other_hour).toBe(1)
  })

  it('names a grip only when the walls that said one agree', () => {
    const at = '2026-12-10T16:00:00.000Z'
    const gripOf = (...g: ('sticky' | 'greasy' | null)[]) => compareChecks([row({ stops: g.map((grip) => stop(at, { grip })) })]).compared[0]?.grip
    expect(gripOf('greasy', null)).toBe('greasy')
    expect(gripOf('greasy', 'sticky')).toBeNull()
  })

  it('ignores app feedback', () => {
    expect(compareChecks([row({ kind: 'app' })]).total).toBe(0)
  })
})

describe('groupScores', () => {
  it('takes the middle, or the mean of the middle two, in number order', () => {
    expect(groupScores([100, 9, 50]).median).toBe(50)
    expect(groupScores([100, 9, 50, 60]).median).toBe(55)
  })

  it('puts 50 and 80 in the band they open', () => {
    expect(groupScores([49, 50, 79, 80])).toMatchObject({ n: 4, low: 49, high: 80, poor: 1, fair: 2, good: 1 })
  })

  it('has no figures for an empty group', () => {
    expect(groupScores([])).toMatchObject({ n: 0, low: null, median: null, high: null })
  })
})

describe('reportLines', () => {
  it('leads with the sample size and says why the rest were left out', () => {
    const lines = reportLines(compareChecks([row(), row({ app_readings: null })]))
    expect(lines[0]).toBe('1 of 2 forecast checks have a score for their hour.')
    expect(lines[1]).toContain('1 left out: saved with no app reading')
    expect(lines.at(-1)).toMatch(/Dec 10, 2026, 10\sAM {2}Barn Bluff {2}app: Dry, 90 · saw: Dry · Matched$/)
  })

  it('prints a dash, not 0, for a group with no checks, and no tables at all with nothing compared', () => {
    expect(reportLines(compareChecks([row()])).find((l) => l.startsWith('Wet'))).toMatch(/^Wet +0 +— +— +—/)
    expect(reportLines(compareChecks([row({ app_readings: null })])).at(-1)).toBe('Nothing to compare yet.')
  })
})

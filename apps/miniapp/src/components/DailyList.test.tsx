import { renderToStaticMarkup } from 'react-dom/server'
import { colorsV2 } from '@weatherteam6/design/tokens'
import { describe, expect, it } from 'vitest'
import {
  EM_DASH,
  formatPrecipIn,
  type ForecastSnapshot,
  type HourlyReading,
  type HourlySample,
  type HourlySeries,
  type ReadingsDay,
} from '@weatherteam6/types'
import type { SkyDay } from '@weatherteam6/types'
import type { DayReadings } from '../lib/overview.js'
import { DailyList, dailyFoot, dayHeading, dayRainChance } from './DailyList.js'

/**
 * The Daily tab's Seven days card. What it must get right, and what would pass
 * every gate while wrong on screen:
 *
 * - the score is the Crag A day score, joined on the date — never the forecast
 *   row's five-component score;
 * - a missing figure is a dash, never 32° or 0%;
 * - a row opens a drill-down only when the hourly charts can draw that day.
 */

const DATES = [
  '2026-09-14',
  '2026-09-15',
  '2026-09-16',
  '2026-09-17',
  '2026-09-18',
  '2026-09-19',
  '2026-09-20',
] as const

function day(date: string, over: Partial<ForecastSnapshot> = {}): ForecastSnapshot {
  return {
    id: `snap-${date}`,
    location_id: 'loc',
    captured_at: `${date}T00:00:00.000Z`,
    forecast_date: date,
    precip_mm_p10: 0,
    precip_mm_p50: 1,
    precip_mm_p90: 4,
    temp_c_min: 10,
    temp_c_max: 20,
    wind_kmh_max: 12,
    humidity_pct: 40,
    model_sources: ['gfs_seamless'],
    created_at: `${date}T00:00:00.000Z`,
    is_today: date === DATES[0],
    ...over,
  }
}

/** One day's readings; `score: null` is a day the model could not read. */
function readingsDay(localDate: string, score: number | null, rock: 'dry' | 'wet' = 'dry'): ReadingsDay {
  const best: HourlyReading | null =
    score === null
      ? null
      : {
          valid_at: `${localDate}T15:00:00.000Z`,
          rock: { level: rock, qualified: true },
          friction: { level: 'great', condensing: false, qualified: true },
          score,
          t_surface_c: 18,
          condensation_margin_c: 4,
        }
  return { local_date: localDate, window: null, best }
}

function readings(days: ReadingsDay[], over: Partial<DayReadings> = {}): DayReadings {
  return { days, utcOffsetSeconds: 0, ...over }
}

/** 24 hours of `localDate`, every field null but the chance of rain. */
function hoursFor(localDate: string, chance: (i: number) => number | null): HourlySample[] {
  return Array.from({ length: 24 }, (_, i) => ({
    valid_at: `${localDate}T${String(i).padStart(2, '0')}:00:00.000Z`,
    local_date: localDate,
    temp_c: null,
    dewpoint_c: null,
    humidity_pct: null,
    precip_mm: null,
    wind_kmh: null,
    wind_gust_kmh: null,
    wind_dir_deg: null,
    cloud_pct: null,
    pressure_hpa: null,
    temp_c_p10: null,
    temp_c_p50: null,
    temp_c_p90: null,
    wind_kmh_p10: null,
    wind_kmh_p50: null,
    wind_kmh_p90: null,
    precip_mm_mean: null,
    precip_mm_p10: null,
    precip_mm_p90: null,
    precip_chance_pct: chance(i),
    member_count: 143,
  }))
}

function render(node: Parameters<typeof renderToStaticMarkup>[0]): string {
  return renderToStaticMarkup(node)
}

/** Each row's score cell, in row order: a number, a dash, or empty for a city. */
function scores(html: string): string[] {
  return [...html.matchAll(/data-day-score=""[^>]*>([^<]*)</g)].map((m) => m[1] ?? '')
}

describe('DailyList — rows', () => {
  it('draws one named row per day, in date order whatever order they arrive in', () => {
    const html = render(
      <DailyList days={[day(DATES[2]), day(DATES[0]), day(DATES[1])]} readings={null} hours={[]} sky={[]} />,
    )
    expect(html).toContain('Seven days')
    const names = [...html.matchAll(/>(Today|Mon|Tue|Wed|Thu|Fri|Sat|Sun)</g)].map((m) => m[1])
    expect(names).toEqual(['Today', 'Tue', 'Wed'])
  })

  it('names each day short, with its date beside it', () => {
    expect(dayHeading('2026-10-21', '2026-10-20')).toEqual({ name: 'Wed', date: 'Oct 21' })
    expect(dayHeading('2026-10-20', '2026-10-20')).toEqual({ name: 'Today', date: 'Oct 20' })
  })

  it('speaks a tappable row as its day, date and figures', () => {
    const html = render(
      <DailyList days={[day(DATES[1])]} readings={null} hours={[]} sky={[]} onSelectDay={() => {}} drawableDates={new Set([DATES[1]])} />,
    )
    expect(html).toMatch(/aria-label="Tue \w+ \d+: low /)
  })

  it('prints the low and high, and dashes a missing one rather than printing 32°', () => {
    const html = render(
      <DailyList days={[day(DATES[0]), day(DATES[1], { temp_c_min: null })]} readings={null} hours={[]} sky={[]} />,
    )
    expect(html).toContain('>50°<')
    expect(html).toContain('>68°<')
    expect(html).toContain(`>${EM_DASH}<`)
    expect(html).not.toContain('32°')
  })

  it('prints no rain amount and no wind (owner, 2026-11-24)', () => {
    const html = render(<DailyList days={[day(DATES[0], { wind_kmh_max: 40 })]} readings={null} hours={[]} sky={[]} />)
    expect(html).not.toContain(formatPrecipIn(1))
    expect(html).not.toContain('wind')
    expect(html).not.toContain('mph')
  })

  it('labels the day’s good hours and its rock as stats beside the score', () => {
    const html = render(
      <DailyList days={[day(DATES[0])]} readings={readings([readingsDay(DATES[0], 30, 'wet')])} hours={[]} sky={[]} />,
    )
    expect(html).toMatch(/>Good<\/span><span data-day-good=""[^>]*>None</)
    expect(html).toMatch(/>Rock<\/span><span data-day-rock=""[^>]*>Wet</)
  })

  it('speaks a scored day with no good hours as "no good hours", not "good None"', () => {
    const html = render(
      <DailyList
        days={[day(DATES[0])]}
        readings={readings([readingsDay(DATES[0], 30, 'wet')])}
        hours={[]}
        sky={[]}
        onSelectDay={() => {}}
        drawableDates={new Set([DATES[0]])}
      />,
    )
    expect(html).toContain('no good hours, rock Wet')
    expect(html).not.toContain('good None')
  })

  it('dashes Good and Rock for a day the model could not read, and drops them for a city', () => {
    const crag = render(
      <DailyList days={[day(DATES[0])]} readings={readings([readingsDay(DATES[0], null)])} hours={[]} sky={[]} />,
    )
    expect(crag).toMatch(/data-day-good=""[^>]*>—</)
    expect(crag).toMatch(/data-day-rock=""[^>]*>—</)
    const city = render(<DailyList days={[day(DATES[0])]} readings={null} hours={[]} sky={[]} />)
    expect(city).not.toContain('>Good<')
    expect(city).not.toContain('>Rock<')
    expect(city).not.toContain('>Score<')
  })

  it('says how a day score and the chance of rain are made', () => {
    const city = render(<DailyList days={[day(DATES[0])]} readings={null} hours={[]} sky={[]} />)
    expect(city).toContain(dailyFoot(false, false))
    expect(city).not.toContain('A day score is')
    expect(city).not.toContain('Tap a day')
    const crag = render(
      <DailyList
        days={[day(DATES[0])]}
        readings={readings([readingsDay(DATES[0], 80)])}
        hours={[]}
        sky={[]}
        onSelectDay={() => {}}
        drawableDates={new Set([DATES[0]])}
      />,
    )
    expect(crag).toContain(dailyFoot(true, true))
  })
})

describe('DailyList — the chance of rain', () => {
  it('is the day’s likeliest hour, and a dash rather than 0% with no wet count', () => {
    const html = render(
      <DailyList
        days={[day(DATES[0]), day(DATES[1])]}
        readings={null}
        hours={[...hoursFor(DATES[0], (i) => (i === 3 ? 36 : 5)), ...hoursFor(DATES[1], () => null)]}
        sky={[]}
      />,
    )
    expect(html).toContain('>36%<')
    expect(html).not.toContain('>0%<')
  })

  it('prints a real 0%, stepped back in the muted ink', () => {
    const html = render(<DailyList days={[day(DATES[0])]} readings={null} hours={hoursFor(DATES[0], () => 0)} sky={[]} />)
    expect(html).toMatch(new RegExp(`style="[^"]*color:${colorsV2.txtTab}[^"]*">0%<`))
  })
})

describe('DailyList — the score', () => {
  it('is the Crag A day score, joined on the date rather than on position', () => {
    // The readings arrive in reverse: a positional join would give the first day 40.
    const html = render(
      <DailyList
        days={[day(DATES[0]), day(DATES[1])]}
        readings={readings([readingsDay(DATES[1], 40), readingsDay(DATES[0], 90)])}
        hours={[]}
        sky={[]}
      />,
    )
    expect(scores(html)).toEqual(['90', '40'])
  })

  it('prints a real zero, and a dash for a day the model could not read', () => {
    const html = render(
      <DailyList
        days={[day(DATES[0]), day(DATES[1])]}
        readings={readings([readingsDay(DATES[0], 0), readingsDay(DATES[1], null)])}
        hours={[]}
        sky={[]}
      />,
    )
    expect(scores(html)).toEqual(['0', EM_DASH])
  })

  it('is not drawn with no readings at all — a city, or /hourly in flight', () => {
    expect(scores(render(<DailyList days={[day(DATES[0])]} readings={null} hours={[]} sky={[]} />))).toEqual([])
  })
})

describe('DailyList — opening a day', () => {
  const week = DATES.map((d) => day(d))

  it('makes only the days the hourly response can draw tappable, and says why the rest are not', () => {
    const html = render(
      <DailyList
        days={week}
        readings={null}
        hours={[]}
        sky={[]}
        onSelectDay={() => {}}
        drawableDates={new Set([DATES[0], DATES[1]])}
      />,
    )
    expect(html.match(/<button/g)?.length).toBe(2)
    expect(html).toContain('Days without an hour-by-hour forecast can&#x27;t be opened.')
  })

  it('says nothing about untappable days when every day is tappable', () => {
    const html = render(
      <DailyList days={week} readings={null} hours={[]} sky={[]} onSelectDay={() => {}} drawableDates={new Set(DATES)} />,
    )
    expect(html.match(/<button/g)?.length).toBe(7)
    expect(html).not.toContain('can&#x27;t be opened')
  })

  it('renders no row as a button when there is no hourly data at all', () => {
    expect(render(<DailyList days={week} readings={null} hours={[]} sky={[]} />)).not.toContain('<button')
  })
})

describe('dayRainChance', () => {
  it('takes the day’s likeliest hour, and only that day’s hours', () => {
    const mixed = [...hoursFor(DATES[0], (i) => (i === 3 ? 45 : 10)), ...hoursFor(DATES[1], () => 90)]
    expect(dayRainChance(mixed, DATES[0])).toBe(45)
    expect(dayRainChance(mixed, DATES[1])).toBe(90)
  })

  it('is null when nothing on that day carries a wet count', () => {
    expect(dayRainChance(hoursFor(DATES[0], () => null), DATES[0])).toBeNull()
    expect(dayRainChance([], DATES[0])).toBeNull()
  })
})

const NO_SUN = { sun_min: null, sun_windows: null, sun_by_model: [] }

describe('DailyList — no sky icon (owner, 2026-11-24)', () => {
  it('draws no icon even where the response has a sky', () => {
    const html = render(
      <DailyList days={[day(DATES[0])]} readings={null} hours={[]} sky={[{ local_date: DATES[0], summary: 'sunny', ...NO_SUN }]} />,
    )
    expect(html).not.toContain('<svg')
  })
})

describe('DailyList — the Sun stat', () => {
  const sunDay = (local_date: string, sun: Partial<SkyDay>): SkyDay => ({ local_date, summary: null, ...NO_SUN, ...sun })
  const value = (html: string) => /data-day-sun="(\w*)"[^>]*>([^<]*)</.exec(html)?.slice(1)

  it('is the day’s hours of sun, without the windows', () => {
    const html = render(
      <DailyList days={[day(DATES[0])]} readings={null} hours={[]} sky={[sunDay(DATES[0], { sun_min: 480, sun_windows: [{ start_hour: 8, end_hour: 16 }] })]} />,
    )
    expect(value(html)).toEqual(['', '8 h'])
    expect(html).not.toContain('8a–4p')
    expect(html).toContain('Sun is the hours of bright sunshine.')
    expect(html).not.toContain('forecasts differ')
  })

  it('prints the models’ range with "forecasts differ" under it, and speaks both', () => {
    const html = render(
      <DailyList
        days={[day(DATES[0])]}
        readings={null}
        hours={[]}
        sky={[sunDay(DATES[0], { sun_min: 240, sun_windows: [], sun_by_model: [{ model: 'gfs_seamless', sun_min: 0 }, { model: 'ecmwf_ifs025', sun_min: 480 }] })]}
        onSelectDay={() => {}}
        drawableDates={new Set([DATES[0]])}
      />,
    )
    expect(value(html)).toEqual(['', '0–8 h'])
    expect(html).toMatch(/>0–8 h<\/span><span[^>]*>forecasts differ</)
    expect(html).toContain('sun 0–8 h, forecasts differ')
  })

  it('prints a gap mark for an unanswered day, and for a day the response skipped, never "None"', () => {
    const html = render(
      <DailyList days={[day(DATES[0]), day(DATES[1])]} readings={null} hours={[]} sky={[sunDay(DATES[0], {})]} />,
    )
    expect([...html.matchAll(/data-day-sun="(\w*)"[^>]*>([^<]*)</g)].map((m) => m.slice(1))).toEqual([
      ['gap', EM_DASH],
      ['gap', EM_DASH],
    ])
    expect(html).not.toContain('None')
  })

  it('reads a measured dull day as "None"', () => {
    const html = render(<DailyList days={[day(DATES[0])]} readings={null} hours={[]} sky={[sunDay(DATES[0], { sun_min: 0, sun_windows: [] })]} />)
    expect(value(html)).toEqual(['', 'None'])
  })

  it('shows no Sun stat, and no sun footnote, for an older API’s sky day without sun fields', () => {
    const old = { local_date: DATES[0], summary: 'sunny' } as unknown as SkyDay
    const html = render(<DailyList days={[day(DATES[0])]} readings={null} hours={[]} sky={[old]} />)
    expect(html).not.toContain('data-day-sun')
    expect(html).not.toContain('bright sunshine')
  })
})

describe('DailyList — no model dots (owner, 2026-11-24)', () => {
  it('draws no count even on a day that carries a split', () => {
    const html = render(
      <DailyList
        days={[day(DATES[0])]}
        readings={readings([{ ...readingsDay(DATES[0], 92), rain_split: { wet: 1, models: 4 } }])}
        hours={[]}
        sky={[]}
      />,
    )
    expect(html).not.toContain('of 4 dry')
    expect(html).not.toContain('weather models')
  })
})

describe('DailyList — why a low day scores low (owner, 2026-12-15)', () => {
  /** A crag's hourly response for one day: every hour from 7 AM scores `score`, held back by `limits`. */
  function seriesFor(localDate: string, score: number, limits: HourlyReading['held_back_by']): { series: HourlySeries; day: ReadingsDay } {
    const hours = hoursFor(localDate, () => 0)
    const readingHours: HourlyReading[] = hours.map((h) => ({
      valid_at: h.valid_at,
      rock: { level: 'dry', qualified: true },
      friction: null,
      score,
      t_surface_c: 2,
      condensation_margin_c: 3,
      held_back_by: limits,
    }))
    const best = readingHours[14] ?? null
    const day: ReadingsDay = { local_date: localDate, window: null, best }
    return {
      day,
      series: {
        location_id: 'loc',
        utc_offset_seconds: 0,
        fetched_at: null,
        model: 'gfs_seamless',
        unavailable_models: [],
        hours,
        days: [],
        readings: { model: 'gfs_seamless', unavailable_reason: null, hours: readingHours, days: [day] },
      },
    }
  }

  const row = (score: number, limits: HourlyReading['held_back_by']) => {
    const { series, day: d } = seriesFor(DATES[0], score, limits)
    return render(<DailyList days={[day(DATES[0])]} readings={readings([d])} hours={series.hours} sky={[]} series={series} />)
  }

  it('prints the day’s high and low beside its score (owner, 2026-12-21)', () => {
    const html = row(45, ['cold'])
    expect(html).toMatch(/data-high-low=""[\s\S]*>68<[\s\S]*\/50°/)
  })

  it('names the cause beside the stats under 60, and says nothing at 60', () => {
    expect(row(45, ['cold'])).toMatch(/ · Reason <span data-day-reason="" data-day-reason-tone="cold"[^>]*>Cold</)
    expect(row(60, ['cold'])).not.toContain('data-day-reason')
  })

  it('invents nothing when the API names no cause', () => {
    expect(row(45, undefined)).not.toContain('data-day-reason')
    expect(row(45, [])).not.toContain('data-day-reason')
  })
})

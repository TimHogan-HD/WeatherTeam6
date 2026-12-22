import { renderInRouter } from '../test/renderInRouter.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FRICTION_MECHANISM, type ScoreLimit } from '@weatherteam6/types'
import type {
  Conditions,
  ForecastSnapshot,
  Guidebook,
  HourlyReading,
  HourlySample,
  HourlySeries,
  Location,
  RainNow,
  Wall,
  WallKey,
  WallReadings,
  WeatherAlert,
} from '@weatherteam6/types'
import { DetailView, type DetailViewProps } from './DetailView.js'
import { HOUR_MS } from './charts/hourlySeries.js'

/** The screen as a reader sees it: tags out, whitespace collapsed. */
const visible = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')

/**
 * What the detail screen puts on screen, rendered for real, on the Overview.
 *
 * The defects this project ships are a correct-looking screen saying a wrong
 * thing: a null rendered as 32°F, a score presented as a summary of a 103°F
 * day, a rock-drying score on a city. Typecheck and lint pass on all of those.
 */

const TODAY = '2026-08-25'
const TOMORROW = '2026-08-26'
const DAY_AFTER = '2026-08-27'

// Red Rock is UTC-7: local midnight on TODAY is 07:00Z, and "now" is 1pm local.
const MIDNIGHT = Date.parse(`${TODAY}T07:00:00.000Z`)
const NOW = Date.parse(`${TODAY}T20:10:00.000Z`)

function day(date: string, over: Partial<ForecastSnapshot> = {}): ForecastSnapshot {
  return {
    id: `snap-${date}`,
    location_id: 'loc',
    captured_at: `${date}T00:00:00.000Z`,
    forecast_date: date,
    precip_mm_p10: 0,
    precip_mm_p50: 0,
    precip_mm_p90: 0,
    temp_c_min: 26,
    temp_c_max: 39.5,
    wind_kmh_max: 34,
    humidity_pct: 17,
    model_sources: ['gfs_seamless', 'ecmwf_ifs025'],
    created_at: `${date}T00:00:00.000Z`,
    is_today: date === TODAY,
    ...over,
  }
}

function sample(i: number): HourlySample {
  return {
    valid_at: new Date(MIDNIGHT + i * HOUR_MS).toISOString(),
    local_date: i < 24 ? TODAY : TOMORROW,
    temp_c: 39.5,
    dewpoint_c: -2,
    humidity_pct: 17,
    precip_mm: 0,
    wind_kmh: 16,
    wind_gust_kmh: 32,
    wind_dir_deg: null,
    cloud_pct: null,
    pressure_hpa: null,
    temp_c_p10: 38,
    temp_c_p50: 39.5,
    temp_c_p90: 41,
    wind_kmh_p10: null,
    wind_kmh_p50: 16,
    wind_kmh_p90: null,
    precip_mm_mean: 0,
    precip_mm_p10: null,
    precip_mm_p90: null,
    precip_chance_pct: 2,
    member_count: 143,
  }
}

const hourlySeries: HourlySeries = {
  location_id: 'loc',
  utc_offset_seconds: -7 * 3600,
  fetched_at: new Date(MIDNIGHT).toISOString(),
  model: 'gfs_seamless',
  unavailable_models: [],
  readings: { model: null, unavailable_reason: 'not_a_climbing_location', hours: [], days: [] },
  hours: Array.from({ length: 48 }, (_, i) => sample(i)),
  days: [
    { local_date: TODAY, has_deterministic: true, has_ensemble: true },
    { local_date: TOMORROW, has_deterministic: true, has_ensemble: true },
  ],
}

const redRock: Location = {
  id: 'loc',
  user_id: 'u',
  name: 'Red Rock',
  lat: 36.13,
  lon: -115.43,
  elevation_m: 1200,
  is_climbing_location: true,
  rock_type: 'sandstone',
  aspect: null,
  cliff_angle: null,
  asos_station: null,
  asos_network: null,
  nws_office: null,
  nws_grid_x: null,
  nws_grid_y: null,
  timezone: null,
  created_at: `${TODAY}T00:00:00.000Z`,
  updated_at: null,
}

/** Red Rock on 2026-08-24: 103 °F, and Crag A reads `Dryness: Dry`, 58 (its friction was Poor). */
function redRockScore(): Conditions {
  return {
    location_id: 'loc',
    forecast_date: TODAY,
    readings: {
      model: 'gfs_seamless',
      unavailable_reason: null,
      utc_offset_seconds: -7 * 3600,
      now: readingHour(58),
      today: {
        local_date: TODAY,
        // 21:00-23:00Z is 2pm-4pm locally, an hour after now.
        window: { from: `${TODAY}T21:00:00.000Z`, to: `${TODAY}T23:00:00.000Z`, hours: 3, min_score: 62, qualified: false },
        best: readingHour(71),
      },
    },
  }
}

function readingHour(score: number, over: Partial<HourlyReading> = {}): HourlyReading {
  return {
    valid_at: `${TODAY}T20:00:00.000Z`,
    rock: { level: 'dry', qualified: false },
    friction: { level: 'poor', condensing: false, qualified: false },
    score,
    t_surface_c: 48.2,
    condensation_margin_c: 21.4,
    ...over,
  }
}

const heatWarning: WeatherAlert = {
  id: 'alert-1',
  location_id: 'loc',
  nws_alert_id: 'nws-1',
  event: 'Extreme Heat Warning',
  severity: 'Extreme',
  certainty: 'Observed',
  headline: 'Extreme Heat Warning in effect through August 28',
  description: null,
  effective: null,
  expires: null,
  created_at: `${TODAY}T00:00:00.000Z`,
}

function ok<T>(data: T) {
  return { data, isPending: false, isError: false, refetch: () => {} }
}

function alertsOk(data: WeatherAlert[]) {
  return { data, isError: false }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
})

type Over = Partial<Omit<DetailViewProps, 'hourly'>> & { hourly?: HourlySeries }

/** The Overview tab of a crag, with whatever the case overrides. */
function overview(over: Over = {}): string {
  const { hourly = hourlySeries, ...rest } = over
  return renderInRouter(
    <DetailView
      isClimbingLocation
      location={redRock}
      forecast={ok([day(TODAY), day(TOMORROW), day(DAY_AFTER)])}
      alerts={alertsOk([])}
      conditions={ok(redRockScore())}
      hourly={{
        ...ok(hourly),
        tabs: {
          active: 'overview',
          onTabChange: () => {},
          selectedDate: TODAY,
          onSelectDate: () => {},
          readMs: null,
          onRead: () => {},
          panelId: 'panel',
        },
      }}
      {...rest}
    />,
  )
}

/** One glass card, from its title to the next one's. */
function card(html: string, title: string): string {
  const from = html.indexOf(`>${title}</h2>`)
  if (from < 0) throw new Error(`no ${title} card`)
  const next = html.indexOf('<h2', from)
  return html.slice(from, next < 0 ? undefined : next)
}

/** The hero: from the crag's name to the first card. */
function hero(html: string): string {
  const from = html.indexOf('<h1')
  if (from < 0) throw new Error('no hero')
  return html.slice(from, html.indexOf('<h2', from))
}

describe('DetailView — the Overview hero', () => {
  it('names the crag and headlines the hour’s score, named for its hour, with four readings beside it', () => {
    const h = hero(overview())
    expect(h).toContain('>Red Rock</h1>')
    expect(h).toContain('>58<')
    const text = visible(h)
    expect(text).toContain('Score at 1pm')
    expect(text).toContain('Rock Dry')
    expect(text).toContain('Air 103°F')
    expect(text).toContain('Wind 10 mph')
    // The chance in the hour now, from the stamp at its end.
    expect(text).toContain('Rain 2%')
  })

  it('says when today’s good hours start on the location’s clock, and shows one score: the hour’s (owner, 2026-10-29)', () => {
    const html = overview()
    const text = visible(hero(html))
    expect(text).toContain('Not in good hours Good from 2 PM, 3 hours.')
    // The day's 71 is not on this tab.
    expect(visible(html)).not.toContain('71')
    expect(visible(card(html, 'Your window today'))).toContain('Good 2p–4p')
  })

  it('names the hour’s top cause when it is not in good hours, from the readings, never the number', () => {
    const conditions = redRockScore()
    const now = readingHour(58, { held_back_by: ['humidity', 'cold'] })
    const text = visible(hero(overview({ conditions: ok({ ...conditions, readings: { ...conditions.readings!, now } }) })))
    expect(text).toContain('Humidity now Good from 2 PM, 3 hours.')
  })

  it('says Climbable now only inside the good hours and at a good score', () => {
    const conditions = redRockScore()
    const inside = { ...conditions.readings!.today!, window: { ...conditions.readings!.today!.window!, from: `${TODAY}T20:00:00.000Z`, hours: 4 } }
    const at = (score: number) =>
      visible(hero(overview({ conditions: ok({ ...conditions, readings: { ...conditions.readings!, now: readingHour(score), today: inside } }) })))
    expect(at(66)).toContain('Climbable now Good 1 PM to 4 PM, 4 hours.')
    // A reading under the good line never headlines Climbable, whatever the window says.
    expect(at(58)).not.toContain('Climbable')
    expect(at(58)).toContain('Good 1 PM to 4 PM, 4 hours.')
  })

  it('reads a window already over as none left, in the hero and on the window card', () => {
    const conditions = redRockScore()
    // 13:00-16:00Z is 6am-9am locally, over by 1pm.
    const past = { ...conditions.readings!.today!, window: { ...conditions.readings!.today!.window!, from: `${TODAY}T13:00:00.000Z`, to: `${TODAY}T16:00:00.000Z` } }
    const scoredTo = (last: number): HourlySeries => ({
      ...hourlySeries,
      readings: {
        ...hourlySeries.readings,
        unavailable_reason: null,
        hours: hourlySeries.hours.slice(0, last + 1).map((h) => readingHour(40, { valid_at: h.valid_at })),
      },
    })
    const read = (last: number): string =>
      overview({ conditions: ok({ ...conditions, readings: { ...conditions.readings!, today: past } }), hourly: scoredTo(last) })
    const html = read(23)
    expect(visible(hero(html))).toContain('No good hours left today.')
    expect(visible(card(html, 'Your window today'))).toContain('No good hours left')
    expect(visible(html)).not.toMatch(/6 AM|6a–9a/)
    // WEB-10: the forecast stops at 3 PM, so whether a later hour is good is not known.
    const cut = read(15)
    expect(visible(cut)).not.toContain('No good hours left')
    expect(visible(cut)).not.toMatch(/6 AM|6a–9a/)
  })

  it('says snow on the ground beside Dry, and only beside Dry (owner, 2026-12-22)', () => {
    const conditions = redRockScore()
    const rock = (over: Partial<HourlyReading>) =>
      visible(hero(overview({ conditions: ok({ ...conditions, readings: { ...conditions.readings!, now: readingHour(58, over) } }) })))
    expect(rock({ held_back_by: ['snow'] })).toContain('Rock Dry, snow on ground')
    expect(rock({ held_back_by: ['heat'] })).toContain('Rock Dry Air')
    expect(rock({ held_back_by: ['wet_rock', 'snow'], rock: { level: 'wet', qualified: true } })).toContain('Rock Wet Air')
  })

  describe('radar rain now (#313)', () => {
    const radar = (rate: number | null, validAt = `${TODAY}T20:06:00.000Z`): RainNow => ({
      valid_at: validAt,
      places: [{ location_id: redRock.id, rate_mm_h: rate }],
    })

    it('names the band, the rate and the radar time on the crag’s clock', () => {
      expect(visible(hero(overview({ rainNow: radar(2.9) })))).toContain('Raining now · moderate, 0.11 in/hr · radar 1:06pm')
    })

    it('heads the verdict Raining now on radar rain, never the hour’s cause; drizzle does not', () => {
      expect(visible(hero(overview({ rainNow: radar(2.9) })))).toContain('Raining now Good from 2 PM, 3 hours.')
      expect(visible(hero(overview({ rainNow: radar(0.3) })))).toContain('Not in good hours')
    })

    it('says Drizzle below the line that zeroes the score', () => {
      expect(visible(hero(overview({ rainNow: radar(0.3) })))).toContain('Drizzle now · 0.01 in/hr · radar 1:06pm')
    })

    it.each([
      ['no radar answer', undefined],
      ['no recent frame', null],
      ['nothing falling', radar(0)],
      ['no radar coverage', radar(null)],
      ['a frame older than 15 minutes', radar(2.9, `${TODAY}T19:54:00.000Z`)],
      ['another place’s rain', { valid_at: `${TODAY}T20:06:00.000Z`, places: [{ location_id: 'other', rate_mm_h: 9 }] }],
    ])('says nothing for %s — never "not raining"', (_name, rainNow) => {
      const h = hero(overview({ rainNow }))
      expect(h).not.toContain('data-rain-now')
      expect(visible(h)).not.toMatch(/Raining|Drizzle|radar/)
    })

    it('shows under a Severe+ alert too: rain is not a score', () => {
      expect(visible(hero(overview({ rainNow: radar(9), alerts: alertsOk([heatWarning]) })))).toContain('Raining now · heavy')
    })
  })

  it('gives the weather in imperial units', () => {
    const html = overview()
    expect(visible(hero(html))).toContain('103°F')
    expect(visible(card(html, 'Before you go'))).toContain('Wind gusts 20 mph Under 25 mph all day')
  })

  it('never renders the old ladder word or the retired five-component score', () => {
    const html = overview({ forecast: ok([day(TODAY, { score: 80 } as Partial<ForecastSnapshot>), day(TOMORROW)]) })
    expect(html).not.toContain('Dry, settled')
    expect(html).not.toContain('>80<')
  })

  // Owner, 2026-10-29: a warning sits beside the score, never in place of it.
  it('keeps the number under a Severe+ alert, with the alert in its banner above', () => {
    const html = overview({ alerts: alertsOk([heatWarning]) })
    const h = hero(html)
    expect(h).toContain('>58<')
    expect(visible(h)).not.toContain('Score hidden')
    expect(visible(h)).toContain('Rock Dry')
    expect(html.indexOf('Extreme Heat Warning')).toBeLessThan(html.indexOf('<h1'))
  })

  it('shows the readings and the number when the alerts query failed, and says it failed', () => {
    const html = overview({ alerts: { data: undefined, isError: true } })
    expect(hero(html)).toContain('>58<')
    expect(html).toContain('load alerts')
  })

  it('offers Rock right now? under the hero at a crag, and nowhere at a city or without a reading (#766)', () => {
    const words = /Rock right now\? Dry Damp Wet Icy/
    expect(visible(overview())).toMatch(words)
    // One wall's rock: never Mixed.
    expect(visible(overview())).not.toMatch(/Rock right now\?[^.]*Mixed/)
    expect(visible(overview({ isClimbingLocation: false, location: { ...redRock, is_climbing_location: false, rock_type: null } }))).not.toContain(
      'Rock right now?',
    )
    expect(visible(overview({ conditions: { data: null, isPending: false, isError: false, refetch: () => {} } }))).not.toContain('Rock right now?')
  })

  it('treats a 200 with data: null as "no conditions today", not as an error', () => {
    const html = overview({ conditions: { data: null, isPending: false, isError: false, refetch: () => {} } })
    expect(hero(html)).toContain('No conditions for today yet.')
    expect(html).not.toContain('Too far out to score')
  })

  it('says the conditions call failed rather than showing a number, with no status code', () => {
    const html = overview({ conditions: { data: undefined, isPending: false, isError: true, refetch: () => {} } })
    expect(hero(html)).toContain('load conditions. Tap to retry.')
    expect(html).not.toContain('Request failed')
    expect(visible(html)).not.toMatch(/\b(401|404|500|503)\b/)
  })

  it('never states a climbing opinion', () => {
    expect(overview({ alerts: alertsOk([heatWarning]) })).not.toMatch(/go climb|don't climb|looks great|good to go/i)
  })
})

describe('DetailView — the Today sections', () => {
  it('is the hero, then Your window today, Best part of the day and Before you go (owner, 2026-12-09)', () => {
    const html = overview()
    const titles = [...html.matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1])
    expect(titles).toEqual(['Your window today', 'Best part of the day', 'Before you go'])
    expect(html).not.toMatch(/>Next days<|>Right now<|>Today</)
    // Friction's estimate note lives on How the score works, on Profile.
    expect(html).not.toContain(FRICTION_MECHANISM)
    expect(visible(html)).not.toMatch(/Rock vs dew point|drying table/)
    // 48.2 °C is 119 °F; a modelled rock temperature must not print.
    expect(visible(html)).not.toContain('119°')
  })

  it('says Sun — on flat ground when no sun was answered, never No sun', () => {
    const text = visible(card(overview(), 'Your window today'))
    expect(text).toContain('Sun — on flat ground')
    expect(text).not.toMatch(/No sun|None/)
  })

  it('gives a part of the day with an unread hour no score, never the worst of the rest', () => {
    const text = visible(card(overview(), 'Best part of the day'))
    expect(text).toContain('Afternoon — no reading · now')
  })

  it('names the next likely rain from the ensemble’s wet share in the Rain tile', () => {
    const wet = { ...hourlySeries, hours: hourlySeries.hours.map((h, i) => ({ ...h, precip_chance_pct: i >= 30 ? 60 : 2 })) }
    expect(visible(card(overview({ hourly: wet }), 'Before you go'))).toContain('Rain None today 2% chance now · Next Wed 60%')
  })

  it('dates the end of a dry outlook, so a weekday a week out never reads as yesterday', () => {
    expect(visible(card(overview(), 'Before you go'))).toContain('None likely through Wed 8/26')
  })

  it('names the air model the figures came from under the Hourly link', () => {
    const text = visible(overview())
    expect(text).toContain('Every hour, in Hourly Air: GFS')
  })

  it('says the forecast failed, since today’s date comes from it', () => {
    const html = overview({ forecast: { data: undefined, isPending: false, isError: true, refetch: () => {} } })
    expect(html).toContain('load the forecast.')
  })
})

describe('DetailView — Why it is N', () => {
  const at = (h: number) => new Date(Date.parse(`${TODAY}T20:00:00.000Z`) + h * HOUR_MS).toISOString()
  /** Humidity and cold now; humidity stops being named at 3pm local, cold never in the run. */
  const held = (model: string | null = 'gfs_seamless', extra: readonly string[] = []): Over => {
    const limits = (xs: string[]) => [...xs, ...extra] as ScoreLimit[]
    const readings = [
      readingHour(58, { valid_at: at(0), held_back_by: limits(['humidity', 'cold']) }),
      readingHour(60, { valid_at: at(1), held_back_by: limits(['humidity', 'cold']) }),
      readingHour(66, { valid_at: at(2), held_back_by: limits(['cold']) }),
    ]
    const conditions = redRockScore()
    return {
      conditions: ok({ ...conditions, readings: { ...conditions.readings!, now: readings[0]! } }),
      hourly: {
        ...hourlySeries,
        model,
        readings: { model: 'gfs_seamless', unavailable_reason: null, hours: readings, days: [] },
      },
    }
  }

  it('is its own card, titled for the hour’s score, biggest cost first', () => {
    const html = overview(held())
    expect(html).not.toContain('<details')
    const text = visible(card(html, 'Why it is 58'))
    expect(text).toContain('Biggest cost first')
    expect(text.indexOf('Humidity')).toBeLessThan(text.indexOf('Cold'))
  })

  it('gives each cause its figure, its rule, its meaning and when it eases, never a penalty size', () => {
    const text = visible(card(overview(held()), 'Why it is 58'))
    expect(text).toContain('Humidity dew point 28°F Points come off once the dew point is above 54°F.')
    // 22:00Z is 3pm at Red Rock.
    expect(text).toContain('Eases ≈ 3pm, when the dew point drops to 28°F')
    expect(text).not.toMatch(/\d+ (pts|points)/)
  })

  it('is gone once the score’s hour is past, so no ease behind the reader is a forecast', () => {
    vi.setSystemTime(NOW + 4 * HOUR_MS)
    const text = visible(overview(held()))
    expect(text).toContain('Earlier score')
    expect(text).not.toMatch(/Why it is|Eases/)
  })

  it('omits an eases the run does not reach', () => {
    const text = visible(card(overview(held()), 'Why it is 58'))
    expect(text).toContain('Cold')
    expect(text.match(/Eases/g)).toHaveLength(1)
  })

  it('skips condensation from an API older than 2026-11-27 rather than printing undefined', () => {
    const text = visible(card(overview(held('gfs_seamless', ['condensation'])), 'Why it is 58'))
    expect(text).not.toContain('undefined')
    expect(text).not.toContain('Condensation')
  })

  it('prints no dew point beside the rule when the weather columns are another model’s', () => {
    const text = visible(card(overview(held('icon_seamless')), 'Why it is 58'))
    expect(text).not.toContain('dew point 28°F')
    expect(text).toContain('Eases ≈ 3pm')
    expect(text).not.toContain('when the dew point')
  })

  it('links to How the score works on Profile', () => {
    expect(card(overview(held()), 'Why it is 58')).toMatch(/href="\/profile#score"[^>]*>How the score works ›/)
  })

  it('says nothing costs points when the readings name no cause', () => {
    const conditions = redRockScore()
    const now = readingHour(100, { held_back_by: [] })
    const html = overview({ conditions: ok({ ...conditions, readings: { ...conditions.readings!, now } }) })
    expect(visible(card(html, 'Why it is 100'))).toContain('Nothing is costing this hour points.')
  })

  it('is absent when the readings carry no order, an older API', () => {
    expect(overview()).not.toMatch(/>Why it is/)
  })
})

describe('DetailView — sun and shade walls (#445)', () => {
  const T = `${TODAY}T20:00:00.000Z`
  const wall = (name: string, score: number | null, inSun: boolean, dayScore: number | null = score): WallReadings => ({
    name,
    aspect_deg: 180,
    tree_shaded: false,
    hours: [{ valid_at: T, score, in_sun: inSun }],
    days: [{ local_date: TOMORROW, score: dayScore, sun_hours: inSun ? 5 : 0 }],
  })
  const withWalls = (walls: WallReadings[]): Over => ({
    hourly: { ...hourlySeries, readings: { model: 'gfs_seamless', unavailable_reason: null, hours: [], days: [], walls } },
  })

  it('puts the best wall in sun and in shade on one tappable line under the hero, the crag’s score unchanged', () => {
    const h = visible(hero(overview(withWalls([wall('Winter Wall', 20, true), wall('Large Roof', 100, false)]))))
    expect(h).toContain('Winter Wall 20 · ◐ Large Roof 100')
    expect(h).toContain('Score at 1pm')
    expect(hero(overview(withWalls([wall('Winter Wall', 20, true), wall('Large Roof', 100, false)])))).toContain('aria-haspopup="dialog"')
  })

  it('is one quiet line within ten points (rule 1)', () => {
    const h = visible(hero(overview(withWalls([wall('Winter Wall', 92, true), wall('Large Roof', 100, false)]))))
    expect(h).toContain('Sun and shade walls alike')
    expect(h).not.toContain('Winter Wall')
  })

  it('prints a gap for a withheld group, never the other group’s number', () => {
    const h = visible(hero(overview(withWalls([wall('Winter Wall', null, true), wall('Large Roof', 100, false)]))))
    expect(h).toContain('Not scored — · ◐ Large Roof 100')
  })

  it('draws nothing for a crag without walls, or an older API', () => {
    expect(visible(hero(overview()))).not.toContain('◐')
    expect(visible(hero(overview(withWalls([]))))).not.toContain('◐')
  })
})

describe('DetailView — the Crag tab’s walls (#713)', () => {
  // The default climbing hours, 8 AM through the 6 PM hour local (UTC−7): 15:00Z to 01:00Z, both included.
  const climbing = Array.from({ length: 11 }, (_, i) => new Date(Date.parse(`${TODAY}T15:00:00.000Z`) + i * HOUR_MS).toISOString())
  const guide: Guidebook = {
    snapshot_date: TODAY,
    crag: { id: 'c', name: 'Red Wing', path: [], lat: 0, lon: 0, mp_id: null, route_count: 0 },
    walls: [{ id: 'ob-1', name: 'Back Forty', lat: null, lon: null, mp_id: null, routes: [], ordered: false }],
  }
  const mine: Wall = {
    id: 'w-1',
    locationId: 'loc',
    name: 'Harvest Moon',
    aspectDeg: 45,
    aspectSource: 'manual',
    angleDeg: 0,
    angleBand: 'vertical',
    routeCount: null,
    createdAt: '2026-08-01T00:00:00.000Z',
  }
  const cragTab = (
    watched: WallKey[] | null | undefined,
    margins: (number | null)[] | null,
    hourlyLoading = false,
    location: typeof redRock = redRock,
    pickedDay: string | null = null,
  ) => {
    const hours = margins === null ? [] : climbing.map((valid_at, i) => readingHour(70, { valid_at, shade_margin_c: margins[i] ?? null }))
    const hourly: HourlySeries = {
      ...hourlySeries,
      readings: { model: 'gfs_seamless', unavailable_reason: null, hours, days: [] },
    }
    return renderInRouter(
      <DetailView
        isClimbingLocation
        location={location}
        forecast={ok([day(TODAY), day(TOMORROW)])}
        alerts={alertsOk([])}
        conditions={ok(redRockScore())}
        walls={[mine]}
        crag={{
          locationId: 'loc',
          guidebook: { data: guide, isPending: false, isError: false },
          watched,
          feedback: { data: [], isPending: false, isError: false, refetch: () => {} },
          day: pickedDay,
          onPickDay: () => {},
          openWall: null,
          onOpenWall: () => {},
          onUp: () => {},
        }}
        hourly={{
          ...(hourlyLoading ? { ...ok(undefined), isPending: true } : ok(hourly)),
          tabs: {
            active: 'crag',
            onTabChange: () => {},
            selectedDate: TODAY,
            onSelectDate: () => {},
            readMs: null,
            onRead: () => {},
            panelId: 'panel',
          },
        }}
      />,
    )
  }
  const near = [5, 0.5, 5, 5, 5, 5, 5, 5, 5, 5, 5]

  it('lists an OpenBeta wall under No face measured, and the reader’s own wall under Your walls marked Yours, each a row that opens', () => {
    const html = cragTab([], near)
    const text = visible(html)
    expect(text).toMatch(/No face measured\s+Back Forty/)
    expect(text).toMatch(/Your walls\s+Harvest Moon Yours/)
    // "Your walls" does not say why there is no bar, so the row does.
    expect(text).toMatch(/Harvest Moon Yours faces NE · Sun not measured/)
    // One heading per group, never the old line repeated on every row.
    expect(text).not.toContain('No face measured here')
    expect(html.match(/data-crag-wall/g)).toHaveLength(2)
    expect(text).toContain('+ Add a wall')
  })

  it('prints the damp word only on a watched wall, the day’s worst climbing hour', () => {
    const text = visible(cragTab(['own:w-1'], near))
    expect(text).toMatch(/Harvest Moon Yours[^]*Could be damp/)
    expect(text.match(/Could be damp/g)).toHaveLength(1)
    expect(text).not.toMatch(/Back Forty[^]*Could be damp[^]*Your walls/)
    expect(visible(cragTab([], near))).not.toContain('Could be damp')
  })

  it('says No reading, never No condensation, when a climbing hour is missing its margin', () => {
    const gap = [5, 5, null, 5, 5, 5, 5, 5, 5, 5, 5]
    const text = visible(cragTab(['own:w-1'], gap))
    expect(text).toMatch(/Harvest Moon Yours[^]*No reading/)
    expect(text).not.toContain('No condensation')
  })

  it('says No reading on a watched wall while the forecast is not in, never a bare row', () => {
    const text = visible(cragTab(['own:w-1'], near, true))
    expect(text).toMatch(/Harvest Moon Yours[^]*No reading/)
    expect(visible(cragTab([], near, true))).not.toContain('No reading')
  })

  it('runs area, day, sun dial, walls, routes, grades, the rock, then About this rock closed (WT6 UI Fix, owner 2026-12-06)', () => {
    const html = cragTab([], near)
    const text = visible(html)
    const at = (s: string) => text.indexOf(s)
    expect(at('OpenBeta area')).toBeLessThan(at('Today'))
    expect(at('Sunrise')).toBeGreaterThan(at('Today'))
    expect(at('Walls')).toBeGreaterThan(at('Sunset'))
    expect(at('The rock')).toBeGreaterThan(at('Walls'))
    expect(at('About this rock')).toBeGreaterThan(at('The rock'))
    expect(html).toContain('role="slider"')
    // Nothing the Overview and Precip carry: no dryness, no drying clock, no air or dew.
    expect(text).not.toMatch(/Dryness|dries in|Condensation|dew point/)
    expect(text).not.toContain('Rearrange cards')
    expect(html).toMatch(/<details class="wt6-why"(?![^>]*open)><summary[^>]*><span[^>]*><span[^>]*>About this rock/)
    // A snapshot with no routes counts none and draws no grades, rather than printing 0.
    expect(text).not.toMatch(/Routes \d|Grades/)
  })

  it('withholds the dial until /hourly gives the crag’s clock, and keeps the walls', () => {
    const html = cragTab([], near, true)
    expect(html).not.toContain('role="slider"')
    expect(visible(html)).toContain('Walls')
  })

  it('groups a confirmed crag’s faces by the day’s sun, under a heading that says it is terrain only', () => {
    const redWing = { ...redRock, known_crag: 'red-wing' }
    const august = visible(cragTab([], near, false, redWing))
    expect(august).toContain('Sun from terrain only')
    // The skyline is bare earth, so in August the north faces take morning sun, each with its bar's hours.
    expect(august).toMatch(/In sun\s+Annadonia Area \d+:\d\d AM – \d+:\d\d [AP]M faces NNE/)
    expect(august).not.toContain('In shade all day')
    // In December the sun never clears the bluff for them. A day past the six buttons is added, picked.
    const december = cragTab([], near, false, redWing, '2026-12-21')
    expect(visible(december)).toMatch(/In shade all day\s+Annadonia Area No sun faces NNE/)
    expect(december).toMatch(/aria-pressed="true"[^>]*aria-label="Mon, Mon 21"/)
  })

  it('says the watches failed rather than drawing every wall unwatched', () => {
    expect(visible(cragTab(null, near))).toContain('Couldn’t load which walls you watch for damp.')
  })
})

describe('DetailView — sources', () => {
  it('names the sources the response reports, not a hardcoded list', () => {
    const html = overview({ alerts: alertsOk([heatWarning]) })
    expect(html).toContain('Open-Meteo · GFS, ECMWF')
    expect(html).toContain('NWS')
  })

  it('does not claim NWS when no alert is being shown', () => {
    expect(overview()).not.toContain('NWS')
  })

  it('names the sun skylines only at a crag the owner confirmed sun at', () => {
    expect(overview({ location: { ...redRock, known_crag: 'red-wing' } })).toContain('USGS 3DEP lidar and AWS Terrarium terrain')
    expect(overview({ location: { ...redRock, known_crag: 'taylors-falls' } })).not.toContain('USGS')
    expect(overview()).not.toContain('USGS')
  })
})

describe('DetailView — a non-climbing location', () => {
  it('shows no score, no breakdown and no drying story', () => {
    const html = overview({ isClimbingLocation: false, location: { ...redRock, is_climbing_location: false, rock_type: null } })
    const text = visible(html)
    expect(html).not.toContain('>58<')
    expect(text).not.toMatch(/Dryness|Why it is|drying|How the score works/)
    // The hour's air takes the figure, with the day's high and low beside it.
    expect(text).toContain('Air now')
    expect(text).toContain('High 103° · Low 79°')
  })
})

describe('DetailView — partial and missing data', () => {
  it('renders an em dash rather than 32°F when values are null', () => {
    const blank = { ...hourlySeries, hours: hourlySeries.hours.map((h) => ({ ...h, temp_c: null, wind_kmh: null, wind_gust_kmh: null, humidity_pct: null, dewpoint_c: null })) }
    const html = overview({
      isClimbingLocation: false,
      hourly: blank,
      forecast: ok([day(TODAY, { temp_c_max: null, temp_c_min: null, wind_kmh_max: null, humidity_pct: null })]),
    })
    expect(html).not.toContain('32°')
    expect(visible(html)).not.toMatch(/(^|[^0-9])0 mph/)
    expect(html).toContain('—')
  })

  it('says today has no reading rather than relabelling tomorrow', () => {
    const html = overview({ isClimbingLocation: false, forecast: ok([day(TOMORROW), day(DAY_AFTER)]) })
    expect(html).toContain('No reading for today yet.')
  })

  it('shows the seven days alone without hourly data', () => {
    const html = renderInRouter(<DetailView isClimbingLocation={false} forecast={ok([day(TODAY)])} />)
    expect(html).toMatch(/<h2[^>]*>Seven days</)
    expect(html).not.toContain('data-hero')
  })
})

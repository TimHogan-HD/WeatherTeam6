import { afterEach, describe, expect, it } from 'vitest'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClientProvider, QueryObserver, onlineManager, type QueryClient } from '@tanstack/react-query'
import type { Conditions, ForecastSnapshot, Location, Trip, WeatherAlert } from '@weatherteam6/types'
import { createQueryClient } from '../lib/queryClient.js'
import { alertsFailed } from '../lib/forecast.js'
import { TripEdit } from '../routes/Trips.js'
import { LIST_KEY } from '../hooks/useWeather.js'
import { DataAge, DataAgeLine } from './DataAge.js'
import { LocationCard } from './LocationCard.js'

const render = (client: QueryClient, node: ReactNode, path = '/') =>
  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>
    </QueryClientProvider>,
  )

/** An answer in hand whose refetch then failed: React Query keeps the data beside the error. */
function holdFailed(client: QueryClient, key: readonly unknown[], data: unknown, updatedAt: number): void {
  client.setQueryData(key, data, { updatedAt })
  client.getQueryCache().find({ queryKey: key, exact: true })?.setState({ status: 'error', error: new Error('500') })
}

const location = {
  id: 'a',
  name: 'Taylors Falls',
  is_climbing_location: true,
  rock_type: 'basalt',
  alerts_checked_at: new Date().toISOString(),
} as unknown as Location

const conditionsAt = (validAt: number): Conditions =>
  ({
    location_id: 'a',
    forecast_date: new Date(validAt).toISOString().slice(0, 10),
    readings: {
      model: 'gfs_seamless',
      unavailable_reason: null,
      utc_offset_seconds: 0,
      now: {
        valid_at: new Date(validAt).toISOString(),
        rock: { level: 'dry', qualified: true },
        friction: { level: 'good', condensing: false, qualified: true },
        score: 82,
        t_surface_c: null,
        condensation_margin_c: null,
      },
      today: null,
    },
  }) as unknown as Conditions

function card(readingAgeMs: number): string {
  const client = createQueryClient()
  const at = Date.now() - readingAgeMs
  holdFailed(client, ['conditions', 'a'], conditionsAt(at), at)
  holdFailed(client, ['forecast', 'a'], [] as ForecastSnapshot[], at)
  client.setQueryData(['alerts', 'a'], [] as WeatherAlert[])
  return render(client, <LocationCard location={location} remembered={undefined} listSettled onOpen={() => undefined} index={0} />)
}

afterEach(() => onlineManager.setOnline(true))

describe('a card whose refresh failed', () => {
  it('keeps the score it holds', () => {
    const html = card(0)
    expect(html).toContain('82')
    expect(html).toContain('>now<')
    expect(html).not.toContain('Couldn&#x27;t load')
  })

  it('stops calling the score now once its hour is past', () => {
    const html = card(3 * 3_600_000)
    expect(html).toContain('82')
    expect(html).not.toContain('>now<')
    expect(html).toMatch(/\d+ [AP]M</)
  })
})

describe('alertsFailed', () => {
  const warning = { id: 'w' } as WeatherAlert
  it('keeps a held warning, and never reads a held empty list as no warnings', () => {
    expect(alertsFailed({ data: [warning], isError: true })).toBe(false)
    expect(alertsFailed({ data: [], isError: true })).toBe(true)
    expect(alertsFailed({ data: undefined, isError: true })).toBe(true)
    expect(alertsFailed({ data: [], isError: false })).toBe(false)
  })
})

describe('the trip form', () => {
  it('stays up when the trip’s refresh fails, so what was typed is not lost', () => {
    const client = createQueryClient()
    holdFailed(
      client,
      ['trip', 't'],
      { id: 't', name: 'Red Wing weekend', startDate: '2026-12-26', endDate: '2026-12-27', locations: [] } as unknown as Trip,
      Date.now(),
    )
    const html = render(
      client,
      <Routes>
        <Route path="/trips/:tripId/edit" element={<TripEdit />} />
      </Routes>,
      '/trips/t/edit',
    )
    expect(html).toContain('value="Red Wing weekend"')
    expect(html).not.toContain('Couldn&#x27;t load the trip')
  })
})

describe('DataAgeLine', () => {
  const line = (props: Partial<Parameters<typeof DataAgeLine>[0]>) =>
    renderToStaticMarkup(<DataAgeLine online age={null} retrying={false} onRetry={() => undefined} {...props} />)

  it('is absent while nothing failed', () => {
    expect(line({})).toBe('')
  })

  it('dates what is held and offers one retry', () => {
    expect(line({ age: 'From 2 h ago' })).toContain('Couldn’t update. From 2 h ago. Tap to retry.')
    expect(line({ age: 'From 2 h ago', retrying: true })).toContain('Trying again…')
  })

  it('still says the update failed when the age cannot be read', () => {
    expect(line({ age: '' })).toContain('Couldn’t update. Tap to retry.')
  })

  it('says offline, with an age only when something is held', () => {
    expect(line({ online: false, age: 'From 2 h ago' })).toContain('Offline. From 2 h ago')
    expect(line({ online: false })).toContain('>Offline<')
  })

  it('stays while the cards’ queries are switched off for the list’s own retry', () => {
    const client = createQueryClient()
    holdFailed(client, ['conditions', 'a'], {}, Date.now() - 2 * 3_600_000)
    const stopCard = new QueryObserver(client, { queryKey: ['conditions', 'a'], enabled: false }).subscribe(() => undefined)
    const queryFn = () => new Promise<never>(() => undefined)
    const stopList = new QueryObserver(client, { queryKey: LIST_KEY, queryFn }).subscribe(() => undefined)
    expect(render(client, <DataAge />)).toContain('From 2 h ago. Trying again…')
    stopList()
    stopCard()
  })

  it('says nothing of a closed tab’s query, which is not on screen and a tap cannot reach', () => {
    const client = createQueryClient()
    holdFailed(client, ['rain-gauges', 'a'], {}, Date.now() - 3 * 3_600_000)
    const stop = new QueryObserver(client, { queryKey: ['rain-gauges', 'a'], enabled: false }).subscribe(() => undefined)
    expect(render(client, <DataAge />)).toBe('')
    onlineManager.setOnline(false)
    expect(render(client, <DataAge />)).toContain('>Offline<')
    stop()
  })

  it('follows the query client’s own word on the network', () => {
    onlineManager.setOnline(false)
    expect(render(createQueryClient(), <DataAge />)).toContain('Offline')
  })
})

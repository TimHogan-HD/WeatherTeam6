import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Location } from '@weatherteam6/types'
import { LocationIdentity } from './LocationIdentity.js'

/**
 * The wall strip, which is the half of this card that can make a claim the
 * database does not support.
 *
 * The facts grid above it is covered through `DetailView.test.tsx`; these are
 * about the walls, because `walls.angle_deg` has two possible conventions and
 * only one of them is the one the score reads.
 */

function location(over: Partial<Location> = {}): Location {
  return {
    id: 'loc',
    user_id: 'user',
    name: 'Red Rock Canyon',
    lat: 36.1358,
    lon: -115.4275,
    elevation_m: 1140,
    rock_type: 'sandstone',
    aspect: 'N',
    cliff_angle: 8,
    asos_station: 'KVGT',
    timezone: 'America/Los_Angeles',
    is_climbing_location: true,
    created_at: '2026-08-01T00:00:00.000Z',
    ...over,
  } as Location
}

describe('LocationIdentity — no wall strip (#713)', () => {
  it('lists no walls: the reader’s own are rows in the Crag tab’s Walls card', () => {
    const html = renderToStaticMarkup(<LocationIdentity location={location()} />)
    expect(html).not.toContain('Walls')
  })
})

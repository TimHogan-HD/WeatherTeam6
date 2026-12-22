import { describe, expect, it } from 'vitest'
import { pageTitle, screenOf } from './pageTitle.js'

describe('pageTitle', () => {
  it('names the screen before the app', () => {
    expect(pageTitle('Trips')).toBe('Trips · WeatherTeam6')
  })
  it('is the app alone while a screen has no name, and never says it twice', () => {
    expect(pageTitle(null)).toBe('WeatherTeam6')
    expect(pageTitle('')).toBe('WeatherTeam6')
    expect(pageTitle('WeatherTeam6')).toBe('WeatherTeam6')
  })
})

describe('screenOf', () => {
  it('keeps a trip one screen across its crags', () => {
    expect(screenOf('/trips/a/crag/b')).toBe(screenOf('/trips/a'))
    expect(screenOf('/trips/a/crag/b')).toBe(screenOf('/trips/a/crag/c'))
  })
  it('tells other screens apart', () => {
    expect(screenOf('/location/a')).not.toBe(screenOf('/location/b'))
    expect(screenOf('/trips/a/edit')).not.toBe(screenOf('/trips/a'))
    expect(screenOf('/location/a/wall/w')).not.toBe(screenOf('/location/a'))
  })
})

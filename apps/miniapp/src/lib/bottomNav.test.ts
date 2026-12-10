import { describe, expect, it } from 'vitest'
import { arrivalScrollY, barGivesWay, sectionFor } from './bottomNav.js'

describe('barGivesWay', () => {
  it('sends the bar away on a saved location, where its dock takes over', () => {
    expect(barGivesWay('/location/abc')).toBe(true)
    expect(barGivesWay('/location/abc/')).toBe(true)
    expect(barGivesWay('/location/abc/wall/w1')).toBe(true)
    expect(barGivesWay('/location/abc/wall/w1/route/r1')).toBe(true)
  })

  it('keeps the bar everywhere else under it', () => {
    expect(barGivesWay('/')).toBe(false)
    expect(barGivesWay('/location/abc/edit')).toBe(false)
    expect(barGivesWay('/location/abc/wall/w1/extra')).toBe(false)
    expect(barGivesWay('/trips/t1/crag/abc')).toBe(false)
    expect(barGivesWay('/map')).toBe(false)
  })
})

describe('arrivalScrollY', () => {
  it('returns the list to where it was left, however the reader comes back', () => {
    expect(arrivalScrollY('/', 'PUSH', 840)).toBe(840)
    expect(arrivalScrollY('/', 'POP', 840)).toBe(840)
    expect(arrivalScrollY('/profile', 'PUSH', 120)).toBe(120)
  })

  it('opens any other screen at its top unless the reader went back to it', () => {
    expect(arrivalScrollY('/location/abc/wall/w1', 'PUSH', 600)).toBe(0)
    expect(arrivalScrollY('/location/abc', 'REPLACE', 600)).toBe(0)
    expect(arrivalScrollY('/location/abc', 'POP', 600)).toBe(600)
  })

  it('opens a screen never scrolled at its top', () => {
    expect(arrivalScrollY('/', 'POP', undefined)).toBe(0)
  })
})

describe('sectionFor', () => {
  it('puts the list, a location and its guidebook screens under Conditions', () => {
    expect(sectionFor('/')).toBe('conditions')
    expect(sectionFor('/location/abc')).toBe('conditions')
    expect(sectionFor('/location/abc/wall/w/route/r')).toBe('conditions')
  })

  it('names each other section by its own route', () => {
    expect(sectionFor('/map')).toBe('map')
    expect(sectionFor('/trips')).toBe('trips')
    expect(sectionFor('/trips/abc/crag/def')).toBe('trips')
    expect(sectionFor('/profile')).toBe('profile')
  })

  it('does not match a route that only shares a prefix', () => {
    expect(sectionFor('/mapping')).toBe('conditions')
  })

  /** Tasks you finish and leave carry their own back control and no bar. */
  it('shows no bar over the add flow, feedback or a location editor', () => {
    expect(sectionFor('/add')).toBeNull()
    expect(sectionFor('/feedback')).toBeNull()
    expect(sectionFor('/location/abc/edit')).toBeNull()
    expect(sectionFor('/trips/new')).toBeNull()
    expect(sectionFor('/welcome')).toBeNull()
    expect(sectionFor('/trips/abc/edit')).toBeNull()
    expect(sectionFor('/trips/abc')).toBe('trips')
  })

  it('keeps the bar on a guidebook screen whose ids merely contain "edit"', () => {
    expect(sectionFor('/location/abc/wall/edit')).toBe('conditions')
  })
})

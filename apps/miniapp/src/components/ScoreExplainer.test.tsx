import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DRYING_HOURS_CAVEAT, WHY_TITLE } from '@weatherteam6/types'
import { DryingComet } from './DryingComet.js'
import { ScoreExplainer, ScoreExplainerParts, SCORE_EXPLAINER_ID, SCORE_EXPLAINER_PATH } from './ScoreExplainer.js'
import { bestRun, dryingSpan } from './ScoreExplainerCharts.js'

describe('ScoreExplainer', () => {
  it('draws the reader’s own range on the grip band', () => {
    const html = renderToStaticMarkup(<ScoreExplainer rangeF={{ low: 35, high: 65 }} />)
    expect(html).toContain('Grip is full from 35°F to 65°F')
    expect(html).toContain('>65°F<')
  })

  it('draws no grip band while the range is unknown, rather than a default as the reader’s', () => {
    const html = renderToStaticMarkup(<ScoreExplainer rangeF={null} />)
    expect(html).not.toContain('Grip is full from')
    expect(html).not.toContain('60°F<')
  })

  it('states the model’s own rules, from the pinned facts', () => {
    const html = renderToStaticMarkup(<ScoreExplainer rangeF={null} />)
    expect(html).toContain('Condensation doesn’t count')
    expect(html).not.toMatch(/\d+% off the score/)
    expect(html).toContain('dew point over 54°F')
    expect(html).toContain('best 3 hours in a row inside your climbing hours, 8am to 6pm unless you change them on Profile')
    expect(html).toContain('scoring 60 or more')
    expect(html).toContain('0.4&quot; or more needs the')
    // Decision 8: today loses its score while climbing hours are left, so it says when.
    expect(html).toContain('once fewer than 3 climbing hours are left it has no score (from 5pm on those hours)')
  })

  it('picks the crag’s own rock out of the drying chart, adding it when it is not an example', () => {
    const html = renderToStaticMarkup(<ScoreExplainerParts rangeF={null} rockType="quartzite" />)
    expect(html).toContain('Quartzite (here)')
    expect(html).toContain('Quartzite 1 to 6 hours')
  })

  it('names no rock as the crag’s on Profile, or for an unknown rock', () => {
    expect(renderToStaticMarkup(<ScoreExplainer rangeF={null} />)).not.toContain('(here)')
    expect(renderToStaticMarkup(<ScoreExplainerParts rangeF={null} rockType="unknown" />)).not.toContain('(here)')
  })

  it('names the crag’s own card by the title that card prints (UX-06)', () => {
    const html = renderToStaticMarkup(<ScoreExplainer rangeF={null} />)
    expect(html).toContain(`${WHY_TITLE}, on a crag’s Today tab`)
    expect(html).not.toContain('Score breakdown')
  })

  it('says beside the drying hours that nobody has measured them, as the Precip tab does (UX-05)', () => {
    expect(renderToStaticMarkup(<ScoreExplainer rangeF={null} />)).toContain(DRYING_HOURS_CAVEAT)
    for (const hours of [null, 12]) {
      const comet = renderToStaticMarkup(<DryingComet hours={hours} rockType="granite" dryness="Dry" noRealRain="No real rain" />)
      expect(comet).toMatch(new RegExp(`aria-label="[^"]*${DRYING_HOURS_CAVEAT}"`))
      expect(comet.split(DRYING_HOURS_CAVEAT)).toHaveLength(3)
    }
  })

  it('is the anchor the measurements panel links to', () => {
    const html = renderToStaticMarkup(<ScoreExplainer rangeF={null} />)
    expect(html).toContain(`id="${SCORE_EXPLAINER_ID}"`)
    expect(SCORE_EXPLAINER_PATH).toBe('/profile#score')
  })
})

describe('dryingSpan', () => {
  it('prints hours under a day, then days, on each bar', () => {
    expect(dryingSpan(1, 6)).toBe('1–6 h')
    expect(dryingSpan(6, 24)).toBe('6 h–1 day')
    expect(dryingSpan(12, 48)).toBe('12 h–2 days')
    expect(dryingSpan(48, 120)).toBe('2–5 days')
    expect(renderToStaticMarkup(<ScoreExplainerParts rangeF={null} />)).toContain('>1–6 h<')
  })
})

describe('bestRun', () => {
  it('takes the run whose worst hour is highest, not the run with the best hour', () => {
    // 95 sits in a run whose worst is 62; 85-92-88 is the better run.
    expect(bestRun([40, 55, 70, 85, 92, 88, 82, 95, 90, 62, 45], 3)).toEqual({ start: 3, score: 85 })
  })

  it('has no run when the day is shorter than one', () => {
    expect(bestRun([90, 90], 3)).toBeNull()
  })
})

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { browserAnswer, isOutside } from './browserTape.js'

const STYLE = 'https://tiles.openfreemap.org/styles/dark'

/** Every URL the recorded style sends the browser to, one tile of each template. */
function urlsOf(style: { sprite: string; glyphs: string; sources: Record<string, { url?: string; tiles?: string[] }> }): string[] {
  const fill = (t: string) => t.replace('{z}', '11').replace('{x}', '496').replace('{y}', '734')
  return [
    `${style.sprite}@2x.json`,
    `${style.sprite}@2x.png`,
    style.glyphs.replace('{fontstack}', 'Noto%20Sans%20Regular').replace('{range}', '0-255'),
    ...Object.values(style.sources).flatMap((s) => [...(s.url === undefined ? [] : [s.url]), ...(s.tiles ?? []).map(fill)]),
  ]
}

describe('the browser half of a replay', () => {
  it('answers everything the recorded basemap style asks for', () => {
    const style = JSON.parse(browserAnswer(STYLE)!.body.toString()) as Parameters<typeof urlsOf>[0]
    const urls = urlsOf(style)
    expect(urls.length).toBeGreaterThanOrEqual(5)
    expect(urls.filter((u) => browserAnswer(u) === null)).toEqual([])
    const planet = JSON.parse(browserAnswer('https://tiles.openfreemap.org/planet')!.body.toString()) as { tiles: string[] }
    expect(browserAnswer(planet.tiles[0]!.replace(/\{[zxy]\}/g, '1'))).not.toBeNull()
  })

  it('answers the stylesheet index.html links, and every face in it', () => {
    let dir = dirname(fileURLToPath(import.meta.url))
    // Stryker runs this from a sandbox under apps/api, so walk up to the repo.
    while (!existsSync(join(dir, 'apps/miniapp/index.html'))) dir = dirname(dir)
    const html = readFileSync(join(dir, 'apps/miniapp/index.html'), 'utf8')
    const link = /https:\/\/fonts\.googleapis\.com\/css2[^"]+/.exec(html)?.[0].replace(/&amp;/g, '&')
    const css = browserAnswer(link!)?.body.toString() ?? ''
    const faces = css.match(/https:[^)]+\.woff2/g) ?? []
    expect(faces).toHaveLength(7)
    expect(faces.filter((u) => browserAnswer(u)?.body.subarray(0, 4).toString() !== 'wOF2')).toEqual([])
  })

  it('answers terrain and radar tiles with images', () => {
    for (const url of [
      'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/11/496/734.png',
      'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/ridge::USCOMP-N0Q-202612161200/7/30/45.png',
    ]) {
      expect(browserAnswer(url)?.body.subarray(1, 4).toString()).toBe('PNG')
    }
  })

  it('has no answer for a host or path the app is not known to use', () => {
    expect(browserAnswer('https://example.com/a.png')).toBeNull()
    expect(browserAnswer('https://s3.amazonaws.com/another-bucket/1/1/1.png')).toBeNull()
    expect(browserAnswer('https://tiles.openfreemap.org/styles/liberty')).toBeNull()
  })

  it('counts only what leaves this machine', () => {
    expect(['http://localhost:5173/', 'http://127.0.0.1:3096/x', 'ws://localhost:5173/', 'blob:http://localhost:5173/a', 'data:,x'].filter(isOutside)).toEqual([])
    expect(isOutside('https://api.open-meteo.com/v1/forecast')).toBe(true)
  })
})

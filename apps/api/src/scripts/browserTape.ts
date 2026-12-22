/**
 * What a replayed `check:ui` answers the browser's own outside requests with.
 *
 * `upstreamTape.ts` covers the API's calls. The browser makes its own, for the
 * typeface on every screen and for the Map tab. Until 2026-12-22 only IEM's
 * radar tiles were answered: the fonts, basemap and terrain came live from
 * Google, OpenFreeMap and AWS, so an outage there failed a required check on
 * every open PR.
 *
 * The fixtures are in `fixtures/browser/`:
 * - `fonts.css` and `fonts/` are the latin faces Google Fonts serves Chromium for
 *   `index.html`'s stylesheet (OFL, licence beside them), so text is measured in
 *   the app's own type. They answer that exact stylesheet and no other: a change
 *   to the link in `index.html` needs them fetched again.
 * - `basemap-style.json` is OpenFreeMap's `dark` style as served on 2026-12-22,
 *   so the app's recolour runs on the real layers.
 * - `terrain-tile.png` is one made-up Terrarium tile, a 200-320 m swell that
 *   repeats at its edges, so hillshade and contours have something to draw.
 * - Vector tiles, glyphs and sprites are empty, which MapLibre draws as nothing.
 *
 * Any other outside request gets no answer and fails the run, so a new host is
 * noticed in the PR that adds it.
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** A transparent 1×1 PNG. */
export const BLANK_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
)

/** IEM's radar tiles; the group is the frame's layer name, which carries its time. */
export const RADAR_TILES = /mesonet\.agron\.iastate\.edu\/cache\/tile\.py\/1\.0\.0\/([^/]+)\//

export interface BrowserAnswer {
  contentType: string
  body: Buffer
}

const fixturePath = (name: string) => join(dirname(fileURLToPath(import.meta.url)), 'fixtures/browser', name)
const fixture = (name: string) => readFileSync(fixturePath(name))
const json = (value: unknown): BrowserAnswer => ({ contentType: 'application/json', body: Buffer.from(JSON.stringify(value)) })
const png = (body: Buffer): BrowserAnswer => ({ contentType: 'image/png', body })

/** The stylesheet `apps/miniapp/index.html` links, which `fonts.css` is the answer to. */
const FONT_STYLESHEET =
  'https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&family=Barlow+Condensed:wght@400;500;600;700&display=swap'

const TILE_JSON = {
  tilejson: '3.0.0',
  tiles: ['https://tiles.openfreemap.org/planet/replay/{z}/{x}/{y}.pbf'],
  minzoom: 0,
  maxzoom: 14,
}

/** True for a request that leaves this machine (`blob:` and `data:` do not). */
export function isOutside(url: string): boolean {
  const { protocol, hostname } = new URL(url)
  return /^(https?|wss?):$/.test(protocol) && hostname !== 'localhost' && hostname !== '127.0.0.1'
}

/** The recorded answer for an outside request, or null for one a replay must not make. */
export function browserAnswer(url: string): BrowserAnswer | null {
  if (RADAR_TILES.test(url)) return png(BLANK_PNG)
  if (url === FONT_STYLESHEET) return { contentType: 'text/css', body: fixture('fonts.css') }
  const { hostname, pathname } = new URL(url)
  if (hostname === 'fonts.gstatic.com') {
    const file = /^\/s\/barlow(?:condensed)?\/v\d+\/([\w-]+\.woff2)$/.exec(pathname)?.[1]
    return file !== undefined && existsSync(fixturePath(`fonts/${file}`))
      ? { contentType: 'font/woff2', body: fixture(`fonts/${file}`) }
      : null
  }
  if (hostname === 's3.amazonaws.com' && /^\/elevation-tiles-prod\/terrarium\/\d+\/\d+\/\d+\.png$/.test(pathname)) {
    return png(fixture('terrain-tile.png'))
  }
  if (hostname !== 'tiles.openfreemap.org') return null
  if (pathname === '/styles/dark') return { contentType: 'application/json', body: fixture('basemap-style.json') }
  if (pathname === '/planet') return json(TILE_JSON)
  if (/^\/(planet|fonts)\/.+\.pbf$/.test(pathname)) return { contentType: 'application/x-protobuf', body: Buffer.alloc(0) }
  if (/^\/sprites\/.+\.json$/.test(pathname)) return json({})
  if (/^\/(sprites|natural_earth)\/.+\.png$/.test(pathname)) return png(BLANK_PNG)
  return null
}

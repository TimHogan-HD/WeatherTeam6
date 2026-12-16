/**
 * Regenerates `docs/colorado-climbing-map.html` — every OpenBeta Colorado area
 * as a dot, the 15 regions of `.claude/docs/colorado-regions.json` numbered at
 * their route-weighted centre, the key crags named, and a Front Range inset.
 * One self-contained page at phone width, for reading, not for the app.
 *
 *   npm run regions:map --workspace=apps/api
 *
 * Run it after `climbing:pull -- Colorado CO` or an edit to the regions file;
 * `coloradoRegions.test.ts` fails first if the regions no longer cover the pull.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { CO_CLIMBING_AREAS } from '../lib/weather/climbingAreasCo.js'
import type { ClimbingArea } from '../lib/weather/climbingAreas.js'

type Regions = {
  regions: {
    id: string
    name: string
    towns: string
    elevation_band: string
    top_level_areas: { area_id: string; name: string }[]
    key_crags: { area_id: string; name: string; rock: string; confidence: string; app_rock_type: string | null }[]
  }[]
  colorado_box: { south: number; north: number; west: number; east: number }
  pins_outside_colorado: { area_ids: { area_id: string; name: string; pinned: string; why: string }[] }
}

const ROOT = new URL('../../../../', import.meta.url)
const MAP = JSON.parse(readFileSync(new URL('.claude/docs/colorado-regions.json', ROOT), 'utf8')) as Regions
const OUT = fileURLToPath(new URL('docs/colorado-climbing-map.html', ROOT))

const BY_ID = new Map(CO_CLIMBING_AREAS.map((a) => [a.uuid, a]))
const regionOfTop = new Map<string, number>()
MAP.regions.forEach((r, i) => r.top_level_areas.forEach((a) => regionOfTop.set(a.area_id, i)))

function topOf(a: ClimbingArea): ClimbingArea {
  let cur = a
  while (cur.parent_id !== null) {
    const up = BY_ID.get(cur.parent_id)
    if (up === undefined) break
    cur = up
  }
  return cur
}

/** Colorado's box, shared with the test: a dot outside it is left off the drawing and is in the pins list instead. */
const CO = MAP.colorado_box
const inCo = (a: ClimbingArea) => a.lat >= CO.south && a.lat <= CO.north && a.lon >= CO.west && a.lon <= CO.east

/** Leaves only: an area's `climbs` already counts its children, so drawing parents would double the ink. */
const hasChild = new Set(CO_CLIMBING_AREAS.map((a) => a.parent_id).filter((id): id is string => id !== null))
const leaves = CO_CLIMBING_AREAS.filter((a) => !hasChild.has(a.uuid) && inCo(a))

type Box = { south: number; north: number; west: number; east: number }

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** An equirectangular frame scaled by cos(latitude), which is plenty at this size. */
function frame(box: Box, width: number) {
  const k = Math.cos((((box.south + box.north) / 2) * Math.PI) / 180)
  const height = Math.round((width * (box.north - box.south)) / ((box.east - box.west) * k))
  const x = (lon: number) => ((lon - box.west) / (box.east - box.west)) * width
  const y = (lat: number) => ((box.north - lat) / (box.north - box.south)) * height
  return { width, height, x, y }
}

function svg(box: Box, width: number, labels: 'regions' | 'crags', title: string): string {
  const f = frame(box, width)
  const inBox = (a: { lat: number; lon: number }) => a.lat >= box.south && a.lat <= box.north && a.lon >= box.west && a.lon <= box.east
  const dots = leaves
    .filter(inBox)
    .map((a) => {
      const r = Math.min(3.2, 0.9 + Math.sqrt(a.climbs) / 6)
      return `<circle cx="${f.x(a.lon).toFixed(1)}" cy="${f.y(a.lat).toFixed(1)}" r="${r.toFixed(1)}"/>`
    })
    .join('')
  let marks = ''
  if (labels === 'regions') {
    MAP.regions.forEach((r, i) => {
      const own = leaves.filter((a) => regionOfTop.get(topOf(a).uuid) === i)
      if (r.id === 'statewide-alpine-ice' || own.length === 0) return
      const w = own.reduce((s, a) => s + a.climbs, 0) || 1
      const lat = own.reduce((s, a) => s + a.lat * a.climbs, 0) / w
      const lon = own.reduce((s, a) => s + a.lon * a.climbs, 0) / w
      marks += `<g class="region"><circle cx="${f.x(lon).toFixed(1)}" cy="${f.y(lat).toFixed(1)}" r="9"/><text x="${f.x(lon).toFixed(1)}" y="${(f.y(lat) + 3.5).toFixed(1)}">${i + 1}</text></g>`
    })
  } else {
    const shown = MAP.regions
      .flatMap((r) => r.key_crags)
      .map((c) => ({ c, a: BY_ID.get(c.area_id) }))
      .filter((s): s is { c: (typeof s)['c']; a: ClimbingArea } => s.a !== undefined && inBox(s.a))
    for (const { c, a } of shown) {
      const cx = f.x(a.lon)
      const cy = f.y(a.lat)
      // A label runs left when the right edge is near or another crag sits just to its right.
      const crowded = shown.some(({ a: b }) => b !== a && f.x(b.lon) > cx && f.x(b.lon) - cx < 70 && Math.abs(f.y(b.lat) - cy) < 10)
      const anchor = cx > width * 0.7 || crowded ? 'end' : 'start'
      const dx = anchor === 'end' ? -5 : 5
      marks += `<g class="crag"><circle cx="${cx.toFixed(1)}" cy="${f.y(a.lat).toFixed(1)}" r="2.6"/><text x="${(cx + dx).toFixed(1)}" y="${(f.y(a.lat) + 3).toFixed(1)}" text-anchor="${anchor}">${esc(c.name.replace(/ \(.*\)$/, ''))}</text></g>`
    }
  }
  return `<svg viewBox="0 0 ${f.width} ${f.height}" role="img" aria-label="${esc(title)}"><rect class="state" x="0" y="0" width="${f.width}" height="${f.height}"/><g class="dots">${dots}</g>${marks}</svg>`
}

const FRONT_RANGE: Box = { south: 38.55, north: 40.75, west: -105.75, east: -104.75 }

const totalOf = (id: string) => BY_ID.get(id)?.climbs ?? 0
const regionRows = MAP.regions
  .map((r, i) => {
    const total = r.top_level_areas.reduce((s, a) => s + totalOf(a.area_id), 0)
    const crags = r.key_crags
      .map(
        (c) =>
          `<li><b>${esc(c.name)}</b> <span class="n">${totalOf(c.area_id).toLocaleString('en-US')}</span><br><span class="rock">${esc(c.rock)} · ${c.confidence}${c.app_rock_type === null ? ' · app: picker' : ` · app: ${esc(c.app_rock_type)}`}</span></li>`,
      )
      .join('')
    return `<section class="reg"><h3><span class="num">${i + 1}</span>${esc(r.name)} <span class="n">${total.toLocaleString('en-US')} routes</span></h3><p class="meta">${esc(r.towns)} · ${esc(r.elevation_band)}</p>${crags === '' ? '<p class="meta">No key crag researched.</p>' : `<ul>${crags}</ul>`}<p class="tops">${r.top_level_areas.map((a) => esc(a.name)).join(' · ')}</p></section>`
  })
  .join('')

const pins = MAP.pins_outside_colorado.area_ids
  .map((p) => `<li><b>${esc(p.name)}</b> at ${esc(p.pinned)}: ${esc(p.why)}</li>`)
  .join('')

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Colorado climbing regions</title>
<meta name="claude:search" content="A reference map of Colorado rock climbing areas grouped into regions. Every area is a grey dot sized by route count on an outline of the state, with numbered regions, a closer Front Range view naming the key crags, and a list of each region's crags and rock types. Similar to a guidebook overview map.">
<style>
  :root { color-scheme: light dark; --bg: light-dark(#f6f5f2, #161615); --ink: light-dark(#1d1d1b, #ecebe7); --muted: light-dark(#6b6a66, #9c9a94); --line: light-dark(#d9d6cf, #34332f); --dot: light-dark(#8a877f, #8f8c84); --accent: light-dark(#2f5d8a, #8db4dc); }
  :root[data-theme=light] { color-scheme: light; } :root[data-theme=dark] { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; font-variant-numeric: tabular-nums; }
  main { max-width: 390px; margin: 0 auto; padding: 16px 14px 40px; }
  h1 { font-size: 22px; margin: 4px 0 2px; }
  h2 { font-size: 15px; margin: 26px 0 8px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
  h3 { font-size: 16px; margin: 0 0 2px; display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
  p { margin: 0 0 6px; }
  .lede, .meta, .tops, .rock { color: var(--muted); font-size: 13px; }
  .n { color: var(--muted); font-size: 13px; font-weight: 400; }
  .num { display: inline-grid; place-items: center; min-width: 22px; height: 22px; border-radius: 11px; background: var(--accent); color: var(--bg); font-size: 12px; font-weight: 700; }
  svg { width: 100%; height: auto; display: block; margin: 6px 0; }
  .state { fill: none; stroke: var(--line); stroke-width: 1; }
  .dots circle { fill: var(--dot); fill-opacity: .55; }
  .region circle { fill: var(--accent); }
  .region text { fill: var(--bg); font: 700 10px system-ui, sans-serif; text-anchor: middle; }
  .crag circle { fill: var(--ink); }
  .crag text { fill: var(--ink); font: 600 9px system-ui, sans-serif; paint-order: stroke; stroke: var(--bg); stroke-width: 3px; }
  .reg { padding: 12px 0; border-top: 1px solid var(--line); }
  ul { margin: 6px 0; padding-left: 18px; }
  li { margin: 4px 0; }
  .tops { margin-top: 6px; }
  .cap { font-size: 12px; color: var(--muted); }
</style>
</head>
<body>
<main>
<h1>Colorado climbing regions</h1>
<p class="lede">${CO_CLIMBING_AREAS.length.toLocaleString('en-US')} OpenBeta areas, grouped into ${MAP.regions.length} regions. Dot size follows routes. Internal reference: the data is <code>.claude/docs/colorado-regions.json</code>, the prose <code>colorado-climbing-regions.md</code>.</p>
<h2>The state</h2>
${svg(CO, 362, 'regions', 'Colorado, every climbing area as a dot, regions numbered')}
<p class="cap">Region 15 (statewide alpine and ice) has no centre: OpenBeta files it by discipline, so its dots are spread across the mountains.</p>
<h2>Front Range, closer</h2>
${svg(FRONT_RANGE, 362, 'crags', 'Front Range from Fort Collins to Cañon City, key crags named')}
<h2>Regions</h2>
${regionRows}
<h2>Pinned outside Colorado</h2>
<p class="meta">Saving one of these through Add fetches weather at the wrong place. Not drawn above.</p>
<ul>${pins}</ul>
<p class="cap">Built by <code>npm run regions:map</code>. Rock words tagged High, Medium or Low; "app" is the rock type Add stores today.</p>
</main>
</body>
</html>
`

writeFileSync(OUT, html)
console.log(`wrote ${OUT} (${leaves.length} dots, ${MAP.regions.length} regions)`)

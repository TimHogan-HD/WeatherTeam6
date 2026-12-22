/// <reference lib="dom" />
// The DOM types are for the callbacks `page.evaluate` runs inside the browser.

/**
 * Drive the web app in a real browser, end to end, against a real Postgres.
 *
 * Usage, from `apps/api`, against a local database (`npm run db:local` prints what
 * to set; production is refused, `checkDatabase.ts`):
 *   npm run check:ui                 # screenshots to a temp directory
 *   npm run check:ui -- --out <dir>  # or to a directory you name
 *   npm run check:ui -- --tabs-only  # only the crag screen's five tabs
 *   npm run check:ui -- --list-only  # only the Conditions list
 *   npm run check:ui -- --sweep      # first remove test users earlier runs left behind
 *   npm run check:ui -- --record     # also write every upstream weather call to the tape
 *   npm run check:ui -- --replay     # answer upstream calls from the tape, not the network
 *
 * The tape (`fixtures/check-ui-tape.json.gz`, `upstreamTape.ts`) is what `ci`
 * replays on every PR that touches the app, and the UI workflow every night,
 * against a throwaway Postgres (`localPostgres.ts`). When a replayed run reports
 * calls missing from the tape (a change asks upstream something new), record a
 * new one against an EMPTY database and commit it: delete the tape on the branch
 * and dispatch the workflow there (the `check-ui-tape` artifact), or run
 * `--record` against a fresh local Postgres behind wsproxy, as `ci.yml` sets one
 * up. The browser's own map requests are answered by `browserTape.ts`, so a
 * replayed run needs no network but IEM's MRMS radar, fetched by the API. Never record against Neon: a run skips the calls stored runs answer, and
 * the tape then misses them.
 *
 * Why this exists: UI work here was verified by rebuilding the same local
 * harness by hand every session — a throwaway secret, a local API, vite on
 * :5173, a scratch user — through hundreds of one-off browser calls, none of
 * them repeatable. This is that harness, once.
 *
 * What it does: starts `createApp()` on :3096 with throwaway secrets, starts
 * vite on :5173 pointed at it, creates a throwaway user, signs in through the
 * real login screen, adds a known crag through the API, and opens the list,
 * every detail tab, the map and the add screen at the owner's phone viewport
 * (480x1000). Each screen is screenshotted, and fails on an uncaught page
 * error, a console error, an API response >= 400, a horizontal scroll, or an
 * empty panel. Everything it creates is under the `zz-check-ui` prefix and is
 * removed in `finally`; a run stopped before then is cleared by `--sweep`.
 *
 * It reads the screens; it does not judge them. Open the screenshots.
 *
 * It runs on the vite dev server, so it never applies the production CSP. A
 * change to `apps/miniapp/vercel.json`'s headers needs the built app served
 * with them: `vite preview`, plus a Playwright route that adds the header.
 *
 * `ci.yml` runs it replayed on PRs that touch the app (owner, 2026-12-15);
 * `.github/workflows/ui.yml` replays it every night, and runs it by hand live or
 * recording (when the tape is missing). Nothing scheduled runs live.
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cToF, type ApiResponse, type ForecastSnapshot, type ListResponse, type Location, type RainNow } from '@weatherteam6/types'
import type { BrowserContextOptions, Page, Route } from 'playwright'
import { BLANK_PNG, browserAnswer, isOutside, RADAR_TILES } from './browserTape.js'
import { requireCheckDatabase } from './checkDatabase.js'
import type { Tape } from './upstreamTape.js'

const API_PORT = 3096
const WEB_PORT = 5173
const API = `http://localhost:${API_PORT}`
const WEB = `http://localhost:${WEB_PORT}`
const VIEWPORT = { width: 480, height: 1000 }
/** How long `screen()` lets a full-page capture run: three times the slowest seen on CI (26 s). */
const SCREENSHOT_TIMEOUT_MS = 90_000
/** A `screen()` slower than this logs where its time went. */
const SLOW_SCREEN_MS = 10_000

/** `--tabs-only`: sign in, add the crag, screenshot its six tabs, stop — for a screen being rebuilt. */
const TABS_ONLY = process.argv.includes('--tabs-only')

/** `--list-only`: the Conditions list's checks (2a–2d, 4d–5) in a few minutes, for work on the list. */
const LIST_ONLY = process.argv.includes('--list-only')

/** `--sweep`: first remove test users older than `STALE_HOURS`, left by runs stopped before their cleanup. */
const SWEEP = process.argv.includes('--sweep')

const RECORD = process.argv.includes('--record')
const REPLAY = process.argv.includes('--replay')

const PREFIX = 'zz-check-ui'
const STAMP = Date.now()
const USERNAME = `${PREFIX}-${STAMP}`
const PASSPHRASE = `local-ui-check-${STAMP}`
const JOIN_USERNAME = `zz-ui-join-${STAMP}`
/** A test user this old is from a run that stopped before its cleanup. */
const STALE_HOURS = 2

/** Past `SAME_GESTURE_MS` (`apps/miniapp/src/lib/secondTap.ts`), so the next tap counts as a second one. */
const SAME_GESTURE_WAIT_MS = 800
/** The smallest text any screen may draw, labels inside a scaled chart included (audit UX-07, decision 12). */
const SMALLEST_TEXT_PX = 12
/** A small phone, where a chart shrinks with its card and its labels must not. */
const NARROW_PX = 360
/** The smallest a control may be to tap: WCAG 2.2's target size (audit UX-15). */
const SMALLEST_TARGET_PX = 24
/** The most a screen may move while it loads: the web-vitals line for "good" (audit UX-12). */
const LARGEST_SHIFT = 0.1

/** Taylors Falls: a known crag (locked rock type) with guidebook coverage, so every tab renders. */
const CRAG = { name: `ZZ UI check — Taylors Falls ${STAMP}`, lat: 45.3955, lon: -92.6616 }

/** Red Wing: a second crag, for a trip with two. */
const SECOND_CRAG = { name: `ZZ UI check — Red Wing ${STAMP}`, lat: 44.5625, lon: -92.5338 }

/** Robinson Park: the one crag in `RIVER_GAUGES`, so the Gauges card has a River tab (#589). */
const RIVER_CRAG = { name: `ZZ UI check — Robinson Park ${STAMP}`, lat: 46.1316, lon: -92.8589 }
/** Devil's Lake, whose Ground tab reads Wisconet against its last 30 days (#589 part 3). */
const WISCONET_CRAG = { name: `ZZ UI check — Devil's Lake ${STAMP}`, lat: 43.418, lon: -89.715 }

/** The device's date `n` days on, as the trip screens read "today". */
function isoDayFromNow(n: number): string {
  const d = new Date(Date.now() + n * 86_400_000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const here = dirname(fileURLToPath(import.meta.url))
const miniappDir = resolve(here, '../../../miniapp')
const viteBin = resolve(here, '../../../../node_modules/vite/bin/vite.js')
const tapePath = resolve(here, 'fixtures/check-ui-tape.json.gz')

let passed = 0
let failed = 0

/**
 * The first upstream URL that answered 429. Once set, the next `check` stops
 * the run: on 2026-10-21 a rate-limited run kept going on retries and
 * backoff for 16 minutes before anyone noticed, and its results meant nothing.
 */
let rateLimitedBy: string | null = null
/** Set in `finally`: the cleanup and the summary still report. Before it, every check throws, so a step's own catch cannot swallow the stop. */
let finishing = false

/**
 * Upstream calls that failed since the last check: a timeout, a network error or
 * a 5xx. The API turns them into a withheld reading or a 500, which fails a step
 * as if the app were at fault; three of #627's failures were Open-Meteo hanging
 * for the whole 45 s budget. A FAIL names them, so the cause reads off the line.
 */
let upstreamTrouble: string[] = []
/** Every one of them this run, for the summary. */
const upstreamTroubleAll: string[] = []

function tally(items: readonly string[]): string {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1)
  return [...counts].map(([item, n]) => (n > 1 ? `${item} ×${n}` : item)).join(', ')
}

function check(label: string, ok: boolean, detail = ''): void {
  if (rateLimitedBy !== null && !finishing) {
    throw new Error(`upstream rate limit (429) from ${rateLimitedBy}; this run's results would be noise. Wait for the limit to clear, or run with --replay.`)
  }
  const upstream = upstreamTrouble.length > 0 ? ` [upstream failed during this step: ${tally(upstreamTrouble)}]` : ''
  upstreamTrouble = []
  if (ok) {
    passed++
    console.log(`  PASS  ${label}`)
  } else {
    failed++
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}${upstream}`)
  }
}

function outDir(): string {
  const i = process.argv.indexOf('--out')
  const dir = i > -1 && process.argv[i + 1] ? resolve(process.argv[i + 1]!) : join(tmpdir(), `wt6-ui-check-${STAMP}`)
  mkdirSync(dir, { recursive: true })
  return dir
}

async function waitForHttp(url: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url)
      if (res.status < 500) return true
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  return false
}

async function api<T>(method: string, path: string, token: string, body?: unknown): Promise<{ status: number; payload: ApiResponse<T> }> {
  const res = await fetch(`${API}/api/v1${path}`, {
    method,
    headers: {
      Authorization: `Session ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const payload = (await res.json().catch(() => ({ data: null, error: 'not JSON', status: res.status }))) as ApiResponse<T>
  return { status: res.status, payload }
}

/**
 * Runs in the page: what it draws under `textPx` as seen (a chart's scale applied),
 * and the controls under `targetPx`. A box inside a label is tapped by its label.
 */
function readable({ textPx, targetPx }: { textPx: number; targetPx: number }): { small: string[]; tight: string[] } {
  const small = new Set<string>()
  const texts = document.createTreeWalker(document.getElementById('root') ?? document.body, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const el = texts.currentNode.parentElement
    const said = texts.currentNode.textContent?.trim() ?? ''
    if (el === null || said === '' || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
    const box = el.getBoundingClientRect()
    if (box.width < 2 || box.height < 2) continue
    const scale = el instanceof SVGGraphicsElement ? el.getScreenCTM() : null
    const px = parseFloat(getComputedStyle(el).fontSize) * (scale === null ? 1 : Math.hypot(scale.a, scale.b))
    // A chart's scale rounds: 11.95 is a 12.
    if (px < textPx - 0.05) small.add(`${px.toFixed(1)} "${said.slice(0, 20)}"`)
  }
  const tight: string[] = []
  for (const el of document.querySelectorAll('a[href], button, [role="button"], [role="tab"], select, input')) {
    if (!el.checkVisibility({ visibilityProperty: true })) continue
    const box = (el.closest('label') ?? el).getBoundingClientRect()
    if (box.width < 2 || box.height < 2) continue
    if (box.width < targetPx - 0.5 || box.height < targetPx - 0.5) {
      const name = el.getAttribute('aria-label') ?? el.textContent ?? ''
      tight.push(`"${name.trim().slice(0, 24)}" ${Math.round(box.width)}x${Math.round(box.height)}`)
    }
  }
  return { small: [...small].slice(0, 8), tight: tight.slice(0, 8) }
}

/**
 * Opens a page and adds up how far it moved while loading. The better of two
 * loads: a starved runner can hold one answer past the screen's own wait.
 */
async function layoutShift(page: Page, url: string): Promise<number> {
  let best = Infinity
  for (let load = 0; load < 2 && best >= LARGEST_SHIFT; load += 1) {
    // Through a blank page, so the second load of one address is a load.
    await page.goto('about:blank')
    await page.goto(url)
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
    await page.waitForTimeout(500)
    const moved = await page.evaluate(
      () =>
        new Promise<number>((done) => {
          let sum = 0
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
              if (!entry.hadRecentInput) sum += entry.value
            }
          }).observe({ type: 'layout-shift', buffered: true })
          setTimeout(() => done(sum), 300)
        }),
    )
    best = Math.min(best, moved)
  }
  return best
}

async function run(): Promise<void> {
  await requireCheckDatabase()

  // Throwaway secrets for this process only; the real ones are never read.
  process.env['API_SHARED_SECRET'] = `local-ui-check-shared-${STAMP}`
  process.env['AUTH_TOKEN_SECRET'] = `local-ui-check-token-${STAMP}`
  process.env['LOG_LEVEL'] ??= 'warn'

  if (RECORD && REPLAY) throw new Error('--record and --replay together would record the tape from itself')
  const { isUpstream, recordingFetch, replayingFetch, requestUrl, tapeDay } = await import('./upstreamTape.js')
  const tape: Tape | null = RECORD
    ? { recordedOn: tapeDay(new Date()), entries: [] }
    : REPLAY
      ? (JSON.parse(gunzipSync(readFileSync(tapePath)).toString('utf8')) as Tape)
      : null
  const tapeMisses = new Set<string>()
  if (tape && RECORD) globalThis.fetch = recordingFetch(globalThis.fetch, tape)
  if (tape && REPLAY) globalThis.fetch = replayingFetch(globalThis.fetch, tape, tapeDay(new Date()), tapeMisses)
  if (REPLAY && tape) console.log(`Replaying ${tape.entries.length} upstream answers recorded ${tape.recordedOn}`)
  const tapedFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = requestUrl(input)
    const trouble = (what: string) => {
      if (!isUpstream(url)) return
      const item = `${new URL(url).host} ${what}`
      upstreamTrouble.push(item)
      upstreamTroubleAll.push(item)
    }
    let res: Response
    try {
      res = await tapedFetch(input, init)
    } catch (err) {
      // A rejected fetch's message is only "fetch failed"; its cause's code (ECONNRESET,
      // UND_ERR_SOCKET, an abort) says whose failure it was, and the summary dropped it (#629).
      const cause = err instanceof Error ? (err.cause as { code?: unknown } | undefined) : undefined
      const code = typeof cause?.code === 'string' ? cause.code : err instanceof Error ? err.name : 'unknown'
      trouble(err instanceof Error && err.name === 'TimeoutError' ? 'timed out' : `failed to answer (${code})`)
      throw err
    }
    if (res.status >= 500) trouble(`answered ${res.status}`)
    if (res.status === 429 && rateLimitedBy === null && isUpstream(url)) {
      rateLimitedBy = new URL(url).host
      console.error(`\n!! ${rateLimitedBy} answered 429: stopping at the next check`)
    }
    return res
  }

  if (process.env['CHECK_UI_WS_PROXY']) console.log(`Database: local Postgres through ${process.env['CHECK_UI_WS_PROXY']}`)

  const { createApp } = await import('../index.js')
  const { db, pool } = await import('../db/index.js')
  const {
    users,
    userPreferences,
    feedback,
    tripDayOutcomes,
    tripDayRecords,
    tripRainRecords,
    tripLocations,
    trips,
    invites,
    locations,
    walls,
    wallWatches,
    routeTicks,
    routeTodos,
    areaLocations,
    accountDays,
  } = await import('../db/schema.js')
  const { deleteLocationCascade } = await import('../lib/locations/deleteLocation.js')
  const { hashPassword } = await import('../lib/auth/password.js')
  const { and, eq, inArray, like, lt, or } = await import('drizzle-orm')
  const { chromium } = await import('playwright')

  /**
   * A throwaway user and everything that names it. Crags go through
   * `deleteLocationCascade`; trips as `DELETE /trips/:tripId` clears them.
   * True when the user is gone.
   */
  async function removeTestUser(id: string): Promise<boolean> {
    try {
      for (const { id: locId } of await db.select({ id: locations.id }).from(locations).where(eq(locations.user_id, id))) {
        await deleteLocationCascade(locId, id)
      }
      await db.transaction(async (tx) => {
        const owned = (await tx.select({ id: trips.id }).from(trips).where(eq(trips.user_id, id))).map((t) => t.id)
        if (owned.length > 0) {
          await tx.delete(tripLocations).where(inArray(tripLocations.trip_id, owned))
          await tx.delete(tripRainRecords).where(inArray(tripRainRecords.trip_id, owned))
          await tx.delete(trips).where(inArray(trips.id, owned))
        }
        await tx.delete(invites).where(or(eq(invites.created_by, id), eq(invites.used_by, id)))
        for (const table of [feedback, userPreferences, wallWatches, walls, routeTicks, routeTodos, accountDays]) {
          await tx.delete(table).where(eq(table.user_id, id))
        }
        await tx.delete(areaLocations).where(eq(areaLocations.recorded_by, id))
        await tx.delete(users).where(eq(users.id, id))
      })
      return true
    } catch {
      return false
    }
  }

  // Runs stopped before their `finally` leave their users behind. Opt-in,
  // because it deletes rows this run did not create; only older ones go, so a
  // run started alongside this one keeps its account.
  const stale = !SWEEP ? [] : await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        or(like(users.username, `${PREFIX}-%`), like(users.username, 'zz-ui-join-%')),
        lt(users.created_at, new Date(Date.now() - STALE_HOURS * 3_600_000)),
      ),
    )
  let swept = 0
  for (const { id } of stale) if (await removeTestUser(id)) swept++
  if (stale.length > 0) console.log(`Removed ${swept} of ${stale.length} test users left by earlier runs`)

  const dir = outDir()
  const server = createApp().listen(API_PORT)
  await new Promise<void>((r) => server.once('listening', r))

  let vite: ChildProcess | null = null
  let userId: string | null = null
  let joinedUserId: string | null = null
  let locationId: string | null = null
  let secondLocationId: string | null = null
  const tripIds: string[] = []
  // The Map tab draws with WebGL, which headless Chromium has only in software.
  // A replayed run's browser can reach nothing but this machine, so a request that
  // slips past `newContext`'s route fails here instead of quietly going live.
  const browser = await chromium.launch({
    args: [
      '--enable-unsafe-swiftshader',
      '--use-angle=swiftshader',
      ...(REPLAY ? ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] : []),
    ],
  })

  /** Outside requests a replayed run's browser made that `browserTape.ts` has no answer for. */
  const browserMisses = new Set<string>()

  /**
   * Every context comes from here: the owner's phone, and on a replayed run no
   * outside host. Until 2026-12-22 only IEM's radar tiles were answered (a replay
   * moves frames' times to today, and IEM answers a frame it does not have yet with
   * a 503, #777); the basemap and terrain were live. A live run fetches everything.
   */
  async function newContext(options: BrowserContextOptions = {}) {
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, ...options })
    if (REPLAY) {
      await context.route(
        (url) => isOutside(url.href),
        (route) => {
          const url = route.request().url()
          const answer = browserAnswer(url)
          if (answer !== null) return route.fulfill({ ...answer, headers: { 'access-control-allow-origin': '*' } })
          browserMisses.add(url)
          return route.abort()
        },
      )
    }
    return context
  }

  try {
    // A server already on :5173 would answer the probe below with its own
    // VITE_API_BASE_URL, and --strictPort makes ours exit silently — the run
    // would then drive the wrong app. Refuse a taken port, and check ours lived.
    if (await waitForHttp(WEB, 1_000)) {
      throw new Error(`something is already serving ${WEB} — stop it and rerun`)
    }
    vite = spawn(process.execPath, [viteBin, '--port', String(WEB_PORT), '--strictPort'], {
      cwd: miniappDir,
      env: { ...process.env, VITE_API_BASE_URL: API },
      stdio: 'ignore',
      windowsHide: true,
    })
    const answered = await waitForHttp(WEB, 60_000)
    check('this run’s vite answers on :5173', answered && vite.exitCode === null, `answered ${answered}, exit ${vite.exitCode}`)
    if (!answered || vite.exitCode !== null) throw new Error('vite did not start — stopping')

    const inserted = await db
      .insert(users)
      .values({ username: USERNAME, password_hash: await hashPassword(PASSPHRASE), name: 'ZZ UI check' })
      .returning({ id: users.id })
    userId = inserted[0]?.id ?? null
    if (userId === null) throw new Error('could not create the throwaway user')

    const context = await newContext()
    const page = await context.newPage()

    // Collected per screen, then reset.
    let problems: string[] = []
    page.on('pageerror', (err) => problems.push(`page error: ${err.message}`))
    page.on('console', (msg) => {
      if (msg.type() === 'error') problems.push(`console error: ${msg.text().slice(0, 200)}`)
    })
    page.on('response', (res) => {
      if (res.url().startsWith(API) && res.status() >= 400) {
        problems.push(`${res.status()} ${res.request().method()} ${res.url().slice(API.length)}`)
      }
    })

    async function screen(name: string, minText = 20): Promise<void> {
      const settling = Date.now()
      await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {
        problems.push('network did not settle within 60 s')
      })
      const settledAfter = Date.now() - settling
      await page.waitForTimeout(500)
      const file = join(dir, `${String(passed + failed).padStart(2, '0')}-${name}.png`)
      // A full-page capture is evidence, not the check. On a starved CI runner
      // one took 26 s and then over 30 s (nightlies of 2026-11-17, -19, -20) on
      // a screen that takes 2 s alone, and the thrown timeout stopped the whole
      // run with ~40 checks unread. A capture that does not finish is this
      // screen's failure; the run goes on.
      const capturing = Date.now()
      await page.screenshot({ path: file, fullPage: true, timeout: SCREENSHOT_TIMEOUT_MS }).catch(() => {
        problems.push(`screenshot did not finish within ${SCREENSHOT_TIMEOUT_MS / 1000} s`)
      })
      const capturedAfter = Date.now() - capturing
      // Which wait a slow step spent its time in, so the next one names it.
      if (settledAfter + capturedAfter > SLOW_SCREEN_MS) {
        console.log(`  slow  ${name}: network settled after ${settledAfter} ms, screenshot took ${capturedAfter} ms`)
      }
      const { overflow, text } = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        text: (document.querySelector('main') ?? document.body).innerText.trim().length,
      }))
      if (overflow > 0) problems.push(`scrolls sideways by ${overflow}px`)
      if (text < minText) problems.push(`only ${text} characters of text`)
      const { small, tight } = await page.evaluate(readable, { textPx: SMALLEST_TEXT_PX, targetPx: SMALLEST_TARGET_PX })
      if (small.length > 0) problems.push(`text under ${SMALLEST_TEXT_PX}px: ${small.join(', ')}`)
      if (tight.length > 0) problems.push(`tap targets under ${SMALLEST_TARGET_PX}px: ${tight.join(', ')}`)
      check(`${name}  →  ${file}`, problems.length === 0, problems.join('; '))
      problems = []
    }

    /**
     * The same screen's text on a 360 px phone, for the screens with charts: an
     * SVG shrinks with its card, so a label can clear the floor at 480 px and
     * miss it on a smaller phone. Call it before that screen's `screen()`.
     */
    async function narrowText(): Promise<void> {
      await page.setViewportSize({ width: NARROW_PX, height: VIEWPORT.height })
      await page.waitForTimeout(400)
      const { small } = await page.evaluate(readable, { textPx: SMALLEST_TEXT_PX, targetPx: 0 })
      if (small.length > 0) problems.push(`text under ${SMALLEST_TEXT_PX}px on a ${NARROW_PX}px screen: ${small.join(', ')}`)
      await page.screenshot({ path: join(dir, `${String(passed + failed).padStart(2, '0')}-narrow.png`), fullPage: true, timeout: SCREENSHOT_TIMEOUT_MS }).catch(() => undefined)
      await page.setViewportSize(VIEWPORT)
      await page.waitForTimeout(400)
    }

    // 1. Sign in through the real login screen.
    await page.goto(`${WEB}/login`)
    await screen('login')
    await page.getByLabel('Username').fill(USERNAME)
    await page.getByLabel('Passphrase').fill(PASSPHRASE)
    await page.getByRole('button', { name: /sign in|log in/i }).click()
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 })
    // By its key (`STORAGE_KEY` in apps/miniapp/src/lib/authToken.ts), never by its shape:
    // since #768 a sign-in also stores a device token of the same `a.b` form, and a scan
    // that took the first match sent that as the session and got a 401 (2026-12-15).
    const token = await page.evaluate(() => localStorage.getItem('wt6.session.token'))
    check('the login screen signs in and stores a token', token !== null)
    if (token === null) throw new Error('no token after sign-in — stopping')

    // 1b. The welcome screen (#543): a new account opens on it, its example
    // week scores, a slider rescores it, and Skip leaves it for good.
    const welcomed = await page
      .waitForURL((u) => u.pathname === '/welcome', { timeout: 30_000 })
      .then(() => true, () => false)
    check('a new account opens on the welcome screen', welcomed, page.url())
    const dayStatus = page.getByRole('status').filter({ hasText: /on the defaults/ })
    await dayStatus.waitFor({ timeout: 30_000 })
    await screen('welcome')
    const onDefaults = await dayStatus.innerText()
    // Saturday's heat holds it back on the defaults; an 80 °F high lifts it.
    await page.getByLabel('Too hot above').fill('80')
    const rescored = await page
      .getByRole('status')
      .filter({ hasText: /with yours/ })
      .waitFor({ timeout: 30_000 })
      .then(() => true, () => false)
    check('a slider rescores the example week', rescored, `${onDefaults} → ${await dayStatus.innerText().catch(() => '')}`)
    await screen('welcome-moved')
    const skipPut = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/preferences'))
    await page.getByRole('button', { name: 'Skip for now' }).click()
    const skipSent = JSON.stringify((await skipPut).postDataJSON())
    check('Skip saves the version and no setting', skipSent === '{"setup_version":1}', skipSent)
    const leftWelcome = await page
      .waitForURL(`${WEB}/`, { timeout: 15_000 })
      .then(() => true, () => false)
    check('Skip opens the list', leftWelcome, page.url())
    await page.reload()
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
    check('and the welcome screen does not come back', new URL(page.url()).pathname === '/', page.url())
    await screen('list-empty', 5)

    // 2. Add a known crag through the API the add flow calls.
    const created = await api<Location>('POST', '/locations', token, { ...CRAG, is_climbing_location: true })
    locationId = created.payload.data?.id ?? null
    check('POST /locations creates the crag', created.status === 201 && locationId !== null, `got ${created.status}`)
    if (locationId === null) throw new Error('no location — stopping')

    // A first open with nothing remembered asks for the whole list in one
    // request and for no card's weather on its own (#606): each request it
    // saves is a serverless cold start.
    const firstOpenAsked: string[] = []
    const onFirstOpen = (req: { url(): string }) => {
      const path = new URL(req.url()).pathname
      if (/^\/api\/v1\/(list|rain-now|(forecast|conditions|alerts)\/)/.test(path)) firstOpenAsked.push(path.split('/').slice(3).join('/'))
    }
    // A part `/list` answered with an error is asked of its own route, by
    // design (#606): on 2026-11-20 the crag's conditions passed the 8 s part
    // limit behind a slow Open-Meteo and the card rightly asked again. Only a
    // part the list did answer may not be asked twice. "Answered" is
    // `seedList`'s rule, per place: forecast and alerts need data, conditions
    // and rain-now take a 200 with null.
    const listFailedParts = new Set<string>()
    let listAnswered = false
    const listReads: Promise<void>[] = []
    const listDays = new Map<string, { high: number | null; low: number | null }>()
    const keepDays = (days: readonly ForecastSnapshot[] | null) => {
      for (const d of days ?? []) listDays.set(d.forecast_date, { high: d.temp_c_max, low: d.temp_c_min })
    }
    // The card's own answer, asked only when the list's forecast part failed.
    const readForecast = async (res: { json(): Promise<unknown> }) => {
      const body = (await res.json().catch(() => null)) as ApiResponse<ForecastSnapshot[]> | null
      keepDays(body?.data ?? null)
    }
    const readList = async (res: { json(): Promise<unknown> }) => {
      const body = (await res.json().catch(() => null)) as ApiResponse<ListResponse> | null
      if (body?.data == null) return
      listAnswered = true
      for (const place of body.data.places) {
        if (place.location_id === locationId) keepDays(place.forecast.data)
        if (place.forecast.status !== 200 || place.forecast.data === null) listFailedParts.add(`forecast/${place.location_id}`)
        if (place.alerts.status !== 200 || place.alerts.data === null) listFailedParts.add(`alerts/${place.location_id}`)
        if (place.conditions !== null && place.conditions.status !== 200) listFailedParts.add(`conditions/${place.location_id}`)
      }
      if (body.data.rain_now.status !== 200) listFailedParts.add('rain-now')
    }
    const onListResponse = (res: { url(): string; json(): Promise<unknown> }) => {
      if (new URL(res.url()).pathname === '/api/v1/list') listReads.push(readList(res))
      if (new URL(res.url()).pathname === `/api/v1/forecast/${locationId}`) listReads.push(readForecast(res))
    }
    page.on('request', onFirstOpen)
    page.on('response', onListResponse)
    await page.goto(`${WEB}/`)
    await screen('list')
    page.off('request', onFirstOpen)
    page.off('response', onListResponse)
    await Promise.all(listReads)
    const askedAgain = firstOpenAsked.filter((p) => p !== 'list' && !listFailedParts.has(p))
    check(
      'a first open asks for one list and no card’s forecast, conditions, alerts or rain on their own',
      listAnswered && firstOpenAsked.filter((p) => p === 'list').length === 1 && askedAgain.length === 0,
      `asked: ${firstOpenAsked.join(', ') || 'none'}; the list failed: ${[...listFailedParts].join(', ') || 'nothing'}`,
    )

    // 2''. The list's week (owner, 2026-12-06, WT6 UI Fix mockup): the card draws
    // today's hour strip, and picking another day moves it to that day's strip
    // with no new request, since /list carried the week.
    const cragRow = page.locator(`[data-crag-fly-id="${locationId}"]`).first().locator('xpath=ancestor::div[@role="button"][1]')
    const stripDate = async () => cragRow.locator('[data-list-strip]').getAttribute('data-list-strip').catch(() => null)
    // The row's high/low against the forecast `/list` carried for that date
    // (owner, 2026-12-21): the picked day's own figures, never today's on every day.
    const highLowShown = async () => (await cragRow.locator('[data-high-low]').innerText().catch(() => '')).split('\n')[0]?.trim() ?? ''
    const highLowFor = (date: string | null) => {
      const day = date === null ? undefined : listDays.get(date)
      if (day === undefined || day.high === null || day.low === null) return null
      return `${Math.round(cToF(day.high))}/${Math.round(cToF(day.low))}°`
    }
    const todayStrip = await stripDate()
    check('the crag row draws today’s hour strip', todayStrip !== null, `strip: ${todayStrip ?? 'none'}`)
    const todayHighLow = await highLowShown()
    check('the crag row prints today’s high and low', todayHighLow === highLowFor(todayStrip), `shown ${todayHighLow || 'nothing'}, forecast ${highLowFor(todayStrip) ?? 'none'}`)
    const dayButtons = page.getByRole('group', { name: 'Day' }).getByRole('button')
    if ((await dayButtons.count()) > 1) {
      const askedBefore = firstOpenAsked.length
      page.on('request', onFirstOpen)
      await dayButtons.nth(1).click()
      await page.waitForTimeout(400)
      page.off('request', onFirstOpen)
      const nextStrip = await stripDate()
      check(
        'picking tomorrow draws tomorrow’s strip without a request',
        nextStrip !== null && todayStrip !== null && nextStrip > todayStrip && firstOpenAsked.length === askedBefore,
        `strip ${todayStrip ?? 'none'} → ${nextStrip ?? 'none'}; asked: ${firstOpenAsked.slice(askedBefore).join(', ') || 'none'}`,
      )
      const nextHighLow = await highLowShown()
      check('picking tomorrow prints tomorrow’s high and low', nextHighLow === highLowFor(nextStrip), `shown ${nextHighLow || 'nothing'}, forecast ${highLowFor(nextStrip) ?? 'none'}; today ${todayHighLow || 'nothing'}`)
      await page.screenshot({ path: join(dir, 'list-tomorrow.png'), fullPage: true, timeout: SCREENSHOT_TIMEOUT_MS }).catch(() => undefined)
      await dayButtons.nth(0).click()
    }

    // 2'. Radar rain now (#313), asked live from MRMS in every mode. No recent
    // frame is `data: null`, never an error. When radar has rain at the crag,
    // the card must say so; when it has none, the card must not.
    const rainNow = await api<RainNow | null>('GET', '/rain-now', token)
    const rainHere = rainNow.payload.data?.places.find((p) => p.location_id === locationId)
    check(
      'GET /rain-now answers for every saved place, or null without a recent frame',
      rainNow.status === 200 && (rainNow.payload.data === null || rainHere !== undefined),
      `got ${rainNow.status}, ${JSON.stringify(rainNow.payload.data)?.slice(0, 200)}`,
    )
    // The frame is live even under --replay, so its absence is NOAA's, not a failure. It is said:
    // a check that did not run must not read as one that passed (audit TST-07).
    if (rainNow.payload.data === null) console.log('  skip  the card’s rain pill: no recent radar frame to hold it to')
    if (rainNow.payload.data !== null && rainHere !== undefined) {
      const raining = (rainHere.rate_mm_h ?? 0) > 0
      const pills = await page.locator('[data-rain-now]').count()
      check(
        `the card's rain pill follows radar (${rainHere.rate_mm_h ?? 'no coverage'} mm/hr)`,
        raining ? pills === 1 : pills === 0,
        `${pills} pill(s)`,
      )
    }

    async function everyTab(): Promise<void> {
      await page.goto(`${WEB}/location/${locationId}`)
      await page.getByRole('tab').first().waitFor({ timeout: 60_000 })
      const tabs = await page.getByRole('tab').allInnerTexts()
      check('the detail screen shows the five crag tabs', tabs.length === 5, `got ${tabs.join(', ')}`)
      for (const label of tabs) {
        // The rain gauges are asked for only once Precip opens (#479); Taylors Falls has OEO and volunteers in reach.
        const gaugeAnswer =
          label.trim() === 'Precip'
            ? page.waitForResponse((r) => r.url().includes('/api/v1/rain-gauges/'), { timeout: 60_000 }).catch(() => null)
            : null
        await page.getByRole('tab', { name: label.trim() }).click()
        if (gaugeAnswer !== null) {
          const res = await gaugeAnswer
          check('opening Precip asks for the rain gauges', res !== null && res.status() === 200, `got ${res?.status() ?? 'no request'}`)
          const card = await page
            .getByText('Rain gauges', { exact: true })
            .first()
            .waitFor({ timeout: 10_000 })
            .then(() => true)
            .catch(() => false)
          check('the Precip tab shows the rain gauges card', card)
        }
        await narrowText()
        await screen(`tab-${label.trim().toLowerCase()}`)
        if (label.trim() === 'Crag') {
          // Sun and shade only where the owner confirmed them (#415): not Taylors Falls,
          // whose OpenBeta walls list with no measured face (#713), under one heading (variant B).
          const terrain = await page.getByText('Sun from terrain only').count()
          const group = await page.getByText('No face measured', { exact: true }).count()
          const sunRows = await page.locator('[data-crag-wall]', { hasText: /Sun: / }).count()
          const rows = await page.locator('[data-crag-wall]').count()
          check(
            'a crag the owner has not confirmed lists its walls under No face measured, with no sun hours',
            terrain === 0 && group === 1 && sunRows === 0 && rows >= 1,
            `${terrain} terrain heading(s); ${group} group heading(s); ${sunRows} sun row(s); ${rows} row(s)`,
          )
          // Variant B (owner, 2026-11-29): the Crag tab's order is fixed, and the field guide starts closed.
          const rearrange = await page.getByRole('button', { name: 'Rearrange cards' }).count()
          const guideOpen = await page.locator('details', { hasText: 'About this rock' }).evaluate((d) => (d as HTMLDetailsElement).open).catch(() => null)
          check('the Crag tab has no Rearrange cards, and About this rock starts closed', rearrange === 0 && guideOpen === false, `${rearrange} button(s); open ${guideOpen}`)
        }
      }
      await rearrangeCards()
      await cragWalls()
      await gaugeTabs()
      await wisconetGround()
      // gaugeTabs and wisconetGround leave the page on a crag they have since
      // deleted. The steps after everyTab read this crag's screen, so return to it.
      await page.goto(`${WEB}/location/${locationId}`)
      await page.getByRole('tab').first().waitFor({ timeout: 60_000 })
    }

    // Devil's Lake (#589 part 3): Rain and Ground, the Ground tab read from
    // Wisconet and said against the last 30 days, never "for the date".
    async function wisconetGround(): Promise<void> {
      const auth = token
      if (auth === null) return
      const made = await api<Location>('POST', '/locations', auth, { ...WISCONET_CRAG, is_climbing_location: true })
      const id = made.payload.data?.id ?? null
      check(
        "Devil's Lake saves as its known crag",
        made.status === 201 && made.payload.data?.known_crag === 'devils-lake',
        `got ${made.status}, ${made.payload.data?.known_crag ?? 'no crag'}`,
      )
      if (id === null) return
      try {
        await page.goto(`${WEB}/location/${id}`)
        await page.getByRole('tab').first().waitFor({ timeout: 60_000 })
        const soilAnswer = page.waitForResponse((r) => r.url().includes('/api/v1/soil/'), { timeout: 60_000 }).catch(() => null)
        await page.getByRole('tab', { name: 'Precip', exact: true }).click()
        await soilAnswer
        await page.waitForTimeout(500)
        const strip = page.getByRole('tablist', { name: 'Gauges' })
        const shown = await strip
          .waitFor({ timeout: 60_000 })
          .then(() => true)
          .catch(() => false)
        check("Devil's Lake gets the Gauges tabs", shown)
        if (!shown) return
        const names = await strip.getByRole('tab').allInnerTexts()
        const ground = names.find((n) => /^ground/i.test(n)) ?? ''
        check(
          "Devil's Lake has a Ground tab whose word says lately, or that there is no reading",
          /lately|No reading|Frozen/i.test(ground),
          names.join(' | '),
        )
        const groundTab = strip.getByRole('tab', { name: /^ground/i })
        await groundTab.click()
        const panelId = (await groundTab.getAttribute('aria-controls')) ?? ''
        const panel = page.locator(`[id="${panelId}"]`)
        const text = (await panel.innerText().catch(() => '')).replace(/\s+/g, ' ')
        check('the Ground tab names Wisconet Prairie du Sac', /Wisconet Prairie du Sac/.test(text), text.slice(-160))
        check('the Ground tab never says "for the date" at a Wisconet station', !/for the date/.test(text), text.slice(0, 160))
        await narrowText()
        await screen('tab-precip-ground-wisconet')
      } finally {
        await api<null>('DELETE', `/locations/${id}`, auth)
      }
    }

    // The Precip tab's Gauges card (#589): at a crag with a river gauge and a
    // NOAA station, Rain, River and Ground in tabs, each with its word; the
    // River and Ground tabs draw their charts; the river card has left the Crag tab.
    async function gaugeTabs(): Promise<void> {
      // Narrowed above, but a closure does not keep the narrowing.
      const auth = token
      if (auth === null) return
      const made = await api<Location>('POST', '/locations', auth, { ...RIVER_CRAG, is_climbing_location: true })
      const riverId = made.payload.data?.id ?? null
      check(
        'Robinson Park saves as its known crag',
        made.status === 201 && made.payload.data?.known_crag === 'robinson-park',
        `got ${made.status}, ${made.payload.data?.known_crag ?? 'no crag'}`,
      )
      if (riverId === null) return
      try {
        await page.goto(`${WEB}/location/${riverId}`)
        await page.getByRole('tab').first().waitFor({ timeout: 60_000 })
        const rainAnswer = page.waitForResponse((r) => r.url().includes('/api/v1/rain-gauges/'), { timeout: 60_000 }).catch(() => null)
        await page.getByRole('tab', { name: 'Precip', exact: true }).click()
        await rainAnswer
        // The Rain tab's word follows the answer by a render.
        await page.waitForTimeout(500)
        const strip = page.getByRole('tablist', { name: 'Gauges' })
        const shown = await strip
          .waitFor({ timeout: 60_000 })
          .then(() => true)
          .catch(() => false)
        check('a crag with river, rain and soil gauges gets the Gauges tabs', shown)
        if (!shown) return
        const names = await strip.getByRole('tab').allInnerTexts()
        check(
          'the tabs are Rain, River then Ground, each with a status word',
          // The names are uppercased by CSS, which innerText reflects; a dash is a pending or empty answer.
          names.length === 3 &&
            /^rain\s*[^\s—]/i.test(names[0] ?? '') &&
            /^river\s*[^\s—]/i.test(names[1] ?? '') &&
            /^ground\s*[^\s—]/i.test(names[2] ?? ''),
          names.join(' | '),
        )
        await strip.getByRole('tab', { name: /^river/i }).click()
        const chart = await page
          .getByRole('img', { name: /gage height/ })
          .waitFor({ timeout: 10_000 })
          .then(() => true)
          .catch(() => false)
        const riverWord = (names[1] ?? '').replace(/^river\s*/i, '')
        // A reading draws its chart; only a request that failed or a USGS gap has none.
        check('the River tab draws the 15-day chart when USGS answered', chart || /No reading/.test(riverWord), riverWord)
        await narrowText()
        await screen('tab-precip-river')
        await strip.getByRole('tab', { name: /^ground/i }).click()
        const soilChart = await page
          .getByRole('img', { name: /Soil moisture at 5 cm/ })
          .waitFor({ timeout: 10_000 })
          .then(() => true)
          .catch(() => false)
        const groundWord = (names[2] ?? '').replace(/^ground\s*/i, '')
        // A reading draws its chart; only a failed request or a station gap has none.
        check('the Ground tab draws the 15-day chart when NCEI answered', soilChart || /No reading/.test(groundWord), groundWord)
        await narrowText()
        await screen('tab-precip-ground')
        await page.getByRole('tab', { name: 'Crag', exact: true }).click()
        await page.waitForTimeout(1_000)
        const onCrag = await page.getByText('Kettle River', { exact: false }).count()
        check('the river card has left the Crag tab', onCrag === 0, `${onCrag} match(es)`)
      } finally {
        await api<null>('DELETE', `/locations/${riverId}`, auth)
      }
    }

    // The reader's card order (owner, 2026-11-03): moved, kept over a reload, and reset.
    async function rearrangeCards(): Promise<void> {
      // Precip: Hourly lost its cards when it became rows (#667). The last card moves up one,
      // whichever cards this crag has, so the check does not depend on the gauge card.
      // The cards, and so the button, draw only once the precipitation history loads. Its fetch
      // retries upstream for up to FETCH_BUDGET_MS (45 s), so the wait outlasts that; when it
      // fails the tab shows its error card, a FAIL carrying the upstream tally rather than a
      // locator timeout that stopped the run (2026-12-08, after Open-Meteo timed out on reload).
      const open = async (when: string): Promise<boolean> => {
        await page.getByRole('tab', { name: 'Precip', exact: true }).click()
        const button = page.getByRole('button', { name: 'Rearrange cards' })
        const failed = page.getByText("Couldn't load the precipitation history.")
        const shown = await button
          .or(failed)
          .first()
          .waitFor({ timeout: 60_000 })
          .then(() => true, () => false)
        const ok = shown && !(await failed.isVisible())
        if (!ok) check(`the Precip tab loads its cards ${when}`, false, shown ? 'error card shown' : 'neither cards nor error within 60 s')
        else await button.click()
        return ok
      }
      const leave = () => page.getByRole('tab', { name: 'Crag', exact: true }).click()
      const rows = () => page.$$eval('[data-card-row]', (r) => r.map((e) => (e as HTMLElement).dataset['cardRow']).join())
      if (!(await open('to rearrange'))) return leave()
      const before = await rows()
      const ids = before.split(',')
      const swapped = [...ids.slice(0, -2), ...ids.slice(-2).reverse()].join()
      await page.getByRole('button', { name: /^Move .+ up$/ }).last().click()
      const moved = await rows()
      check('Rearrange cards moves the last card up one', ids.length >= 2 && moved === swapped, `${before} → ${moved}`)
      await page.getByRole('button', { name: 'Done' }).click()
      await page.reload()
      await page.getByRole('tab').first().waitFor({ timeout: 60_000 })
      if (!(await open('after a reload'))) return leave()
      const kept = await rows()
      check('the card order survives a reload', kept === moved, kept)
      await page.getByRole('button', { name: 'Reset order' }).click()
      const reset = await rows()
      check('Reset order restores Precip', reset === before, reset)
      await page.getByRole('button', { name: 'Done' }).click()
      // `cragWalls` runs next and starts on the tab `everyTab` ended on.
      await leave()
    }

    // A wall opens inside the Crag tab (#713): the dock stays with Crag chosen,
    // the page reads the wall's damp, Watch for damp is saved, the row then
    // carries the damp word, and the crumb steps back up to the list.
    async function cragWalls(): Promise<void> {
      const row = page.locator('[data-crag-wall]').first()
      const name = ((await row.locator('span').first().innerText()).split('\n')[0] ?? '').trim()
      await row.click()
      await page.waitForURL(/\/wall\/[^/?]+/, { timeout: 30_000 })
      const cragChosen = async () =>
        (await page.getByRole('tab').count()) === 5 &&
        (await page.getByRole('tab', { name: 'Crag' }).getAttribute('aria-selected')) === 'true'
      check('a wall opens inside the Crag tab, under the dock', await cragChosen())
      // Waited for: the page draws a placeholder until the crag's walls load.
      const damp = await page
        .getByRole('heading', { name: /^Damp/ })
        .waitFor({ timeout: 30_000 })
        .then(() => true, () => false)
      check('the wall page reads its damp', damp)
      await screen('crag-wall')

      const toggle = page.getByRole('switch', { name: /Watch for damp/ })
      await toggle.waitFor({ timeout: 30_000 })
      await page.waitForFunction(() => !document.querySelector('[role="switch"]')?.hasAttribute('disabled'), null, { timeout: 30_000 })
      const saved = page.waitForResponse((r) => r.url().includes('/api/v1/wall-watches/') && r.request().method() === 'PUT', { timeout: 30_000 })
      await toggle.click()
      const put = await saved
      check('Watch for damp saves', put.status() === 200 && (await toggle.getAttribute('aria-checked')) === 'true', `${put.status()}`)

      await page.getByRole('button', { name: '‹ Walls' }).click()
      await page.waitForURL(/\?tab=crag/, { timeout: 30_000 })
      check('the crumb steps back up to the walls', await cragChosen())
      const watchedRow = page.locator('[data-crag-wall]', { hasText: name }).first()
      const word = await watchedRow.innerText()
      check(
        'a watched wall’s row carries the damp word',
        /Likely damp|Could be damp|No condensation|No reading/.test(word),
        word.replace(/\s+/g, ' '),
      )
      await screen('crag-walls-watched')
    }

    // 1b. What arrives inside a screen (owner, 2026-10-21, the motion mockup),
    // read from the animations the browser actually ran rather than a frame.
    // In contexts of its own, so the crag it opens is not already cached for 2a.
    async function signedIn(options: { reducedMotion?: 'reduce' } = {}) {
      const context = await newContext(options)
      const tab = await context.newPage()
      await tab.goto(`${WEB}/login`)
      await tab.getByLabel('Username').fill(USERNAME)
      await tab.getByLabel('Passphrase').fill(PASSPHRASE)
      await tab.getByRole('button', { name: /sign in|log in/i }).click()
      await tab.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 })
      return { context, tab }
    }
    async function motionChecks(): Promise<void> {
      const { context: moving, tab: page } = await signedIn()
      try {
        await motionSteps(page)
      } finally {
        await moving.close()
      }
    }
    async function motionSteps(page: Page): Promise<void> {
      const watch = () =>
        page.evaluate(() => {
          // No named functions in here: tsx wraps them in a `__name` the page does not have.
          const m = { seen: new Set<string>(), clipMin: 1, bead: false, timer: 0 }
          m.timer = window.setInterval(() => {
            for (const a of document.getAnimations()) {
              const effect = a.effect as KeyframeEffect | null
              if (effect?.pseudoElement) m.seen.add(effect.pseudoElement)
              if (a instanceof CSSAnimation) m.seen.add(a.animationName)
            }
            document.querySelectorAll('[data-stream]').forEach((g) => {
              const svg = g.closest('svg')
              const width = Number(svg?.querySelector('clipPath rect')?.getAttribute('width') ?? '0')
              m.clipMin = Math.min(m.clipMin, width / ((svg?.viewBox.baseVal.width ?? 390) + 800))
              if (g.nextElementSibling?.getAttribute('opacity') === '1') m.bead = true
            })
          }, 16)
          ;(window as unknown as { __motion: typeof m }).__motion = m
        })
      const read = () =>
        page.evaluate(() => {
          const m = (window as unknown as { __motion: { seen: Set<string>; clipMin: number; bead: boolean; timer: number } }).__motion
          window.clearInterval(m.timer)
          return { seen: [...m.seen], clipMin: m.clipMin, bead: m.bead }
        })

      await page.goto(`${WEB}/`)
      await page.locator(`[data-crag-fly="name"][data-crag-fly-id="${locationId}"]`).waitFor({ timeout: 60_000 })
      await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
      await watch()
      await page.locator(`[data-crag-fly="name"][data-crag-fly-id="${locationId}"]`).click()
      await page.getByRole('tab').first().waitFor({ timeout: 30_000 })
      await page.waitForTimeout(450)
      await page.screenshot({ path: join(dir, 'motion-stream-mid.png') })
      await page.waitForTimeout(2_600)
      const open = await read()
      check(
        'opening a crag carries its name across from the list row',
        open.seen.some((s) => s.includes('wt6-crag-name')),
        open.seen.filter((s) => s.startsWith('::')).join(', '),
      )
      check('the score flies with the name', open.seen.some((s) => s.includes('wt6-crag-score')), open.seen.filter((s) => s.startsWith('::')).join(', '))

      // A crag's Today has no chart since version K (2026-12-09); the stream-in
      // now plays on the Precip tab's Next 48 hours (`LiquidFrame`).
      await watch()
      await page.getByRole('tab', { name: 'Precip', exact: true }).click()
      await page.locator('[data-stream]').first().waitFor({ timeout: 30_000 })
      await page.waitForTimeout(2_600)
      const stream = await read()
      check(
        'and the Next 48 hours chart streams in behind a lead bead',
        stream.clipMin < 0.6 && stream.bead,
        `clip reached ${(stream.clipMin * 100).toFixed(0)}% of full, bead ${stream.bead ? 'seen' : 'never seen'}`,
      )
      const settled = await page.evaluate(() =>
        Array.from(document.querySelectorAll('[data-stream]')).map((g) => {
          const rect = g.closest('svg')?.querySelector('clipPath rect')
          return {
            drawn: Number(rect?.getAttribute('width')) >= Number(g.closest('svg')?.viewBox.baseVal.width) + 800,
            beadGone: g.nextElementSibling?.getAttribute('opacity') === '0',
          }
        }),
      )
      check(
        'and every chart ends fully drawn, with no lead bead left behind',
        settled.length > 0 && settled.every((s) => s.drawn && s.beadGone),
        JSON.stringify(settled),
      )

      await watch()
      await page.getByRole('tab', { name: 'Daily' }).click()
      await page.waitForTimeout(1_500)
      const daily = await read()
      for (const name of ['wt6-pour', 'wt6-rise', 'wt6-grow-x']) {
        check(`a tab change plays ${name}`, daily.seen.includes(name), daily.seen.join(', '))
      }

      await watch()
      await page.getByRole('button', { name: 'Back to Conditions' }).click()
      await page.locator(`[data-crag-fly="name"][data-crag-fly-id="${locationId}"]`).waitFor({ timeout: 10_000 })
      await page.waitForTimeout(1_200)
      const back = await read()
      check(
        'going back carries the name into the row, which stays put',
        back.seen.some((s) => s.includes('wt6-crag-name')) && !back.seen.includes('wt6-rise'),
        back.seen.join(', '),
      )
      await page.screenshot({ path: join(dir, 'motion-list-after.png') })

      const { context: still, tab: calm } = await signedIn({ reducedMotion: 'reduce' })
      try {
        await calm.goto(`${WEB}/location/${locationId}`)
        await calm.getByRole('tab', { name: 'Precip', exact: true }).click()
        await calm.locator('[data-stream]').first().waitFor({ timeout: 60_000 })
        const drawn = await calm.evaluate(() => {
          const g = document.querySelector('[data-stream]')
          const rect = g?.closest('svg')?.querySelector('clipPath rect')
          return Number(rect?.getAttribute('width')) >= Number(g?.closest('svg')?.viewBox.baseVal.width) + 800
        })
        check('under reduced motion a chart is drawn whole at once', drawn)
      } finally {
        await still.close()
      }
    }
    await motionChecks()

    if (TABS_ONLY) {
      await everyTab()
      return
    }

    const bar = page.getByRole('navigation', { name: 'Main', includeHidden: true })

    // The list's copy is trusted only until the clock hour turns (`freshForMs`,
    // #598), so a crag opened just past the hour rightly asks again: main's run
    // at 13:00:05 on 2026-12-17 failed this way. Near the hour, wait it out and
    // reload so the list's copy belongs to the hour the step runs in. Called on
    // the list, before each step that reads what the list remembers.
    async function clearOfTheHour(): Promise<void> {
      const toNextHour = 3_600_000 - (Date.now() % 3_600_000)
      if (toNextHour >= 120_000) return
      console.log(`  (the hour turns in ${Math.ceil(toNextHour / 1_000)} s: waiting it out)`)
      await page.waitForTimeout(toNextHour + 1_000)
      await page.reload()
      await page.locator('[role="button"]').first().waitFor({ timeout: 30_000 })
      await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
    }

    // 2a. Opening a crag from its card. Pressing starts the crag screen's
    // fetches before the finger lifts, and the screen draws from the list's
    // copy of the location instead of asking for it again. Read on the recent
    // rain, which only the crag screen asks for.
    await clearOfTheHour()
    const requested: string[] = []
    const onRequest = (req: { url(): string }) => {
      if (req.url().startsWith(API)) requested.push(new URL(req.url()).pathname)
    }
    page.on('request', onRequest)
    const cardBox = await page.locator('[role="button"]').first().boundingBox()
    if (cardBox === null) throw new Error('no card on the list — stopping')
    await page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + 20)
    await page.mouse.down()
    await page.waitForTimeout(1_000)
    const heldOnList = new URL(page.url()).pathname === '/'
    const fetchedOnPress = requested.some((p) => p.endsWith(`/recent-precip/${locationId}`))
    check('pressing a card starts the crag screen’s fetches before release', heldOnList && fetchedOnPress, `still on list: ${heldOnList}; requests: ${requested.join(', ')}`)
    await page.mouse.up()
    await page.getByRole('tab').first().waitFor({ timeout: 30_000 })
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
    page.off('request', onRequest)
    const refetched = requested.filter((p) => p.endsWith(`/locations/${locationId}`))
    check('the crag screen reuses the list’s copy of the location', refetched.length === 0, `fetched ${refetched.length}×`)

    // 2b. A tapped card opens its crag at once, even when the crag screen's
    // own fetches are slow (its recent rain held back 8 s here). A brief wait for data was tried and
    // removed: the owner found the tap laggy (2026-10-01). Tapped once the
    // list has its weather: a tap while every card was still fetching
    // measured the list's own load (368–1048 ms under software rendering).
    await page.goto(`${WEB}/`)
    const firstCard = page.locator('[role="button"]').first()
    await firstCard.waitFor({ timeout: 30_000 })
    const splash = page.getByRole('status', { name: 'Loading your crags' })
    await splash.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => undefined)
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
    const slowCragFetch = `${API}/api/v1/recent-precip/**`
    let cragHeld = false
    let cragReleased = false
    await page.route(slowCragFetch, async (route) => {
      cragHeld = true
      await new Promise((r) => setTimeout(r, 8_000))
      cragReleased = true
      await route.continue().catch(() => undefined)
    })
    // "At once" is read as order, not as a time budget: the budget was 250 ms, and
    // a tap measures 57–107 ms on CI but passed 250 on a starved runner. A timer
    // set as the click begins fires once its handlers have run; by then the app has
    // either started the screen change (`useNavigate` stamps `data-page`, or the
    // address has moved) or put it off, however briefly.
    await page.evaluate(() => {
      document.addEventListener(
        'click',
        () =>
          window.setTimeout(() => {
            const started = 'page' in document.documentElement.dataset || location.pathname.startsWith('/location/')
            document.body.dataset['tapStarted'] = String(started)
          }, 0),
        { capture: true, once: true },
      )
    })
    await firstCard.click()
    const cragOpened = await page
      .waitForURL(/\/location\//, { timeout: 7_000 })
      .then(() => !cragReleased)
      .catch(() => false)
    const tapStarted = await page.evaluate(() => document.body.dataset['tapStarted'])
    check(
      'a tapped card opens its crag at once, without waiting on a slow crag',
      cragOpened && cragHeld && tapStarted === 'true',
      `opened while the crag's rain was held: ${cragOpened}; rain asked for: ${cragHeld}; started by the tap itself: ${tapStarted}`,
    )
    await page.unroute(slowCragFetch)

    // 2c. The opening splash: up on a cold load until the cards have their
    // weather, lifted at the cap when they are slow, and never shown on a
    // return to the list. Forecasts are held back 3 s here, and the list
    // request that carries them (#606).
    const slowForecast = /\/api\/v1\/(forecast\/|list$)/
    await page.route(slowForecast, async (route) => {
      await new Promise((r) => setTimeout(r, 3_000))
      await route.continue().catch(() => undefined)
    })
    // The device remembers an empty list, as if every crag were added
    // elsewhere: the splash must wait for the real list, not lift on this one.
    // The cards' weather from the steps above is forgotten too, or the list
    // draws from it and the splash rightly never rises.
    // Edited from a same-origin page with no app on it (the icon), so nothing
    // the previous screen still runs can write the cards back between this
    // and the reload. The nightlies of 2026-11-19 and -20 saw no splash; a
    // fresh snapshot written back is one way (unconfirmed), the `load` below another.
    await page.goto(`${WEB}/icons/icon-192.png`)
    await page.evaluate(() => {
      localStorage.setItem('wt6.locations', '[]')
      localStorage.removeItem('wt6.cards')
    })
    // Watched from the navigation's commit, not its `load`: the splash lifts
    // at `SPLASH_MAX_MS` (1 s) after the list mounts, and a `load` that comes
    // later on a starved runner would miss it.
    await page.goto(`${WEB}/`, { waitUntil: 'commit' })
    const splashUp = await splash
      .waitFor({ timeout: 10_000 })
      .then(() => true)
      .catch(() => false)
    const splashSeen = Date.now()
    // Timed alongside the screenshot, so a slow capture is not read as the splash staying up.
    const splashLifted = splash
      .waitFor({ state: 'detached', timeout: 5_000 })
      .then(() => Date.now())
      .catch(() => Date.now())
    const splashShot = join(dir, `${String(passed + failed).padStart(2, '0')}-splash.png`)
    await page.screenshot({ path: splashShot })
    check(`a cold load holds the opening splash while the cards load  →  ${splashShot}`, splashUp)
    const splashFor = (await splashLifted) - splashSeen
    check(
      'and lifts at the cap when the cards are slow, not when they arrive',
      (await splash.count()) === 0 && splashFor < 1_800,
      `up for ${splashFor} ms`,
    )
    await page.unroute(slowForecast)
    await firstCard.click()
    await page.getByRole('tab').first().waitFor({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Back to Conditions' }).click()
    await firstCard.waitFor({ timeout: 10_000 })
    check('coming back to the list shows no splash', (await splash.count()) === 0)

    // 2d. A reopen draws the cards from what this device remembers — no
    // splash, the age in the header — while every weather call is held back;
    // then the live copies replace them. "Before the API answers" is checked
    // as no held call released yet, not as a time budget: a 1.5 s budget
    // failed on a slow CI runner that was still loading vite's modules
    // (2026-10-26).
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
    // The memory is dropped at the hour too, and 2a's wait can be minutes behind.
    await clearOfTheHour()
    const rememberedSaved = await page.evaluate(() => localStorage.getItem('wt6.cards') !== null)
    check('the list remembers its cards’ weather on this device', rememberedSaved)
    const slowWeather = /\/api\/v1\/((forecast|conditions|alerts)\/|list$)/
    let weatherReleased = false
    await page.route(slowWeather, async (route) => {
      await new Promise((r) => setTimeout(r, 8_000))
      weatherReleased = true
      await route.continue().catch(() => undefined)
    })
    // Aged past the query client's freshness (15 min, never across the hour),
    // so it is drawn as a placeholder; a fresh one is trusted outright (below).
    // Between 00:00 and 00:16 no stamp is both stale and from today, so a run
    // there waits for 00:17 on the browser's clock rather than fail (a PR run
    // lands there about one time in ninety).
    const sinceMidnightMs = await page.evaluate(() => {
      const d = new Date()
      return d.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
    })
    if (sinceMidnightMs < 17 * 60_000) {
      const wait = 17 * 60_000 - sinceMidnightMs
      console.log(`  (just past midnight: waiting ${Math.ceil(wait / 60_000)} min for a stamp that is both stale and today's)`)
      await page.waitForTimeout(wait)
    }
    await page.evaluate(() => {
      const raw = localStorage.getItem('wt6.cards')
      if (raw === null) return
      const snapshot = JSON.parse(raw) as { savedAt: number }
      snapshot.savedAt = Date.now() - 16 * 60_000
      localStorage.setItem('wt6.cards', JSON.stringify(snapshot))
    })
    const reopened = Date.now()
    await page.goto(`${WEB}/`, { waitUntil: 'domcontentloaded' })
    const drawn = await firstCard
      .getByText(/^Dryness:/)
      .waitFor({ timeout: 7_000 })
      .then(() => !weatherReleased)
      .catch(() => false)
    const drawnAfter = Date.now() - reopened
    const header = await page.locator('header').innerText()
    const rememberedShot = join(dir, `${String(passed + failed).padStart(2, '0')}-list-remembered.png`)
    await page.screenshot({ path: rememberedShot })
    check(
      `a reopen draws the cards’ weather from memory, before the API answers  →  ${rememberedShot}`,
      drawn && (await splash.count()) === 0,
      `drawn: ${drawn} after ${drawnAfter} ms; splash: ${await splash.count()}`,
    )
    check('and the header says how old it is', /updated .* · refreshing/.test(header), header.replace(/\s+/g, ' '))
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
    await page.unroute(slowWeather)
    const refreshedHeader = await page.locator('header').innerText()
    check('then the live copies replace them', !/refreshing/.test(refreshedHeader), refreshedHeader.replace(/\s+/g, ' '))

    // A reopen inside the freshness window trusts what this device holds and
    // asks for no weather at all (#598): each request saved is a cold start.
    const weatherAsked: string[] = []
    const onWeather = (req: { url(): string }) => {
      if (slowWeather.test(req.url())) weatherAsked.push(new URL(req.url()).pathname)
    }
    page.on('request', onWeather)
    await page.goto(`${WEB}/`, { waitUntil: 'domcontentloaded' })
    await firstCard.getByText(/^Dryness:/).waitFor({ timeout: 30_000 }).catch(() => undefined)
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
    page.off('request', onWeather)
    const freshHeader = await page.locator('header').innerText()
    check(
      'a reopen inside 15 minutes asks for no list, forecast, conditions or alerts',
      weatherAsked.length === 0 && !/refreshing/.test(freshHeader),
      `asked: ${weatherAsked.join(', ') || 'none'}; header: ${freshHeader.replace(/\s+/g, ' ')}`,
    )

    // By 4d the full run's list has three rows: this crag, a crag a trip
    // added, and a town found by GPS. The same three, straight through the API.
    if (LIST_ONLY) {
      for (const place of [
        { ...SECOND_CRAG, is_climbing_location: true },
        { name: `ZZ UI check — Edina ${STAMP}`, lat: 44.8897, lon: -93.3499, is_climbing_location: false },
      ]) {
        const made = await api<Location>('POST', '/locations', token, place)
        check(`POST /locations adds ${place.name}`, made.status === 201, `got ${made.status}`)
      }
      await listChecks(token)
      return
    }

    // 3. Every detail tab.
    await everyTab()
    const tabs = await page.getByRole('tab').allInnerTexts()

    // 3b. The Overview says what is lowering a shown score (#218), and explains the score.
    await page.getByRole('tab', { name: tabs[0]!.trim() }).click()
    const hero = await page.locator('[data-hero]').innerText()
    const overviewText = await page.getByRole('tabpanel').innerText()
    // A score under 100 has something lowering it, and Why it is N names it (Today,
    // version K, 2026-12-09); at 100 there may be none.
    const shownScore = /^\s*(\d+)\s*$/m.exec(hero)?.[1]
    // On the tape every model answered, so a missing score is ours. Live, it can be upstream's.
    check('the Overview shows a score', shownScore !== undefined || !REPLAY, hero.replace(/\s+/g, ' ').slice(0, 300))
    if (shownScore === undefined) console.log('  skip  what is lowering the score: none is shown')
    check(
      'the Overview says what is lowering a shown score',
      shownScore === undefined ||
        shownScore === '100' ||
        (overviewText.includes(`Why it is ${shownScore}`) && /Biggest cost first/.test(overviewText)),
      hero.replace(/\s+/g, ' ').slice(0, 300),
    )
    // Why it is N links to How the score works on Profile.
    const explainerLink = page.getByRole('tabpanel').getByRole('link', { name: 'How the score works ›' })
    if ((await explainerLink.count()) > 0) {
      await explainerLink.click()
      await page.waitForURL(/\/profile#score$/, { timeout: 10_000 }).catch(() => undefined)
      check('Why it is N links to How the score works on Profile', /\/profile#score$/.test(page.url()), page.url())
      await page.goto(`${WEB}/location/${locationId}`)
      await page.getByRole('tab').first().waitFor({ timeout: 30_000 })
    }

    // The one bottom bar (#755, owner 2026-12-10): equal slots, so choosing a tab
    // moves no tab sideways (owner, 2026-12-09), and only the chosen one is selected.
    const tabLefts = () =>
      page.getByRole('tablist').evaluate((list) =>
        Array.from(list.querySelectorAll('[role="tab"]')).map((t) => Math.round(t.getBoundingClientRect().left)),
      )
    const leftsBefore = await tabLefts()
    await page.getByRole('tab', { name: 'Daily' }).click()
    await page.waitForTimeout(400)
    const leftsAfter = await tabLefts()
    const chosen = await page.getByRole('tablist').evaluate((list) =>
      Array.from(list.querySelectorAll('[role="tab"]'))
        .filter((t) => t.getAttribute('aria-selected') === 'true' && t.getAttribute('data-on') === 'true')
        .map((t) => t.textContent?.trim() ?? ''),
    )
    check(
      'choosing a tab selects it alone and moves no tab sideways',
      JSON.stringify(leftsBefore) === JSON.stringify(leftsAfter) && chosen.length === 1 && chosen[0] === 'Daily',
      `lefts ${leftsBefore.join(',')} → ${leftsAfter.join(',')}; chosen ${chosen.join(',')}`,
    )
    const tabTall = await page
      .getByRole('tab', { name: 'Daily' })
      .evaluate((el) => el.getBoundingClientRect().height)
    check('a location tab is at least 40px tall to tap', tabTall >= 40, `${tabTall}px`)
    // UX-09: the arrow keys move along the tabs, and only the chosen one is a Tab stop.
    await page.getByRole('tab', { name: 'Daily' }).focus()
    await page.keyboard.press('ArrowRight')
    const arrowed = await page.getByRole('tablist').evaluate((list) => ({
      focused: document.activeElement?.textContent?.trim() ?? '',
      chosen: list.querySelector('[aria-selected="true"]')?.textContent?.trim() ?? '',
      stops: Array.from(list.querySelectorAll<HTMLElement>('[role="tab"]')).filter((t) => t.tabIndex === 0).length,
      panel: document.getElementById(list.querySelector('[aria-selected="true"]')?.getAttribute('aria-controls') ?? '')?.getAttribute('role') ?? null,
    }))
    check(
      'an arrow key moves to the next tab, which alone takes Tab and names its panel',
      arrowed.focused === 'Hourly' && arrowed.chosen === 'Hourly' && arrowed.stops === 1 && arrowed.panel === 'tabpanel',
      JSON.stringify(arrowed),
    )
    // UX-15: a refresh that needs no pull, and UX-03: the app's live region is always there.
    const refreshAsked = page
      .waitForRequest((r) => r.method() === 'GET' && r.url().includes('/api/v1/forecast/'), { timeout: 10_000 })
      .then(() => true, () => false)
    await page.getByRole('button', { name: 'Refresh' }).click()
    check('Refresh under a crag asks for the forecast again', await refreshAsked)
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
    check('the page has one live region for loading and errors', (await page.locator('[data-loading-status][role="status"]').count()) === 1)
    // UX-11: a new screen takes focus to its heading and names the browser tab.
    await page.getByRole('button', { name: 'Back to Conditions' }).click()
    await page.waitForURL(`${WEB}/`, { timeout: 10_000 }).catch(() => undefined)
    const headingFocused = await page
      .waitForFunction(() => document.activeElement?.tagName === 'H1' && document.activeElement.textContent === 'Conditions', undefined, { timeout: 10_000 })
      .then(() => true, () => false)
    check('a new screen puts focus on its heading and its name in the title', headingFocused && (await page.title()).startsWith('Conditions'), await page.title())
    // UX-12: Profile draws in one go.
    const profileShift = await layoutShift(page, `${WEB}/profile`)
    check(`Profile moves less than ${LARGEST_SHIFT} while it loads`, profileShift < LARGEST_SHIFT, profileShift.toFixed(3))
    // How the score works lives on Profile only, reached by its anchor.
    await page.goto(`${WEB}/profile#score`)
    const explainer = page.getByRole('heading', { name: 'How the score works' })
    await explainer.waitFor({ timeout: 10_000 }).catch(() => undefined)
    const top = await explainer.evaluate((el) => el.getBoundingClientRect().top).catch(() => null)
    check(
      'How the score works opens Profile at its explanation',
      /\/profile#score$/.test(page.url()) && top !== null && top >= 0 && top < 400,
      `${page.url()} top=${top}`,
    )
    await narrowText()
    await screen('score-explainer')
    await page.goto(`${WEB}/location/${locationId}`)

    // 3a. A crag is drilled into: the app bar slides away and the crag's dock
    // takes its place, and back brings the bar back. Then every section by
    // tapping the bar.
    await page.getByRole('tab').first().waitFor({ timeout: 30_000 })
    await page.waitForTimeout(700)
    const barAway = await bar.evaluate((el) => ({
      hidden: el.getAttribute('aria-hidden') === 'true' && el.hasAttribute('inert'),
      below: el.getBoundingClientRect().top >= window.innerHeight,
    }))
    const dockBox = await page.getByRole('tablist').boundingBox()
    check(
      'a crag sends the app bar below the screen, out of reach',
      barAway.hidden && barAway.below,
      JSON.stringify(barAway),
    )
    // The bar is the tablist's pane (`TabStrip`'s `tabBarPane`): edge to edge, on the bottom edge.
    const pane = await page.getByRole('tablist').evaluate((list) => {
      const r = (list.parentElement ?? list).getBoundingClientRect()
      return { left: r.left, width: r.width, bottom: r.bottom }
    })
    check(
      'and its tabs sit in the full-width bar on the bottom edge',
      dockBox !== null && dockBox.y > VIEWPORT.height / 2 && Math.abs(pane.left) < 1 && Math.abs(pane.width - VIEWPORT.width) < 1 && Math.abs(pane.bottom - VIEWPORT.height) < 1,
      `bar ${pane.left}+${pane.width}, bottom ${pane.bottom}; tabs at ${dockBox?.y ?? 'none'}`,
    )
    await page.getByRole('tab', { name: 'Daily' }).click()
    const slim = page.locator('header').first()
    const slimText = (await slim.innerText()).replace(/\s+/g, ' ')
    await page.mouse.wheel(0, 900)
    await page.waitForTimeout(300)
    const slimTop = await slim.evaluate((el) => el.getBoundingClientRect().top)
    check(
      'off Overview the slim header names the crag and the best day, and stays put as the tab scrolls',
      /best day/.test(slimText) && /ZZ UI check/i.test(slimText) && Math.abs(slimTop) < 1,
      `${slimText.slice(0, 160)} · top ${slimTop}`,
    )
    await screen('tab-daily-scrolled')
    // The chosen tab fills its glyph; the others show only its outline (`globals.css`, `.wt6-tab`).
    const fills = await page.getByRole('tablist').evaluate((list) =>
      Array.from(list.querySelectorAll('[role="tab"]')).map((t) => ({
        on: t.getAttribute('aria-selected') === 'true',
        fill: getComputedStyle(t.querySelector('.wt6-tab-fill') ?? t).opacity,
      })),
    )
    check(
      'the chosen tab fills its glyph and no other does',
      fills.length > 1 && fills.every((f) => (f.on ? f.fill === '1' : f.fill === '0')),
      JSON.stringify(fills),
    )
    // Every value `data-page` takes on the way back, as a page transition sets and clears it.
    await page.evaluate(() => {
      const seen: string[] = []
      ;(window as unknown as { pagesSeen: string[] }).pagesSeen = seen
      new MutationObserver(() => {
        const v = document.documentElement.dataset.page
        if (v !== undefined) seen.push(v)
      }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-page'] })
    })
    await page.getByRole('button', { name: 'Back to Conditions' }).click()
    await page.waitForTimeout(150)
    await screen('page-fade-midway', 5)
    await page.waitForURL((u) => u.pathname === '/', { timeout: 10_000 }).catch(() => undefined)
    await page.waitForTimeout(500)
    const barBack = await bar.evaluate((el) => el.getAttribute('aria-hidden') !== 'true' && el.getBoundingClientRect().top < window.innerHeight)
    check('back returns a crag to the list, and the app bar with it', new URL(page.url()).pathname === '/' && barBack, page.url())
    const pagesSeen = await page.evaluate(() => (window as unknown as { pagesSeen: string[] }).pagesSeen)
    const pageNow = await page.evaluate(() => document.documentElement.dataset.page ?? null)
    check(
      'and the crag fades out to the list in a page transition, cleared once it lands',
      pagesSeen.includes('fade') && pageNow === null,
      `seen ${pagesSeen.join(', ') || 'nothing'}; now ${pageNow}`,
    )
    for (const section of ['Map', 'Trips', 'Profile']) {
      await bar.getByRole('link', { name: section }).click()
      await screen(`section-${section.toLowerCase()}`, 5)
      const lit = await bar.locator('[aria-current="page"]').getAttribute('aria-label')
      check(`the bar lights ${section} on its own screen`, lit === section, `lit: ${lit}`)
    }

    // 3m. The Map tab: the crag as a pin, its contours close up, and a
    // right-click (a long-press on a phone) carried through to /add's save form.
    // It runs on the dev server, so the production CSP is not applied here.
    // Radar is on when the tab opens: the timeline names the frame's time, and
    // the tiles asked for are that frame's, so both are watched from before the
    // page loads. A replayed run answers every IEM tile blank (`newContext`); a
    // live run fetches them.
    const radarTiles = RADAR_TILES
    const radarStamps = new Set<string>()
    const radarFailures: string[] = []
    const watchRadar = (r: { url(): string; status(): number }) => {
      const stamp = radarTiles.exec(r.url())?.[1]
      if (stamp === undefined) return
      radarStamps.add(stamp)
      if (r.status() >= 400) radarFailures.push(`${r.status()} ${r.url()}`)
    }
    page.on('response', watchRadar)
    // Caught where it is made: the steps before its await can outlast the timeout
    // or throw, and an unhandled rejection would end the run before cleanup.
    const radarLayers = page
      .waitForResponse((r) => r.url().endsWith('/radar/layers'), { timeout: 30_000 })
      .catch(() => null)
    await page.goto(`${WEB}/map`)
    const pin = page.getByRole('button', { name: new RegExp(`^ZZ UI check — Taylors Falls ${STAMP}`) })
    const pinShown = await pin.waitFor({ timeout: 30_000 }).then(() => true).catch(() => false)
    check('the map draws the saved crag as a pin', pinShown)
    const pinBox = await pin.boundingBox()
    check(
      'its label, score included, fits on screen however long the name',
      pinBox !== null && pinBox.x + pinBox.width <= VIEWPORT.width,
      `ends at ${pinBox ? pinBox.x + pinBox.width : '?'}`,
    )
    // #309: colliding labels step down to the score, then the dot. A lone pin
    // collides with nothing, so it keeps its name; a measuring slip that read a
    // pin against its own dot would hide every label on the map.
    await page.waitForTimeout(500)
    const pinLevel = await pin.getAttribute('data-pin-level')
    const nameShown = await pin.locator('[data-pin-name]').isVisible()
    check('a lone pin keeps its whole label', pinLevel === 'full' && nameShown, `level ${pinLevel ?? '?'}, name ${nameShown ? 'shown' : 'hidden'}`)
    await page.locator('.maplibregl-canvas').waitFor({ timeout: 30_000 })
    const attribution = (await page.locator('.maplibregl-ctrl-attrib').innerText().catch(() => '')).replace(/\s+/g, ' ')
    check(
      'with OpenFreeMap, OpenMapTiles, OpenStreetMap and the terrain credited',
      /OpenFreeMap/.test(attribution) && /© OpenMapTiles/.test(attribution) && /© OpenStreetMap contributors/.test(attribution) && /Mapzen \/ AWS Open Data/.test(attribution),
      attribution,
    )
    const attribBox = await page.locator('.maplibregl-ctrl-attrib').boundingBox()
    const barBox = await bar.boundingBox()
    check(
      'and the credit clear of the bottom bar',
      attribBox !== null && barBox !== null && attribBox.y + attribBox.height <= barBox.y,
      `credit ends ${attribBox ? attribBox.y + attribBox.height : '?'}, bar starts ${barBox?.y ?? '?'}`,
    )
    await page.waitForTimeout(3_000)
    await screen('map', 5)

    const layersResponse = await radarLayers
    const layersBody = (layersResponse === null ? null : await layersResponse.json().catch(() => null)) as {
      data?: { past?: string[] | null; rain_24h?: { end_at?: string } | null }
    } | null
    const validAt = layersBody?.data?.past?.at(-1) ?? ''
    const stampOf = (iso: string) => iso.slice(0, 16).replace(/[-T:]/g, '')
    const radarTime = page.getByRole('slider', { name: 'Radar time' })
    const radarNamed = await radarTime.waitFor({ timeout: 15_000 }).then(() => true).catch(() => false)
    const timeText = radarNamed ? ((await radarTime.getAttribute('aria-valuetext')) ?? '') : ''
    check('the radar timeline names its newest frame’s time', /^Radar \d{1,2}:\d{2}.*latest/.test(timeText), `${timeText} (${validAt})`)
    await page.waitForTimeout(4_000)
    const expected = `ridge::USCOMP-N0Q-${stampOf(validAt)}`
    check(
      'and the tiles asked for are that frame’s alone until the timeline is touched, every one answered',
      radarStamps.size === 1 && radarStamps.has(expected) && radarFailures.length === 0,
      `layers ${[...radarStamps].join(',') || 'none'}, expected ${expected}; ${radarFailures[0] ?? 'no failures'}`,
    )
    const radarCredit = (await page.locator('.maplibregl-ctrl-attrib').innerText().catch(() => '')).replace(/\s+/g, ' ')
    check('with the radar credited to IEM', /Radar: Iowa Environmental Mesonet/.test(radarCredit), radarCredit)
    const radarLegend = page.getByRole('button', { name: /^Colour key for radar/ })
    check('and its legend shown', await radarLegend.isVisible())
    await screen('map-radar', 5)

    // The 24 hour rain total, picked from the layer menu: its span named, its own tiles and legend.
    const layerPill = page.getByRole('button', { name: /^Map layer:/ })
    const pickLayer = async (name: string) => {
      await layerPill.click()
      await page.getByRole('group', { name: 'Map layer' }).getByRole('button', { name, exact: true }).click()
    }
    radarStamps.clear()
    await pickLayer('Past 24h rain')
    const rainEnd = layersBody?.data?.rain_24h?.end_at ?? null
    const rainStatus = await page
      .getByRole('status')
      .filter({ hasText: /^Rain in the past 24 h/ })
      .waitFor({ timeout: 10_000 })
      .then(() => true)
      .catch(() => false)
    // IEM's answer is on the tape, so without a total under --replay nothing below was checked.
    if (rainEnd === null && !REPLAY) console.log('  skip  the 24 h rain total: none from IEM')
    check(
      'the layer menu’s past 24h rain names the span its total covers',
      rainEnd === null ? !REPLAY : rainStatus,
      rainEnd ?? 'no total from IEM',
    )
    await page.waitForTimeout(4_000)
    const rainLayer = rainEnd === null ? null : `mrms::p24h-${stampOf(rainEnd)}`
    check(
      'and draws that total’s tiles, with its own legend',
      rainLayer === null
        ? !REPLAY
        : radarStamps.has(rainLayer) &&
          radarFailures.length === 0 &&
          (await page.getByRole('button', { name: /^Colour key for rain totals/ }).isVisible()),
      `layers ${[...radarStamps].join(',') || 'none'}, expected ${rainLayer ?? 'none'}; ${radarFailures[0] ?? 'no failures'}`,
    )
    await screen('map-rain24', 5)

    // WEB-05: radar whose tiles fail draws the empty map a dry day draws, so it says so and
    // takes its colour key away. A blank tile beside it (every step above) says nothing.
    page.off('response', watchRadar)
    await page.route(RADAR_TILES, (route) => route.abort())
    await pickLayer('Radar')
    const saysFailed = await page
      .getByRole('slider', { name: 'Radar time' })
      .and(page.locator('[aria-valuetext*="pictures didn’t load"]'))
      .waitFor({ timeout: 20_000 })
      .then(() => true)
      .catch(() => false)
    check(
      'radar whose tiles fail says it didn’t load, with no colour key over the empty map',
      saysFailed &&
        (await page.getByText('Radar didn’t load').filter({ visible: true }).count()) > 0 &&
        (await page.getByRole('button', { name: /^Colour key/ }).count()) === 0,
      (await page.getByRole('slider', { name: 'Radar time' }).getAttribute('aria-valuetext').catch(() => null)) ?? 'no slider',
    )
    // The tiles refused here are the step's own; anything else it logged still counts.
    problems = problems.filter((p) => !/^console error: .*(ERR_FAILED|AJAXError|Failed to fetch)/.test(p))
    await screen('map-radar-failed', 5)
    await page.unroute(RADAR_TILES)
    await pickLayer('Off')
    const radarOff = await page
      .getByRole('button', { name: /^Colour key/ })
      .waitFor({ state: 'detached', timeout: 5_000 })
      .then(() => true)
      .catch(() => false)
    check(
      'and Off in the menu turns the layer off, its legend and credit with it',
      radarOff && (await layerPill.getAttribute('aria-label')) === 'Map layer: Off' && !(await page.locator('.maplibregl-ctrl-attrib').innerText()).includes('Iowa'),
    )

    await page.locator('.maplibregl-canvas').focus()
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Equal')
      await page.waitForTimeout(700)
    }
    await page.waitForTimeout(6_000)
    await screen('map-crag-z13', 5)

    const mapBox = await page.locator('.maplibregl-canvas').boundingBox()
    if (mapBox === null) throw new Error('no map canvas — stopping')
    await page.mouse.click(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 4, { button: 'right' })
    const addCard = page.getByRole('region', { name: 'Add this spot' })
    const cardShown = await addCard.waitFor({ timeout: 5_000 }).then(() => true).catch(() => false)
    check('a right-click on the map offers to add that spot', cardShown)
    await screen('map-add-card', 5)
    await addCard.getByRole('button', { name: 'Add', exact: true }).click()
    await page.waitForURL((u) => u.pathname === '/add', { timeout: 10_000 }).catch(() => undefined)
    const mapForm = await page
      .getByText(/^Picked on the map/)
      .waitFor({ timeout: 30_000 })
      .then(() => true)
      .catch(() => false)
    check('Add opens the save form on the picked point', mapForm && /[?&]lat=-?\d/.test(page.url()), page.url())
    await screen('map-add-form', 5)
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await page.waitForURL((u) => u.pathname === '/map', { timeout: 10_000 }).catch(() => undefined)
    check('back from that form returns to the map', new URL(page.url()).pathname === '/map', page.url())
    await pin.click()
    await page.waitForURL((u) => u.pathname === `/location/${locationId}`, { timeout: 10_000 }).catch(() => undefined)
    check('tapping a pin opens its crag', new URL(page.url()).pathname === `/location/${locationId}`, page.url())

    // The map outlives the tab: back from the crag it opened shows the one already drawn.
    let mapRequests = 0
    const countMapRequests = (r: { url(): string }) => {
      if (/openfreemap\.org|amazonaws\.com/.test(r.url())) mapRequests++
    }
    page.on('request', countMapRequests)
    await page.getByRole('button', { name: 'Back to Map' }).click()
    await page.waitForURL((u) => u.pathname === '/map', { timeout: 10_000 }).catch(() => undefined)
    check('back from a crag a pin opened returns to the map', new URL(page.url()).pathname === '/map', page.url())
    await pin.waitFor({ timeout: 10_000 })
    await page.waitForTimeout(2_000)
    page.off('request', countMapRequests)
    check('coming back to the map fetches nothing again', mapRequests === 0, `${mapRequests} map requests`)
    await screen('map-return', 5)

    // 3c. Settings on Profile (scoring Phase 5): a warmer high end and an
    // opening tab, saved, then a crag opening on that tab.
    await page.goto(`${WEB}/profile`)
    await page.getByRole('button', { name: /High 5° warmer/ }).waitFor({ timeout: 30_000 })
    await screen('profile')
    await page.getByRole('button', { name: /High 5° warmer/ }).click()
    await page.getByRole('group', { name: 'Open a crag on' }).getByRole('button', { name: 'Hourly' }).click()
    const prefsPut = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/preferences'))
    await page.getByRole('button', { name: 'Save' }).click()
    const prefsSent = (await prefsPut).postDataJSON() as Record<string, unknown>
    check(
      'Save sends the moved end in °C and the tab, nothing else',
      Object.keys(prefsSent).sort().join(',') === 'default_tab,temp_high_c' &&
        prefsSent['default_tab'] === 'hourly' &&
        Math.abs(Number(prefsSent['temp_high_c']) - ((65 - 32) * 5) / 9) < 1e-6,
      JSON.stringify(prefsSent),
    )
    await page.getByRole('status').filter({ hasText: 'Saved.' }).waitFor({ timeout: 15_000 })
    await screen('profile-saved')

    // 3c''. Run setup again (#543) opens the welcome screen on the saved
    // settings, and Save with nothing moved sends the version alone and
    // returns to Profile.
    await page.getByRole('button', { name: 'Run setup again' }).click()
    await page.waitForURL(`${WEB}/welcome`, { timeout: 15_000 }).catch(() => undefined)
    const highShown = await page
      .getByLabel('Too hot above')
      .getAttribute('aria-valuetext', { timeout: 15_000 })
      .catch(() => null)
    check('Run setup again opens the welcome screen on the saved range', highShown === '65°F', `${page.url()} high ${highShown}`)
    const againPut = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/preferences'))
    await page.getByRole('button', { name: 'Save and start' }).click()
    const againSent = JSON.stringify((await againPut).postDataJSON())
    const backOnProfile = await page
      .waitForURL(`${WEB}/profile`, { timeout: 15_000 })
      .then(() => true, () => false)
    check('its Save sends only the version and returns to Profile', againSent === '{"setup_version":1}' && backOnProfile, `${againSent} ${page.url()}`)

    // 3c'. Invites: the throwaway user is this process's owner, mints a link on
    // Profile, and a signed-out browser redeems it into a new account.
    process.env['DEFAULT_USER_ID'] = userId
    await page.goto(`${WEB}/profile`)
    await page.getByRole('button', { name: 'Create invite link' }).click()
    const linkBox = page.getByText(/\/join#/)
    await linkBox.waitFor({ timeout: 15_000 })
    await screen('profile-invite')
    const link = (await linkBox.innerText()).trim()
    check('the invite link points at this app’s /join', link.startsWith(`${WEB}/join#`), link)

    const joinContext = await newContext()
    const joinPage = await joinContext.newPage()
    const joinProblems: string[] = []
    joinPage.on('pageerror', (err) => joinProblems.push(`page error: ${err.message}`))
    await joinPage.goto(link)
    await joinPage.getByLabel('Username').fill(JOIN_USERNAME)
    await joinPage.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE)
    await joinPage.getByLabel('Repeat passphrase').fill(PASSPHRASE)
    const joinShot = join(dir, `${String(passed + failed).padStart(2, '0')}-join.png`)
    await joinPage.screenshot({ path: joinShot, fullPage: true })
    await joinPage.getByRole('button', { name: 'Create account' }).click()
    // A new account, so the gate sends it on to the welcome screen (#543).
    const landed = await joinPage
      .waitForURL(`${WEB}/welcome`, { timeout: 15_000 })
      .then(() => true)
      .catch(() => false)
    check(`join creates the account and opens the welcome screen  →  ${joinShot}`, landed && joinProblems.length === 0, `${joinPage.url()} ${joinProblems.join('; ')}`)
    const joinedRow = await db.select({ id: users.id }).from(users).where(eq(users.username, JOIN_USERNAME))
    joinedUserId = joinedRow[0]?.id ?? null
    check('the joined account exists', joinedUserId !== null)
    await joinContext.close()
    await page.reload()
    const joinedRowShown = await page
      .getByText(`Joined as ${JOIN_USERNAME}`)
      .waitFor({ timeout: 15_000 })
      .then(() => true, () => false)
    check('Profile lists who joined through the link', joinedRowShown)
    await page.getByRole('button', { name: 'Create invite link' }).click()
    const cancelButton = page.getByRole('button', { name: /^Cancel the link/ })
    await cancelButton.waitFor({ timeout: 15_000 })
    await screen('profile-invites')
    await cancelButton.click()
    const cancelGone = await cancelButton
      .waitFor({ state: 'detached', timeout: 15_000 })
      .then(() => true, () => false)
    const shownLinkGone = (await page.getByText(/\/join#/).count()) === 0
    check('Cancel removes the open link, and the card stops showing it', cancelGone && shownLinkGone)

    // 3d. Feedback: an open item shows with Done, and Done clears it.
    const note = `${PREFIX} feedback note`
    const noteSent = await api<null>('POST', '/feedback', token, { kind: 'app', message: note })
    check('POST /feedback saves an app note', noteSent.status === 201, `got ${noteSent.status}`)
    await page.goto(`${WEB}/feedback`)
    const item = page.locator('article').filter({ hasText: note })
    await item.waitFor({ timeout: 30_000 })
    await screen('feedback')
    await item.getByRole('button', { name: 'Done' }).click()
    const cleared = await item.waitFor({ state: 'detached', timeout: 15_000 }).then(() => true, () => false)
    check('Done clears the item from Open feedback', cleared)

    // The owner (still this throwaway user, from 3c') reads everyone's open
    // feedback on Profile, under each sender's name, and clears it there.
    const ownerNote = `${PREFIX} feedback for the owner's card`
    const ownerNoteSent = await api<null>('POST', '/feedback', token, { kind: 'app', message: ownerNote })
    check('POST /feedback saves a second note', ownerNoteSent.status === 201, `got ${ownerNoteSent.status}`)
    await page.goto(`${WEB}/profile`)
    const everyone = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Everyone’s feedback' }) })
    const ownerItem = everyone.locator('li').filter({ hasText: ownerNote })
    const ownerItemShown = await ownerItem.waitFor({ timeout: 30_000 }).then(() => true, () => false)
    const ownerItemText = ownerItemShown ? await ownerItem.innerText() : ''
    check("Profile lists everyone's feedback, named by sender", ownerItemShown && ownerItemText.includes(USERNAME), ownerItemText)
    await everyone.scrollIntoViewIfNeeded()
    await screen('profile-everyones-feedback')
    await ownerItem.getByRole('button', { name: 'Done' }).click()
    const ownerCleared = await ownerItem.waitFor({ state: 'detached', timeout: 15_000 }).then(() => true, () => false)
    check("Done clears it from everyone's feedback", ownerCleared)
    await page.goto(`${WEB}/`)
    await page.locator('[role="button"]').first().click()
    // Waited for, as the cold load below is: the tabs can draw before the
    // preferences answer, and reading the selection then raced them (#403).
    const warmHourly = await page
      .getByRole('tab', { name: 'Hourly', selected: true })
      .waitFor({ timeout: 30_000 })
      .then(() => true)
      .catch(() => false)
    const opened = await page.getByRole('tab', { selected: true }).innerText().catch(() => 'nothing')
    check('a crag now opens on the saved tab', warmHourly, `opened on ${opened}`)
    // A cold load of the crag's own URL: the preferences are still in flight
    // when the screen mounts, and the saved tab must win once they arrive.
    await page.goto(`${WEB}/location/${locationId}`)
    const coldHourly = await page
      .getByRole('tab', { name: 'Hourly', selected: true })
      .waitFor({ timeout: 30_000 })
      .then(() => true)
      .catch(() => false)
    const coldOpened = await page.getByRole('tab', { selected: true }).innerText().catch(() => 'nothing')
    check('a reload of a crag opens on the saved tab too', coldHourly, `opened on ${coldOpened}`)

    // 3e. Trips: the list, the new-trip form, a one-crag trip made through it,
    // a two-crag trip's grid and one crag of it, then a delete confirmed in-page.
    const second = await api<Location>('POST', '/locations', token, { ...SECOND_CRAG, is_climbing_location: true })
    secondLocationId = second.payload.data?.id ?? null
    check('POST /locations creates a second crag', second.status === 201 && secondLocationId !== null, `got ${second.status}`)

    // 3d′. The switcher across a crag's top: both places listed, the chosen one
    // underlined in aqua; a switch keeps the tab, swipes the content in, and
    // replaces the crag, so back still leaves for the list.
    await page.goto(`${WEB}/`)
    await page.locator('[role="button"]').first().waitFor({ timeout: 30_000 })
    await page.goto(`${WEB}/location/${locationId}?tab=daily`)
    const switcher = page.getByRole('group', { name: 'Saved places' })
    await switcher.getByRole('button', { name: SECOND_CRAG.name }).waitFor({ timeout: 30_000 })
    const placesListed = await switcher.getByRole('button').allInnerTexts()
    check(
      'a crag’s switcher lists every saved place, the open one chosen',
      placesListed.length === 2 && (await switcher.getByRole('button', { name: CRAG.name }).getAttribute('aria-pressed')) === 'true',
      placesListed.join(', '),
    )
    check('the open place leads the switcher', placesListed[0] === CRAG.name, placesListed.join(', '))
    await switcher.getByRole('button', { name: SECOND_CRAG.name }).click()
    await page.waitForURL((u) => u.pathname === `/location/${secondLocationId}`, { timeout: 10_000 }).catch(() => undefined)
    const swiped = await page.locator('.wt6-swipe').waitFor({ timeout: 5_000 }).then(() => 1, () => 0)
    // Waited for, not counted: the new crag's tabs render after the swipe starts,
    // and an instant count read 0 on a fast CI run (2026-10-21).
    const stillDaily = await page
      .getByRole('tab', { name: 'Daily', selected: true })
      .waitFor({ timeout: 10_000 })
      .then(() => 1, () => 0)
    await screen('crag-switched', 5)
    check(
      'switching crags keeps the tab and swipes the new one in',
      new URL(page.url()).pathname === `/location/${secondLocationId}` && stillDaily === 1 && swiped === 1,
      `${page.url()}; Daily selected ${stillDaily}; swipe ${swiped}`,
    )
    const placesAfter = await switcher.getByRole('button').allInnerTexts()
    check('and the switched-to place now leads the switcher', placesAfter[0] === SECOND_CRAG.name, placesAfter.join(', '))
    check('with the place just left second, one tap back', placesAfter[1] === CRAG.name, placesAfter.join(', '))

    // 3d″. Sun on each wall (#415, the Walls card since #713): Red Wing is a crag
    // the owner confirmed, so its lidar faces carry sun hours; Taylors Falls' none (above).
    await page.getByRole('tab', { name: 'Crag' }).click()
    const wallsCard = await page
      .getByRole('heading', { name: /^Walls/ })
      .waitFor({ timeout: 10_000 })
      .then(() => true, () => false)
    // A row prints its hours of sun as `10:05 AM – 2:10 PM` since #730 (no `Sun:` label).
    const sunWalls = await page.locator('[data-crag-wall]', { hasText: /\d{1,2}:\d{2}\s*[AP]M\s*–/ }).count()
    if (wallsCard) await page.getByRole('heading', { name: /^Walls/ }).scrollIntoViewIfNeeded()
    await screen('crag-walls-red-wing', 5)
    check('Red Wing’s Walls card shows when the sun is on each face', wallsCard && sunWalls >= 1, `card ${wallsCard}; ${sunWalls} faces with sun`)
    await page.getByRole('button', { name: 'Back to Conditions' }).click()
    await page.waitForURL((u) => u.pathname === '/', { timeout: 10_000 }).catch(() => undefined)
    check('and back from the switched crag returns to the list, not the first crag', new URL(page.url()).pathname === '/', page.url())

    // 3d‴. A forecast check at Red Wing offers Barn Bluff's guidebook areas.
    await page.goto(`${WEB}/feedback?location=${secondLocationId}`)
    const areaSelect = page.getByRole('combobox', { name: 'Area 1' })
    const areaShown = await areaSelect.waitFor({ timeout: 30_000 }).then(() => true, () => false)
    const areaOptions = areaShown ? await areaSelect.locator('option').count() : 0
    check('the forecast check lists the crag’s guidebook areas', areaOptions > 2, `${areaOptions} options`)
    // A Red Wing area is itself one wall: picking it asks no wall, and lists its routes.
    if (areaShown) await areaSelect.selectOption({ label: 'Cyclops Area' })
    const routeSelect = page.getByRole('combobox', { name: 'Routes 1' })
    const routeOptions = areaShown ? await routeSelect.locator('option').count().catch(() => 0) : 0
    const wallAsked = await page.getByRole('combobox', { name: 'Wall 1 in the area' }).count()
    check('picking Cyclops Area lists its routes and asks no wall', routeOptions > 2 && wallAsked === 0, `${routeOptions} route options; wall select ${wallAsked}`)
    if (routeOptions > 2) await routeSelect.selectOption({ index: 1 })
    const routeChip = await page.getByRole('button', { name: /^Remove (?!wall)/ }).count()
    check('a picked route shows as a removable chip', routeChip === 1, `${routeChip} chips`)
    // Moving the check to an earlier day drops the time the form filled in, never one that was typed (WEB-07).
    const dayField = page.getByLabel('Day', { exact: true })
    const fromField = page.getByLabel('Wall 1 from')
    const today = await dayField.inputValue()
    const filled = await fromField.inputValue()
    await dayField.fill(isoDayFromNow(-2))
    const onEarlierDay = await fromField.inputValue()
    await fromField.fill('09:30')
    await dayField.fill(isoDayFromNow(-3))
    const typedKept = await fromField.inputValue()
    check(
      'a check moved to an earlier day asks for its start time, and keeps a typed one',
      filled !== '' && onEarlierDay === '' && typedKept === '09:30',
      `today ${filled}; earlier ${onEarlierDay || 'blank'}; typed ${typedKept}`,
    )
    await dayField.fill(today)
    await fromField.fill(filled)
    // Each wall has its own rock; what kept the sun off is asked only once the sun was short of full.
    await page.getByRole('group', { name: 'Rock at wall 1' }).getByRole('button', { name: 'Wet', exact: true }).click()
    const shaded = page.getByRole('group', { name: 'What shaded wall 1' })
    const causesBefore = await shaded.count()
    await page.getByRole('group', { name: 'Sun on wall 1' }).getByRole('button', { name: 'Mostly shade' }).click()
    const causes = await shaded.getByRole('button').count()
    if (causes > 0) await shaded.getByRole('button', { name: 'Trees', exact: true }).click()
    check('what shaded it is asked only after a sun short of full', causesBefore === 0 && causes === 4, `${causesBefore} before; ${causes} causes`)
    // Direction and angle sit in the open wall, behind nothing.
    const facing = page.getByRole('group', { name: 'Wall 1 faces' })
    const directions = await facing.getByRole('button').count()
    if (directions > 0) await facing.getByRole('button', { name: 'SE', exact: true }).click()
    const pressed = await facing.locator('[aria-pressed="true"]').count()
    const angles = await page.getByRole('group', { name: 'Wall 1 angle' }).getByRole('button').count()
    check(
      'the open wall shows 8 directions that hold one, and 4 angles',
      directions === 8 && pressed === 1 && angles === 4,
      `${directions} directions; ${pressed} pressed; ${angles} angles`,
    )
    await screen('feedback-wall-open')
    await page.getByRole('button', { name: 'Add another wall' }).click()
    const secondStop = await page
      .getByRole('combobox', { name: 'Area 2' })
      .waitFor({ timeout: 10_000 })
      .then(() => true, () => false)
    const firstWall = page.getByRole('group', { name: 'Wall 1', exact: true })
    const firstFolded = (await firstWall.getByRole('button', { expanded: false }).count()) === 1
    const firstLine = firstFolded ? await firstWall.getByRole('button').first().innerText() : ''
    await screen('feedback-forecast-check')
    check('Add another wall opens a second stop with its own area list', secondStop)
    check('and folds the first to one line of what it said', firstFolded && /Cyclops Area[\s\S]*Wet · Mostly shade · Faces SE/.test(firstLine), firstLine)

    await page.goto(`${WEB}/trips`)
    await page.getByRole('button', { name: 'New trip' }).waitFor({ timeout: 30_000 })
    await screen('trips-empty', 5)
    await page.getByRole('button', { name: 'New trip' }).click()
    await page.getByRole('heading', { name: 'New trip' }).waitFor({ timeout: 10_000 })
    check('the new-trip form shows no bottom bar', (await bar.count()) === 0)
    await page.getByLabel('Name').fill(`${PREFIX} one crag`)
    await page.getByLabel('First day').fill(isoDayFromNow(2))
    await page.getByLabel('Last day').fill(isoDayFromNow(4))
    await page.getByLabel(CRAG.name).check()

    // "Add a crag" leaves the form for /add and comes home with the draft: back
    // from the search keeps it as it was, Save adds the new crag ticked.
    const draftKept = async (): Promise<boolean> =>
      (await page.getByLabel('Name').inputValue()) === `${PREFIX} one crag` &&
      (await page.getByLabel('Last day').inputValue()) === isoDayFromNow(4) &&
      (await page.getByLabel(CRAG.name).isChecked())
    await page.getByRole('button', { name: 'Add a crag' }).click()
    await page.getByRole('heading', { name: 'Add a location' }).waitFor({ timeout: 10_000 })
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await page.getByRole('heading', { name: 'New trip' }).waitFor({ timeout: 10_000 })
    check('back from a trip’s Add a crag returns to the form as it was', await draftKept())
    await page.getByRole('button', { name: 'Add a crag' }).click()
    await page.getByRole('heading', { name: 'Add a location' }).waitFor({ timeout: 10_000 })
    await page.goBack()
    await page.getByRole('heading', { name: 'New trip' }).waitFor({ timeout: 10_000 }).catch(() => undefined)
    check('the phone’s back from Add a crag keeps the draft too', await draftKept().catch(() => false))
    const tripAddedName = `${PREFIX} trip-added ${STAMP}`
    await page.getByRole('button', { name: 'Add a crag' }).click()
    await page.getByRole('button', { name: 'Enter coordinates instead' }).click()
    await page.getByLabel('Name', { exact: true }).fill(tripAddedName)
    await page.getByLabel('Latitude').fill('38.07')
    await page.getByLabel('Longitude').fill('-109.57')
    await page.getByRole('button', { name: 'Next' }).click()
    check(
      'a crag added from a trip starts as a climbing area',
      (await page.getByRole('button', { name: '✓ Climbing area' }).getAttribute('aria-pressed')) === 'true',
    )
    await page.getByRole('button', { name: 'Save' }).click()
    await page.getByRole('heading', { name: 'New trip' }).waitFor({ timeout: 30_000 }).catch(() => undefined)
    const addedBox = page.getByLabel(tripAddedName)
    const addedTicked = await addedBox.isChecked().catch(() => false)
    check('Save returns to the trip with the draft kept and the new crag ticked', (await draftKept()) && addedTicked)
    await screen('trip-new-added-crag', 5)
    // This trip is the one-crag trip below.
    if (addedTicked) await addedBox.uncheck()
    await screen('trip-new', 5)
    await page.getByRole('button', { name: 'Create trip' }).click()
    await page.waitForURL(/\/trips\/[0-9a-f-]{36}$/, { timeout: 30_000 }).catch(() => undefined)
    const oneCragTripId = /\/trips\/([0-9a-f-]{36})$/.exec(page.url())?.[1] ?? null
    check('Create trip opens the new trip', oneCragTripId !== null, `at ${page.url()}`)
    if (oneCragTripId !== null) tripIds.push(oneCragTripId)
    await page.getByRole('region', { name: 'Rain over the trip' }).waitFor({ timeout: 60_000 }).catch(() => undefined)
    await page.getByRole('region', { name: 'Forecast trend' }).getByText(/Trend starts|update/).waitFor({ timeout: 30_000 }).catch(() => undefined)
    // Daily's rows since the trips redesign (#756): each scored day is a button in the Trip days section.
    // A day row turns into a button once its readings score it, after the outlook draws it.
    const tripDayButtons = page.getByRole('region', { name: 'Trip days' }).getByRole('button')
    await tripDayButtons.nth(2).waitFor({ timeout: 60_000 }).catch(() => undefined)
    const tripDayRows = await tripDayButtons.count()
    check('a one-crag trip draws its days, its rain and its trend', tripDayRows === 3, `${tripDayRows} day rows`)
    await screen('trip-one-crag')

    // The trend card with something recorded: each trip day at two firings
    // (five days ago and an hour ago) and a whole-trip point at each, seeded the
    // way the recorder writes them. They go with the location's cascade.
    if (oneCragTripId !== null) {
      const hourAgo = (h: number) => new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000 - h * 3_600_000)
      const crag = locationId
      const firstAt = hourAgo(120)
      const lastAt = hourAgo(1)
      const seeded = [
        { lead: 2, first: { rain: 2.0, high: 11.7 }, last: { rain: 0.5, high: 10 } },
        { lead: 3, first: { rain: 2.6, high: 12.2 }, last: { rain: 0, high: 13.9 } },
        { lead: 4, first: { rain: 1.5, high: 12.8 }, last: { rain: 0.1, high: 16.1 } },
      ]
      await db.insert(tripDayRecords).values(
        seeded.flatMap((d) => [
          { location_id: crag, local_date: isoDayFromNow(d.lead), recorded_at: firstAt, lead_days: d.lead + 5, member_count: 143, members_wet: 60, precip_mm_mean: d.first.rain, temp_c_max: d.first.high },
          { location_id: crag, local_date: isoDayFromNow(d.lead), recorded_at: lastAt, lead_days: d.lead, member_count: 143, members_wet: 10, precip_mm_mean: d.last.rain, temp_c_max: d.last.high },
        ]),
      )
      await db.insert(tripRainRecords).values([
        { trip_id: oneCragTripId, location_id: locationId, recorded_at: firstAt, mean_mm: 6.1, p10_mm: 0.5, p90_mm: 18, member_count: 143, days_covered: 3, trip_days: 3, high_c_max: 12.8 },
        { trip_id: oneCragTripId, location_id: locationId, recorded_at: lastAt, mean_mm: 0.6, p10_mm: 0, p90_mm: 1.3, member_count: 143, days_covered: 3, trip_days: 3, high_c_max: 16.1 },
      ])
      await page.reload()
      const trendCard = page.getByRole('region', { name: 'Forecast trend' })
      const byDayOpen = await trendCard
        .getByRole('button', { name: 'By day', pressed: true })
        .waitFor({ timeout: 30_000 })
        .then(() => true)
        .catch(() => false)
      check('the trend card opens on each trip day, first forecast against the latest', byDayOpen)
      check('it names the two forecasts it compares', (await trendCard.getByText(/^Each trip day: the first forecast \(/).count()) === 1)
      check('and draws both for every day', (await trendCard.locator('[data-mark="first-rain"]').count()) === 3 && (await trendCard.locator('[data-mark="last-rain"]').count()) === 3)
      await trendCard.scrollIntoViewIfNeeded()
      await narrowText()
      await screen('trip-trend-by-day')
      await trendCard.getByRole('button', { name: 'Whole trip' }).click()
      check('Whole trip shows the totals, with what its dates mean', (await trendCard.getByText('Forecast made on →').count()) === 1)
      await narrowText()
      await screen('trip-trend-whole')
    }

    if (secondLocationId !== null) {
      const multi = await api<{ id: string }>('POST', '/trips', token, {
        name: `${PREFIX} two crags`,
        startDate: isoDayFromNow(1),
        endDate: isoDayFromNow(3),
        cragIds: [locationId, secondLocationId],
      })
      const multiId = multi.payload.data?.id ?? null
      check('POST /trips creates a two-crag trip', multi.status === 201 && multiId !== null, `got ${multi.status}`)
      if (multiId !== null) {
        tripIds.push(multiId)
        const tripShift = await layoutShift(page, `${WEB}/trips/${multiId}`)
        check(`a trip moves less than ${LARGEST_SHIFT} while it loads`, tripShift < LARGEST_SHIFT, tripShift.toFixed(3))
        // Your crags since #756: one row per crag for the picked day, named by the crag first.
        const byDay = page.getByRole('region', { name: 'Crags by day' })
        await byDay.waitFor({ timeout: 60_000 })
        await screen('trip-multi')
        await byDay.getByRole('button').filter({ hasText: SECOND_CRAG.name }).click()
        await page.waitForURL((u) => u.pathname === `/trips/${multiId}/crag/${secondLocationId}`, { timeout: 10_000 }).catch(() => undefined)
        check('a crag in the grid opens its own view', new URL(page.url()).pathname.endsWith(`/crag/${secondLocationId}`), page.url())
        await screen('trip-multi-crag')
        await page.getByRole('button', { name: `${PREFIX} two crags` }).click()
        await page.waitForURL((u) => u.pathname === `/trips/${multiId}`, { timeout: 10_000 }).catch(() => undefined)
        check('back from one crag returns to the trip', new URL(page.url()).pathname === `/trips/${multiId}`, page.url())
      }
    }

    // An ended trip: what was stored, seeded the way the recorder writes it, and
    // nothing forecast for it. The rows go with the location's cascade.
    const pastDays = [isoDayFromNow(-2), isoDayFromNow(-1)]
    const past = await api<{ id: string }>('POST', '/trips', token, {
      name: `${PREFIX} past`,
      startDate: pastDays[0],
      endDate: pastDays[1],
      cragIds: secondLocationId === null ? [locationId] : [locationId, secondLocationId],
    })
    const pastId = past.payload.data?.id ?? null
    check('POST /trips creates an ended trip', past.status === 201 && pastId !== null, `got ${past.status}`)
    if (pastId !== null) {
      tripIds.push(pastId)
      const at = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000)
      await db.insert(tripDayRecords).values([
        { location_id: locationId, local_date: pastDays[0]!, recorded_at: at(4), lead_days: 2, score: 100, dryness: 'dry', members_wet: 20, member_count: 143, precip_mm_mean: 0.3 },
        { location_id: locationId, local_date: pastDays[0]!, recorded_at: at(2), lead_days: 0, score: 41, dryness: 'wet', members_wet: 70, member_count: 143, precip_mm_mean: 1.2 },
        { location_id: locationId, local_date: pastDays[1]!, recorded_at: at(3), lead_days: 2, score: 88, dryness: 'drying', members_wet: 30, member_count: 143, precip_mm_mean: 0.2 },
      ])
      await db.insert(tripDayOutcomes).values([
        { location_id: locationId, local_date: pastDays[0]!, recorded_at: at(1), score: 43, dryness: 'wet', rain_mm: 0, temp_c_max: 17.8, temp_c_min: 6.4 },
        { location_id: locationId, local_date: pastDays[1]!, recorded_at: at(0), score: 96, dryness: 'dry', rain_mm: 0, temp_c_max: 19.1, temp_c_min: 7.2 },
      ])
      const forecastCalls: string[] = []
      const onForecastRequest = (req: { url: () => string }): void => {
        if (/\/api\/v1\/(hourly|alerts|trips\/[0-9a-f-]+\/forecast)/.test(req.url())) forecastCalls.push(req.url())
      }
      page.on('request', onForecastRequest)
      await page.goto(`${WEB}/trips/${pastId}`)
      if (secondLocationId !== null) {
        await page.getByRole('region', { name: 'How it turned out' }).waitFor({ timeout: 30_000 }).catch(() => undefined)
        await screen('trip-past-multi')
        await page.getByRole('button', { name: new RegExp(`^${CRAG.name}`) }).click()
        await page.waitForURL((u) => u.pathname === `/trips/${pastId}/crag/${locationId}`, { timeout: 10_000 }).catch(() => undefined)
        check('a crag of an ended trip opens its own days', new URL(page.url()).pathname.endsWith(`/crag/${locationId}`), page.url())
      }
      await page.getByRole('heading', { name: 'Forecast said' }).first().waitFor({ timeout: 30_000 }).catch(() => undefined)
      await screen('trip-past')
      page.off('request', onForecastRequest)
      check('an ended trip asks for no forecast, hourly or alerts', forecastCalls.length === 0, forecastCalls.join(', '))
      check('it shows each day as it turned out', (await page.getByText('Turned out', { exact: true }).count()) === 2)
      check(
        'and what the forecast said first and last',
        (await page.getByText('2 days out').count()) === 2 && (await page.getByText('On the day').count()) === 1,
      )
    }

    await page.goto(`${WEB}/trips`)
    await page.getByRole('button', { name: new RegExp(`${PREFIX} one crag`) }).waitFor({ timeout: 30_000 })
    await screen('trips')
    if (oneCragTripId !== null) {
      await page.goto(`${WEB}/trips/${oneCragTripId}`)
      await page.getByRole('button', { name: 'Edit trip' }).click()
      await page.getByRole('heading', { name: 'Edit trip' }).waitFor({ timeout: 10_000 })
      check('the trip editor shows no bottom bar', (await bar.count()) === 0)
      check('the editor opens filled in', (await page.getByLabel('Name').inputValue()) === `${PREFIX} one crag`)
      await page.getByLabel('Name').fill(`${PREFIX} edited`)
      await page.getByLabel('Last day').fill(isoDayFromNow(5))
      check(
        'moving a date says the trend restarts, before saving',
        await page.getByText('Changing the dates restarts the whole-trip trend.').isVisible(),
      )
      await screen('trip-edit', 5)
      await page.getByRole('button', { name: 'Save' }).click()
      await page.waitForURL((u) => u.pathname === `/trips/${oneCragTripId}`, { timeout: 15_000 }).catch(() => undefined)
      const edited = await api<{ name: string; endDate: string }>('GET', `/trips/${oneCragTripId}`, token)
      // Waited for, not read once: the URL changes before the trip screen paints.
      const renamed = await page
        .getByRole('heading', { name: `${PREFIX} edited` })
        .waitFor({ timeout: 10_000 })
        .then(() => true)
        .catch(() => false)
      check(
        'Save returns to the trip with the new name and dates',
        new URL(page.url()).pathname === `/trips/${oneCragTripId}` &&
          edited.payload.data?.name === `${PREFIX} edited` &&
          edited.payload.data.endDate === isoDayFromNow(5) &&
          renamed,
        `at ${page.url()} with ${JSON.stringify(edited.payload.data)}`,
      )
      // A double tap is one gesture: it arms the button and deletes nothing.
      await page.getByRole('button', { name: 'Delete trip' }).dblclick()
      const tripArmed = await page.getByRole('button', { name: 'Tap again to delete' }).isVisible()
      await page.waitForTimeout(SAME_GESTURE_WAIT_MS)
      const kept = await api<null>('GET', `/trips/${oneCragTripId}`, token)
      check('a double tap on Delete trip only asks for a second tap', tripArmed && kept.status === 200, `armed ${tripArmed}; the trip answered ${kept.status}`)
      await page.getByRole('button', { name: 'Tap again to delete' }).click()
      await page.waitForURL((u) => u.pathname === '/trips', { timeout: 15_000 }).catch(() => undefined)
      const gone = await api<null>('GET', `/trips/${oneCragTripId}`, token)
      check('Delete trip, tapped twice, deletes it and returns to the list', gone.status === 404 && new URL(page.url()).pathname === '/trips', `got ${gone.status} at ${page.url()}`)
      if (gone.status === 404) tripIds.splice(tripIds.indexOf(oneCragTripId), 1)
    }
    // The steps below count the list's cards: the two-crag trip and its second crag go now.
    // Off the trips screen first: its background refetch of a trip deleted under
    // it 404'd, and the next screen took the blame (nightly, 2026-10-22).
    await page.goto('about:blank')
    for (const id of [...tripIds]) {
      const del = await api<null>('DELETE', `/trips/${id}`, token)
      if (del.status === 200) tripIds.splice(tripIds.indexOf(id), 1)
    }
    if (secondLocationId !== null) {
      // Removed through the screen. A double tap only arms it, a change of tab
      // or a few seconds disarm it, and a delete that answers after the reader
      // has switched crags leaves them on the crag they switched to.
      const removedId = secondLocationId
      const deletes: string[] = []
      const onDelete = (r: { method(): string; url(): string }) => {
        if (r.method() === 'DELETE') deletes.push(r.url())
      }
      page.on('request', onDelete)
      await page.goto(`${WEB}/location/${removedId}?tab=daily`)
      const removeButton = page.getByRole('button', { name: 'Remove location' })
      const armedButton = page.getByRole('button', { name: 'Tap again to remove' })
      await removeButton.waitFor({ timeout: 30_000 })
      await removeButton.dblclick()
      const cragArmed = await armedButton.isVisible()
      await page.waitForTimeout(SAME_GESTURE_WAIT_MS)
      check('a double tap on Remove location only asks for a second tap', cragArmed && deletes.length === 0, `armed ${cragArmed}; ${deletes.length} deletes sent`)
      await screen('crag-remove-armed', 5)
      await removeButton.waitFor({ timeout: 10_000 }).catch(() => undefined)
      check('left alone, it stops asking', (await removeButton.count()) === 1 && (await armedButton.count()) === 0)
      await removeButton.click()
      await armedButton.waitFor({ timeout: 5_000 })
      await page.getByRole('tab', { name: 'Hourly' }).click()
      await removeButton.waitFor({ timeout: 2_000 }).catch(() => undefined)
      check('a change of tab disarms it', (await removeButton.count()) === 1)

      let release: () => void = () => undefined
      const held = new Promise<void>((r) => (release = r))
      const removal = `${API}/api/v1/locations/${removedId}`
      await page.route(removal, async (route) => {
        if (route.request().method() === 'DELETE') await held
        await route.continue()
      })
      await removeButton.click()
      await page.waitForTimeout(SAME_GESTURE_WAIT_MS)
      const answered = page.waitForResponse((r) => r.url() === removal && r.request().method() === 'DELETE', { timeout: 30_000 }).catch(() => null)
      await armedButton.click()
      await page.getByRole('group', { name: 'Saved places' }).getByRole('button', { name: CRAG.name }).click()
      await page.waitForURL((u) => u.pathname === `/location/${locationId}`, { timeout: 10_000 }).catch(() => undefined)
      release()
      const status = (await answered)?.status() ?? null
      check('the second crag, with its trip records, deletes cleanly', status === 200, `got ${status}`)
      if (status === 200) secondLocationId = null
      await page.waitForTimeout(1_000)
      check('and leaves the reader on the crag they switched to meanwhile', new URL(page.url()).pathname === `/location/${locationId}`, page.url())
      await page.unroute(removal)
      page.off('request', onDelete)
    }

    // 3b. The location editor (scoring Phase 4b). The crag is a known crag, so
    // its rock type is locked and there is nothing to edit: no "Edit crag".
    // A crag-wide aspect and angle are not offered — they wait for the
    // guidebook's walls (`editLocation.ts`).
    await page.goto(`${WEB}/location/${locationId}`)
    await page.getByRole('tab').first().waitFor({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Remove location' }).waitFor({ timeout: 30_000 })
    check('a known crag offers no "Edit crag"', (await page.getByRole('button', { name: 'Edit crag' }).count()) === 0)
    await page.goto(`${WEB}/location/${locationId}/edit`)
    await page.getByText(/Can’t be changed/).waitFor({ timeout: 30_000 })
    check('the editor shows no bottom bar', (await bar.count()) === 0)
    await screen('edit')
    check(
      'the editor offers no wall direction, angle or Save',
      (await page.getByRole('button', { name: /^Faces |^Overhang$|^Save$/ }).count()) === 0,
    )

    // 4. The add screen.
    await page.goto(`${WEB}/add`)
    await screen('add', 5)
    check('the add flow shows no bottom bar', (await bar.count()) === 0)

    // 4-browse. Down a state's tree to a crag, pick it, and back out level by
    // level: back closes the save form onto the level it came from, then steps up.
    const shown = (name: string | RegExp) =>
      page.getByRole('button', { name }).first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
    await page.getByRole('button', { name: /^Colorado/ }).click()
    check('a state opens at its regions', await shown(/^Boulder\s*5,/))
    check('with no crumb repeating the state', (await page.getByRole('button', { name: 'Colorado', exact: true }).count()) === 0)
    await screen('add-browse-state', 5)
    await page.getByRole('button', { name: /^Boulder\s*5,/ }).click()
    await page.getByRole('button', { name: /^Eldorado Canyon State Park/ }).click()
    check('a crag offers itself to add', await shown('Add Eldorado Canyon State Park'))
    check('with the trail back up as crumbs', (await page.getByRole('button', { name: 'Boulder', exact: true }).count()) === 1)
    await screen('add-browse-crag', 5)
    await page.getByRole('button', { name: 'Add Eldorado Canyon State Park' }).click()
    const pickedTitle = await page.getByRole('heading', { level: 1 }).innerText()
    check('picking it opens the save form named for it', pickedTitle === 'Eldorado Canyon State Park', `title "${pickedTitle}"`)
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    check('back from the form returns to the crag', await shown('Add Eldorado Canyon State Park'))
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    check('back from the crag steps up to its region', await shown(/^Eldorado Canyon State Park/))
    await page.getByRole('button', { name: 'Colorado', exact: true }).click()
    check('a crumb jumps to its level', await shown(/^Grand Junction Area/))
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    check('back from a state returns to the search', await shown('Use my current location'))

    // 4a. Current location, refused. Nothing granted, so Chromium denies it:
    // the screen must say why, not sit on "Reading location…".
    await page.getByRole('button', { name: 'Use my current location' }).click()
    const deniedLine = await page
      .getByText(/permission denied/i)
      .waitFor({ timeout: 20_000 })
      .then(() => true)
      .catch(() => false)
    check('a refused location permission says so on /add', deniedLine)
    await screen('add-location-denied', 5)
    await page.getByRole('button', { name: 'Cancel' }).click()

    // 4b. Current location, granted, standing at the known crag. The fix goes
    // straight to the save form — no weather preview — named for the crag.
    await context.grantPermissions(['geolocation'], { origin: WEB })
    async function fixOpensForm(lat: number, lon: number): Promise<string | null> {
      await context.setGeolocation({ latitude: lat, longitude: lon, accuracy: 12 })
      await page.getByRole('button', { name: 'Use my current location' }).click()
      const opened = await page
        .getByText(/Your location, ±\d+ ft/)
        .waitFor({ timeout: 30_000 })
        .then(() => true)
        .catch(() => false)
      return opened ? page.getByRole('heading', { level: 1 }).innerText() : null
    }
    const cragTitle = await fixOpensForm(CRAG.lat, CRAG.lon)
    check('a GPS fix at a known crag opens the save form named for the crag', /taylors falls/i.test(cragTitle ?? ''), `title "${cragTitle}"`)
    const noPreview = (await page.getByText(/conditions now|next 7 days/i).count()) === 0
    check('with no weather preview on it', noPreview)
    await screen('add-location-crag', 5)
    await page.getByRole('button', { name: 'Back', exact: true }).click()

    // 4b′. A lookup that answers after another place was named must not replace it:
    // Save would store the fix's coordinates under a place the reader never chose.
    let releaseName: () => void = () => undefined
    const nameHeld = new Promise<void>((r) => (releaseName = r))
    const reverseUrl = /\/geocode\/reverse/
    await page.route(reverseUrl, async (route) => {
      await nameHeld
      await route.continue()
    })
    const finding = page.getByText('Finding the place…')
    await page.getByRole('button', { name: 'Use my current location' }).click()
    await finding.waitFor({ timeout: 20_000 })
    // One letter: enough to start a search, too short to ask upstream for one.
    await page.getByLabel('Search for a place').fill('T')
    await finding.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)
    check('typing a search drops a location still being named', (await finding.count()) === 0)
    await page.getByLabel('Search for a place').fill('')
    await page.getByRole('button', { name: 'Enter coordinates instead' }).click()
    await page.getByLabel('Name').fill('Picked by hand')
    await page.getByLabel('Latitude').fill('45.1')
    await page.getByLabel('Longitude').fill('-93.1')
    await page.getByRole('button', { name: 'Use my current location' }).click()
    await finding.waitFor({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Next' }).click()
    const named = page.waitForResponse(reverseUrl, { timeout: 20_000 }).catch(() => null)
    releaseName()
    const lateStatus = (await named)?.status() ?? null
    await page.waitForTimeout(500)
    const keptTitle = await page.getByRole('heading', { level: 1 }).innerText()
    check('a late answer leaves the place picked meanwhile alone', keptTitle === 'Picked by hand' && lateStatus === 200, `title "${keptTitle}"; the lookup answered ${lateStatus}`)
    await page.unroute(reverseUrl)
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await page.getByRole('button', { name: 'Search by name instead' }).click()

    // 4c. Anywhere else, named by OpenStreetMap: a point in Edina, MN. Saving
    // lands on the new location's own screen.
    const townTitle = await fixOpensForm(44.8897, -93.3499)
    check('a GPS fix elsewhere is named after its town', townTitle === 'Edina', `title "${townTitle}"`)
    const credited = (await page.getByText(/Minnesota, United States · © OpenStreetMap contributors/).count()) > 0
    check('with its state and an OpenStreetMap credit', credited)
    await screen('add-location-town', 5)
    await page.getByRole('button', { name: 'Save' }).click()
    await page.waitForURL(/\/location\/[0-9a-f-]{36}$/, { timeout: 30_000 }).catch(() => undefined)
    const gpsLocationId = /\/location\/([0-9a-f-]{36})$/.exec(page.url())?.[1] ?? null
    check('Save opens the saved location', gpsLocationId !== null, `at ${page.url()}`)
    if (gpsLocationId !== null) {
      const saved = await api<Location>('GET', `/locations/${gpsLocationId}`, token)
      const elevation = saved.payload.data?.elevation_m ?? null
      check('and it was saved with the looked-up elevation', elevation !== null && elevation > 200 && elevation < 350, `got ${String(elevation)}`)
    }

    await listChecks(token)

    // 4d–5, the list's own checks, as one function: `--list-only` calls it
    // straight after 2d. A declaration, so it is callable from there.
    async function listChecks(session: string): Promise<void> {
      // 4d. The list keeps its place. Its three rows fit at 1000 px, so a short
      // screen makes it scroll; at 400 px only ~100 px of scroll was left.
      await page.setViewportSize({ width: VIEWPORT.width, height: 300 })
      await page.goto(`${WEB}/`)
      await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
      const { listY, listH } = await page.evaluate(() => {
        window.scrollTo(0, Math.floor((document.documentElement.scrollHeight - window.innerHeight) / 2))
        return { listY: window.scrollY, listH: document.documentElement.scrollHeight }
      })
      check('the list is tall enough to scroll at 480x300', listY > 50, `scrolled to ${listY} of ${listH}`)
      await page.waitForTimeout(200)
      const scrollY = () => page.evaluate(() => window.scrollY)
      const near = (y: number) => Math.abs(y - listY) <= 2

      // The URL changes before React draws the next screen, so each read waits
      // for that screen's own content: a return waits on the URL, the list's
      // own sort control and the end of the page transition.
      // Tapped where it already is on screen: `locator.click()` scrolls its
      // target into view first, which moved the list before it was left and
      // was this check's "back at 0" (#359; a finger does not scroll).
      const card = page.locator('[role="button"]').first()
      const openCard = async () => {
        let tap: { x: number; y: number } | null = null
        for (const box of await Promise.all((await page.locator('[role="button"]').all()).map((c) => c.boundingBox()))) {
          const y = box === null ? -1 : box.y + box.height / 2
          if (box !== null && y > 10 && y < 190) {
            tap = { x: box.x + box.width / 2, y }
            break
          }
        }
        if (tap === null) throw new Error('no card on screen at 480x300 — stopping')
        await page.mouse.click(tap.x, tap.y)
        await page.getByRole('tab').first().waitFor({ timeout: 30_000 })
      }
      const backOnList = async () => {
        await page.waitForURL(`${WEB}/`, { timeout: 10_000 })
        await page.getByText('Sort by').first().waitFor({ timeout: 10_000 })
        // A page transition takes taps until it ends; `useNavigate` clears `data-page` then.
        await page.waitForFunction(() => document.documentElement.dataset['page'] === undefined, null, { timeout: 5_000 })
      }
      await openCard()
      const detailY = await scrollY()
      check('a location opened from far down the list opens at its top', detailY === 0, `at ${detailY}`)
      await page.getByRole('button', { name: 'Back to Conditions' }).click()
      await backOnList()
      const viaTab = await scrollY()
      check('a crag’s back returns to the list where it was left', near(viaTab), `left at ${listY}, back at ${viaTab}`)

      await openCard()
      await page.goBack()
      await backOnList()
      const viaBack = await scrollY()
      check('the phone’s back returns to the list where it was left', near(viaBack), `left at ${listY}, back at ${viaBack}`)

      await bar.getByRole('link', { name: 'Conditions' }).click()
      await page.waitForFunction(() => window.scrollY === 0, undefined, { timeout: 5_000 }).catch(() => undefined)
      check('the lit tab on the list scrolls it to the top', (await scrollY()) === 0 && new URL(page.url()).pathname === '/', `at ${await scrollY()}`)

      // 4e. A control dims while pressed. Released off it, so nothing navigates.
      const mapTab = bar.getByRole('link', { name: 'Map' })
      const opacity = () => mapTab.evaluate((el) => getComputedStyle(el).opacity)
      const box = await mapTab.boundingBox()
      if (box !== null) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.down()
        const pressed = await opacity()
        await page.waitForTimeout(250)
        const shrunk = await mapTab.evaluate((el) => getComputedStyle(el).transform)
        check('a pressed tab shrinks to 97%', /^matrix\(0\.97, 0, 0, 0\.97/.test(shrunk), shrunk)
        await page.mouse.move(0, 0)
        await page.mouse.up()
        const released = await opacity()
        check('a pressed tab dims and comes back when released', pressed === '0.6' && released === '1', `pressed ${pressed}, released ${released}`)
      } else {
        check('a pressed tab dims and comes back when released', false, 'the Map tab has no box')
      }

      // 4f. Holding a card is a press: no tap-highlight box over it, and no
      // text selection with its copy menu.
      const held = await card.evaluate((el) => {
        const s = getComputedStyle(el)
        return { highlight: s.getPropertyValue('-webkit-tap-highlight-color'), select: s.userSelect }
      })
      check(
        'a held card paints no highlight and selects no text',
        held.highlight === 'rgba(0, 0, 0, 0)' && held.select === 'none',
        `highlight ${held.highlight}, user-select ${held.select}`,
      )
      await page.setViewportSize(VIEWPORT)

      await context.close()

      // 4g. Pulling the list down refreshes it, and a score a new run changes
      // rolls to its new value. A touch context, with every /conditions answer
      // after the first rewritten to score 42, and /list's, which carries the
      // list's conditions (#606).
      const touch = await newContext({ hasTouch: true })
      await touch.addInitScript((t) => localStorage.setItem('wt6.session.token', t), session)
      const tp = await touch.newPage()
      let rescore = false
      await tp.route(/\/api\/v1\/(conditions\/|list$)/, async (route) => {
        const response = await route.fetch()
        const body = await response.text()
        await route.fulfill({ response, body: rescore ? body.replace(/"score":\d+/g, '"score":42') : body })
      })
      await tp.goto(`${WEB}/`)
      // Each card's score cell is its figure over "now". While a new run rolls
      // it, the figure is a transparent copy beside the aria-hidden digit strip.
      const scoreCells = () =>
        tp.evaluate(() =>
          Array.from(document.querySelectorAll('main small'))
            .filter((s) => s.textContent === 'now')
            .map((s) => {
              const cell = s.parentElement
              const roll = cell?.querySelector('[aria-hidden]') ?? null
              const figure = roll === null ? cell?.firstChild?.textContent : roll.previousElementSibling?.textContent
              return { figure: (figure ?? '').trim(), rolling: roll !== null }
            }),
        )
      const scored = await tp
        .waitForFunction(
          () => Array.from(document.querySelectorAll('main small')).some((s) => s.textContent === 'now'),
          null,
          { timeout: 60_000 },
        )
        .then(() => true, () => false)
      check('the list prints a score for its crags', scored, 'no card printed a score over "now" within 60 s')
      await tp.waitForLoadState('networkidle')
      // Every card's score, not the top one's: the list sorts by score, so the
      // rescore below can reorder the cards under the figure being read.
      const before = (await scoreCells()).map((c) => c.figure)

      // Hand-dispatched touches. `Input.synthesizeScrollGesture` would be the
      // closer stand-in for a finger, but in headless Chromium it delivers
      // touchstart and touchend and never a touchmove, even on a plain page.
      // Registered after the app's own window listener, so it sees whether the
      // page took the drag over.
      await tp.evaluate(() => {
        const moves: string[] = []
        ;(window as unknown as { __moves: string[] }).__moves = moves
        window.addEventListener('touchmove', (e) => moves.push(e.cancelable && e.defaultPrevented ? 'taken' : 'native'), {
          passive: true,
        })
      })
      const cdp = await touch.newCDPSession(tp)
      const at = (y: number) => [{ x: 240, y }]
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(300) })
      for (let y = 320; y <= 560; y += 20) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(y) })
      }
      const pulled = await tp.locator('main > [aria-live="polite"]').innerText()
      const moves = await tp.evaluate(() => (window as unknown as { __moves: string[] }).__moves)
      const pullShot = join(dir, `${String(passed + failed).padStart(2, '0')}-list-pulled.png`)
      await tp.screenshot({ path: pullShot })
      check(
        `a pull says it will refresh and how fresh the scores are  →  ${pullShot}`,
        /Release to refresh/.test(pulled) && /Updated (just now|\d+ (min|h) ago)/.test(pulled),
        pulled.replace(/\s+/g, ' ') || '(the panel never opened)',
      )
      check(
        'the page takes the drag over rather than the browser bouncing it',
        moves.length > 0 && moves.every((m) => m === 'taken'),
        moves.join(' '),
      )
      rescore = true
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      const refreshing = await tp
        .getByText('Refreshing…')
        .waitFor({ timeout: 2_000 })
        .then(() => true, () => false)
      const settled = await tp
        .getByText('Up to date')
        .waitFor({ timeout: 30_000 })
        .then(() => true, () => false)
      check('releasing it refreshes, then says it is up to date', refreshing && settled, `refreshing ${refreshing}, settled ${settled}`)
      const rolling = await scoreCells()
      const rollShot = join(dir, `${String(passed + failed).padStart(2, '0')}-list-score-rolled.png`)
      await tp.screenshot({ path: rollShot })
      check(
        `a score the refresh changed rolls to its new value  →  ${rollShot}`,
        rolling.some((c) => c.rolling && c.figure === '42'),
        `before ${before.join(', ')}, now ${rolling.map((c) => `${c.figure}${c.rolling ? ' (rolling)' : ''}`).join(', ')}`,
      )
      await tp.waitForTimeout(5_000)
      const after = await scoreCells()
      check(
        'then settles on the new score',
        after.length > 0 && after.every((c) => !c.rolling && c.figure === '42'),
        after.map((c) => `${c.figure}${c.rolling ? ' (rolling)' : ''}`).join(', '),
      )

      // 4h. A location's forecast tabs pull to refresh too; a sideways scrub
      // across a chart is not a pull, and Crag does not pull at all.
      const dragPanel = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
        for (let i = 1; i <= 12; i++) {
          const point = { x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 }
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] })
        }
        const text = await tp.locator('main > [aria-live="polite"]').innerText()
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        return text.replace(/\s+/g, ' ').trim()
      }
      rescore = false
      await tp.goto(`${WEB}/location/${locationId}`)
      await tp.getByRole('tab', { name: 'Hourly' }).click()
      // Hourly is one slider across its score bar and lanes (owner, 2026-12-09); the
      // scrub below needs it under the finger.
      const hourSlider = tp.getByRole('slider', { name: 'Hour' })
      await hourSlider.waitFor({ timeout: 60_000 })
      const hourlyPull = await dragPanel({ x: 240, y: 400 }, { x: 240, y: 700 })
      check(
        'pulling a crag’s Hourly tab offers a refresh and says how old the forecast is',
        /Release to refresh/.test(hourlyPull) && /Updated (just now|\d+ (min|h) ago)/.test(hourlyPull),
        hourlyPull || '(the panel never opened)',
      )
      // A live refresh can outlast 30 s; the scrub below then read the pull's own
      // "Refreshing…" and failed for it (nightly, 2026-10-22 and 10-25).
      const hourlyRefreshed = await tp
        .locator('main > [aria-live="polite"]', { hasText: 'Refreshing' })
        .waitFor({ state: 'hidden', timeout: 90_000 })
        .then(() => true, () => false)
      check('the Hourly refresh finishes', hourlyRefreshed, 'still refreshing after 90 s')
      await tp.getByText(/Up to date|Couldn’t refresh/).waitFor({ timeout: 5_000 }).catch(() => undefined)
      await tp.waitForTimeout(1_500)
      const lanes = await hourSlider.boundingBox()
      const laneY = lanes === null ? 700 : Math.round(lanes.y + lanes.height / 2)
      const scrub = await dragPanel({ x: 100, y: laneY }, { x: 400, y: laneY + 60 })
      check('a sideways scrub across the hour lanes does not pull', scrub === '', scrub)
      await tp.getByRole('tab', { name: 'Crag' }).click()
      await tp.waitForTimeout(300)
      const rockPull = await dragPanel({ x: 240, y: 400 }, { x: 240, y: 700 })
      check('the Crag tab does not pull to refresh', rockPull === '', rockPull)
      await touch.close()

      // 4h. Snow lying at a crag whose rock is dry is said beside the word (owner,
      // 2026-12-22). The tape's own week may hold neither, so every reading is
      // rewritten to dry rock with snow among its causes.
      const snowy = await newContext()
      await snowy.addInitScript((t) => localStorage.setItem('wt6.session.token', t), session)
      const sp = await snowy.newPage()
      await sp.route(/\/api\/v1\/(conditions\/|hourly\/|list$)/, async (route) => {
        const response = await route.fetch()
        const body = (await response.text())
          .replace(/"level":"(wet|drying)"/g, '"level":"dry"')
          .replace(/"held_back_by":\[[^\]]*\]/g, '"held_back_by":["snow"]')
        await route.fulfill({ response, body })
      })
      // Visible only: `Steady` keeps a hidden copy of the widest words beside the real ones.
      const snowSaid = async (name: string, url: string, words: string) => {
        await sp.goto(url)
        const said = await sp.getByText(words).filter({ visible: true }).first().waitFor({ timeout: 60_000 }).then(() => true, () => false)
        await sp.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
        const wide = await sp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        const shot = join(dir, `${String(passed + failed).padStart(2, '0')}-snow-${name}.png`)
        await sp.screenshot({ path: shot, fullPage: true, timeout: SCREENSHOT_TIMEOUT_MS }).catch(() => undefined)
        check(`dry rock under snow says so, ${name}  →  ${shot}`, said && wide <= 0, `"${words}" ${said ? 'shown' : 'missing'}, ${wide} px sideways`)
      }
      await snowSaid('list', `${WEB}/`, 'Dry, snow on ground')
      for (const tab of ['overview', 'hourly', 'daily', 'precip']) {
        await snowSaid(tab, `${WEB}/location/${locationId}?tab=${tab}`, 'Dry, snow')
      }
      const snowTrip = await api<{ id: string }>('POST', '/trips', session, {
        name: `${PREFIX} snow`,
        startDate: isoDayFromNow(1),
        endDate: isoDayFromNow(2),
        cragIds: locationId === null ? [] : [locationId],
      })
      const snowTripId = snowTrip.payload.data?.id ?? null
      check('POST /trips creates the trip under snow', snowTrip.status === 201 && snowTripId !== null, `got ${snowTrip.status}`)
      if (snowTripId !== null) await snowSaid('trip', `${WEB}/trips/${snowTripId}`, 'Dry, snow')
      await snowy.close()

      // 5. /conditions failing (#261). A fresh context, so no cached readings,
      // with every /conditions request answered 500. The hero holds its skeleton
      // through the retries, then must offer a retry — never sit as an empty
      // gap. The 500s are the scenario, so they are not counted as problems here.
      const failing = await newContext()
      await failing.addInitScript((t) => localStorage.setItem('wt6.session.token', t), session)
      const fp = await failing.newPage()
      await failing.route('**/api/v1/conditions/**', (route) =>
        route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ data: null, error: 'forced by check:ui', status: 500 }),
        }),
      )
      // Overview by name: this user saved Hourly as their opening tab above.
      await fp.goto(`${WEB}/location/${locationId}?tab=overview`)
      const gaveUp = await fp
        .getByText("Couldn't load conditions. Tap to retry.")
        .waitFor({ timeout: 60_000 })
        .then(() => true)
        .catch(() => false)
      const errorShot = join(dir, `${String(passed + failed).padStart(2, '0')}-conditions-failed.png`)
      await fp.screenshot({ path: errorShot, fullPage: true })
      check(`a failing /conditions offers a retry  →  ${errorShot}`, gaveUp)
      await failing.close()

      // 6. What was loaded stays, dated (audit WEB-01 to WEB-04, 2026-12-22). The
      // page's clock is moved, never the server's, and every refresh meanwhile is
      // answered 500, so nothing new is asked upstream.
      const heldTrip = await api<{ id: string }>('POST', '/trips', session, {
        name: `${PREFIX} held`,
        startDate: isoDayFromNow(1),
        endDate: isoDayFromNow(2),
        cragIds: locationId === null ? [] : [locationId],
      })
      const heldTripId = heldTrip.payload.data?.id ?? null
      check('POST /trips creates the trip to edit', heldTrip.status === 201 && heldTripId !== null, `got ${heldTrip.status}`)
      const heldCtx = await newContext()
      await heldCtx.addInitScript((t) => localStorage.setItem('wt6.session.token', t), session)
      await heldCtx.route(RADAR_TILES, (route) =>
        route.fulfill({ status: 200, contentType: 'image/png', body: BLANK_PNG }),
      )
      const everyCall = `${API}/api/v1/**`
      const refuse = (route: Route) =>
        route.fulfill({
          status: 500,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify({ data: null, error: 'forced by check:ui', status: 500 }),
        })
      const hp = await heldCtx.newPage()
      await hp.clock.install()
      // The phone locks, time passes, the app comes back.
      const comeBack = async (after: string) => {
        await hp.clock.fastForward(after)
        await hp.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      }
      const heldLine = hp.locator('[data-data-age="failed"]')
      const heldText = async (age: RegExp) => {
        await heldLine.filter({ hasText: age }).filter({ hasText: 'Tap to retry' }).waitFor({ timeout: 30_000 }).catch(() => undefined)
        return (await heldLine.innerText({ timeout: 1_000 }).catch(() => '(no line)')).trim()
      }
      const heldShot = async (name: string) => {
        const path = join(dir, `${String(passed + failed).padStart(2, '0')}-${name}.png`)
        await hp.screenshot({ path, fullPage: true })
        return path
      }
      const hero = hp.locator('[data-hero]')
      const heroScore = hero.getByText(/^Score at /)

      const conditionsBack = hp.waitForResponse((res) => res.request().method() === 'GET' && res.url().includes(`/conditions/${locationId}`) && res.ok(), { timeout: 60_000 })
      await hp.goto(`${WEB}/location/${locationId}?tab=overview`)
      const scoredAt = Date.parse(
        ((await (await conditionsBack).json()) as { data: { readings: { now: { valid_at: string } } } }).data.readings.now.valid_at,
      )
      // The score names its weekday once the crag's day is no longer the scored hour's, so
      // what to expect depends on when this runs. The hour is the API's own: it reads the
      // nearest one, which late in the evening is already tomorrow's.
      const cragDay = (ms: number) => new Date(ms).toLocaleDateString('en-US', { timeZone: 'America/Chicago', weekday: 'short' })
      const scoreHead = async () => {
        const day = cragDay(scoredAt)
        const today = cragDay(await hp.evaluate(() => Date.now()))
        return new RegExp(`Score at ${day === today ? '' : `${day} `}\\d+[ap]m`)
      }
      await heroScore.waitFor({ timeout: 60_000 })
      await hp.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
      check('a fresh crag says nothing about its age', (await hp.locator('[data-data-age]').count()) === 0)
      await heldCtx.route(everyCall, refuse)
      await comeBack('02:00:00')
      const twoHours = await heldText(/2 h ago/)
      const earlier = await hero.innerText()
      check(
        `a failed refresh keeps the score and says how old it is  →  ${await heldShot('held-2h')}`,
        /^Couldn’t update\. From 2 h ago\. Tap to retry\.$/.test(twoHours) && (await scoreHead()).test(earlier) && !/Couldn't load conditions/.test(earlier),
        `${twoHours} | ${earlier.replace(/\s+/g, ' ')}`,
      )
      check('a score two hours old is not headlined as now', !/Climbable now/.test(earlier), earlier.replace(/\s+/g, ' '))

      await comeBack('22:00:00')
      const nextDay = await heldText(/(1 d|2[34] h) ago/)
      const hours = await hero.innerText()
      check(
        `the next day, yesterday’s score carries its day  →  ${await heldShot('held-next-day')}`,
        (await scoreHead()).test(hours) && !/Climbable now/.test(hours),
        `${nextDay} | ${hours.replace(/\s+/g, ' ')}`,
      )

      await heldCtx.unroute(everyCall, refuse)
      await heldLine.click()
      const cleared = await heldLine.waitFor({ state: 'detached', timeout: 60_000 }).then(() => true, () => false)
      check('one tap refreshes every part and the line goes', cleared)

      if (heldTripId !== null) {
        await hp.goto(`${WEB}/trips/${heldTripId}/edit`)
        const nameField = hp.getByRole('textbox').first()
        await nameField.fill('Kept through a failure')
        await hp.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => undefined)
        await heldCtx.route(everyCall, refuse)
        const refused = hp.waitForResponse((r) => r.url().startsWith(API) && r.status() === 500, { timeout: 20_000 }).then(() => true, () => false)
        await comeBack('02:00:00')
        const asked = await refused
        // Past the retries, where the form used to be replaced by an error.
        await hp.waitForTimeout(8_000)
        const kept = await nameField.inputValue({ timeout: 1_000 }).catch(() => '(the form is gone)')
        check('an unsaved trip edit survives a failed refresh', asked && kept === 'Kept through a failure', asked ? kept : 'no refresh was asked for')
        await heldCtx.unroute(everyCall, refuse)
      }

      await hp.goto(`${WEB}/`)
      const heldCard = hp.getByRole('button', { name: new RegExp(CRAG.name) }).first()
      await heldCard.waitFor({ timeout: 60_000 }).catch(() => undefined)
      await hp.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined)
      await heldCtx.setOffline(true)
      const offLine = hp.locator('[data-data-age="offline"]')
      const saysOffline = await offLine.waitFor({ timeout: 10_000 }).then(() => true, () => false)
      check(`losing the network says Offline and keeps the list  →  ${await heldShot('offline-list')}`, saysOffline && (await heldCard.isVisible()))
      await heldCtx.setOffline(false)
      check('and the line goes when it is back', await offLine.waitFor({ state: 'detached', timeout: 10_000 }).then(() => true, () => false))
      await heldCtx.close()
    }
  } finally {
    finishing = true
    await browser.close().catch(() => undefined)
    if (vite) vite.kill()
    const leftover: string[] = []
    for (const id of [joinedUserId, userId]) {
      if (id !== null && !(await removeTestUser(id))) leftover.push(id)
    }
    server.close()
    await pool.end()
    if (tape && RECORD) {
      // A rate-limited or failing answer on the tape would replay that failure on every PR.
      const refused = tape.entries.filter((e) => e.status === 429 || e.status >= 500)
      if (refused.length > 0) {
        check('every upstream answer recorded was usable', false, `${refused.length} were 429 or 5xx; the tape was not written. First: ${refused[0]!.key}`)
      } else {
        mkdirSync(dirname(tapePath), { recursive: true })
        writeFileSync(tapePath, gzipSync(JSON.stringify(tape)))
        console.log(`\nRecorded ${tape.entries.length} upstream answers to ${tapePath}`)
      }
    }
    if (rateLimitedBy !== null) check(`no upstream rate limit (${rateLimitedBy} answered 429)`, false)
    if (REPLAY) {
      const missed = [...tapeMisses]
      check(
        'every upstream call was on the tape',
        missed.length === 0,
        `${missed.length} missing, re-record with --record: ${missed.slice(0, 5).join('  ')}`,
      )
    }
    if (REPLAY) {
      const outside = [...browserMisses]
      check(
        'every outside request the browser made was answered from the fixtures',
        outside.length === 0,
        `${outside.length} have no answer in browserTape.ts: ${outside.slice(0, 5).join('  ')}`,
      )
    }
    if (leftover.length > 0) {
      console.error(`\n!! CLEANUP FAILED — users ${leftover.join(', ')} are left; \`check:ui -- --sweep\` removes them after ${STALE_HOURS} h`)
    }
    if (upstreamTroubleAll.length > 0) {
      const line = `Upstream calls that failed this run (retries counted): ${tally(upstreamTroubleAll)}`
      console.log(`\n${line}`)
      // The nightly workflow quotes this in its issue, so the cause is read before the log.
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'upstream-failures.txt'), `${line}\n`)
    }
    const only = TABS_ONLY ? ' (--tabs-only)' : LIST_ONLY ? ' (--list-only)' : ''
    console.log(`\n${passed} passed, ${failed} failed${only}. Screenshots: ${dir}\n`)
  }
}

// The exit code is set here, not at the end of `run`: the partial runs return
// from inside its `try`, so `--tabs-only` used to exit 0 on a failure.
run().then(() => process.exit(failed === 0 ? 0 : 1), (err: unknown) => {
  console.error(`\ncheck:ui stopped: ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
})

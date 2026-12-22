import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Vercel's Hobby plan allows 100 deployments a day across both projects, and
 * on 2026-09-30 a morning of PRs spent all of them — 59 on previews nobody
 * opens (they sit behind Vercel SSO) and most of the rest rebuilding the
 * project a change did not touch — so the last fix of the day could not ship.
 *
 * Both projects therefore deploy from two branches only, and each skips a build
 * when nothing it is built from changed since its last deployment on that
 * branch. `main` is the beta (each project's preview, at its `-beta` domain);
 * `production` is what friends use, moved only by the `release` workflow
 * (2026-12-20). An unknown base (a branch's first deployment, or a commit
 * beyond the shallow clone) builds: the failure direction is a spent
 * deployment, never a missed release.
 */
const APPS = ['api', 'miniapp'] as const

type VercelJson = {
  regions?: string[]
  git?: { deploymentEnabled?: Record<string, boolean> }
  ignoreCommand?: string
  rewrites?: { source: string; destination: string; has?: { type: string; value: string }[] }[]
  headers?: { source: string; headers: { key: string; value: string }[] }[]
}

/**
 * The repo root, found by walking up rather than by a fixed `../..`: Stryker
 * runs this file from a sandbox copy under `apps/api/node_modules/.stryker-tmp/`,
 * where a fixed relative path lands inside the sandbox (#377).
 */
function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  while (!existsSync(join(dir, 'apps', 'miniapp', 'vercel.json'))) {
    const parent = dirname(dir)
    if (parent === dir) throw new Error('no ancestor of this test holds apps/miniapp/vercel.json')
    dir = parent
  }
  return dir
}

function config(app: (typeof APPS)[number]): VercelJson {
  const path = join(repoRoot(), 'apps', app, 'vercel.json')
  return JSON.parse(readFileSync(path, 'utf8')) as VercelJson
}

describe('the Vercel deployment budget', () => {
  it.each(APPS)('%s deploys from main and production and from no other branch', (app) => {
    const enabled = config(app).git?.deploymentEnabled
    expect(enabled?.main).toBe(true)
    expect(enabled?.production).toBe(true)
    expect(Object.keys(enabled ?? {}).sort()).toEqual(['*', '**', 'main', 'production'])
    expect(enabled?.['*']).toBe(false)
    // `*` stops at a slash, and every branch here is `fix/…` or `feat/…`.
    expect(enabled?.['**']).toBe(false)
  })

  it.each(APPS)('%s skips a build when nothing it is built from changed', (app) => {
    const cmd = config(app).ignoreCommand ?? ''
    expect(cmd).toContain('git diff --quiet')
    expect(cmd).toContain('VERCEL_GIT_PREVIOUS_SHA')
    // Its own directory, the shared packages, and the root manifests that pin
    // versions (the root `vite` pin among them).
    for (const path of [' . ', '../../packages', '../../package.json', '../../package-lock.json']) {
      expect(cmd).toContain(path)
    }
  })

  // Vercel clones 10 commits deep. When the last deployed commit is further
  // back, `git diff` exits 128 ("bad object"), and Vercel fails the build on
  // any code but 0 or 1: the web app's #510, #516 and #513 builds all died
  // that way on 2026-11-04. A base it cannot see means "build", not "error".
  it.each(APPS)('%s builds when its last deployed commit is out of reach', (app) => {
    expect(config(app).ignoreCommand?.endsWith(' || exit 1')).toBe(true)
  })

  // The command itself, run the way Vercel runs it: from the app's directory,
  // exit 0 to skip and 1 to build. Vercel builds on Linux and so does CI; on
  // Windows there is no POSIX bash to run it with, so the runs below are
  // Linux and macOS only (the text assertions run everywhere). Vercel leaves the previous SHA empty on a
  // branch's first deployment; the old `HEAD^` fallback then skipped the first
  // release of `production` whenever its last commit did not touch the app.
  const ignore = (app: (typeof APPS)[number], previousSha: string): number | null =>
    spawnSync('bash', ['-c', config(app).ignoreCommand ?? ''], {
      cwd: join(repoRoot(), 'apps', app),
      env: { ...process.env, VERCEL_GIT_PREVIOUS_SHA: previousSha },
    }).status

  const posix = it.skipIf(process.platform === 'win32')

  posix.each(APPS)('%s skips a build when its last deployed commit is this one', (app) => {
    const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot(), encoding: 'utf8' }).stdout.trim()
    expect(head).toMatch(/^[0-9a-f]{40}$/)
    expect(ignore(app, head)).toBe(0)
  })

  // Whether a fallback base would skip depends on what HEAD touched, so a run
  // alone cannot catch one coming back; the guard is asserted as text too.
  it.each(APPS)('%s has no fallback base for a branch with no deployment yet', (app) => {
    expect(config(app).ignoreCommand).toMatch(/^\[ -n "\$VERCEL_GIT_PREVIOUS_SHA" \] && /)
    expect(config(app).ignoreCommand).not.toContain(':-')
  })

  posix.each(APPS)('%s builds on a branch with no deployment yet', (app) => {
    expect(ignore(app, '')).toBe(1)
  })

  posix.each(APPS)('%s builds when its last deployed commit is unknown', (app) => {
    expect(ignore(app, '0'.repeat(40))).toBe(1)
  })
})

/**
 * Neon is in AWS us-east-2 (Ohio), and Vercel's default function region is
 * iad1 (us-east-1). A `/conditions` call makes several queries one after
 * another, each paying the cross-region round trip, so the API runs in cle1,
 * Vercel's us-east-2 region (2026-11-04). Removing `regions` silently puts it
 * back in iad1; nothing else would notice.
 */
describe('the API runs next to its database', () => {
  it('pins the function to cle1, the region Neon is in', () => {
    expect(config('api').regions).toEqual(['cle1'])
  })
})

/**
 * The web app calls the API at its own address, `/api/...`, and Vercel forwards
 * it (2026-10-01). Across two origins every request carried a CORS preflight —
 * a second round trip, ~170 ms each, 18 of them on every app open. Same origin
 * sends none. The forward must come before the catch-all, or every API call
 * would be answered with the app's own `index.html`.
 */
describe('the web app reaches the API at its own address', () => {
  // The beta web app (`main`, at its `-beta` domain) must call the beta API, or
  // a change to both would be tried against production's API. The host rule
  // comes first; any other host, production's included, reaches production.
  it('forwards /api to the API before anything else is rewritten', () => {
    const rewrites = config('miniapp').rewrites ?? []
    expect(rewrites[0]).toEqual({
      source: '/api/:path*',
      has: [{ type: 'host', value: 'weatherteam6-beta.vercel.app' }],
      destination: 'https://weather-team6-api-beta.vercel.app/api/:path*',
    })
    expect(rewrites[1]).toEqual({
      source: '/api/:path*',
      destination: 'https://weather-team6-api.vercel.app/api/:path*',
    })
    expect(rewrites.at(-1)).toEqual({ source: '/(.*)', destination: '/index.html' })
  })
})

/**
 * A script the deployment does not have is answered with the app's page, as a
 * 200 (checked live 2026-12-22): the catch-all rewrite takes it. A long cache on
 * `/assets/` would let a phone keep that page under the script's name, and a
 * rollback that brings the script back would then fail on that phone until the
 * cache ran out. So the hashed files keep Vercel's default, which asks again
 * and gets an empty 304. The service worker already serves an open from the device.
 */
describe('the web app’s hashed files', () => {
  it('are given no cache lifetime while a missing one is answered with the page', () => {
    const { headers = [], rewrites = [] } = config('miniapp')
    expect(rewrites.at(-1)?.source).toBe('/(.*)')
    expect(headers.flatMap((h) => h.headers).filter((h) => h.key.toLowerCase() === 'cache-control')).toEqual([])
  })
})

/**
 * The Map tab loads public, keyless map and radar tiles straight from the
 * client — the one exception to proxying external calls (architecture.md). The
 * CSP opens exactly the three tile hosts, and `blob:` for MapLibre's and
 * maplibre-contour's workers and images, and nothing that would run a string
 * as code.
 */
describe('the web app’s content security policy', () => {
  const csp = (): Map<string, string[]> => {
    const value =
      (config('miniapp').headers ?? []).flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy')
        ?.value ?? ''
    return new Map(
      value
        .split(';')
        .map((d) => d.trim().split(/\s+/))
        .filter((parts) => parts[0] !== '')
        .map(([name = '', ...sources]) => [name, sources]),
    )
  }

  // No `*.vercel.app`: a production build calls its own `/api`, and that
  // wildcard would let injected script post the session token to any Vercel site.
  it('lets the map reach its three tile hosts and nothing else new', () => {
    expect(csp().get('connect-src')).toEqual([
      "'self'",
      'https://tiles.openfreemap.org',
      // The one bucket, not the host: a bare host is every bucket anyone owns.
      'https://s3.amazonaws.com/elevation-tiles-prod/',
      'https://mesonet.agron.iastate.edu',
    ])
    expect(csp().get('worker-src')).toEqual(["'self'", 'blob:'])
    expect(csp().get('img-src')).toEqual(["'self'", 'data:', 'blob:'])
  })

  it('never lets a script be evaluated from a string', () => {
    expect(csp().get('script-src')).toEqual(["'self'"])
    for (const sources of csp().values()) expect(sources).not.toContain("'unsafe-eval'")
  })
})

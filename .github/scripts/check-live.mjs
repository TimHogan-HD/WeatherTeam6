#!/usr/bin/env node
/**
 * Waits until both production sites serve what the release put on
 * `production`, and fails if they do not (`release.yml`'s last step).
 *
 * Moving the branch is not going live. After an Instant Rollback, Vercel builds
 * a push to `production` but leaves the domains on the rolled-back deployment
 * until someone promotes one by hand (https://vercel.com/docs/instant-rollback),
 * and a build can also fail. Both used to end in a green "Released".
 *
 * Each site names the commit it was built from: the API's `/health` and the web
 * app's `/version.json`. That commit may rightly be older than the release:
 * Vercel skips a project whose files did not change (`ignoreCommand` in each
 * `vercel.json`). So a site passes when nothing it is built from differs
 * between its commit and the release's.
 *
 * Reads SHA, API_URL, WEB_URL, WAIT_SECONDS and POLL_SECONDS. Runs in a full clone of
 * the repo. Covered by `apps/api/src/checkLive.test.ts`.
 */

import { spawnSync } from 'node:child_process'
import process from 'node:process'

const { SHA, API_URL, WEB_URL } = process.env
const waitMs = Number(process.env.WAIT_SECONDS ?? 900) * 1000
const pollMs = Number(process.env.POLL_SECONDS ?? 15) * 1000

if (!SHA || !API_URL || !WEB_URL || !Number.isFinite(waitMs) || !Number.isFinite(pollMs)) {
  console.error('::error::check-live needs SHA, API_URL and WEB_URL, and numeric waits.')
  process.exit(1)
}

const SITES = [
  { name: 'API', project: 'weather-team6-api', dir: 'apps/api', url: `${API_URL}/health`, read: (body) => body?.data?.commit },
  { name: 'Web app', project: 'weatherteam6', dir: 'apps/miniapp', url: `${WEB_URL}/version.json`, read: (body) => body?.commit },
]

/** The commit a site says it serves, or why that could not be read. */
async function servedCommit(site) {
  try {
    const res = await fetch(site.url, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return { problem: `answered HTTP ${res.status}` }
    // A build from before version.json existed answers with index.html here.
    const commit = site.read(await res.json().catch(() => null))
    if (typeof commit !== 'string' || !/^[0-9a-f]{40}$/.test(commit)) return { problem: 'does not name its commit' }
    return { commit }
  } catch (err) {
    return { problem: `could not be reached (${err instanceof Error ? err.name : 'unknown error'})` }
  }
}

/** Null once the site serves the release, otherwise what it serves instead. */
async function problemWith(site) {
  const { commit, problem } = await servedCommit(site)
  if (problem) return problem
  // 0 is "same", 1 "differs", 128 "commit not in this repository": only 0 passes.
  const { status } = spawnSync('git', [
    'diff', '--quiet', commit, SHA, '--', site.dir, 'packages', 'package.json', 'package-lock.json',
  ])
  return status === 0 ? null : `still serves ${commit.slice(0, 7)}`
}

const deadline = Date.now() + waitMs
let waiting = SITES.map((site) => ({ site, problem: 'not checked' }))
for (;;) {
  const checked = await Promise.all(waiting.map(async ({ site }) => ({ site, problem: await problemWith(site) })))
  for (const { site, problem } of checked) {
    if (problem === null) console.log(`${site.name} serves the release.`)
  }
  waiting = checked.filter(({ problem }) => problem !== null)
  if (waiting.length === 0) process.exit(0)
  if (Date.now() + pollMs > deadline) break
  await new Promise((resolve) => setTimeout(resolve, pollMs))
}

for (const { site, problem } of waiting) {
  const cause =
    problem === 'does not name its commit'
      ? `Its build has no VERCEL_GIT_COMMIT_SHA, or predates the check: see that system environment variables are enabled in the ${site.project} project's settings.`
      : `If its build failed, fix that. If production was rolled back, Vercel holds new releases until one is promoted: on the ${site.project} project's production deployment, choose Manage, then its newest deployment, then Confirm.`
  console.error(`::error::production moved to ${SHA.slice(0, 7)}, but the ${site.name} ${problem}. ${cause}`)
}
process.exit(1)

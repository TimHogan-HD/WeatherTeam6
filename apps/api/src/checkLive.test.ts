import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

/**
 * `.github/scripts/check-live.mjs`, the release workflow's last step, run as the
 * workflow runs it: against a real git history and two sites answering over HTTP.
 */

/** Walked up to rather than a fixed path, for Stryker's sandbox (see `deployConfig.test.ts`). */
function script(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  while (!existsSync(join(dir, '.github', 'scripts', 'check-live.mjs'))) {
    const parent = dirname(dir)
    if (parent === dir) throw new Error('no ancestor of this test holds .github/scripts/check-live.mjs')
    dir = parent
  }
  return join(dir, '.github', 'scripts', 'check-live.mjs')
}

let repo = ''
/** Three commits: the start, one that changes the API alone, one that changes no app. */
let start = ''
let apiChange = ''
let docsOnly = ''

function git(...args: string[]): string {
  const id = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false']
  const run = spawnSync('git', [...id, ...args], { cwd: repo, encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`git ${args[0] ?? ''} failed: ${run.stderr}`)
  return run.stdout.trim()
}

function commit(file: string, text: string): string {
  mkdirSync(dirname(join(repo, file)), { recursive: true })
  writeFileSync(join(repo, file), text)
  git('add', '-A')
  git('commit', '-q', '-m', file)
  return git('rev-parse', 'HEAD')
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'wt6-live-'))
  git('init', '-q')
  for (const file of ['packages/a', 'package.json', 'package-lock.json', 'apps/miniapp/a']) {
    mkdirSync(dirname(join(repo, file)), { recursive: true })
    writeFileSync(join(repo, file), '1')
  }
  start = commit('apps/api/a', '1')
  apiChange = commit('apps/api/a', '2')
  docsOnly = commit('README.md', '1')
})

afterAll(() => {
  rmSync(repo, { recursive: true, force: true })
})

let server: Server | null = null
afterEach(() => {
  server?.close()
  server = null
})

type Reply = { status?: number; body: string }
const api = (sha: string | null): Reply => ({ body: JSON.stringify({ data: { status: 'ok', commit: sha } }) })
const web = (sha: string | null): Reply => ({ body: JSON.stringify({ commit: sha }) })

/** Runs the script; each site plays its replies in turn and then repeats the last. */
async function run(sha: string, replies: { api: Reply[]; web: Reply[] }, waitSeconds = 0) {
  const seen = { api: 0, web: 0 }
  const listening = createServer((req, res) => {
    const site = req.url === '/health' ? 'api' : req.url === '/version.json' ? 'web' : null
    const list = site ? replies[site] : []
    const reply = site ? list[Math.min(seen[site]++, list.length - 1)] : undefined
    res.statusCode = reply?.status ?? (reply ? 200 : 404)
    res.end(reply?.body ?? '')
  })
  server = listening
  await new Promise<void>((resolve) => listening.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(listening.address() as AddressInfo).port}`
  const child = spawn(process.execPath, [script()], {
    cwd: repo,
    env: {
      ...process.env,
      SHA: sha,
      API_URL: url,
      WEB_URL: url,
      WAIT_SECONDS: String(waitSeconds),
      POLL_SECONDS: '0.05',
    },
  })
  let output = ''
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()))
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()))
  const code = await new Promise<number | null>((resolve) => child.on('close', resolve))
  return { code, output }
}

describe('check-live', () => {
  it('passes when both sites serve the released commit', async () => {
    expect((await run(docsOnly, { api: [api(docsOnly)], web: [web(docsOnly)] })).code).toBe(0)
  })

  it('passes a site whose build was skipped because nothing it uses changed', async () => {
    expect((await run(docsOnly, { api: [api(apiChange)], web: [web(start)] })).code).toBe(0)
  })

  it('fails when a rolled-back site keeps serving the older version, and says how to promote', async () => {
    const { code, output } = await run(docsOnly, { api: [api(start)], web: [web(docsOnly)] })
    expect(code).toBe(1)
    expect(output).toContain(`the API still serves ${start.slice(0, 7)}`)
    expect(output).toContain('Manage')
    expect(output).not.toContain('but the Web app')
  })

  it('waits for a build that is still going', async () => {
    const { code } = await run(docsOnly, { api: [api(start), api(start), api(docsOnly)], web: [web(docsOnly)] }, 10)
    expect(code).toBe(0)
  })

  // Every way of not knowing the commit must fail, never pass as live.
  it.each<[string, Reply]>([
    ['names no commit', web(null)],
    ['answers with the app page, as a build without version.json does', { body: '<!doctype html>' }],
    ['answers an error', { status: 500, body: JSON.stringify({ commit: 'x' }) }],
    ['names a commit this repository does not have', web('0'.repeat(40))],
  ])('fails when a site %s', async (_name, reply) => {
    const { code, output } = await run(docsOnly, { api: [api(docsOnly)], web: [reply] })
    expect(code).toBe(1)
    expect(output).toContain('but the Web app')
  })
})

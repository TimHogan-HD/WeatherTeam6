/**
 * A throwaway local Postgres for the `check:*` scripts, which refuse production
 * (`checkDatabase.ts`).
 *
 *   npm run db:local          # from apps/api; leave it running, Ctrl-C ends and deletes it
 *
 * Starts Postgres in a new temp directory on 127.0.0.1, and beside it the
 * WebSocket proxy Neon's driver needs (`localPostgres.ts`), migrates and seeds it,
 * then prints the two variables to set in the shell that runs the checks. Needs
 * Postgres's own programs, which the cloud container has; without them, run the
 * two images `ci.yml` uses.
 */

import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { chownSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer, type RawData } from 'ws'

const PG_PORT = 5499
const WS_PORT = 5488
const DATABASE_URL = `postgres://postgres:local-only@127.0.0.1:${PG_PORT}/postgres`
const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/** Where `initdb` and `postgres` are: Debian and Ubuntu keep them off the PATH. */
function postgresBin(): string {
  const debian = '/usr/lib/postgresql'
  const versions = existsSync(debian) ? readdirSync(debian).sort((a, b) => Number(b) - Number(a)) : []
  for (const dir of [...versions.map((v) => join(debian, v, 'bin')), ...(process.env['PATH'] ?? '').split(':')]) {
    if (existsSync(join(dir, 'initdb')) && existsSync(join(dir, 'postgres'))) return dir
  }
  throw new Error('no local Postgres programs found (initdb, postgres). Install Postgres, or run the images in ci.yml.')
}

/** Postgres refuses to run as root, which a cloud container is. */
function postgresUser(): { uid?: number; gid?: number } {
  if (process.getuid?.() !== 0) return {}
  const id = (flag: string) => Number(execFileSync('id', [flag, 'postgres'], { encoding: 'utf8' }))
  return { uid: id('-u'), gid: id('-g') }
}

/** Always dials the database above, whatever address the driver asks for. */
function startProxy(): WebSocketServer {
  return new WebSocketServer({ host: '127.0.0.1', port: WS_PORT }).on('connection', (ws) => {
    const socket = connect(PG_PORT, '127.0.0.1')
    ws.on('message', (data: RawData) => socket.write(data as Buffer))
    socket.on('data', (data) => ws.send(data))
    ws.on('close', () => socket.destroy())
    socket.on('close', () => ws.close())
    ws.on('error', () => socket.destroy())
    socket.on('error', () => ws.close())
  })
}

/** `exitCode` stays null when a signal ended it (an out-of-memory kill), so both are read. */
const hasEnded = (child: ChildProcess): boolean => child.exitCode !== null || child.signalCode !== null

async function answers(postgres: ChildProcess): Promise<boolean> {
  for (let i = 0; i < 100 && !hasEnded(postgres); i++) {
    const up = await new Promise<boolean>((done) => {
      const socket = connect(PG_PORT, '127.0.0.1', () => done(true))
      socket.on('error', () => done(false)).on('close', () => done(false))
      socket.unref()
    })
    if (up) return !hasEnded(postgres)
    await new Promise((r) => setTimeout(r, 100))
  }
  return false
}

/** Runs beside this process, not inside it: the proxy above has to keep answering. */
function runScript(file: string): Promise<void> {
  const child = spawn(process.execPath, ['--import', 'tsx', '--import', './src/scripts/localPostgresPreload.ts', file], {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL, CHECK_UI_WS_PROXY: `localhost:${WS_PORT}`, LOG_LEVEL: 'warn' },
    stdio: 'inherit',
  })
  return new Promise((done, fail) => {
    child.on('error', fail).on('exit', (code) => (code === 0 ? done() : fail(new Error(`${file} exited ${code}`))))
  })
}

async function run(): Promise<void> {
  const bin = postgresBin()
  const user = postgresUser()
  const dir = mkdtempSync(join(tmpdir(), 'wt6-db-'))
  if (user.uid !== undefined && user.gid !== undefined) chownSync(dir, user.uid, user.gid)
  const data = join(dir, 'data')

  let postgres: ChildProcess | null = null
  const stop = (code: number): void => {
    const remove = () => {
      rmSync(dir, { recursive: true, force: true })
      process.exit(code)
    }
    if (postgres === null || hasEnded(postgres)) return remove()
    postgres.removeAllListeners('exit').on('exit', remove).kill('SIGINT')
  }
  process.on('SIGINT', () => stop(0)).on('SIGTERM', () => stop(0))

  try {
    const made = spawnSync(join(bin, 'initdb'), ['-D', data, '-A', 'trust', '-U', 'postgres'], { ...user, cwd: dir, encoding: 'utf8' })
    if (made.status !== 0) throw new Error(`initdb failed: ${made.stderr}`)
    postgres = spawn(join(bin, 'postgres'), ['-D', data, '-p', String(PG_PORT), '-c', 'listen_addresses=127.0.0.1', '-k', dir], {
      ...user,
      cwd: dir,
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let log = ''
    postgres.stderr?.on('data', (chunk: Buffer) => (log = (log + chunk.toString()).slice(-2_000)))
    if (!(await answers(postgres))) throw new Error(`Postgres did not start on ${PG_PORT} (is one already there?):\n${log}`)
    startProxy().on('error', (err) => {
      console.error(`the proxy could not listen on ${WS_PORT}: ${err.message}`)
      stop(1)
    })
    await runScript('src/scripts/migrateLocal.ts')
    await runScript('src/db/seed.ts')
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    return stop(1)
  }
  postgres.on('exit', (code, signal) => {
    console.error(`Postgres stopped (${code ?? signal})`)
    stop(1)
  })

  console.log(`\nReady. In the shell that runs the checks:\n`)
  console.log(`  export DATABASE_URL="${DATABASE_URL}" CHECK_UI_WS_PROXY=localhost:${WS_PORT}\n`)
}

void run()

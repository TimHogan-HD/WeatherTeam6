/**
 * Acceptance check for the gate Vercel runs before it builds the API
 * (`migrationsApplied.ts`).
 *
 * Usage, from `apps/api`, against a local Postgres (`checkDatabase.ts`):
 *   npm run check:migrations
 *
 * Why a script: the gate's answer is Drizzle's own table, which exists only where
 * Drizzle has migrated. Runs the gate as Vercel does, by exit code: it passes on a
 * migrated database and fails when it cannot ask. Then reads the same table with
 * one migration more than the database has had. Writes nothing.
 */

import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { requireCheckDatabase } from './checkDatabase.js'
import { lastAppliedMigration, pendingMigrations, readJournal } from '../lib/db/pendingMigrations.js'

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

let passed = 0
let failed = 0

function check(label: string, ok: boolean, detail = ''): void {
  if (ok) {
    passed++
    console.log(`  PASS  ${label}`)
  } else {
    failed++
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

function gate(env: Record<string, string>): { status: number | null; output: string } {
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--import', 'tsx', 'src/scripts/migrationsApplied.ts'], {
    cwd: apiDir,
    env: { ...process.env, ...env },
    encoding: 'utf8',
  })
  return { status, output: `${stdout}${stderr}` }
}

async function run(): Promise<void> {
  await requireCheckDatabase()
  const { pool } = await import('../db/index.js')
  try {
    const asked = gate({})
    check('a migrated database builds', asked.status === 0, asked.output)

    const unset = gate({ DATABASE_URL: '' })
    check('no DATABASE_URL does not build', unset.status === 1, unset.output)

    // Port 1 of this machine: nothing answers, through the proxy or without it.
    const unreachable = gate({ DATABASE_URL: 'postgres://someone:zz-secret@127.0.0.1:1/zz', CHECK_UI_WS_PROXY: '127.0.0.1:1' })
    check('a database that cannot be reached does not build', unreachable.status === 1, unreachable.output)
    check('and its connection string is not printed', !/zz-secret|someone/.test(unreachable.output), 'the output carries it')

    const entries = readJournal(resolve(apiDir, 'drizzle'))
    const last = await lastAppliedMigration((sql) => pool.query(sql))
    const next = { tag: '9999_not_applied', when: Math.max(...entries.map((e) => e.when)) + 1 }
    const pending = pendingMigrations([...entries, next], last)
    check('one more migration than the database has is named', pending.join() === next.tag, `pending: ${pending.join(', ') || 'none'}`)
  } finally {
    await pool.end()
  }
  console.log(`\n${passed} passed, ${failed} failed\n`)
}

run().then(() => process.exit(failed === 0 ? 0 : 1), (err: unknown) => {
  console.error(`\ncheck:migrations stopped: ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
})

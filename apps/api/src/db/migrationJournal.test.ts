import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const folder = join(dirname(fileURLToPath(import.meta.url)), '../../drizzle')
const { entries } = JSON.parse(readFileSync(join(folder, 'meta/_journal.json'), 'utf8')) as {
  entries: { idx: number; when: number; tag: string }[]
}

/**
 * Stamped a year early by hand. Every database already has it: production had it
 * applied, and an empty one runs every entry whatever its stamp.
 */
const EARLY = new Set(['0002_weather_alerts'])

/**
 * Drizzle applies an entry only when its `when` is later than the newest one the
 * database has. Two branches that each generate a migration can merge with the
 * later file stamped earlier; `db:migrate` then prints success and skips it, on
 * production only, since an empty database (CI's) runs everything (audit DB-02).
 */
describe('the migration journal', () => {
  it('only ever moves forward in time', () => {
    const skipped: string[] = []
    let newest = 0
    for (const { tag, when } of entries) {
      if (when <= newest && !EARLY.has(tag)) skipped.push(tag)
      newest = Math.max(newest, when)
    }
    expect(skipped, 'db:migrate would skip these on production: regenerate them on top of main').toEqual([])
  })

  it('lists every SQL file once, in order', () => {
    expect(entries.map((e) => e.idx)).toEqual(entries.map((_, i) => i))
    const files = readdirSync(folder).filter((f) => f.endsWith('.sql')).sort()
    expect(entries.map((e) => `${e.tag}.sql`).sort()).toEqual(files)
    expect(existsSync(join(folder, `${[...EARLY][0]}.sql`))).toBe(true)
  })
})

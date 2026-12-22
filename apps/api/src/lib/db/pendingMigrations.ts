import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Which migrations in `drizzle/` a database has not had.
 *
 * Drizzle's migrator applies every journal entry whose `when` is later than the
 * newest `created_at` in `drizzle.__drizzle_migrations`, and nothing else. This
 * is the same comparison, so "nothing pending" here means `db:migrate` would do
 * nothing. An entry older than the newest applied one is skipped for good, by
 * Drizzle and so by this; `migrationJournal.test.ts` keeps one from being added.
 */

export interface JournalEntry {
  tag: string
  /** Milliseconds, stamped when the migration was generated. */
  when: number
}

/** `lastApplied` is null for a database no migration has touched. */
export function pendingMigrations(entries: readonly JournalEntry[], lastApplied: number | null): string[] {
  return entries.filter((e) => lastApplied === null || e.when > lastApplied).map((e) => e.tag)
}

/** The journal `drizzle-kit generate` keeps, as `db:migrate` reads it. */
export function readJournal(drizzleFolder: string): JournalEntry[] {
  const { entries } = JSON.parse(readFileSync(join(drizzleFolder, 'meta/_journal.json'), 'utf8')) as { entries: JournalEntry[] }
  return entries
}

/**
 * The newest migration a database has had, null when it has had none. Anything
 * but a missing table is thrown: "could not ask" must never read as an answer.
 * Plain SQL, because the table is Drizzle's own and not in our schema.
 */
export async function lastAppliedMigration(
  query: (sql: string) => Promise<{ rows: { newest: string | number | null }[] }>,
): Promise<number | null> {
  try {
    const { rows } = await query('select max(created_at) as newest from drizzle.__drizzle_migrations')
    const newest = rows[0]?.newest ?? null
    return newest === null ? null : Number(newest)
  } catch (err) {
    const code = (err as { code?: unknown } | null)?.code
    // undefined_table, invalid_schema_name
    if (code === '42P01' || code === '3F000') return null
    throw err
  }
}

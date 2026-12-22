import { is } from 'drizzle-orm'
import { PgTable, getTableConfig } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import * as schema from './schema.js'

/** Foreign keys left without an index on purpose. A new one is indexed, or named here with why. */
const UNINDEXED: Record<string, string> = {
  'invites.created_by': 'a few rows a year',
  'invites.used_by': 'only joined outwards, to users by its primary key',
  'walls.user_id': 'only filtered beside location_id or the primary key',
}

const nameOf = (column: object): string => ('name' in column && typeof column.name === 'string' ? column.name : '')

/** Every foreign key column that no index, unique or primary key starts with, as `table.column`. */
function unindexedForeignKeys(tables: unknown[]): string[] {
  const out: string[] = []
  for (const table of tables) {
    if (!is(table, PgTable)) continue
    const config = getTableConfig(table)
    const leading = new Set([
      ...config.columns.filter((c) => c.primary || c.isUnique).map((c) => c.name),
      ...config.primaryKeys.map((k) => nameOf(k.columns[0] ?? {})),
      ...config.uniqueConstraints.map((u) => nameOf(u.columns[0] ?? {})),
      // A partial index does not serve every lookup, so it does not count.
      ...config.indexes.filter((i) => !i.config.where).map((i) => nameOf(i.config.columns[0] ?? {})),
    ])
    for (const fk of config.foreignKeys) {
      const column = nameOf(fk.reference().columns[0] ?? {})
      if (!leading.has(column)) out.push(`${config.name}.${column}`)
    }
  }
  return out.sort()
}

/** Postgres indexes a primary key and a unique constraint, never a foreign key (audit DB-08). */
describe('foreign key indexes', () => {
  it('every foreign key has one, or a reason not to', () => {
    // Equal, not a subset: it also fails if the walk finds nothing, or an exception goes stale.
    expect(unindexedForeignKeys(Object.values(schema))).toEqual(Object.keys(UNINDEXED).sort())
  })
})

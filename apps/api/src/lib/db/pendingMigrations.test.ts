import { describe, expect, it } from 'vitest'
import { lastAppliedMigration, pendingMigrations } from './pendingMigrations.js'

const ENTRIES = [
  { tag: '0000_a', when: 100 },
  { tag: '0001_b', when: 200 },
  { tag: '0002_c', when: 300 },
]

describe('pendingMigrations', () => {
  it('is everything on an empty database', () => {
    expect(pendingMigrations(ENTRIES, null)).toEqual(['0000_a', '0001_b', '0002_c'])
  })

  it('is what came after the last one applied, and not that one', () => {
    expect(pendingMigrations(ENTRIES, 200)).toEqual(['0002_c'])
    expect(pendingMigrations(ENTRIES, 300)).toEqual([])
  })

  it('is nothing when the database is ahead of this code', () => {
    expect(pendingMigrations(ENTRIES, 400)).toEqual([])
  })
})

describe('lastAppliedMigration', () => {
  it('reads the bigint the driver returns as text', async () => {
    expect(await lastAppliedMigration(async () => ({ rows: [{ newest: '1797259667469' }] }))).toBe(1797259667469)
  })

  it('is null when no migration has run', async () => {
    expect(await lastAppliedMigration(async () => ({ rows: [{ newest: null }] }))).toBeNull()
    expect(await lastAppliedMigration(() => Promise.reject(Object.assign(new Error('x'), { code: '42P01' })))).toBeNull()
  })

  it('throws when the database could not be asked', async () => {
    await expect(lastAppliedMigration(() => Promise.reject(Object.assign(new Error('x'), { code: 'ECONNRESET' })))).rejects.toThrow()
  })
})

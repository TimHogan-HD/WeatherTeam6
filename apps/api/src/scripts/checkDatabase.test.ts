import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { databaseVerdict, isLocalDatabase } from './checkDatabase.js'

const NEON = 'postgresql://u:p@ep-cool-name-123-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require'

describe('the database a check may write to', () => {
  it('is local by address or by a name with no dot', () => {
    for (const host of ['localhost:5432', '127.0.0.1:5499', '[::1]:5432', 'postgres:5432']) {
      expect(isLocalDatabase(`postgres://postgres:x@${host}/postgres`), host).toBe(true)
    }
    for (const url of [NEON, 'postgres://u:p@10.0.0.5/db', 'postgres://u:p@localhost.example.com/db', 'postgres://u:p@127.0.0.1.example.com/db', 'not a url', '']) {
      expect(isLocalDatabase(url), url).toBe(false)
    }
  })

  it('refuses anything else, even through the local proxy, until production is named', () => {
    expect(databaseVerdict({ DATABASE_URL: NEON })).toMatchObject({ ok: false })
    expect(databaseVerdict({ DATABASE_URL: NEON, CHECK_UI_WS_PROXY: 'localhost:5488' })).toMatchObject({ ok: false })
    expect(databaseVerdict({ DATABASE_URL: NEON, CHECK_DATABASE: '1' })).toMatchObject({ ok: false })
    expect(databaseVerdict({ DATABASE_URL: NEON, CHECK_DATABASE: 'production' })).toEqual({ ok: true, production: true })
    expect(databaseVerdict({})).toMatchObject({ ok: false })
  })

  it('never puts the connection string in the refusal', () => {
    const verdict = databaseVerdict({ DATABASE_URL: NEON })
    expect(JSON.stringify(verdict)).not.toMatch(/neon\.tech|u:p/)
  })
})

const here = dirname(fileURLToPath(import.meta.url))

/** The files the `check:*` entries of `package.json` run. */
function checkScripts(): string[] {
  const { scripts } = JSON.parse(readFileSync(join(here, '../../package.json'), 'utf8')) as { scripts: Record<string, string> }
  return Object.entries(scripts)
    .filter(([name]) => name.startsWith('check:'))
    .map(([, command]) => /^tsx src\/scripts\/(\w+\.ts)/.exec(command)?.[1] ?? command)
}

describe('every check script', () => {
  it.each(checkScripts())('%s asks before its first database import', (file) => {
    const source = readFileSync(join(here, file), 'utf8')
    const guard = source.search(/^\s+await requireCheckDatabase\(\)$/m)
    expect(guard, 'does not call requireCheckDatabase()').toBeGreaterThan(-1)
    const firstDb = source.indexOf("await import('../db/index.js')")
    expect(firstDb === -1 || guard < firstDb).toBe(true)
    expect(source, 'a static import would connect before the guard runs').not.toMatch(/^import (?!type).*'\.\.\/(db\/index|index)\.js'/m)
  })
})

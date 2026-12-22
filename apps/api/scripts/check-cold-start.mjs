// `npm run check:cold-start`, from the root, so CI runs it: a cold start of the
// deployed bundle must not build the climbing-area, guidebook or gauge tables
// (audit PERF-02). Builds the bundle the way Vercel does, then loads it with
// `JSON.parse` watched. Needs the shared packages built; opens no connection.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const api = join(dirname(fileURLToPath(import.meta.url)), '..')
const bundle = join(api, 'bundle', 'app.mjs')

/** Each table with the start of its first row, which is how it is recognised in the bundle. */
const TABLES = [
  'lib/weather/climbingAreasCo.ts',
  'lib/weather/climbingAreasMn.ts',
  'lib/weather/climbingAreasUt.ts',
  'lib/guidebook/guidebookMn.ts',
  'lib/weather/asosStations.ts',
  'lib/weather/cocorahsStations.ts',
].map((file) => {
  const row = /=> \[\r?\n\s*(.+),\r?\n/.exec(readFileSync(join(api, 'src', file), 'utf8'))?.[1]
  if (row === undefined) throw new Error(`${file}: no rows found; is it still written as once((): T => [ … ])?`)
  return { file, start: JSON.stringify(JSON.parse(row)).slice(0, 40) }
})

const failures = []

execFileSync(process.execPath, ['scripts/bundle.mjs'], { cwd: api, stdio: 'inherit' })
if (!existsSync(bundle)) throw new Error('the bundle was not built; see the line above')
const text = readFileSync(bundle, 'utf8')
for (const { file, start } of TABLES) {
  // esbuild picks the quote that needs the fewest escapes.
  const packed = [`'[${start}`, `\`[${start}`, `"[${start.replaceAll('"', '\\"')}`]
  if (!packed.some((literal) => text.includes(`JSON.parse(${literal}`))) failures.push(`${file} is not packed as JSON in the bundle`)
}

const parsed = []
const parse = JSON.parse
JSON.parse = (value, reviver) => {
  if (typeof value === 'string') parsed.push(value)
  return parse(value, reviver)
}
// `db/index.ts` refuses to load without one; nothing connects at start-up.
process.env['DATABASE_URL'] = 'postgres://none:none@127.0.0.1:1/none'
const { createApp } = await import(pathToFileURL(bundle).href)
createApp()
for (const { file, start } of TABLES) {
  if (parsed.some((value) => value.includes(start))) failures.push(`${file} is built during a cold start`)
}

for (const f of failures) process.stderr.write(`FAIL  ${f}\n`)
if (failures.length > 0) process.exit(1)
process.stdout.write(`check:cold-start: ${TABLES.length} tables packed, none built at start-up\n`)
process.exit(0)

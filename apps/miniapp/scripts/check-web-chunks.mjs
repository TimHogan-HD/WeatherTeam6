/**
 * Fails when a change to the app alone would make every phone download React
 * and MapLibre again (audit PERF-05).
 *
 * It builds the app twice in memory, the second time with one more line in
 * `App.tsx`, and compares file names: a name is a hash of the contents, so the
 * same name is a file the phone already has. A root-level `check:*`, so CI runs it.
 */

import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
/** `rolldown-runtime` is what the `react` file imports: a new name there is a new name for React too. */
const LIBRARIES = ['maplibre', 'react', 'rolldown-runtime']

/** Each named script the build writes, by its name without the hash. */
async function scripts(extraLine) {
  const { output } = await build({
    root,
    logLevel: 'error',
    build: { write: false, sourcemap: false },
    plugins: [
      {
        name: 'one-line-app-change',
        transform: (code, id) => (extraLine !== '' && id.endsWith('/src/App.tsx') ? `${code}\n${extraLine}` : null),
      },
    ],
  })
  return new Map(output.filter((f) => f.type === 'chunk').map((f) => [f.name, f.fileName]))
}

const [before, after] = await Promise.all([scripts(''), scripts('globalThis.__checkWebChunks = 1')])

const problems = []
// Without this, a change that never reached the build would pass everything below.
if (before.get('index') === after.get('index')) problems.push('the app file kept its name, so the test change did not reach the build')
for (const name of LIBRARIES) {
  const file = before.get(name)
  if (file === undefined) problems.push(`${name}: no file of its own in the build`)
  else if (file !== after.get(name)) problems.push(`${name}: renamed by a one-line app change (${file} to ${after.get(name)})`)
}

if (problems.length > 0) {
  process.stderr.write(`The libraries are not kept apart from the app (vite.config.ts, codeSplitting):\n${problems.map((p) => `  - ${p}`).join('\n')}\n`)
  process.exit(1)
}
process.stdout.write(`A one-line app change keeps ${LIBRARIES.map((n) => before.get(n)).join(', ')}.\n`)

#!/usr/bin/env node
/**
 * The names the docs send a reader to must exist.
 *
 * A session reads the docs before it reads the code, so a doc naming a mockup,
 * script or file that is gone sends it to rebuild or run the wrong thing. Four
 * kinds of name are checked, each cheap to resolve and each found broken in the
 * 2026-12 audit:
 *
 *   - an `.html` file named in a live doc (the mockups);
 *   - an `npm run` command, or a `check:*` / `compare:*` name, in a live doc or
 *     in the source;
 *   - a repo path in backticks or a link in a live doc;
 *   - every `paths:` glob in `.claude/rules/`, each `{a,b}` arm on its own: an
 *     arm that matches nothing is a rule that silently stopped loading.
 *
 * Records are skipped (`HISTORY`): they describe the repo as it was. It cannot
 * tell whether a sentence is still true, only whether what it names is there.
 *
 * CI runs every root-level `check:*` script, so this needs no wiring.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, matchesGlob } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
  .split('\n')
  .filter((f) => f !== '' && existsSync(join(ROOT, f)))
const dirs = new Set(files.flatMap((f) => f.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/'))))

/** Records of how the repo was, and research that quotes the code of its day. */
const HISTORY = [
  '.claude/docs/session-archive.md',
  '.claude/docs/rock-drying-research.md',
  '.claude/docs/climbing-terminology-research.md',
  'docs/usage-log.md',
  'docs/handoffs/weatherteam6-scoring-model-handoff-v1.md',
]
/** Named only to say it is gone or must not exist, or a file of someone else's. */
const EXPECTED_ABSENT = new Set([
  'compare:scoring',
  'apps/api/src/jobs',
  'apps/api/.env',
  'scripts/mrms/make_mrms_rasters.py', // IEM's
])

/** `scripts/x.mjs` in a workspace's own doc is that workspace's. */
const BASES = ['', 'apps/api', 'apps/miniapp']

const docs = files.filter((f) => f.endsWith('.md') && !HISTORY.includes(f))
const source = files.filter((f) => /^(apps|packages|scripts)\/.*\.(ts|tsx|mjs)$/.test(f))

const scripts = new Set(
  files
    .filter((f) => f.endsWith('package.json'))
    .flatMap((f) => Object.keys(JSON.parse(readFileSync(join(ROOT, f), 'utf8')).scripts ?? {})),
)
const htmlNames = new Set(files.filter((f) => f.endsWith('.html')).map((f) => f.split('/').pop()))

const problems = []
const seen = { html: 0, script: 0, path: 0, glob: 0 }

function eachLine(file, visit) {
  readFileSync(join(ROOT, file), 'utf8')
    .split(/\r?\n/)
    .forEach((line, i) => visit(line, `${file}:${i + 1}`))
}

function checkScripts(line, at) {
  const named = [
    ...line.matchAll(/npm run (?:-s )?([a-z][\w:-]*)/g),
    ...line.matchAll(/`((?:check|compare):[a-z][\w-]*)/g),
  ].map((m) => m[1])
  for (const name of new Set(named)) {
    seen.script++
    // `check:*` is read as `check:`, a family: one script in it is enough.
    const exists = name.endsWith(':') ? [...scripts].some((s) => s.startsWith(name)) : scripts.has(name)
    if (!exists && !EXPECTED_ABSENT.has(name)) problems.push(`${at}  no npm script \`${name}\``)
  }
}

for (const file of docs) {
  eachLine(file, (raw, at) => {
    const line = raw.replace(/https?:\/\/[^\s)>]+/g, '')
    checkScripts(line, at)
    for (const [, name] of line.matchAll(/[`(/]([\w-]+\.html)\b/g)) {
      seen.html++
      if (!htmlNames.has(name)) problems.push(`${at}  no file named ${name}`)
    }
    // A path with a placeholder or glob in it (`<name>`, `*`, `{a,b}`) names no one file.
    for (const [, path] of line.matchAll(/[`(]((?:apps|packages|docs|scripts|\.claude|\.github)\/[\w./-]+?)\/?(?::\d+(?:-\d+)?)?[`)#]/g)) {
      seen.path++
      if (!EXPECTED_ABSENT.has(path) && !BASES.some((b) => existsSync(join(ROOT, b, path)) || dirs.has(join(b, path)))) problems.push(`${at}  no such path ${path}`)
    }
  })
}
for (const file of source) if (file !== 'scripts/check-docs.mjs') eachLine(file, checkScripts)

/** `a/{b,c}/*` to `a/b/*`, `a/c/*`. */
function arms(glob) {
  const m = /\{([^{}]*)\}/.exec(glob)
  if (m === null) return [glob]
  return m[1].split(',').flatMap((arm) => arms(glob.slice(0, m.index) + arm + glob.slice(m.index + m[0].length)))
}
for (const file of files.filter((f) => /^\.claude\/rules\/.*\.md$/.test(f))) {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(join(ROOT, file), 'utf8'))
  for (const [, glob] of (front?.[1] ?? '').matchAll(/^\s*-\s*"([^"]+)"/gm)) {
    for (const arm of arms(glob)) {
      seen.glob++
      if (!files.some((f) => matchesGlob(f, arm))) problems.push(`${file}  \`paths:\` arm matches no file: ${arm}`)
    }
  }
}

// A pattern that stopped matching would pass by checking nothing.
for (const [kind, n] of Object.entries(seen)) if (n === 0) problems.push(`found no ${kind} to check; the pattern is broken`)

if (problems.length > 0) {
  console.error(problems.join('\n'))
  console.error(`\ncheck:docs: ${problems.length} name(s) that do not exist`)
  process.exit(1)
}
console.log(`check:docs: ${seen.html} mockups, ${seen.script} scripts, ${seen.path} paths and ${seen.glob} rule globs all exist`)

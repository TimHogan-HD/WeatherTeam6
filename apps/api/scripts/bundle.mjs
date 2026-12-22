// Bundles the Express app into one ES module, `bundle/app.mjs`, for the Vercel
// function (`api/index.ts`). Run by `vercel-build`, which Vercel's Node
// runtime runs before it builds the function (#598).
//
// Why: unbundled, every cold start loads the app as hundreds of separate files
// (Drizzle and our schema were over half of it). Measured locally on the same
// code, importing the app took ~640 ms of CPU unbundled and ~213 ms bundled.
//
// `ws` stays external: it loads optional native add-ons by a computed
// `require` that a bundle cannot follow. The banner gives the CommonJS
// dependencies (Express and friends) the `require` an ES module lacks.
//
// Also the project's `buildCommand`, since which of the two Vercel runs before
// it traces the function is not documented; it takes under a second. esbuild
// is not a declared dependency: it resolves to the hoisted copy drizzle-kit
// brings (tsx nests its own).
//
// **A failure here never fails the deploy.** It removes any stale bundle and
// exits 0, and `api/index.ts` then serves the unbundled source and logs that it
// did: slower cold starts, never a blocked deploy or a bundle from older code.
import { readFileSync, rmSync } from 'node:fs'
import process from 'node:process'

const OUT = 'bundle/app.mjs'

/**
 * Packs each generated table (`export const x = once((): T => [ …rows… ])`,
 * one JSON row a line) as one JSON string, parsed on first use. The source
 * keeps typed rows that diff line by line; the bundle keeps ~2 MB of literals
 * out of what the engine parses on every cold start (audit PERF-02, measured
 * locally 2026-12-22: start-up CPU about 310 ms before, 220 ms after). A file
 * it cannot read is bundled as it stands, and `npm run check:cold-start` fails.
 */
const packTables = {
  name: 'pack-tables',
  setup(build) {
    build.onLoad({ filter: /(climbingAreas[A-Z][a-z]|guidebookMn|asosStations|cocorahsStations)\.ts$/ }, ({ path }) => {
      const source = readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
      const contents = source.replace(/ = once\(\(\): [^\n]+ => \[\n([\s\S]*),\n\]\)\n$/, (_, rows) => {
        const json = JSON.stringify(JSON.parse(`[${rows}]`))
        return ` = once(() => JSON.parse(${JSON.stringify(json)}))\n`
      })
      return { contents, loader: 'ts' }
    })
  },
}

try {
  const { build } = await import('esbuild')
  await build({
    entryPoints: ['src/index.ts'],
    outfile: OUT,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    // Not minified and no source map, so a stack trace in the logs still names
    // our functions. A source map would be parsed on every cold start.
    minify: false,
    external: ['ws'],
    plugins: [packTables],
    banner: {
      js: "import { createRequire as __wt6CreateRequire } from 'node:module'; const require = __wt6CreateRequire(import.meta.url);",
    },
    logLevel: 'warning',
  })
} catch (err) {
  rmSync(OUT, { force: true })
  const reason = err instanceof Error ? err.message.split('\n')[0] : String(err)
  process.stderr.write(`bundle: not built, the function will serve the unbundled source (${reason})\n`)
}

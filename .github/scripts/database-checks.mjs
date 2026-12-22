#!/usr/bin/env node
/**
 * The `check:*` scripts of apps/api that `ci` runs against its throwaway Postgres,
 * one per line, with any arguments. Everything in package.json runs unless it is
 * named here with a reason: `check:weather-runs` was missing from a hand-kept list
 * from the day it was written, and nothing said so (audit TST-03).
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const LIVE = 'calls live weather sources, and this job never spends the shared Open-Meteo allowance'
const STORED = 'reads runs the collector has stored, which an empty database has none of'

/** Not run, and why. */
export const SKIPPED = {
  ui: 'has its own step, which needs Chromium',
  'add-location': LIVE,
  conditions: LIVE,
  list: LIVE,
  'forecast-stored': LIVE,
  'radar-rain': LIVE,
  hourly: STORED,
  walls: STORED,
  'runs-storage': STORED,
}

/** Run with arguments. `record-trips` answers its upstreams from its own tape. */
export const ARGUMENTS = { 'record-trips': '--replay' }

/** The lines to run. Throws on a name above that is no longer a script, so the lists cannot rot either. */
export function databaseChecks(scripts, skipped = SKIPPED, args = ARGUMENTS) {
  const checks = Object.keys(scripts)
    .filter((name) => name.startsWith('check:'))
    .map((name) => name.slice('check:'.length))
  const stale = [...Object.keys(skipped), ...Object.keys(args)].filter((name) => !checks.includes(name))
  if (stale.length > 0) throw new Error(`not a check:* script of apps/api any more: ${stale.join(', ')}`)
  const run = checks.filter((name) => !(name in skipped))
  if (run.length === 0) throw new Error('no database checks left to run')
  return run.map((name) => (name in args ? `check:${name} ${args[name]}` : `check:${name}`))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const manifest = new URL('../../apps/api/package.json', import.meta.url)
  console.log(databaseChecks(JSON.parse(readFileSync(manifest, 'utf8')).scripts).join('\n'))
}

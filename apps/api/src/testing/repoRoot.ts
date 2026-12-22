import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The repo root, for a test that reads a file outside `apps/api`. Found by walking
 * up rather than by a fixed `../..`: Stryker runs the tests from a sandbox copy
 * under `apps/api/node_modules/.stryker-tmp/`, where a fixed path misses the file
 * and ends the weekly mutation run before it measures anything (#377, 2026-12-21).
 */
export function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  while (!existsSync(join(dir, 'apps', 'miniapp', 'vercel.json'))) {
    const parent = dirname(dir)
    if (parent === dir) throw new Error('no ancestor of this file holds apps/miniapp/vercel.json')
    dir = parent
  }
  return dir
}

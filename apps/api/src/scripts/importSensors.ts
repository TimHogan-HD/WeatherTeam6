/**
 * Load a Govee app CSV export into `sensor_readings` (owner, 2026-11-29).
 *
 * Usage, from `apps/api`:
 *   npm run sensors:import -- <export.csv> [--tz America/Chicago] [--dry-run]
 *                             [--device <id> --sku <sku>]
 *
 * The thermometer reaches Govee's cloud, and so `collect-sensors`, only while
 * the phone's Govee app is open near it; at a crag it is offline and nothing is
 * collected. The device keeps its own minute-by-minute history, which the app
 * exports (device page, then export). This loads one export.
 *
 * - **Time zone.** An export's timestamps are the phone's wall clock with no
 *   zone; `--tz` names it, default `America/Chicago` (the owner's phone).
 * - **Device.** Matched to the device the cron already stored, by the export's
 *   file name (`WT6_THERMOMETER_export_….csv` is `WT6 THERMOMETER`), or by the
 *   only device stored. `--device` and `--sku` name it outright.
 * - **Idempotent.** The key is device and minute, and an existing row wins, so
 *   a re-import, an overlapping export or a minute the cron already collected
 *   writes nothing new.
 * - **Every row is stored as the device read it.** Minutes in a pocket or a
 *   car are in the export too; nothing scores from this table, and a reader
 *   tags places later (see the table's comment in `schema.ts`).
 *
 * console rather than the logger is deliberate — the output is the result.
 */

import { readFileSync } from 'node:fs'
import { basename } from 'node:path'

const BATCH = 1000

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

function usage(message: string): never {
  console.error(`\n${message}\n\nUsage: npm run sensors:import -- <export.csv> [--tz America/Chicago] [--dry-run] [--device <id> --sku <sku>]\n`)
  process.exit(2)
}

async function run(): Promise<void> {
  const args = process.argv.slice(2)
  const file = args.find((a, i) => !a.startsWith('--') && !['--tz', '--device', '--sku'].includes(args[i - 1] ?? ''))
  if (file === undefined) usage('Name the export file.')
  const timeZone = flag(args, '--tz') ?? 'America/Chicago'
  const dryRun = args.includes('--dry-run')
  const deviceFlag = flag(args, '--device')
  const skuFlag = flag(args, '--sku')
  if ((deviceFlag === undefined) !== (skuFlag === undefined)) usage('--device and --sku go together.')

  const { parseGoveeExport } = await import('../lib/sensors/goveeExport.js')
  let parsed
  try {
    parsed = parseGoveeExport(readFileSync(file, 'utf8'), timeZone)
  } catch (err) {
    usage(err instanceof Error ? err.message : String(err))
  }
  const { readings, skipped } = parsed
  for (const s of skipped) console.log(`  skipped line ${s.line}: ${s.text}`)
  if (readings.length === 0) usage('No readings in the file.')
  const first = readings[0]!.recorded_at.toISOString()
  const last = readings[readings.length - 1]!.recorded_at.toISOString()
  console.log(`\n${readings.length} readings, ${first} to ${last} UTC (file read as ${timeZone}), ${skipped.length} skipped`)

  if (!process.env['DATABASE_URL']) usage('Missing DATABASE_URL — the Neon pooled connection string.')
  const { sql } = await import('drizzle-orm')
  const { db, pool } = await import('../db/index.js')
  const { sensorReadings } = await import('../db/schema.js')

  try {
    const known = await db
      .selectDistinct({ device: sensorReadings.device, sku: sensorReadings.sku, name: sensorReadings.device_name })
      .from(sensorReadings)
    let target: { device: string; sku: string; name: string | null } | undefined
    if (deviceFlag !== undefined && skuFlag !== undefined) {
      target = known.find((k) => k.device === deviceFlag) ?? { device: deviceFlag, sku: skuFlag, name: null }
    } else {
      const fromFile = basename(file).replace(/_export_.*$/i, '').replace(/_/g, ' ').trim().toLowerCase()
      const byName = known.filter((k) => k.name?.trim().toLowerCase() === fromFile)
      if (byName.length === 1) target = byName[0]
      else if (byName.length === 0 && known.length === 1) target = known[0]
    }
    if (target === undefined) {
      const list = known.map((k) => `${k.name ?? '(no name)'}: --device ${k.device} --sku ${k.sku}`).join('\n  ')
      usage(`Cannot tell which device this export is from. Known devices:\n  ${list || '(none stored yet)'}`)
    }
    console.log(`device ${target.name ?? '(no name)'} (${target.device}, ${target.sku})`)

    if (dryRun) {
      console.log('dry run: nothing written\n')
      return
    }
    let stored = 0
    for (let i = 0; i < readings.length; i += BATCH) {
      const rows = readings.slice(i, i + BATCH).map((r) => ({
        device: target.device,
        sku: target.sku,
        device_name: target.name,
        recorded_at: r.recorded_at,
        temp_c: r.temp_c,
        humidity_pct: r.humidity_pct,
      }))
      const inserted = await db
        .insert(sensorReadings)
        .values(rows)
        .onConflictDoNothing()
        .returning({ device: sensorReadings.device })
      stored += inserted.length
    }
    const [total] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(sensorReadings)
      .where(sql`${sensorReadings.device} = ${target.device}`)
    console.log(`stored ${stored} new, ${readings.length - stored} already there; ${total?.n ?? '?'} rows for this device now\n`)
  } finally {
    await pool.end()
  }
}

run().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})

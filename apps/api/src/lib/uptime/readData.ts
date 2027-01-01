import { and, count, countDistinct, eq, gt, gte, lte, max, min, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { locations, radarRainHours, tripDayRecords, tripLocations, trips, weatherAlerts, weatherRuns } from '../../db/schema.js'
import { pointKeyForPlace } from '../runs/pointKey.js'
import { PARSED_RETENTION_DAYS } from '../runs/pruneRuns.js'
import type { DataReading } from './uptimeItems.js'

/** `prune-runs` is hourly, so this is three in a row that deleted nothing. */
const PRUNE_GRACE_H = 3

/** What the database says about the stored data and about itself. Selects only. */
export async function readData(at: Date): Promise<DataReading> {
  const day = (offset: number): string => new Date(at.getTime() + offset * 86_400_000).toISOString().slice(0, 10)
  const ago = (hours: number): Date => new Date(at.getTime() - hours * 3_600_000)
  const [places, runs, confirmed, active, radar, radarDay, records, due, next, tables, size] = await Promise.all([
    db.select({ lat: locations.lat, lon: locations.lon, elevation_m: locations.elevation_m, checked: locations.alerts_checked_at, created: locations.created_at }).from(locations),
    db
      .select({ point: weatherRuns.point_key, model: weatherRuns.model, kind: weatherRuns.kind, checked: max(weatherRuns.checked_at), fetched: max(weatherRuns.fetched_at), first: min(weatherRuns.fetched_at) })
      .from(weatherRuns)
      .groupBy(weatherRuns.point_key, weatherRuns.model, weatherRuns.kind),
    // A fetch stamps both times alike, whoever made it; `confirmRuns`, the job's own, moves only this one.
    db.select({ newest: max(weatherRuns.checked_at) }).from(weatherRuns).where(gt(weatherRuns.checked_at, weatherRuns.fetched_at)),
    db.select({ n: countDistinct(weatherAlerts.nws_alert_id) }).from(weatherAlerts).where(gt(weatherAlerts.expires, at)),
    db.select({ newest: max(radarRainHours.valid_at) }).from(radarRainHours),
    db.select({ hours: countDistinct(radarRainHours.valid_at), cells: countDistinct(radarRainHours.cell_key) }).from(radarRainHours).where(gt(radarRainHours.valid_at, ago(24))),
    db.select({ newest: max(tripDayRecords.recorded_at), rows: count() }).from(tripDayRecords),
    // Inside the forecast's reach, and saved long enough ago for the six-hourly job to have met it.
    db
      .select({ n: countDistinct(trips.id) })
      .from(trips)
      // The job skips a trip whose crags are all deleted.
      .innerJoin(tripLocations, eq(tripLocations.trip_id, trips.id))
      .where(and(gte(trips.end_date, day(0)), lte(trips.start_date, day(7)), lte(trips.created_at, ago(13)))),
    db.select({ start: min(trips.start_date) }).from(trips).where(gte(trips.start_date, day(0))),
    // Drizzle has no builder for the server's own statistics.
    db.execute<{ name: string; bytes: string; rows: string }>(
      sql`select relname as name, pg_total_relation_size(relid)::text as bytes, n_live_tup::text as rows from pg_stat_user_tables where schemaname = 'public' order by pg_total_relation_size(relid) desc`,
    ),
    db.execute<{ bytes: string }>(sql`select pg_database_size(current_database())::text as bytes`),
  ])
  const bytes = Number(size.rows[0]?.bytes ?? NaN)
  if (!Number.isFinite(bytes)) throw new Error('no database size')
  const checks = places.map((p) => p.checked).filter((d) => d !== null)
  return {
    // A place added minutes ago has not met the half-hourly job yet.
    points: [...new Set(places.filter((p) => p.created < ago(1)).map((p) => pointKeyForPlace({ lat: Number(p.lat), lon: Number(p.lon), elevation_m: p.elevation_m === null ? null : Number(p.elevation_m) })))],
    runs: runs.flatMap(({ point, model, kind, checked, fetched }) => {
      const current = checked !== null && (fetched === null || checked > fetched) ? checked : fetched
      return current === null ? [] : [{ point, model, kind, current }]
    }),
    alerts: {
      oldest: checks.length === 0 ? null : new Date(Math.min(...checks.map((d) => d.getTime()))),
      crags: places.length,
      neverChecked: places.filter((p) => p.checked === null && p.created < ago(1)).length,
      active: active[0]?.n ?? 0,
    },
    radar: { newest: radar[0]?.newest ?? null, cells: radarDay[0]?.cells ?? 0, hoursLastDay: radarDay[0]?.hours ?? 0 },
    trips: { newest: records[0]?.newest ?? null, rows: records[0]?.rows ?? 0, due: due[0]?.n ?? 0, nextStart: next[0]?.start ?? null },
    collected: confirmed[0]?.newest ?? null,
    pruneLate: runs.some((r) => r.first !== null && r.first < ago(PARSED_RETENTION_DAYS * 24 + PRUNE_GRACE_H)),
    bytes,
    tables: tables.rows.map((t) => ({ name: t.name, bytes: Number(t.bytes), rows: Number(t.rows) })),
  }
}

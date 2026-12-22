import { and, gt, inArray, isNull, or } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { weatherAlerts } from '../../db/schema.js'
import { batchReads } from '../batchReads.js'
import type { WeatherAlert } from '@weatherteam6/types'

type AlertRow = typeof weatherAlerts.$inferSelect

function mapAlert(row: AlertRow): WeatherAlert {
  return {
    id: row.id,
    location_id: row.location_id,
    nws_alert_id: row.nws_alert_id,
    event: row.event,
    severity: row.severity,
    certainty: row.certainty,
    headline: row.headline,
    description: row.description,
    instruction: row.instruction,
    effective: row.effective?.toISOString() ?? null,
    expires: row.expires?.toISOString() ?? null,
    ends: row.ends?.toISOString() ?? null,
    created_at: row.created_at.toISOString(),
  }
}

const unexpiredAlerts = batchReads(async (locationIds, at) => {
  const rows = await db
    .select()
    .from(weatherAlerts)
    .where(
      and(
        inArray(weatherAlerts.location_id, locationIds),
        or(isNull(weatherAlerts.expires), gt(weatherAlerts.expires, new Date(at))),
      ),
    )
  const byLocation = new Map<string, WeatherAlert[]>()
  for (const row of rows) byLocation.set(row.location_id, [...(byLocation.get(row.location_id) ?? []), mapAlert(row)])
  return byLocation
})

/**
 * The stored alerts for a location that have not expired: `GET /alerts/:id`
 * and `GET /list`. **The caller has already checked the location is the
 * reader's** — `weather_alerts` has no `user_id` (architecture.md § Auth).
 *
 * A failed read throws. `[]` means "no active alerts", so it is never the
 * answer to a fault (defect class 2).
 */
export async function activeAlertsFor(locationId: string, now: Date = new Date()): Promise<WeatherAlert[]> {
  // Postgres returns a uuid in lower case and accepts either. An id typed in upper
  // case must find its rows, or a warning reads as none.
  return (await unexpiredAlerts(locationId.toLowerCase(), now.getTime())) ?? []
}

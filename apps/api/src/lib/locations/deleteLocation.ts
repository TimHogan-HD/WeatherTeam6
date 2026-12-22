import { and, eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  feedback,
  locations,
  tripDayRecords,
  tripRainRecords,
  tripDayOutcomes,
  tripLocations,
  wallWatches,
  walls,
  weatherAlerts,
} from '../../db/schema.js'

/**
 * Every table carrying a `location_id` FK whose rows go with the location.
 * `feedback` also carries one and is **not** here — it is detached below,
 * because a forecast check outlives the crag it was about. None of them declares
 * `onDelete: 'cascade'` — the schema uses the Postgres default (NO ACTION) — so
 * deleting a location with any dependent row raises a foreign-key violation,
 * which `sendServerError` would surface as a generic 500. Saved locations
 * reliably accumulate `weather_alerts` rows from the alerts cron, so this is the
 * common case, not the edge case.
 *
 * Deleting these explicitly rather than adding cascades to the schema keeps the
 * blast radius at this one flow: a schema-wide cascade would also silently
 * change what `DELETE /trips/:id` and any future delete do.
 */
export const DEPENDENT_TABLES = [
  tripLocations,
  tripDayRecords,
  tripRainRecords,
  tripDayOutcomes,
  weatherAlerts,
  walls,
  wallWatches,
] as const

/** Tables whose `location_id` is set null, not deleted, when the location goes. */
export const DETACHED_TABLES = [feedback] as const

/**
 * Delete a location and everything that references it, in one transaction.
 *
 * Returns false when the location does not exist or belongs to another user —
 * the caller maps both to 404, so a wrong-owner id is indistinguishable from a
 * missing one.
 *
 * Idempotent: a second call for the same id finds nothing and returns false
 * without touching anything. All its statements share one transaction, so a
 * mid-way failure leaves the location and its dependents fully intact rather
 * than a location whose history has been half-removed.
 */
export async function deleteLocationCascade(
  locationId: string,
  userId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    // Ownership is checked under a lock. Without it a dependent row added
    // between the deletes below and the last one (an alert check, the trip
    // recorder, another device) was a foreign-key 500. An insert already under
    // way now commits first and is cleared with the rest; a later one waits,
    // then finds no location.
    const owned = await tx
      .select({ id: locations.id })
      .from(locations)
      .where(and(eq(locations.id, locationId), eq(locations.user_id, userId)))
      .limit(1)
      .for('update')

    if (!owned[0]) return false

    // Stored weather runs are not here: they belong to a place that another
    // user's copy of this crag may still read, and the prune ages them out.
    for (const table of DEPENDENT_TABLES) {
      await tx.delete(table).where(eq(table.location_id, locationId))
    }

    // Feedback is detached, not deleted: a forecast check is evidence about the
    // place, and the row already carries the place's name and coordinates.
    // Not filtered by user: any row still referencing the location would make
    // the delete below a foreign-key violation.
    for (const table of DETACHED_TABLES) {
      await tx.update(table).set({ location_id: null }).where(eq(table.location_id, locationId))
    }

    const deleted = await tx
      .delete(locations)
      .where(and(eq(locations.id, locationId), eq(locations.user_id, userId)))
      .returning({ id: locations.id })

    return deleted.length > 0
  })
}

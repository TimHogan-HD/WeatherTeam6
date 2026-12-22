import { and, eq, notInArray } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { locations, weatherAlerts } from '../../db/schema.js'
import { describeError } from '../http.js'
import { logger } from '../logger.js'
import { fetchNwsAlerts, type NwsAlert } from '../weather/nwsAlerts.js'

export type AlertsCheckResult = {
  locations: number
  /** Locations NWS answered for and whose warnings are all stored: the ones stamped `alerts_checked_at`. */
  checked: number
  /** Location ids NWS gave no usable answer for. Their stored warnings stand and their stamp ages. */
  unavailable: string[]
  /** Location ids where storing the answer failed. */
  failed: string[]
}

/**
 * Fetch active NWS alerts for every saved location, upsert into weather_alerts,
 * and prune rows no longer in the active set. Same fetch/upsert/prune logic the
 * (removed) alertsPoller BullMQ job used to run on a schedule — now invoked
 * on demand by POST /api/cron/check-alerts instead.
 *
 * **This module collects alerts and no longer delivers any.**
 * `notifyPendingAlerts` was deleted with the Telegram bot in migration Phase 3
 * and alerts are parked, so `weather_alerts.notified_at` is dormant: nothing
 * writes it and nothing reads it. The column is kept on purpose — whatever
 * replaces the bot will want exactly that claim-before-send mechanism — but
 * until then it is null on every row and **must not be read as "not yet sent"**.
 *
 * What still depends on this running: `GET /api/v1/alerts`, the warnings every
 * crag screen and list card shows beside the score. No alert withholds a score
 * (owner, 2026-10-29). Each location's `alerts_checked_at` is stamped only when
 * NWS answered for it, so a screen can tell "no warnings" from "not checked".
 *
 * One location's failure is a line in the result, never a throw: until
 * 2026-12-22 an NWS that answered nobody was only logged, and the run read as
 * clean. Throws only when the locations cannot be read.
 */
export async function runAlertsCheck(): Promise<AlertsCheckResult> {
  logger.info('[checkAlerts] run started')

  const allLocations = await db
    .select({ id: locations.id, lat: locations.lat, lon: locations.lon })
    .from(locations)
  if (allLocations.length === 0) {
    logger.info('[checkAlerts] no locations to process')
    return { locations: 0, checked: 0, unavailable: [], failed: [] }
  }

  /**
   * Locations run in parallel, not sequentially (issue #27 part 3).
   *
   * Each iteration makes an NWS call through `fetchWithRetry`, which sleeps
   * 1s + 2s + 4s across its four attempts. Serially, an NWS outage cost ~7s per
   * location: about ten locations would exceed the function's `maxDuration: 60`
   * and the request would die partway through the list, so the locations after
   * the slow one kept whatever rows they had from the previous run — and the
   * failure got worse precisely as more locations were added. (It also killed
   * the delivery step that used to follow this one, which is how it was found.)
   *
   * `Promise.allSettled` so one location's failure cannot sink the others —
   * the same shape as `GET /trips/:tripId/forecast`, where this was fixed and
   * then not carried across.
   *
   * Safe to run concurrently: each location only ever touches its own rows
   * (`weather_alerts` is unique on `location_id, nws_alert_id`), so no two
   * iterations contend for the same row.
   */
  const settled = await Promise.allSettled(
    allLocations.map(async (loc): Promise<'checked' | 'unavailable' | 'failed'> => {
      const askedAt = new Date()
      const alerts = await fetchNwsAlerts(parseFloat(loc.lat), parseFloat(loc.lon))

      if (alerts === null) {
        logger.warn({ locationId: loc.id }, '[checkAlerts] NWS fetch unavailable, skipping location')
        return 'unavailable'
      }

      const errors = await storeAlerts(loc.id, alerts, askedAt)

      logger.info({ locationId: loc.id, alertCount: alerts.length }, '[checkAlerts] location processed')
      return errors.length === 0 ? 'checked' : 'failed'
    }),
  )

  const result: AlertsCheckResult = { locations: allLocations.length, checked: 0, unavailable: [], failed: [] }
  allLocations.forEach((loc, i) => {
    const entry = settled[i]
    if (entry?.status === 'fulfilled') {
      if (entry.value === 'checked') result.checked += 1
      else result[entry.value].push(loc.id)
      return
    }
    result.failed.push(loc.id)
    logger.error({ locationId: loc.id, err: describeError(entry?.reason) }, '[checkAlerts] location failed')
  })

  const summary = { ...result, unavailable: result.unavailable.length, failed: result.failed.length }
  if (result.checked < result.locations) logger.warn(summary, '[checkAlerts] run incomplete')
  else logger.info(summary, '[checkAlerts] run completed')
  return result
}

/**
 * Make one location's stored warnings match one NWS answer, in one transaction.
 * Returns the warnings that failed to store.
 *
 * **The answer to the later question wins, whichever arrives last.** Two runs
 * can overlap, and a slow answer from the older one used to erase a warning the
 * newer one had just stored, stamped as freshly checked. So `alerts_checked_at`
 * is when NWS was asked, not when the answer was written, and an answer older
 * than the stamp is dropped. The one gap: a newer answer that failed to store a
 * warning leaves no stamp, so an older one arriving after it is still taken.
 * Exported for `check:overlaps`.
 */
export async function storeAlerts(locationId: string, alerts: NwsAlert[], askedAt: Date): Promise<Error[]> {
  return db.transaction(async (tx) => {
    const errors: Error[] = []
    const [place] = await tx
      .select({ checkedAt: locations.alerts_checked_at })
      .from(locations)
      .where(eq(locations.id, locationId))
      .for('no key update')
    // Deleted since the run read its locations: nothing to store against.
    if (place === undefined) return errors
    if (place.checkedAt !== null && place.checkedAt > askedAt) {
      logger.info({ locationId }, '[checkAlerts] a later check already stored, dropping this one')
      return errors
    }

    // Upsert each active alert individually, tolerating insert-level errors so
    // the pruning DELETE always runs with the full NWS-returned active set.
    const activeIds = alerts.map((a) => a.nws_alert_id)
    for (const alert of alerts) {
      try {
        // A savepoint each: one that fails would otherwise abort the transaction,
        // and with it every other warning for the place.
        await tx.transaction((one) =>
          one
            .insert(weatherAlerts)
            .values({
              location_id: locationId,
              nws_alert_id: alert.nws_alert_id,
              event: alert.event,
              severity: alert.severity,
              certainty: alert.certainty,
              headline: alert.headline,
              description: alert.description,
              instruction: alert.instruction,
              effective: alert.effective ? new Date(alert.effective) : null,
              expires: alert.expires ? new Date(alert.expires) : null,
              ends: alert.ends ? new Date(alert.ends) : null,
            })
            .onConflictDoUpdate({
              target: [weatherAlerts.location_id, weatherAlerts.nws_alert_id],
              set: {
                event: alert.event,
                severity: alert.severity,
                certainty: alert.certainty,
                headline: alert.headline,
                description: alert.description,
                instruction: alert.instruction,
                effective: alert.effective ? new Date(alert.effective) : null,
                expires: alert.expires ? new Date(alert.expires) : null,
                ends: alert.ends ? new Date(alert.ends) : null,
              },
            })
        )
      } catch (insertErr) {
        const e = insertErr instanceof Error ? insertErr : new Error(String(insertErr))
        logger.warn(
          { locationId, nws_alert_id: alert.nws_alert_id, err: describeError(insertErr) },
          '[checkAlerts] alert upsert failed',
        )
        errors.push(e)
      }
    }

    // Prune rows no longer in the NWS active set, using the full set returned
    // by NWS (not just the successfully upserted subset) so we don't retain
    // alerts that NWS has since cancelled.
    if (activeIds.length > 0) {
      await tx
        .delete(weatherAlerts)
        .where(
          and(
            eq(weatherAlerts.location_id, locationId),
            notInArray(weatherAlerts.nws_alert_id, activeIds),
          ),
        )
    } else {
      await tx.delete(weatherAlerts).where(eq(weatherAlerts.location_id, locationId))
    }

    // Stamped only when every warning NWS gave is stored: a failed upsert
    // leaves the old stamp to age, never one that vouches for a missing row.
    if (errors.length === 0) {
      await tx.update(locations).set({ alerts_checked_at: askedAt }).where(eq(locations.id, locationId))
    }
    return errors
  })
}

import { secretsMatch } from '../lib/auth/token.js'
import { Router, type Request, type Response } from 'express'
import { sendServerError } from '../lib/http.js'
import { logger } from '../lib/logger.js'
import { runAlertsCheck, type AlertsCheckResult } from '../lib/alerts/checkAlerts.js'
import { startCollection, type CollectResult } from '../lib/runs/collectRuns.js'
import { afterResponse } from '../lib/afterResponse.js'
import { pruneWeatherRuns } from '../lib/runs/pruneRuns.js'
import { recordTripDays, type RecordTripsResult } from '../lib/trips/recordTripDays.js'
import { collectRadarRain, type RadarCollectResult } from '../lib/runs/radarRain.js'
import { collectSensors, type CollectSensorsResult } from '../lib/sensors/collectSensors.js'
import type { ApiResponse } from '@weatherteam6/types'

export const cronRouter = Router()

/**
 * How long a job that calls upstream waits before answering with what it has:
 * under cron-job.org's 30 s, with room for the request's own travel and a cold
 * start.
 */
export const REPLY_BY_MS = 25_000

// Constant time, because this header is the only guard on a public URL.
function isValidCronSecret(provided: string | undefined, expected: string): boolean {
  if (!provided) return false
  return secretsMatch(provided, expected)
}

/**
 * The shared gate on every `/api/cron/*` route: a configured `CRON_SECRET` and a
 * matching header, or nothing runs.
 *
 * Fail-closed like `requireApiAuth` — an unset secret is a 503, never an open
 * door on a public URL. Returns false having already answered, so the caller
 * only has to return.
 */
function cronGateFailed(req: Request, res: Response): boolean {
  const expected = process.env['CRON_SECRET']
  if (!expected) {
    res
      .status(503)
      .json({
        data: null,
        error: 'Cron endpoint unavailable: CRON_SECRET is not configured',
        status: 503,
      })
    return true
  }

  const rawHeader = req.headers['x-cron-secret']
  const provided = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader
  if (!isValidCronSecret(provided, expected)) {
    res.status(401).json({ data: null, error: 'Unauthorized', status: 401 })
    return true
  }
  return false
}

/**
 * Answer a job's request by `REPLY_BY_MS` whether or not the job has finished
 * (owner, 2026-11-30). cron-job.org abandons a call at 30 s and reports it
 * failed, while the function may run to 60 s and still do its work.
 *
 * - **Finished in time:** 200 with the counts and `complete: true`, or a 500
 *   carrying the same counts when the run saved nothing because something
 *   failed (audit decision 13, adopted 2026-12-22 on the owner's go-ahead: a
 *   day-long outage on 2026-09-13 answered 200 throughout). A partial run stays a 200 that names its failures, because
 *   the schedule should not read it as lost, and so does a run with nothing to do.
 * - **Still running:** 200 with `complete: false` and whatever `soFar` knows,
 *   never zero counts, which would read as "nothing to do". The job runs on
 *   through `afterResponse`, and **how it ended is then only in the log.**
 *
 * `savedNothing` returns the message for a run that failed whole, else null.
 */
async function answerInTime<T extends object>(
  res: Response,
  route: string,
  work: Promise<T>,
  savedNothing: (result: T) => string | null,
  soFar: () => object = () => ({}),
): Promise<void> {
  const label = `[cron] ${route}`
  const judged = work.then((result) => {
    const problem = savedNothing(result)
    if (problem !== null) logger.error({ problem }, `${label} saved nothing`)
    return { result, problem }
  })
  let timer: NodeJS.Timeout | undefined
  const deadline = new Promise<'deadline'>((resolve) => {
    timer = setTimeout(() => resolve('deadline'), REPLY_BY_MS)
  })
  try {
    const first = await Promise.race([judged, deadline])
    if (first === 'deadline') {
      afterResponse(judged, label)
      const response: ApiResponse<object> = { data: { ...soFar(), complete: false }, error: null, status: 200 }
      res.status(200).json(response)
      return
    }
    const status = first.problem === null ? 200 : 500
    const response: ApiResponse<object> = {
      data: { ...first.result, complete: true },
      error: first.problem,
      status,
    }
    res.status(status).json(response)
  } catch (err) {
    sendServerError(res, err, `POST /api/cron/${route}`)
  } finally {
    clearTimeout(timer)
  }
}

export function alertsSavedNothing(r: AlertsCheckResult): string | null {
  return r.locations > 0 && r.checked === 0 ? `No location's warnings could be checked (${r.locations} asked)` : null
}

/**
 * Confirming a stored copy is saved work: its `checked_at` stamp is what keeps
 * the copy served. So one failed fetch beside confirmed copies is a partial run.
 */
export function collectionSavedNothing(r: CollectResult): string | null {
  const failures = r.failed.length + r.deterministicFailed.length + r.ensembleFailed.length
  return r.runsStored === 0 && r.runsConfirmed === 0 && failures > 0 ? `No forecast was stored: every fetch failed at ${failures} point(s)` : null
}

export function recorderSavedNothing(r: RecordTripsResult): string | null {
  const rows = r.rowsWritten + r.trendRowsWritten + r.outcomeRowsWritten
  return rows === 0 && r.failed.length > 0 ? `No trip day was recorded: ${r.failed.length} location(s) failed` : null
}

export function radarSavedNothing(r: RadarCollectResult): string | null {
  if (r.hoursStored > 0) return null
  if (r.listingFailed) return 'No radar rain was stored: the file listing failed'
  const unread = r.hoursFailed.length + r.hoursRemaining
  return unread > 0 ? `No radar rain was stored: ${unread} published hour(s) unread` : null
}

/** An offline thermometer is a gap at the device, not a failure of the job. */
export function sensorsSavedNothing(r: CollectSensorsResult): string | null {
  return r.stored === 0 && r.failed.length > 0 ? `No reading was stored: ${r.failed.length} device(s) failed` : null
}

/**
 * Refresh `weather_alerts` from NWS for every saved location.
 *
 * **It collects; it does not deliver.** `notifyPendingAlerts` went with the bot
 * in migration Phase 3 and alerts are parked — there is no notification channel
 * in the product until one is chosen (owner, 2026-09-22;
 * `session-archive.md` § leave-telegram-v1.md). The data still matters: `GET /api/v1/alerts` reads it, and every
 * crag screen shows its warnings beside the score, which no alert withholds
 * (owner, 2026-10-29). **The schedule stays registered with cron-job.org** —
 * without it each location's `alerts_checked_at` ages and its screens say the
 * warnings were not checked.
 *
 * One slow NWS point holds the whole run: on 2026-12-15 cron-job.org abandoned
 * six of seven runs from 20:30 UTC at its 30 s, and the one whose logs survived
 * finished at 29.8 s with every location stamped. Hence `answerInTime`.
 */
cronRouter.post('/check-alerts', async (req: Request, res: Response) => {
  if (cronGateFailed(req, res)) return
  await answerInTime(res, 'check-alerts', runAlertsCheck(), alertsSavedNothing)
})

/**
 * Collect and persist one forecast run per saved location.
 *
 * Registered with the external scheduler (cron-job.org) — there is no queue in
 * this project and nothing runs on an in-process timer. Idempotent: a retried or
 * overlapping call upserts the same rows rather than duplicating them.
 *
 * Past the deadline the reply is the snapshot so far, with `pending` naming the
 * unfinished points: about one call in six went past 30 s on 2026-11-29/30 and
 * every one of them still stored its points.
 */
cronRouter.post('/collect-runs', async (req: Request, res: Response) => {
  if (cronGateFailed(req, res)) return
  const collection = startCollection()
  await answerInTime(
    res,
    'collect-runs',
    // The snapshot carries `pending` too, so a finished reply keeps its shape.
    collection.done.then(() => collection.snapshot()),
    collectionSavedNothing,
    collection.snapshot,
  )
})

/**
 * Record the forecast for every upcoming trip day into `trip_day_records`.
 * `failed` names the locations that wrote nothing. Schedule it after
 * `/collect-runs` so the scores read a fresh run.
 */
cronRouter.post('/record-trips', async (req: Request, res: Response) => {
  if (cronGateFailed(req, res)) return
  await answerInTime(res, 'record-trips', recordTripDays(), recorderSavedNothing)
})

/**
 * Drop runs past the retention window.
 *
 * Separate from the collection route so a prune failure cannot stop collection
 * and a collection timeout cannot stop the prune — the same reason the alerts
 * route catches its housekeeping separately. Database only, so it needs no
 * early answer, and a failed prune throws and answers 500.
 */
cronRouter.post('/prune-runs', async (req: Request, res: Response) => {
  if (cronGateFailed(req, res)) return

  try {
    const result = await pruneWeatherRuns()
    const response: ApiResponse<typeof result> = { data: result, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'POST /api/cron/prune-runs')
  }
})

/**
 * Store NOAA MRMS hourly radar rain at every saved US crag (`collectRadarRain`),
 * which the drying clock reads to overrule the models' rain (owner, 2026-11-02).
 *
 * Schedule it hourly: a Pass2 hour lands about an hour after it ends. The next
 * run retries whatever `hoursFailed` and `hoursRemaining` report.
 */
cronRouter.post('/collect-radar', async (req: Request, res: Response) => {
  if (cronGateFailed(req, res)) return
  await answerInTime(res, 'collect-radar', collectRadarRain(), radarSavedNothing)
})

/**
 * Store a reading from each of the owner's Govee thermometers (owner,
 * 2026-11-25; `collectSensors`). Schedule it every 30 minutes. Fail-closed like
 * the gate: no `GOVEE_API_KEY` is a 503, never a quiet `devices: 0`. An
 * unreadable device list is a 500.
 */
cronRouter.post('/collect-sensors', async (req: Request, res: Response) => {
  if (cronGateFailed(req, res)) return
  const key = process.env['GOVEE_API_KEY']
  if (!key) {
    res.status(503).json({ data: null, error: 'Sensor collection unavailable: GOVEE_API_KEY is not configured', status: 503 })
    return
  }
  await answerInTime(res, 'collect-sensors', collectSensors(key), sensorsSavedNothing)
})

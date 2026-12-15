import { secretsMatch } from '../lib/auth/token.js'
import { Router, type Request, type Response } from 'express'
import { describeError, sendServerError } from '../lib/http.js'
import { logger } from '../lib/logger.js'
import { runAlertsCheck } from '../lib/alerts/checkAlerts.js'
import { startCollection } from '../lib/runs/collectRuns.js'
import { afterResponse } from '../lib/afterResponse.js'

/**
 * How long `/collect-runs` and `/check-alerts` wait before answering with what
 * they have: under cron-job.org's 30 s, with room for the request's own travel
 * and a cold start.
 */
export const COLLECT_REPLY_BY_MS = 25_000
import { pruneWeatherRuns } from '../lib/runs/pruneRuns.js'
import { recordTripDays } from '../lib/trips/recordTripDays.js'
import { collectRadarRain } from '../lib/runs/radarRain.js'
import { collectSensors } from '../lib/sensors/collectSensors.js'
import type { ApiResponse } from '@weatherteam6/types'

export const cronRouter = Router()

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
 * Answers 200 with `refreshFailed` rather than a 500, because a run that failed
 * on one location out of five is a partial outcome the schedule should not
 * retry blindly — the same shape as `/collect-runs`.
 *
 * **It answers by `COLLECT_REPLY_BY_MS` whether or not it has finished**, as
 * `/collect-runs` does. One slow NWS point holds the whole run: on 2026-12-15
 * cron-job.org abandoned six of seven runs from 20:30 UTC at its 30 s, and the
 * one whose logs survived finished at 29.8 s with every location stamped. Past
 * the deadline the reply is `complete: false` with `refreshFailed: null` (not
 * yet known, never a `false` that reads as success), the run finishes through
 * `afterResponse`, and a failed location is logged as above.
 */
cronRouter.post('/check-alerts', async (req: Request, res: Response) => {
  if (cronGateFailed(req, res)) return

  try {
    // runAlertsCheck throws if ANY location errored, and the locations that did
    // succeed have already written their rows. Caught rather than propagated so
    // one bad location reports as a flag on a 200 instead of losing the run.
    const run: Promise<string | null> = runAlertsCheck().then(
      () => null,
      (err: unknown) => {
        const refreshError = describeError(err)
        logger.error({ err: refreshError }, '[cron] alerts refresh failed')
        return refreshError
      },
    )
    let timer: NodeJS.Timeout | undefined
    const deadline = new Promise<'deadline'>((resolve) => {
      timer = setTimeout(() => resolve('deadline'), COLLECT_REPLY_BY_MS)
    })
    const first = await Promise.race([run, deadline])
    clearTimeout(timer)

    let data: { complete: boolean; refreshFailed: boolean | null }
    if (first === 'deadline') {
      afterResponse(run, '[cron] check-alerts')
      data = { complete: false, refreshFailed: null }
    } else {
      data = { complete: true, refreshFailed: first !== null }
    }
    const response: ApiResponse<typeof data> = { data, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'POST /api/cron/check-alerts')
  }
})

/**
 * Collect and persist one forecast run per saved location.
 *
 * Registered with the external scheduler (cron-job.org) — there is no queue in
 * this project and nothing runs on an in-process timer. Idempotent: a retried or
 * overlapping call upserts the same rows rather than duplicating them.
 *
 * Answers 200 with the failure list even when some locations failed, because a
 * partial collection is a real outcome the schedule should not retry blindly.
 * `failed` naming the locations is what stops it reading as a clean run.
 *
 * It answers 200 even when every location failed and nothing was persisted, so
 * the scheduler records success. That hid a day-long outage on 2026-09-13.
 * Whether a run that persisted nothing should answer 5xx is undecided (owner);
 * do not change it without asking.
 *
 * **It answers by `COLLECT_REPLY_BY_MS` (25 s) whether or not it has finished**
 * (owner, 2026-11-30). cron-job.org abandons a call at 30 s and reports it
 * failed, while the function may run to 60 s: about one call in six went past
 * 30 s on 2026-11-29/30 and every one of them still stored its points. Past the
 * deadline the reply is the snapshot so far, `complete: false` with `pending`
 * naming the unfinished points, and the rest runs on through `afterResponse`,
 * whose closing log line is the record of how it ended. Cutting the
 * collection off at the deadline instead would have lost those points.
 */
cronRouter.post('/collect-runs', async (req: Request, res: Response) => {
  if (cronGateFailed(req, res)) return

  try {
    const collection = startCollection()
    let timer: NodeJS.Timeout | undefined
    const deadline = new Promise<'deadline'>((resolve) => {
      timer = setTimeout(() => resolve('deadline'), COLLECT_REPLY_BY_MS)
    })
    const first = await Promise.race([collection.done.then(() => 'done' as const), deadline])
    clearTimeout(timer)
    if (first === 'deadline') afterResponse(collection.done, '[cron] collect-runs')
    const data = collection.snapshot()
    const response: ApiResponse<typeof data> = { data, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'POST /api/cron/collect-runs')
  }
})

/**
 * Record the forecast for every upcoming trip day into `trip_day_records`.
 *
 * Answers 200 with `failed` naming the locations that wrote nothing, like
 * `/collect-runs`. Schedule it after `/collect-runs` so the scores read a fresh run.
 */
cronRouter.post('/record-trips', async (req: Request, res: Response) => {
  if (cronGateFailed(req, res)) return

  try {
    const result = await recordTripDays()
    const response: ApiResponse<typeof result> = { data: result, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'POST /api/cron/record-trips')
  }
})

/**
 * Drop runs past the retention window.
 *
 * Separate from the collection route so a prune failure cannot stop collection
 * and a collection timeout cannot stop the prune — the same reason the alerts
 * route catches its housekeeping separately.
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
 * Schedule it hourly, a quarter past: a Pass2 hour lands about an hour after it
 * ends. Answers 200 with `hoursFailed` and `listingFailed`, like `/collect-runs`,
 * because a partial collection is a real outcome and the next run retries it.
 */
cronRouter.post('/collect-radar', async (req: Request, res: Response) => {
  if (cronGateFailed(req, res)) return

  try {
    const result = await collectRadarRain()
    const response: ApiResponse<typeof result> = { data: result, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'POST /api/cron/collect-radar')
  }
})

/**
 * Store a reading from each of the owner's Govee thermometers (owner,
 * 2026-11-25; `collectSensors`). Schedule it every 30 minutes. Fail-closed like
 * the gate: no `GOVEE_API_KEY` is a 503, never a quiet `devices: 0`. An
 * unreadable device list is a 500; one device failing is `failed` in a 200.
 */
cronRouter.post('/collect-sensors', async (req: Request, res: Response) => {
  if (cronGateFailed(req, res)) return
  const key = process.env['GOVEE_API_KEY']
  if (!key) {
    res.status(503).json({ data: null, error: 'Sensor collection unavailable: GOVEE_API_KEY is not configured', status: 503 })
    return
  }

  try {
    const result = await collectSensors(key)
    const response: ApiResponse<typeof result> = { data: result, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'POST /api/cron/collect-sensors')
  }
})

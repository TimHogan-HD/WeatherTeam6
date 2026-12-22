import { Router, type Request, type Response } from 'express'
import { sendServerError } from '../lib/http.js'
import { ownedLocation } from '../lib/owned.js'
import { conditionsFor } from '../lib/runs/conditionsFor.js'
import { readerScoringFor } from '../lib/preferences/preferences.js'
import type { ApiResponse, Conditions } from '@weatherteam6/types'

export const conditionsRouter = Router()

/**
 * **Today's Crag A readings, and nothing else** — the list card and the crag
 * screen's Now block. The five-component score that used to be the body of this
 * response was retired in scoring Phase 5b (2026-10-01); the readings it carried
 * are now the whole of it, so there is no longer a "no row for today" that hides
 * a good reading.
 */
conditionsRouter.get('/conditions/:locationId', async (req: Request, res: Response) => {
  try {
    const location = await ownedLocation(req, res)
    if (location === null) return

    const conditions = await conditionsFor(location, () => readerScoringFor(req.userId))
    const response: ApiResponse<Conditions> = { data: conditions, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /conditions/:locationId')
  }
})

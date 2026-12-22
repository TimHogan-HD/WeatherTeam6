import { Router, type Request, type Response } from 'express'
import { sendServerError } from '../lib/http.js'
import { ownedLocation } from '../lib/owned.js'
import { windowedForecastFor } from '../lib/scoring/windowedForecast.js'
import type { ApiResponse, ForecastSnapshot } from '@weatherteam6/types'

export const forecastRouter = Router()

/**
 * The daily weather, labelled by forecast window. **No score**: a day's score
 * is Crag A's and rides on `/hourly`'s readings (scoring Phase 5b).
 */
forecastRouter.get('/forecast/:locationId', async (req: Request, res: Response) => {
  try {
    const location = await ownedLocation(req, res)
    if (location === null) return

    const response: ApiResponse<ForecastSnapshot[]> = {
      data: await windowedForecastFor(location),
      error: null,
      status: 200,
    }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /forecast/:locationId')
  }
})

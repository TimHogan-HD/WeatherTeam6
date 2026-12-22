import { Router, type Request, type Response } from 'express'
import { activeAlertsFor } from '../lib/alerts/activeAlerts.js'
import { sendServerError } from '../lib/http.js'
import { ownedLocation } from '../lib/owned.js'
import type { ApiResponse, WeatherAlert } from '@weatherteam6/types'

export const alertsRouter = Router()

alertsRouter.get('/alerts/:locationId', async (req: Request, res: Response) => {
  try {
    const location = await ownedLocation(req, res)
    if (location === null) return

    const response: ApiResponse<WeatherAlert[]> = {
      data: await activeAlertsFor(location.id),
      error: null,
      status: 200,
    }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /alerts/:locationId')
  }
})

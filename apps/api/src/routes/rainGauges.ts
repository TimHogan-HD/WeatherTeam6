import { Router, type Request, type Response } from 'express'
import { sendServerError } from '../lib/http.js'
import { ownedLocation } from '../lib/owned.js'
import { rainGaugeReadings } from '../lib/weather/rainGauges.js'
import { parseNumericRequired, type ApiResponse, type RainGaugeReadings } from '@weatherteam6/types'

export const rainGaugesRouter = Router()

/**
 * The airport and volunteer rain gauges near a saved location, over its last
 * six complete days (#479): observed rain beside the models' on the Precip
 * tab. A place with no gauge in reach answers `airport: null` and no
 * volunteer stations without calling IEM. A failed IEM read is a 200 that
 * says which gauge did not answer, never a dry week.
 */
rainGaugesRouter.get('/rain-gauges/:locationId', async (req: Request, res: Response) => {
  try {
    const row = await ownedLocation(req, res)
    if (row === null) return

    // `lat`/`lon` are numeric columns and arrive from the driver as strings.
    const data = await rainGaugeReadings(
      parseNumericRequired(row.lat),
      parseNumericRequired(row.lon),
      new Date(),
      row.known_crag,
    )
    const response: ApiResponse<RainGaugeReadings> = { data, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /rain-gauges/:locationId')
  }
})

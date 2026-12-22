import { Router, type Request, type Response } from 'express'
import { sendServerError } from '../lib/http.js'
import { ownedLocation } from '../lib/owned.js'
import { fetchRiverPoints } from '../lib/weather/usgsRiver.js'
import { riverGaugesFor, type ApiResponse, type RiverGaugeReading } from '@weatherteam6/types'

export const riverGaugesRouter = Router()

/**
 * The river gauges a crag's climbing depends on (`RIVER_GAUGES`), each with its
 * last day of gage height. `[]` for a crag with no gauge; a gauge USGS did not
 * answer for comes back with no points, so the card can show the gap.
 */
riverGaugesRouter.get('/river-gauges/:locationId', async (req: Request, res: Response) => {
  try {
    const row = await ownedLocation(req, res)
    if (row === null) return

    const gauges = riverGaugesFor(row.known_crag)
    const now = Date.now()
    const data: RiverGaugeReading[] = await Promise.all(
      gauges.map(async (g) => ({ ...g, points: await fetchRiverPoints(g.site, now) })),
    )
    const response: ApiResponse<RiverGaugeReading[]> = { data, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /river-gauges/:locationId')
  }
})

import { Router, type Request, type Response } from 'express'
import { sendServerError } from '../lib/http.js'
import { ownedLocation } from '../lib/owned.js'
import { servedSoilStation, soilReading } from '../lib/weather/soilReading.js'
import { soilStationFor, type ApiResponse, type SoilReading } from '@weatherteam6/types'

export const soilRouter = Router()

/**
 * The soil station's reading near a crag in `SOIL_STATIONS` (#589), for the
 * Gauges card's Ground tab. `data: null` for a crag without one, with no
 * upstream call; a Wisconet station needs `?basis=recent` (`servedSoilStation`). A failed read is a 200 with `answered: false`, never dry ground.
 */
soilRouter.get('/soil/:locationId', async (req: Request, res: Response) => {
  try {
    const row = await ownedLocation(req, res)
    if (row === null) return

    const station = servedSoilStation(soilStationFor(row.known_crag), req.query['basis'])
    const data = station === null ? null : await soilReading(station, Date.now())
    const response: ApiResponse<SoilReading | null> = { data, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /soil/:locationId')
  }
})

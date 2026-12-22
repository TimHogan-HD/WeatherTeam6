import { Router, type Request, type Response } from 'express'
import { and, eq, asc, gte, inArray, lte } from 'drizzle-orm'
import { db } from '../db/index.js'
import {
  feedback,
  trips,
  tripLocations,
  tripRainRecords,
  tripDayRecords,
  tripDayOutcomes,
  tripDayGauges,
  tripDayVolunteerGauges,
  locations,
} from '../db/schema.js'
import { MAX_NAME_LENGTH, describeError, isIsoDate, isUuid, sendServerError, routeParam } from '../lib/http.js'
import { logger } from '../lib/logger.js'
import { fetchOutlook, type Outlook } from '../lib/weather/ensembleOutlook.js'
import { summarizeTripOutlook } from '../lib/trips/tripOutlook.js'
import {
  localDateAt,
  tripDateList,
  tripDayLookBacks,
  trendPointSpans,
  tripDayTrends,
  withCheckIns,
  withGaugeDays,
  withVolunteerGauges,
  type GaugeDayRow,
  type VolunteerReportRow,
} from '../lib/trips/tripSummary.js'
import { nearestGauge } from '../lib/weather/asosGauge.js'
import { nearestVolunteerGauges, shiftDate } from '../lib/weather/cocorahsGauge.js'
import { MAX_TRIP_LOCATIONS, parseTripPatch, updateTrip } from '../lib/trips/updateTrip.js'
import { climbHourColumns, isTripClimbHours, tripClimbHours } from '../lib/trips/tripClimbHours.js'
import { TRIP_TOO_LONG, parseNumeric, parseNumericRequired, tripTooLong } from '@weatherteam6/types'
import type { ApiResponse, Trip, TripLocation, CreateTripInput, TripOutlook, TripSummary, TripTrend } from '@weatherteam6/types'

export const tripsRouter = Router()

type TripRow = typeof trips.$inferSelect
type TripLocationRow = typeof tripLocations.$inferSelect

function mapTripLocation(row: TripLocationRow): TripLocation {
  return {
    id: row.id,
    tripId: row.trip_id,
    locationId: row.location_id,
    createdAt: row.created_at.toISOString(),
  }
}

function mapTrip(row: TripRow, locs?: TripLocation[]): Trip {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    startDate: row.start_date,
    endDate: row.end_date,
    notes: row.notes,
    climbHours: tripClimbHours(row),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at ? row.updated_at.toISOString() : null,
    ...(locs !== undefined ? { locations: locs } : {}),
  }
}

tripsRouter.get('/trips', async (req: Request, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(trips)
      .where(eq(trips.user_id, req.userId))
      .orderBy(asc(trips.start_date))

    const tripIds = rows.map(r => r.id)
    let locRows: TripLocationRow[] = []
    if (tripIds.length > 0) {
      locRows = await db
        .select()
        .from(tripLocations)
        .where(inArray(tripLocations.trip_id, tripIds))
    }

    const locsByTrip = new Map<string, TripLocation[]>()
    for (const loc of locRows) {
      const mapped = mapTripLocation(loc)
      const existing = locsByTrip.get(loc.trip_id) ?? []
      existing.push(mapped)
      locsByTrip.set(loc.trip_id, existing)
    }

    const data = rows.map(r => mapTrip(r, locsByTrip.get(r.id) ?? []))
    const response: ApiResponse<Trip[]> = { data, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /trips')
  }
})

tripsRouter.post('/trips', async (req: Request, res: Response) => {
  const body = req.body as Partial<CreateTripInput>
  const { name, startDate, endDate, cragIds } = body
  const climbHours = body.climbHours === undefined ? null : body.climbHours

  if (
    !isTripClimbHours(climbHours) ||
    typeof name !== 'string' ||
    name.trim() === '' ||
    name.trim().length > MAX_NAME_LENGTH ||
    !isIsoDate(startDate) ||
    !isIsoDate(endDate) ||
    endDate < startDate ||
    !Array.isArray(cragIds) ||
    cragIds.length === 0 ||
    cragIds.length > MAX_TRIP_LOCATIONS ||
    !cragIds.every(id => typeof id === 'string' && isUuid(id))
  ) {
    const response: ApiResponse<null> = { data: null, error: 'Invalid trip data', status: 400 }
    res.status(400).json(response)
    return
  }

  if (tripTooLong({ startDate, endDate })) {
    const response: ApiResponse<null> = { data: null, error: TRIP_TOO_LONG, status: 400 }
    res.status(400).json(response)
    return
  }

  // Despite the name these are location ids, and every one must be the
  // caller's own. Without this check a trip could hold another user's
  // location, and GET /trips/:tripId/forecast would then compute and return
  // that location's forecast — a cross-user read by id.
  const locationIds = [...new Set(cragIds)]

  try {
    const result = await db.transaction(async tx => {
      const owned = await tx
        .select({ id: locations.id })
        .from(locations)
        .where(and(inArray(locations.id, locationIds), eq(locations.user_id, req.userId)))
        // Held to the commit, so a crag deleted meanwhile is a 404 here, not a
        // foreign-key 500 on the insert below. In id order, as `updateTrip` does.
        .orderBy(asc(locations.id))
        .for('key share')
      if (owned.length !== locationIds.length) return null

      const tripRows = await tx
        .insert(trips)
        .values({
          user_id: req.userId,
          name: name.trim(),
          start_date: startDate,
          end_date: endDate,
          ...climbHourColumns(climbHours),
        })
        .returning()

      const tripRow = tripRows[0]
      if (!tripRow) throw new Error('Trip insert returned no row')

      const locInserts = locationIds.map(locationId => ({
        trip_id: tripRow.id,
        location_id: locationId,
      }))
      const locRows = await tx.insert(tripLocations).values(locInserts).returning()

      return { tripRow, locRows }
    })

    if (result === null) {
      // 404, not 403: whether someone else's location id exists is not disclosed.
      const response: ApiResponse<null> = { data: null, error: 'Location not found', status: 404 }
      res.status(404).json(response)
      return
    }

    const locs = result.locRows.map(mapTripLocation)
    const trip = mapTrip(result.tripRow, locs)
    const response: ApiResponse<Trip> = { data: trip, error: null, status: 201 }
    res.status(201).json(response)
  } catch (err) {
    sendServerError(res, err, 'POST /trips')
  }
})

tripsRouter.get('/trips/:tripId', async (req: Request, res: Response) => {
  const tripId = routeParam(req, 'tripId')
  if (!tripId || !isUuid(tripId)) {
    const response: ApiResponse<null> = { data: null, error: 'Trip not found', status: 404 }
    res.status(404).json(response)
    return
  }

  try {
    const rows = await db
      .select()
      .from(trips)
      .where(and(eq(trips.id, tripId), eq(trips.user_id, req.userId)))

    const tripRow = rows[0]
    if (!tripRow) {
      const response: ApiResponse<null> = { data: null, error: 'Trip not found', status: 404 }
      res.status(404).json(response)
      return
    }

    const locRows = await db
      .select()
      .from(tripLocations)
      .where(eq(tripLocations.trip_id, tripId))

    const locs = locRows.map(mapTripLocation)
    const response: ApiResponse<Trip> = { data: mapTrip(tripRow, locs), error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /trips/:tripId')
  }
})

tripsRouter.patch('/trips/:tripId', async (req: Request, res: Response) => {
  const tripId = routeParam(req, 'tripId')
  if (!tripId || !isUuid(tripId)) {
    const response: ApiResponse<null> = { data: null, error: 'Trip not found', status: 404 }
    res.status(404).json(response)
    return
  }
  const patch = parseTripPatch(req.body)
  if (patch === null) {
    const response: ApiResponse<null> = { data: null, error: 'Invalid trip data', status: 400 }
    res.status(400).json(response)
    return
  }

  try {
    const result = await updateTrip(req.userId, tripId, patch)
    if (result.status === 'updated') {
      const response: ApiResponse<Trip> = {
        data: mapTrip(result.trip, result.locations.map(mapTripLocation)),
        error: null,
        status: 200,
      }
      res.status(200).json(response)
      return
    }
    // 404, not 403, for both: whether someone else's trip or location exists is not disclosed.
    const [status, error] =
      result.status === 'bad_dates'
        ? [400, 'The trip ends before it starts']
        : result.status === 'too_long'
        ? [400, TRIP_TOO_LONG]
        : result.status === 'location_not_found'
          ? [404, 'Location not found']
          : [404, 'Trip not found']
    const response: ApiResponse<null> = { data: null, error, status }
    res.status(status).json(response)
  } catch (err) {
    sendServerError(res, err, 'PATCH /trips/:tripId')
  }
})

tripsRouter.delete('/trips/:tripId', async (req: Request, res: Response) => {
  const tripId = routeParam(req, 'tripId')
  if (!tripId || !isUuid(tripId)) {
    const response: ApiResponse<null> = { data: null, error: 'Trip not found', status: 404 }
    res.status(404).json(response)
    return
  }

  try {
    // `trip_locations.trip_id` references `trips` and no FK in the schema
    // declares `onDelete`, so deleting the trip row directly raised a
    // foreign-key violation for any trip that had locations — i.e. every trip,
    // since POST /trips requires at least one. It surfaced as a generic 500.
    //
    // Same shape as `deleteLocationCascade`: clear dependents first, in one
    // transaction, so a mid-way failure leaves the trip whole rather than
    // stripped of its locations.
    const rows = await db.transaction(async (tx) => {
      const owned = await tx
        .select({ id: trips.id })
        .from(trips)
        .where(and(eq(trips.id, tripId), eq(trips.user_id, req.userId)))
        .limit(1)
        // Locked first: a row the recorder or another edit is adding to the
        // trip then lands before the deletes, which clear it, or finds no trip.
        .for('update')

      if (!owned[0]) return []

      await tx.delete(tripLocations).where(eq(tripLocations.trip_id, tripId))
      await tx.delete(tripRainRecords).where(eq(tripRainRecords.trip_id, tripId))

      return tx
        .delete(trips)
        .where(and(eq(trips.id, tripId), eq(trips.user_id, req.userId)))
        .returning()
    })

    if (rows.length === 0) {
      const response: ApiResponse<null> = { data: null, error: 'Trip not found', status: 404 }
      res.status(404).json(response)
      return
    }

    const response: ApiResponse<null> = { data: null, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'DELETE /trips/:tripId')
  }
})

tripsRouter.get('/trips/:tripId/forecast', async (req: Request, res: Response) => {
  const tripId = routeParam(req, 'tripId')
  if (!tripId || !isUuid(tripId)) {
    const response: ApiResponse<null> = { data: null, error: 'Trip not found', status: 404 }
    res.status(404).json(response)
    return
  }

  try {
    // Verify trip belongs to the requesting user
    const tripRows = await db
      .select({ id: trips.id, start_date: trips.start_date, end_date: trips.end_date })
      .from(trips)
      .where(and(eq(trips.id, tripId), eq(trips.user_id, req.userId)))

    const tripRow = tripRows[0]
    if (!tripRow) {
      const response: ApiResponse<null> = { data: null, error: 'Trip not found', status: 404 }
      res.status(404).json(response)
      return
    }

    const locRows = await db
      .select()
      .from(tripLocations)
      .where(eq(tripLocations.trip_id, tripId))

    const locationIds = locRows.map(r => r.location_id)

    const locationRows = locationIds.length > 0
      ? await db
          .select({
            id: locations.id,
            lat: locations.lat,
            lon: locations.lon,
            elevation_m: locations.elevation_m,
          })
          .from(locations)
          // Scoped to the caller as well as to the trip: a trip_locations row
          // written before POST /trips checked ownership must not become a
          // way to read another user's location.
          .where(and(inArray(locations.id, locationIds), eq(locations.user_id, req.userId)))
      : []

    // In parallel, each settled on its own: one location's failed fetch must not
    // sink the trip, and serialised retries across locations would outrun maxDuration.
    const now = new Date()
    const results = await Promise.allSettled(
      locationRows.map((location) =>
        fetchOutlook(
          {
            lat: parseNumericRequired(location.lat),
            lon: parseNumericRequired(location.lon),
            elevation_m: parseNumeric(location.elevation_m),
          },
          now,
        ),
      ),
    )

    const outlookById = new Map<string, Outlook>()
    for (const [i, result] of results.entries()) {
      const id = locationRows[i]?.id
      if (id === undefined) continue
      if (result.status === 'fulfilled') {
        outlookById.set(id, result.value)
      } else {
        logger.warn(
          { locationId: id, err: describeError(result.reason) },
          'GET /trips/:tripId/forecast: outlook failed for location',
        )
      }
    }

    const data: TripOutlook[] = locationIds.map((locationId) =>
      summarizeTripOutlook(
        locationId,
        outlookById.get(locationId) ?? null,
        tripRow.start_date,
        tripRow.end_date,
      ),
    )

    const response: ApiResponse<TripOutlook[]> = { data, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /trips/:tripId/forecast')
  }
})

tripsRouter.get('/trips/:tripId/trend', async (req: Request, res: Response) => {
  const tripId = routeParam(req, 'tripId')
  if (!tripId || !isUuid(tripId)) {
    const response: ApiResponse<null> = { data: null, error: 'Trip not found', status: 404 }
    res.status(404).json(response)
    return
  }

  try {
    const tripRows = await db
      .select({ start_date: trips.start_date, end_date: trips.end_date })
      .from(trips)
      .where(and(eq(trips.id, tripId), eq(trips.user_id, req.userId)))
    const tripRow = tripRows[0]
    if (!tripRow) {
      const response: ApiResponse<null> = { data: null, error: 'Trip not found', status: 404 }
      res.status(404).json(response)
      return
    }

    // The trip's locations that are still the caller's own, as the forecast route reads them.
    const owned = await db
      .select({ id: tripLocations.location_id })
      .from(tripLocations)
      .innerJoin(locations, eq(locations.id, tripLocations.location_id))
      .where(and(eq(tripLocations.trip_id, tripId), eq(locations.user_id, req.userId)))
    const locationIds = owned.map((r) => r.id)

    const [points, dayRecords] =
      locationIds.length === 0
        ? [[], []]
        : await Promise.all([
            db
              .select()
              .from(tripRainRecords)
              .where(and(eq(tripRainRecords.trip_id, tripId), inArray(tripRainRecords.location_id, locationIds)))
              .orderBy(asc(tripRainRecords.recorded_at)),
            db
              .select({
                location_id: tripDayRecords.location_id,
                local_date: tripDayRecords.local_date,
                recorded_at: tripDayRecords.recorded_at,
                precip_mm_mean: tripDayRecords.precip_mm_mean,
                temp_c_max: tripDayRecords.temp_c_max,
              })
              .from(tripDayRecords)
              .where(
                and(
                  inArray(tripDayRecords.location_id, locationIds),
                  gte(tripDayRecords.local_date, tripRow.start_date),
                  lte(tripDayRecords.local_date, tripRow.end_date),
                ),
              ),
          ])

    const dates = tripDateList(tripRow.start_date, tripRow.end_date)

    const data: TripTrend[] = locationIds.map((locationId) => {
      const records = dayRecords.filter((r) => r.location_id === locationId)
      return {
        locationId,
        points: points
          .filter((p) => p.location_id === locationId)
          .map((p) => ({
            recorded_at: p.recorded_at.toISOString(),
            mean_mm: p.mean_mm,
            p10_mm: p.p10_mm,
            p90_mm: p.p90_mm,
            days_covered: p.days_covered,
            trip_days: p.trip_days,
            high_c_max: p.high_c_max,
            ...trendPointSpans(p, records),
          })),
        days: tripDayTrends({ dates, records }),
      }
    })

    const response: ApiResponse<TripTrend[]> = { data, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /trips/:tripId/trend')
  }
})

tripsRouter.get('/trips/:tripId/summary', async (req: Request, res: Response) => {
  const tripId = routeParam(req, 'tripId')
  if (!tripId || !isUuid(tripId)) {
    const response: ApiResponse<null> = { data: null, error: 'Trip not found', status: 404 }
    res.status(404).json(response)
    return
  }

  try {
    const tripRows = await db
      .select({ start_date: trips.start_date, end_date: trips.end_date })
      .from(trips)
      .where(and(eq(trips.id, tripId), eq(trips.user_id, req.userId)))
    const tripRow = tripRows[0]
    if (!tripRow) {
      const response: ApiResponse<null> = { data: null, error: 'Trip not found', status: 404 }
      res.status(404).json(response)
      return
    }

    // The trip's locations that are still the caller's own, as the forecast route reads them.
    const owned = await db
      .select({ id: tripLocations.location_id, lat: locations.lat, lon: locations.lon })
      .from(tripLocations)
      .innerJoin(locations, eq(locations.id, tripLocations.location_id))
      .where(and(eq(tripLocations.trip_id, tripId), eq(locations.user_id, req.userId)))
    const locationIds = owned.map((r) => r.id)
    const inTrip = (table: typeof tripDayRecords | typeof tripDayOutcomes) =>
      and(
        inArray(table.location_id, locationIds),
        gte(table.local_date, tripRow.start_date),
        lte(table.local_date, tripRow.end_date),
      )

    const [records, outcomes] =
      locationIds.length === 0
        ? [[], []]
        : await Promise.all([
            db
              .select({
                location_id: tripDayRecords.location_id,
                local_date: tripDayRecords.local_date,
                recorded_at: tripDayRecords.recorded_at,
                lead_days: tripDayRecords.lead_days,
                score: tripDayRecords.score,
                dryness: tripDayRecords.dryness,
                precip_mm_mean: tripDayRecords.precip_mm_mean,
                members_wet: tripDayRecords.members_wet,
                member_count: tripDayRecords.member_count,
              })
              .from(tripDayRecords)
              .where(inTrip(tripDayRecords)),
            db.select().from(tripDayOutcomes).where(inTrip(tripDayOutcomes)),
          ])

    const dates = tripDateList(tripRow.start_date, tripRow.end_date)
    const gauges = new Map(
      owned.map((r) => [r.id, nearestGauge(parseNumericRequired(r.lat), parseNumericRequired(r.lon))] as const),
    )
    const gaugeRows = await readGaugeDays(
      [...new Set([...gauges.values()].flatMap((g) => (g === null ? [] : [g.station])))],
      tripRow.start_date,
      tripRow.end_date,
    )
    const volunteers = new Map(
      owned.map((r) => [r.id, nearestVolunteerGauges(parseNumericRequired(r.lat), parseNumericRequired(r.lon))] as const),
    )
    const volunteerRows = await readVolunteerReports(
      [...new Set([...volunteers.values()].flatMap((g) => g.map((v) => v.station)))],
      tripRow.start_date,
      shiftDate(tripRow.end_date, 1),
    )
    // The caller's own forecast checks at these crags, resolved or not, a day
    // either side of the trip so any zone's local day is inside the window.
    const checks =
      locationIds.length === 0
        ? []
        : await db
            .select({ location_id: feedback.location_id, observed_at: feedback.observed_at })
            .from(feedback)
            .where(
              and(
                eq(feedback.user_id, req.userId),
                eq(feedback.kind, 'forecast'),
                inArray(feedback.location_id, locationIds),
                gte(feedback.observed_at, new Date(Date.parse(tripRow.start_date) - 86_400_000)),
                lte(feedback.observed_at, new Date(Date.parse(tripRow.end_date) + 2 * 86_400_000)),
              ),
            )
    const lonOf = new Map(owned.map((r) => [r.id, parseNumericRequired(r.lon)]))
    const checkedOn = (locationId: string): Set<string> =>
      new Set(
        checks.flatMap((c) =>
          c.location_id !== locationId || c.observed_at === null
            ? []
            : [localDateAt(c.observed_at, gauges.get(locationId)?.tz ?? null, lonOf.get(locationId) ?? 0)],
        ),
      )

    const data: TripSummary[] = locationIds.map((locationId) => ({
      locationId,
      days: withCheckIns(
        withVolunteerGauges(
          withGaugeDays(
            tripDayLookBacks({
              dates,
              records: records.filter((r) => r.location_id === locationId),
              outcomes: outcomes.filter((o) => o.location_id === locationId),
            }),
            gauges.get(locationId) ?? null,
            gaugeRows,
          ),
          volunteers.get(locationId) ?? [],
          volunteerRows,
        ),
        checkedOn(locationId),
      ),
    }))

    const response: ApiResponse<TripSummary[]> = { data, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /trips/:tripId/summary')
  }
})

/**
 * The gauge days for a trip's dates at the stations its crags read from. Its
 * own query, and a failure reads as no gauge (logged), so the look back never
 * fails for want of an observation it can do without.
 */
async function readGaugeDays(stations: string[], start: string, end: string): Promise<GaugeDayRow[]> {
  if (stations.length === 0) return []
  try {
    return await db
      .select({
        station: tripDayGauges.station,
        local_date: tripDayGauges.local_date,
        rain_mm: tripDayGauges.rain_mm,
        hours_reported: tripDayGauges.hours_reported,
        hours_expected: tripDayGauges.hours_expected,
      })
      .from(tripDayGauges)
      .where(
        and(
          inArray(tripDayGauges.station, stations),
          gte(tripDayGauges.local_date, start),
          lte(tripDayGauges.local_date, end),
        ),
      )
  } catch (err) {
    logger.warn({ err: describeError(err) }, '[trips] gauge read failed')
    return []
  }
}

/**
 * The volunteer reports that could stand for a trip's dates: read from the
 * first day to the day after the last, since a morning reading stands for the
 * day before it. A failure reads as no volunteer gauge (logged), as above.
 */
async function readVolunteerReports(stations: string[], from: string, to: string): Promise<VolunteerReportRow[]> {
  if (stations.length === 0) return []
  try {
    return await db
      .select({
        station: tripDayVolunteerGauges.station,
        station_name: tripDayVolunteerGauges.station_name,
        report_date: tripDayVolunteerGauges.report_date,
        obs_hour: tripDayVolunteerGauges.obs_hour,
        rain_mm: tripDayVolunteerGauges.rain_mm,
      })
      .from(tripDayVolunteerGauges)
      .where(
        and(
          inArray(tripDayVolunteerGauges.station, stations),
          gte(tripDayVolunteerGauges.report_date, from),
          lte(tripDayVolunteerGauges.report_date, to),
        ),
      )
  } catch (err) {
    logger.warn({ err: describeError(err) }, '[trips] volunteer gauge read failed')
    return []
  }
}

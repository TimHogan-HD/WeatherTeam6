import type { Request, Response } from 'express'
import { and, eq } from 'drizzle-orm'
import type { ApiResponse } from '@weatherteam6/types'
import { db } from '../db/index.js'
import { locations, trips } from '../db/schema.js'
import { isUuid, routeParam } from './http.js'

type LocationRow = typeof locations.$inferSelect
type TripRow = typeof trips.$inferSelect

/** The user's own location, or null: another account's id answers exactly as a missing or malformed one. */
export async function findOwnedLocation(userId: string, id: string | undefined): Promise<LocationRow | null> {
  if (id === undefined || !isUuid(id)) return null
  const rows = await db
    .select()
    .from(locations)
    .where(and(eq(locations.id, id), eq(locations.user_id, userId)))
    .limit(1)
  return rows[0] ?? null
}

export function sendNotFound(res: Response, what: 'Location' | 'Trip'): void {
  const response: ApiResponse<null> = { data: null, error: `${what} not found`, status: 404 }
  res.status(404).json(response)
}

/**
 * **The ownership check for a route that names a location in its path.** The
 * caller's own row, or null with the 404 already sent, so the route returns at
 * once. A 404 and never a 403: whether someone else's id exists is not
 * disclosed (`architecture.md` § Auth Pattern; `check:auth` covers it).
 *
 * Call it inside the route's `try`: a database failure rejects.
 */
export async function ownedLocation(req: Request, res: Response, param = 'locationId'): Promise<LocationRow | null> {
  const row = await findOwnedLocation(req.userId, routeParam(req, param))
  if (row === null) sendNotFound(res, 'Location')
  return row
}

/** `ownedLocation` for a route that names a trip as `:tripId`. */
export async function ownedTrip(req: Request, res: Response): Promise<TripRow | null> {
  const id = routeParam(req, 'tripId')
  const rows =
    id === undefined || !isUuid(id)
      ? []
      : await db
          .select()
          .from(trips)
          .where(and(eq(trips.id, id), eq(trips.user_id, req.userId)))
          .limit(1)
  const row = rows[0] ?? null
  if (row === null) sendNotFound(res, 'Trip')
  return row
}

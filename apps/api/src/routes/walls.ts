import { Router, type Request, type Response } from 'express'
import { and, eq } from 'drizzle-orm'
import { db } from '../db/index.js'
import { locations, wallWatches, walls } from '../db/schema.js'
import { MAX_NAME_LENGTH, isUuid, sendServerError, routeParam } from '../lib/http.js'
import { isWallKey, wallKeyOf, type ApiResponse, type Wall, type CreateWallInput, type WallKey } from '@weatherteam6/types'

export const wallsRouter = Router()

/**
 * Both columns are integers, so a decimal reached Postgres as a 500, and any
 * integer at all was stored. The aspect is a compass bearing. The angle is
 * degrees past vertical: negative for a slab, 90 for a roof
 * (`climbing-terminology-research.md` §4.3).
 */
function isIntegerBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

type WallRow = typeof walls.$inferSelect

function mapWall(row: WallRow): Wall {
  return {
    id: row.id,
    locationId: row.location_id,
    name: row.name,
    aspectDeg: row.aspect_deg,
    aspectSource: row.aspect_source as 'terrain' | 'manual',
    angleDeg: row.angle_deg,
    angleBand: row.angle_band as 'slab' | 'vertical' | 'steep' | 'roof',
    routeCount: row.route_count,
    createdAt: row.created_at.toISOString(),
  }
}

wallsRouter.get('/walls/:locationId', async (req: Request, res: Response) => {
  const locationId = routeParam(req, 'locationId')
  if (!locationId || !isUuid(locationId)) {
    const response: ApiResponse<null> = { data: null, error: 'Location not found', status: 404 }
    res.status(404).json(response)
    return
  }

  try {
    // Another account's location, or none, is a 404: an empty list would read as "no walls".
    if (!(await ownsLocation(req.userId, locationId))) {
      const response: ApiResponse<null> = { data: null, error: 'Location not found', status: 404 }
      res.status(404).json(response)
      return
    }
    const rows = await db
      .select()
      .from(walls)
      .where(and(eq(walls.location_id, locationId), eq(walls.user_id, req.userId)))
    const response: ApiResponse<Wall[]> = { data: rows.map(mapWall), error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /walls/:locationId')
  }
})

wallsRouter.post('/walls', async (req: Request, res: Response) => {
  const body = req.body as Partial<CreateWallInput>
  const { locationId, name, aspectDeg, aspectSource, angleDeg, angleBand, routeCount } = body

  if (
    !locationId || !isUuid(locationId) ||
    typeof name !== 'string' || name.trim() === '' || name.trim().length > MAX_NAME_LENGTH ||
    !isIntegerBetween(aspectDeg, 0, 359) ||
    (aspectSource !== 'terrain' && aspectSource !== 'manual') ||
    !isIntegerBetween(angleDeg, -90, 90) ||
    !['slab', 'vertical', 'steep', 'roof'].includes(angleBand as string) ||
    (routeCount !== undefined && routeCount !== null &&
      (typeof routeCount !== 'number' || !Number.isInteger(routeCount) || routeCount < 0 || routeCount > 100_000))
  ) {
    const response: ApiResponse<null> = { data: null, error: 'Invalid wall data', status: 400 }
    res.status(400).json(response)
    return
  }

  try {
    // The wall's location must be the caller's own. Without this a wall could
    // be attached to any location id — another user's included.
    const owned = await db
      .select({ id: locations.id })
      .from(locations)
      .where(and(eq(locations.id, locationId), eq(locations.user_id, req.userId)))
      .limit(1)
    if (!owned[0]) {
      const response: ApiResponse<null> = { data: null, error: 'Location not found', status: 404 }
      res.status(404).json(response)
      return
    }

    const rows = await db
      .insert(walls)
      .values({
        location_id: locationId,
        user_id: req.userId,
        name: name.trim(),
        aspect_deg: aspectDeg,
        aspect_source: aspectSource,
        angle_deg: angleDeg,
        angle_band: angleBand as string,
        route_count: routeCount ?? null,
      })
      .returning()
    const row = rows[0]
    if (!row) throw new Error('Insert returned no row')
    const response: ApiResponse<Wall> = { data: mapWall(row), error: null, status: 201 }
    res.status(201).json(response)
  } catch (err) {
    sendServerError(res, err, 'POST /walls')
  }
})

wallsRouter.delete('/walls/:wallId', async (req: Request, res: Response) => {
  const wallId = routeParam(req, 'wallId')
  if (!wallId || !isUuid(wallId)) {
    const response: ApiResponse<null> = { data: null, error: 'Wall not found', status: 404 }
    res.status(404).json(response)
    return
  }

  try {
    // The wall and any watch on it go together: a watch is keyed by the wall's
    // id with no FK (`wall_watches`), so it would otherwise outlive the wall.
    const rows = await db.transaction(async (tx) => {
      const deleted = await tx
        .delete(walls)
        .where(and(eq(walls.id, wallId), eq(walls.user_id, req.userId)))
        .returning()
      if (deleted.length > 0) {
        await tx
          .delete(wallWatches)
          .where(and(eq(wallWatches.user_id, req.userId), eq(wallWatches.wall_key, wallKeyOf.own(wallId))))
      }
      return deleted
    })
    if (rows.length === 0) {
      const response: ApiResponse<null> = { data: null, error: 'Wall not found', status: 404 }
      res.status(404).json(response)
      return
    }
    const response: ApiResponse<null> = { data: null, error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'DELETE /walls/:wallId')
  }
})

// ─────────────────────────────────────────────
// Watched for damp (#713)
// ─────────────────────────────────────────────

/** The caller's own location, or false: another account's id answers exactly as a missing one. */
async function ownsLocation(userId: string, locationId: string): Promise<boolean> {
  const owned = await db
    .select({ id: locations.id })
    .from(locations)
    .where(and(eq(locations.id, locationId), eq(locations.user_id, userId)))
    .limit(1)
  return owned[0] !== undefined
}

async function watchedKeys(userId: string, locationId: string): Promise<WallKey[]> {
  const rows = await db
    .select({ key: wallWatches.wall_key })
    .from(wallWatches)
    .where(and(eq(wallWatches.user_id, userId), eq(wallWatches.location_id, locationId)))
  return rows.map((r) => r.key).sort()
}

function locationNotFound(res: Response): void {
  const response: ApiResponse<null> = { data: null, error: 'Location not found', status: 404 }
  res.status(404).json(response)
}

/** The caller's watched walls at one of their locations, as `WallKey`s. */
wallsRouter.get('/wall-watches/:locationId', async (req: Request, res: Response) => {
  const locationId = routeParam(req, 'locationId')
  if (!locationId || !isUuid(locationId)) {
    locationNotFound(res)
    return
  }
  try {
    if (!(await ownsLocation(req.userId, locationId))) {
      locationNotFound(res)
      return
    }
    const response: ApiResponse<WallKey[]> = { data: await watchedKeys(req.userId, locationId), error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /wall-watches/:locationId')
  }
})

/**
 * Watch or stop watching one wall; answers the whole watched list. Idempotent:
 * watching a watched wall or unwatching an unwatched one changes nothing.
 * The key is not checked against the crag's walls, which the API does not
 * hold in one place (lidar faces, the guidebook snapshot, the reader's own);
 * a key for no wall only ever marks nothing.
 */
wallsRouter.put('/wall-watches/:locationId', async (req: Request, res: Response) => {
  const locationId = routeParam(req, 'locationId')
  if (!locationId || !isUuid(locationId)) {
    locationNotFound(res)
    return
  }
  const body = (req.body ?? {}) as Record<string, unknown>
  const keys = Object.keys(body)
  if (
    keys.some((k) => k !== 'wallKey' && k !== 'watching') ||
    !isWallKey(body.wallKey) ||
    typeof body.watching !== 'boolean'
  ) {
    const response: ApiResponse<null> = { data: null, error: 'Invalid watch', status: 400 }
    res.status(400).json(response)
    return
  }
  const wallKey = body.wallKey
  try {
    if (!(await ownsLocation(req.userId, locationId))) {
      locationNotFound(res)
      return
    }
    if (body.watching) {
      await db
        .insert(wallWatches)
        .values({ user_id: req.userId, location_id: locationId, wall_key: wallKey })
        .onConflictDoNothing()
    } else {
      await db
        .delete(wallWatches)
        .where(
          and(
            eq(wallWatches.user_id, req.userId),
            eq(wallWatches.location_id, locationId),
            eq(wallWatches.wall_key, wallKey),
          ),
        )
    }
    const response: ApiResponse<WallKey[]> = { data: await watchedKeys(req.userId, locationId), error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'PUT /wall-watches/:locationId')
  }
})

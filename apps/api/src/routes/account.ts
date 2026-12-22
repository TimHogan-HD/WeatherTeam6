import { Router, type Request, type Response } from 'express'
import { eq } from 'drizzle-orm'
import type { Account, ApiResponse, DeviceTokenResponse, InviteCreated, InviteSummary } from '@weatherteam6/types'
import { db } from '../db/index.js'
import { users } from '../db/schema.js'
import { isUuid, sendServerError, routeParam } from '../lib/http.js'
import { cancelInvite, isOwner, listInvites, mintInvite } from '../lib/auth/invites.js'
import { mintDeviceToken } from '../lib/auth/loginThrottle.js'

/** Mounted inside `/api/v1`, so `req.userId` is set by `requireApiAuth`. */
export const accountRouter = Router()

accountRouter.get('/me', async (req: Request, res: Response) => {
  try {
    const rows = await db.select({ username: users.username }).from(users).where(eq(users.id, req.userId)).limit(1)
    const response: ApiResponse<Account> = {
      data: { username: rows[0]?.username ?? null, can_invite: isOwner(req.userId), can_read_all_feedback: isOwner(req.userId), can_read_sensors: isOwner(req.userId) },
      error: null,
      status: 200,
    }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /me')
  }
})

/** The invite routes are owner only. Anyone else is a 403: the route exists, they may not use it. */
function refuseNonOwner(req: Request, res: Response): boolean {
  if (isOwner(req.userId)) return false
  const response: ApiResponse<null> = { data: null, error: 'Only the owner can invite people', status: 403 }
  res.status(403).json(response)
  return true
}

accountRouter.get('/invites', async (req: Request, res: Response) => {
  if (refuseNonOwner(req, res)) return
  try {
    const response: ApiResponse<InviteSummary[]> = { data: await listInvites(req.userId), error: null, status: 200 }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'GET /invites')
  }
})

/** Cancels an unused link. 404 for an unknown id, a used link, or another account's. */
accountRouter.delete('/invites/:id', async (req: Request, res: Response) => {
  if (refuseNonOwner(req, res)) return
  const id = routeParam(req, 'id') ?? ''
  if (!isUuid(id)) {
    const response: ApiResponse<null> = { data: null, error: 'No open invite with that id', status: 404 }
    res.status(404).json(response)
    return
  }
  try {
    const cancelled = await cancelInvite(req.userId, id)
    const status = cancelled ? 200 : 404
    const response: ApiResponse<null> = { data: null, error: cancelled ? null : 'No open invite with that id', status }
    res.status(status).json(response)
  } catch (err) {
    sendServerError(res, err, 'DELETE /invites/:id')
  }
})

accountRouter.post('/invites', async (req: Request, res: Response) => {
  if (refuseNonOwner(req, res)) return
  try {
    const response: ApiResponse<InviteCreated> = { data: await mintInvite(req.userId), error: null, status: 201 }
    res.status(201).json(response)
  } catch (err) {
    sendServerError(res, err, 'POST /invites')
  }
})

/**
 * A device token for a client that is already signed in, so a phone that has
 * not typed its passphrase since device tokens existed still gets its own lane
 * of login attempts (`lib/auth/loginThrottle.ts`). The `Bearer` scheme's owner
 * identity has a username too, so it is served the same way.
 */
accountRouter.post('/device-token', async (req: Request, res: Response) => {
  const secret = process.env['AUTH_TOKEN_SECRET']
  try {
    const rows = await db
      .select({ username: users.username, version: users.token_version })
      .from(users)
      .where(eq(users.id, req.userId))
      .limit(1)
    const row = rows[0]
    const username = row?.username ?? null
    if (!secret || row === undefined || username === null) {
      // requireApiAuth already refused an unset secret, so in practice this is
      // an account with no username (one created before usernames existed).
      const response: ApiResponse<null> = { data: null, error: 'This account has no username to bind a device to', status: 409 }
      res.status(409).json(response)
      return
    }
    const response: ApiResponse<DeviceTokenResponse> = {
      data: { device: mintDeviceToken(username, row.version, secret) },
      error: null,
      status: 200,
    }
    res.status(200).json(response)
  } catch (err) {
    sendServerError(res, err, 'POST /device-token')
  }
})

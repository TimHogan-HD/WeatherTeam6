import { Router, type Request, type Response } from 'express'
import { parseUsageEvent, type ApiResponse } from '@weatherteam6/types'
import { sql } from 'drizzle-orm'
import { db } from '../db/index.js'
import { accountDays, usageEvents } from '../db/schema.js'
import { isOwner } from '../lib/auth/invites.js'
import { sendServerError } from '../lib/http.js'

/** The owner's zone; an account's "day" is a Central calendar day. */
const ACTIVITY_TIME_ZONE = 'America/Chicago'

/**
 * **The usage log** (owner, 2026-11-23; `docs/usage-log.md`, which also says
 * how to remove it): the app reports each screen and crag tab opened, under
 * a random per-launch visit id and never the account, marked only when it
 * is the owner's. Read back only by
 * `npm run usage` (`scripts/usage.ts`); no route returns these rows.
 *
 * **Who has been using the app** (owner, 2026-12-08): the same report also
 * marks the account active for its Central day in `account_days`, with no
 * screen and no visit id, so no key joins the two tables (`docs/usage-log.md`
 * says why that is not airtight). Read back only by `npm run users` (`scripts/users.ts`).
 */
export const usageRouter = Router()

usageRouter.post('/usage', async (req: Request, res: Response) => {
  const event = parseUsageEvent(req.body)
  if (event === null) {
    const response: ApiResponse<null> = { data: null, error: 'Not a usage event', status: 400 }
    res.status(400).json(response)
    return
  }
  try {
    // Signed-in callers only (the route is behind the gate), but no account is
    // stored: only whether it is the owner's, so the report can leave it out.
    await db
      .insert(usageEvents)
      .values({ visit_id: event.visit, screen: event.screen, tab: event.tab, owner: isOwner(req.userId) })
    // Idempotent per account and day, so a retried or concurrent report only moves the time.
    await db
      .insert(accountDays)
      .values({ user_id: req.userId, day: sql`(now() at time zone ${ACTIVITY_TIME_ZONE})::date` })
      .onConflictDoUpdate({ target: [accountDays.user_id, accountDays.day], set: { last_seen_at: sql`now()` } })
    const response: ApiResponse<null> = { data: null, error: null, status: 201 }
    res.status(201).json(response)
  } catch (err) {
    sendServerError(res, err, 'POST /usage')
  }
})

import { count, eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { locations, users } from '../../db/schema.js'
import { MAX_LOCATIONS_PER_USER, type Location } from '@weatherteam6/types'
import { resolveRockType } from './resolveRockType.js'

/**
 * The insert behind saving a general (non-crag) location — shared by
 * `POST /locations` and the bot's `/weather` Save buttons (Phase 5), so the
 * two surfaces cannot drift on what actually gets written.
 *
 * **Trusts its input.** The caller validates — `parseGeneralLocationInput`
 * for the HTTP body, the panel state's own columns for the chat path — so
 * there is no untrusted body here to re-check.
 *
 * Null when the account already holds `MAX_LOCATIONS_PER_USER` or more. The
 * user's row is locked while they are counted, so two saves at once cannot both
 * take the last place.
 */
export type NewGeneralLocation = {
  readonly user_id: string
  readonly name: string
  readonly lat: number
  readonly lon: number
  readonly elevation_m: number | null
  readonly timezone: string | null
  readonly is_climbing_location: boolean
  readonly rock_type: Location['rock_type']
}

export type LocationRow = typeof locations.$inferSelect

export async function insertGeneralLocation(input: NewGeneralLocation): Promise<LocationRow | null> {
  const rock = resolveRockType(input)
  return db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, input.user_id)).for('update')
    const held = await tx.select({ n: count() }).from(locations).where(eq(locations.user_id, input.user_id))
    if ((held[0]?.n ?? 0) >= MAX_LOCATIONS_PER_USER) return null

    const inserted = await tx
      .insert(locations)
      .values({
        user_id: input.user_id,
        name: input.name,
        lat: String(input.lat),
        lon: String(input.lon),
        // applyLapseRate returns early when this is null, so dropping it shifts
        // every reading by the full lapse-rate correction.
        elevation_m: input.elevation_m === null ? null : String(input.elevation_m),
        timezone: input.timezone,
        is_climbing_location: input.is_climbing_location,
        rock_type: rock.rock_type,
        known_crag: rock.known_crag,
      })
      .returning()
    const row = inserted[0]
    if (!row) throw new Error('Insert returned no row')
    return row
  })
}

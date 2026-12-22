/**
 * Damp walls (#713, owner 2026-11-29; mockup
 * `docs/handoffs/design-mockups/damp-walls.html`): the Crag tab's word for a
 * wall the reader watches, from the shaded wall's margin over its dew point
 * (`HourlyReading.shade_margin_c`, `T_mass − dew` with no sun added).
 *
 * **It never changes the score**, and it is the one reading a wall carries
 * apart from its sun hours: a deliberate exception to "conditions are the
 * crag's" (`locations.md`), for a wall the reader has said stays damp (Harvest
 * Moon on Relationship Wall). The same calculation called dew on mostly dry
 * rock at crag level (`compare:condensation-margin`), which is why it shows only
 * where someone asked for it, and why each check from Report there is evidence.
 */
import { CLIMB_HOURS_DEFAULT, type ClimbHours } from './preferences.js'
import { wallTimeAt, type UtcOffset } from './placeClock.js'
import { SCORE_MODEL_FACTS } from './readingsCopy.js'
import { cToFDelta } from './units.js'

// ─────────────────────────────────────────────
// Which wall
// ─────────────────────────────────────────────

/**
 * A wall in the Crag tab's list, as one string: the URL segment of its page
 * and the `wall_watches.wall_key` a watch is stored under.
 *
 * - `face:<name>` a lidar face (`SunWall.name`, unique within a crag), which
 *   also stands for the OpenBeta wall of the same name;
 * - `ob:<id>` an OpenBeta wall (`GuidebookWall.id`) with no measured face;
 * - `own:<uuid>` one of the reader's own `walls` rows.
 */
export type WallKey = string

export const wallKeyOf = {
  face: (name: string): WallKey => `face:${name}`,
  openBeta: (id: string): WallKey => `ob:${id}`,
  own: (id: string): WallKey => `own:${id}`,
} as const

/** Longest key accepted: a face name or an OpenBeta id is far shorter. */
export const WALL_KEY_MAX_LENGTH = 200

export function isWallKey(v: unknown): v is WallKey {
  return (
    typeof v === 'string' &&
    v.length <= WALL_KEY_MAX_LENGTH &&
    /^(face|ob|own):\S/.test(v) &&
    // A key is one line: a control character is never part of a wall's name.
    ![...v].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)
  )
}

/** `PUT /wall-watches/:locationId`'s body. */
export type WallWatchInput = { wallKey: WallKey; watching: boolean }

// ─────────────────────────────────────────────
// How damp
// ─────────────────────────────────────────────

/** `none` is no reading: the margin was missing. Never "clear". */
export type DampLevel = 'damp' | 'near' | 'clear' | 'none'

export const DAMP_WORD: Readonly<Record<DampLevel, string>> = {
  damp: 'Likely damp',
  near: 'Could be damp',
  clear: 'No condensation',
  none: 'No reading',
}

/**
 * At or under 0 °C over the dew point is damp; under
 * `SCORE_MODEL_FACTS.condensationClearMarginC` (2 °C) is near; anything further
 * is clear. A missing margin is no reading, never a guess.
 */
export function dampOf(marginC: number | null | undefined): DampLevel {
  if (marginC == null || !Number.isFinite(marginC)) return 'none'
  if (marginC <= 0) return 'damp'
  if (marginC < SCORE_MODEL_FACTS.condensationClearMarginC) return 'near'
  return 'clear'
}

/** Worse first: no reading outranks everything, because the missing hour could be the damp one. */
const DAMP_RANK: Readonly<Record<DampLevel, number>> = { none: 3, damp: 2, near: 1, clear: 0 }

export type DampHour = {
  /** UTC instant, ISO 8601. */
  valid_at: string
  /** Local clock hour, 0–23: the hour this reading starts. */
  hour: number
  level: DampLevel
}

export type DampDay = {
  /** The worst hour inside the climbing hours; `none` when any is unread or none was offered. */
  level: DampLevel
  /** Every climbing hour of the day, in order. Empty when the readings do not reach the day. */
  hours: DampHour[]
}

type MarginHour = { valid_at: string; shade_margin_c?: number | null }

/** The crag's local date and clock hour of an instant, from the readings' own clock. */
function localOf(validAt: string, utcOffsetSeconds: UtcOffset): { date: string; hour: number } | null {
  const local = wallTimeAt(Date.parse(validAt), utcOffsetSeconds)
  if (local === null) return null
  return { date: local.toISOString().slice(0, 10), hour: local.getUTCHours() }
}

/**
 * One local day's damp, inside the reader's climbing hours, both included as
 * the score reads them (`ClimbHours`): 8 to 18 is eleven hours, 8 am to 7 pm.
 *
 * **The day's word is its worst hour** (the score's own rule for a span,
 * `readings.md`), and **an hour the readings should hold and do not is no
 * reading**, so a day the readings only half reach says "No reading" rather
 * than the better half's word. A day with none of its hours in the readings has
 * no hours at all.
 */
export function dampDay(
  hours: readonly MarginHour[],
  localDate: string,
  utcOffsetSeconds: UtcOffset,
  climb: ClimbHours = CLIMB_HOURS_DEFAULT,
): DampDay {
  const byHour = new Map<number, MarginHour>()
  for (const h of hours) {
    const at = localOf(h.valid_at, utcOffsetSeconds)
    if (at === null || at.date !== localDate) continue
    if (at.hour >= climb.first && at.hour <= climb.last) byHour.set(at.hour, h)
  }
  if (byHour.size === 0) return { level: 'none', hours: [] }
  const out: DampHour[] = []
  for (let hour = climb.first; hour <= climb.last; hour += 1) {
    const h = byHour.get(hour)
    out.push({ valid_at: h?.valid_at ?? '', hour, level: dampOf(h?.shade_margin_c) })
  }
  const level = out.reduce<DampLevel>((worst, h) => (DAMP_RANK[h.level] > DAMP_RANK[worst] ? h.level : worst), 'clear')
  return { level, hours: out }
}

/** `9 am`, `noon`, `6 pm`. */
function clockHour(hour: number): string {
  const h = ((hour % 24) + 24) % 24
  if (h === 0) return 'midnight'
  if (h === 12) return 'noon'
  return h < 12 ? `${h} am` : `${h - 12} pm`
}

/**
 * The line under the damp word, from the hours themselves: how many climbing
 * hours were damp and between which, or where the near hours sit. Null when
 * there are no hours to speak of.
 */
export function dampLine(day: DampDay): string | null {
  const { hours, level } = day
  if (hours.length === 0) return null
  if (level === 'none') return 'The forecast is missing what this needs for some of your climbing hours, so there is no reading.'
  const span = (want: DampLevel): string => {
    const at = hours.filter((h) => h.level === want)
    const first = at[0]!.hour
    const last = at[at.length - 1]!.hour + 1
    return `between ${clockHour(first)} and ${clockHour(last)}`
  }
  if (level === 'damp') {
    const n = hours.filter((h) => h.level === 'damp').length
    return `Rock under the dew point for ${n} of your ${hours.length} climbing hours, ${span('damp')}.`
  }
  if (level === 'near') return `Rock within ${cToFNear()}°F of the dew point ${span('near')}.`
  return 'Rock stays well over the dew point through your climbing hours.'
}

/** The near band's width in °F, an interval: 2 °C is 3.6 °F, printed as 4. */
function cToFNear(): number {
  return Math.round(cToFDelta(SCORE_MODEL_FACTS.condensationClearMarginC))
}

export { clockHour as dampClockHour }

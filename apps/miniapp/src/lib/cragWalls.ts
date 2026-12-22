import {
  compassPoint,
  dampDay,
  wallKeyOf,
  type ClimbHours,
  type DampDay,
  type Feedback,
  type ForecastStop,
  type Guidebook,
  type GuidebookWall,
  type HourlyReading,
  type SunWall,
  type SunWalls,
  type Wall,
  type WallKey,
  type UtcOffset,
} from '@weatherteam6/types'
import { sunWallRows, type SunWallRow } from './sunOnWall.js'

/**
 * The Crag tab's walls (#713, owner 2026-11-29; mockup
 * `docs/handoffs/design-mockups/crag-tab.html`): every wall the app knows at
 * a crag, in one list, each opening its own page.
 *
 * Three sources, merged by name and listed in this order:
 * - **measured faces** (`sunWallsFor`, lidar, only where the owner confirmed
 *   sun and shade), each carrying the OpenBeta wall of the same name when
 *   there is one, since the face was named after it;
 * - **OpenBeta walls with no measured face** (the guidebook snapshot), A–Z;
 * - **the reader's own walls** (`walls` rows), A–Z, marked Yours.
 *
 * Only a measured face has sun hours. A typed facing is shown as typed, and
 * never turned into hours (owner, 2026-11-29: "No face measured").
 */

export type CragWall = {
  key: WallKey
  name: string
  /** `faces NE`; null when nobody measured or entered one. */
  faces: string | null
  /** The lidar face, when there is one: the only source of sun hours. */
  face: SunWall | null
  /** The OpenBeta wall of the same name, or the wall itself: its id names it to Report, its pin and its link. */
  openBeta: GuidebookWall | null
  /** One of the reader's own `walls` rows. */
  own: Wall | null
}

/** Case and spacing do not make two walls. */
const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

export function cragWalls(input: {
  sunWalls: SunWalls | null
  /** `undefined` while loading or failed; `null` is no guidebook here. Either lists no OpenBeta wall. */
  guidebook: Guidebook | null | undefined
  own: readonly Wall[] | undefined
}): CragWall[] {
  const ob = input.guidebook?.walls ?? []
  const faces: CragWall[] = (input.sunWalls?.walls ?? []).map((face) => ({
    key: wallKeyOf.face(face.name),
    name: face.name,
    faces: `faces ${compassPoint(face.aspect_deg) ?? `${face.aspect_deg}°`}`,
    face,
    openBeta: ob.find((w) => sameName(w.name, face.name)) ?? null,
    own: null,
  }))
  const unmeasured: CragWall[] = ob
    .filter((w) => !faces.some((f) => sameName(f.name, w.name)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((w) => ({ key: wallKeyOf.openBeta(w.id), name: w.name, faces: null, face: null, openBeta: w, own: null }))
  const mine: CragWall[] = [...(input.own ?? [])]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((w) => ({
      key: wallKeyOf.own(w.id),
      name: w.name,
      faces: `faces ${compassPoint(w.aspectDeg) ?? `${w.aspectDeg}°`}`,
      face: null,
      openBeta: null,
      own: w,
    }))
  return [...faces, ...unmeasured, ...mine]
}

/**
 * The wall a URL names. **A bare OpenBeta id is a link from before #713**
 * (`/location/:id/wall/<uuid>`), so it finds the wall carrying that id,
 * measured face or not.
 */
export function findCragWall(walls: readonly CragWall[], key: string): CragWall | null {
  return walls.find((w) => w.key === key) ?? walls.find((w) => w.openBeta?.id === key) ?? null
}

/** One local day's sun on a measured face; null for every other wall. */
export function sunOnDay(wall: CragWall, data: SunWalls | null, ymd: string): SunWallRow | null {
  if (wall.face === null || data === null) return null
  return sunWallRows({ ...data, walls: [wall.face] }, ymd)[0] ?? null
}

/**
 * The day's damp, from the readings' shaded margin. **The same for every wall
 * at a crag**: no sun is added, because the reader marked the wall as one
 * that stays shaded and damp. Null while there are no readings to read.
 */
export function dampOnDay(
  readings: { hours: readonly HourlyReading[] } | null | undefined,
  ymd: string,
  utcOffsetSeconds: UtcOffset | null,
  climb: ClimbHours,
): DampDay | null {
  if (readings == null || utcOffsetSeconds === null) return null
  return dampDay(readings.hours, ymd, utcOffsetSeconds, climb)
}

/** A stop at this wall: by OpenBeta id where Report had one, else by the name the climber saw or typed. */
function stopIsAt(stop: ForecastStop, wall: CragWall): boolean {
  const id = wall.openBeta?.id ?? null
  if (id !== null && (stop.wall_id === id || (stop.wall_id === null && stop.area_id === id))) return true
  const named = stop.wall ?? (stop.wall_id === null ? stop.area_name : null)
  return named !== null && sameName(named, wall.name)
}

export type WallCheck = {
  feedbackId: string
  observedAt: string
  stop: ForecastStop
}

/** The reader's own forecast checks with a stop at this wall, newest first. */
export function checksAtWall(feedback: readonly Feedback[], locationId: string, wall: CragWall): WallCheck[] {
  const out: WallCheck[] = []
  for (const f of feedback) {
    if (f.kind !== 'forecast' || f.location_id !== locationId) continue
    for (const stop of f.stops) {
      if (stopIsAt(stop, wall)) out.push({ feedbackId: f.id, observedAt: stop.started_at, stop })
    }
  }
  return out.sort((a, b) => b.observedAt.localeCompare(a.observedAt))
}

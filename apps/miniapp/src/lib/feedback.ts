import {
  FEEDBACK_CLOCK_SKEW_MS,
  FEEDBACK_OBSERVED_MAX_AGE_DAYS,
  FEEDBACK_KIND_LABEL,
  FEEDBACK_SPAN_MAX_HOURS,
  FORECAST_VERDICT_LABEL,
  GRIP_LABEL,
  OBSERVED_CONDITIONS_LABEL,
  SHADE_CAUSE_LABEL,
  SUN_EXPOSURE_LABEL,
  WALL_ANGLE_LABEL,
  feedbackSnapshotFor,
  fieldLine,
  hourLabel,
  summarizeReadings,
  type CreateForecastFeedbackInput,
  type Feedback,
  type HourlyReading,
  type HourlySeries,
  type ForecastStop,
  type ForecastVerdict,
  type Grip,
  type GuidebookRoute,
  type GuidebookSubWall,
  type GuidebookWall,
  type ObservedConditions,
  type QuickRock,
  type ReadingField,
  type CompassPoint,
  type ShadeCause,
  type SunExposure,
  type WallAngle,
  type UtcOffset,
  placeClockOrNull,
  wallHourAt,
} from '@weatherteam6/types'

const HOUR_MS = 3_600_000

/**
 * The crag's reading for the hours a check covers, as the fields it stores
 * beside the climber's observation.
 *
 * **The span's worst hour**, the house rule for any block of hours
 * (`readings.md`): the hours whose stamp falls after the hour before `fromMs`
 * and no later than `untilMs`. Any of them unread withholds the snapshot,
 * because the worst of the rest could be better than the missing one. It
 * reads `/hourly`, whose readings hold every hour of the location's today and,
 * in `yesterday_hours`, the day before, so a check entered that evening or the
 * next day still carries the reading of the hours climbed (2026-11-15's
 * Sandstone check, entered at 20:32, attached nothing when this read only the
 * hour covering now). Two days back is not in the readings and gets nothing. `valid_at` names the hour, and the row's `created_at`
 * says whether that hour had already passed when it was read.
 *
 * **The same `summarizeReadings` call the card makes**, so the snapshot is the
 * words a screen prints and nothing else: `Dryness`, and `Score` when there is
 * one. The day's `Good hours` window is not an hour's reading and is left out.
 *
 * `null` when there is nothing to attach: no series, readings absent from an
 * older API, a named unavailable reason, no hour in the span, or an unread
 * hour. `feedbackSnapshotFor` then checks the hour against the observation.
 */
export function spanReading(
  series: Pick<HourlySeries, 'readings' | 'utc_offset_seconds' | 'time_zone'> | null | undefined,
  fromMs: number,
  untilMs: number,
): { valid_at: string; model: string | null; fields: ReadingField[] } | null {
  const r = series?.readings
  if (r === undefined || r === null || r.unavailable_reason !== null) return null
  if (!Number.isFinite(fromMs) || !Number.isFinite(untilMs)) return null
  let worst: HourlyReading | null = null
  let first = Number.POSITIVE_INFINITY
  let last = Number.NEGATIVE_INFINITY
  let count = 0
  // Yesterday's hours first, then the window's: one run, one ordering by instant.
  for (const h of [...(r.yesterday_hours ?? []), ...r.hours]) {
    const t = Date.parse(h.valid_at)
    if (!Number.isFinite(t) || t <= fromMs - HOUR_MS || t > untilMs) continue
    if (h.score === null) return null
    first = Math.min(first, t)
    last = Math.max(last, t)
    count += 1
    if (worst === null || worst.score === null || h.score < worst.score) worst = h
  }
  if (worst === null) return null
  // An hour absent from the readings is as unread as one with no score: the
  // span must be covered from its first hour to its last with no gap. The
  // readings start at the crag's midnight, and the span is on the device's clock.
  if (first > fromMs || last <= untilMs - HOUR_MS || (last - first) / HOUR_MS + 1 !== count) return null
  const summary = summarizeReadings({
    reading: worst,
    window: null,
    // Feeds only the window field, which is null here; no clock time is printed from it.
    utcOffsetSeconds: placeClockOrNull(series) ?? 0,
    unavailableReason: null,
  })
  const fields = summary.scoreField === null ? summary.readings : [...summary.readings, summary.scoreField]
  return { valid_at: worst.valid_at, model: r.model, fields }
}

/**
 * `2 pm` for an instant on the location's own clock, or `null` when the
 * instant or the offset is unknown — never the device's clock or UTC in its
 * place (#33).
 */
export function localHourLabel(validAt: string, utcOffsetSeconds: UtcOffset | null | undefined): string | null {
  if (utcOffsetSeconds === null || utcOffsetSeconds === undefined) return null
  const hour = wallHourAt(Date.parse(validAt), utcOffsetSeconds)
  return hour === null ? null : hourLabel(hour)
}

const pad = (n: number): string => String(n).padStart(2, '0')

/**
 * A `datetime-local` value for an instant, on **this device's** clock — the
 * input has no zone and the browser reads it back in the device's own. The
 * reader is normally standing at the crag, so the two clocks agree.
 */
export function toLocalInputValue(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** The instant a `datetime-local` value names, or `null` for an empty or invalid one. */
export function fromLocalInputValue(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value)
  if (m === null) return null
  const [, y, mo, d, h, mi] = m.map(Number) as [number, number, number, number, number, number]
  const ms = new Date(y, mo - 1, d, h, mi).getTime()
  return Number.isFinite(ms) ? ms : null
}

/** A `date` input's value for an instant, on this device's clock. */
export function toLocalDateValue(ms: number): string {
  return toLocalInputValue(ms).slice(0, 10)
}

/** A `time` input's value for an instant, on this device's clock. */
export function toLocalTimeValue(ms: number): string {
  return toLocalInputValue(ms).slice(11)
}

/**
 * The day a check opens on: `?day=` when it is a real date the server would
 * take (today, or up to `FEEDBACK_OBSERVED_MAX_AGE_DAYS` back), else today.
 * A trip day's "How was it?" sends one; anything else is a stale or hand-typed
 * link and opens on today rather than on a day that cannot be saved.
 */
export function initialCheckDay(param: string | null, nowMs: number): string {
  const today = toLocalDateValue(nowMs)
  if (param === null || !/^\d{4}-\d{2}-\d{2}$/.test(param) || timeOnDay(param, '12:00') === null) return today
  if (toLocalDateValue(timeOnDay(param, '12:00') ?? nowMs) !== param) return today
  const earliest = toLocalDateValue(nowMs - FEEDBACK_OBSERVED_MAX_AGE_DAYS * 86_400_000)
  return param >= earliest && param <= today ? param : today
}

/**
 * A new check's first start time: now, on today; blank on an earlier day,
 * where any time filled in would be a guess saved as an observation.
 */
export function firstStopTime(day: string, nowMs: number): string {
  return day === toLocalDateValue(nowMs) ? toLocalTimeValue(nowMs) : ''
}

/**
 * A stop the form adds: from where the last one finished, which is usually
 * true, else `firstStopTime`. `fromFilled` marks the second as the form's own.
 */
export function newStop(day: string, nowMs: number, previousTo = ''): StopDraft {
  return previousTo === '' ? { ...emptyStop(firstStopTime(day, nowMs)), fromFilled: true } : emptyStop(previousTo)
}

/**
 * The stops when the check moves to another day. A start the form filled in is
 * filled again for that day, so blank on an earlier one; a start the climber
 * typed is theirs and stays. Before 2026-12-22 the day moved alone, and a check
 * for yesterday was saved at the hour it was entered.
 */
export function stopsOnDay(stops: readonly StopDraft[], day: string, nowMs: number): StopDraft[] {
  return stops.map((s) => (s.fromFilled ? { ...s, from: firstStopTime(day, nowMs) } : s))
}

/**
 * The instant a `date` input's day and a `time` input's `HH:MM` name together,
 * or `null` for an empty or invalid one. A check is one day at the crag, so
 * every stop's times are on the check's day.
 */
export function timeOnDay(day: string, time: string): number | null {
  return fromLocalInputValue(`${day}T${time}`)
}

/**
 * One row of the form's stop list, as typed. `areaPick` is a guidebook area id,
 * `OTHER_AREA` for a typed name, or `''` for not said; `wallPick` the same
 * for a wall inside the picked area. `routePicks` are guidebook route ids;
 * `routes` is typed — every route when the area was typed, otherwise the ones
 * the list did not have, shown once `routesTyped` is set.
 */
export type StopDraft = {
  areaPick: string
  areaText: string
  wallPick: string
  wall: string
  routePicks: string[]
  routesTyped: boolean
  routes: string
  from: string
  /** The form put `from` there, not the climber: it is re-read when the day changes (`stopsOnDay`). */
  fromFilled: boolean
  to: string
  rock: ObservedConditions | null
  grip: Grip | null
  sun: SunExposure | null
  shadeCauses: ShadeCause[]
  facing: CompassPoint | null
  angle: WallAngle | null
}

/** The area or wall select's value for "not in the guidebook" — not a uuid, so never sent as one. */
export const OTHER_AREA = 'other'

export function emptyStop(from: string): StopDraft {
  return {
    areaPick: '',
    areaText: '',
    wallPick: '',
    wall: '',
    routePicks: [],
    routesTyped: false,
    routes: '',
    from,
    fromFilled: false,
    to: '',
    rock: null,
    grip: null,
    sun: null,
    shadeCauses: [],
    facing: null,
    angle: null,
  }
}

/** What the wall is like belongs to the wall: a new crag or area clears it, with the place. */
export const CLEARED_PLACE: Partial<StopDraft> = { wallPick: '', routePicks: [], facing: null, angle: null }

/** Whether a sun answer leaves something to explain: anything short of full sun. */
export const sunWasBlocked = (sun: SunExposure | null): boolean => sun !== null && sun !== 'full_sun'

/** What picking a sun answer changes: causes of shade go with full sun or none said. */
export function pickSun(sun: SunExposure | null): Partial<StopDraft> {
  return sunWasBlocked(sun) ? { sun } : { sun, shadeCauses: [] }
}

/** The guidebook area a stop picked, or null when it was typed or not said. */
export function pickedArea(stop: StopDraft, areas: readonly GuidebookWall[]): GuidebookWall | null {
  return areas.find((a) => a.id === stop.areaPick) ?? null
}

/** The area's walls. Empty when the area is itself one wall, as every Red Wing area is. */
export function subWallsOf(area: GuidebookWall): GuidebookSubWall[] {
  return area.sub_walls ?? []
}

/**
 * The routes a stop may pick, A–Z: the picked wall's, or the whole area's
 * while no wall is picked or the wall was typed.
 */
export function routeChoices(area: GuidebookWall, wallPick: string): GuidebookRoute[] {
  const wall = subWallsOf(area).find((w) => w.id === wallPick)
  const ids = wall === undefined ? null : new Set(wall.route_ids)
  return area.routes.filter((r) => ids === null || ids.has(r.id)).sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * What picking a route changes. With no wall picked yet, the route's own wall
 * is picked for it, so the stop is tied to the wall the route is on — but only
 * when every route already picked is on that wall too, since picking a wall
 * hides the routes that are not on it.
 */
export function pickRoute(stop: StopDraft, area: GuidebookWall, routeId: string): Partial<StopDraft> {
  const routePicks = stop.routePicks.includes(routeId) ? stop.routePicks : [...stop.routePicks, routeId]
  if (stop.wallPick !== '') return { routePicks }
  const wall = subWallsOf(area).find((w) => w.route_ids.includes(routeId))
  return wall === undefined || !routePicks.every((id) => wall.route_ids.includes(id)) ? { routePicks } : { routePicks, wallPick: wall.id }
}

/** `Pine Tree 5.9`, `Fat Bob V4`; the name alone when OpenBeta has no grade. */
export function routeOptionLabel(route: GuidebookRoute): string {
  const grade = route.yds ?? route.vscale
  return grade === null ? route.name : `${route.name} ${grade}`
}

/** What picking a wall changes: routes that are not on it are dropped. */
export function pickWall(stop: StopDraft, area: GuidebookWall, wallPick: string): Partial<StopDraft> {
  const on = new Set(routeChoices(area, wallPick).map((r) => r.id))
  return { wallPick, routePicks: stop.routePicks.filter((id) => on.has(id)) }
}

const blankToNull = (s: string): string | null => (s.trim() === '' ? null : s.trim())

/**
 * The earliest start and the latest end (or start) across the stops, or
 * `null` while any start is missing. The check's `observed_at` is the first;
 * the snapshot attaches to a reading anywhere between the two.
 */
export function stopsSpan(day: string, stops: readonly StopDraft[]): { fromMs: number; untilMs: number } | null {
  let fromMs = Number.POSITIVE_INFINITY
  let untilMs = Number.NEGATIVE_INFINITY
  for (const s of stops) {
    const start = timeOnDay(day, s.from)
    if (start === null) return null
    const end = s.to === '' ? null : timeOnDay(day, s.to)
    fromMs = Math.min(fromMs, start)
    untilMs = Math.max(untilMs, end ?? start)
  }
  return stops.length === 0 ? null : { fromMs, untilMs }
}

/**
 * Why a stop would be refused, or `null` — the server's own limits
 * (`parseStops`), said under the row rather than as a failed save.
 * `earliestMs` is the earliest start across every stop.
 */
export function stopProblem(day: string, stop: StopDraft, earliestMs: number | null, nowMs: number): string | null {
  const start = timeOnDay(day, stop.from)
  if (start === null) return 'Add a start time.'
  const latest = nowMs + FEEDBACK_CLOCK_SKEW_MS
  if (start > latest) return 'The start time can’t be later than now.'
  const end = stop.to === '' ? null : timeOnDay(day, stop.to)
  if (stop.to !== '' && (end === null || end <= start)) return 'The finish must be after the start.'
  if (end !== null && end > latest) return 'The finish time can’t be later than now.'
  if (earliestMs !== null && (end ?? start) - earliestMs > FEEDBACK_SPAN_MAX_HOURS * 3600_000) {
    return `Every stop must fall within ${FEEDBACK_SPAN_MAX_HOURS} hours of the first.`
  }
  return null
}

/**
 * The answer a check still needs before it can be saved, or `null`: each
 * wall's rock, then the verdict. Said beside Save as a hint, not an error —
 * a form just opened has answered nothing yet.
 */
export function missingAnswer(stops: readonly StopDraft[], verdict: ForecastVerdict | null): string | null {
  const unsaid = stops.findIndex((s) => s.rock === null)
  if (unsaid !== -1) return stops.length === 1 ? 'Say what the rock was like.' : `Say what the rock was like at wall ${unsaid + 1}.`
  if (verdict === null) return 'Say whether the app matched.'
  return null
}

/**
 * The stops as `POST /feedback` takes them. A picked area sends its id and
 * name; a typed one only its name. `null` while any start time is missing.
 */
export function stopsPayload(
  day: string,
  stops: readonly StopDraft[],
  areas: readonly GuidebookWall[],
): ForecastStop[] | null {
  const out: ForecastStop[] = []
  for (const s of stops) {
    const typed = areas.length === 0 || s.areaPick === OTHER_AREA
    const picked = typed ? null : pickedArea(s, areas)
    const start = timeOnDay(day, s.from)
    if (start === null) return null
    const end = s.to === '' ? null : timeOnDay(day, s.to)
    const wall = picked === null ? undefined : subWallsOf(picked).find((w) => w.id === s.wallPick)
    const routes = picked === null ? [] : routeChoices(picked, s.wallPick).filter((r) => s.routePicks.includes(r.id))
    out.push({
      area_id: picked?.id ?? null,
      area_name: typed ? blankToNull(s.areaText) : (picked?.name ?? null),
      wall_id: wall?.id ?? null,
      // A picked area with no walls of its own is itself the wall: nothing to send.
      wall: wall !== undefined ? wall.name : picked === null || s.wallPick === OTHER_AREA ? blankToNull(s.wall) : null,
      route_picks: routes.map((r) => ({ id: r.id, name: r.name })),
      routes: picked === null || s.routesTyped ? blankToNull(s.routes) : null,
      started_at: new Date(start).toISOString(),
      ended_at: end === null ? null : new Date(end).toISOString(),
      rock: s.rock,
      // Left out when not said, so a check without it still saves to an API older than the field.
      ...(s.grip === null ? {} : { grip: s.grip }),
      sun_exposure: s.sun,
      shade_causes: sunWasBlocked(s.sun) ? s.shadeCauses : [],
      facing: s.facing,
      angle: s.angle,
    })
  }
  return out
}

const timeOf = (iso: string): string | null => {
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : null
}

/**
 * `Cyclops Area · Left side · Routes: Pine Tree · 10:00 AM – 1:00 PM · Rock: Damp ·
 * Grip: Greasy · Mostly shade · Shaded by: Trees, Clouds · Faces SE · Overhang`
 */
export function stopLine(stop: ForecastStop): string {
  const start = timeOf(stop.started_at)
  const end = stop.ended_at === null ? null : timeOf(stop.ended_at)
  // `route_picks` is absent on a row from an API older than route picking.
  const routes = [...(stop.route_picks ?? []).map((r) => r.name), ...(stop.routes === null ? [] : [stop.routes])]
  // The rest are absent on a row from an API older than the fields.
  const causes = stop.shade_causes ?? []
  return [
    stop.area_name,
    stop.wall,
    routes.length === 0 ? null : `Routes: ${routes.join(', ')}`,
    start === null ? null : end === null ? start : `${start} – ${end}`,
    stop.rock === undefined || stop.rock === null ? null : `Rock: ${OBSERVED_CONDITIONS_LABEL[stop.rock]}`,
    stop.grip === undefined || stop.grip === null ? null : `Grip: ${GRIP_LABEL[stop.grip]}`,
    stop.sun_exposure === null ? null : SUN_EXPOSURE_LABEL[stop.sun_exposure],
    causes.length === 0 ? null : `Shaded by: ${causes.map((c) => SHADE_CAUSE_LABEL[c]).join(', ')}`,
    stop.facing === undefined || stop.facing === null ? null : `Faces ${stop.facing}`,
    stop.angle === undefined || stop.angle === null ? null : WALL_ANGLE_LABEL[stop.angle],
  ]
    .filter((p): p is string => p !== null)
    .join(' · ')
}

/**
 * The line under a folded wall's name on the form: the start, and the rock
 * and sun as said so far — or that nothing is said yet. The place is the
 * name above it, so it is not repeated.
 */
export function draftLine(stop: StopDraft): string {
  const start = timeOnDay('2000-01-01', stop.from)
  const parts = [
    start === null ? null : timeOf(new Date(start).toISOString()),
    stop.rock === null ? null : OBSERVED_CONDITIONS_LABEL[stop.rock],
    stop.grip === null ? null : `${GRIP_LABEL[stop.grip]} grip`,
    stop.sun === null ? null : SUN_EXPOSURE_LABEL[stop.sun],
    stop.facing === null ? null : `Faces ${stop.facing}`,
  ].filter((p): p is string => p !== null)
  return parts.length === 0 ? 'Nothing said yet' : parts.join(' · ')
}

/**
 * The lines an open feedback item prints, shared by the reader's own list on
 * `/feedback` and the owner's list of everyone's on Profile, so the two never
 * describe one row differently. `author` leads the head when given — the
 * owner's list names who sent each item; the reader's own does not.
 *
 * `appSaid` is null for app feedback, which carries no reading, and says so in
 * words for a check that was saved without one — absent is not "the app said
 * nothing".
 */
export function feedbackLines(
  item: Feedback,
  author?: string,
): { head: string; verdict: string | null; stops: string[]; appSaid: string | null } {
  const when = new Date(item.observed_at ?? item.created_at)
  const head = [
    author,
    FEEDBACK_KIND_LABEL[item.kind],
    item.location_name,
    Number.isFinite(when.getTime())
      ? when.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
      : null,
  ]
    .filter((p): p is string => p !== null && p !== undefined)
    .join(' · ')

  // A quick check (#766) asks no verdict: its line is the rock alone, said as a tap.
  const verdict =
    item.kind !== 'forecast' || item.observed_conditions === null
      ? null
      : item.verdict !== null
        ? `Rock: ${OBSERVED_CONDITIONS_LABEL[item.observed_conditions]} · Forecast: ${FORECAST_VERDICT_LABEL[item.verdict]}`
        : item.quick === true
          ? `Rock: ${OBSERVED_CONDITIONS_LABEL[item.observed_conditions]} · One tap`
          : null

  const appSaid =
    item.kind !== 'forecast'
      ? null
      : item.app_readings === null
        ? 'No app reading attached'
        : `App said: ${item.app_readings.fields.map(fieldLine).join(' · ')}`

  // Absent on a row from an API older than the field: no stops named.
  const stops = item.kind === 'forecast' ? (item.stops ?? []).map(stopLine) : []

  return { head, verdict, stops, appSaid }
}

/**
 * The one-tap "Rock right now?" row's check (#766): the rock word, now, and
 * the app's reading for the hour covering now, by the same `spanReading` and
 * `feedbackSnapshotFor` the full form uses, so the two attach the same words.
 * No verdict, stops or note: the server refuses them on a quick check.
 */
export function quickCheckInput(
  locationId: string,
  rock: QuickRock,
  series: Pick<HourlySeries, 'readings' | 'utc_offset_seconds' | 'time_zone'> | null | undefined,
  nowMs: number = Date.now(),
): CreateForecastFeedbackInput {
  return {
    kind: 'forecast',
    quick: true,
    location_id: locationId,
    observed_at: new Date(nowMs).toISOString(),
    observed_conditions: rock,
    verdict: null,
    app_readings: feedbackSnapshotFor(spanReading(series, nowMs, nowMs), nowMs, nowMs),
  }
}

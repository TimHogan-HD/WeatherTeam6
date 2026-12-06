import { MEASURABLE_PRECIP_MM, type HourlySeries } from '@weatherteam6/types'
import { hourRows } from './hourlyRows.js'

/**
 * A day's hours as one strip of marks (WT6 UI Fix mockup, owner 2026-12-06):
 * Daily's rows draw one per day, 7 AM to 7 PM. Each hour is read through
 * `hourRows`, so a mark and Hourly's row for the same hour cannot disagree:
 * the score from the hour's start, the rain and the daylight from its end.
 *
 * - `dark`: the sun is down for the whole hour. Drawn as a flat stub whatever
 *   the score says, because nobody is reading the rock in the dark.
 * - `rain`: the ensemble mean puts measurable rain (`MEASURABLE_PRECIP_MM`) in
 *   the hour. Drawn as a short blue bar.
 * - `gap`: no reading for the hour, or no row at all. A stub, never a bar a
 *   reader could take for a score (defect class 1).
 * - `score`: Crag A's score at the hour.
 */
export const STRIP_FROM_HOUR = 7
/** The last hour drawn, inclusive: its column covers 7 to 8 PM. */
export const STRIP_TO_HOUR = 19

export type StripMark =
  | { hour: number; kind: 'score'; score: number }
  | { hour: number; kind: 'rain' }
  | { hour: number; kind: 'dark' }
  | { hour: number; kind: 'gap' }

export function dayStrip(series: HourlySeries, localDate: string): StripMark[] {
  const { rows } = hourRows(series, localDate, { showScore: true }, () => '')
  const byHour = new Map<number, (typeof rows)[number]>()
  for (const r of rows) byHour.set(new Date(r.ms + series.utc_offset_seconds * 1000).getUTCHours(), r)
  const out: StripMark[] = []
  for (let hour = STRIP_FROM_HOUR; hour <= STRIP_TO_HOUR; hour++) {
    const r = byHour.get(hour)
    if (r === undefined) out.push({ hour, kind: 'gap' })
    else if (r.daylight === false) out.push({ hour, kind: 'dark' })
    else if (r.rainIn !== null && r.rainIn * 25.4 >= MEASURABLE_PRECIP_MM) out.push({ hour, kind: 'rain' })
    else if (r.score === null) out.push({ hour, kind: 'gap' })
    else out.push({ hour, kind: 'score', score: r.score })
  }
  return out
}

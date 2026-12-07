import type { HourlySeries } from './hourly.js';
import { MEASURABLE_PRECIP_MM } from './recentPrecip.js';
import { summarizeReadings } from './readingsCopy.js';
import { CLIMB_HOURS_DEFAULT, type ClimbHours } from './preferences.js';

/**
 * A day's hours as one strip of marks (WT6 UI Fix mockup, owner 2026-12-06):
 * Daily draws one per day and the Conditions list one per crag, over the
 * reader's climbing hours plus one hour each side (owner, 2026-12-07: "the
 * bars should have data for the climbers preference hours plus 1 hour before
 * and after"; 7 AM to 7 PM by default).
 * One rule in one place, shared by the API and the client, so a crag never
 * draws two strips on two screens. Hourly's row convention holds (`weather.md`):
 * the hour that starts at the column's label, its score from the stamp at its
 * start, its rain from the stamp at its end.
 *
 * - `dark`: no longer drawn. It flattened a scored hour after sunset into a
 *   stub, which read as blank bars at the end of a December day (owner,
 *   2026-12-07); a dark hour now shows its score like any other. Kept in the
 *   type for a response from an older API.
 * - `rain`: the ensemble mean puts measurable rain (`MEASURABLE_PRECIP_MM`) in
 *   the hour. A short blue bar.
 * - `gap`: no reading for the hour, or no row at all. A stub, never a bar a
 *   reader could take for a score (defect class 1).
 * - `score`: Crag A's score at the hour, read through `summarizeReadings`.
 */
/** The hours a strip draws, first and last inclusive: the last column covers `to` to `to + 1`. */
export type StripHours = { from: number; to: number };

/** A reader's climbing hours plus one hour each side, inside the day. */
export function stripHours(climb: ClimbHours = CLIMB_HOURS_DEFAULT): StripHours {
  return { from: Math.max(0, climb.first - 1), to: Math.min(23, climb.last + 1) };
}

/** The default span, 7 AM to 7 PM. */
export const STRIP_FROM_HOUR = stripHours().from;
export const STRIP_TO_HOUR = stripHours().to;

const HOUR_MS = 3_600_000;

export type StripMark =
  | { hour: number; kind: 'score'; score: number }
  | { hour: number; kind: 'rain' }
  | { hour: number; kind: 'dark' }
  | { hour: number; kind: 'gap' };

/** One day's strip, joined on the location's local date, never on position. */
export type DayStrip = { local_date: string; marks: StripMark[] };

export function dayStrip(
  series: Pick<HourlySeries, 'hours' | 'readings' | 'sky' | 'utc_offset_seconds'>,
  localDate: string,
  hours: StripHours = stripHours(),
): StripMark[] {
  const byMs = new Map<number, HourlySeries['hours'][number]>();
  for (const h of series.hours) {
    const ms = Date.parse(h.valid_at);
    if (Number.isFinite(ms)) byMs.set(ms, h);
  }
  const readingByMs = new Map<number, HourlySeries['readings']['hours'][number]>();
  for (const r of series.readings.hours) {
    const ms = Date.parse(r.valid_at);
    if (Number.isFinite(ms)) readingByMs.set(ms, r);
  }
  // The day's own rows, by local hour: a stamp's hour on the location's clock.
  const startByHour = new Map<number, number>();
  for (const [ms, h] of byMs) {
    if (h.local_date !== localDate) continue;
    startByHour.set(new Date(ms + series.utc_offset_seconds * 1000).getUTCHours(), ms);
  }

  const out: StripMark[] = [];
  for (let hour = hours.from; hour <= hours.to; hour++) {
    const ms = startByHour.get(hour);
    if (ms === undefined) {
      out.push({ hour, kind: 'gap' });
      continue;
    }
    const rainMm = byMs.get(ms + HOUR_MS)?.precip_mm_mean ?? null;
    const score = summarizeReadings({
      reading: readingByMs.get(ms) ?? null,
      window: null,
      utcOffsetSeconds: series.utc_offset_seconds,
      unavailableReason: series.readings.unavailable_reason,
    }).score;
    if (rainMm !== null && rainMm >= MEASURABLE_PRECIP_MM) out.push({ hour, kind: 'rain' });
    else if (score === null) out.push({ hour, kind: 'gap' });
    else out.push({ hour, kind: 'score', score });
  }
  return out;
}

/**
 * A strip for each day the readings cover, in their order. What `/conditions`
 * and `/list` carry, so the Conditions list draws a week without the per-card
 * `/hourly` fetch #598 removed.
 */
export function dayStrips(
  series: Pick<HourlySeries, 'hours' | 'readings' | 'sky' | 'utc_offset_seconds'>,
  hours: StripHours = stripHours(),
): DayStrip[] {
  return series.readings.days.map((d) => ({ local_date: d.local_date, marks: dayStrip(series, d.local_date, hours) }));
}

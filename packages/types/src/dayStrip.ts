import type { HourlySeries } from './hourly.js';
import { MEASURABLE_PRECIP_MM } from './recentPrecip.js';
import { summarizeReadings } from './readingsCopy.js';

/**
 * A day's hours as one strip of marks (WT6 UI Fix mockup, owner 2026-12-06):
 * Daily draws one per day, 7 AM to 7 PM, and the Conditions list one per crag.
 * One rule in one place, shared by the API and the client, so a crag never
 * draws two strips on two screens. Hourly's row convention holds (`weather.md`):
 * the hour that starts at the column's label, its score from the stamp at its
 * start, its rain and daylight from the stamp at its end.
 *
 * - `dark`: the sun is down for the whole hour. A flat stub whatever the score
 *   says, because nobody is reading the rock in the dark.
 * - `rain`: the ensemble mean puts measurable rain (`MEASURABLE_PRECIP_MM`) in
 *   the hour. A short blue bar.
 * - `gap`: no reading for the hour, or no row at all. A stub, never a bar a
 *   reader could take for a score (defect class 1).
 * - `score`: Crag A's score at the hour, read through `summarizeReadings`.
 */
export const STRIP_FROM_HOUR = 7;
/** The last hour drawn, inclusive: its column covers 7 to 8 PM. */
export const STRIP_TO_HOUR = 19;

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
): StripMark[] {
  const byMs = new Map<number, HourlySeries['hours'][number]>();
  for (const h of series.hours) {
    const ms = Date.parse(h.valid_at);
    if (Number.isFinite(ms)) byMs.set(ms, h);
  }
  const daylightByMs = new Map<number, boolean>();
  for (const s of series.sky?.sun ?? []) {
    const ms = Date.parse(s.valid_at);
    if (Number.isFinite(ms)) daylightByMs.set(ms, s.daylight);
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
  for (let hour = STRIP_FROM_HOUR; hour <= STRIP_TO_HOUR; hour++) {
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
    if (daylightByMs.get(ms + HOUR_MS) === false) out.push({ hour, kind: 'dark' });
    else if (rainMm !== null && rainMm >= MEASURABLE_PRECIP_MM) out.push({ hour, kind: 'rain' });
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
): DayStrip[] {
  return series.readings.days.map((d) => ({ local_date: d.local_date, marks: dayStrip(series, d.local_date) }));
}

import type { HourlySeries } from './hourly.js';
import { MEASURABLE_PRECIP_MM } from './recentPrecip.js';
import { summarizeReadings } from './readingsCopy.js';
import { CLIMB_HOURS_DEFAULT, type ClimbHours } from './preferences.js';
import { placeClockOf, wallHourAt } from './placeClock.js';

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
 *   the hour, drawn as a short blue bar in place of the score. Only with
 *   `precip: 'replace'`, the default, which `/conditions` and `/list` still send
 *   the Conditions list. On Daily it read as a near-zero score: Saturday
 *   2026-12-12 at Barn Bluff scored 100 for the day with its afternoon all blue
 *   stubs, for a trace of near-freezing precipitation (owner, 2026-12-09).
 * - With `precip: 'overlay'` (Daily) a wet hour keeps its score, or its gap,
 *   and carries `precip`: the ensemble mean in mm and whether the air is near
 *   freezing, for a mark beside the bar sized by amount.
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

/**
 * Measurable precipitation in an hour: the ensemble mean (`precip_mm_mean`) and
 * whether the air at the hour's end is at or below `NEAR_FREEZING_C`, so it may
 * fall as snow or a mix. `cold` is null when the temperature is unknown.
 */
export type StripPrecip = { mm: number; cold: boolean | null };

/**
 * 1 °C (about 34 °F): the 2 m air temperature where rain and snow are about
 * equally likely over land, a rough line that varies with humidity (Jennings
 * et al. 2018, Nature Communications). The strip says "may be snow or a mix",
 * never "snow": the hourly run carries no precipitation type.
 */
export const NEAR_FREEZING_C = 1;

export type StripMark =
  | { hour: number; kind: 'score'; score: number; precip?: StripPrecip }
  | { hour: number; kind: 'rain' }
  | { hour: number; kind: 'dark' }
  | { hour: number; kind: 'gap'; precip?: StripPrecip };

/** How a wet hour draws: a rain stub in place of its score (the API's default), or its score with the rain beside it. */
export type StripPrecipMode = 'replace' | 'overlay';

/** One day's strip, joined on the location's local date, never on position. */
export type DayStrip = { local_date: string; marks: StripMark[] };

export function dayStrip(
  series: Pick<HourlySeries, 'hours' | 'readings' | 'sky' | 'utc_offset_seconds' | 'time_zone'>,
  localDate: string,
  hours: StripHours = stripHours(),
  precip: StripPrecipMode = 'replace',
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
  const clock = placeClockOf(series);
  const startByHour = new Map<number, number>();
  for (const [ms, h] of byMs) {
    if (h.local_date !== localDate) continue;
    const hour = wallHourAt(ms, clock);
    if (hour !== null) startByHour.set(hour, ms);
  }

  const out: StripMark[] = [];
  for (let hour = hours.from; hour <= hours.to; hour++) {
    const ms = startByHour.get(hour);
    if (ms === undefined) {
      out.push({ hour, kind: 'gap' });
      continue;
    }
    const end = byMs.get(ms + HOUR_MS);
    const rainMm = end?.precip_mm_mean ?? null;
    const score = summarizeReadings({
      reading: readingByMs.get(ms) ?? null,
      window: null,
      utcOffsetSeconds: clock,
      unavailableReason: series.readings.unavailable_reason,
    }).score;
    const wet = rainMm !== null && rainMm >= MEASURABLE_PRECIP_MM;
    if (wet && precip === 'replace') {
      out.push({ hour, kind: 'rain' });
      continue;
    }
    const tempC = end?.temp_c_p50 ?? null;
    const extra = wet ? { precip: { mm: rainMm, cold: tempC === null ? null : tempC <= NEAR_FREEZING_C } } : {};
    if (score === null) out.push({ hour, kind: 'gap', ...extra });
    else out.push({ hour, kind: 'score', score, ...extra });
  }
  return out;
}

/**
 * A strip for each day the readings cover, in their order. What `/conditions`
 * and `/list` carry, so the Conditions list draws a week without the per-card
 * `/hourly` fetch #598 removed.
 */
export function dayStrips(
  series: Pick<HourlySeries, 'hours' | 'readings' | 'sky' | 'utc_offset_seconds' | 'time_zone'>,
  hours: StripHours = stripHours(),
): DayStrip[] {
  return series.readings.days.map((d) => ({ local_date: d.local_date, marks: dayStrip(series, d.local_date, hours) }));
}

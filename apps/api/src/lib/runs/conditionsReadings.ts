import type { ConditionsReadings, HourlySeries, SkyDaySummary } from '@weatherteam6/types'
import { dayStrips, readingNow, stripHours, type ClimbHours } from '@weatherteam6/types'

/**
 * **`HourlyReadings` → the today-shaped slice that rides on
 * `GET /conditions/:locationId` and the bot's conditions panel.**
 *
 * Pure, and separate from the route for the same reason every other builder in
 * this directory is: the route imports `db`, which throws at import time
 * without `DATABASE_URL`.
 *
 * It exists so that **one crag cannot carry two different numbers on two
 * screens**. The Mini App's list card reads `/conditions` and its detail screen
 * reads `/hourly`; both must be the same run of the same model, picked by the
 * same rule. Deriving "now" independently on each surface is how one screen
 * comes to show an hour the other has already moved past.
 *
 * Two things it deliberately does not do:
 *
 * - **It does not fall back to the day's best hour when the run does not reach
 *   now.** `now: null` means the model has nothing to say about this moment;
 *   substituting the best hour of the day would present the sunniest hour of a
 *   wet morning as the current reading (defect class 1).
 * - **It does not pick today by position.** `days[0]` is today in every
 *   response `buildHourlyReadings` produces today, and would silently become
 *   tomorrow the first time the window started a day late. The join is on
 *   `local_date`, exactly as the per-day score join is on `forecast_date`.
 */
/**
 * What a **non-crag** carries.
 *
 * Named rather than left as a literal in each caller, because the two things it
 * has to be right about are easy to get subtly different: the reason is
 * `not_a_climbing_location` (nothing went wrong — the reader chose this), and
 * the offset is never read, because there is no window and therefore no clock
 * time to format.
 */
export const NOT_A_CRAG_READINGS: ConditionsReadings = {
  model: null,
  rain_models: null,
  unavailable_reason: 'not_a_climbing_location',
  utc_offset_seconds: 0,
  now: null,
  today: null,
  checked_at: null,
  days: null,
  strips: null,
}

/**
 * What a crag carries when the hourly run could not be read at all.
 *
 * **Distinct from the one above, and a surface says something different for
 * each.** "Saved as a place" is a choice; "the model didn't answer" is a gap.
 */
export const READINGS_UNAVAILABLE: ConditionsReadings = {
  model: null,
  rain_models: null,
  unavailable_reason: 'model_unavailable',
  utc_offset_seconds: 0,
  now: null,
  today: null,
  checked_at: null,
  days: null,
  strips: null,
}

export function toConditionsReadings(
  series: Pick<HourlySeries, 'readings' | 'utc_offset_seconds' | 'time_zone' | 'checked_at' | 'hours' | 'sky'>,
  todayStr: string,
  now: Date,
  /** The reader's climbing hours: the strips draw them plus one hour each side (owner, 2026-12-07). */
  climbHours?: ClimbHours | null,
): ConditionsReadings {
  const { readings } = series
  return {
    model: readings.model,
    rain_models: readings.rain_models ?? null,
    rain_radar: readings.rain_radar ?? false,
    unavailable_reason: readings.unavailable_reason,
    // The location's own clock, carried with the readings rather than looked up
    // beside them — it is what the window's times are rendered against.
    utc_offset_seconds: series.utc_offset_seconds,
    time_zone: series.time_zone ?? null,
    now: readingNow(readings.hours, now.getTime()),
    today: readings.days.find((d) => d.local_date === todayStr) ?? null,
    checked_at: series.checked_at ?? null,
    // The week, for the Conditions list's day picker and strips (owner, 2026-12-06).
    days: readings.days,
    strips: dayStrips(series, stripHours(climbHours ?? undefined)),
  }
}

/**
 * **Today's sky word for `Conditions.sky_today`**, from the same series the
 * readings were sliced from, so the list card's glyph and the crag screen's
 * Today chart read one run (#598: the card used to fetch all of `/hourly` for
 * it). Joined on the date, never on array position. Null when the series has
 * no sky block, does not reach today, or any of today's daylight hours is a
 * gap — the missing hour could be the only sunny one.
 */
export function skyToday(series: Pick<HourlySeries, 'sky'>, todayStr: string): SkyDaySummary | null {
  return series.sky?.days.find((d) => d.local_date === todayStr)?.summary ?? null
}

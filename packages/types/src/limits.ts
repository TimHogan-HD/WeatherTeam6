/**
 * Limits on what one account can hold (owner's go-ahead 2026-12-22). The API
 * refuses past them and the forms say so first. **Neither is applied to what is
 * already stored**: an account over the location limit keeps every place and
 * cannot add another, and a longer trip keeps opening and saving.
 */

/** Every saved place is read by the list and collected by the scheduled jobs. */
export const MAX_LOCATIONS_PER_USER = 100

/** First and last day included. A trip's screens read every one of its days. */
export const MAX_TRIP_DAYS = 60

export const TRIP_TOO_LONG = `A trip can be at most ${MAX_TRIP_DAYS} days.`

const DAY_MS = 86_400_000

type TripDates = { startDate: string; endDate: string }

/** Days in a trip, both ends included. Takes real `YYYY-MM-DD` dates in order. */
export function tripDayCount({ startDate, endDate }: TripDates): number {
  return Math.round((Date.parse(endDate) - Date.parse(startDate)) / DAY_MS) + 1
}

/**
 * Whether these dates are over the limit. `saved` is the trip being edited: one
 * already over it may be renamed, moved or shortened, and never lengthened.
 */
export function tripTooLong(dates: TripDates, saved: TripDates | null = null): boolean {
  const allowed = saved === null ? MAX_TRIP_DAYS : Math.max(MAX_TRIP_DAYS, tripDayCount(saved))
  return tripDayCount(dates) > allowed
}

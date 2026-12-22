import { isTimeZone } from '@weatherteam6/types'

/**
 * The place's IANA zone, kept with a stored run in `weather_runs.raw`, the one
 * unused column that could hold it without a migration. `utc_offset_seconds`
 * cannot stand in for it: that is one offset for the whole run, an hour off
 * past a clock change.
 */
export function zoneColumn(timeZone: string | null): { timezone: string } | null {
  return timeZone === null ? null : { timezone: timeZone }
}

/** `jsonb` is `unknown` to the driver. Null for a run stored without a zone, and its one offset is then used. */
export function zoneFromColumn(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null) return null
  const zone = (raw as { timezone?: unknown }).timezone
  return isTimeZone(zone) ? zone : null
}

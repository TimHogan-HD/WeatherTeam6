import type { ForecastSnapshot } from '@weatherteam6/types'

export type ForecastWindow = 'pre' | 'early' | 'decision'

/**
 * Labels a day by how far out it is: under 7 days is the full decision window,
 * 7-14 is low-confidence, past 14 is the outlook's far end. There are no climate
 * normals (`.claude/rules/scoring.md` § State machine). Computed at read time from the date pair, never stored.
 *
 * Lives here rather than in a route file so the labelling is testable apart
 * from GET /forecast/:locationId.
 */
export function forecastWindow(forecastDate: string, todayStr: string): ForecastWindow {
  const today = new Date(todayStr + 'T00:00:00Z')
  const forecast = new Date(forecastDate + 'T00:00:00Z')
  const daysOut = Math.round((forecast.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
  if (daysOut > 14) return 'pre'
  if (daysOut >= 7) return 'early'
  return 'decision'
}

/**
 * Drop past days, order ascending, and label each with its window.
 *
 * Weather only. The five-component score that used to be merged in here was
 * retired in scoring Phase 5b (2026-10-01): a day's score on screen is Crag A's,
 * from the hourly readings (`dayRepresentative`), never this response.
 */
export function toWindowedForecast(snapshots: ForecastSnapshot[], todayStr: string): ForecastSnapshot[] {
  return snapshots
    .filter((s) => s.forecast_date >= todayStr)
    .sort((a, b) => a.forecast_date.localeCompare(b.forecast_date))
    .map((s) => ({ ...s, window: forecastWindow(s.forecast_date, todayStr) }))
}

import type { HourlySample } from '@weatherteam6/types'

export const HOUR_MS = 3_600_000
export const AHEAD_HOURS = 48

/**
 * The Precip tab's next 48 hours (WT6 UI Fix mockup, owner 2026-12-06): the
 * hours whose rain is still to fall. Rain and its chance are stamped at the end
 * of the hour they cover (`weather.md`), so the hour in progress is the one
 * stamped after now, and the last is 48 hours on.
 */
export function hoursAhead(hours: readonly HourlySample[], nowMs: number): HourlySample[] {
  return hours.filter((h) => {
    const t = Date.parse(h.valid_at)
    return Number.isFinite(t) && t > nowMs && t <= nowMs + AHEAD_HOURS * HOUR_MS
  })
}

export type Next48Figures = {
  /** The likeliest hour's chance and that hour's stamp; null when no hour has a chance. */
  highest: { pct: number; stampMs: number } | null
  /** The ensemble mean summed (the only precipitation figure that adds up); null if any hour is unread. */
  totalMm: number | null
  /** The wettest hour's mean; null when no hour has an amount. */
  wettestMm: number | null
}

/**
 * The three figures over the chart. A total over hours with a gap is withheld,
 * never the sum of the rest, which would read as a forecast of less rain.
 */
export function next48Figures(hours: readonly HourlySample[]): Next48Figures {
  let highest: Next48Figures['highest'] = null
  let wettestMm: number | null = null
  let totalMm: number | null = hours.length === 0 ? null : 0
  for (const h of hours) {
    const t = Date.parse(h.valid_at)
    if (h.precip_chance_pct !== null && Number.isFinite(t) && (highest === null || h.precip_chance_pct > highest.pct)) {
      highest = { pct: h.precip_chance_pct, stampMs: t }
    }
    if (h.precip_mm_mean === null) {
      totalMm = null
    } else {
      if (totalMm !== null) totalMm += h.precip_mm_mean
      wettestMm = wettestMm === null ? h.precip_mm_mean : Math.max(wettestMm, h.precip_mm_mean)
    }
  }
  // An hour missing from the run is a gap too: 48 stamps or no total.
  if (totalMm !== null && hours.length < AHEAD_HOURS) totalMm = null
  return { highest, totalMm, wettestMm }
}

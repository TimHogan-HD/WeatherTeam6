import { CLIMB_HOURS_DEFAULT } from '@weatherteam6/types'
import { DEFAULT_WINDOW_MIN_SCORE } from '../lib/runs/hourlyReadings.js'
import { evaluateCragA, type CragAHour, type CragAOptions } from '../lib/scoring/cragModel.js'
import type { WeatherHour } from '../lib/scoring/hourlyConditions.js'

/**
 * **What a short history forgets, replayed** (#787 item 2). The pure half of
 * `compare:ice-history`: the walk reads a crag at "now" from `trailingHours` of
 * history, as production does, and from the whole season behind it. Where the
 * short read is drier than the long one, the history's length is what said so:
 * most often, in winter, ice whose storm has scrolled out of the week.
 */

export type IceEpisode = {
  /** The first and last replayed "now" of a run of Good-on-not-Good steps. */
  from: string
  to: string
  /** The worst of each read over the run: the long read's highest score, the short read's lowest. */
  longMax: number
  shortMin: number
  /** Air at the first step, °C. */
  airC: number | null
}

export type IceTally = {
  /** Replayed "now"s where both reads had a rock level. */
  n: number
  /** The short read Dry, the long read not. */
  dryOnWet: number
  /** Inside the climbing hours, both scored: how many, and how many read Good short and under Good long. */
  climbN: number
  goodOnNotGood: number
  /** Of those, how many with air at or below 0 °C at that hour. */
  goodOnNotGoodFrozen: number
  /** The reverse: the short read wetter than the long one (the assumed soak's withholding). */
  wetterShort: number
  episodes: IceEpisode[]
}

const ORDER = { wet: 0, drying: 1, dry: 2 } as const

export type ReplayOptions = {
  /** Hours of history behind each "now": production's `TRAILING_DAYS` × 24. */
  trailingHours: number
  stepHours: number
  /** No "now" before this index, so the long read has a season behind it. */
  leadHours: number
  utcOffsetSeconds: number
}

export function replayIceHistory(hours: readonly WeatherHour[], crag: CragAOptions, opts: ReplayOptions): IceTally {
  const long = evaluateCragA(hours, crag)
  const tally: IceTally = { n: 0, dryOnWet: 0, climbN: 0, goodOnNotGood: 0, goodOnNotGoodFrozen: 0, wetterShort: 0, episodes: [] }
  const ep: { open: IceEpisode | null } = { open: null }
  const close = () => {
    if (ep.open !== null) tally.episodes.push(ep.open)
    ep.open = null
  }
  for (let t = Math.max(opts.leadHours, opts.trailingHours); t < hours.length; t += opts.stepHours) {
    const shortRun = evaluateCragA(hours.slice(t - opts.trailingHours, t + 1), crag)
    const s: CragAHour | undefined = shortRun[shortRun.length - 1]
    const l: CragAHour | undefined = long[t]
    const a = s?.rock?.level
    const b = l?.rock?.level
    if (s === undefined || l === undefined || a === undefined || b === undefined) {
      close()
      continue
    }
    tally.n++
    if (a === 'dry' && b !== 'dry') tally.dryOnWet++
    if (ORDER[a] < ORDER[b]) tally.wetterShort++

    const localHour = new Date(Date.parse(l.valid_at) + opts.utcOffsetSeconds * 1000).getUTCHours()
    const climbing = localHour >= CLIMB_HOURS_DEFAULT.first && localHour <= CLIMB_HOURS_DEFAULT.last
    if (!climbing || s.score === null || l.score === null) {
      close()
      continue
    }
    tally.climbN++
    const good = s.score >= DEFAULT_WINDOW_MIN_SCORE && l.score < DEFAULT_WINDOW_MIN_SCORE
    if (!good) {
      close()
      continue
    }
    tally.goodOnNotGood++
    const air = hours[t]?.air_temp_c ?? null
    if (air !== null && air <= 0) tally.goodOnNotGoodFrozen++
    if (ep.open === null) ep.open = { from: l.valid_at, to: l.valid_at, longMax: l.score, shortMin: s.score, airC: air }
    else {
      ep.open.to = l.valid_at
      ep.open.longMax = Math.max(ep.open.longMax, l.score)
      ep.open.shortMin = Math.min(ep.open.shortMin, s.score)
    }
  }
  close()
  return tally
}

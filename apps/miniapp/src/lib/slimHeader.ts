import {
  EM_DASH,
  cToF,
  readingNow,
  summarizeReadings,
  type ForecastSnapshot,
  type HourlyReading,
  type HourlySample,
  type UtcOffset,
} from '@weatherteam6/types'
import type { DetailTab } from '../components/DetailView.js'
import { formatLocalHour } from './format.js'
import { formatWeekday } from './forecast.js'
import { dayChance, dayTitle, scoredDays, type DayReadings, type NextDay } from './overview.js'
import { hourAir } from './hourlyRows.js'

/**
 * The slim header's figure: the key number of the tab under it, beside the
 * crag's name (`docs/handoffs/miniapp-hybrid-transition-v1.md`, owner
 * 2026-10-19). Overview has none of its own: the hero is its header.
 */
export type SlimFigure = {
  /** Rounded. `null` renders a dash — a gap, never a 0. */
  value: number | null
  unit: '%' | '°' | null
  /** What the figure is, under it: `best day`, `chance today`. */
  label: string
  /** How it is coloured: by the score's rung, as rain, or as plain ink. */
  tone: 'score' | 'rain' | 'plain'
  /** The line under the name: labelled values, never a sentence. `null` when there is nothing to say. */
  line: string | null
}

export type SlimInputs = {
  isClimbingLocation: boolean
  forecast: readonly ForecastSnapshot[] | undefined
  /** The location's local today, from the forecast's `is_today`. */
  todayDate: string | null
  /**
   * The day scores, through `summarizeReadings` as everywhere else.
   * `null` for a city and while `/hourly` is in flight.
   */
  readings: DayReadings | null
  /** The hourly run's hours; empty while it loads. */
  hours: readonly HourlySample[]
  /** The day open on Hourly. */
  selectedDate: string | null
  /** The hour Hourly is reading, epoch ms: the scrub, or its default. `null` while `/hourly` loads. */
  readMs: number | null
  /** The hourly readings, joined to `hours` on `valid_at`. Empty for a city and while `/hourly` loads. */
  hourReadings: readonly HourlyReading[]
  /** The hourly run's, for the read hour's clock. `null` while `/hourly` loads. */
  utcOffsetSeconds: UtcOffset | null
  nowMs: number
}

/**
 * Daily: the best day ahead by its score. Hourly: the hour the charts are
 * reading, its score alone. Precip: today's highest hourly
 * chance of rain. Crag: the score of the hour it is, named by that hour (audit
 * decision 9, 2026-12-22; it was the air above its dew point, a figure no
 * climber reads and no score uses). A city has no score, so its Daily carries the day's high and
 * its Hourly the hour's air temperature.
 */
export function slimFigure(tab: Exclude<DetailTab, 'overview'>, i: SlimInputs): SlimFigure {
  switch (tab) {
    case 'daily':
      return i.isClimbingLocation ? bestDay(i) : dayHigh(i, i.todayDate, 'high today')
    case 'hourly':
      return hourRead(i)
    case 'precip':
      return {
        value: i.todayDate === null ? null : dayChance(i.hours, i.todayDate),
        unit: '%',
        label: 'chance today',
        tone: 'rain',
        line: null,
      }
    case 'crag':
      return scoreNow(i)
  }
}

function rowsFrom(i: SlimInputs, fromDate: string | null): ForecastSnapshot[] {
  if (i.forecast === undefined || fromDate === null) return []
  return [...i.forecast]
    .filter((row) => row.forecast_date >= fromDate)
    .sort((a, b) => a.forecast_date.localeCompare(b.forecast_date))
}

/** The mockup's `Sunday · good 9a–12p · Dry`: the weekday, its good hours and its Dryness. */
function dayLine(day: NextDay): string {
  const weekday = day.title.split(' · ')[0] ?? day.title
  const span = day.span === null ? null : day.span === 'None' ? 'no good hours' : `good ${day.span.toLowerCase()}`
  return [weekday, span, day.dryness].filter((s): s is string => s !== null).join(' · ')
}

/** The highest-scoring day from today on; the earlier of two that tie. */
function bestDay(i: SlimInputs): SlimFigure {
  let best: (NextDay & { score: number }) | null = null
  for (const day of scoredDays(rowsFrom(i, i.todayDate), i.readings)) {
    if (day.score !== null && (best === null || day.score > best.score)) best = { ...day, score: day.score }
  }
  return {
    value: best?.score ?? null,
    unit: null,
    label: 'best day',
    tone: 'score',
    line: best === null ? null : dayLine(best),
  }
}

/** How far the nearest reading may sit from now and still be called now. */
const NOW_TOLERANCE_MS = 90 * 60_000

/**
 * The hour the Hourly charts are reading: its score. No line of figures (owner,
 * 2026-10-20): each chart names the hour's own in its chip, so the name is the
 * header's headline.
 *
 * A city has no score, so its figure is the hour's air temperature, the one
 * the tab under it prints (`hourAir`).
 */
function hourRead(i: SlimInputs): SlimFigure {
  const sample = i.readMs === null ? undefined : i.hours.find((h) => Date.parse(h.valid_at) === i.readMs)
  const offset = i.utcOffsetSeconds
  if (sample === undefined || offset === null || i.readMs === null) {
    return { value: null, unit: null, label: 'hour', tone: i.isClimbingLocation ? 'score' : 'plain', line: null }
  }
  const day = sample.local_date === i.todayDate ? 'Today' : formatWeekday(sample.local_date)
  const label = `${day} ${formatLocalHour(i.readMs, offset) ?? EM_DASH}`
  if (!i.isClimbingLocation) {
    return {
      value: hourAir(sample).tempF,
      unit: '°',
      label,
      tone: 'plain',
      line: null,
    }
  }
  const reading = i.hourReadings.find((r) => r.valid_at === sample.valid_at) ?? null
  const score = i.readings === null ? null : hourScore(reading, offset)
  return { value: score, unit: null, label, tone: 'score', line: null }
}

function dayHigh(i: SlimInputs, date: string | null, label: string): SlimFigure {
  const row = date === null ? undefined : i.forecast?.find((r) => r.forecast_date === date)
  const high = row?.temp_c_max ?? null
  return {
    value: high === null ? null : Math.round(cToF(high)),
    unit: '°',
    label,
    tone: 'plain',
    line: row === undefined ? null : dayTitle(row.forecast_date),
  }
}

/**
 * The score of the hour it is, for the Crag tab: Overview's own hour
 * (`readingNow`), labelled with its clock time, because an hour's score may
 * head a screen only beside the hour it is (`scoring.md`). No line: the Rock
 * card directly under the header says the Dryness (2026-12-06). No hour near
 * now, or an hour without a score, is a gap.
 */
function scoreNow(i: SlimInputs): SlimFigure {
  const reading = readingNow(i.hourReadings, i.nowMs)
  const offset = i.utcOffsetSeconds
  if (reading === null || offset === null || Math.abs(Date.parse(reading.valid_at) - i.nowMs) > NOW_TOLERANCE_MS) {
    return { value: null, unit: null, label: 'score now', tone: 'score', line: null }
  }
  const at = formatLocalHour(Date.parse(reading.valid_at), offset) ?? EM_DASH
  return { value: hourScore(reading, offset), unit: null, label: `score at ${at}`, tone: 'score', line: null }
}

/** One hour's score through `summarizeReadings`, as every surface reads it. */
function hourScore(reading: HourlyReading | null, offset: UtcOffset): number | null {
  return summarizeReadings({ reading, window: null, utcOffsetSeconds: offset, unavailableReason: null }).score
}

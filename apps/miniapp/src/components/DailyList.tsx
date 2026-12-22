import type { CSSProperties, ReactNode } from 'react'
import { colorsV2 } from '@weatherteam6/design/tokens'
import { EM_DASH, dayStrip, spanPrecipNoun, stripHours, sunDayHours, type ClimbHours, type ForecastSnapshot, type HourlySample, type HourlySeries, type SkyDay, type UtcOffset } from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton, sectionV2 } from '../theme/styles.js'
import { formatTempDeg } from '../lib/format.js'
import { findToday } from '../lib/forecast.js'
import { scoredDays, shortDay, type DayReadings } from '../lib/overview.js'
import { scoreRampColor } from './charts/chartStyle.js'
import { DayStrip } from './charts/DayStrip.js'
import { StripKey, StripScale } from './charts/StripKey.js'
import { localHour, markScore } from '../lib/listWeek.js'
import { Sect } from './charts/liquid.js'
import { AboutNote } from './AboutNote.js'
import { HIGH_LOW_COLUMN, HighLow, highLowSpoken } from './HighLow.js'
import { dayLowReason, type DayReasonTone } from '../lib/dayReason.js'

/**
 * The Daily tab's **Seven days** list (owner, 2026-11-24: mockup
 * `docs/handoffs/design-mockups/daily-card-text.html`, score placement B with the
 * stat row). A day is two lines: its short name and date, the low and high on a
 * bar shared by the week, and the chance of rain; under them a row of labelled
 * stats — Score, Good, Rock, Sun. The score is the only colour on a row. No sky
 * icon, wind, rain amount or model dots (owner, 2026-11-24).
 *
 * Rows open that day in the Hourly tab. A day the hourly response cannot draw
 * is not tappable: `onSelectDay` is omitted for it rather than opening an
 * empty drill-down.
 */

/** The hour now on the crag's clock, when it is a scored hour of the strip; otherwise none is lit. */
function litHour(marks: ReturnType<typeof dayStrip>, utcOffsetSeconds: UtcOffset): number | null {
  const h = localHour(Date.now(), utcOffsetSeconds)
  return markScore(marks, h) === null ? null : h
}

/**
 * The day's chance of rain at its likeliest hour, 0-100, or `null`.
 *
 * **The peak, and it is labelled as a share of the runs rather than as a daily
 * probability.** `precip_chance_pct` is `members_wet / member_count` for one
 * hour; the chance of rain *at some point* in a day is a larger number that
 * nothing in the response computes, because different members can be wet in
 * different hours. Taking the maximum is the closest honest figure and it is
 * never an overstatement.
 */
export function dayRainChance(
  hours: readonly HourlySample[],
  localDate: string,
): number | null {
  const chances = hours
    .filter((h) => h.local_date === localDate)
    .map((h) => h.precip_chance_pct)
    .filter((v): v is number => v !== null)
  return chances.length === 0 ? null : Math.round(Math.max(...chances))
}

/** What the rows are, said once under them. */
const FOOT_SCORE =
  'A day score is the worst hour of the best three-hour run inside your climbing hours (8 AM to 6 PM unless you change them on Profile); today counts only hours still ahead.'
const FOOT_BAR = 'The bar spans each day from low to high, on one scale for the week.'
/** Snow is not rain (owner, 2026-12-12): the noun is the week's, from the models' split. */
const footChance = (noun: string) => `Chance of ${noun} is the highest hourly share of wet ensemble members.`
const FOOT_TAP = 'Tap a day for its hours.'
const FOOT_STRIP =
  'Each strip is the day\u2019s climbing hours, an hour either side: the fill is the hour\u2019s score, and an empty bar is no reading. A tick above an hour is the forecasts\u2019 average rain or snow in it: short under 0.04 in, taller to 0.16 in, tallest above. A pale tick means the air is near freezing (34 \u00b0F or colder), so it may fall as snow or a mix; grey where the temperature is unknown.'

/** "7 AM to 7 PM": a strip's first and last hour. */
function spanWords(span: { from: number; to: number }): string {
  const word = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`
  return `${word(span.from)} to ${word(span.to)}`
}
const FOOT_SUN = 'Sun is the hours of bright sunshine.'
/** The low day's words (owner, 2026-12-15): the model's own causes, never a size. */
const FOOT_REASON =
  'Under 60, Reason names what costs the day most at its scored hour; rain is named only when it falls in your climbing hours.'

/** Each cause in the colour the app already gives it (owner, 2026-12-16: "colors should match the reason"). */
const REASON_COLOR: Record<DayReasonTone, string> = {
  rain: colorsV2.rainAmount, // the strip's rain tick
  wet: colorsV2.rainMark,
  drying: colorsV2.soil,
  snow: colorsV2.precipSnow, // the strip's near-freezing tick
  heat: colorsV2.tempBarWarm, // the warm end of the low–high bar
  cold: colorsV2.tempBarCool, // its cool end
  humid: colorsV2.humidity,
}

/**
 * The note under the rows: the score's rule only where scores show, the sun's
 * meaning only where it shows, and "tap" only where a row opens.
 */
export function dailyFoot(scored: boolean, tappable: boolean, sun = false, strip = false, noun = 'rain'): string {
  return [strip ? FOOT_STRIP : null, scored ? FOOT_SCORE : null, strip && scored ? FOOT_REASON : null, strip ? null : FOOT_BAR, strip ? null : footChance(noun), sun ? FOOT_SUN : null, tappable ? FOOT_TAP : null]
    .filter((s) => s !== null)
    .join(' ')
}

export type DailyListProps = {
  days: readonly ForecastSnapshot[]
  /**
   * The per-day readings and alert state the score is read from, through
   * `summarizeReadings`. `null` for a city and while `/hourly` is in flight —
   * all of which draw rows with no Score, Good or Rock.
   */
  readings: DayReadings | null
  /** The hourly run's hours, for each day's chance of rain. Empty while the query is in flight or failed. */
  hours: readonly HourlySample[]
  /** The hourly response's sky days, for each day's sun. A day absent here shows the gap mark. */
  sky: readonly SkyDay[]
  /** Opens a day in the Hourly tab. Omitted when there is no hourly data at all. */
  onSelectDay?: (localDate: string) => void
  /** The dates the hourly response can actually draw. Omit when `onSelectDay` is omitted. */
  drawableDates?: ReadonlySet<string>
  /**
   * The hourly response, for a crag's hour strips. A row draws its strip only
   * with this and `readings`; without them (a city, a response in flight) it
   * keeps the low–high bar and the chance of rain.
   */
  series?: HourlySeries | null
  /**
   * The reader's climbing hours (Profile). The strips draw them plus one hour
   * each side (owner, 2026-12-07); the default 8 AM to 6 PM draws 7 AM to 7 PM.
   */
  climbHours?: ClimbHours
}

/** One fixed name column, so every day's temperature track starts and ends at the same x: one scale down the list. */
const rowGrid: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '104px minmax(0, 1fr) 48px',
  columnGap: '12px',
  rowGap: '10px',
  alignItems: 'center',
  padding: '16px 0',
  borderBottom: `1px solid ${colorsV2.line}`,
  textAlign: 'left',
}

/** A crag's row: the day, its hours, its high and low, its score; the stats line runs under the strip and score. */
const stripGrid: CSSProperties = {
  ...rowGrid,
  gridTemplateColumns: `58px minmax(0, 1fr) ${HIGH_LOW_COLUMN} 40px`,
  // The strip close to its stats line (owner, 2026-12-07: dead space around the charts), with
  // room between days now the page has it (owner, 2026-12-07: "can be more spread out").
  rowGap: '6px',
  padding: '14px 0',
}

/** One stat in a strip row's line: its label in the line's colour, its value brighter. */
function StripStat({ label, data, gap = false, children }: { label: string; data: string; gap?: boolean; children: ReactNode }) {
  return (
    <span style={{ whiteSpace: 'nowrap' }}>
      {label} <span {...{ [data]: gap ? 'gap' : '' }} style={{ color: colorsV2.txt1, fontWeight: 600 }}>{children}</span>
    </span>
  )
}

/** "Today" or the short weekday — "Wed" — and the date beside it, "Oct 21". */
export function dayHeading(isoDate: string, todayDate: string): { name: string; date: string } {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (y === undefined || m === undefined || d === undefined || ![y, m, d].every(Number.isFinite)) {
    return { name: isoDate, date: '' }
  }
  const at = new Date(Date.UTC(y, m - 1, d))
  return { name: shortDay(isoDate, todayDate), date: at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) }
}

/** A label over its value. Spans, not a `dl`: a row can be a `<button>`, which holds phrasing content only. */
function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <span style={typeV2.dailyStatLabel}>{label}</span>
      {children}
    </span>
  )
}

export function DailyList({ days, readings, hours, sky, onSelectDay, drawableDates, series = null, climbHours }: DailyListProps) {
  const rows = [...days].sort((a, b) => a.forecast_date.localeCompare(b.forecast_date))
  // Joined on the date inside `scoredDays`, never on position.
  const scored = new Map(scoredDays(rows, readings).map((d) => [d.local_date, d]))
  // An older API's sky days carry no sun fields: then no row has a Sun stat rather than a gap mark.
  const sunShown = sky.some((d) => d.sun_windows !== undefined)
  const sunByDate = new Map(sky.filter((d) => d.sun_windows !== undefined).map((d) => [d.local_date, sunDayHours(d)]))
  const todayDate = findToday(rows)?.forecast_date ?? ''
  const crag = readings !== null
  // A crag's row is the WT6 UI Fix mockup's (owner, 2026-12-06): the day's hours as a
  // strip and its score beside them, one line of stats under. A city keeps its weather row.
  const strips = crag && series !== null
  // Columns across the full width, the same on every row, so each stat sits under the one above it.
  // Sun gets the most room: "forecasts differ" stays on one line under its range from about 400 px.
  const statColumns = [crag ? '0.7fr 1fr 0.8fr' : null, sunShown ? '1.3fr' : null].filter((c) => c !== null).join(' ')

  // One scale for the week, so a bar's place says how warm the day is against the others.
  const temps = rows.flatMap((d) => [d.temp_c_min, d.temp_c_max]).filter((v): v is number => v !== null)
  const lo = temps.length === 0 ? 0 : Math.min(...temps)
  const span = temps.length === 0 ? 1 : Math.max(...temps) - lo || 1
  const pct = (c: number) => ((c - lo) / span) * 100
  const hoursSpan = stripHours(climbHours)
  return (
    <section style={sectionV2}>
      <Sect title="Seven days" aside={strips ? (onSelectDay === undefined ? spanWords(hoursSpan) : 'tap a day for its hours') : `low–high · chance of ${spanPrecipNoun(hours.map((h) => h.precip_kind))}`} />
      {strips ? (
        <>
          {/* What a bar is (owner, 2026-12-07: no key for the colours, nothing saying which hour a bar is). */}
          <StripKey precip="lane" style={{ margin: '0 0 12px' }} />
          <div style={{ ...stripGrid, padding: '0 0 2px', borderBottom: 'none' }}>
            <span />
            <StripScale span={hoursSpan} />
            <span style={{ ...typeV2.daySmall, textAlign: 'right' }}>high/low</span>
            <span />
          </div>
        </>
      ) : null}
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {rows.map((day, i) => {
          const d = scored.get(day.forecast_date)
          if (d === undefined) return null
          const open = onSelectDay !== undefined && drawableDates?.has(day.forecast_date) === true ? () => onSelectDay(day.forecast_date) : null
          const sun = sunShown ? (sunByDate.get(day.forecast_date) ?? { value: EM_DASH, gap: true, differ: false }) : null
          const chance = dayRainChance(hours, day.forecast_date)
          const dayNoun = spanPrecipNoun(hours.filter((h) => h.local_date === day.forecast_date).map((h) => h.precip_kind))
          const { name, date } = dayHeading(day.forecast_date, todayDate)
          // Each row rises a step after the one above, and its bar grows out after it.
          const step = { '--wt6-i': i } as CSSProperties
          const bar =
            day.temp_c_min === null || day.temp_c_max === null ? null : (
              <i
                className="wt6-grow-x"
                style={{
                  ...step,
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${pct(day.temp_c_min).toFixed(1)}%`,
                  right: `${(100 - pct(day.temp_c_max)).toFixed(1)}%`,
                  borderRadius: '3px',
                  background: `linear-gradient(90deg, ${colorsV2.tempBarCool}, ${colorsV2.tempBarWarm})`,
                }}
              />
            )
          const marks = series === null ? [] : dayStrip(series, day.forecast_date, hoursSpan, 'overlay')
          // Under 60, what costs the day its points, in the model's own causes (owner, 2026-12-15).
          const reason =
            readings === null
              ? null
              : dayLowReason({
                  score: d.score,
                  day: readings.days.find((r) => r.local_date === day.forecast_date) ?? null,
                  marks,
                  hours,
                  climbHours,
                  utcOffsetSeconds: readings.utcOffsetSeconds,
                })
          const showReason = d.score === null ? null : reason
          const stripContent = !strips || series === null ? null : (
            <>
              {/* Beside both lines, so the strip and its stats sit together with no gap between (owner, 2026-12-07). */}
              <span style={{ gridRow: '1 / span 2', display: 'flex', flexDirection: 'column', minWidth: 0, whiteSpace: 'nowrap' }}>
                <span style={typeV2.dailyDay}>{name}</span>
                <span style={typeV2.statLabel}>{date}</span>
              </span>
              {/* Sweeps in from its first hour after its row, as the temperature bar grew from its low end. */}
              <span className="wt6-grow-x" style={{ ...step, display: 'block', alignSelf: 'end' }}>
                {/* The Conditions card's strip (owner, 2026-12-07), meters (look B), with
                    today's current hour lit as the card lights it. */}
                <DayStrip
                  marks={marks}
                  height={22}
                  precipLane
                  hourTicks={3}
                  selectedHour={day.forecast_date === todayDate && readings !== null ? litHour(marks, readings.utcOffsetSeconds) : null}
                />
              </span>
              <HighLow highC={day.temp_c_max} lowC={day.temp_c_min} style={{ alignSelf: 'end', lineHeight: '30px' }} />
              <b
                data-day-score=""
                style={{
                  ...typeV2.dailyStatScore,
                  alignSelf: 'end',
                  textAlign: 'right',
                  fontVariantNumeric: 'tabular-nums',
                  color: d.score === null ? colorsV2.txtMuted : scoreRampColor(d.score),
                }}
              >
                {d.score ?? EM_DASH}
              </b>
              {/* One row, always (owner, 2026-12-16): clipped rather than wrapped on a phone narrower than the design's. */}
              <span style={{ ...typeV2.statLabel, gridColumn: '2 / -1', alignSelf: 'start', color: colorsV2.txtTab, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
                <StripStat label="Good" data="data-day-good">{d.score === null ? EM_DASH : (d.span ?? EM_DASH)}</StripStat>
                {' · '}
                <StripStat label="Rock" data="data-day-rock">{d.dryness ?? EM_DASH}</StripStat>
                {sun === null ? null : (
                  <>
                    {' · '}
                    <StripStat label="Sun" data="data-day-sun" gap={sun.gap}>{sun.value}</StripStat>
                    {/* A reason takes this room so the line never wraps (owner, 2026-12-16); the range still shows the spread. */}
                    {sun.differ && showReason === null ? ', forecasts differ' : ''}
                  </>
                )}
                {showReason === null ? null : (
                  <>
                    {' · '}
                    {/* Labelled like the stats before it (owner, 2026-12-15), in its cause's colour (2026-12-16). */}
                    Reason{' '}
                    <span data-day-reason="" data-day-reason-tone={showReason.tone} style={{ color: REASON_COLOR[showReason.tone], fontWeight: 600 }}>
                      {showReason.words}
                    </span>
                  </>
                )}
              </span>
            </>
          )
          const content = (
            <>
              <span style={{ display: 'flex', alignItems: 'baseline', gap: '8px', whiteSpace: 'nowrap', minWidth: 0 }}>
                <span style={typeV2.dailyDay}>{name}</span>
                <span style={typeV2.dailyDate}>{date}</span>
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px', ...typeV2.dailyFigure, fontVariantNumeric: 'tabular-nums' }}>
                <span style={{ width: '38px', textAlign: 'right', color: colorsV2.txtMuted }}>{formatTempDeg(day.temp_c_min)}</span>
                <span style={{ position: 'relative', flex: '1 1 auto', height: '6px', borderRadius: '3px', background: colorsV2.tempBarTrack }}>
                  {bar}
                </span>
                <span style={{ width: '38px', color: colorsV2.txt1 }}>{formatTempDeg(day.temp_c_max)}</span>
              </span>
              <span
                style={{
                  ...typeV2.dailyFigure,
                  textAlign: 'right',
                  fontVariantNumeric: 'tabular-nums',
                  // A dry day's 0% steps back so a wet one stands out; it is still printed.
                  ...(chance === 0 ? { color: colorsV2.txtTab, fontWeight: 500 } : {}),
                }}
              >
                {chance === null ? EM_DASH : `${chance}%`}
              </span>
              {statColumns === '' ? null : (
                <span style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: statColumns, columnGap: '12px' }}>
                  {crag ? (
                    <>
                      <Stat label="Score">
                        <b
                          data-day-score=""
                          style={{
                            ...typeV2.dailyStatScore,
                            fontVariantNumeric: 'tabular-nums',
                            color: d.score === null ? colorsV2.txtMuted : scoreRampColor(d.score),
                          }}
                        >
                          {d.score ?? EM_DASH}
                        </b>
                      </Stat>
                      <Stat label="Good">
                        {/* An unread day reads a window of "None" from `summarizeReadings`: unknown, not no good hours. */}
                        <span data-day-good="" style={typeV2.dailyStatValue}>{d.score === null ? EM_DASH : (d.span ?? EM_DASH)}</span>
                      </Stat>
                      <Stat label="Rock">
                        <span data-day-rock="" style={typeV2.dailyStatValue}>{d.dryness ?? EM_DASH}</span>
                      </Stat>
                    </>
                  ) : null}
                  {sun === null ? null : (
                    <Stat label="Sun">
                      <span data-day-sun={sun.gap ? 'gap' : ''} style={typeV2.dailyStatValue}>{sun.value}</span>
                      {sun.differ ? <span style={typeV2.dailyStatLabel}>forecasts differ</span> : null}
                    </Stat>
                  )}
                </span>
              )}
            </>
          )
          const spoken = stripContent !== null
            ? `${[name, date].filter((s) => s !== '').join(' ')}: ${d.score === null ? 'no score' : `score ${d.score}`}, ${highLowSpoken(day.temp_c_max, day.temp_c_min)}${d.score === null || d.span === null ? '' : d.span === 'None' ? ', no good hours' : `, good ${d.span}`}${d.dryness === null ? '' : `, rock ${d.dryness}`}${sun === null ? '' : sun.gap ? ', sun unknown' : `, sun ${sun.value}${sun.differ ? ', forecasts differ' : ''}`}${reason === null ? '' : `, held back by ${reason.words.toLowerCase()}`}`
            : `${[name, date].filter((s) => s !== '').join(' ')}: ${!crag ? '' : d.score === null ? 'no score, ' : `score ${d.score}, `}low ${formatTempDeg(day.temp_c_min)}, high ${formatTempDeg(day.temp_c_max)}, ${chance === null ? `chance of ${dayNoun} unknown` : `${chance}% chance of ${dayNoun}`}${!crag || d.score === null || d.span === null ? '' : d.span === 'None' ? ', no good hours' : `, good ${d.span}`}${!crag || d.dryness === null ? '' : `, rock ${d.dryness}`}${sun === null ? '' : sun.gap ? ', sun unknown' : `, sun ${sun.value}${sun.differ ? ', forecasts differ' : ''}`}`
          const grid = stripContent === null ? rowGrid : stripGrid
          const style = { ...step, ...(i === rows.length - 1 ? { ...grid, borderBottom: 'none' } : grid) }
          const body = stripContent ?? content
          return open === null ? (
            <div key={day.forecast_date} className="wt6-rise" style={style}>
              {body}
            </div>
          ) : (
            <button
              key={day.forecast_date}
              type="button"
              onClick={open}
              aria-label={spoken}
              className="wt6-rise"
              style={{ ...bareButton, ...style }}
            >
              {body}
            </button>
          )
        })}
      </div>
      <AboutNote label="About these days">
        {dailyFoot(crag, onSelectDay !== undefined && rows.some((d) => drawableDates?.has(d.forecast_date) === true), sunShown, strips, spanPrecipNoun(hours.map((h) => h.precip_kind)))}
      </AboutNote>
      {onSelectDay === undefined ||
      drawableDates === undefined ||
      rows.every((d) => drawableDates.has(d.forecast_date)) ? null : (
        <p style={{ ...typeV2.dailyStatLabel, margin: '8px 0 0' }}>{"Days without an hour-by-hour forecast can't be opened."}</p>
      )}
    </section>
  )
}

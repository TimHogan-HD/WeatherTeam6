/**
 * The trip screen's days (owner, 2026-12-11, option A of the trips redesign):
 * one crag's trip reads as Daily's rows, each day an hour strip beside its
 * score; a trip with several crags reads as the Conditions list, a day picker
 * over crag rows, best first. Scores and words are the crag's `/hourly`
 * readings, weather the trip outlook (`tripDayTiles`), one source per figure.
 */
import { useState, type CSSProperties, type ReactNode } from 'react'
import { colors, colorsV2, radius } from '@weatherteam6/design/tokens'
import {
  EM_DASH,
  dayStrip,
  formatPrecipIn,
  mmToIn,
  type HourlySeries,
  type StripHours,
  type StripMark,
  type TripOutlook,
} from '@weatherteam6/types'
import { typeV2 } from '../../theme/tokens.css.js'
import { bareButton, sectionV2 } from '../../theme/styles.js'
import {
  coverageLabel,
  dateLabel,
  dateParts,
  formatShare,
  outlookState,
  tripDayTiles,
  type TripDayTile,
} from '../../lib/trips.js'
import type { DayReadings } from '../../lib/overview.js'
import { scoreRampColor } from '../charts/chartStyle.js'
import { DayStrip, barPath } from '../charts/DayStrip.js'
import { StripKey, StripScale } from '../charts/StripKey.js'
import { Sect } from '../charts/liquid.js'
import { InlineError } from '../States.js'
import { HIGH_LOW_COLUMN, HighLow } from '../HighLow.js'

export type TripCrag = {
  locationId: string
  name: string
  tiles: TripDayTile[]
  series: HourlySeries | null
  outlook: Extract<TripOutlook, { days: unknown[] }> | null
  /** The outlook failed for this crag: its weather is withheld and said so, never blank. */
  forecastFailed: boolean
  /** The crag's `/hourly` failed: a retry, said once. `null` otherwise. */
  scoresFailed: (() => void) | null
}

const scoreOf = (t: TripDayTile | undefined): number | null => (t?.kind === 'scored' ? t.summary.score : null)
const scoreColor = (s: number | null): string => (s === null ? colorsV2.txtMuted : scoreRampColor(s))

function gapMarks(span: StripHours): StripMark[] {
  const out: StripMark[] = []
  for (let hour = span.from; hour <= span.to; hour++) out.push({ hour, kind: 'gap' })
  return out
}

function marksFor(series: HourlySeries | null, tile: TripDayTile, span: StripHours): StripMark[] {
  if (series === null || tile.kind !== 'scored') return gapMarks(span)
  return dayStrip(series, tile.local_date, span, 'overlay')
}

function goodText(tile: TripDayTile): string {
  if (tile.kind !== 'scored' || tile.summary.score === null) return EM_DASH
  const w = tile.summary.window
  return w == null ? 'None' : w.value
}

/** The good hours in the band's own green; no window, or no reading, stays plain. */
function goodColor(tile: TripDayTile): string | undefined {
  return tile.kind === 'scored' && tile.summary.score !== null && tile.summary.window != null ? colors.good : undefined
}

function rockText(tile: TripDayTile): string {
  return tile.kind === 'scored' ? (tile.summary.readings[0]?.value ?? EM_DASH) : EM_DASH
}

function rainText(tile: TripDayTile): string {
  const w = tile.weather
  if (w === null) return EM_DASH
  const c = formatShare(w.chance)
  return `${c ?? EM_DASH} · ${formatPrecipIn(w.precipMm)}`
}

const dayName = (iso: string): string => dateParts(iso)?.weekday ?? iso
const dayNum = (iso: string): string => String(dateParts(iso)?.day ?? '')

function Stat({ label, children, color }: { label: string; children: ReactNode; color?: string }) {
  return (
    <span style={{ whiteSpace: 'nowrap' }}>
      <span style={{ color: colorsV2.txtTab }}>{label} </span>
      <span style={{ color: color ?? colorsV2.txt1, fontWeight: 600 }}>{children}</span>
    </span>
  )
}

const statLine: CSSProperties = { ...typeV2.statLabel, fontSize: '14px', lineHeight: '18px', color: colorsV2.txt2, display: 'flex', flexWrap: 'wrap', columnGap: '12px', rowGap: '2px' }

// ---------------------------------------------------------------------------
// A: the trip as Daily's rows.

const rowGrid: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: `48px minmax(0, 1fr) ${HIGH_LOW_COLUMN} 40px`,
  columnGap: '12px',
  rowGap: '4px',
  alignItems: 'end',
  padding: '12px 0',
  borderBottom: `1px solid ${colorsV2.line}`,
  width: '100%',
  textAlign: 'left',
}

export function TripDays({ crag, span, onOpenDay }: { crag: TripCrag; span: StripHours; onOpenDay: (date: string) => void }) {
  const firstScoredFrom = crag.tiles.find((t) => t.kind === 'unscored' && t.scoredFrom !== null)
  return (
    <section style={sectionV2} aria-label="Trip days">
      <Sect title="Your days" aside="tap a day for its hours" />
      <StripKey precip="lane" style={{ margin: '0 0 10px' }} />
      <div style={{ ...rowGrid, padding: '0 0 2px', borderBottom: 'none' }}>
        <span />
        <StripScale span={span} />
        <span style={{ ...typeV2.daySmall, textAlign: 'right' }}>high/low</span>
        <span />
      </div>
      {crag.tiles.map((tile, i) => {
        const score = scoreOf(tile)
        const scored = tile.kind === 'scored'
        const body = (
          <>
            <span style={{ gridRow: '1 / span 2', display: 'flex', flexDirection: 'column', alignSelf: 'start' }}>
              <span style={typeV2.dailyDay}>{dayName(tile.local_date)}</span>
              <span style={typeV2.statLabel}>{dayNum(tile.local_date)} {dateParts(tile.local_date)?.month}</span>
            </span>
            <span style={{ display: 'block', alignSelf: 'end' }}>
              <DayStrip marks={marksFor(crag.series, tile, span)} height={22} precipLane hourTicks={3} />
            </span>
            <HighLow highC={tile.weather?.highC ?? null} lowC={tile.weather?.lowC ?? null} style={{ lineHeight: '30px' }} />
            <b style={{ ...typeV2.dailyStatScore, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: scoreColor(score) }}>
              {score ?? EM_DASH}
            </b>
            <span style={{ ...statLine, gridColumn: '2 / -1' }}>
              {scored ? (
                <>
                  <Stat label="Good" color={goodColor(tile)}>{goodText(tile)}</Stat>
                  <Stat label="Rock">{rockText(tile)}</Stat>
                </>
              ) : tile.scoredFrom !== null ? (
                <span>Scored from {dateLabel(tile.scoredFrom)}</span>
              ) : null}
              <Stat label="Rain" color={colorsV2.rain}>{rainText(tile)}</Stat>
            </span>
          </>
        )
        const style = i === crag.tiles.length - 1 ? { ...rowGrid, borderBottom: 'none' } : rowGrid
        return scored ? (
          <button key={tile.local_date} type="button" onClick={() => onOpenDay(tile.local_date)} style={{ ...bareButton, ...style }}>
            {body}
          </button>
        ) : (
          <div key={tile.local_date} style={style}>
            {body}
          </div>
        )
      })}
      {firstScoredFrom === undefined ? null : (
        <p style={{ ...typeV2.note, marginTop: '8px' }}>Days past the next week carry weather only until they come into range.</p>
      )}
    </section>
  )
}

/** The Conditions list's day picker, for the trip's dates; the dot marks a day with a score of 60 or more. */
function TripDayPicker({
  dates,
  picked,
  onPick,
  label,
}: {
  dates: readonly string[]
  picked: string
  onPick: (d: string) => void
  label: (d: string) => ReactNode
}) {
  return (
    <div role="group" aria-label="Trip day" style={{ display: 'flex', gap: '4px', overflowX: 'auto' }}>
      {dates.map((d) => {
        const on = d === picked
        return (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(d)}
            style={{
              ...bareButton,
              flex: '1 0 52px',
              minWidth: '52px',
              minHeight: '56px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '2px',
              padding: '6px 0',
              borderRadius: `${radius.rowV2}px`,
              backgroundColor: on ? colorsV2.raised : 'transparent',
            }}
          >
            <span style={{ ...typeV2.controlValue, color: on ? colorsV2.txt1 : colorsV2.txtTab }}>{dayName(d)}</span>
            <span style={{ ...typeV2.daySmall, color: colorsV2.txtMuted }}>{dayNum(d)}</span>
            {label(d)}
          </button>
        )
      })}
    </div>
  )
}

function bestScore(crags: readonly TripCrag[], date: string): number | null {
  const s = crags.map((c) => scoreOf(c.tiles.find((t) => t.local_date === date))).filter((x): x is number => x !== null)
  return s.length === 0 ? null : Math.max(...s)
}

export function TripCrags({
  crags,
  dates,
  span,
  onOpenCrag,
}: {
  crags: readonly TripCrag[]
  dates: readonly string[]
  span: StripHours
  onOpenCrag: (id: string) => void
}) {
  const firstScored = dates.find((d) => bestScore(crags, d) !== null) ?? dates[0] ?? ''
  // Unpicked, the day follows the first scored one, so readings that land after
  // the outlook move it there (defect class 7); a tap then holds the reader's day.
  const [chosen, setPicked] = useState<string | null>(null)
  const picked = chosen ?? firstScored
  const rows = crags
    .map((c) => ({ c, tile: c.tiles.find((t) => t.local_date === picked) }))
    .sort((a, b) => (scoreOf(b.tile) ?? -1) - (scoreOf(a.tile) ?? -1))
  return (
    <section style={sectionV2} aria-label="Crags by day">
      <Sect title="Your crags" aside="best first · tap a crag" />
      <TripDayPicker
        dates={dates}
        picked={picked}
        onPick={setPicked}
        label={(d) => {
          const b = bestScore(crags, d)
          return <span aria-hidden style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: b !== null && b >= 60 ? colors.good : 'transparent' }} />
        }}
      />
      <StripKey precip="lane" style={{ margin: '12px 0 4px' }} />
      {rows.map(({ c, tile }, i) => {
        const score = scoreOf(tile)
        return (
          <button
            key={c.locationId}
            type="button"
            onClick={() => onOpenCrag(c.locationId)}
            style={{
              ...bareButton,
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) auto 52px',
              columnGap: '12px',
              rowGap: '6px',
              width: '100%',
              textAlign: 'left',
              padding: '14px 0',
              borderBottom: i === rows.length - 1 ? 'none' : `1px solid ${colorsV2.line}`,
            }}
          >
            <span style={{ ...typeV2.listName, fontSize: '18px', lineHeight: '22px', overflowWrap: 'anywhere' }}>{c.name}</span>
            <HighLow highC={tile?.weather?.highC ?? null} lowC={tile?.weather?.lowC ?? null} label style={{ lineHeight: '28px' }} />
            <b style={{ ...typeV2.dailyStatScore, fontSize: '28px', lineHeight: '28px', textAlign: 'right', color: scoreColor(score) }}>{score ?? EM_DASH}</b>
            <span style={{ gridColumn: '1 / -1' }}>
              {tile === undefined ? null : <DayStrip marks={marksFor(c.series, tile, span)} height={22} precipLane hourTicks={3} />}
              <StripScale span={span} />
            </span>
            {tile === undefined ? null : (
              <span style={{ ...statLine, gridColumn: '1 / -1' }}>
                {tile.kind === 'scored' ? (
                  <>
                    <Stat label="Good" color={goodColor(tile)}>{goodText(tile)}</Stat>
                    <Stat label="Rock">{rockText(tile)}</Stat>
                  </>
                ) : tile.scoredFrom !== null ? (
                  <span>Scored from {dateLabel(tile.scoredFrom)}</span>
                ) : null}
                <Stat label="Rain" color={colorsV2.rain}>{rainText(tile)}</Stat>
              </span>
            )}
          </button>
        )
      })}
      {crags.map((c) =>
        c.forecastFailed ? <p key={`f-${c.locationId}`} style={typeV2.note}>Couldn’t load the forecast for {c.name}.</p> : null,
      )}
      {crags.map((c) =>
        c.scoresFailed === null ? null : (
          <InlineError key={`s-${c.locationId}`} message={`Couldn't load the scores for ${c.name}.`} onRetry={c.scoresFailed} />
        ),
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Rain over the trip, with guide-line bars on a printed scale. Each day's
// amount is the ensemble mean, the one figure that sums (`weather.md`).

export function TripRain({ crag, tripDays }: { crag: TripCrag; tripDays: number }) {
  const total = crag.outlook?.rain_total ?? null
  const parts = rainTotalParts(crag.outlook ?? undefined)
  const amounts = crag.tiles.map((t) => t.weather?.precipMm ?? null)
  const top = Math.max(2.54, ...amounts.map((a) => a ?? 0))
  const H = 44
  return (
    <section style={sectionV2} aria-label="Rain over the trip">
      <Sect title="Rain over the trip" aside={total === null ? null : coverageLabel(total.days_covered, tripDays)} />
      {parts === null ? (
        <p style={typeV2.note}>Not every forecast run reaches these days, so there is no total yet.</p>
      ) : (
        <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', columnGap: '10px', marginBottom: '10px' }}>
          <span style={{ ...typeV2.listTitle, fontSize: '32px' }}>{parts.likely}</span>
          <span style={typeV2.lineLabel}>likely · range {parts.range}</span>
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${crag.tiles.length}, minmax(0, 1fr)) 34px`, columnGap: '4px', alignItems: 'end' }}>
        {crag.tiles.map((t, i) => {
          const mm = amounts[i] ?? null
          const h = mm === null || mm <= 0 ? 0 : Math.max(2, (mm / top) * H)
          return (
            <svg key={t.local_date} viewBox={`0 0 40 ${H + 1}`} height={H + 1} width="100%" preserveAspectRatio="none" aria-hidden style={{ display: 'block' }}>
              <line x1={0} x2={40} y1={H / 2} y2={H / 2} stroke={colorsV2.line} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
              <line x1={0} x2={40} y1={H + 0.5} y2={H + 0.5} stroke={colorsV2.line} vectorEffect="non-scaling-stroke" />
              {h === 0 ? null : <path d={barPath(14, H - h, 12, h, 3)} fill={colorsV2.rainMark} />}
            </svg>
          )
        })}
        <span style={{ ...typeV2.rowSmall, color: colorsV2.txtMuted, alignSelf: 'stretch', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', fontSize: '11px' }}>
          <span>{mmToIn(top).toFixed(2)}</span>
          <span>0 in</span>
        </span>
        {crag.tiles.map((t, i) => (
          <span key={t.local_date} style={{ ...typeV2.rowSmall, textAlign: 'center', lineHeight: '15px', marginTop: '4px' }}>
            <span style={{ color: colorsV2.txt2 }}>{dayName(t.local_date)}</span>
            <br />
            <span style={{ color: colorsV2.rain }}>{formatPrecipIn(amounts[i] ?? null)}</span>
          </span>
        ))}
        <span />
      </div>
    </section>
  )
}

export function buildTripCrag(input: {
  locationId: string
  name: string
  dates: readonly string[]
  today: string
  outlook: TripOutlook | undefined
  readings: DayReadings | null
  series: HourlySeries | null
  isCrag: boolean
  scoresFailed: (() => void) | null
}): TripCrag {
  const state = outlookState(input.outlook)
  const outlook = state.kind === 'days' ? state.outlook : null
  return {
    locationId: input.locationId,
    name: input.name,
    series: input.series,
    outlook,
    forecastFailed: state.kind === 'unavailable',
    scoresFailed: input.scoresFailed,
    tiles: tripDayTiles({
      dates: input.dates,
      outlook: outlook?.days ?? [],
      readings: input.readings,
      isCrag: input.isCrag,
      today: input.today,
    }),
  }
}


/**
 * `0.04–0.31 in`: a total's range, never summed. Rain cannot fall below zero, but an
 * interpolated p10 can sit a hair under it and printed `-0.00`; both ends are floored at zero.
 */
function rangeLabel(p10Mm: number, p90Mm: number): string {
  const inches = (mm: number) => mmToIn(Math.max(0, mm)).toFixed(2)
  return `${inches(p10Mm)}–${inches(p90Mm)} in`
}

/** A crag's trip total as one line: `0.18 in` and its range. */
export function rainTotalParts(outlook: TripOutlook | undefined): { likely: string; range: string; coverage: string | null } | null {
  const total = outlook?.rain_total ?? null
  if (outlook === undefined || total === null) return null
  return {
    likely: formatPrecipIn(total.mean_mm),
    range: rangeLabel(total.p10_mm, total.p90_mm),
    coverage: total.days_covered < outlook.trip_days ? coverageLabel(total.days_covered, outlook.trip_days) : null,
  }
}

/** Several crags: each one's trip total and range, one row each. Tap a crag for its days. */
export function TripRainByCrag({ crags }: { crags: readonly TripCrag[] }) {
  return (
    <section style={sectionV2} aria-label="Rain over the trip">
      <Sect title="Rain over the trip" aside="likely · range" />
      {crags.map((c, i) => {
        const parts = rainTotalParts(c.outlook ?? undefined)
        return (
          <div
            key={c.locationId}
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) auto',
              alignItems: 'baseline',
              columnGap: '12px',
              padding: '10px 0',
              borderTop: i === 0 ? 'none' : `1px solid ${colorsV2.line}`,
            }}
          >
            <span style={{ ...typeV2.lineLabel, color: colorsV2.txt1, overflowWrap: 'anywhere' }}>{c.name}</span>
            <span style={{ ...typeV2.lineFigure, color: parts === null ? colorsV2.txtMuted : colorsV2.txt1 }}>
              {parts === null ? (c.forecastFailed ? 'Couldn’t load' : 'No total yet') : parts.likely}
            </span>
            {parts === null ? null : (
              <span style={{ ...typeV2.rowSmall, color: colorsV2.txtMuted, gridColumn: '1 / -1' }}>
                {parts.range}
                {parts.coverage === null ? '' : ` · ${parts.coverage}`}
              </span>
            )}
          </div>
        )
      })}
    </section>
  )
}

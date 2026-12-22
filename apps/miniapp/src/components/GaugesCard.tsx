import { useId, useState, type ReactNode } from 'react'
import { colorsV2, spacing } from '@weatherteam6/design/tokens'
import {
  EM_DASH,
  formatPrecipIn,
  formatTempF,
  hourLabel,
  OBSERVED_CONDITIONS_LABEL,
  riverHeightNear,
  riverState,
  SOIL_NETWORK_NAME,
  type RainGaugeReadings,
  type RiverGaugeReading,
  type SoilReading,
  type Visit,
  type UtcOffset,
  wallTimeAt,
} from '@weatherteam6/types'
import { useLabelUnits } from '../hooks/useLabelUnits.js'
import { TEXT_FLOOR_PX } from '../lib/labelUnits.js'
import { typeV2, withOpacity } from '../theme/tokens.css.js'
import { stack } from '../theme/styles.js'
import { rovingTab } from '../lib/rovingTabs.js'
import {
  compareGauges,
  gaugeGaps,
  MATCH_MM,
  MATCH_SHARE,
  miles,
  type ModelDay,
  verdictHeadline,
} from '../lib/gaugeLines.js'
import {
  cellShade,
  cellText,
  localDateOf,
  rainGrid,
  rainTabWord,
  sideNote,
  totalText,
  type GridCell,
} from '../lib/gaugeGrid.js'
import { changeLine, formatFt, readingClock, readingWhen, riverTabWord, spotLine, worstRiverState } from '../lib/riverGauge.js'
import { riverChartModel } from '../lib/riverChart.js'
import { barPath } from './charts/DayStrip.js'
import {
  formatVwc,
  groundChartModel,
  groundNear,
  groundPill,
  groundState,
  groundTabWord,
  groundTrend,
  ordinalPct,
  recentPill,
  recentWord,
  type GroundState,
} from '../lib/groundGauge.js'
import { weekdayOf } from '../lib/precipHistory.js'
import { sectCard } from './charts/DayCharts.js'
import { Sect } from './charts/liquid.js'
import { InlineError, Skeleton } from './States.js'

/**
 * The Precip tab's Gauges card (#589; owner, 2026-11-12, mockup version 13):
 * one card, a tab per kind of gauge the crag has. Rain wherever a gauge is in
 * reach; the River only at a crag in `RIVER_GAUGES`; the Ground only at a crag
 * in `SOIL_STATIONS` (#589 part 2). A crag with one kind gets
 * no tab strip, and the caller draws no card for a crag with none.
 *
 * **Readings beside the score, never part of it.** Nothing here feeds Crag A.
 * Each tab's status word is said on the tab, so every kind reads without
 * switching. The reader's own visits (their forecast checks here) are marked
 * on the charts and listed under the tabs.
 */

export type GaugeQuery<T> = {
  data: T | undefined
  isPending: boolean
  isError: boolean
  refetch: () => void
}

export type GaugesCardProps = {
  /** Absent: no rain gauge in reach, so no Rain tab. */
  rain?: GaugeQuery<RainGaugeReadings>
  /** Absent: the crag has no river gauge, so no River tab. */
  river?: { data: RiverGaugeReading[] | undefined; isError: boolean }
  /** Absent: the crag has no soil station, so no Ground tab. */
  soil?: GaugeQuery<SoilReading | null>
  /** The reader's own visits here. Absent or failed draws no marks and says so once. */
  visits?: { data: Visit[] | undefined; isError: boolean }
  /** The models' per-day rain, from the hours the tab draws (`modelDays`). */
  models: ReadonlyMap<string, ModelDay>
  /** The crag's today, `YYYY-MM-DD`. */
  today: string
  /** The crag's clock. */
  utcOffsetSeconds: UtcOffset
  nowMs: number
}

type Kind = 'rain' | 'river' | 'ground'

const KIND_NAME: Record<Kind, string> = { rain: 'Rain', river: 'River', ground: 'Ground' }

const RAIN_LOADING_H = 160
const NAME_COL_W = 68

export function GaugesCard({ rain, river, soil, visits, models, today, utcOffsetSeconds, nowMs }: GaugesCardProps) {
  const kinds: Kind[] = [
    ...(rain === undefined ? [] : ['rain' as const]),
    ...(river === undefined ? [] : ['river' as const]),
    ...(soil === undefined ? [] : ['ground' as const]),
  ]
  const [picked, setPicked] = useState<Kind>(kinds[0] ?? 'rain')
  const baseId = useId()
  const active: Kind = kinds.includes(picked) ? picked : (kinds[0] ?? 'rain')
  if (kinds.length === 0) return null

  const visitList = visits?.data ?? []
  const rainData = rain?.data
  const sides =
    rainData === undefined
      ? []
      : compareGauges(rainData, (date) => {
          const m = models.get(date)
          return m?.kind === 'value' ? m.mm : null
        })
  const riverStates = (river?.data ?? []).map((r) => riverState(r, nowMs))
  const worst = worstRiverState(riverStates)
  const soilData = soil?.data ?? null
  const ground: GroundState | null = soilData === null ? null : groundState(soilData.points, nowMs, soilData.basis)

  const status: Record<Kind, { word: string; color: string }> = {
    rain: {
      word: rain === undefined || rain.isPending || rain.isError || rainData === undefined ? EM_DASH : rainTabWord(sides),
      color: colorsV2.txt2,
    },
    river: {
      word: river?.isError === true ? 'No reading' : worst === null ? EM_DASH : riverTabWord(worst),
      color:
        worst?.kind === 'reachable' ? colorsV2.goodInk : worst?.kind === 'high' ? colorsV2.poorInk : colorsV2.txt2,
    },
    ground: {
      word: soil?.isError === true ? 'No reading' : ground === null ? EM_DASH : groundTabWord(ground),
      color: groundColor(ground),
    },
  }
  const only = kinds.length === 1 ? kinds[0] : undefined
  const title = only === 'rain' ? 'Rain gauges' : only === 'river' ? 'River gauge' : only === 'ground' ? 'Ground' : kinds.includes('rain') ? 'Rain gauges' : 'Gauges'

  const panel =
    active === 'rain' && rain !== undefined ? (
      <RainPanel rain={rain} models={models} today={today} visits={visitList} utcOffsetSeconds={utcOffsetSeconds} />
    ) : active === 'river' && river !== undefined ? (
      <RiverPanel river={river} visits={visitList} utcOffsetSeconds={utcOffsetSeconds} nowMs={nowMs} />
    ) : active === 'ground' && soil !== undefined ? (
      <GroundPanel soil={soil} visits={visitList} utcOffsetSeconds={utcOffsetSeconds} nowMs={nowMs} />
    ) : null

  return (
    <section style={{ ...sectCard, ...stack(spacing.listGapLg) }}>
      <Sect title={title} aside="Beside the score, never part of it" />
      {kinds.length < 2 ? (
        panel
      ) : (
        <>
          <div
            role="tablist"
            aria-label="Gauges"
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${kinds.length}, minmax(0, 1fr))`,
              gap: spacing.tight,
              background: colorsV2.surface,
              border: `1px solid ${colorsV2.line}`,
              borderRadius: 16,
              padding: spacing.tight,
            }}
          >
            {kinds.map((k) => {
              const on = k === active
              return (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  id={`${baseId}-tab-${k}`}
                  aria-selected={on}
                  aria-controls={`${baseId}-panel-${k}`}
                  {...rovingTab(kinds, k, active, setPicked)}
                  onClick={() => setPicked(k)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 1,
                    minWidth: 0,
                    minHeight: 44,
                    padding: '8px 10px',
                    border: 0,
                    borderRadius: 12,
                    cursor: 'pointer',
                    textAlign: 'left',
                    background: on ? colorsV2.raised : 'transparent',
                    boxShadow: on ? `inset 0 0 0 1px ${withOpacity(colorsV2.brand, 0.45)}` : 'none',
                  }}
                >
                  <span style={{ ...typeV2.sect, fontSize: 16, lineHeight: '20px', color: on ? colorsV2.brandInk : colorsV2.txtTab }}>
                    {KIND_NAME[k]}
                  </span>
                  <span
                    style={{
                      ...typeV2.rowSmall,
                      fontWeight: 500,
                      color: status[k].color,
                      maxWidth: '100%',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {status[k].word}
                  </span>
                </button>
              )
            })}
          </div>
          <div role="tabpanel" id={`${baseId}-panel-${active}`} aria-labelledby={`${baseId}-tab-${active}`}>
            {panel}
          </div>
        </>
      )}
      <Visits visits={visits} river={river?.data} soil={soilData} utcOffsetSeconds={utcOffsetSeconds} />
    </section>
  )
}

/* ------------------------------------------------------------------ rain */

function RainPanel({
  rain,
  models,
  today,
  visits,
  utcOffsetSeconds,
}: {
  rain: GaugeQuery<RainGaugeReadings>
  models: ReadonlyMap<string, ModelDay>
  today: string
  visits: readonly Visit[]
  utcOffsetSeconds: UtcOffset
}) {
  if (rain.isPending) return <Skeleton height={RAIN_LOADING_H} />
  if (rain.isError || rain.data === undefined) {
    return <InlineError message="Couldn't load the rain gauges." onRetry={rain.refetch} />
  }
  const data = rain.data
  const gaps = gaugeGaps(data)
  const sides = compareGauges(data, (date) => {
    const m = models.get(date)
    return m?.kind === 'value' ? m.mm : null
  })
  const headline = verdictHeadline(sides)
  const grid = rainGrid(data, models)
  const visitDates = new Set(visits.flatMap((v) => localDateOf(v.observed_at, utcOffsetSeconds) ?? []))
  const visitCols = grid.dates.map((d) => visitDates.has(d))

  // The volunteer named once: by distance when every report came from one gauge, else as the nearest reporting.
  const volunteers = data.days.flatMap((d) => (d.volunteer_gauge == null ? [] : [d.volunteer_gauge]))
  const oneVolunteer = new Set(volunteers.map((v) => v.station)).size === 1 ? volunteers[0] : undefined
  const readHours = [...new Set(volunteers.map((v) => v.obs_hour))]
  const readAt = readHours.length === 1 && readHours[0] !== undefined ? ` at ${hourLabel(readHours[0])}` : ' once a day'
  const where = [
    data.airport === null ? null : `Airport ${data.airport.station} ${miles(data.airport.distance_km)} mi`,
    data.volunteer.stations === 0
      ? null
      : oneVolunteer === undefined
        ? 'volunteer: nearest reporting'
        : `volunteer ${miles(oneVolunteer.distance_km)} mi`,
    data.noaa == null ? null : `NOAA ${miles(data.noaa.distance_km)} mi`,
  ].filter((s): s is string => s !== null)
  const footnote = [
    `Inches.${where.length === 0 ? '' : ` ${where.join(' · ')}.`}`,
    '“part” days are left out of the total; a dash is a day with no figure, and withholds the total.',
    data.volunteer.stations > 0 ? `Volunteers read${readAt}, so overnight rain can land a day off.` : null,
    `Matched means within ${formatPrecipIn(MATCH_MM)} or ${Math.round(MATCH_SHARE * 100)}% of the larger total.`,
    'Each gauge is one spot, which a passing shower can miss.',
  ]
    .filter((s): s is string => s !== null)
    .join(' ')

  const visitBg = withOpacity(colorsV2.txt1, 0.05)
  const cellBase = { padding: '8px 0', textAlign: 'center' as const }
  const totalBorder = `1px solid ${colorsV2.line}`

  return (
    <div style={stack(spacing.listGapLg)}>
      <div style={stack(spacing.micro)}>
        {headline === null ? (
          <span style={typeV2.rowSmall}>No whole day at a gauge to set beside the models yet.</span>
        ) : (
          <>
            <span style={typeV2.cardName}>{headline}</span>
            <span style={typeV2.note}>Past {grid.dates.length} days</span>
            {sides.map((s) => (
              <span key={s.kind} style={typeV2.note}>
                {sideNote(s)}
              </span>
            ))}
          </>
        )}
      </div>
      {gaps.length === 0 ? null : <p style={{ ...typeV2.rowSmall, color: colorsV2.txtMuted }}>{gaps.join(' ')}</p>}
      <table
        style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontVariantNumeric: 'tabular-nums' }}
      >
        <caption style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
          Rain by day, in inches, from each source
        </caption>
        <colgroup>
          <col style={{ width: NAME_COL_W }} />
          {grid.dates.map((d) => (
            <col key={d} />
          ))}
          <col />
        </colgroup>
        <thead>
          {visitCols.some(Boolean) ? (
            <tr>
              <td />
              {grid.dates.map((d, i) => (
                <td
                  key={d}
                  style={{
                    padding: '4px 0 0',
                    textAlign: 'center',
                    lineHeight: '10px',
                    background: visitCols[i] === true ? visitBg : undefined,
                    borderRadius: '6px 6px 0 0',
                  }}
                >
                  {visitCols[i] === true ? <VisitTag /> : null}
                </td>
              ))}
              <td style={{ borderLeft: totalBorder }} />
            </tr>
          ) : null}
          <tr>
            <td />
            {grid.dates.map((d, i) => (
              <th
                key={d}
                scope="col"
                style={{
                  ...cellBase,
                  ...typeV2.dayPick,
                  fontSize: 13,
                  paddingTop: 0,
                  color: visitCols[i] === true ? colorsV2.brandInk : colorsV2.txtMuted,
                  background: visitCols[i] === true ? visitBg : undefined,
                }}
              >
                {d === today ? 'Today' : weekdayOf(d)}
              </th>
            ))}
            <th
              scope="col"
              style={{ ...cellBase, ...typeV2.dayPick, fontSize: 13, paddingTop: 0, color: colorsV2.txt1, borderLeft: totalBorder }}
            >
              {grid.dates.length} days
            </th>
          </tr>
        </thead>
        <tbody>
          {grid.rows.map((r, ri) => {
            const rule = ri === 0 ? 'none' : `1px solid ${colorsV2.line}`
            return (
              <tr key={r.key}>
                <th
                  scope="row"
                  style={{ ...typeV2.rowSmall, fontWeight: 500, textAlign: 'left', whiteSpace: 'nowrap', padding: '8px 0', borderTop: rule }}
                >
                  {r.name}
                </th>
                {r.cells.map((c, i) => (
                  <Cell key={grid.dates[i] ?? i} cell={c} visit={visitCols[i] === true} borderTop={rule} />
                ))}
                <td
                  style={{
                    ...cellBase,
                    ...typeV2.axisTick,
                    fontSize: 12,
                    fontWeight: 600,
                    color: colorsV2.txt1,
                    borderLeft: totalBorder,
                    borderTop: rule,
                  }}
                  aria-label={r.totalMm === null ? 'total withheld: a day has no figure' : undefined}
                >
                  {totalText(r)}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p style={typeV2.note}>{footnote}</p>
    </div>
  )
}

function Cell({ cell, visit, borderTop }: { cell: GridCell; visit: boolean; borderTop: string }) {
  const shade = cellShade(cell)
  const text = cellText(cell)
  const word = cell.kind === 'part'
  const zero = cell.kind === 'value' && cell.mm === 0
  return (
    <td
      aria-label={cell.kind === 'gap' ? cell.why : undefined}
      style={{
        padding: '8px 0',
        textAlign: 'center',
        borderTop,
        ...(word ? { ...typeV2.legendSm, fontSize: 12, fontStyle: 'italic' } : { ...typeV2.axisTick, fontSize: 12 }),
        color: zero || cell.kind === 'gap' ? colorsV2.txtTab : word ? colorsV2.txtMuted : colorsV2.txt1,
        background:
          shade !== null ? withOpacity(colorsV2.rainAmount, shade) : visit ? withOpacity(colorsV2.txt1, 0.05) : undefined,
      }}
    >
      {text}
    </td>
  )
}

function VisitTag() {
  return <span style={{ ...typeV2.keyRow, fontWeight: 600, color: colorsV2.brandInk }}>Visit</span>
}

/* ----------------------------------------------------------------- river */

function RiverPanel({
  river,
  visits,
  utcOffsetSeconds,
  nowMs,
}: {
  river: NonNullable<GaugesCardProps['river']>
  visits: readonly Visit[]
  utcOffsetSeconds: UtcOffset
  nowMs: number
}) {
  if (river.isError) return <InlineError message="Couldn't load the river gauge." />
  if (river.data === undefined) return <Skeleton height={RAIN_LOADING_H} />
  return (
    <div style={stack(spacing.listGapLg * 2)}>
      {river.data.map((r) => (
        <RiverReading key={r.site + r.spot} reading={r} visits={visits} utcOffsetSeconds={utcOffsetSeconds} nowMs={nowMs} />
      ))}
    </div>
  )
}

function RiverReading({
  reading,
  visits,
  utcOffsetSeconds,
  nowMs,
}: {
  reading: RiverGaugeReading
  visits: readonly Visit[]
  utcOffsetSeconds: UtcOffset
  nowMs: number
}) {
  const state = riverState(reading, nowMs)
  const height = state.kind === 'reachable' || state.kind === 'high' ? state.height_ft : null
  const clock = state.kind === 'reachable' || state.kind === 'high' ? readingClock(state.at, utcOffsetSeconds) : null
  const change = state.kind === 'reachable' || state.kind === 'high' ? changeLine(reading) : null
  const spot = spotLine(reading, state)
  const wordColor =
    state.kind === 'reachable' ? colorsV2.goodInk : state.kind === 'high' ? colorsV2.poorInk : colorsV2.txtMuted
  const sub =
    state.kind === 'unavailable'
      ? `${reading.river} · USGS did not answer`
      : state.kind === 'stale'
        ? `${reading.river} · last reading ${readingWhen(state.at, utcOffsetSeconds) ?? 'at an unknown time'}, too old to show`
        : [reading.river, clock, change === null ? null : change.toLowerCase()].filter((s): s is string => s !== null).join(' · ')
  // A stale or missing reading is a gap, never its last figure.
  const figure = height === null ? EM_DASH : formatFt(height).replace(/ ft$/, '')

  return (
    <div style={stack(spacing.listGapLg)}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ ...typeV2.statFigure, color: height === null ? colorsV2.txtMuted : colorsV2.txt1 }}>
          {figure}
          {height === null ? null : <small style={{ fontSize: 18, fontWeight: 600, color: colorsV2.txtMuted, marginLeft: 2 }}>ft</small>}
        </span>
        <span style={typeV2.note}>{sub}</span>
      </div>
      <p style={{ ...typeV2.rowSmall, fontSize: 14 }}>
        <span style={{ color: wordColor, fontWeight: 600 }}>{spot.word}</span> · {spot.line}
      </p>
      <RiverChart reading={reading} visits={visits} utcOffsetSeconds={utcOffsetSeconds} nowMs={nowMs} />
      <p style={typeV2.note}>
        {reading.spot}. {reading.line_source}. USGS data is provisional; check the landing before you climb.
      </p>
    </div>
  )
}

const CW = 440
const CH = 150
const CL = 30
const CR = 8
const CT = 10
/** Room under the plot for the visit carets and, below them, the edge dates. */
const CB = 30

type ChartFrame = {
  /** The labels' size: 12 px as drawn, whatever the screen. */
  size: number
  left: number
  height: number
  /** How far to drop a tick's baseline so the figure centres on its line. */
  drop: number
}

/** The left gutter and the foot grow with the labels; the plot keeps its height. */
function useChartFrame(): ChartFrame {
  const size = useLabelUnits(CW)(TEXT_FLOOR_PX)
  const grow = size / TEXT_FLOOR_PX
  return { size, left: CL * grow, height: CH - CB + CB * grow, drop: 3.5 * grow }
}

function RiverChart({
  reading,
  visits,
  utcOffsetSeconds,
  nowMs,
}: {
  reading: RiverGaugeReading
  visits: readonly Visit[]
  utcOffsetSeconds: UtcOffset
  nowMs: number
}) {
  const frame = useChartFrame()
  const { size, left, height, drop } = frame
  const model = riverChartModel(reading.points, reading.reachable_at_or_below_ft, nowMs)
  if (model === null) return null
  const pw = CW - left - CR
  const ph = CH - CT - CB
  const x = (ms: number) => left + ((ms - model.fromMs) / (model.toMs - model.fromMs)) * pw
  const y = (ft: number) => CT + (1 - (ft - model.lo) / (model.hi - model.lo)) * ph
  const lineY = y(reading.reachable_at_or_below_ft)
  const shown = visitsIn(visits, model.fromMs, model.toMs)
  const dayLabel = chartDay(utcOffsetSeconds)
  const places = model.hi - model.lo < 0.5 ? 2 : 1

  return (
    <div style={stack(spacing.listGapSm)}>
      <svg
        viewBox={`0 0 ${CW} ${height}`}
        role="img"
        aria-label={`${reading.river} gage height, ${dayLabel(model.fromMs)} to ${dayLabel(model.toMs)}, with your ${formatFt(reading.reachable_at_or_below_ft)} line`}
        style={{ display: 'block', width: '100%', height: 'auto' }}
      >
        {/* Above the line the spot is cut off: a faint band, so the dashed line reads as an edge. */}
        {lineY > CT ? <rect x={left} y={CT} width={pw} height={lineY - CT} fill={colorsV2.poorInk} fillOpacity={0.06} /> : null}
        {model.ticks.map((t) => (
          <text key={t} x={left - 6} y={y(t) + drop} textAnchor="end" style={{ ...typeV2.axisTick, fontSize: size, fill: colorsV2.txtTab }}>
            {t.toFixed(places)}
          </text>
        ))}
        <line x1={left} x2={CW - CR} y1={CT + ph} y2={CT + ph} stroke={colorsV2.line} strokeWidth={1} />
        <line
          x1={left}
          x2={CW - CR}
          y1={lineY}
          y2={lineY}
          stroke={colorsV2.goodInk}
          strokeWidth={1}
          strokeDasharray="3 4"
          strokeOpacity={0.8}
        />
        {model.runs.map((run) =>
          run.length === 1 && run[0] !== undefined ? (
            <circle key={run[0].ms} cx={x(run[0].ms)} cy={y(run[0].ft)} r={1.5} fill={colorsV2.river} />
          ) : (
            <path
              key={run[0]?.ms}
              d={run.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.ms).toFixed(1)} ${y(p.ft).toFixed(1)}`).join('')}
              fill="none"
              stroke={colorsV2.river}
              strokeWidth={2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ),
        )}
        {model.latest === null ? null : (
          <circle cx={x(model.latest.ms)} cy={y(model.latest.ft)} r={4.5} fill={colorsV2.river} stroke={colorsV2.card} strokeWidth={2.5} />
        )}
        <VisitMarks shown={shown} x={x} />
        <EdgeDates frame={frame} fromMs={model.fromMs} toMs={model.toMs} dayLabel={dayLabel} />
      </svg>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }} aria-hidden="true">
        <Key swatch={<i style={{ width: 14, height: 3, borderRadius: 2, background: colorsV2.river, display: 'inline-block' }} />}>
          Gage height
        </Key>
        <Key
          swatch={
            <i style={{ width: 14, height: 0, borderTop: `2px dashed ${colorsV2.goodInk}`, display: 'inline-block' }} />
          }
        >
          Your {formatFt(reading.reachable_at_or_below_ft)} line
        </Key>
        <VisitKey shown={shown} dayLabel={dayLabel} />
      </div>
    </div>
  )
}

function Key({ swatch, children }: { swatch: ReactNode; children: ReactNode }) {
  return (
    <span style={{ ...typeV2.legendSm, fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      {swatch}
      {children}
    </span>
  )
}

/* ---------------------------------------------------------------- ground */

/** The tab word's colour: wetter in `fairInk`, soaked in `poorInk`, as the mockup draws it; anything else neutral. */
function groundColor(state: GroundState | null): string {
  if (state?.kind !== 'reading') return colorsV2.txt2
  if (state.basis.kind === 'recent') return recentWord(state.top.pct) === 'Wetter lately' ? colorsV2.fairInk : colorsV2.txt2
  return state.top.word === 'Soaked' ? colorsV2.poorInk : state.top.word === 'Wetter than usual' ? colorsV2.fairInk : colorsV2.txt2
}

function GroundPanel({
  soil,
  visits,
  utcOffsetSeconds,
  nowMs,
}: {
  soil: GaugeQuery<SoilReading | null>
  visits: readonly Visit[]
  utcOffsetSeconds: UtcOffset
  nowMs: number
}) {
  if (soil.isPending) return <Skeleton height={RAIN_LOADING_H} />
  if (soil.isError || soil.data === undefined || soil.data === null) {
    return <InlineError message="Couldn't load the ground reading." onRetry={soil.refetch} />
  }
  const data = soil.data
  const state = groundState(data.points, nowMs, data.basis)
  const network = SOIL_NETWORK_NAME[data.station.network ?? 'uscrn']
  const where = `${network} ${data.station.name}, ${miles(data.station.distance_km)} mi ${data.station.direction}`
  const recent = data.basis?.kind === 'recent' ? data.basis : null
  const against = recent === null ? 'for the date' : `of the last ${recent.days} days`
  const clock = (iso: string) => readingWhen(iso, utcOffsetSeconds) ?? 'at an unknown time'
  const figure = state.kind === 'reading' ? formatVwc(state.top.vwc).replace(/%$/, '') : EM_DASH
  const pill =
    state.kind === 'reading'
      ? recent === null
        ? groundPill(state.top.word)
        : recentPill(state.top.pct, recent.days)
      : state.kind === 'frozen'
        ? 'Frozen ground'
        : state.kind === 'stale'
          ? 'No recent reading'
          : 'No reading'
  const pillColor = state.kind === 'reading' ? groundColor(state) : state.kind === 'frozen' ? colorsV2.rangeFrost : colorsV2.txtMuted
  const sub =
    state.kind === 'reading'
      ? `Water in the top 5 cm of soil, by volume, at ${readingClock(state.at, utcOffsetSeconds) ?? 'an unknown time'}`
      : state.kind === 'frozen'
        ? `Soil is at ${formatTempF(state.temp_c)}, ${clock(state.at)}. The sensor can't read frozen ground.`
        : state.kind === 'stale'
          ? `Last reading ${clock(state.at)}, too old to show.`
          : data.answered
            ? 'The station has no recent soil reading.'
            : `The ${network} station did not answer.`
  const trend = state.kind === 'reading' ? groundTrend(data.points, utcOffsetSeconds) : null

  return (
    <div style={stack(spacing.listGapLg)}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ ...typeV2.statFigure, color: state.kind === 'reading' ? colorsV2.txt1 : colorsV2.txtMuted }}>
          {figure}
          {state.kind === 'reading' ? (
            <small style={{ fontSize: 18, fontWeight: 600, color: colorsV2.txtMuted, marginLeft: 2 }}>%</small>
          ) : null}
        </span>
        <span
          style={{
            ...typeV2.rowSmall,
            fontWeight: 600,
            color: pillColor,
            border: `1px solid ${withOpacity(pillColor, 0.4)}`,
            background: withOpacity(pillColor, 0.1),
            borderRadius: 999,
            padding: '3px 10px',
            whiteSpace: 'nowrap',
          }}
        >
          {pill}
        </span>
      </div>
      <p style={state.kind === 'reading' ? typeV2.note : { ...typeV2.rowSmall, fontSize: 14 }}>{sub}</p>
      {state.kind === 'reading' ? (
        <>
          {recent === null ? (
            <PercentileRail top={state.top.pct} below={state.below?.pct ?? null} />
          ) : (
            <RangeRail value={state.top.vwc} lo={recent.lo_5} hi={recent.hi_5} days={recent.days} />
          )}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'auto 1fr auto',
              gap: '6px 12px',
              alignItems: 'baseline',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <DepthRow
              dot={colorsV2.txt1}
              depth="5 cm"
              words={`${ordinalPct(state.top.pct)} percentile ${against}`}
              value={formatVwc(state.top.vwc)}
            />
            <DepthRow
              dot={colorsV2.rainAmount}
              depth="20 cm"
              words={
                state.below === null
                  ? 'No reading'
                  : `${ordinalPct(state.below.pct)} percentile${recent === null ? '' : ` ${against}`}${state.wetBelow ? ' · still wet below' : ''}`
              }
              value={state.below === null ? EM_DASH : formatVwc(state.below.vwc)}
            />
          </div>
          {trend === null ? null : <p style={{ ...typeV2.rowSmall, fontSize: 14 }}>{trend}</p>}
        </>
      ) : null}
      <GroundChart data={data} visits={visits} utcOffsetSeconds={utcOffsetSeconds} nowMs={nowMs} />
      <p style={typeV2.note}>
        {where}, {data.station.setting}.{recent === null ? '' : " Too little history to say what's typical."} Shaded ground at
        the crag stays wetter. Not a reading of the rock.
      </p>
    </div>
  )
}

function DepthRow({ dot, depth, words, value }: { dot: string; depth: string; words: string; value: string }) {
  return (
    <>
      <span style={{ ...typeV2.axisTick, fontSize: 12, color: colorsV2.txtMuted }}>
        <i
          aria-hidden="true"
          style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: dot, marginRight: 6 }}
        />
        {depth}
      </span>
      <span style={{ ...typeV2.rowSmall, color: colorsV2.txt2 }}>{words}</span>
      <span style={{ ...typeV2.axisTick, fontSize: 13, color: colorsV2.txt1, textAlign: 'right' }}>{value}</span>
    </>
  )
}

/** Where today's readings fall among the station's for the date: the middle half dashed off, 5 cm and 20 cm marked. */
function PercentileRail({ top, below }: { top: number; below: number | null }) {
  const mark = (pct: number, color: string, size: number) => (
    <span
      style={{
        position: 'absolute',
        top: '50%',
        left: `${Math.min(100, Math.max(0, pct * 100))}%`,
        width: size,
        height: size,
        borderRadius: '50%',
        background: color,
        border: `${size > 12 ? 3 : 2}px solid ${colorsV2.surface}`,
        boxShadow: `0 0 0 1px ${color}`,
        transform: 'translate(-50%, -50%)',
      }}
    />
  )
  return (
    <div style={stack(6)} aria-hidden="true">
      <div
        style={{
          position: 'relative',
          height: 10,
          borderRadius: 999,
          border: `1px solid ${colorsV2.line}`,
          background: `linear-gradient(90deg, ${withOpacity(colorsV2.soil, 0.1)}, ${withOpacity(colorsV2.soil, 0.22)} 50%, ${withOpacity(colorsV2.rainAmount, 0.35)})`,
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: -3,
            bottom: -3,
            left: '25%',
            width: '50%',
            borderLeft: `1px dashed ${colorsV2.txtTab}`,
            borderRight: `1px dashed ${colorsV2.txtTab}`,
          }}
        />
        {below === null ? null : mark(below, colorsV2.rainAmount, 12)}
        {mark(top, colorsV2.txt1, 16)}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', ...typeV2.axisTick, color: colorsV2.txtTab }}>
        <span>Driest</span>
        <span>Middle half</span>
        <span>Wettest</span>
      </div>
    </div>
  )
}

/**
 * Where the 5 cm reading sits between the station's own low and high over the
 * last `days` (a Wisconet station, too young for a percentile for the date).
 * Nothing when the span has no range to place it in.
 */
function RangeRail({ value, lo, hi, days }: { value: number; lo: number | null; hi: number | null; days: number }) {
  if (lo === null || hi === null || hi <= lo) return null
  const at = Math.min(1, Math.max(0, (value - lo) / (hi - lo)))
  return (
    <div style={stack(6)} aria-hidden="true">
      <div
        style={{
          position: 'relative',
          height: 10,
          borderRadius: 999,
          border: `1px solid ${colorsV2.line}`,
          background: `linear-gradient(90deg, ${withOpacity(colorsV2.soil, 0.12)}, ${withOpacity(colorsV2.rainAmount, 0.3)})`,
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: '50%',
            left: `${at * 100}%`,
            width: 16,
            height: 16,
            borderRadius: '50%',
            background: colorsV2.txt1,
            border: `3px solid ${colorsV2.surface}`,
            boxShadow: `0 0 0 1px ${colorsV2.txt1}`,
            transform: 'translate(-50%, -50%)',
          }}
        />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', ...typeV2.axisTick, color: colorsV2.txtTab }}>
        <span>{`${days}-day low ${formatVwc(lo)}`}</span>
        <span>{`${days}-day high ${formatVwc(hi)}`}</span>
      </div>
    </div>
  )
}

function GroundChart({
  data,
  visits,
  utcOffsetSeconds,
  nowMs,
}: {
  data: SoilReading
  visits: readonly Visit[]
  utcOffsetSeconds: UtcOffset
  nowMs: number
}) {
  const frame = useChartFrame()
  const { size, left, height, drop } = frame
  const model = groundChartModel(data.points, data.rain_days, utcOffsetSeconds, nowMs)
  if (model === null) return null
  const pw = CW - left - CR
  const ph = CH - CT - CB
  const x = (ms: number) => left + ((ms - model.fromMs) / (model.toMs - model.fromMs)) * pw
  const y = (pts: number) => CT + (1 - (pts - model.lo) / (model.hi - model.lo)) * ph
  // Rain bars rise from the floor to about half the plot at `rainTopMm`.
  const rainH = (mm: number) => (mm / model.rainTopMm) * ph * 0.55
  const dayW = pw / ((model.toMs - model.fromMs) / (24 * 3_600_000))
  const shown = visitsIn(visits, model.fromMs, model.toMs)
  const dayLabel = chartDay(utcOffsetSeconds)
  const hasRain = model.rain.length > 0 || model.rainGaps.length > 0
  // The wettest day carries its figure, so the bars have a scale on screen.
  const wettest = model.rain.reduce<(typeof model.rain)[number] | null>((m, r) => (m === null || r.mm > m.mm ? r : m), null)

  return (
    <div style={stack(spacing.listGapSm)}>
      <svg
        viewBox={`0 0 ${CW} ${height}`}
        role="img"
        aria-label={`Soil moisture at 5 cm${hasRain ? ' with daily rain at the station' : ''}, ${dayLabel(model.fromMs)} to ${dayLabel(model.toMs)}`}
        style={{ display: 'block', width: '100%', height: 'auto' }}
      >
        {model.ticks.map((t) => (
          <text key={t} x={left - 6} y={y(t) + drop} textAnchor="end" style={{ ...typeV2.axisTick, fontSize: size, fill: colorsV2.txtTab }}>
            {`${t}%`}
          </text>
        ))}
        <line x1={left} x2={CW - CR} y1={CT + ph} y2={CT + ph} stroke={colorsV2.line} strokeWidth={1} />
        {model.rain.map((r) => {
          const h = Math.max(1.5, rainH(r.mm))
          return (
            <path
              key={r.midMs}
              d={barPath(x(r.midMs) - dayW * 0.18, CT + ph - h, dayW * 0.36, h, 3)}
              fill={colorsV2.rainAmount}
              fillOpacity={0.35}
            />
          )
        })}
        {model.rainGaps.map((midMs) => (
          <rect
            key={`gap-${midMs}`}
            x={x(midMs) - dayW * 0.18}
            y={CT + ph - 8}
            width={dayW * 0.36}
            height={8}
            rx={1.5}
            fill="none"
            stroke={colorsV2.rainAmount}
            strokeOpacity={0.6}
            strokeWidth={1}
            strokeDasharray="2 2"
          />
        ))}
        {model.runs.map((run) =>
          run.length === 1 && run[0] !== undefined ? (
            <circle key={run[0].ms} cx={x(run[0].ms)} cy={y(run[0].pts)} r={1.5} fill={colorsV2.soil} />
          ) : (
            <path
              key={run[0]?.ms}
              d={run.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.ms).toFixed(1)} ${y(p.pts).toFixed(1)}`).join('')}
              fill="none"
              stroke={colorsV2.soil}
              strokeWidth={2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ),
        )}
        {/* After the line, haloed in the card colour, so the line never hides the figure. */}
        {wettest === null ? null : (
          <text
            // Held inside the drawing, which cuts off what runs past its edge.
            x={Math.min(CW - formatPrecipIn(wettest.mm).length * size * 0.27, Math.max(left, x(wettest.midMs)))}
            y={CT + ph - Math.max(1.5, rainH(wettest.mm)) - 4}
            textAnchor="middle"
            style={{ ...typeV2.axisTick, fontSize: size, fill: colorsV2.txtTab, stroke: colorsV2.card, strokeWidth: 4, strokeLinejoin: 'round', paintOrder: 'stroke' }}
          >
            {formatPrecipIn(wettest.mm)}
          </text>
        )}
        {model.latest === null ? null : (
          <circle cx={x(model.latest.ms)} cy={y(model.latest.pts)} r={4.5} fill={colorsV2.soil} stroke={colorsV2.card} strokeWidth={2.5} />
        )}
        <VisitMarks shown={shown} x={x} />
        <EdgeDates frame={frame} fromMs={model.fromMs} toMs={model.toMs} dayLabel={dayLabel} />
      </svg>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }} aria-hidden="true">
        <Key swatch={<i style={{ width: 14, height: 3, borderRadius: 2, background: colorsV2.soil, display: 'inline-block' }} />}>
          5 cm moisture
        </Key>
        {hasRain ? (
          <Key
            swatch={
              <i
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 2,
                  background: withOpacity(colorsV2.rainAmount, 0.35),
                  display: 'inline-block',
                }}
              />
            }
          >
            Daily rain at the station{model.rainGaps.length > 0 ? ', dashed where not all reported' : ''}
            {/* Wisconet's gauge may be unheated: a snowy day can read as none, so the key says so rather than let a bare floor read as dry. */}
            {data.station.network === 'wisconet' ? '. It may not count snow.' : ''}
          </Key>
        ) : null}
        <VisitKey shown={shown} dayLabel={dayLabel} />
      </div>
    </div>
  )
}

/* ------------------------------------------------------ shared chart parts */

type ShownVisit = { v: Visit; ms: number }

/** The visits inside a chart's window, oldest first. */
function visitsIn(visits: readonly Visit[], fromMs: number, toMs: number): ShownVisit[] {
  return visits
    .map((v) => ({ v, ms: Date.parse(v.observed_at) }))
    .filter((p) => Number.isFinite(p.ms) && p.ms >= fromMs && p.ms <= toMs)
}

/** `Nov 8` on the crag's clock. */
function chartDay(utcOffsetSeconds: UtcOffset): (ms: number) => string {
  return (ms) =>
    wallTimeAt(ms, utcOffsetSeconds)?.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) ?? EM_DASH
}

/**
 * A small caret under the axis at each visit: it marks the time without a
 * line across the data (owner, 2026-11-12: the full-height lines and day
 * bands got in the way). `VisitKey` names it.
 */
function VisitMarks({ shown, x }: { shown: readonly ShownVisit[]; x: (ms: number) => number }) {
  const top = CH - CB + 3
  return (
    <>
      {shown.map(({ v, ms }) => {
        const cx = x(ms)
        return (
          <path
            key={`visit-${v.id}`}
            d={`M${cx.toFixed(1)} ${top}L${(cx + 4.5).toFixed(1)} ${top + 7}L${(cx - 4.5).toFixed(1)} ${top + 7}Z`}
            fill={colorsV2.brandInk}
          />
        )
      })}
    </>
  )
}

/** The carets' key: the day for one visit, else the plural; nothing without one. */
function VisitKey({ shown, dayLabel }: { shown: readonly ShownVisit[]; dayLabel: (ms: number) => string }) {
  if (shown.length === 0) return null
  const only = shown.length === 1 ? shown[0] : undefined
  return (
    <Key
      swatch={
        <svg width={9} height={7} viewBox="0 0 9 7" style={{ display: 'inline-block' }}>
          <path d="M4.5 0L9 7L0 7Z" fill={colorsV2.brandInk} />
        </svg>
      }
    >
      {only === undefined ? 'Your visits' : `Your visit · ${dayLabel(only.ms)}`}
    </Key>
  )
}

/** The window's first and last dates under the plot. */
function EdgeDates({
  frame: { size, left, height },
  fromMs,
  toMs,
  dayLabel,
}: {
  frame: ChartFrame
  fromMs: number
  toMs: number
  dayLabel: (ms: number) => string
}) {
  return (
    <>
      <text x={left} y={height - 6} textAnchor="start" style={{ ...typeV2.axisTick, fontSize: size, fill: colorsV2.txtTab }}>
        {dayLabel(fromMs)}
      </text>
      <text x={CW - CR} y={height - 6} textAnchor="end" style={{ ...typeV2.axisTick, fontSize: size, fill: colorsV2.txtTab }}>
        {dayLabel(toMs)}
      </text>
    </>
  )
}

/* ---------------------------------------------------------------- visits */

function Visits({
  visits,
  river,
  soil,
  utcOffsetSeconds,
}: {
  visits: GaugesCardProps['visits']
  river: readonly RiverGaugeReading[] | undefined
  soil: SoilReading | null
  utcOffsetSeconds: UtcOffset
}) {
  if (visits === undefined) return null
  if (visits.isError) return <p style={typeV2.note}>Couldn&rsquo;t load your visits, so none are marked.</p>
  const list = visits.data ?? []
  if (list.length === 0) return null
  const dateOf = (iso: string) =>
    wallTimeAt(Date.parse(iso), utcOffsetSeconds)?.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }) ?? EM_DASH
  // Closed by default (owner, 2026-11-12): the marks on the charts carry the
  // dates, and the descriptions open on demand at the foot of the card.
  return (
    <details className="wt6-why" style={{ borderTop: `1px solid ${colorsV2.line}`, paddingTop: spacing.listGapSm }}>
      <summary style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '32px', cursor: 'pointer' }}>
        <span style={{ ...typeV2.gaugeLabel, color: colorsV2.txtMuted }}>Your visits</span>
        <span style={{ ...typeV2.axisTick, fontSize: 12, color: colorsV2.txtMuted, marginLeft: 'auto' }}>{list.length}</span>
      </summary>
      <div style={{ ...stack(spacing.listGapSm), marginTop: spacing.listGapSm }}>
        {[...list].reverse().map((v) => {
          const at = Date.parse(v.observed_at)
          const rivers = (river ?? []).map((r) => {
            const ft = riverHeightNear(r.points, at)
            return `River ${ft === null ? EM_DASH : formatFt(ft)}`
          })
          const groundAt = soil === null ? null : groundNear(soil.points, at)
          const grounds = soil === null ? [] : [`Ground ${groundAt === null ? EM_DASH : formatVwc(groundAt)}`]
          const facts = [`You saw ${OBSERVED_CONDITIONS_LABEL[v.observed_conditions].toLowerCase()}`, ...rivers, ...grounds].join(' · ')
          return (
            <div key={v.id} style={stack(spacing.micro)}>
              <span style={{ ...typeV2.rowSmall, fontSize: 14, fontWeight: 600, color: colorsV2.txt1 }}>
                <i
                  aria-hidden="true"
                  style={{
                    display: 'inline-block',
                    width: 10,
                    height: 12,
                    marginRight: 6,
                    verticalAlign: -1,
                    background: withOpacity(colorsV2.txt1, 0.1),
                    borderLeft: `2px solid ${colorsV2.brandInk}`,
                  }}
                />
                {dateOf(v.observed_at)}
              </span>
              <span style={{ ...typeV2.axisTick, fontSize: 12, color: colorsV2.txt2 }}>{facts}</span>
              {v.message === null ? null : <span style={typeV2.note}>{v.message}</span>}
            </div>
          )
        })}
      </div>
    </details>
  )
}

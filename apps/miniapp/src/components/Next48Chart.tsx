import { useState } from 'react'
import { colorsV2 } from '@weatherteam6/design/tokens'
import { EM_DASH, formatPrecipIn, mmToIn, spanPrecipNoun, type HourlySample, type UtcOffset, wallDateAt, localMidnight } from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { formatLocalHour } from '../lib/format.js'
import { HOUR_MS, next48Figures } from '../lib/next48.js'
import { weekdayOf } from '../lib/precipHistory.js'
import { bleed } from './charts/DayCharts.js'
import { barPath } from './charts/DayStrip.js'
import { chartColorsV2 } from './charts/chartStyle.js'
import { LABEL_FONT, LABEL_SIZE, Label, LiquidFrame, ScaleFigure, runsOf, scale, timeAxis } from './charts/liquid.js'
import { WIDEST } from './Steady.js'
import { useLabelUnits } from '../hooks/useLabelUnits.js'

/**
 * The Precip tab's next 48 hours (WT6 UI Fix mockup, owner 2026-12-06,
 * superseding 2026-10-30's six-hour blocks there): the likeliest hour's chance,
 * the total and the wettest hour, then the chance of rain as a line over the
 * rain per hour as guide-line bars (owner, 2026-12-10: Hourly's lane style,
 * narrow rounded bars over dashed guides at thirds), one cursor through both.
 *
 * Both series are stamped at the end of the hour they cover (`weather.md`):
 * a bar spans the hour before its stamp and the chance sits mid-hour. The
 * amount is the ensemble mean, the one figure that adds up; its scale is
 * printed (`0.05 in`), and floors at 0.05 in so a trace stays a trace.
 *
 * A row of day pills heads the chart, one per local day the window touches,
 * each as wide as its hours, with a dashed line down both charts at each
 * midnight (owner, 2026-12-12, option C): where the day changes reads at a
 * glance. The row is fixed height, so nothing moves as the hour read does.
 */

/** The bars' floor: 0.05 in in an hour, as the past week's hours. */
const HOUR_FLOOR_MM = 0.05 * 25.4
/** The day pills' row above the chance chart. */
const DAY_ROW = 18
const DAY_GAP = 6
const HEAD = DAY_ROW + DAY_GAP
const H = 200 + HEAD
const CHANCE_TOP = 20 + HEAD
const CHANCE_BASE = 104 + HEAD
const RAIN_BASE = 176 + HEAD
/** A day name's size in its pill, and the pill too narrow to hold one at that size. */
const DAY_NAME = 12
const DAY_NAME_MIN_W = 28
const RAIN_H = 44

function Figure({ value, unit, label }: { value: string; unit: string | null; label: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <b style={{ ...typeV2.cragFigure, display: 'block', color: colorsV2.txt1, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
        {value}
        {unit === null || value === EM_DASH ? null : (
          <small style={{ ...typeV2.gradeValue, fontWeight: 500, color: colorsV2.txt2, marginLeft: 2 }}>{unit}</small>
        )}
      </b>
      <span style={{ ...typeV2.statLabel, display: 'block', marginTop: 4 }}>{label}</span>
    </div>
  )
}

/** `0.12`; a trace as `<0.01` (owner, 2026-12-12), never `0.00`; a dash for a gap. */
const inches = (mm: number | null) => (mm === null ? EM_DASH : mm > 0 && mmToIn(mm) < 0.005 ? '<0.01' : mmToIn(mm).toFixed(2))

export function Next48Chart({
  hours,
  utcOffsetSeconds,
  nowMs,
}: {
  /** The next 48 hours, from `hoursAhead`. */
  hours: readonly HourlySample[]
  utcOffsetSeconds: UtcOffset
  nowMs: number
}) {
  const [readMs, setReadMs] = useState<number | null>(null)
  const units = useLabelUnits()
  const pts = hours
    .map((h) => ({ h, t: Date.parse(h.valid_at) }))
    .filter((p) => Number.isFinite(p.t))
  const first = pts[0]
  const last = pts[pts.length - 1]
  if (first === undefined || last === undefined) {
    return <p style={{ ...typeV2.body, margin: 0 }}>No hourly forecast for the next 48 hours.</p>
  }

  const figures = next48Figures(hours)
  const dayName = units(DAY_NAME)
  const local = (ms: number) => wallDateAt(ms, utcOffsetSeconds) ?? ''
  /** `Mon 3 PM`: the hour a stamp ends, named by its start. */
  const hourName = (stampMs: number) => `${weekdayOf(local(stampMs - HOUR_MS))} ${formatLocalHour(stampMs - HOUR_MS, utcOffsetSeconds) ?? ''}`.trim()

  const wettest = figures.wettestMm ?? 0
  const topMm = Math.max(HOUR_FLOOR_MM, wettest)
  const axis = timeAxis(first.t - HOUR_MS, last.t, { left: 0, right: 4 }, units(LABEL_SIZE))
  const yC = scale(0, 100, CHANCE_BASE, CHANCE_TOP)
  const yR = scale(0, topMm, RAIN_BASE, RAIN_BASE - RAIN_H)
  // An hour is read by its start, as Hourly's rows are (`snap="floor"`): the line
  // marks where the hour begins and its bar covers it. The chance sits mid-hour.
  const start = (t: number) => t - HOUR_MS
  const mid = (t: number) => t - HOUR_MS / 2
  const instants = pts.map((p) => start(p.t))
  const read = readMs !== null && instants.includes(readMs) ? readMs : figures.highest !== null ? start(figures.highest.stampMs) : (instants[0] ?? null)
  const readHour = read === null ? undefined : pts.find((p) => start(p.t) === read)?.h

  const runs = runsOf(
    pts.map((p) => ({ t: p.t, pct: p.h.precip_chance_pct })),
    (p) => p.pct !== null,
  )
  const line = (run: readonly { t: number; pct: number | null }[]) =>
    run.map((p, i) => `${i === 0 ? 'M' : 'L'}${axis.x(mid(p.t)).toFixed(1)} ${yC(p.pct ?? 0).toFixed(1)}`).join('')

  // Snow is not rain (owner, 2026-12-12): one noun for the 48 hours, from the models' split.
  const noun = spanPrecipNoun(pts.map((p) => p.h.precip_kind))
  const amountLabel = noun === 'rain' ? 'Rain per hour' : `${noun.charAt(0).toUpperCase()}${noun.slice(1)} per hour, as water`

  // The local days the window touches, split at each midnight it crosses.
  // Counted on the clock, not found among the hours, so a missing hour cannot hide one.
  const midnights: number[] = []
  const firstDay = Date.parse(`${local(axis.fromMs)}T00:00:00Z`)
  for (let day = 1; ; day++) {
    // Dates are stepped, not hours: a clock-change day is 23 or 25 hours long.
    const date = new Date(firstDay + day * 24 * HOUR_MS)
    const at = Number.isFinite(date.getTime()) ? localMidnight(date.toISOString().slice(0, 10), utcOffsetSeconds) : null
    if (at === null || at >= axis.toMs) break
    midnights.push(at)
  }
  const bounds = [axis.fromMs, ...midnights, axis.toMs]
  const days = bounds.slice(0, -1).map((a, i) => ({ a, b: bounds[i + 1] ?? a, name: weekdayOf(local(a)) }))

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <Figure
          value={figures.highest === null ? EM_DASH : String(figures.highest.pct)}
          unit="%"
          label={figures.highest === null ? 'Highest chance' : `Highest, ${hourName(figures.highest.stampMs)}`}
        />
        <Figure value={inches(figures.totalMm)} unit="in" label="Total" />
        <Figure value={inches(figures.wettestMm)} unit="in" label="Wettest hour" />
      </div>
      <div style={{ ...bleed, marginTop: 14 }}>
        <LiquidFrame
          height={H}
          top={CHANCE_TOP - 8}
          bottom={H - RAIN_BASE}
          axis={axis}
          instants={instants}
          utcOffsetSeconds={utcOffsetSeconds}
          nowMs={nowMs}
          read={{ ms: read, onRead: setReadMs }}
          snap="floor"
          title={`Next 48 hours: chance of ${noun} as a line, the ensemble mean's ${noun} per hour as bars`}
          readLabel={readHour === undefined ? undefined : hourName(Date.parse(readHour.valid_at))}
          readLabelWidest={['Wed 12 AM', 'Wed 12 PM', 'Mon 12 AM', 'Mon 12 PM']}
          readout={
            readHour === undefined
              ? []
              : [
                  { label: 'Chance', value: readHour.precip_chance_pct === null ? EM_DASH : `${readHour.precip_chance_pct}%`, color: colorsV2.rainMark, widest: WIDEST.percent },
                  { label: 'Amount', value: formatPrecipIn(readHour.precip_mm_mean), color: colorsV2.rainAmount, widest: ['0.00 in', '<0.01 in'] },
                ]
          }
        >
          {days.map((d) => {
            const x0 = axis.x(d.a) + (d.a === axis.fromMs ? 0 : 1.5)
            const x1 = axis.x(d.b) - (d.b === axis.toMs ? 0 : 1.5)
            return (
              <g key={d.a}>
                <rect x={x0} y={0} width={Math.max(0, x1 - x0)} height={DAY_ROW} rx={DAY_ROW / 2} fill={colorsV2.raised} />
                {x1 - x0 < (DAY_NAME_MIN_W * dayName) / DAY_NAME ? null : (
                  <text x={x0 + 8} y={DAY_ROW / 2 + dayName / 3} fontFamily={LABEL_FONT} fontSize={dayName} fontWeight={700} fill={colorsV2.txt1}>
                    {d.name}
                  </text>
                )}
              </g>
            )
          })}
          {midnights.map((ms) => (
            <line key={ms} x1={axis.x(ms)} x2={axis.x(ms)} y1={DAY_ROW} y2={RAIN_BASE} stroke={colorsV2.txt1} strokeOpacity={0.18} strokeDasharray="2 3" />
          ))}
          <Label x={axis.left} y={10 + HEAD} anchor="start">{`Chance of ${noun}`}</Label>
          {[0, 50, 100].map((v) => (
            <g key={v}>
              <line x1={axis.left} x2={axis.right} y1={yC(v)} y2={yC(v)} stroke={chartColorsV2.grid} />
              <ScaleFigure side="end" y={yC(v)}>{`${v}%`}</ScaleFigure>
            </g>
          ))}
          {runs.map((run) => {
            const d = line(run)
            const a = run[0]
            const b = run[run.length - 1]
            if (a === undefined || b === undefined) return null
            return (
              <g key={a.t}>
                <path
                  d={`${d}L${axis.x(mid(b.t)).toFixed(1)} ${yC(0)}L${axis.x(mid(a.t)).toFixed(1)} ${yC(0)}Z`}
                  fill={colorsV2.rainMark}
                  fillOpacity={0.16}
                />
                {run.length === 1 ? (
                  <circle cx={axis.x(mid(a.t))} cy={yC(a.pct ?? 0)} r={2} fill={colorsV2.rainMark} />
                ) : (
                  // The stream-in's bead rides the chance line (`StreamIn`, `data-line`).
                  <path d={d} fill="none" stroke={colorsV2.rainMark} strokeWidth={2} strokeLinejoin="round" data-line="" />
                )}
              </g>
            )
          })}
          <Label x={axis.left} y={RAIN_BASE - RAIN_H - 10} anchor="start">{amountLabel}</Label>
          <Label x={axis.right} y={RAIN_BASE - RAIN_H - 10} anchor="end">{`to ${mmToIn(topMm).toFixed(2)} in`}</Label>
          {[1 / 3, 2 / 3].map((f) => (
            <line key={f} x1={axis.left} x2={axis.right} y1={RAIN_BASE - f * RAIN_H} y2={RAIN_BASE - f * RAIN_H} stroke={colorsV2.line} strokeDasharray="3 3" />
          ))}
          <line x1={axis.left} x2={axis.right} y1={RAIN_BASE + 0.5} y2={RAIN_BASE + 0.5} stroke={colorsV2.line} />
          {pts.map(({ h, t }) => {
            const mm = h.precip_mm_mean
            const x0 = axis.x(t - HOUR_MS) + 0.6
            const w = Math.max(1, axis.x(t) - axis.x(t - HOUR_MS) - 1.2)
            const lit = start(t) === read
            // The hour read gets a soft column behind it, as Hourly's lanes.
            const column = lit ? <rect x={x0} y={RAIN_BASE - RAIN_H} width={w} height={RAIN_H} rx={2} fill={colorsV2.txt1} fillOpacity={0.07} /> : null
            if (mm === null) {
              // An hour nobody answered: ruled, never an empty (dry) one.
              return <rect key={t} x={x0} y={RAIN_BASE - RAIN_H} width={w} height={RAIN_H} fill={chartColorsV2.grid} fillOpacity={0.35} />
            }
            if (mm <= 0) return column === null ? null : <g key={t}>{column}</g>
            const top = Math.min(yR(Math.min(mm, topMm)), RAIN_BASE - 2)
            const bw = Math.max(1.5, w * 0.56)
            return (
              <g key={t}>
                {column}
                <path d={barPath(x0 + (w - bw) / 2, top, bw, RAIN_BASE - top, 2)} fill={colorsV2.rainAmount} fillOpacity={lit ? 1 : 0.85} />
              </g>
            )
          })}
        </LiquidFrame>
      </div>
    </div>
  )
}

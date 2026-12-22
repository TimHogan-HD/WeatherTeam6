import { colorsV2 } from '@weatherteam6/design/tokens'
import { cToF, mmToIn, type TripTrendPoint } from '@weatherteam6/types'
import { useLabelUnits } from '../../hooks/useLabelUnits.js'
import { TEXT_FLOOR_PX } from '../../lib/labelUnits.js'
import { typeV2 } from '../../theme/tokens.css.js'
import { barPath } from '../charts/DayStrip.js'
import { chartColors, chartColorsV2, BAR_MIN_H, BAR_RADIUS, LINE_W, WHISKER_W } from '../charts/chartStyle.js'
import { extent, linearScale, linePath, padExtent } from '../charts/geometry.js'
import { niceTicks } from '../../lib/chartTicks.js'
import { dateLabel, deviceToday, rainCompared, trendMarks } from '../../lib/trips.js'

const VIEW_W = 420
const PAD_L = 48
const PAD_R = 40
const PAD_T = 12
const PAD_B = 36
const PLOT_B = 168
/** The x axis's title: its dates are when each forecast was made, not trip days. */
const X_TITLE = 'Forecast made on →'
const RAIN_COLOR = chartColorsV2.rain
const HIGH_COLOR = chartColors.temperature

/** An axis label inside the SVG, which takes `fill` rather than `color`. */
function tickProps(fill: string, size: number) {
  return { fill, fontFamily: typeV2.axisTick.fontFamily, fontSize: size }
}

/** The rain axis never shrinks below a tenth of an inch, so a dry trip still reads as dry. */
const RAIN_MIN_TOP_IN = 0.1

/**
 * The forecast trend: the trip's rain total at each recording, as a bar with
 * its range as a whisker, on the left axis in inches; the warmest high as a
 * line on the right axis in °F. Each axis wears its series' colour. x is when
 * the recording was made, and the axis says so: read without it, the dates
 * look like the trip's own days.
 *
 * **A total over part of the trip is a hollow bar**: it jumps when the next day
 * enters the horizon, and filled it would read as the forecast getting wetter.
 */
export function TripTrendChart({ points }: { points: readonly TripTrendPoint[] }) {
  // The gutters grow with the labels, which grow on a narrow phone to hold 12 px.
  const size = useLabelUnits(VIEW_W)(TEXT_FLOOR_PX)
  const grow = size / TEXT_FLOOR_PX
  const padL = PAD_L * grow
  const padR = PAD_R * grow
  const height = PLOT_B + PAD_B * grow
  const marks = trendMarks(points)
  const first = marks[0]
  const last = marks[marks.length - 1]
  if (first === undefined || last === undefined) return null

  const x = linearScale(
    first.ms === last.ms ? { min: first.ms - 1, max: first.ms + 1 } : { min: first.ms, max: last.ms },
    padL + 14,
    VIEW_W - padR - 14,
  )

  const rainTop = Math.max(
    RAIN_MIN_TOP_IN,
    ...marks.flatMap((m) => [m.p90Mm, m.rainMm].flatMap((v) => (v === null ? [] : [mmToIn(v)]))),
  )
  const rainTicks = niceTicks(0, rainTop, 3, 0.1)
  const rainMax = Math.max(rainTop, ...rainTicks)
  const yRain = linearScale({ min: 0, max: rainMax }, PLOT_B, PAD_T)

  const highsF = marks.map((m) => (m.highC === null ? null : cToF(m.highC)))
  const highExtent = extent(highsF)
  const highDomain = highExtent === null ? null : padExtent(highExtent, 0.2, 10)
  const highTicks = highDomain === null ? [] : niceTicks(highDomain.min, highDomain.max, 3)
  // The axis runs tick to tick, so the warmest high always sits under the top label.
  const yHigh =
    highDomain === null
      ? null
      : linearScale({ min: highTicks[0] ?? highDomain.min, max: highTicks[highTicks.length - 1] ?? highDomain.max }, PLOT_B, PAD_T)

  const barW = Math.max(3, Math.min(14, ((VIEW_W - padL - padR) / marks.length) * 0.45))
  const highPoints = yHigh === null
    ? []
    : marks.flatMap((m, i) => {
        const f = highsF[i]
        return f === null || f === undefined ? [] : [{ x: x(m.ms), y: yHigh(f) }]
      })

  const lastRain = last.rainMm === null ? null : mmToIn(last.rainMm)
  // Two totals are read out together only when both cover the same days, as the chips are.
  const rain = rainCompared(points)
  const lastHigh = highsF[highsF.length - 1] ?? null
  const label =
    `Forecast trend over ${marks.length} ${marks.length === 1 ? 'recording' : 'recordings'}.` +
    (rain !== null
      ? ` Trip rain ${mmToIn(rain.first).toFixed(2)} inches, now ${mmToIn(rain.last).toFixed(2)}.`
      : lastRain !== null
        ? ` Trip rain now ${lastRain.toFixed(2)} inches.`
        : '') +
    (lastHigh !== null ? ` Warmest high now ${Math.round(lastHigh)} degrees.` : '') +
    (marks.some((m) => m.partial) ? ' Hollow bars cover part of the trip.' : '')

  const xLabels =
    marks.length === 1 || deviceToday(new Date(first.ms)) === deviceToday(new Date(last.ms)) ? [last] : [first, last]

  return (
    <svg viewBox={`0 0 ${VIEW_W} ${height}`} width="100%" role="img" aria-label={label} style={{ display: 'block' }}>
      {rainTicks.map((v, i) => (
        <g key={`r${v}`}>
          <line
            x1={padL}
            x2={VIEW_W - padR}
            y1={yRain(v)}
            y2={yRain(v)}
            stroke={colorsV2.grid}
            strokeDasharray={i === 0 ? undefined : '2 4'}
          />
          <text x={padL - 6} y={yRain(v) + 3 * grow} textAnchor="end" {...tickProps(RAIN_COLOR, size)}>
            {i === rainTicks.length - 1 ? `${v.toFixed(1)} in` : v.toFixed(1)}
          </text>
        </g>
      ))}
      {yHigh === null
        ? null
        : highTicks.map((v, i) => (
            <text key={`h${v}`} x={VIEW_W - padR + 6} y={yHigh(v) + 3 * grow} {...tickProps(HIGH_COLOR, size)}>
              {i === highTicks.length - 1 ? `${v}°F` : `${v}°`}
            </text>
          ))}
      {marks.map((m) => {
        if (m.rainMm === null) return null
        const top = Math.min(yRain(mmToIn(m.rainMm)), PLOT_B - BAR_MIN_H)
        const cx = x(m.ms)
        return (
          <g key={m.ms}>
            <path
              data-rain-bar=""
              d={barPath(cx - barW / 2, top, barW, PLOT_B - top, BAR_RADIUS)}
              fill={m.partial ? 'none' : RAIN_COLOR}
              fillOpacity={m.partial ? undefined : m === last ? 0.9 : 0.55}
              stroke={m.partial ? RAIN_COLOR : 'none'}
              strokeWidth={m.partial ? 1.2 : undefined}
              data-partial={m.partial ? 'true' : undefined}
            />
            {m.p10Mm === null || m.p90Mm === null ? null : (
              <>
                <line
                  x1={cx}
                  x2={cx}
                  y1={yRain(mmToIn(m.p90Mm))}
                  y2={yRain(mmToIn(m.p10Mm))}
                  stroke={RAIN_COLOR}
                  strokeWidth={WHISKER_W}
                  strokeOpacity={0.8}
                />
                <line
                  x1={cx - barW / 2}
                  x2={cx + barW / 2}
                  y1={yRain(mmToIn(m.p90Mm))}
                  y2={yRain(mmToIn(m.p90Mm))}
                  stroke={RAIN_COLOR}
                  strokeWidth={WHISKER_W}
                  strokeOpacity={0.8}
                />
              </>
            )}
          </g>
        )
      })}
      {highPoints.length > 1 ? (
        <path d={linePath(highPoints)} fill="none" stroke={HIGH_COLOR} strokeWidth={LINE_W} strokeLinejoin="round" />
      ) : null}
      {highPoints.map((p, i) => (
        <circle
          key={i}
          cx={p.x}
          cy={p.y}
          r={i === highPoints.length - 1 ? 4.5 : 3}
          fill={HIGH_COLOR}
          stroke={colorsV2.card}
          strokeWidth={1.5}
        />
      ))}
      {xLabels.map((m, i) => (
        <text
          key={`x${m.ms}`}
          x={x(m.ms)}
          y={PLOT_B + 16 * grow}
          textAnchor={marks.length === 1 ? 'middle' : xLabels.length === 2 && i === 0 ? 'start' : 'end'}
          {...tickProps(colorsV2.txtMuted, size)}
        >
          {dateLabel(deviceToday(new Date(m.ms)))}
        </text>
      ))}
      <text x={(padL + VIEW_W - padR) / 2} y={height - 4} textAnchor="middle" {...tickProps(colorsV2.txt2, size)}>
        {X_TITLE}
      </text>
    </svg>
  )
}

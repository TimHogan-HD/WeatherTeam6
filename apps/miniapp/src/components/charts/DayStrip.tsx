import { colorsV2 } from '@weatherteam6/design/tokens'
import type { StripMark, StripPrecip } from '@weatherteam6/types'
import { scoreRampColor } from './chartStyle.js'

/**
 * One day's hours as columns (WT6 UI Fix mockup, owner 2026-12-06), drawn as
 * guide-line bars (owner, 2026-12-10, the style picked for Hourly's lanes:
 * Apple Weather's hourly bars): a narrow bar per hour with a rounded top, in
 * the score's colour, to the score on a fixed 0–100 scale, over a baseline and
 * faint dashed guides at a third and two thirds of it. There is no track. Rain
 * is a short blue bar; an unread hour a dashed empty column, never a fill a
 * reader could take for a score (defect class 1; a 0 still draws a sliver).
 * Decorative: the row it sits in says the day in words.
 *
 * - `selectedHour`: a soft column sits behind that hour and the rest sit a
 *   shade back, so the hour the big figure reads stands out (the Conditions
 *   list's card, and today's current hour on Daily).
 *
 * Short (owner, 2026-12-07: the strips overpowered Daily and the list), in the
 * app's full score colours: a faded fill read as not the app. A strip under
 * `GUIDE_MIN_HEIGHT` (the list's week grid) draws only the baseline: two
 * guides in 16 px are noise.
 *
 * - `precipLane` (Daily): a wet hour keeps its bar, and its precipitation is
 *   a tick in a lane above it, taller for more (`PRECIP_STEPS_MM`), cyan as
 *   rain, pale where the air is near freezing. A rain stub in place of the
 *   score read as a near-zero hour (owner, 2026-12-09).
 * - `hourTicks` (Daily): a short mark under every `hourTicks`th hour from the
 *   first, under the column `StripScale` labels, so each strip carries its own
 *   time (owner, 2026-12-09: "some indication of time on the bar").
 */
const W = 338

/** The time marks' row under the bars. */
const TIME_ROW = 5

/** The lane above the bars, and the gap between a tick and its bar. */
export const PRECIP_LANE = 7
const LANE_GAP = 1.5

/**
 * Where a tick steps up, ensemble mean mm in the hour: under 1 mm (0.04 in) the
 * shortest, to 4 mm (0.16 in) the middle, above that the tallest. Daily's
 * About note prints these, so the size of a tick has a scale.
 */
export const PRECIP_STEPS_MM = [1, 4] as const

/** A tick's height in the lane: a third, two thirds or all of it. */
export function precipTickHeight(mm: number): number {
  const lane = PRECIP_LANE - LANE_GAP
  const step = mm < PRECIP_STEPS_MM[0] ? 1 : mm < PRECIP_STEPS_MM[1] ? 2 : 3
  return (lane * step) / 3
}

/**
 * Near freezing (may be snow or a mix) is pale, above it the rain-amount cyan.
 * An unknown temperature is muted: cyan would claim the air is above freezing.
 */
export function precipColor(p: StripPrecip): string {
  return p.cold === null ? colorsV2.txtMuted : p.cold ? colorsV2.precipSnow : colorsV2.rainAmount
}

/** Below this height a strip draws its baseline but no guides. */
const GUIDE_MIN_HEIGHT = 18

/** A bar's share of its column, as Hourly's lanes (22% in from each side). */
const BAR_SHARE = 0.56

/** A bar with a rounded top and nearly square foot, standing on `y + h`. */
export function barPath(x: number, y: number, w: number, h: number, r: number): string {
  const t = Math.min(r, w / 2, h / 2)
  const b = Math.min(1, t)
  return `M${x},${y + h - b}V${y + t}Q${x},${y} ${x + t},${y}H${x + w - t}Q${x + w},${y} ${x + w},${y + t}V${y + h - b}Q${x + w},${y + h} ${x + w - b},${y + h}H${x + b}Q${x},${y + h} ${x},${y + h - b}Z`
}

export function DayStrip({
  marks,
  height = 18,
  width = W,
  gap: gapPx,
  selectedHour = null,
  precipLane = false,
  hourTicks = null,
}: {
  marks: readonly StripMark[]
  /** The bars' height; `precipLane` adds its lane above. */
  height?: number
  width?: number
  gap?: number
  selectedHour?: number | null
  precipLane?: boolean
  /** Mark every this-many hours under the bars, from the first; null draws none. */
  hourTicks?: number | null
}) {
  if (marks.length === 0) return null
  const top = precipLane ? PRECIP_LANE : 0
  const base = height
  const below = hourTicks === null ? 0 : TIME_ROW
  const total = top + base + below
  const cw = width / marks.length
  const gap = gapPx ?? Math.max(1, cw * 0.14)
  const w = cw - gap
  const rx = Math.min(2, w / 4)
  const bw = Math.max(1.5, cw * BAR_SHARE)
  const br = Math.min(3, bw / 2)
  const guides = height >= GUIDE_MIN_HEIGHT ? [1 / 3, 2 / 3] : []
  return (
    <svg viewBox={`0 0 ${width} ${total}`} width="100%" height={total} preserveAspectRatio="none" aria-hidden="true" style={{ display: 'block' }}>
      {guides.map((f) => (
        <line key={f} data-strip-guide="" x1={0} x2={width} y1={top + base - f * base} y2={top + base - f * base} stroke={colorsV2.line} strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
      ))}
      <line x1={0} x2={width} y1={top + base - 0.5} y2={top + base - 0.5} stroke={colorsV2.line} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {hourTicks === null
        ? null
        : marks.map((m, i) =>
            i % hourTicks !== 0 ? null : (
              <rect key={`t-${m.hour}`} data-strip-time="" x={(i + 0.5) * cw - 0.75} y={top + base + 1.5} width={1.5} height={TIME_ROW - 1.5} fill={colorsV2.txtMuted} />
            ),
          )}
      {marks.map((m, i) => {
        const x = i * cw + gap / 2
        const bx = (i + 0.5) * cw - bw / 2
        const wet = precipLane && (m.kind === 'score' || m.kind === 'gap') && m.precip !== undefined ? m.precip : null
        const tick =
          wet === null ? null : (
            <rect
              data-strip-precip={wet.cold === null ? 'unknown' : wet.cold ? 'cold' : 'rain'}
              x={bx}
              y={top - LANE_GAP - precipTickHeight(wet.mm)}
              width={bw}
              height={precipTickHeight(wet.mm)}
              rx={Math.min(1, br)}
              fill={precipColor(wet)}
            />
          )
        if (m.kind === 'score') {
          const h = Math.max(2, (m.score / 100) * base)
          const lit = selectedHour === m.hour
          return (
            <g key={m.hour} data-strip={lit ? 'score-lit' : 'score'}>
              {lit ? <rect data-strip-column="" x={x} y={top} width={w} height={base} rx={rx} fill={colorsV2.txt1} fillOpacity={0.07} /> : null}
              <path data-h={h.toFixed(2)} d={barPath(bx, top + base - h, bw, h, br)} fill={scoreRampColor(m.score)} fillOpacity={lit || selectedHour === null ? 1 : 0.85} />
              {tick}
            </g>
          )
        }
        if (m.kind === 'rain') {
          return (
            <g key={m.hour} data-strip="rain">
              <path d={barPath(bx, top + base - 5, bw, 5, br)} fill={colorsV2.rainMark} />
            </g>
          )
        }
        return (
          <g key={m.hour} data-strip={m.kind}>
            {m.kind === 'gap' ? (
              <rect x={x + 0.5} y={top + 0.5} width={Math.max(0, w - 1)} height={base - 1} rx={rx} fill="none" stroke={colorsV2.txtTab} strokeWidth={1} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
            ) : null}
            {tick}
          </g>
        )
      })}
    </svg>
  )
}

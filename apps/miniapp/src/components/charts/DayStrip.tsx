import { colorsV2 } from '@weatherteam6/design/tokens'
import type { StripMark, StripPrecip } from '@weatherteam6/types'
import { scoreRampColor } from './chartStyle.js'

/**
 * One day's hours as columns (WT6 UI Fix mockup, owner 2026-12-06), drawn as
 * meters (owner, 2026-12-07, look "B Meter"): every hour is a full-height
 * track, filled from the bottom in the score's colour to the score on a fixed
 * 0–100 scale. Rain is a short blue bar in its track; an unread hour an empty
 * track, never a fill a reader could take for a score (defect class 1; a 0
 * still fills a sliver). Decorative: the row it sits in says the day in words.
 *
 * - `selectedHour`: that hour is outlined, and the rest sit a shade back, so
 *   the hour the big figure reads stands out (the Conditions list's card, and
 *   today's current hour on Daily).
 *
 * Short (owner, 2026-12-07: the strips overpowered Daily and the list), in the
 * app's full score colours: a faded fill read as not the app.
 *
 * - `precipLane` (Daily): a wet hour keeps its meter, and its precipitation is
 *   a tick in a lane above it, taller for more (`PRECIP_STEPS_MM`), cyan as
 *   rain, pale where the air is near freezing. A rain stub in place of the
 *   score read as a near-zero hour (owner, 2026-12-09).
 * - `hourTicks` (Daily): a short mark under every `hourTicks`th hour from the
 *   first, under the column `StripScale` labels, so each strip carries its own
 *   time (owner, 2026-12-09: "some indication of time on the bar").
 */
const W = 338

/** The time marks' row under the meters. */
const TIME_ROW = 5

/** The lane above the meters, and the gap between a tick and its meter. */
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
  /** The meters' height; `precipLane` adds its lane above. */
  height?: number
  width?: number
  gap?: number
  selectedHour?: number | null
  precipLane?: boolean
  /** Mark every this-many hours under the meters, from the first; null draws none. */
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
  return (
    <svg viewBox={`0 0 ${width} ${total}`} width="100%" height={total} preserveAspectRatio="none" aria-hidden="true" style={{ display: 'block' }}>
      {hourTicks === null
        ? null
        : marks.map((m, i) =>
            i % hourTicks !== 0 ? null : (
              <rect key={`t-${m.hour}`} data-strip-time="" x={(i + 0.5) * cw - 0.75} y={top + base + 1.5} width={1.5} height={TIME_ROW - 1.5} fill={colorsV2.txtMuted} />
            ),
          )}
      {marks.map((m, i) => {
        const x = i * cw + gap / 2
        const track = <rect x={x} y={top} width={w} height={base} rx={rx} fill={colorsV2.raised} />
        const wet = precipLane && (m.kind === 'score' || m.kind === 'gap') && m.precip !== undefined ? m.precip : null
        const tick =
          wet === null ? null : (
            <rect
              data-strip-precip={wet.cold === null ? 'unknown' : wet.cold ? 'cold' : 'rain'}
              x={x}
              y={top - LANE_GAP - precipTickHeight(wet.mm)}
              width={w}
              height={precipTickHeight(wet.mm)}
              rx={Math.min(1, rx)}
              fill={precipColor(wet)}
            />
          )
        if (m.kind === 'score') {
          const h = Math.max(2, (m.score / 100) * base)
          const lit = selectedHour === m.hour
          return (
            <g key={m.hour} data-strip={lit ? 'score-lit' : 'score'}>
              {track}
              <rect x={x} y={top + base - h} width={w} height={h} rx={rx} fill={scoreRampColor(m.score)} fillOpacity={lit || selectedHour === null ? 1 : 0.85} />
              {lit ? <rect x={x} y={top} width={w} height={base} rx={rx} fill="none" stroke={colorsV2.txt1} strokeWidth={1.2} /> : null}
              {tick}
            </g>
          )
        }
        if (m.kind === 'rain') {
          return (
            <g key={m.hour} data-strip="rain">
              {track}
              <rect x={x} y={top + base - 5} width={w} height={5} rx={1} fill={colorsV2.rainMark} />
            </g>
          )
        }
        return (
          <g key={m.hour} data-strip={m.kind}>
            {track}
            {tick}
          </g>
        )
      })}
    </svg>
  )
}

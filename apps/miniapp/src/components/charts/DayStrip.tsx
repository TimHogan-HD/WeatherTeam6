import { colors, colorsV2 } from '@weatherteam6/design/tokens'
import type { StripMark } from '@weatherteam6/types'
import { scoreRampColor } from './chartStyle.js'

/**
 * One day's hours as columns (WT6 UI Fix mockup, owner 2026-12-06, the bar
 * style T asked back for): height is the score on a fixed 0–100 scale, colour
 * its place on the score ramp. Rain is a short blue bar; dark and unread hours
 * a flat stub. Decorative: the row it sits in says the day in words.
 *
 * The Conditions list's card adds two things (`combined.html`, `renderList`):
 * - `selectedHour`: that hour is lit and the rest dimmed to the bar ink with a
 *   cap in their colour, so the hour the big figure reads stands out.
 * - `run`: the day's good hours underlined, first and last hour inclusive.
 *
 * Quiet by default (owner, 2026-12-07: the strips overpowered Daily and the
 * list): short, and a bar's colour at `QUIET_FILL` so the day's score figure,
 * not the strip, is the loudest thing in a row. Only the lit hour is drawn at
 * full colour.
 */
const W = 338
const TOP = 1
const RUN_H = 4
/** A bar's fill strength when no hour is lit. */
const QUIET_FILL = 0.65

export function DayStrip({
  marks,
  height = 18,
  width = W,
  gap: gapPx,
  selectedHour = null,
  run = null,
}: {
  marks: readonly StripMark[]
  height?: number
  width?: number
  gap?: number
  selectedHour?: number | null
  run?: { from: number; to: number } | null
}) {
  if (marks.length === 0) return null
  const base = height - (run === null ? 0 : RUN_H)
  const cw = width / marks.length
  const gap = gapPx ?? Math.max(1, cw * 0.14)
  const w = cw - gap
  const first = marks[0]?.hour ?? 0
  const runFrom = run === null ? null : Math.max(run.from, first)
  const runTo = run === null ? null : Math.min(run.to, first + marks.length - 1)
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} preserveAspectRatio="none" aria-hidden="true" style={{ display: 'block' }}>
      {marks.map((m, i) => {
        const x = i * cw + gap / 2
        if (m.kind === 'score') {
          const h = Math.max(2, (m.score / 100) * (base - TOP))
          const rx = Math.min(1.5, w / 4)
          if (selectedHour === null || selectedHour === m.hour) {
            const opacity = selectedHour === null ? QUIET_FILL : 1
            return <rect key={m.hour} data-strip="score" x={x} y={base - h} width={w} height={h} rx={rx} fill={scoreRampColor(m.score)} fillOpacity={opacity} />
          }
          return (
            <g key={m.hour} data-strip="score-dim">
              <rect x={x} y={base - h} width={w} height={h} rx={rx} fill={colorsV2.raised} />
              <rect x={x} y={base - h} width={w} height={Math.min(h, 2)} rx={1} fill={scoreRampColor(m.score)} />
            </g>
          )
        }
        if (m.kind === 'rain') {
          return <rect key={m.hour} data-strip="rain" x={x} y={base - 4} width={w} height={4} rx={1} fill={colorsV2.rainMark} fillOpacity={QUIET_FILL} />
        }
        return <rect key={m.hour} data-strip={m.kind} x={x} y={base - 2} width={w} height={2} rx={1} fill={colorsV2.txtTab} fillOpacity={0.3} />
      })}
      {runFrom !== null && runTo !== null && runTo >= runFrom ? (
        <rect
          data-strip="run"
          x={(runFrom - first) * cw + gap / 2}
          y={base + 2.5}
          width={(runTo - runFrom + 1) * cw - gap}
          height={1.5}
          rx={0.75}
          fill={colors.good}
        />
      ) : null}
    </svg>
  )
}

import { colorsV2 } from '@weatherteam6/design/tokens'
import type { StripMark } from '@weatherteam6/types'
import { scoreRampColor } from './chartStyle.js'

/**
 * One day's hours as columns (WT6 UI Fix mockup, owner 2026-12-06, the bar
 * style T asked back for): height is the score on a fixed 0–100 scale, colour
 * its place on the score ramp. Rain is a short blue bar; dark and unread hours
 * a flat stub. Decorative: the row it sits in says the day in words.
 *
 * The Conditions list's card adds one thing (`combined.html`, `renderList`):
 * - `selectedHour`: that hour is lit and the rest dimmed to the bar ink with a
 *   cap in their colour, so the hour the big figure reads stands out.
 * - `hollow`: every hour drawn that dimmed way, the lit hour (if any) aside.
 *   Daily and the list card use it (owner, 2026-12-07: "I like the hollow design").
 *
 * Short by default (owner, 2026-12-07: the strips overpowered Daily and the
 * list), in the app's full score colours: a faded fill read as not the app.
 */
const W = 338
const TOP = 1

export function DayStrip({
  marks,
  height = 18,
  width = W,
  gap: gapPx,
  selectedHour = null,
  hollow = false,
}: {
  marks: readonly StripMark[]
  height?: number
  width?: number
  gap?: number
  selectedHour?: number | null
  hollow?: boolean
}) {
  if (marks.length === 0) return null
  const base = height
  const cw = width / marks.length
  const gap = gapPx ?? Math.max(1, cw * 0.14)
  const w = cw - gap
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} preserveAspectRatio="none" aria-hidden="true" style={{ display: 'block' }}>
      {marks.map((m, i) => {
        const x = i * cw + gap / 2
        if (m.kind === 'score') {
          const h = Math.max(2, (m.score / 100) * (base - TOP))
          const rx = Math.min(1.5, w / 4)
          if (selectedHour === m.hour || (selectedHour === null && !hollow)) {
            return <rect key={m.hour} data-strip="score" x={x} y={base - h} width={w} height={h} rx={rx} fill={scoreRampColor(m.score)} />
          }
          return (
            <g key={m.hour} data-strip="score-dim">
              <rect x={x} y={base - h} width={w} height={h} rx={rx} fill={colorsV2.raised} />
              <rect x={x} y={base - h} width={w} height={Math.min(h, 2)} rx={1} fill={scoreRampColor(m.score)} />
            </g>
          )
        }
        if (m.kind === 'rain') {
          return <rect key={m.hour} data-strip="rain" x={x} y={base - 4} width={w} height={4} rx={1} fill={colorsV2.rainMark} />
        }
        return <rect key={m.hour} data-strip={m.kind} x={x} y={base - 2} width={w} height={2} rx={1} fill={colorsV2.txtTab} fillOpacity={0.3} />
      })}
    </svg>
  )
}

import { colorsV2 } from '@weatherteam6/design/tokens'
import type { StripMark } from '@weatherteam6/types'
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
 */
const W = 338

export function DayStrip({
  marks,
  height = 18,
  width = W,
  gap: gapPx,
  selectedHour = null,
}: {
  marks: readonly StripMark[]
  height?: number
  width?: number
  gap?: number
  selectedHour?: number | null
}) {
  if (marks.length === 0) return null
  const base = height
  const cw = width / marks.length
  const gap = gapPx ?? Math.max(1, cw * 0.14)
  const w = cw - gap
  const rx = Math.min(2, w / 4)
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} preserveAspectRatio="none" aria-hidden="true" style={{ display: 'block' }}>
      {marks.map((m, i) => {
        const x = i * cw + gap / 2
        const track = <rect x={x} y={0} width={w} height={base} rx={rx} fill={colorsV2.raised} />
        if (m.kind === 'score') {
          const h = Math.max(2, (m.score / 100) * base)
          const lit = selectedHour === m.hour
          return (
            <g key={m.hour} data-strip={lit ? 'score-lit' : 'score'}>
              {track}
              <rect x={x} y={base - h} width={w} height={h} rx={rx} fill={scoreRampColor(m.score)} fillOpacity={lit || selectedHour === null ? 1 : 0.85} />
              {lit ? <rect x={x} y={0} width={w} height={base} rx={rx} fill="none" stroke={colorsV2.txt1} strokeWidth={1.2} /> : null}
            </g>
          )
        }
        if (m.kind === 'rain') {
          return (
            <g key={m.hour} data-strip="rain">
              {track}
              <rect x={x} y={base - 5} width={w} height={5} rx={1} fill={colorsV2.rainMark} />
            </g>
          )
        }
        return (
          <g key={m.hour} data-strip={m.kind}>
            {track}
          </g>
        )
      })}
    </svg>
  )
}

import { colorsV2 } from '@weatherteam6/design/tokens'
import type { StripMark } from '../../lib/dayStrip.js'
import { scoreRampColor } from './chartStyle.js'

/**
 * One day's hours as columns (WT6 UI Fix mockup, owner 2026-12-06, the bar
 * style T asked back for): height is the score on a fixed 0–100 scale, colour
 * its place on the score ramp. Rain is a short blue bar; dark and unread hours
 * a flat stub. Decorative: the row it sits in says the day in words.
 */
const W = 338
const H = 30
const TOP = 2
const BASE = H

export function DayStrip({ marks }: { marks: readonly StripMark[] }) {
  if (marks.length === 0) return null
  const cw = W / marks.length
  const gap = Math.max(1, cw * 0.14)
  const w = cw - gap
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" aria-hidden="true" style={{ display: 'block' }}>
      {marks.map((m, i) => {
        const x = i * cw + gap / 2
        if (m.kind === 'score') {
          const h = Math.max(3, (m.score / 100) * (BASE - TOP))
          return <rect key={m.hour} data-strip="score" x={x} y={BASE - h} width={w} height={h} rx={Math.min(3, w / 4)} fill={scoreRampColor(m.score)} />
        }
        if (m.kind === 'rain') {
          return <rect key={m.hour} data-strip="rain" x={x} y={BASE - 6} width={w} height={6} rx={2} fill={colorsV2.rainMark} />
        }
        return <rect key={m.hour} data-strip={m.kind} x={x} y={BASE - 3} width={w} height={3} rx={1.5} fill={colorsV2.txtTab} fillOpacity={0.35} />
      })}
    </svg>
  )
}

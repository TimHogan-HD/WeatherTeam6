import { colorsV2 } from '@weatherteam6/design/tokens'
import { DRYING_HOURS_CAVEAT, EM_DASH, MAX_HOURS, MIN_HOURS, rockTypeLabel, type RockType } from '@weatherteam6/types'
import { typeV2, withOpacity } from '../theme/tokens.css.js'

/**
 * Where the line's three labels sit, as shares of its width. The quick mark of
 * most rocks is close to the start, where "Earliest dry" would be printed over
 * "Rain stopped": the start's label then takes a line of its own underneath.
 * 0.4 is the share that clears both words on a 320 px phone.
 */
export function cometLabels(quick: number, slow: number): { quick: number; slow: number; startBelow: boolean } {
  // A little past Dry by, so its mark is not on the bar's end.
  const span = slow * 1.15
  return { quick: quick / span, slow: slow / span, startBelow: quick / span < 0.4 }
}

/** Half of "Earliest dry" at the label's size, so a mark at the very start keeps its words on the line. */
const QUICK_HALF_PX = 36

/**
 * The Precip tab's drying line (WT6 UI Fix mockup, owner 2026-12-06: the whole
 * Precip page): Dryness and the hours since real rain, then a bar that fills
 * with those hours against the rock's drying table, a mark where its fastest
 * (`MIN_HOURS`, Earliest dry) and slowest (`MAX_HOURS`, Dry by) fall.
 *
 * **Display only**, and it says so: the score's own drying runs on eight walls
 * with sun, wind and humidity; this draws the table it starts from
 * (`readings.md`). `hours` null (no real rain in the window, or no window)
 * prints a dash over an empty bar, never a full one.
 */
export function DryingComet({
  hours,
  rockType,
  dryness,
  noRealRain,
}: {
  /** Whole hours since real rain, or null when the window held none. */
  hours: number | null
  rockType: RockType
  /** The Dryness word now; null without a reading. */
  dryness: string | null
  /** The caption's words when `hours` is null. */
  noRealRain: string
}) {
  const quick = MIN_HOURS[rockType]
  const slow = MAX_HOURS[rockType]
  const span = slow * 1.15
  const labels = cometLabels(quick, slow)
  const at = (h: number) => `${(Math.min(1, Math.max(0, h / span)) * 100).toFixed(1)}%`
  const rock = rockTypeLabel(rockType)
  const since = hours === null ? EM_DASH : hours >= 48 ? `${Math.floor(hours / 24)} d` : `${hours} h`
  const label =
    hours === null
      ? `${noRealRain}; ${rock.toLowerCase()} dries in ${quick} to ${slow} hours. ${DRYING_HOURS_CAVEAT}`
      : `${since} since real rain; ${rock.toLowerCase()} dries in ${quick} to ${slow} hours. ${DRYING_HOURS_CAVEAT}`

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 }}>
        <div>
          <b style={{ ...typeV2.cragFigure, display: 'block', color: colorsV2.txt1 }}>{dryness ?? EM_DASH}</b>
          <small style={{ ...typeV2.statLabel, display: 'block', marginTop: 4 }}>Dryness</small>
        </div>
        <div style={{ textAlign: 'right' }}>
          <b style={{ ...typeV2.cragFigure, display: 'block', color: colorsV2.txt1, fontVariantNumeric: 'tabular-nums' }}>{since}</b>
          <small style={{ ...typeV2.statLabel, display: 'block', marginTop: 4 }}>Since real rain</small>
        </div>
      </div>
      <div
        role="img"
        aria-label={label}
        style={{
          position: 'relative',
          height: 30,
          marginTop: 14,
          borderRadius: 15,
          background: `repeating-linear-gradient(90deg, ${colorsV2.line} 0 1px, transparent 1px 4px)`,
        }}
      >
        {hours === null ? null : (
          <i
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              width: at(hours),
              borderRadius: 15,
              background: `linear-gradient(90deg, transparent, ${withOpacity(colorsV2.rainMark, 0.55)} 45%, ${colorsV2.rainMark})`,
            }}
          />
        )}
        {[
          [quick, colorsV2.txt1],
          [slow, colorsV2.txtMuted],
        ].map(([h, color]) => (
          <s
            key={String(h) + String(color)}
            style={{ position: 'absolute', top: -5, bottom: -5, left: at(h as number), width: 2, marginLeft: -1, background: color as string }}
          />
        ))}
      </div>
      <div aria-hidden="true" style={{ ...typeV2.cragLabel, position: 'relative', height: labels.startBelow ? 45 : 30, marginTop: 6, lineHeight: '15px' }}>
        <span style={{ position: 'absolute', left: 0, top: labels.startBelow ? 30 : 0 }}>Rain stopped</span>
        <span style={{ position: 'absolute', left: `max(${QUICK_HALF_PX}px, ${at(quick)})`, top: 0, transform: 'translateX(-50%)', textAlign: 'center', whiteSpace: 'nowrap' }}>
          {quick} h<br />Earliest dry
        </span>
        <span style={{ position: 'absolute', left: at(slow), top: 0, transform: 'translateX(-100%)', textAlign: 'right', whiteSpace: 'nowrap' }}>
          {slow} h<br />Dry by
        </span>
      </div>
      <p style={{ ...typeV2.note, marginTop: 12 }}>
        {hours === null ? `${noRealRain}. ` : ''}
        {rock}: dry {quick}–{slow} h after real rain. {DRYING_HOURS_CAVEAT} Shown for reference; the score uses its own drying.
      </p>
    </div>
  )
}

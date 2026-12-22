import type { CSSProperties } from 'react'
import { colorsV2 } from '@weatherteam6/design/tokens'
import { EM_DASH } from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { formatTempDeg } from '../lib/format.js'
import { Steady } from './Steady.js'

/**
 * The widest pairs a day prints: a three-digit high, and both ends below zero. At
 * `lineFigure`'s 22 px they measure 70 and 73 px, so every row holds them in one
 * column and the figure ends at the same x.
 */
const WIDEST_PAIR = ['100/88°', '-28/-28°'] as const
export const HIGH_LOW_COLUMN = '76px'

/** `45/29°` as spoken: "high 45°, low 29°"; "unknown" where the forecast has no figure. */
export function highLowSpoken(highC: number | null, lowC: number | null): string {
  const say = (c: number | null) => (formatTempDeg(c) === EM_DASH ? 'unknown' : formatTempDeg(c))
  return `high ${say(highC)}, low ${say(lowC)}`
}

/**
 * A day's high and low as one figure beside its score (owner, 2026-12-21: "more
 * visible on the pages its needed"): the high in white, the low a step quieter.
 * The one form on the Conditions list, Daily and a trip's days. A missing end is
 * a dash, never 32°.
 */
export function HighLow({ highC, lowC, label = false, style }: { highC: number | null; lowC: number | null; label?: boolean; style?: CSSProperties }) {
  const none = highC === null && lowC === null
  const high = formatTempDeg(highC).replace('°', '')
  return (
    <span data-high-low="" style={{ ...typeV2.lineFigure, display: 'block', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', ...style }}>
      <Steady widest={WIDEST_PAIR} align="end">
        {none ? (
          <span style={{ color: colorsV2.txtMuted }}>{EM_DASH}</span>
        ) : (
          <>
            {high}
            <span style={{ color: colorsV2.txt2, fontWeight: 600 }}>/{formatTempDeg(lowC)}</span>
          </>
        )}
      </Steady>
      {label ? <small style={{ ...typeV2.daySmall, display: 'block', fontWeight: 500 }}>high/low</small> : null}
    </span>
  )
}

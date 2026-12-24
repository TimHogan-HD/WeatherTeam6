import type { CSSProperties, ReactNode } from 'react'
import { colorsV2 } from '@weatherteam6/design/tokens'
import { SCORE_BANDS } from '@weatherteam6/types'
import { FULL_STRIP_SPAN, type StripSpan } from '../../lib/listWeek.js'
import { typeV2 } from '../../theme/tokens.css.js'
import { barPath } from './DayStrip.js'
import { scoreRampColor } from './chartStyle.js'

/**
 * What a `DayStrip` says, drawn once above the strips it keys (owner,
 * 2026-12-07: "No legend for colors?", "no notable explanation of what each
 * bar is time wise"). The hour scale sits over the strip's own columns, so a
 * label stands over the bar it names; the key draws each swatch the way the
 * strip draws its mark (a score bar, rain a short blue bar, no reading a dashed column).
 */

const LABEL_EVERY = 3

/** "7a", "1p": the app's short hour, as in "Good 9a–4p". */
function shortHour(h: number): string {
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}${h < 12 ? 'a' : 'p'}`
}

const small: CSSProperties = { ...typeV2.rowSmall, color: colorsV2.txtMuted, whiteSpace: 'nowrap' }

/**
 * Hour labels on a strip's columns over `span`: every third hour (or `every`)
 * from its first, or with `ends` its first, middle and last hour.
 */
export function StripScale({
  span = FULL_STRIP_SPAN,
  every = LABEL_EVERY,
  ends = false,
  strong = false,
  style,
}: {
  span?: StripSpan
  every?: number
  ends?: boolean
  /** The Today tab's and the list's brighter, heavier labels (owner, 2026-12-24). */
  strong?: boolean
  style?: CSSProperties
}) {
  const HOURS = span.to - span.from + 1
  const labels: number[] = []
  if (ends) {
    labels.push(0)
    if (HOURS >= 5) labels.push(Math.floor((HOURS - 1) / 2))
    if (HOURS >= 2) labels.push(HOURS - 1)
  } else {
    for (let i = 0; i < HOURS; i += every) labels.push(i)
  }
  return (
    <span data-strip-scale="" aria-hidden="true" style={{ position: 'relative', display: 'block', height: '16px', ...style }}>
      {labels.map((i) => (
        <span
          key={i}
          style={{
            ...small,
            ...(strong ? typeV2.caption : null),
            position: 'absolute',
            top: 0,
            left: `${((i + 0.5) / HOURS) * 100}%`,
            transform: 'translateX(-50%)',
          }}
        >
          {shortHour(span.from + i)}
        </span>
      ))}
    </span>
  )
}

function Swatch({ kind, score = 0 }: { kind: 'score' | 'rain' | 'dark' | 'tickRain' | 'tickCold'; score?: number }) {
  const base = <rect x="0" y="9" width="10" height="1" fill={colorsV2.line} />
  if (kind === 'tickRain' || kind === 'tickCold') {
    // A tick over a bar, as the strip draws a wet hour that keeps its score.
    return (
      <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true" style={{ flex: 'none' }}>
        <rect x="2" y="0" width="6" height="3" rx="1" fill={kind === 'tickCold' ? colorsV2.precipSnow : colorsV2.rainAmount} />
        <rect x="0" y="13" width="10" height="1" fill={colorsV2.line} />
        <path d={barPath(2, 7, 6, 6, 2)} fill={scoreRampColor(70)} />
      </svg>
    )
  }
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" style={{ flex: 'none' }}>
      {kind === 'score' ? (
        <>
          {base}
          <path d={barPath(2, 3, 6, 6, 2)} fill={scoreRampColor(score)} />
        </>
      ) : kind === 'rain' ? (
        <>
          {base}
          <path d={barPath(2, 6, 6, 3, 1)} fill={colorsV2.rainMark} />
        </>
      ) : (
        <rect x="0.5" y="0.5" width="9" height="9" rx="2" fill="none" stroke={colorsV2.txtTab} strokeDasharray="2 2" />
      )}
    </svg>
  )
}

function Item({ children, label }: { children: ReactNode; label: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
      {children}
      <span style={small}>{label}</span>
    </span>
  )
}

/**
 * One line: each hour's fill is its score, coloured by band; rain; and an empty
 * bar, an hour with no reading. With `precip="lane"` (Daily) rain is a tick
 * above the bar, which keeps its score, and near-freezing hours get their own.
 */
export function StripKey({ style, precip = 'stub' }: { style?: CSSProperties; precip?: 'stub' | 'lane' }) {
  const { mostlyDry, mixed } = SCORE_BANDS
  return (
    <span data-strip-key="" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: '12px', rowGap: '4px', ...style }}>
      <span style={small}>Fill = hour’s score</span>
      <Item label={`${mostlyDry}+`}>
        <Swatch kind="score" score={90} />
      </Item>
      <Item label={`${mixed}–${mostlyDry - 1}`}>
        <Swatch kind="score" score={50} />
      </Item>
      <Item label={`under ${mixed}`}>
        <Swatch kind="score" score={20} />
      </Item>
      {precip === 'lane' ? (
        <>
          <Item label="rain">
            <Swatch kind="tickRain" />
          </Item>
          <Item label="near freezing">
            <Swatch kind="tickCold" />
          </Item>
        </>
      ) : (
        <Item label="rain">
          <Swatch kind="rain" />
        </Item>
      )}
      <Item label="no reading">
        <Swatch kind="dark" />
      </Item>
    </span>
  )
}

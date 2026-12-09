import type { ReactNode } from 'react'

/**
 * Text that changes in place without moving what sits beside it.
 *
 * A readout that follows a slider or a read line changes its text many times a
 * second: "9 AM" becomes "12 PM", "61" becomes "100", "Dry" becomes "Drying".
 * Tabular figures (the body's default, `globals.css`) keep each digit the same
 * width, but not the count of digits or the letters around them, so anything
 * after the text in the row hops sideways (layout shift). `Steady` holds the
 * width of the widest text the slot can show: an invisible copy of `widest` and
 * the live text share one grid cell, so the slot is always the wider of the two.
 * Give several candidates when which is widest depends on the font ("12 AM" or
 * "12 PM"): each gets its own invisible copy.
 * It measures nothing and works in any font, because the copy is set in the
 * same type as the live text.
 *
 * `align` places the live text in that width: `end` for a number, so the ones
 * digit stays put; `start` for a word or a time.
 */
export function Steady({
  widest,
  align = 'start',
  children,
}: {
  widest: string | readonly string[]
  align?: 'start' | 'end'
  children: ReactNode
}) {
  const ghosts = typeof widest === 'string' ? [widest] : widest
  return (
    <span data-steady="" style={{ display: 'inline-grid', justifyItems: align, whiteSpace: 'nowrap' }}>
      {ghosts.map((g) => (
        <span key={g} data-steady-sizer="" aria-hidden="true" style={{ gridArea: '1 / 1', visibility: 'hidden' }}>
          {g}
        </span>
      ))}
      <span style={{ gridArea: '1 / 1' }}>{children}</span>
    </span>
  )
}

/**
 * The widest text a changing slot shows, for `widest`. Each is a real value of
 * its kind at its widest: twelve o'clock is the longest hour (figures are
 * tabular, so any two-digit hour is as wide; AM and PM differ by font), 100 the
 * longest score or percent.
 */
export const WIDEST = {
  hour: ['12 AM', '12 PM'],
  score: '100',
  percent: '100%',
  temp: '100°',
} as const

import type { ReactNode } from 'react'
import { colorsV2, spacing } from '@weatherteam6/design/tokens'
import { typeV2 } from '../../theme/tokens.css.js'
import { bareButton, stack } from '../../theme/styles.js'
import { sectCard } from '../charts/DayCharts.js'
import { Sect } from '../charts/liquid.js'

/**
 * Pieces several screens share: a glass card with a section title, and the
 * crumb that steps up one level (a wall page to the Crag tab, a trip crag to its trip).
 */

/** A glass card with the mockup's aqua section title. `label` names it as a region. */
export function GuideCard({
  title,
  aside,
  label,
  children,
}: {
  title: string | null
  aside?: string | null
  label?: string
  children: ReactNode
}) {
  return (
    <section style={{ ...sectCard, ...stack(spacing.listGap) }} aria-label={label}>
      {title === null ? null : <Sect title={title} aside={aside ?? null} />}
      {children}
    </section>
  )
}

/** One level up, inside the Crag tab: `‹ Red Wing guidebook`, `‹ Lower Tier`. */
export function Crumb({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ ...bareButton, ...typeV2.dayPick, width: 'auto', alignSelf: 'flex-start', color: colorsV2.brandInk, minHeight: '32px' }}
    >
      ‹ {label}
    </button>
  )
}

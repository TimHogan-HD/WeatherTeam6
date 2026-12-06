import type { ReactNode } from 'react'
import { typeV2 } from '../theme/tokens.css.js'

/**
 * A tab's "how to read this" note, folded under one link (interim cleanup,
 * 2026-12-06). The same fold the Crag tab's Condensation card has used since
 * variant B (`RockReadings.tsx`): the figures first, what they are on a tap.
 *
 * Only for notes that explain method. A caveat that keeps a reading honest
 * (a gap, "check the rock") stays in the open.
 */
export function AboutNote({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="wt6-why" style={{ marginTop: '12px' }}>
      <summary style={{ display: 'flex', alignItems: 'center', minHeight: '44px', cursor: 'pointer', ...typeV2.cardLink }}>
        {label}
      </summary>
      <p style={{ ...typeV2.note, margin: '4px 0 0' }}>{children}</p>
    </details>
  )
}

import type { CSSProperties } from 'react'
import { sectionV2 } from '../../theme/styles.js'

/**
 * The chart parts the crag tabs share: the open section every card sits in,
 * and the bleed that lets a plot use the screen's width. The rain chart in
 * blocks that the Precip tab drew here left with the WT6 UI Fix mockup (owner,
 * 2026-12-06, `Next48Chart.tsx`).
 */

export const sectCard: CSSProperties = sectionV2
/**
 * The chart runs 14px past the section's edge, as the Today chart does, so its plot
 * uses the screen's width without leaving it: the screen's gutter is 16px and an open
 * section's padding 2px (#644 variant C). It was 22px past a glass card's padding.
 */
export const bleed: CSSProperties = { margin: '0 -14px' }
export const keyInset: CSSProperties = { padding: '0 14px' }

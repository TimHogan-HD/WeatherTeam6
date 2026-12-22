import type { ReactNode } from 'react'
import { colorsV2, spacing } from '@weatherteam6/design/tokens'
import { layout, typeV2 } from '../theme/tokens.css.js'
import { bareButton, bottomClearance, row } from '../theme/styles.js'
import { usePageTitle } from '../hooks/usePageTitle.js'
import { FeedbackButton } from './FeedbackButton.js'
import { OfflineLine } from './DataAge.js'

type ScreenProps = {
  title: string
  /**
   * The back affordance. Omitted on the list, which is the root — see
   * `lib/backTarget.ts` for where each screen's back goes and why `undefined`
   * here is not the same as "navigate to `/`".
   */
  onBack?: () => void
  /** Optional right-hand action in the title row, e.g. the list's add affordance. */
  action?: ReactNode
  /** The Feedback button top-right. Off for login, which is signed out, and for `/feedback` itself. */
  feedback?: boolean
  children: ReactNode
}

/**
 * The screen frame. Horizontal gutter, top safe area and bottom inset are the
 * locked layout constants and come from `spacing`, never from a local number.
 *
 * `#root` already carries the device's safe-area insets, so the top padding is
 * `topWeb`, not the React Native `topSafe` — that one is a status-bar
 * allowance, and on the web it doubled what the inset already clears.
 */
export function Screen({ title, onBack, action, feedback = false, children }: ScreenProps) {
  usePageTitle(title)
  return (
    <main
      style={{
        ...layout.body,
        paddingTop: `${spacing.topWeb}px`,
        paddingBottom: bottomClearance,
      }}
    >
      {feedback ? (
        <div style={{ ...row(spacing.cellPad), justifyContent: onBack === undefined ? 'flex-end' : 'space-between', paddingInline: `${spacing.textInset}px` }}>
          {/* Centred on the button beside it, so the padding reaches out equally above and below. */}
          {onBack === undefined ? null : <BackControl onBack={onBack} centred />}
          <FeedbackButton />
        </div>
      ) : onBack === undefined ? null : (
        <div style={{ paddingInline: `${spacing.textInset}px` }}>
          <BackControl onBack={onBack} />
        </div>
      )}
      <div
        style={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: `${spacing.inlineGap}px`,
          paddingInline: `${spacing.textInset}px`,
        }}
      >
        <h1 style={{ ...typeV2.listTitle, minWidth: 0, overflowWrap: 'anywhere' }}>{title}</h1>
        {action}
      </div>
      <OfflineLine />
      {children}
    </main>
  )
}

/**
 * Its own row above the title rather than inside it. The title row is baseline
 * aligned, and an icon baseline-aligned against a display-size `<h1>` sits
 * visibly low; more importantly the row is already the add affordance's home
 * and a control on each side of a long location name wraps at 360px.
 *
 * The horizontal padding is negative so the glyph lines up with the screen
 * gutter while the tap target still extends past it — the crumb's line alone is
 * well under the 44px minimum, and padding is the only way to reach it without
 * drawing a box the mockups do not have. It reads `‹ Back`, the hybrid
 * mockup's crumb (`Crumb` in `guidebook/parts.tsx`).
 */
function BackControl({ onBack, centred = false }: { onBack: () => void; centred?: boolean }) {
  return (
    <button
      type="button"
      onClick={onBack}
      style={{
        ...bareButton,
        ...row(spacing.tight),
        width: 'auto',
        alignSelf: centred ? 'center' : 'flex-start',
        marginLeft: `-${spacing.cellPad}px`,
        paddingLeft: `${spacing.cellPad}px`,
        paddingRight: `${spacing.cellPad}px`,
        paddingTop: `${spacing.cellPad}px`,
        paddingBottom: `${spacing.cellPad}px`,
        marginTop: `-${spacing.cellPad}px`,
        marginBottom: centred ? `-${spacing.cellPad}px` : undefined,
      }}
    >
      <span style={{ ...typeV2.dayPick, color: colorsV2.brandInk }}>
        <span aria-hidden="true">‹ </span>Back
      </span>
    </button>
  )
}

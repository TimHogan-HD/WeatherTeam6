import type { ReactNode } from 'react'
import { colorsV2, glass, radius, spacing } from '@weatherteam6/design/tokens'
import { type, typeV2, withOpacity } from '../theme/tokens.css.js'
import { bareButton, sectionV2, stack } from '../theme/styles.js'
import { useAnnouncement } from '../hooks/useAnnouncement.js'

/**
 * Loading, error and empty treatments, per miniapp-design-v1.md §5.
 *
 * Live scoring is slow — a measured `/conditions/:id` took about four seconds,
 * because the request makes three upstream fetches and a detail screen loading
 * conditions and forecast together makes six. Four seconds of spinner reads as
 * broken; a skeleton at the real final dimensions reads as loading. There is no
 * blocking full-screen loader anywhere in this app.
 *
 * A skeleton and a failed load are said by the app's one live region
 * (`lib/announce.ts`), so each also reaches a reader who cannot see it.
 */

export function Skeleton({ height }: { height: number }) {
  useAnnouncement('loading')
  return (
    <div
      aria-hidden
      style={{
        height: `${height}px`,
        backgroundColor: withOpacity(glass.light, glass.tileFill),
        borderRadius: `${radius.glassCard}px`,
      }}
    />
  )
}

export function SkeletonCards({ count, height }: { count: number; height: number }) {
  return (
    <div style={stack(spacing.listGap)}>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} height={height} />
      ))}
    </div>
  )
}

/**
 * Errors are inline within the section that failed, never a whole-screen
 * takeover: the list must still render its locations when one card's
 * conditions call fails, and a detail screen must still show weather when
 * alerts fail.
 *
 * The message is fixed copy. An HTTP status or a raw error string is never
 * surfaced — `ApiError` carries those for logs only.
 */
export function InlineError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  useAnnouncement('failed', message)
  const text = onRetry === undefined ? message : `${message} Tap to retry.`

  if (onRetry === undefined) {
    return <p style={type.bodyMd}>{text}</p>
  }
  return (
    <button type="button" style={{ ...bareButton, ...type.bodyMd }} onClick={onRetry}>
      {text}
    </button>
  )
}

/**
 * A save, a send or a delete that did not go through, beside the button that
 * asked for it. An alert rather than a line in the live region: the reader has
 * just acted, and is told at once that it did not happen.
 */
export function ActionError({ message }: { message: string }) {
  return (
    <p role="alert" style={type.bodyMd}>
      {message}
    </p>
  )
}

/** What stands in while a screen's code loads: nothing to see, and "Loading" to hear. */
export function LoadingMark() {
  useAnnouncement('loading')
  return null
}

export function EmptyState({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div style={{ ...sectionV2, ...stack(spacing.sectionTop), marginTop: `${spacing.sectionTop}px` }}>
      <p style={{ ...typeV2.body, fontSize: '15px', color: colorsV2.txt1 }}>{title}</p>
      {action}
    </div>
  )
}

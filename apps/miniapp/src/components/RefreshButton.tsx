import { colorsV2, radius, spacing } from '@weatherteam6/design/tokens'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton, row, visuallyHidden } from '../theme/styles.js'
import { useRefresh } from '../hooks/useRefresh.js'
import { pullMessage, type PullPhase } from '../lib/pullToRefresh.js'
import { RefreshIcon } from './Icons.js'
import { Steady } from './Steady.js'

/** What the refresh is doing, for a screen reader; sighted readers see the age change and `DataAge`'s line on a failure. */
function Said({ phase }: { phase: PullPhase }) {
  return (
    <span aria-live="polite" style={visuallyHidden}>
      {pullMessage(phase)}
    </span>
  )
}

/**
 * The Conditions list's refresh, for a keyboard, a switch or a screen reader:
 * pulling the list down was the only way. `aria-disabled`, not `disabled`,
 * which would drop focus off the button while it works.
 */
export function RefreshIconButton({ skip }: { skip: (queryKey: readonly unknown[]) => boolean }) {
  const { phase, refresh } = useRefresh(skip)
  const busy = phase.kind === 'refreshing'
  return (
    <>
      <button
        type="button"
        aria-label="Refresh"
        aria-disabled={busy}
        onClick={refresh}
        style={{
          ...bareButton,
          ...row(0),
          width: '44px',
          height: '44px',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: `${radius.full}px`,
          opacity: busy ? 0.5 : 1,
        }}
      >
        <RefreshIcon color={colorsV2.txt1} />
      </button>
      <Said phase={phase} />
    </>
  )
}

/** The same under a crag's forecast tabs, beside when its forecast was last checked. */
export function RefreshRow({ age }: { age: string | null }) {
  const { phase, refresh } = useRefresh()
  const busy = phase.kind === 'refreshing'
  return (
    <div style={{ ...row(spacing.cellPad), justifyContent: 'center', alignItems: 'center' }}>
      {age === null ? null : <span style={typeV2.note}>{age}</span>}
      <button
        type="button"
        aria-disabled={busy}
        onClick={refresh}
        style={{ ...bareButton, ...typeV2.dayPick, width: 'auto', minHeight: '44px', color: colorsV2.brandInk, opacity: busy ? 0.5 : 1 }}
      >
        <Steady widest="Refreshing…">{busy ? 'Refreshing…' : 'Refresh'}</Steady>
      </button>
      <Said phase={phase} />
    </div>
  )
}

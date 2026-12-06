import { useLayoutEffect, useRef } from 'react'
import { colors, colorsV2, spacing } from '@weatherteam6/design/tokens'
import { EM_DASH } from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { TEXT_EDGE, row, stack } from '../theme/styles.js'
import { glassHeader } from '../theme/glass.js'
import { FLIP_ATTR } from '../lib/flip.js'
import { CRAG_FLY_ATTR } from '../lib/cragFly.js'
import { scoreTone } from '../lib/locationList.js'
import type { SlimFigure } from '../lib/slimHeader.js'
import { BackLink } from './DetailHeader.js'
import { FeedbackButton } from './FeedbackButton.js'
import { CragBar, type CragChoice } from './CragBar.js'

/** Off screen but read aloud. */
const VISUALLY_HIDDEN = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  margin: '-1px',
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
} as const

const TONE_INK = { good: colors.good, fair: colors.fair, poor: colors.poor } as const

function figureColour(f: SlimFigure): string {
  if (f.value === null) return colorsV2.txtMuted
  if (f.tone === 'score') return TONE_INK[scoreTone(f.value)]
  return f.tone === 'rain' ? colorsV2.rain : colorsV2.txt1
}

/**
 * The header on every crag tab but Overview (hybrid look, owner 2026-10-19):
 * back and Feedback, the crag's name, and the tab's key figure (`slimFigure`),
 * frosted and stuck to the top as the tab scrolls under it. The Overview's day
 * score flies into the figure as the reader leaves it.
 *
 * Under the saved-place switcher the name is not printed again (2026-12-06):
 * the switcher's underlined choice is the name.
 *
 * `tab` keys the line and the figure, so they arrive afresh when the tab
 * under them changes rather than swapping in place.
 */
export function SlimHeader({
  name,
  figure,
  tab,
  back,
  crags,
  nameInSwitcher,
  feedbackLocationId,
}: {
  name: string | null
  figure: SlimFigure
  tab: string
  back: { label: string; onBack: () => void }
  /** The switcher across the top (`CragBar`); null leaves back and Feedback alone. */
  crags: CragChoice | null
  /** The switcher names the crag once it loads, so the header does not print the name (2026-12-06). */
  nameInSwitcher: boolean
  feedbackLocationId: string | null
}) {
  const ref = useRef<HTMLElement>(null)
  // Its height, as `--slim-header-h`, so a block that sticks under it (Hourly's day strip and view chips) sits flush below it.
  useLayoutEffect(() => {
    const el = ref.current
    if (el === null) return
    const root = document.documentElement
    const set = () => root.style.setProperty('--slim-header-h', `${el.offsetHeight}px`)
    set()
    const observer = new ResizeObserver(set)
    observer.observe(el)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--slim-header-h')
    }
  }, [])
  return (
    <header
      ref={ref}
      style={{
        ...glassHeader,
        ...stack(spacing.tight),
        position: 'sticky',
        top: 0,
        zIndex: 5,
        marginTop: 'calc(-1 * env(safe-area-inset-top, 0px))',
        paddingTop: `calc(env(safe-area-inset-top, 0px) + ${spacing.topWeb}px)`,
        paddingInline: `${TEXT_EDGE}px`,
        paddingBottom: `${spacing.cellPad}px`,
      }}
    >
      {crags === null ? (
        <div style={{ ...row(spacing.cellPad), justifyContent: 'space-between' }}>
          <BackLink onBack={back.onBack} label={back.label} />
          <FeedbackButton locationId={feedbackLocationId} />
        </div>
      ) : (
        <CragBar back={back} crags={crags} feedbackLocationId={feedbackLocationId} />
      )}
      <div style={{ ...row(spacing.listGapLg), justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div style={{ ...stack(spacing.micro), flex: '1 1 auto', minWidth: 0 }}>
          {name === null ? null : nameInSwitcher ? (
            // The switcher above names the chosen crag, underlined (2026-12-06): a second copy was clutter.
            // Hidden even while the switcher loads, so the header never prints it and then shrinks.
            // Kept for a screen reader, which reads the page by its heading.
            <h1 style={VISUALLY_HIDDEN}>{name}</h1>
          ) : tab === 'hourly' ? (
            // Hourly's opened row carries the hour's figures, so the name is the headline (owner, 2026-10-20).
            <h1 {...{ [CRAG_FLY_ATTR]: 'name' }} style={{ ...typeV2.slimHeadline, margin: 0 }}>{name}</h1>
          ) : (
            // Only the name flies to the list: this figure can be another hour's, not the row's now.
            <h1
              {...{ [CRAG_FLY_ATTR]: 'name' }}
              style={{ ...typeV2.slimName, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            >
              {name}
            </h1>
          )}
          {figure.line === null ? null : (
            <p key={tab} className="wt6-header-swap" style={{ ...typeV2.note, color: colorsV2.txt2 }}>
              {figure.line}
            </p>
          )}
        </div>
        <div key={tab} className="wt6-header-swap" style={{ ...stack(0), alignItems: 'flex-end', flex: 'none' }}>
          <span {...{ [FLIP_ATTR]: 'score' }} style={{ ...typeV2.slimFigure, color: figureColour(figure), display: 'inline-block' }}>
            {figure.value === null ? EM_DASH : `${figure.value}${figure.unit ?? ''}`}
          </span>
          <span style={typeV2.slimFigureLabel}>{figure.label}</span>
        </div>
      </div>
    </header>
  )
}

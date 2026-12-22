import { bottomNav } from '@weatherteam6/design/tokens'
import type { HeaderTab } from './DetailHeader.js'
import type { TabGlyphName } from './Icons.js'
import { rovingTab } from '../lib/rovingTabs.js'
import { TabFace, tabBarPane, tabRow, tabStyle } from './TabStrip.js'

export type DockTabs<T extends string> = {
  options: readonly HeaderTab<T>[]
  active: T
  onChange: (tab: T) => void
  /** The id each tab points `aria-controls` at. */
  panelId: string
}

/**
 * A crag's tabs in the one bottom bar (`TabStrip`; owner, 2026-12-10: both
 * bars match), within thumb reach. It rises into place as the app bar slides
 * away (`TabBar`'s `away`), a beat behind it, and leaves with the screen.
 *
 * Each tab is an equal slot with its glyph over its name, the chosen one
 * filled and bright, so choosing moves nothing sideways. The arrow keys move
 * between them (`rovingTab`), and the row is one Tab stop.
 */
export function Dock<T extends string>({ tabs }: { tabs: DockTabs<T> }) {
  const values = tabs.options.map((o) => o.value)
  return (
    // Nothing around the pane may make it a backdrop root (a view-transition-name,
    // an opacity or filter, an animation holding one): it would then blur nothing,
    // and the page behind the tabs reads sharp (#694). The rise fills backwards only.
    <div
      className="wt6-dock-rise"
      style={{
        ...tabBarPane,
        // Captured on its own in a page transition, so it rises in place while the screens move.
        viewTransitionName: 'wt6-dock',
      }}
    >
      <div role="tablist" aria-label="Location detail" style={tabRow}>
        {tabs.options.map((option) => {
          const selected = option.value === tabs.active
          return (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={selected}
              {...(selected ? { 'aria-controls': tabs.panelId } : {})}
              {...rovingTab(values, option.value, tabs.active, tabs.onChange)}
              onClick={() => tabs.onChange(option.value)}
              className="wt6-tab"
              data-on={selected}
              style={{ ...tabStyle(selected), font: 'inherit', paddingLeft: 0, paddingRight: 0, paddingBottom: 0 }}
            >
              <TabFace glyph={glyphFor(option.value)} label={option.label} />
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** A crag's tab's glyph, from `bottomNav.detailIcons`; a tab it does not name takes the sun. */
function glyphFor(value: string): TabGlyphName {
  const icons: Record<string, TabGlyphName> = bottomNav.detailIcons
  return icons[value] ?? 'sun'
}

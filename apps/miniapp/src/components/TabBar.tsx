import { Link, useLocation } from 'react-router-dom'
import { bottomNav, motion as m } from '@weatherteam6/design/tokens'
import type { SectionKey } from '../lib/bottomNav.js'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion.js'
import { TabFace, tabBarPane, tabRow, tabStyle } from './TabStrip.js'

/**
 * The app's four sections, fixed to the bottom of the screen (owner,
 * 2026-09-30), drawn as the one bottom bar (`TabStrip`; owner, 2026-12-10,
 * Construct's `tab-bar`): every section an equal slot with its glyph over its
 * name, the current one filled and bright. A crag's own tabs take the same bar
 * while one is open (`Dock`).
 *
 * Links, not tabs: each one changes the URL, and `role="tab"` belongs to the
 * location screen's own row. The lit one is `aria-current="page"`. Tapping it
 * again goes to its section's first screen, and on that first screen it
 * scrolls to the top.
 */
export function TabBar({ active, away = false }: { active: SectionKey; away?: boolean }) {
  const reduced = usePrefersReducedMotion()
  const { pathname } = useLocation()
  const motion = (css: string) => (reduced ? 'none' : css)

  return (
    // Away on a crag's own screen, where the crag's tabs take the bar over
    // (`barGivesWay`): slid below the screen edge, out of the tab order and
    // hidden from a screen reader, and kept mounted so it can slide back.
    <nav
      aria-label="Main"
      aria-hidden={away || undefined}
      inert={away}
      style={{
        ...tabBarPane,
        // Captured on its own in a page transition, so it stays put while the screens move.
        viewTransitionName: 'wt6-bar',
        transform: away ? 'translateY(110%)' : 'none',
        opacity: away ? 0 : 1,
        pointerEvents: away ? 'none' : undefined,
        transition: motion(`transform ${m.barMs}ms ${m.easeOut}, opacity ${m.barMs}ms ${m.easeOut}`),
      }}
    >
      <div style={tabRow}>
        {bottomNav.tabs.map((tab) => {
          const lit = tab.key === active
          return (
            <Link
              key={tab.key}
              to={tab.route}
              aria-label={tab.label}
              className="wt6-tab"
              data-on={lit}
              {...(lit ? { 'aria-current': 'page' as const } : {})}
              onClick={(e) => {
                if (!lit || pathname !== tab.route) return
                e.preventDefault()
                window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
              }}
              style={tabStyle(lit)}
            >
              <TabFace glyph={tab.icon} label={tab.label} />
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

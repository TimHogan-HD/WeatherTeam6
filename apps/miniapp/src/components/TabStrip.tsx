import type { CSSProperties, ReactNode } from 'react'
import { bottomNav, colorsV2, spacing } from '@weatherteam6/design/tokens'
import { typeV2 } from '../theme/tokens.css.js'
import { glassBar } from '../theme/glass.js'
import { TabGlyph, type TabGlyphName } from './Icons.js'

/**
 * The one bottom bar (owner, 2026-12-10: Construct's `tab-bar`, option A of
 * the unified bars). The app's sections (`TabBar`) and a crag's tabs while one
 * is open (`Dock`) both draw it: full width on the screen's bottom edge, glass
 * with a hairline on top, every tab an equal slot with its glyph over its word.
 *
 * Equal slots, and a chosen tab that only fills its glyph and brightens its
 * word, so nothing moves sideways when the choice changes (owner, 2026-12-09).
 * The `.wt6-tab` rules in `globals.css` fill the glyph and land it.
 */
export const tabBarPane: CSSProperties = {
  ...glassBar,
  position: 'fixed',
  left: 0,
  right: 0,
  bottom: 0,
  zIndex: 10,
  boxSizing: 'border-box',
  paddingTop: 0,
  paddingBottom: `calc(${bottomNav.padBottom}px + env(safe-area-inset-bottom, 0px))`,
  paddingLeft: `calc(${bottomNav.padX}px + env(safe-area-inset-left, 0px))`,
  paddingRight: `calc(${bottomNav.padX}px + env(safe-area-inset-right, 0px))`,
}

/** The row inside the pane: one equal slot per tab. */
export const tabRow: CSSProperties = { display: 'flex', height: `${bottomNav.rowH}px` }

/** One tab's own element (a link or a tab button) takes these, with `className="wt6-tab"` and `data-on`. */
export function tabStyle(on: boolean): CSSProperties {
  return {
    flex: '1 1 0',
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: `${bottomNav.labelGap}px`,
    paddingTop: `${bottomNav.padTop}px`,
    margin: 0,
    border: 0,
    background: 'none',
    borderRadius: `${spacing.cellPad + spacing.tight}px`,
    cursor: 'pointer',
    textDecoration: 'none',
    WebkitTapHighlightColor: 'transparent',
    color: on ? colorsV2.txt1 : colorsV2.txtTab,
  }
}

/** What a tab shows: its glyph over its word. */
export function TabFace({ glyph, label }: { glyph: TabGlyphName; label: string }): ReactNode {
  return (
    <>
      <TabGlyph name={glyph} />
      <span style={{ ...typeV2.navLabel, color: 'inherit', whiteSpace: 'nowrap' }}>{label}</span>
    </>
  )
}

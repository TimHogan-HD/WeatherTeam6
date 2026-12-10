/**
 * Emits the design tokens once as CSS custom properties on `:root`.
 *
 * §Design System's "no CSS vars" rule is React Native implementation detail and
 * is replaced for the web client by miniapp-design-v1.md §8 — custom properties
 * are how a stylesheet reaches a token at all, and `globals.css` needs them
 * before first paint or the gradient renders a frame late.
 *
 * This module is imported by `vite.config.ts` and served to the app through the
 * `virtual:wt6-tokens.css` module, so the block lands in the bundled stylesheet
 * in `<head>` rather than being injected after first paint. It must therefore
 * stay free of DOM and React imports.
 */
import { colors, colorsV2, motion, press, radius, spacing } from '@weatherteam6/design/tokens'
import { fontStacks } from './fonts.js'
import { shadow } from './tokens.css.js'
import { glassVars } from './glass.js'

const PREFIX = '--wt6'

function kebab(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
}

function declarations(group: string, entries: Record<string, string>): string[] {
  return Object.entries(entries).map(
    ([name, value]) => `${PREFIX}-${group}-${kebab(name)}: ${value};`,
  )
}

function asPx(entries: Record<string, number>): Record<string, string> {
  return Object.fromEntries(Object.entries(entries).map(([name, value]) => [name, `${value}px`]))
}

/** The `:root` block, derived entirely from `@weatherteam6/design/tokens`. */
export function renderTokenCss(): string {
  const lines = [
    ...declarations('color', colors),
    // Its own group: `card`, `line` and `txt1` exist in both palettes.
    ...declarations('v2', colorsV2),
    ...declarations('space', asPx(spacing)),
    ...declarations('radius', asPx(radius)),
    ...declarations('shadow', shadow),
    ...declarations('font', fontStacks),
    ...declarations('press', { opacity: String(press.opacity), scale: String(press.scale) }),
    ...declarations('motion', {
      easeOut: motion.easeOut,
      spring: motion.spring,
      pressMs: `${motion.pressMs}ms`,
      dockRiseMs: `${motion.dockRiseMs}ms`,
      dockRiseDelayMs: `${motion.dockRiseDelayMs}ms`,
      tabHopMs: `${motion.tabHopMs}ms`,
      tabHop: motion.tabHop,
      tabHopFrom: String(motion.tabHopFrom),
      headerSwapMs: `${motion.headerSwapMs}ms`,
      pageMs: `${motion.pageMs}ms`,
      pageDrift: `${motion.pageDriftPct}%`,
      pageFadeMs: `${motion.pageFadeMs}ms`,
      pageFadeScale: String(motion.pageFadeScale),
      swipeMs: `${motion.swipeMs}ms`,
      headerFlyMs: `${motion.headerFlyMs}ms`,
      pourMs: `${motion.pourMs}ms`,
      pourStepMs: `${motion.pourStepMs}ms`,
      pourSpring: motion.pourSpring,
      riseMs: `${motion.riseMs}ms`,
      riseStepMs: `${motion.riseStepMs}ms`,
      popMs: `${motion.popMs}ms`,
      popDelayMs: `${motion.popDelayMs}ms`,
      growMs: `${motion.growMs}ms`,
      disclosureOpenMs: `${motion.disclosureOpenMs}ms`,
    }),
    ...declarations('glass', glassVars().normal),
  ]
  const block = (selector: string, decls: string[]) =>
    `${selector} {\n${decls.map((line) => `  ${line}`).join('\n')}\n}\n`
  // A reader who asks for less transparency gets every pane near-opaque, from here alone.
  return (
    block(':root', lines) +
    `@media (prefers-reduced-transparency: reduce) {\n${block(':root', declarations('glass', glassVars().opaque))}}\n`
  )
}

/** `var(--wt6-color-good)` etc. — for the rare case a value is needed from TS. */
export function cssVar(group: string, name: string): string {
  return `var(${PREFIX}-${group}-${kebab(name)})`
}

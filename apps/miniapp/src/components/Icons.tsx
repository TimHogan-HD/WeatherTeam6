import {
  IconArrowDown,
  IconArrowUp,
  IconCalendar,
  IconCalendarFilled,
  IconCalendarWeek,
  IconCalendarWeekFilled,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconCloudRain,
  IconClock,
  IconClockFilled,
  IconCurrentLocation,
  IconDroplet,
  IconDropletFilled,
  IconHelpCircle,
  IconPlayerPause,
  IconPlayerPlay,
  IconMapPin,
  IconMapPinFilled,
  IconMountain,
  IconMountainFilled,
  IconMoon,
  IconPlus,
  IconRefresh,
  IconRipple,
  IconStack2,
  IconSun,
  IconSunFilled,
  IconTemperature,
  IconUser,
  IconUserFilled,
  IconWind,
  IconX,
} from '@tabler/icons-react'
import { bottomNav, colors, colorsV2, motion } from '@weatherteam6/design/tokens'
import type { SkyCondition } from '@weatherteam6/types'

/**
 * The icons §8 budgets for, from `@tabler/icons-react` — the web sibling of the
 * RN package §Design System names, with the same icon names.
 *
 * **`chevron-left` is here as of Phase 2 of the leave-Telegram migration (PR #169)**, which
 * reverses §8's "not chevron-left" and §2's "no in-app back arrow". Those rules
 * said back is Telegram's `BackButton` and a second affordance is a bug; in an
 * ordinary browser there is no first affordance, so this is the only one. The
 * per-route back *targets* in §2 are unchanged — see `lib/backTarget.ts`.
 *
 * The alert treatment still uses a coloured bar and the event name rather than
 * `alert-triangle`, which is outside the mockup's 1:1 icon map.
 *
 * Size and colour are fixed here rather than at each call site: the icons sit
 * against `type.label`, so they take the same `txt4` weight the labels do, and
 * a one-off colour would be a redefinition of a token.
 */

const SIZE = 13

type IconProps = { color?: string }

function props(color: string | undefined) {
  return { size: SIZE, stroke: 1.75, color: color ?? colors.txt4, 'aria-hidden': true }
}

export const TemperatureIcon = ({ color }: IconProps) => <IconTemperature {...props(color)} />
export const WindIcon = ({ color }: IconProps) => <IconWind {...props(color)} />
export const DropletIcon = ({ color }: IconProps) => <IconDroplet {...props(color)} />

/**
 * Humidity, in v2. v2 gives rain the droplet and humidity its own glyph, where
 * the first design used the droplet for humidity and had no rain figure on the
 * card. Same package, same size and stroke as the three above.
 */
export const HumidityIcon = ({ color }: IconProps) => <IconRipple {...props(color)} />

/** The list's Add button, in v2. */
export const PlusIcon = ({ color }: IconProps) => <IconPlus {...props(color)} size={16} stroke={2.25} />

/** The list's Refresh button. */
export const RefreshIcon = ({ color }: IconProps) => <IconRefresh {...props(color)} size={18} stroke={2} />

/** Moves a card up or down its tab. The button carries the name; the arrow is decorative. */
export const ArrowUpIcon = ({ color }: IconProps) => <IconArrowUp {...props(color)} size={20} />
export const ArrowDownIcon = ({ color }: IconProps) => <IconArrowDown {...props(color)} size={20} />

/** The card's "opens" affordance in v2. Decorative — the whole card is the target. */
export const ChevronRightIcon = ({ color }: IconProps) => (
  <IconChevronRight {...props(color)} size={20} />
)

/**
 * Larger than the other four, and the exception is deliberate: those sit
 * inline against `type.label` text, where matching the label's size is the
 * point. This one is a navigation control. At 13px it reads as a stray mark
 * next to its own word, and the tap target is the button's padding, not the
 * glyph.
 */
export const ChevronLeftIcon = ({ color }: IconProps) => (
  <IconChevronLeft {...props(color)} size={18} />
)

/**
 * The measurements disclosure's affordance. Label-sized, like the first four,
 * because it sits beside a `type.label` word rather than standing alone.
 *
 * **Turned rather than swapped for a second icon**: two states of one glyph,
 * so an open panel and a closed one cannot come to use two icons that disagree
 * about which is which. It turns over the panel's opening time.
 */
export const ChevronDownIcon = ({ color, open }: IconProps & { open: boolean }) => (
  <IconChevronDown
    {...props(color)}
    style={{
      transform: open ? 'rotate(180deg)' : 'none',
      transition: `transform ${motion.disclosureOpenMs}ms ${motion.easeOut}`,
    }}
  />
)

/** The Precip tab's caveat, from the Figma frame's `circle-help`. 14px, the frame's size. */
export const HelpIcon = ({ color }: IconProps) => <IconHelpCircle {...props(color)} size={14} />

/** The Crag tab's section glyphs: rain, sun, the fun fact, and the do/don't marks. 16px — they head a line rather than sit inside one. */
export const RainIcon = ({ color }: IconProps) => <IconCloudRain {...props(color)} size={16} />
export const SunIcon = ({ color }: IconProps) => <IconSun {...props(color)} size={16} />
/** Hourly's row for a night hour, where the sky glyph would sit: the cloud colour, since it says when, not how. */
export const NightIcon = () => <IconMoon size={16} stroke={1.75} color={colorsV2.txtMuted} aria-hidden={true} />
export const CheckIcon = ({ color }: IconProps) => <IconCheck {...props(color)} size={14} stroke={2.25} />
export const CrossIcon = ({ color }: IconProps) => <IconX {...props(color)} size={14} stroke={2.25} />

/** The Map radar loop's play and pause. */
export const PlayIcon = ({ color }: IconProps) => <IconPlayerPlay {...props(color)} size={18} stroke={2} />
export const PauseIcon = ({ color }: IconProps) => <IconPlayerPause {...props(color)} size={18} stroke={2} />

/** The Map layer pill's glyph: the same size as its label, so the pill reads as a control at a glance. */
export const LayersIcon = ({ color }: IconProps) => <IconStack2 {...props(color)} size={18} stroke={2} />

/** The Map tab's locate-me control, and the add screen's. */
export const LocateIcon = ({ color }: IconProps) => (
  <IconCurrentLocation {...props(color)} size={22} stroke={1.8} />
)

/**
 * A bottom bar tab's glyph, keyed by `bottomNav`'s icon names (the app's four
 * sections and a crag's tabs): Tabler's line and filled pair stacked in one
 * box, so a tab chosen fills in place without moving (Construct `tab-bar`,
 * owner 2026-12-10). The `.wt6-tab` rules in `globals.css` swap them.
 */
const TAB_GLYPHS = {
  sun: [IconSun, IconSunFilled],
  calendar: [IconCalendar, IconCalendarFilled],
  week: [IconCalendarWeek, IconCalendarWeekFilled],
  clock: [IconClock, IconClockFilled],
  drop: [IconDroplet, IconDropletFilled],
  mountain: [IconMountain, IconMountainFilled],
  map: [IconMapPin, IconMapPinFilled],
  user: [IconUser, IconUserFilled],
} as const

export type TabGlyphName = keyof typeof TAB_GLYPHS

export const TabGlyph = ({ name }: { name: TabGlyphName }) => {
  const [Line, Fill] = TAB_GLYPHS[name]
  return (
    <span className="wt6-tab-glyph" aria-hidden style={{ width: bottomNav.iconSize, height: bottomNav.iconSize }}>
      <Line size={bottomNav.iconSize} stroke={bottomNav.iconStroke} className="wt6-tab-line" />
      <Fill size={bottomNav.iconSize} className="wt6-tab-fill" />
    </span>
  )
}

/** The sun's eight rays, as one path: from radius 6.4 to 8.6 around (12, 12). */
const RAYS = [0, 45, 90, 135, 180, 225, 270, 315]
  .map((a) => {
    const r = (a * Math.PI) / 180
    const p = (d: number) => `${(12 + Math.cos(r) * d).toFixed(2)} ${(12 + Math.sin(r) * d).toFixed(2)}`
    return `M${p(6.4)}L${p(8.6)}`
  })
  .join('')

const CLOUD = 'M6 19h10.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.2A3 3 0 0 0 6 19z'

/**
 * The sky in one glyph: sun, sun behind cloud, or cloud. **Drawn here, not
 * Tabler's**: Tabler has no partly-cloudy glyph, and a sun and a cloud from two
 * icons do not overlap cleanly. Filled, so the three tell apart at 18px.
 *
 * Decorative: the word beside it, or the strip cell's own label, says the
 * condition.
 */
export const SkyIcon = ({ sky, size = 18 }: { sky: SkyCondition; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flex: '0 0 auto' }}>
    {sky === 'sunny' ? (
      <>
        <circle cx="12" cy="12" r="4.4" fill={colorsV2.sun} />
        <path d={RAYS} stroke={colorsV2.sun} strokeWidth="1.6" strokeLinecap="round" />
      </>
    ) : null}
    {sky === 'partly_cloudy' ? (
      <g transform="translate(-3 -3.5) scale(0.85)">
        <circle cx="12" cy="12" r="4.4" fill={colorsV2.sun} />
        <path d={RAYS} stroke={colorsV2.sun} strokeWidth="1.8" strokeLinecap="round" />
      </g>
    ) : null}
    {sky === 'sunny' ? null : <path d={CLOUD} fill={colorsV2.txtMuted} />}
  </svg>
)

import { type ComponentProps, type ReactNode } from 'react'
import { colors, colorsV2, radius, spacing } from '@weatherteam6/design/tokens'
import {
  DRYING_PACE_LABEL,
  MAX_HOURS,
  MIN_HOURS,
  WET_STRENGTH_LABEL,
  rockGuide,
  rockTypeLabel,
  type DryingPace,
  type HourlyReadings,
  type HourlySample,
  type RecentPrecip,
  type RockGuide,
  type WetStrength,
} from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { sectionV2, row, stack, wellV2 } from '../theme/styles.js'
import { CheckIcon, CrossIcon, RainIcon, SunIcon } from './Icons.js'
import { sectCard } from './charts/DayCharts.js'
import { Sect } from './charts/liquid.js'
import { CondensationCard, DryingFigures } from './RockReadings.js'
import { WallsCard } from './WallsCard.js'

/**
 * The Crag tab (#713, owner 2026-11-29), laid out by variant B of
 * `docs/handoffs/design-mockups/crag-tab-focus.html` (owner, 2026-11-29: what
 * changes day to day first). In order: Rock now (the rock's name, its drying
 * figures, `RockReadings.tsx`, and its one line about wet rock), the Walls card
 * (every wall grouped by the day's sun, each opening its page, `WallPage.tsx`),
 * the Condensation chart, then About this rock, closed: the field guide, which
 * does not change from day to day. The location's facts come last. **The order
 * is fixed**: this tab has no Rearrange cards since variant B.
 *
 * **The guide is about the rock type, not a reading of this crag**, and its
 * last line says so. Its words are `rockGuide` in `packages/types`.
 */

/**
 * A three-step gauge: the label, the word, and the steps filled. **More fill is
 * more of what the label names** — longer drying, more strength — so the two
 * read the same way even though one is good full and the other is not.
 */
function Gauge({ label, word, filled }: { label: string; word: string; filled: 1 | 2 | 3 }) {
  return (
    <div style={{ ...stack(spacing.tight), minWidth: 0 }}>
      <span style={{ ...typeV2.gaugeLabel, color: colorsV2.txtMuted }}>{label}</span>
      <span style={{ ...typeV2.bandValue, color: colorsV2.txt1 }}>{word}</span>
      <div style={row(spacing.tight)} aria-hidden="true">
        {[1, 2, 3].map((step) => (
          <span
            key={step}
            style={{
              flex: '1 1 0',
              height: `${spacing.listGapSm}px`,
              borderRadius: `${radius.full}px`,
              backgroundColor: step <= filled ? colorsV2.legend : colorsV2.line,
            }}
          />
        ))}
      </div>
    </div>
  )
}

/** Steps filled on each gauge: longer drying fills more, and so does more strength. */
const DRYING_FILL: Record<DryingPace, 1 | 2 | 3> = { hours: 1, day: 2, days: 3 }
const STRENGTH_FILL: Record<WetStrength, 1 | 2 | 3> = { holds: 3, softens: 2, fragile: 1 }

/** A labelled paragraph: a small caps label over one or two lines of copy. */
function Fact({ label, text }: { label: string; text: string }) {
  return (
    <div style={stack(spacing.micro)}>
      <span style={{ ...typeV2.gaugeLabel, color: colorsV2.txtMuted }}>{label}</span>
      <p style={typeV2.body}>{text}</p>
    </div>
  )
}

/** An icon in a small round well, heading one line of copy. */
function IconLine({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div style={{ ...row(spacing.cellPad), alignItems: 'flex-start' }}>
      <span
        style={{
          ...wellV2,
          flex: '0 0 auto',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: `${spacing.sectionGap * 2}px`,
          height: `${spacing.sectionGap * 2}px`,
        }}
      >
        {icon}
      </span>
      <span style={{ ...stack(spacing.micro), minWidth: 0 }}>
        <span style={{ ...typeV2.gaugeLabel, color: colorsV2.txtMuted }}>{title}</span>
        <span style={typeV2.body}>{text}</span>
      </span>
    </div>
  )
}

function CareList({ items, kind }: { items: readonly string[]; kind: 'do' | 'dont' }) {
  return (
    <ul style={{ ...stack(spacing.listGap), listStyle: 'none', padding: 0, margin: 0 }}>
      {items.map((item) => (
        <li key={item} style={{ ...row(spacing.listGap), alignItems: 'flex-start' }}>
          <span style={{ flex: '0 0 auto', paddingTop: `${spacing.micro}px` }}>
            {kind === 'do' ? <CheckIcon color={colorsV2.goodInk} /> : <CrossIcon color={colorsV2.poorInk} />}
          </span>
          <span style={typeV2.body}>{item}</span>
        </li>
      ))}
    </ul>
  )
}

// ─────────────────────────────────────────────
// Rock now and About this rock
// ─────────────────────────────────────────────

/**
 * The rock's state today: its name, how long it takes to dry, the drying
 * figures once `/hourly` answered, and the guide's one line on wet rock. The
 * figures are display only, never the score's own drying (`readings.md`).
 */
function RockNow({
  name,
  rockType,
  guide,
  live,
}: {
  name: string
  rockType: CragTabProps['rockType']
  guide: RockGuide | null
  live: CragTabProps['live']
}) {
  return (
    <section style={sectCard} aria-label="Rock now">
      <Sect
        title={name}
        aside={rockType === null ? null : `dries in ${MIN_HOURS[rockType]}–${MAX_HOURS[rockType]} h`}
      />
      <div style={stack(spacing.listGapLg)}>
        {live === undefined || rockType === null ? null : (
          <DryingFigures rockType={rockType} recent={live.recent} readings={live.readings} />
        )}
        <p style={{ ...typeV2.body, color: colorsV2.txt2 }}>
          {guide === null
            ? 'Rock type not set. Add it in Edit crag.'
            : `${WET_STRENGTH_LABEL[guide.whenWet]} when wet. ${guide.rain}`}
        </p>
      </div>
    </section>
  )
}

/** The field guide, folded: nothing in it changes from day to day. */
function AboutRock({ name, guide }: { name: string; guide: RockGuide }) {
  return (
    <section style={sectionV2}>
      <details className="wt6-why">
        <summary style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', minHeight: '44px', cursor: 'pointer' }}>
          <span style={stack(spacing.micro)}>
            <span style={typeV2.cardTitle}>About this rock</span>
            <span style={{ ...typeV2.rowSmall, color: colorsV2.txtMuted }}>How it formed, holds, rain and sun, rock care</span>
          </span>
        </summary>
        <div style={{ ...stack(spacing.listGapLg), paddingBlock: `${spacing.listGap}px ${spacing.sectionGap}px` }}>
          <div style={stack(spacing.listGap)}>
            <h2 style={typeV2.screenTitle}>{name}</h2>
            <p style={typeV2.body}>{guide.tagline}</p>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: `${spacing.sectionGap}px` }}>
            <Gauge label="Drying after rain" word={DRYING_PACE_LABEL[guide.dries]} filled={DRYING_FILL[guide.dries]} />
            <Gauge label="Strength when wet" word={WET_STRENGTH_LABEL[guide.whenWet]} filled={STRENGTH_FILL[guide.whenWet]} />
          </div>
          <Fact label="How it formed" text={guide.formed} />
          <Fact label="Where the holds come from" text={guide.holds} />
          <div style={{ ...row(spacing.listGapSm), flexWrap: 'wrap' }}>
            {guide.styles.map((style) => (
              <span
                key={style}
                style={{
                  ...wellV2,
                  ...typeV2.controlValue,
                  color: colorsV2.txt1,
                  padding: `${spacing.listGapSm}px ${spacing.listGapLg}px`,
                }}
              >
                {style}
              </span>
            ))}
          </div>
          <IconLine icon={<RainIcon color={colorsV2.rain} />} title="Rain" text={guide.rain} />
          <IconLine icon={<SunIcon color={colors.sun} />} title="Sun" text={guide.sun} />
          <div style={stack(spacing.listGap)}>
            <span style={{ ...typeV2.gaugeLabel, color: colorsV2.txtMuted }}>Rock care</span>
            <CareList items={guide.care} kind="do" />
            <CareList items={guide.avoid} kind="dont" />
          </div>
          <p style={typeV2.note}>A general guide to this rock type. Walls vary — check the rock before you climb.</p>
        </div>
      </details>
    </section>
  )
}

// ─────────────────────────────────────────────
// The tab
// ─────────────────────────────────────────────

export type CragTabProps = {
  /** The saved row's rock type; `null` when nothing was recorded. */
  rockType: Parameters<typeof rockGuide>[0] | null
  /** The location's facts — aspect, angle, coordinates — placed last. */
  identity: ReactNode
  /**
   * The crag's live readings, for the drying figures and the Condensation
   * card. Absent while `/hourly` loads: Rock now then shows the rock alone.
   */
  live?: {
    readings: HourlyReadings | undefined
    /** `/hourly`'s weather hours and their model: the Condensation card's air and dew point. */
    hours: readonly HourlySample[]
    model: string | null
    hrrrThrough: string | null | undefined
    utcOffsetSeconds: number
    recent: RecentPrecip | undefined
  }
  /** The Walls card's props; null while the crag's walls are not known yet. */
  walls: ComponentProps<typeof WallsCard> | null
}

export function CragTab({ rockType, identity, live, walls }: CragTabProps) {
  const guide = rockType === null ? null : rockGuide(rockType)
  const name = guide === null || rockType === null ? 'Rock type not recorded' : rockTypeLabel(rockType)

  return (
    <>
      <RockNow name={name} rockType={rockType} guide={guide} live={live} />
      {walls === null ? null : <WallsCard {...walls} />}
      {live === undefined || rockType === null ? null : (
        <CondensationCard
          readings={live.readings}
          hours={live.hours}
          model={live.model}
          hrrrThrough={live.hrrrThrough}
          utcOffsetSeconds={live.utcOffsetSeconds}
        />
      )}
      {guide === null ? null : <AboutRock name={name} guide={guide} />}
      {identity}
    </>
  )
}

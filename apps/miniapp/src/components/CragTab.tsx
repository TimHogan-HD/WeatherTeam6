import { useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import { colors, colorsV2, motion, radius, spacing } from '@weatherteam6/design/tokens'
import {
  DRYING_PACE_LABEL,
  GRADE_BAND_SHORT,
  WET_STRENGTH_LABEL,
  rockGuide,
  rockTypeLabel,
  type DryingPace,
  type GradeBand,
  type Guidebook,
  type RockGuide,
  type WetStrength,
} from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton, sectionV2, row, stack, wellV2 } from '../theme/styles.js'
import { cragStats, gradeBars } from '../lib/cragGuide.js'
import { daylightOn, type Daylight } from '../lib/daylight.js'
import { CheckIcon, CrossIcon, RainIcon, SunIcon } from './Icons.js'
import { sectCard } from './charts/DayCharts.js'
import { SunDial } from './SunDial.js'
import { DayButtons, WallsCard, type BarSpan } from './WallsCard.js'

/**
 * The Crag tab, laid out by the WT6 UI Fix mockup (owner, 2026-12-06: "Crag
 * page is good and should be in live app"). In order: the OpenBeta area's
 * name and path, the day, the sun dial (sunrise to sunset, `SunDial.tsx`), the
 * Walls card (every wall grouped by the day's sun, each opening its page,
 * `WallPage.tsx`), the routes counted, routes by grade, the rock in three
 * lines, then About this rock, closed. The location's facts come last.
 * **The order is fixed**: this tab has no Rearrange cards.
 *
 * Nothing here is a forecast of the rock: no dryness, no drying clock, no air
 * or dew. Those are the Overview's and the Precip tab's, and are not repeated.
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
// The area, the routes, the grades and the rock
// ─────────────────────────────────────────────

/** The OpenBeta area's name over its path, country and the area itself left out. */
function AreaTitle({ crag }: { crag: Guidebook['crag'] }) {
  const where = crag.path.slice(1).filter((p) => p !== crag.name)
  return (
    <header style={{ ...stack(spacing.micro), paddingTop: `${spacing.listGapSm}px` }}>
      <span style={typeV2.cragLabel}>OpenBeta area</span>
      <h1 style={{ ...typeV2.cragArea, color: colorsV2.txt1 }}>{crag.name}</h1>
      {where.length === 0 ? null : <p style={{ ...typeV2.cragLabel, color: colorsV2.txt2 }}>{where.join(' › ')}</p>}
    </header>
  )
}

/** Routes, walls and each type, counted from the snapshot. */
function RouteStats({ guidebook }: { guidebook: Guidebook }) {
  const { stats, multiType } = cragStats(guidebook)
  // No routes in the snapshot is OpenBeta knowing none, not a crag without routes: say nothing.
  if ((stats[0]?.count ?? 0) === 0) return null
  return (
    <section style={sectCard} aria-label="Routes">
      <h2 style={{ ...typeV2.cragHeading, color: colorsV2.txt1 }}>Routes</h2>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: '16px 10px', margin: '16px 0 0' }}>
        {stats.map((s) => (
          <div key={s.label} style={{ display: 'flex', flexDirection: 'column-reverse', gap: 6 }}>
            <dt style={typeV2.cragLabel}>{s.label}</dt>
            <dd style={{ ...typeV2.cragFigure, color: colorsV2.txt1, margin: 0, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
              {s.count.toLocaleString('en-US')}
            </dd>
          </div>
        ))}
      </dl>
      {multiType ? <p style={{ ...typeV2.cragLabel, marginTop: 12 }}>Some routes have more than one type.</p> : null}
    </section>
  )
}

/** A band's bar colour: greys stepping lighter with the grade; boulders, a different scale, stay apart. */
const BAND_INK: Record<GradeBand, string> = {
  '5.9': colorsV2.gradeStep1,
  '5.10': colorsV2.gradeStep2,
  '5.11': colorsV2.gradeStep3,
  '5.12': colorsV2.gradeStep4,
  '5.13': colorsV2.gradeStep5,
  boulder: colorsV2.txtTab,
}

const GRADE_BAR_MAX = 110

/**
 * Routes per grade band, as pill bars on one scale with the count over each.
 * Tapping a band rings it; the busiest band starts picked. A route OpenBeta
 * gives no grade is in no bar.
 */
function GradeBars({ guidebook }: { guidebook: Guidebook }) {
  const bars = gradeBars(guidebook)
  const max = Math.max(0, ...bars.map((b) => b.count))
  let busiest: GradeBand | null = null
  for (const b of bars) if (b.count > 0 && b.count === max && busiest === null) busiest = b.band
  const [picked, setPicked] = useState<GradeBand | null>(null)
  const on = picked ?? busiest
  if (max === 0) return null
  return (
    <section style={sectCard} aria-label="Grades">
      <h2 style={{ ...typeV2.cragHeading, color: colorsV2.txt1 }}>Grades</h2>
      <p style={{ ...typeV2.cragLabel, marginTop: 4 }}>tap a grade</p>
      <div style={{ display: 'grid', gridAutoFlow: 'column', gridAutoColumns: '1fr', alignItems: 'end', gap: 6, height: 170, marginTop: 14 }}>
        {bars.map(({ band, count }) => {
          const sel = band === on
          return (
            <button
              key={band}
              type="button"
              aria-pressed={sel}
              aria-label={`${GRADE_BAND_SHORT[band]}: ${count} ${count === 1 ? 'route' : 'routes'}`}
              onClick={() => setPicked(band)}
              style={{
                ...bareButton,
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: 7,
              }}
            >
              <span style={{ ...typeV2.gradeValue, color: sel ? colorsV2.txt1 : colorsV2.txt2, fontVariantNumeric: 'tabular-nums' }}>{count}</span>
              <span
                aria-hidden="true"
                style={{
                  display: 'block',
                  width: '100%',
                  maxWidth: 34,
                  height: count === 0 ? 0 : Math.max(8, Math.round((GRADE_BAR_MAX * count) / max)),
                  borderRadius: `${radius.full}px`,
                  background: BAND_INK[band],
                  boxShadow: sel ? `0 0 0 2px ${colorsV2.bg}, 0 0 0 3.5px ${colorsV2.txt1}` : 'none',
                  transition: `height ${motion.slideMs}ms ${motion.easeOut}`,
                }}
              />
              <span style={{ ...typeV2.cragLabel, color: sel ? colorsV2.txt1 : colorsV2.txtMuted, whiteSpace: 'nowrap' }}>{GRADE_BAND_SHORT[band]}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

/** The rock's name and three lines: how it takes rain, what to check, what to avoid. */
function TheRock({ name, guide }: { name: string; guide: RockGuide | null }) {
  const lines: [string, string][] =
    guide === null
      ? []
      : [
          ['When wet', `${WET_STRENGTH_LABEL[guide.whenWet]}. ${guide.rain}`],
          ...(guide.care[0] === undefined ? [] : ([['Check', guide.care[0]]] as [string, string][])),
          ...(guide.avoid[0] === undefined ? [] : ([['Avoid', guide.avoid[0]]] as [string, string][])),
        ]
  return (
    <section style={sectCard} aria-label="The rock">
      <h2 style={{ ...typeV2.cragHeading, color: colorsV2.txt1 }}>The rock</h2>
      <p style={{ ...typeV2.rockName, color: colorsV2.txt1, margin: '8px 0 14px' }}>{name}</p>
      {guide === null ? (
        <p style={{ ...typeV2.rockLine, color: colorsV2.txt2 }}>Add it in Edit crag.</p>
      ) : (
        <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '76px 1fr', gap: '10px 14px' }}>
          {lines.map(([t, d]) => (
            <div key={t} style={{ display: 'contents' }}>
              <dt style={{ ...typeV2.cragLabel, lineHeight: '20px' }}>{t}</dt>
              <dd style={{ ...typeV2.rockLine, color: colorsV2.txt1, margin: 0 }}>{d}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

// ─────────────────────────────────────────────
// The tab
// ─────────────────────────────────────────────

const DAY_MS = 86_400_000

/** Minutes past the crag's local midnight at `nowMs`. */
function localMinutes(nowMs: number, utcOffsetSeconds: number): number {
  const local = nowMs + utcOffsetSeconds * 1000
  return (((local % DAY_MS) + DAY_MS) % DAY_MS) / 60_000
}

/** The bars run from the hour before sunrise to the hour after sunset. */
function spanOf(d: Daylight): BarSpan {
  return { from: Math.floor(d.riseMin / 60) * 60, to: Math.ceil(d.setMin / 60) * 60 }
}

export type CragTabProps = {
  /** The saved row's rock type; `null` when nothing was recorded. */
  rockType: Parameters<typeof rockGuide>[0] | null
  /** The location's facts — aspect, angle, coordinates — placed last. */
  identity: ReactNode
  /** OpenBeta's snapshot for the crag; null or undefined draws no title, routes or grades. */
  guidebook: Guidebook | null | undefined
  /** The day picker and the sun dial; null while the crag's day is not known. */
  sky: {
    lat: number
    lon: number
    /** The picked day's offset (`dayOffsetSeconds`); null while `/hourly` loads or nothing pins that day (no dial then: a guessed offset moves sunrise). */
    utcOffsetSeconds: number | null
    nowMs: number
    today: string
    day: string
    onPickDay: (ymd: string) => void
  } | null
  /** The Walls card's props, less what the dial supplies; null while the crag's walls are not known yet. */
  walls: Omit<ComponentProps<typeof WallsCard>, 'span' | 'readMin'> | null
}

export function CragTab({ rockType, identity, guidebook, sky, walls }: CragTabProps) {
  const guide = rockType === null ? null : rockGuide(rockType)
  const name = guide === null || rockType === null ? 'Rock type not recorded' : rockTypeLabel(rockType)
  // The time the dial reads, per day: picking another day starts it over.
  const [read, setRead] = useState<{ day: string; min: number } | null>(null)

  // A sweep of every minute of the day: once per day and place, not per drag or clock tick.
  const lat = sky?.lat
  const lon = sky?.lon
  const skyDay = sky?.day
  const offset = sky?.utcOffsetSeconds
  const daylight = useMemo(
    () =>
      lat === undefined || lon === undefined || skyDay === undefined || offset == null
        ? null
        : daylightOn(skyDay, lat, lon, offset),
    [lat, lon, skyDay, offset],
  )
  const nowMin =
    sky === null || sky.utcOffsetSeconds === null || sky.day !== sky.today ? null : localMinutes(sky.nowMs, sky.utcOffsetSeconds)
  const rest =
    daylight === null
      ? null
      : nowMin !== null && nowMin >= daylight.riseMin && nowMin <= daylight.setMin
        ? nowMin
        : (daylight.riseMin + daylight.setMin) / 2
  const value = read !== null && sky !== null && read.day === sky.day ? read.min : rest

  return (
    <>
      {guidebook == null ? null : <AreaTitle crag={guidebook.crag} />}
      {sky === null ? null : <DayButtons day={sky.day} today={sky.today} onPickDay={sky.onPickDay} />}
      {daylight === null || value === null || sky === null ? null : (
        <SunDial daylight={daylight} nowMin={nowMin} value={value} onRead={(min) => setRead({ day: sky.day, min })} />
      )}
      {walls === null ? null : (
        <WallsCard {...walls} span={daylight === null ? null : spanOf(daylight)} readMin={daylight === null ? null : value} />
      )}
      {guidebook == null ? null : <RouteStats guidebook={guidebook} />}
      {guidebook == null ? null : <GradeBars guidebook={guidebook} />}
      <TheRock name={name} guide={guide} />
      {guide === null ? null : <AboutRock name={name} guide={guide} />}
      {identity}
    </>
  )
}

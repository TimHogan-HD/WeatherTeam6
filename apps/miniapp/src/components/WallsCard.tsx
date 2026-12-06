import { useRef, useState, type CSSProperties } from 'react'
import { colorsV2, radius, spacing } from '@weatherteam6/design/tokens'
import {
  DAMP_WORD,
  WALL_FACING_CHOICES,
  type DampDay,
  type DampLevel,
  type SunWalls,
  type WallKey,
} from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton, fieldV2, row, stack } from '../theme/styles.js'
import { formatSunMinutes, type DayBand, type SunWallRow } from '../lib/sunOnWall.js'
import { sunOnDay, type CragWall } from '../lib/cragWalls.js'
import { wallRoutesLine } from '../lib/cragGuide.js'
import { clockOfMinutes } from '../lib/daylight.js'
import { useAddWall } from '../hooks/useWallWatches.js'
import { sectCard } from './charts/DayCharts.js'
import { ChevronRightIcon } from './Icons.js'
import { InlineError } from './States.js'
import { PrimaryButton, pillButton } from './guidebook/PositionCard.js'
import { SelectionIndicator, useSelectedRect } from './SelectionIndicator.js'

const NO_DAMP_READING: DampDay = { level: 'none', hours: [] }

/**
 * The Crag tab's Walls card (#713, owner 2026-11-29; laid out by
 * `docs/handoffs/design-mockups/crag-tab-focus.html` variant B): every wall at
 * the crag, each row opening its page, grouped by the picked day's sun: In sun
 * (a bar each), In shade all day, No face measured, then the reader's own.
 *
 * Only a measured face (lidar, at a crag the owner confirmed sun and shade at)
 * draws a bar; a wall the reader added shows the facing they typed and no
 * hours (owner, 2026-11-29). What the skyline leaves out is said under Sources
 * (`DetailView.tsx`). **Damp is printed only on a wall the reader watches**,
 * and never changes the score.
 */

/** The strip runs 4 AM to 10 PM local — every daylight hour at Minnesota's latitude, in June too. */
const STRIP_FROM_MIN = 4 * 60
const STRIP_TO_MIN = 22 * 60
const STRIP_SPAN = STRIP_TO_MIN - STRIP_FROM_MIN
const STRIP_H = 12
export const SUN_TICKS: readonly { min: number; label: string }[] = [
  { min: 6 * 60, label: '6 AM' },
  { min: 12 * 60, label: 'Noon' },
  { min: 18 * 60, label: '6 PM' },
]

export const stripPct = (min: number) =>
  `${(((Math.min(Math.max(min, STRIP_FROM_MIN), STRIP_TO_MIN) - STRIP_FROM_MIN) / STRIP_SPAN) * 100).toFixed(2)}%`
const widthPct = (b: DayBand) =>
  `${(((Math.min(b.to, STRIP_TO_MIN) - Math.max(b.from, STRIP_FROM_MIN)) / STRIP_SPAN) * 100).toFixed(2)}%`

export function SunStrip({ sun, daylight }: { sun: DayBand[]; daylight: DayBand[] }) {
  return (
    <svg width="100%" height={STRIP_H} aria-hidden="true" style={{ display: 'block', borderRadius: `${radius.full}px` }}>
      <rect width="100%" height={STRIP_H} fill={colorsV2.line} opacity={0.5} />
      {daylight.map((b) => (
        <rect key={`d${b.from}`} x={stripPct(b.from)} width={widthPct(b)} height={STRIP_H} fill={colorsV2.line} />
      ))}
      {sun.map((b) => (
        <rect key={`s${b.from}`} x={stripPct(b.from)} width={widthPct(b)} height={STRIP_H} fill={colorsV2.sun} />
      ))}
      {SUN_TICKS.map((t) => (
        <line key={t.min} x1={stripPct(t.min)} x2={stripPct(t.min)} y1={0} y2={STRIP_H} stroke={colorsV2.card} strokeWidth={1} opacity={0.6} />
      ))}
    </svg>
  )
}

export function SunAxis() {
  return (
    <div style={{ position: 'relative', height: '1.2em' }} aria-hidden="true">
      {SUN_TICKS.map((t) => (
        <span
          key={t.min}
          style={{ ...typeV2.rowSmall, color: colorsV2.txtMuted, position: 'absolute', left: stripPct(t.min), transform: 'translateX(-50%)' }}
        >
          {t.label}
        </span>
      ))}
    </div>
  )
}

/** `Sun: 8:05 – 8:45 AM · 40 min`, or `No sun` on a measured face the sun never reaches that day. */
export function sunLine(sun: SunWallRow): string {
  return sun.sunText === null ? 'No sun' : `Sun: ${sun.sunText} · ${formatSunMinutes(sun.sunMinutes)}`
}

/** The damp word's colour: rain ink when there is something to say, muted for a gap. */
export function dampInk(level: DampLevel): string {
  return level === 'none' ? colorsV2.txtMuted : level === 'clear' ? colorsV2.txt2 : colorsV2.rain
}

/** The damp word after a row's line, for a watched wall only. */
function DampWord({ damp }: { damp: DampDay }) {
  return <span style={{ color: dampInk(damp.level), fontWeight: 600 }}>{DAMP_WORD[damp.level]}</span>
}

/** The rows' bar runs from the hour before sunrise to the hour after sunset, as the dial does. */
export type BarSpan = { from: number; to: number }

const barPct = (min: number, span: BarSpan) =>
  `${(((Math.min(Math.max(min, span.from), span.to) - span.from) / (span.to - span.from)) * 100).toFixed(2)}%`

/** The hairline hatch under a wall's sun: daylight with no sun on the face reads as ruled, not empty. */
const HATCH = `repeating-linear-gradient(90deg, ${colorsV2.line} 0 1px, transparent 1px 4px)`

/**
 * A measured face's day: hatched, its sun in `sun`, and a mark at the time the
 * dial reads (WT6 UI Fix mockup, owner 2026-12-06).
 */
function SunBar({ sun, span, readMin }: { sun: DayBand[]; span: BarSpan; readMin: number | null }) {
  return (
    <span aria-hidden="true" style={{ display: 'block', position: 'relative', height: 10, borderRadius: `${radius.full}px`, marginTop: 10, background: HATCH }}>
      {sun.map((b) => (
        <i
          key={b.from}
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: barPct(b.from, span),
            width: `calc(${barPct(b.to, span)} - ${barPct(b.from, span)})`,
            borderRadius: `${radius.full}px`,
            background: colorsV2.sun,
          }}
        />
      ))}
      {readMin === null ? null : (
        <s
          style={{
            position: 'absolute',
            top: -4,
            bottom: -4,
            width: 2,
            marginLeft: -1,
            left: barPct(readMin, span),
            background: colorsV2.txt1,
            borderRadius: 2,
          }}
        />
      )}
    </span>
  )
}

/** The bar's axis: its two ends and noon. */
export function BarAxis({ span }: { span: BarSpan }) {
  const hour = (min: number) => clockOfMinutes(min).replace(':00', '')
  return (
    <div aria-hidden="true" style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 6 }}>
      <span style={typeV2.cragLabel}>{hour(span.from)}</span>
      <span style={typeV2.cragLabel}>Noon</span>
      <span style={typeV2.cragLabel}>{hour(span.to)}</span>
    </div>
  )
}

/** `10:05 AM – 2:10 PM`, the hours a face has sun; `No sun` on a measured face the sun misses. */
function sunHours(sun: SunWallRow): string {
  return sun.sunText ?? 'No sun'
}

/**
 * One wall: its name and Yours tag, its hours of sun right of it (a measured
 * face only), then its routes, its face and, on a watched wall, the day's damp
 * word; a measured face draws its bar. The whole row opens the wall's page.
 */
function WallRow({
  wall,
  sun,
  damp,
  first,
  span,
  readMin,
  onOpen,
}: {
  wall: CragWall
  sun: SunWallRow | null
  damp: DampDay | null
  first: boolean
  span: BarSpan | null
  readMin: number | null
  onOpen: () => void
}) {
  const routes = wallRoutesLine(wall.openBeta?.routes ?? [])
  const meta = [routes, wall.faces, wall.own === null ? null : 'Sun not measured'].filter((s): s is string => s !== null)
  return (
    <button
      type="button"
      onClick={onOpen}
      data-crag-wall=""
      style={{
        ...bareButton,
        display: 'block',
        width: '100%',
        padding: '14px 0 12px',
        borderTop: first ? 'none' : `1px solid ${colorsV2.line}`,
      }}
    >
      <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
        <span style={{ ...typeV2.wallName, color: colorsV2.txt1, minWidth: 0 }}>
          {wall.name}
          {wall.own === null ? null : <YoursTag />}
        </span>
        {sun === null ? null : (
          <span
            style={
              sun.sunText === null
                ? { ...typeV2.cragLabel, whiteSpace: 'nowrap' }
                : { ...typeV2.wallSun, color: colorsV2.txt1, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }
            }
          >
            {sunHours(sun)}
          </span>
        )}
      </span>
      <span style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 5 }}>
        <span style={{ ...typeV2.cragLabel, minWidth: 0 }}>
          {meta.join(' · ')}
          {damp === null ? null : (
            <>
              {meta.length === 0 ? null : ' · '}
              <DampWord damp={damp} />
            </>
          )}
        </span>
        <span style={{ marginLeft: 'auto', display: 'flex' }}>
          <ChevronRightIcon color={colorsV2.txtMuted} />
        </span>
      </span>
      {sun === null || span === null ? null : <SunBar sun={sun.sun} span={span} readMin={readMin} />}
    </button>
  )
}

export function YoursTag() {
  return (
    <span
      style={{
        ...typeV2.rowSmall,
        color: colorsV2.brandInk,
        border: `1px solid ${colorsV2.line}`,
        borderRadius: `${radius.full}px`,
        padding: `0 ${spacing.listGapSm}px`,
        marginLeft: `${spacing.listGapSm}px`,
      }}
    >
      Yours
    </span>
  )
}

/** Compass point to degrees: N is 0, clockwise. */
const FACING_DEG: Readonly<Record<(typeof WALL_FACING_CHOICES)[number], number>> = {
  N: 0,
  NE: 45,
  E: 90,
  SE: 135,
  S: 180,
  SW: 225,
  W: 270,
  NW: 315,
}

const labelStyle: CSSProperties = stack(spacing.tight)

function AddWallForm({ locationId, onDone }: { locationId: string; onDone: () => void }) {
  const [name, setName] = useState('')
  const [facing, setFacing] = useState<(typeof WALL_FACING_CHOICES)[number] | ''>('')
  const add = useAddWall(locationId)
  const ready = name.trim() !== '' && facing !== '' && !add.isPending
  const save = () => {
    if (facing === '') return
    add.mutate(
      {
        locationId,
        name: name.trim(),
        aspectDeg: FACING_DEG[facing],
        aspectSource: 'manual',
        // The table requires an angle and the form does not ask one: nothing
        // reads it (no score, no screen), so it is stored as the plainest
        // value rather than a second question nobody answers from.
        angleDeg: 0,
        angleBand: 'vertical',
      },
      { onSuccess: onDone },
    )
  }
  return (
    <div style={{ ...stack(spacing.listGap), paddingTop: `${spacing.listGap}px` }}>
      <label style={labelStyle}>
        <span style={typeV2.statLabel}>Wall name</span>
        <input type="text" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} style={fieldV2} />
      </label>
      <label style={labelStyle}>
        <span style={typeV2.statLabel}>Faces</span>
        <select
          value={facing}
          onChange={(e) => setFacing(e.target.value as (typeof WALL_FACING_CHOICES)[number] | '')}
          style={fieldV2}
        >
          <option value="">Choose</option>
          {WALL_FACING_CHOICES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      {add.isError ? <InlineError message="Couldn't add the wall." /> : null}
      <div style={row(spacing.listGap)}>
        <PrimaryButton disabled={!ready} onClick={save}>
          {add.isPending ? 'Adding…' : 'Add wall'}
        </PrimaryButton>
        <button type="button" onClick={onDone} style={pillButton}>
          Cancel
        </button>
      </div>
      <p style={typeV2.note}>Only you see walls you add. A wall you add has no sun hours: there is no skyline for it.</p>
    </div>
  )
}

/** `YYYY-MM-DD` plus `n` days, on the calendar. */
function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + n)).toISOString().slice(0, 10)
}

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' })
const weekday = (ymd: string) => WEEKDAY.format(new Date(`${ymd}T12:00:00Z`))
const dayOfMonth = (ymd: string) => String(Number(ymd.slice(8, 10)))

/** Days offered: today and the five after it. A day linked from elsewhere outside them is added, picked. */
export const WALL_DAYS = 6

/**
 * The day buttons, as Hourly's day strip draws them (words over dates, an
 * underline sliding to the picked one). Pressed buttons, not a tablist.
 */
export function DayButtons({ day, today, onPickDay }: { day: string; today: string; onPickDay: (ymd: string) => void }) {
  const rowRef = useRef<HTMLDivElement>(null)
  const rect = useSelectedRect(rowRef, '[aria-pressed="true"]', day)
  const days = Array.from({ length: WALL_DAYS }, (_, i) => addDays(today, i))
  if (!days.includes(day)) days.push(day)
  return (
    <div
      ref={rowRef}
      role="group"
      aria-label="Day"
      style={{ display: 'grid', gridTemplateColumns: `repeat(${days.length}, minmax(0,1fr))`, position: 'relative' }}
    >
      <SelectionIndicator
        rect={rect}
        style={{ bottom: 2, height: 2, background: `linear-gradient(${colorsV2.brand}, ${colorsV2.brand}) center / 56% 100% no-repeat` }}
      />
      {days.map((d) => {
        const on = d === day
        const name = d === today ? 'Today' : weekday(d)
        const date = d === today ? `${weekday(d)} ${dayOfMonth(d)}` : dayOfMonth(d)
        return (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            aria-label={`${name}, ${weekday(d)} ${dayOfMonth(d)}`}
            onClick={() => onPickDay(d)}
            style={{
              ...bareButton,
              position: 'relative',
              minWidth: 0,
              minHeight: 48,
              padding: '6px 0 8px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 1,
            }}
          >
            <span style={{ ...typeV2.hourPick, color: on ? colorsV2.txt1 : colorsV2.txtTab }}>{name}</span>
            <span style={{ ...typeV2.daySmall, fontWeight: 600 }}>{date}</span>
            {on && rect === null ? (
              <span style={{ position: 'absolute', left: '22%', right: '22%', bottom: 2, height: 2, borderRadius: 1, background: colorsV2.brand }} />
            ) : null}
          </button>
        )
      })}
    </div>
  )
}

function GroupHeading({ children }: { children: string }) {
  return <p style={{ ...typeV2.cragLabel, color: colorsV2.txt2, paddingTop: `${spacing.listGapLg}px` }}>{children}</p>
}

/**
 * The Crag tab's Walls (WT6 UI Fix mockup, owner 2026-12-06), grouped by the
 * picked day's sun as before (#713 variant B): In sun, In shade all day, No
 * face measured, Your walls. The day is picked above the sun dial
 * (`DayButtons`), which both follow; `readMin` is the time the dial reads.
 */
export function WallsCard({
  locationId,
  walls,
  sunWalls,
  day,
  watched,
  dampFor,
  guidebookFailed,
  span,
  readMin,
  onOpen,
}: {
  locationId: string
  walls: readonly CragWall[]
  sunWalls: SunWalls | null
  /** The picked local day, `YYYY-MM-DD`. */
  day: string
  /** The reader's watched walls: `undefined` while loading, `null` when they failed to load. */
  watched: readonly WallKey[] | null | undefined
  /** The day's damp; null while the readings are not in (a watched row then says No reading). The same for every watched wall. */
  dampFor: DampDay | null
  /** OpenBeta's walls failed to load: the list is short, and says so rather than reading as all there is. */
  guidebookFailed: boolean
  /** The bars' span, from the day's daylight; null when there is no daylight to draw (no bars then). */
  span: BarSpan | null
  /** The time the dial reads, minutes past local midnight; null draws no mark. */
  readMin: number | null
  onOpen: (key: WallKey) => void
}) {
  const [adding, setAdding] = useState(false)
  const dampOf = (wall: CragWall): DampDay | null =>
    // A watched wall with the forecast not in says No reading: a bare row
    // would read as unwatched, or as clear.
    watched != null && watched.includes(wall.key) ? (dampFor ?? NO_DAMP_READING) : null

  // Grouped by the picked day's sun. A measured face whose day did not compute
  // goes with the unmeasured walls: "In shade all day" is a claim it cannot make.
  const inSun: { wall: CragWall; sun: SunWallRow }[] = []
  const inShade: { wall: CragWall; sun: SunWallRow }[] = []
  const unmeasured: CragWall[] = []
  const own: CragWall[] = []
  for (const wall of walls) {
    if (wall.own !== null) {
      own.push(wall)
      continue
    }
    const sun = sunOnDay(wall, sunWalls, day)
    if (sun === null) unmeasured.push(wall)
    else if (sun.sunText === null) inShade.push({ wall, sun })
    else inSun.push({ wall, sun })
  }
  const group = (title: string, list: { wall: CragWall; sun: SunWallRow | null }[]) =>
    list.length === 0 ? null : (
      <div>
        <GroupHeading>{title}</GroupHeading>
        {list.map(({ wall, sun }, i) => (
          <WallRow
            key={wall.key}
            wall={wall}
            sun={sun}
            damp={dampOf(wall)}
            first={i === 0}
            span={span}
            readMin={readMin}
            onOpen={() => onOpen(wall.key)}
          />
        ))}
      </div>
    )
  const bare = (list: CragWall[]) => list.map((wall) => ({ wall, sun: null }))
  const barsDrawn = span !== null && inSun.length + inShade.length > 0

  return (
    <section style={sectCard} aria-label="Walls">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, marginBottom: 6 }}>
        <h2 style={{ ...typeV2.cragHeading, color: colorsV2.txt1 }}>Walls</h2>
        {sunWalls === null ? null : <span style={typeV2.cragLabel}>Sun from terrain only · drag the dial</span>}
      </div>
      <div style={stack(0)}>
        {guidebookFailed ? (
          <p style={{ ...typeV2.note, color: colorsV2.txtMuted }}>Couldn’t load OpenBeta’s walls, so some may be missing.</p>
        ) : null}

        {watched === null ? (
          <p style={{ ...typeV2.note, color: colorsV2.txtMuted }}>Couldn’t load which walls you watch for damp.</p>
        ) : null}

        {walls.length === 0 ? (
          <p style={{ ...typeV2.note, color: colorsV2.txtMuted }}>No walls listed here yet. Add one to watch it for damp.</p>
        ) : null}

        {group('In sun', inSun)}
        {group('In shade all day', inShade)}
        {barsDrawn && span !== null ? <BarAxis span={span} /> : null}
        {group('No face measured', bare(unmeasured))}
        {group('Your walls', bare(own))}

        {adding ? (
          <AddWallForm locationId={locationId} onDone={() => setAdding(false)} />
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            style={{ ...bareButton, ...typeV2.cardLink, width: 'auto', alignSelf: 'flex-start', minHeight: '44px', marginTop: `${spacing.listGap}px` }}
          >
            + Add a wall
          </button>
        )}
      </div>
    </section>
  )
}

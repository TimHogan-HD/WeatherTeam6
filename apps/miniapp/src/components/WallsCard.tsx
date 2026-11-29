import { useState, type CSSProperties } from 'react'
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
import { formatTickDate } from '../lib/logbook.js'
import { formatSunMinutes, type DayBand, type SunWallRow } from '../lib/sunOnWall.js'
import { sunOnDay, type CragWall } from '../lib/cragWalls.js'
import { useAddWall } from '../hooks/useWallWatches.js'
import { sectCard } from './charts/DayCharts.js'

const NO_DAMP_READING: DampDay = { level: 'none', hours: [] }
import { Sect } from './charts/liquid.js'
import { ChevronRightIcon } from './Icons.js'
import { InlineError } from './States.js'
import { PrimaryButton, pillButton } from './guidebook/PositionCard.js'

/**
 * The Crag tab's Walls card (#713, owner 2026-11-29; mockup
 * `docs/handoffs/design-mockups/crag-tab.html`): every wall at the crag, each
 * row opening its page. It took the place of "Sun on the wall" (#415) and
 * keeps its day picker, its bars and its footnote.
 *
 * Only a measured face (lidar, at a crag the owner confirmed sun and shade at)
 * draws a bar: a wall with no measured face says so, and a wall the reader
 * added shows the facing they typed and no hours (owner, 2026-11-29). **Damp is
 * printed only on a wall the reader watches**, and never changes the score.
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

/** `Sun: 8:05 – 8:45 AM · 40 min`, or `Sun: none` on a measured face the sun never reaches that day. */
export function sunLine(sun: SunWallRow): string {
  return sun.sunText === null ? 'Sun: none' : `Sun: ${sun.sunText} · ${formatSunMinutes(sun.sunMinutes)}`
}

/** The damp word's colour: rain ink when there is something to say, muted for a gap. */
export function dampInk(level: DampLevel): string {
  return level === 'none' ? colorsV2.txtMuted : level === 'clear' ? colorsV2.txt2 : colorsV2.rain
}

/** What a row says under its name, when it has no sun bar. */
function noSunLine(wall: CragWall): string {
  return wall.own !== null ? 'Sun not measured: no skyline for a wall you add' : 'No face measured here'
}

function WallRow({
  wall,
  sun,
  damp,
  first,
  onOpen,
}: {
  wall: CragWall
  sun: SunWallRow | null
  /** The day's damp, only for a watched wall; null otherwise. */
  damp: DampDay | null
  first: boolean
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      data-crag-wall=""
      style={{
        ...bareButton,
        ...stack(spacing.tight),
        minHeight: '48px',
        paddingBlock: `${spacing.cellPad}px`,
        // Rules between rows only, so the first does not fence the heading off a second time.
        borderTop: first ? 'none' : `1px solid ${colorsV2.line}`,
      }}
    >
      <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: `${spacing.listGap}px` }}>
        <span style={{ ...typeV2.body, color: colorsV2.txt1, minWidth: 0 }}>
          {wall.name}
          {wall.own === null ? null : <YoursTag />}
        </span>
        <span style={{ ...row(spacing.tight), ...typeV2.rowSmall, color: colorsV2.txtMuted, flex: '0 0 auto', alignItems: 'center' }}>
          {wall.faces ?? ''}
          <ChevronRightIcon color={colorsV2.txtMuted} />
        </span>
      </span>
      {sun === null ? null : <SunStrip sun={sun.sun} daylight={sun.daylight} />}
      <span style={{ ...typeV2.rowSmall, color: sun === null ? colorsV2.txtMuted : colorsV2.txt1 }}>
        {sun === null ? noSunLine(wall) : sunLine(sun)}
        {damp === null ? null : (
          <>
            {' · '}
            <span style={{ color: dampInk(damp.level), fontWeight: 600 }}>{DAMP_WORD[damp.level]}</span>
          </>
        )}
      </span>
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

export function WallsCard({
  locationId,
  walls,
  sunWalls,
  day,
  today,
  onPickDay,
  watched,
  dampFor,
  guidebookFailed,
  onOpen,
}: {
  locationId: string
  walls: readonly CragWall[]
  sunWalls: SunWalls | null
  /** The picked local day, `YYYY-MM-DD`. */
  day: string
  today: string
  onPickDay: (ymd: string) => void
  /** The reader's watched walls: `undefined` while loading, `null` when they failed to load. */
  watched: readonly WallKey[] | null | undefined
  /** The day's damp; null while the readings are not in (a watched row then says No reading). The same for every watched wall. */
  dampFor: DampDay | null
  /** OpenBeta's walls failed to load: the list is short, and says so rather than reading as all there is. */
  guidebookFailed: boolean
  onOpen: (key: WallKey) => void
}) {
  const [adding, setAdding] = useState(false)
  return (
    <section style={sectCard} aria-label="Walls">
      <Sect title="Walls" aside={day === today ? 'Today' : null} />
      <div style={stack(spacing.listGapLg)}>
        <label style={labelStyle}>
          <span style={typeV2.statLabel}>Day</span>
          <input type="date" value={day} onChange={(e) => onPickDay(e.target.value === '' ? today : e.target.value)} style={fieldV2} />
        </label>

        {guidebookFailed ? (
          <p style={{ ...typeV2.note, color: colorsV2.txtMuted }}>Couldn’t load OpenBeta’s walls, so some may be missing.</p>
        ) : null}

        {watched === null ? (
          <p style={{ ...typeV2.note, color: colorsV2.txtMuted }}>Couldn’t load which walls you watch for damp.</p>
        ) : null}

        {walls.length === 0 ? (
          <p style={{ ...typeV2.note, color: colorsV2.txtMuted }}>No walls listed here yet. Add one to watch it for damp.</p>
        ) : null}

        <div style={stack(0)}>
          {walls.map((wall, i) => (
            <WallRow
              key={wall.key}
              wall={wall}
              sun={sunOnDay(wall, sunWalls, day)}
              damp={
                // A watched wall with the forecast not in says No reading: a bare
                // row would read as unwatched, or as clear.
                watched != null && watched.includes(wall.key) ? (dampFor ?? NO_DAMP_READING) : null
              }
              first={i === 0}
              onOpen={() => onOpen(wall.key)}
            />
          ))}
        </div>

        {walls.some((w) => w.face !== null) ? <SunAxis /> : null}

        {adding ? (
          <AddWallForm locationId={locationId} onDone={() => setAdding(false)} />
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            style={{ ...bareButton, ...typeV2.cardLink, width: 'auto', alignSelf: 'flex-start', minHeight: '44px' }}
          >
            + Add a wall
          </button>
        )}

        {sunWalls === null ? null : (
          <p style={typeV2.note}>
            Hills and ridges only: USGS lidar near the wall, AWS Terrarium terrain beyond, read {formatTickDate(sunWalls.computed)}. Trees
            and overhangs are not modelled. Each face carries the nearest OpenBeta wall’s name, which can be off. Times to the nearest 5
            minutes.
          </p>
        )}
      </div>
    </section>
  )
}

import { useState } from 'react'
import { colorsV2, radius, spacing } from '@weatherteam6/design/tokens'
import {
  DAMP_WORD,
  compassPoint,
  dampClockHour,
  dampLine,
  type DampDay,
  type DampLevel,
  type Feedback,
  type SunWalls,
  type WallKey,
} from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton, row, stack } from '../theme/styles.js'
import { formatTickDate } from '../lib/logbook.js'
import { checksAtWall, sunOnDay, type CragWall } from '../lib/cragWalls.js'
import { useDeleteWall, useSetWallWatch } from '../hooks/useWallWatches.js'
import { GuideCard, Crumb } from './guidebook/parts.js'
import { PositionCard, pillButton } from './guidebook/PositionCard.js'
import { ActionError, InlineError, Skeleton } from './States.js'
import { SunAxis, SunStrip, YoursTag, dampInk, sunLine } from './WallsCard.js'

/**
 * One wall's page inside the Crag tab (#713; mockup
 * `docs/handoffs/design-mockups/crag-tab.html`, "A wall"): which way it faces,
 * its sun on the picked day, its damp with the Watch for damp switch, and the
 * reader's own forecast checks there. An OpenBeta wall also keeps its recorded
 * position and one link out to OpenBeta (owner, 2026-11-29).
 *
 * **No score**: conditions stay the crag's. Damp is the one reading a wall
 * carries (`wallDamp.ts` says why), beside its sun hours.
 */

const DAMP_CELL: Readonly<Record<DampLevel, { fill: string; edge: string | null }>> = {
  damp: { fill: colorsV2.rainMark, edge: null },
  near: { fill: colorsV2.rainTint, edge: colorsV2.rainTintBorder },
  clear: { fill: colorsV2.raised, edge: null },
  // A gap is hatched by an outline only: no fill a reader could take for "clear".
  none: { fill: 'transparent', edge: colorsV2.line },
}

function DampStrip({ day }: { day: DampDay }) {
  const n = day.hours.length
  const first = day.hours[0]
  const last = day.hours[n - 1]
  if (first === undefined || last === undefined) return null
  const noon = day.hours.find((h) => h.hour === 12)
  return (
    <div style={stack(spacing.micro)} aria-hidden="true">
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, gap: '2px' }}>
        {day.hours.map((h) => {
          const cell = DAMP_CELL[h.level]
          return (
            <i
              key={h.hour}
              style={{
                display: 'block',
                height: '16px',
                borderRadius: `${radius.chip}px`,
                background: cell.fill,
                boxShadow: cell.edge === null ? undefined : `inset 0 0 0 1px ${cell.edge}`,
              }}
            />
          )
        })}
      </div>
      <div style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', ...typeV2.rowSmall, color: colorsV2.txtMuted }}>
        <span>{dampClockHour(first.hour)}</span>
        {/* Noon at its own place on the strip, which is the middle only when the hours are symmetric about it. */}
        {noon === undefined || noon === first || noon === last ? null : (
          <span style={{ position: 'absolute', left: `${((noon.hour - first.hour) / n) * 100}%`, transform: 'translateX(-50%)' }}>noon</span>
        )}
        {/* The strip ends where its last hour does. */}
        <span>{dampClockHour(last.hour + 1)}</span>
      </div>
    </div>
  )
}

function WatchSwitch({
  locationId,
  wallKey,
  watched,
}: {
  locationId: string
  wallKey: WallKey
  watched: readonly WallKey[] | null | undefined
}) {
  const set = useSetWallWatch(locationId)
  const on = watched != null && watched.includes(wallKey)
  // Unknown is not off: a switch drawn off while the list is loading or failed would invite a tap that sets the opposite.
  const known = watched != null
  return (
    <div style={stack(spacing.listGap)}>
      <div style={{ ...row(spacing.cellPad), justifyContent: 'space-between', alignItems: 'center' }}>
        <span id="watch-label" style={{ ...stack(spacing.micro), minWidth: 0 }}>
          <span style={{ ...typeV2.body, color: colorsV2.txt1, fontWeight: 600 }}>Watch for damp</span>
          <span style={{ ...typeV2.rowSmall, color: colorsV2.txtMuted }}>
            Shows the damp word on this wall’s row in Walls. Doesn’t change the score.
          </span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby="watch-label"
          disabled={!known || set.isPending}
          onClick={() => set.mutate({ wallKey, watching: !on })}
          style={{
            ...bareButton,
            flex: '0 0 auto',
            position: 'relative',
            width: '52px',
            height: '32px',
            borderRadius: `${radius.full}px`,
            background: on ? colorsV2.brand : colorsV2.raised,
            opacity: known ? 1 : 0.5,
          }}
        >
          <span
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: '3px',
              left: on ? '23px' : '3px',
              width: '26px',
              height: '26px',
              borderRadius: `${radius.full}px`,
              background: colorsV2.txt1,
            }}
          />
        </button>
      </div>
      {watched === null ? <InlineError message="Couldn't load whether you watch this wall." /> : null}
      {set.isError ? <ActionError message="Couldn't save. Try again." /> : null}
    </div>
  )
}

function DampCard({
  locationId,
  wall,
  day,
  damp,
  watched,
}: {
  locationId: string
  wall: CragWall
  day: string
  damp: DampDay | null | undefined
  watched: readonly WallKey[] | null | undefined
}) {
  const line = damp == null ? null : dampLine(damp)
  return (
    <GuideCard title="Damp">
      {damp === undefined ? (
        <Skeleton height={48} />
      ) : damp === null || damp.hours.length === 0 ? (
        <p style={{ ...typeV2.note, color: colorsV2.txtMuted }}>
          {damp === null ? 'No reading: the forecast is not in.' : `No reading for ${formatTickDate(day)}: the forecast doesn’t reach it.`}
        </p>
      ) : (
        <>
          <span style={{ ...typeV2.bandValue, color: dampInk(damp.level) }}>{DAMP_WORD[damp.level]}</span>
          {line === null ? null : <p style={{ ...typeV2.body, color: colorsV2.txt2 }}>{line}</p>}
          <DampStrip day={damp} />
        </>
      )}
      <p style={typeV2.note}>
        A shaded wall’s rock against the dew point, inside your climbing hours. Condensation only: seeps and wet moss don’t show up
        in a forecast.
      </p>
      <WatchSwitch locationId={locationId} wallKey={wall.key} watched={watched} />
    </GuideCard>
  )
}

/** `2:10 pm · Harvest Moon · damp`: the stop's start, its routes, and the rock as the climber found it. */
function checkLine(stop: Feedback['stops'][number]): string {
  const at = new Date(stop.started_at)
  const time = Number.isFinite(at.getTime())
    ? at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase()
    : null
  const routes = [...stop.route_picks.map((p) => p.name), ...(stop.routes === null ? [] : [stop.routes])].join(', ')
  return [time, routes === '' ? null : routes, stop.rock ?? null].filter((p): p is string => p !== null && p !== '').join(' · ')
}

function ChecksCard({
  locationId,
  wall,
  feedback,
}: {
  locationId: string
  wall: CragWall
  feedback: { data: Feedback[] | undefined; isPending: boolean; isError: boolean; refetch: () => void }
}) {
  const checks = feedback.data === undefined ? [] : checksAtWall(feedback.data, locationId, wall)
  return (
    <GuideCard title="Your checks here" aside="From Report">
      {feedback.isPending ? (
        <Skeleton height={40} />
      ) : feedback.isError ? (
        <InlineError message="Couldn't load your checks." onRetry={feedback.refetch} />
      ) : checks.length === 0 ? (
        <p style={{ ...typeV2.note, color: colorsV2.txtMuted }}>None yet. A forecast check that names this wall shows here.</p>
      ) : (
        <div style={stack(spacing.listGap)}>
          {checks.map((c, i) => (
            <div key={`${c.feedbackId}-${i}`} style={{ display: 'grid', gridTemplateColumns: '6.5em 1fr', gap: `${spacing.listGap}px` }}>
              <span style={{ ...typeV2.rowSmall, color: colorsV2.txtMuted }}>
                {new Date(c.observedAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
              </span>
              <span style={{ ...typeV2.rowSmall, color: colorsV2.txt1 }}>{checkLine(c.stop) || '—'}</span>
            </div>
          ))}
        </div>
      )}
    </GuideCard>
  )
}

function RemoveOwnWall({ locationId, wallId, onRemoved }: { locationId: string; wallId: string; onRemoved: () => void }) {
  const remove = useDeleteWall(locationId)
  const [armed, setArmed] = useState(false)
  return (
    <div style={stack(spacing.listGap)}>
      <div style={row(spacing.listGap)}>
        {armed ? (
          <>
            <button type="button" disabled={remove.isPending} onClick={() => remove.mutate(wallId, { onSuccess: onRemoved })} style={{ ...pillButton, color: colorsV2.poorInk }}>
              {remove.isPending ? 'Removing…' : 'Remove this wall'}
            </button>
            <button type="button" onClick={() => setArmed(false)} style={pillButton}>
              Keep it
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setArmed(true)} style={pillButton}>
            Remove wall
          </button>
        )}
      </div>
      {remove.isError ? <ActionError message="Couldn't remove the wall." /> : null}
    </div>
  )
}

export function WallPage({
  locationId,
  wall,
  sunWalls,
  day,
  damp,
  watched,
  feedback,
  onUp,
}: {
  locationId: string
  /** Null when the URL names a wall this crag no longer lists. */
  wall: CragWall | null
  sunWalls: SunWalls | null
  day: string
  /** `undefined` while the readings load; null when there are none. */
  damp: DampDay | null | undefined
  watched: readonly WallKey[] | null | undefined
  feedback: { data: Feedback[] | undefined; isPending: boolean; isError: boolean; refetch: () => void }
  onUp: () => void
}) {
  if (wall === null) {
    return (
      <GuideCard title={null}>
        <p style={{ ...typeV2.body, color: colorsV2.txt2 }}>This wall isn’t listed at this crag any more.</p>
        <Crumb label="Walls" onClick={onUp} />
      </GuideCard>
    )
  }
  const sun = sunOnDay(wall, sunWalls, day)
  const facing =
    wall.face !== null
      ? `${compassPoint(wall.face.aspect_deg) ?? `${wall.face.aspect_deg}°`}, from lidar`
      : wall.own !== null
        ? `${compassPoint(wall.own.aspectDeg) ?? `${wall.own.aspectDeg}°`}, as you entered it`
        : 'No face measured'
  return (
    <>
      <div style={{ ...stack(spacing.tight), padding: '4px 2px 0' }}>
        <Crumb label="Walls" onClick={onUp} />
        <h2 style={typeV2.screenTitle}>
          {wall.name}
          {wall.own === null ? null : <YoursTag />}
        </h2>
      </div>

      <GuideCard title={null} label="Facing">
        <div style={{ display: 'grid', gridTemplateColumns: '6.5em 1fr', gap: `${spacing.listGap}px`, alignItems: 'baseline' }}>
          <span style={{ ...typeV2.body, color: colorsV2.txtMuted }}>Faces</span>
          <span style={{ ...typeV2.body, color: wall.faces === null ? colorsV2.txtMuted : colorsV2.txt1 }}>{facing}</span>
        </div>
      </GuideCard>

      <GuideCard title="Sun" aside={formatTickDate(day)}>
        {sun === null ? (
          <p style={{ ...typeV2.note, color: colorsV2.txtMuted }}>
            {wall.own !== null ? 'Sun not measured: no skyline for a wall you add.' : 'No face measured here, so no sun hours.'}
          </p>
        ) : (
          <>
            <span style={{ ...typeV2.rowSmall, color: colorsV2.txt1 }}>{sunLine(sun)}</span>
            <SunStrip sun={sun.sun} daylight={sun.daylight} />
            <SunAxis />
            <p style={typeV2.note}>Hills and ridges only. Trees and overhangs are not modelled.</p>
          </>
        )}
      </GuideCard>

      <DampCard locationId={locationId} wall={wall} day={day} damp={damp} watched={watched} />

      <ChecksCard locationId={locationId} wall={wall} feedback={feedback} />

      {wall.openBeta === null ? null : <PositionCard wall={wall.openBeta} />}

      {wall.openBeta === null ? null : (
        <a
          href={`https://openbeta.io/area/${encodeURIComponent(wall.openBeta.id)}`}
          target="_blank"
          rel="noopener noreferrer"
          style={{ ...typeV2.cardLink, display: 'inline-flex', alignItems: 'center', minHeight: '44px', alignSelf: 'flex-start', padding: `0 ${spacing.listGapSm}px` }}
        >
          Routes on OpenBeta ›
        </a>
      )}

      {wall.own === null ? null : <RemoveOwnWall locationId={locationId} wallId={wall.own.id} onRemoved={onUp} />}
    </>
  )
}

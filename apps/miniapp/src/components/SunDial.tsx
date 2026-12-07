import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { colorsV2, motion, radius } from '@weatherteam6/design/tokens'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton, wellV2 } from '../theme/styles.js'
import { clockOfMinutes, lightNote, type Daylight } from '../lib/daylight.js'

/**
 * The Crag tab's sun dial (WT6 UI Fix mockup, owner 2026-12-06: "Crag page is
 * good and should be in live app"), after the Construct library's Tick dial:
 * sunrise to sunset as an arc of ticks, lit up to the time read, the time in
 * the middle with the light left under it. Drag along the arc, or use the
 * arrow keys, to read another time; the walls' marks follow (`onRead`).
 *
 * **It rests on now and never wanders by itself**: a reading that moves on its
 * own claims a time nobody chose. Before sunrise or after sunset it still reads
 * now (owner 2026-12-06: "It should default to current time"), lit to the
 * arc's nearer end, with the wait for sunrise or "After sunset" under it. On
 * another day there is no now, so it rests at the middle of the day and offers
 * no "Back to now".
 */

const TICKS = 61
const SPAN_DEG = 200
const R = 128
const TOP = 12
/** A tick's base length, and how far it grows at the reading. */
const TICK_MIN = 11
const TICK_GROW = 17
const TICK_GROW_HELD = 23

const smooth = (k: number) => k * k * (3 - 2 * k)

export function SunDial({
  daylight,
  nowMin,
  value,
  onRead,
}: {
  daylight: Daylight
  /** Minutes past local midnight now, on the day drawn (on or off the arc); null when the day drawn is not today. */
  nowMin: number | null
  /** The time read, in minutes past local midnight. */
  value: number
  onRead: (min: number) => void
}) {
  const { riseMin, setMin } = daylight
  const [held, setHeld] = useState(false)
  const hubRef = useRef<HTMLSpanElement>(null)
  const toAt = (m: number) => ((m - riseMin) / (setMin - riseMin)) * (TICKS - 1)
  const toMin = (at: number) => riseMin + (at / (TICKS - 1)) * (setMin - riseMin)
  const nowOnArc = nowMin !== null && nowMin >= riseMin && nowMin <= setMin ? nowMin : null
  const at = Math.min(TICKS - 1, Math.max(0, toAt(value)))
  // Off the arc, a drag to its end still reads a different time from now.
  const away = nowMin !== null && Math.abs(toAt(nowMin) - toAt(value)) > 0.6

  const read = (a: number) => onRead(Math.round(toMin(Math.min(TICKS - 1, Math.max(0, a)))))
  const atFrom = (e: PointerEvent) => {
    const hub = hubRef.current?.getBoundingClientRect()
    if (hub === undefined) return at
    const dx = e.clientX - hub.left
    const dy = e.clientY - hub.top
    let deg = (Math.atan2(dx, -dy) * 180) / Math.PI
    if (Math.abs(deg) > SPAN_DEG / 2) deg = (dx < 0 ? -1 : 1) * (SPAN_DEG / 2)
    return ((deg + SPAN_DEG / 2) / SPAN_DEG) * (TICKS - 1)
  }
  const onKey = (e: KeyboardEvent) => {
    const step =
      e.key === 'ArrowRight' || e.key === 'ArrowUp'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
          ? -1
          : e.key === 'PageUp'
            ? 5
            : e.key === 'PageDown'
              ? -5
              : null
    if (e.key === 'Home') read(0)
    else if (e.key === 'End') read(TICKS - 1)
    else if (step !== null) read(Math.round(at) + step)
    else return
    e.preventDefault()
  }

  const nowTick = nowOnArc === null ? null : Math.round(toAt(nowOnArc))
  const time = clockOfMinutes(value)
  const left = lightNote(value, daylight)

  return (
    <div
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button') !== null) return
        if (e.pointerType === 'mouse' && e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        setHeld(true)
        read(atFrom(e))
      }}
      onPointerMove={(e) => {
        if (held) read(atFrom(e))
      }}
      onPointerUp={() => setHeld(false)}
      onPointerCancel={() => setHeld(false)}
      style={{
        position: 'relative',
        width: 320,
        maxWidth: '100%',
        height: 198,
        margin: '14px auto 0',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        touchAction: 'pan-y',
        cursor: held ? 'grabbing' : 'grab',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <div
        role="slider"
        tabIndex={0}
        aria-label="Time of day, sunrise to sunset"
        aria-valuemin={Math.round(riseMin)}
        aria-valuemax={Math.round(setMin)}
        aria-valuenow={Math.round(Math.min(setMin, Math.max(riseMin, value)))}
        aria-valuetext={`${time}, ${left}`}
        onKeyDown={onKey}
        style={{ position: 'absolute', inset: 0, borderRadius: `${radius.cardV2}px` }}
      >
        <span aria-hidden="true" style={{ position: 'absolute', left: '50%', top: TOP, width: 0, height: R }}>
          {Array.from({ length: TICKS }, (_, i) => {
            const k = smooth(Math.max(0, 1 - Math.abs(i - at) / 3.4))
            const past = i <= at ? 1 : 0
            const isNow = i === nowTick
            return (
              <i
                key={i}
                style={{
                  position: 'absolute',
                  left: -1.25,
                  top: 0,
                  width: 2.5,
                  height: TICK_MIN + (held ? TICK_GROW_HELD : TICK_GROW) * k,
                  borderRadius: 2,
                  background: isNow ? colorsV2.txt1 : colorsV2.sun,
                  opacity: isNow ? 1 : 0.3 + 0.3 * past + 0.5 * k,
                  transformOrigin: `50% ${R}px`,
                  transform: `rotate(${(-SPAN_DEG / 2 + (SPAN_DEG * i) / (TICKS - 1)).toFixed(2)}deg)`,
                  transition: `height ${motion.slideMs}ms ${motion.easeOut}, opacity ${motion.slideMs}ms ${motion.easeOut}`,
                }}
              />
            )
          })}
        </span>
        <span ref={hubRef} aria-hidden="true" style={{ position: 'absolute', left: '50%', top: TOP + R, width: 0, height: 0 }} />
        <span
          aria-hidden="true"
          style={{ position: 'absolute', left: 0, right: 0, top: 66, display: 'grid', justifyItems: 'center', gap: 5, pointerEvents: 'none' }}
        >
          <span style={{ ...typeV2.dialTime, color: colorsV2.txt1, fontVariantNumeric: 'tabular-nums' }}>{time}</span>
          <span style={{ ...typeV2.dialNote, fontVariantNumeric: 'tabular-nums' }}>{left}</span>
        </span>
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '50%',
            top: TOP + R + 30,
            width: R * 2 - 6,
            transform: 'translateX(-50%)',
            display: 'flex',
            justifyContent: 'space-between',
            pointerEvents: 'none',
          }}
        >
          {[
            [riseMin, 'Sunrise'],
            [setMin, 'Sunset'],
          ].map(([m, label]) => (
            <span key={label} style={{ width: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}>
              <b style={{ ...typeV2.dialEnd, color: colorsV2.txt1, fontVariantNumeric: 'tabular-nums' }}>{clockOfMinutes(m as number)}</b>
              <span style={typeV2.cragLabel}>{label}</span>
            </span>
          ))}
        </span>
      </div>
      {nowMin === null ? null : (
        <button
          type="button"
          onClick={() => onRead(nowMin)}
          tabIndex={away ? 0 : -1}
          aria-hidden={!away}
          style={{
            ...bareButton,
            ...wellV2,
            ...typeV2.controlLabel,
            color: colorsV2.txt1,
            position: 'absolute',
            left: '50%',
            top: 150,
            width: 'auto',
            whiteSpace: 'nowrap',
            transform: 'translateX(-50%)',
            height: 32,
            padding: '0 14px',
            borderRadius: `${radius.full}px`,
            opacity: away ? 1 : 0,
            pointerEvents: away ? 'auto' : 'none',
            transition: `opacity ${motion.fadeMs}ms ${motion.easeOut}`,
          }}
        >
          Back to now
        </button>
      )}
    </div>
  )
}

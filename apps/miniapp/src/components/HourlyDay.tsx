import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { colorsV2, spacing } from '@weatherteam6/design/tokens'
import {
  EM_DASH,
  rockWords,
  TEMP_RANGE_DEFAULT_F,
  clock12,
  seamlessModelName,
  stripHours,
  sunStrength,
  windowValue,
  type ClimbHours,
  type HourlySeries,
  type RangeF,
  placeClockOf,
} from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton } from '../theme/styles.js'
import { useNow } from '../hooks/useNow.js'
import { dayChips } from '../lib/hourlyDay.js'
import { compass, hourRows, rowInches, type HourRow } from '../lib/hourlyRows.js'
import { hourWord, spanPrecipLabel, sunLevel, todayHours, windowRuns, type TodayHour } from '../lib/todayView.js'
import { chartColorsV2, scoreRampColor } from './charts/chartStyle.js'
import { Sect } from './charts/liquid.js'
import { StripScale } from './charts/StripKey.js'
import { AboutNote } from './AboutNote.js'
import { NightIcon, SkyIcon } from './Icons.js'
import { SelectionIndicator, useSelectedRect } from './SelectionIndicator.js'
import { Steady, WIDEST } from './Steady.js'

/**
 * The Hourly tab: any forecast day read like a Today page, one hour at a time
 * (owner, 2026-12-09, layout "A with C's tiles": lanes for the day's shape,
 * Before-you-go tiles for the hour read).
 *
 * - **The hero** is the hour read: its day and time, its score large in its
 *   own colour, the hour's word (`hourWord`, Today's rule), the day's good
 *   hours, then Air (largest), Rock, Wind and Rain.
 * - **Hour by hour** is Today's score bar over the reader's climbing hours plus
 *   one each side (`stripHours`), with air, rain, wind and sun as guide-line
 *   bar lanes on the bar's own hour columns. Slide anywhere on it, or use the arrow keys,
 *   to read an hour; the slim header follows (`onRead`).
 * - **The tiles** are that hour's every figure: rock, air with its likely
 *   range, humidity and dew point, wind and gusts, rain, sun.
 *
 * Every figure is `hourRows`'s (the air and wind the score reads, the ensemble's
 * likely range and rain mean, the end-of-hour stamp for chance, rain and sun:
 * `weather.md`), every score and word
 * `todayHours`'s, joined on the hour's start instant.
 */

export type HourlyDayProps = {
  series: HourlySeries
  /** The local date open. Always one the caller checked is drawable. */
  selectedDate: string
  onSelectDate: (localDate: string) => void
  /** The hour the slim header reads, epoch ms; held by the route. */
  readMs: number | null
  onRead: (ms: number) => void
  /** Whether this location is a crag at all. A city has no score, no rock and no bar. */
  showScore: boolean
  climbHours: ClimbHours
  rangeF: RangeF
}

/** One hour: Today's column (score, rock, rain flag) joined with Hourly's row (every figure). */
export type Hour = { t: TodayHour; r: HourRow | null }

const HOUR_MS = 3_600_000
const fig: CSSProperties = { ...typeV2.whyFigure, fontVariantNumeric: 'tabular-nums' }
const tempText = (f: number | null | undefined): string => (f == null ? EM_DASH : `${f}°`)
const pctText = (p: number | null | undefined): string => (p == null ? EM_DASH : `${Math.round(p)}%`)

function cellFill(h: TodayHour): string {
  if (h.score !== null) return scoreRampColor(h.score)
  return h.rain ? colorsV2.rainMark : colorsV2.raised
}

/**
 * The hour to read: the route's when it is on this day, else the hour covering
 * now, the day's first good hour, its best-scored hour, or its first hour with figures.
 */
export function defaultHour(hours: readonly Hour[], readMs: number | null, nowMs: number | null, goodFromMs: number | null): Hour | undefined {
  const at = (ms: number | null) => (ms === null ? undefined : hours.find((h) => h.t.startMs === ms))
  const now = nowMs === null ? undefined : hours.find((h) => h.t.startMs <= nowMs && nowMs < h.t.startMs + HOUR_MS)
  let best: Hour | undefined
  for (const h of hours) if (h.t.score !== null && (best === undefined || h.t.score > (best.t.score ?? -1))) best = h
  return at(readMs) ?? now ?? at(goodFromMs) ?? best ?? hours.find((h) => h.r !== null)
}

/** The read hour, large. */
function Hero({ h, dayLabel, dayLine, isNow, showScore, precipLabel, snowBesideDry }: { h: Hour; dayLabel: string; dayLine: string | null; isNow: boolean; showScore: boolean; precipLabel: string; snowBesideDry: boolean }) {
  const facts: { label: string; value: string; widest: string | readonly string[]; color?: string; lead?: boolean }[] = [
    // First and largest, as on Today (owner, 2026-12-21). A city's hero already prints it large.
    { label: 'Air', value: tempText(h.r?.tempF), widest: WIDEST.temp, lead: showScore },
    ...(showScore ? [{ label: 'Rock', value: rockWords(h.t.reading, 'short') ?? EM_DASH, widest: snowBesideDry ? ['Drying', 'Dry, snow'] : ['Drying', 'Wet', 'Dry'] }] : []),
    { label: 'Wind', value: h.r?.windMph == null ? EM_DASH : `${h.r.windMph} mph`, widest: '88 mph' },
    {
      label: precipLabel,
      value: `${pctText(h.r?.chancePct)} · ${h.r?.rainIn == null ? EM_DASH : rowInches(h.r.rainIn)} in`,
      widest: '100% · .88 in',
      color: colorsV2.rain,
    },
  ]
  const sky = h.r?.sky != null ? <SkyIcon sky={h.r.sky} size={18} /> : h.r?.daylight === false ? <NightIcon /> : null
  return (
    <section data-hourly-hero="" style={{ padding: '14px 2px 0' }}>
      <p style={{ ...typeV2.heroWhen, margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span>
          {dayLabel} · <Steady widest={WIDEST.hour}>{clock12(h.t.hour, 'upper')}</Steady>
        </span>
        <span aria-hidden="true" style={{ display: 'inline-grid', placeItems: 'center', width: '20px', height: '20px' }}>
          {sky}
        </span>
        <span style={{ color: colorsV2.brandInk, visibility: isNow ? 'visible' : 'hidden' }}>Now</span>
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', alignItems: 'center', columnGap: '16px', marginTop: '8px' }}>
        <b
          data-hourly-score=""
          style={{
            ...typeV2.heroScore,
            fontSize: '72px',
            lineHeight: 0.9,
            fontVariantNumeric: 'tabular-nums',
            color: !showScore || h.t.score === null ? (showScore ? colorsV2.txtMuted : colorsV2.txt1) : scoreRampColor(h.t.score),
          }}
        >
          {showScore ? (
            <Steady widest={WIDEST.score}>{h.t.score ?? EM_DASH}</Steady>
          ) : (
            <Steady widest={WIDEST.temp}>{tempText(h.r?.tempF)}</Steady>
          )}
        </b>
        <div style={{ minWidth: 0 }}>
          <b style={{ display: 'block', ...typeV2.heroName, fontSize: '26px', lineHeight: '28px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {showScore ? hourWord(h.t).label : h.r?.lowF == null || h.r.highF == null ? EM_DASH : `likely ${h.r.lowF}–${h.r.highF}°`}
          </b>
          <p style={{ ...typeV2.lead, fontSize: '14px', color: colorsV2.txt2, margin: '5px 0 0', minHeight: '20px' }}>{dayLine ?? ''}</p>
        </div>
      </div>
      <p style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 12px', margin: '14px 0 0', ...typeV2.lead, fontSize: '14px', color: colorsV2.txtMuted }}>
        {facts.map((f) => (
          <span key={f.label}>
            {f.label}
            <b style={{ ...fig, fontSize: f.lead === true ? '30px' : '17px', lineHeight: f.lead === true ? '32px' : undefined, color: f.color ?? colorsV2.txt1, marginLeft: '5px' }}>
              <Steady widest={f.widest}>{f.value}</Steady>
            </b>
          </span>
        ))}
      </p>
    </section>
  )
}

/** Today's score bar: a cell per hour in its score's colour, runs of hours that read alike set apart. */
function ScoreCells({ hours }: { hours: readonly Hour[] }) {
  const n = hours.length
  const runs = windowRuns(hours.map((h) => h.t))
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, height: '28px' }}>
      {hours.map(({ t }, i) => {
        const run = runs.find((r) => t.hour >= r.from && t.hour <= r.to)
        const s = run?.from === t.hour ? 5 : 0
        const e = run?.to === t.hour ? 5 : 0
        return (
          <span
            key={t.hour}
            data-hour-cell={t.score ?? ''}
            style={{ position: 'relative', background: cellFill(t), borderRadius: `${s}px ${e}px ${e}px ${s}px`, marginRight: e > 0 && i < n - 1 ? '3px' : 0 }}
          >
            {/* A faint hour tick between hours of one run, so the bar reads as hours. */}
            {e === 0 && i < n - 1 ? (
              <i aria-hidden="true" style={{ position: 'absolute', right: 0, top: '18%', bottom: '18%', width: '1px', background: colorsV2.bg, opacity: 0.5, display: 'block' }} />
            ) : null}
          </span>
        )
      })}
    </div>
  )
}

type LaneFill = { v: number; color: string; cap?: number } | 'empty' | 'gap'

/**
 * Top of the Sun lane's printed scale, W/m² on flat ground (owner, 2026-12-10:
 * strength, not minutes, sized so winter sun reads). Stronger sun fills the cell;
 * the tile prints the figure and its word.
 */
const SUN_TOP_WM2 = 500

/**
 * A lane of guide-line bars on the bar's columns (owner, 2026-12-10, picked
 * from ten bar styles: Apple Weather's hourly bars). A narrow rounded bar per
 * hour on a baseline, two faint guides at a third and two thirds of the
 * printed scale, and a soft column behind the hour read. `gap` is an
 * unanswered hour, dashed, never an empty bar; `empty` is a reading of
 * nothing (no chance, no sun, night), drawn as no bar over the baseline.
 * Each hour's figure sits over its bar, the hour read in bold (owner,
 * 2026-12-12, option C: bars with no values could not be read), so the lane
 * needs no axis; its header still names the unit and scale.
 */
function Lane({
  label,
  scale,
  hours,
  picked,
  fill,
  figure,
  under,
}: {
  label: string
  scale: string
  hours: readonly Hour[]
  picked: number
  fill: (h: Hour) => LaneFill
  /** The hour's own figure, printed over its bar (owner, 2026-12-12: the lanes had no values); null prints nothing. */
  figure: (h: Hour) => string | null
  /** A second figure printed under the baseline in a row the lane always reserves (owner, 2026-12-12: rain needs its amount on Hourly). */
  under?: (h: Hour) => string | null
}) {
  return (
    <div style={{ marginTop: '24px' }}>
      <p style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px', margin: '0 0 9px' }}>
        <span style={{ ...typeV2.statLabel, fontWeight: 600, color: colorsV2.txt2 }}>{label}</span>
        <span style={{ ...typeV2.keyRow, fontSize: '12.5px', color: colorsV2.txtMuted, textAlign: 'right' }}>{scale}</span>
      </p>
      <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))`, columnGap: '2px', height: '30px', marginTop: '14px' }}>
        {/* Guides first, so the bars paint over them. */}
        {[1 / 3, 2 / 3].map((at) => (
          <i
            key={at}
            aria-hidden="true"
            style={{ position: 'absolute', left: 0, right: 0, bottom: `${(at * 100).toFixed(2)}%`, height: 0, borderTop: `1px dashed ${colorsV2.line}`, display: 'block', pointerEvents: 'none' }}
          />
        ))}
        <i aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '1px', background: colorsV2.line, display: 'block', pointerEvents: 'none' }} />
        {hours.map((h) => {
          const f = fill(h)
          const on = h.t.hour === picked
          return (
            <span
              key={h.t.hour}
              {...(f === 'gap' ? { 'data-gap': '' } : {})}
              style={{
                position: 'relative',
                borderRadius: '3px',
                boxSizing: 'border-box',
                background: on ? `color-mix(in srgb, ${colorsV2.txt1} 7%, transparent)` : 'transparent',
                border: f === 'gap' ? `1px dashed ${colorsV2.txtTab}` : 'none',
              }}
            >
              {typeof f === 'string' || f.v <= 0 ? null : (
                <i
                  style={{
                    position: 'absolute',
                    left: '22%',
                    right: '22%',
                    bottom: 0,
                    height: `${Math.max(8, Math.min(1, f.v) * 100)}%`,
                    borderRadius: '3px 3px 1px 1px',
                    background: f.color,
                    opacity: on ? 1 : 0.85,
                    display: 'block',
                  }}
                />
              )}
              {figure(h) === null ? null : (
                <span
                  data-lane-figure=""
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    left: '-4px',
                    right: '-4px',
                    bottom: `calc(${typeof f === 'string' ? 0 : Math.max(f.v <= 0 ? 0 : Math.max(8, Math.min(1, f.v) * 100), f.cap === undefined ? 0 : Math.min(1, f.cap) * 100)}% + ${typeof f !== 'string' && f.cap !== undefined ? 4 : 2}px)`,
                    textAlign: 'center',
                    fontSize: '12px',
                    lineHeight: 1,
                    fontWeight: on ? 700 : 500,
                    color: on ? colorsV2.txt1 : colorsV2.txt2,
                    fontVariantNumeric: 'tabular-nums',
                    pointerEvents: 'none',
                  }}
                >
                  {figure(h)}
                </span>
              )}
              {typeof f === 'string' || f.cap === undefined ? null : (
                <i style={{ position: 'absolute', left: 0, right: 0, bottom: `${Math.min(1, f.cap) * 100}%`, height: '2px', marginBottom: '-1px', background: colorsV2.gust, display: 'block' }} />
              )}
            </span>
          )
        })}
      </div>
      {under === undefined ? null : (
        <div aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))`, columnGap: '2px', height: '14px', marginTop: '3px' }}>
          {hours.map((h) => {
            const on = h.t.hour === picked
            return (
              <span
                key={h.t.hour}
                data-lane-under=""
                style={{ textAlign: 'center', margin: '0 -4px', fontSize: '12px', lineHeight: '14px', fontWeight: on ? 700 : 500, color: on ? colorsV2.rain : colorsV2.rainLine, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}
              >
                {under(h)}
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * A small hour slider under the hour's tiles (owner, 2026-12-10: slide there
 * rather than reach back up to the bars). The same hour as the bar above, on
 * a thin neutral line with a small dot (owner, 2026-12-10: "more minimal"). Pointer only: the bar above is the
 * one keyboard and screen-reader slider, so the page has one control per job.
 */
function HourScrubber({ hours, picked, onPick }: { hours: readonly Hour[]; picked: number; onPick: (hour: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const n = hours.length
  const first = hours[0]!.t.hour
  const at = (x: number): void => {
    const box = ref.current?.getBoundingClientRect()
    if (box === undefined || box.width <= 0) return
    const i = Math.min(n - 1, Math.max(0, Math.floor(((x - box.left) / box.width) * n)))
    onPick(hours[i]!.t.hour)
  }
  return (
    <div data-hour-scrubber="" aria-hidden="true" style={{ marginTop: '18px' }}>
      <div
        ref={ref}
        onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
          dragging.current = true
          e.currentTarget.setPointerCapture?.(e.pointerId)
          at(e.clientX)
        }}
        onPointerMove={(e) => {
          if (dragging.current) at(e.clientX)
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        style={{ position: 'relative', height: '32px', touchAction: 'pan-y', cursor: 'pointer', userSelect: 'none' }}
      >
        <div style={{ position: 'absolute', left: 0, right: 0, top: '15px', height: '2px', borderRadius: '1px', background: colorsV2.raised }} />
        <i
          style={{
            position: 'absolute',
            top: '10px',
            left: `${(((picked - first + 0.5) / n) * 100).toFixed(2)}%`,
            width: '12px',
            height: '12px',
            marginLeft: '-6px',
            borderRadius: '50%',
            background: colorsV2.txt1,
            display: 'block',
            pointerEvents: 'none',
          }}
        />
      </div>
      <StripScale span={{ from: first, to: hours[n - 1]!.t.hour }} style={{ marginTop: '2px' }} />
    </div>
  )
}

/** The bar and the lanes, one slider: slide anywhere on it to read an hour. */
function HourByHour({
  hours,
  picked,
  nowHour,
  onPick,
  showScore,
  scale,
  rangeF,
}: {
  hours: readonly Hour[]
  picked: number
  nowHour: number | null
  onPick: (hour: number) => void
  showScore: boolean
  scale: ReturnType<typeof hourRows>['scale']
  rangeF: RangeF
}) {
  const ref = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const n = hours.length
  const first = hours[0]!.t.hour
  const last = hours[n - 1]!.t.hour
  const at = (x: number): void => {
    const box = ref.current?.getBoundingClientRect()
    if (box === undefined || box.width <= 0) return
    const i = Math.min(n - 1, Math.max(0, Math.floor(((x - box.left) / box.width) * n)))
    onPick(hours[i]!.t.hour)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowUp'
        ? Math.min(last, picked + 1)
        : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
          ? Math.max(first, picked - 1)
          : e.key === 'Home'
            ? first
            : e.key === 'End'
              ? last
              : null
    if (next === null) return
    e.preventDefault()
    onPick(next)
  }
  const centre = (hour: number): string => `${(((hour - first + 0.5) / n) * 100).toFixed(2)}%`

  // Air on the day's own spread, so a 36–45° day has a shape; the reader's range lights its hours.
  const range = rangeF ?? TEMP_RANGE_DEFAULT_F
  const temps = hours.flatMap((h) => (h.r?.tempF == null ? [] : [h.r.tempF]))
  const lo = temps.length === 0 ? null : Math.min(...temps)
  const hi = temps.length === 0 ? null : Math.max(...temps)
  const airLo = lo === null ? 0 : lo - 5
  const airHi = hi === null ? 1 : hi + 2
  const anyInRange = temps.some((t) => t >= range.low && t <= range.high)
  const pickedHour = hours.find((h) => h.t.hour === picked)!

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Hour"
      aria-valuemin={first}
      aria-valuemax={last}
      aria-valuenow={picked}
      aria-valuetext={[clock12(picked, 'upper'), showScore ? (pickedHour.t.score === null ? 'no score' : `score ${pickedHour.t.score}`) : null].filter((s) => s !== null).join(', ')}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        dragging.current = true
        e.currentTarget.setPointerCapture?.(e.pointerId)
        at(e.clientX)
      }}
      onPointerMove={(e) => {
        if (dragging.current) at(e.clientX)
      }}
      onPointerUp={() => (dragging.current = false)}
      onPointerCancel={() => (dragging.current = false)}
      onKeyDown={onKeyDown}
      style={{ position: 'relative', touchAction: 'pan-y', cursor: 'pointer', userSelect: 'none', outlineOffset: '6px' }}
    >
      <div ref={ref} style={{ position: 'relative' }}>
      {showScore ? <ScoreCells hours={hours} /> : null}
      {nowHour !== null && nowHour !== picked && showScore ? (
        <i aria-hidden="true" style={{ position: 'absolute', top: '-9px', left: centre(nowHour), width: '5px', height: '5px', marginLeft: '-2.5px', borderRadius: '50%', background: colorsV2.txt1 }} />
      ) : null}
      {showScore ? (
        <i
          aria-hidden="true"
          style={{ position: 'absolute', top: '-6px', height: '40px', left: centre(picked), width: '3px', marginLeft: '-1.5px', borderRadius: '2px', background: colorsV2.txt1, boxShadow: `0 0 0 2px ${colorsV2.bg}`, pointerEvents: 'none' }}
        />
      ) : null}
      <StripScale span={{ from: first, to: last }} style={{ marginTop: '10px' }} />
      <Lane
        label="Air"
        figure={(h) => (h.r?.tempF == null ? null : `${Math.round(h.r.tempF)}°`)}
        scale={lo === null || hi === null ? `°F ${EM_DASH}` : `${lo}–${hi}°${anyInRange ? ` · light is your ${range.low}–${range.high}°` : ` · under or over your ${range.low}–${range.high}°`}`}
        hours={hours}
        picked={picked}
        fill={(h) => {
          const t = h.r?.tempF
          if (t == null) return 'gap'
          const inRange = t >= range.low && t <= range.high
          return { v: (t - airLo) / (airHi - airLo), color: inRange ? colorsV2.airNeutral : colorsV2.txtTab }
        }}
      />
      <Lane
        label={spanPrecipLabel(hours.map((x) => x.t))}
        scale="% chance over the bar · inches under it"
        figure={(h) => (h.r?.chancePct == null || h.r.chancePct <= 0 ? null : `${Math.round(h.r.chancePct)}`)}
        hours={hours}
        picked={picked}
        under={(h) => (h.r?.rainIn == null || h.r.rainIn <= 0 ? null : rowInches(h.r.rainIn))}
        fill={(h) => (h.r?.chancePct == null ? 'gap' : { v: h.r.chancePct / 100, color: h.t.rain ? colorsV2.rain : colorsV2.rainLine })}
      />
      <Lane
        label="Wind"
        scale={`0–${scale.windTopMph} mph · line is the gust`}
        figure={(h) => (h.r?.windMph == null ? null : `${Math.round(h.r.windMph)}`)}
        hours={hours}
        picked={picked}
        fill={(h) =>
          h.r?.windMph == null
            ? 'gap'
            : { v: h.r.windMph / scale.windTopMph, color: colorsV2.wind, ...(h.r.gustMph === null ? {} : { cap: h.r.gustMph / scale.windTopMph }) }
        }
      />
      <Lane
        label="Sun"
        scale={`sunlight on flat ground, 0–${SUN_TOP_WM2} W/m²`}
        figure={(h) => (h.r?.sunWm2 == null || h.r.sunWm2 <= 0 || sunLevel(h.t) === 'dark' ? null : `${Math.round(h.r.sunWm2)}`)}
        hours={hours}
        picked={picked}
        fill={(h) => {
          // After dark the track stays, empty: no sun is a reading, and a lane that stops reads broken (owner, 2026-12-10).
          if (sunLevel(h.t) === 'dark') return 'empty'
          if (h.r?.sunWm2 == null) return 'gap'
          if (h.r.sunWm2 <= 0) return 'empty'
          return { v: Math.min(1, h.r.sunWm2 / SUN_TOP_WM2), color: colorsV2.sun }
        }}
      />
      </div>
    </div>
  )
}

/** A Before-you-go tile for the hour read: label, one figure, a gauge on a fixed scale, one line. */
function Tile({ label, value, color, gauge, ticks = [], note }: { label: string; value: string; color?: string; gauge: { a: number; b: number; color: string }[]; ticks?: number[]; note: string | null }) {
  const pct = (x: number): string => `${(Math.min(1, Math.max(0, x)) * 100).toFixed(1)}%`
  return (
    <div style={{ background: colorsV2.surface, borderRadius: '12px', padding: '10px 11px 10px', minWidth: 0 }}>
      <span style={{ ...typeV2.statLabel, color: colorsV2.txtMuted }}>{label}</span>
      <b style={{ display: 'block', ...typeV2.statFigure, fontSize: '21px', lineHeight: '24px', marginTop: '2px', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: color ?? colorsV2.txt1 }}>{value}</b>
      <span aria-hidden="true" style={{ position: 'relative', display: 'block', height: '4px', borderRadius: '2px', background: colorsV2.raised, margin: '7px 0 6px' }}>
        {gauge.map((g, i) => (
          <i key={i} style={{ position: 'absolute', top: 0, bottom: 0, left: pct(g.a), width: `max(1.5%, ${pct(g.b - g.a)})`, borderRadius: '2px', background: g.color, display: 'block' }} />
        ))}
        {ticks.map((t, i) => (
          <s key={`t${i}`} style={{ position: 'absolute', top: '-3px', left: pct(t), width: '2px', height: '10px', marginLeft: '-1px', borderRadius: '1px', background: colorsV2.txtTab }} />
        ))}
      </span>
      {/* Two lines held, so a longer note never moves the tiles under it. */}
      <small style={{ display: 'block', ...typeV2.whyText, color: colorsV2.txt2, fontSize: '12.5px', lineHeight: '16px', minHeight: '32px', whiteSpace: 'pre-line' }}>{note ?? ''}</small>
    </div>
  )
}

/** Rock's line: why the hour is held back, or that it is a good one. */
function rockNote(t: TodayHour): string | null {
  if (t.score === null) return null
  const word = hourWord(t).label
  return word === 'Good' ? 'A good hour' : `Held back: ${word.toLowerCase()}`
}

function HourTiles({ h, hours, scale, rangeF, showScore }: { h: Hour; hours: readonly Hour[]; scale: ReturnType<typeof hourRows>['scale']; rangeF: RangeF; showScore: boolean }) {
  const r = h.r
  const range = rangeF ?? TEMP_RANGE_DEFAULT_F
  const lo = range.low - 20
  const hi = range.high + 20
  const sc = (f: number): number => (f - lo) / (hi - lo)
  const sun = sunLevel(h.t)
  const n = hours.length
  const first = hours[0]?.t.hour ?? 0
  const col = (hour: number): number => (hour - first) / n
  // The rock across the hours drawn, as Today's Rock tile draws it; the tick is the hour read.
  const rockFills: { a: number; b: number; color: string }[] = []
  for (const x of hours) {
    const l = x.t.reading?.rock?.level
    if (l == null) continue
    const color = l === 'dry' ? colorsV2.txtMuted : l === 'drying' ? colorsV2.rainLine : colorsV2.rainMark
    const last = rockFills[rockFills.length - 1]
    if (last !== undefined && last.color === color && last.b === col(x.t.hour)) last.b = col(x.t.hour + 1)
    else rockFills.push({ a: col(x.t.hour), b: col(x.t.hour + 1), color })
  }
  const dir = compass(r?.windFromDeg ?? null)
  return (
    <div data-hour-tiles="" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px', marginTop: '4px' }}>
      {showScore ? (
        <Tile label="Rock" value={rockWords(h.t.reading, 'short') ?? EM_DASH} gauge={rockFills} ticks={[col(h.t.hour + 0.5)]} note={rockNote(h.t)} />
      ) : (
        <Tile label="Cloud" value={pctText(r?.cloudPct)} gauge={r?.cloudPct == null ? [] : [{ a: 0, b: r.cloudPct / 100, color: colorsV2.txtMuted }]} note="of the sky" />
      )}
      <Tile
        label="Air"
        value={tempText(r?.tempF)}
        gauge={r?.lowF == null || r.highF == null ? [] : [{ a: sc(r.lowF), b: sc(r.highF), color: colorsV2.airNeutral }]}
        ticks={[sc(range.low), sc(range.high)]}
        note={r?.lowF == null || r.highF == null ? null : `likely ${r.lowF}–${r.highF}°\nyours ${range.low}–${range.high}°`}
      />
      <Tile
        label="Humidity"
        value={pctText(r?.humidityPct)}
        gauge={r?.humidityPct == null ? [] : [{ a: 0, b: r.humidityPct / 100, color: chartColorsV2.humidity }]}
        note={`dew point ${tempText(r?.dewF)}`}
      />
      <Tile
        label="Wind"
        value={r?.windMph == null ? EM_DASH : `${r.windMph} mph`}
        gauge={
          r?.windMph == null
            ? []
            : [
                ...(r.gustMph === null ? [] : [{ a: 0, b: r.gustMph / scale.windTopMph, color: colorsV2.txtTab }]),
                { a: 0, b: r.windMph / scale.windTopMph, color: colorsV2.wind },
              ]
        }
        note={[dir === null ? null : `from ${dir}`, `gusts ${r?.gustMph ?? EM_DASH}`].filter((s) => s !== null).join(' · ')}
      />
      <Tile
        label={spanPrecipLabel(hours.map((x) => x.t))}
        value={pctText(r?.chancePct)}
        color={colorsV2.rain}
        gauge={r?.chancePct == null ? [] : [{ a: 0, b: r.chancePct / 100, color: colorsV2.rain }]}
        note={r?.rainIn == null ? `${EM_DASH} in` : `${rowInches(r.rainIn)} in in the hour`}
      />
      <Tile
        label="Sun"
        value={sun === 'dark' ? 'Dark' : r?.sunMin == null ? EM_DASH : `${r.sunMin} min`}
        {...(sun === 'dark' || r?.sunMin == null ? {} : { color: colorsV2.sun })}
        gauge={sun === 'dark' || r?.sunMin == null ? [] : [{ a: 0, b: r.sunMin / 60, color: colorsV2.sun }]}
        note={sun === 'dark' ? darkWord(hours, h.t.hour) : `${sunStrength(r?.sunWm2 ?? null) ?? EM_DASH} sun, ${r?.sunWm2 == null ? EM_DASH : r.sunWm2} W/m²`}
      />
    </div>
  )
}

/**
 * Which side of the daylight a dark hour is on, from the day's own hours: 5 AM
 * is not "after sunset". Neutral when no hour drawn has the sun up to place it by.
 */
export function darkWord(hours: readonly Hour[], hour: number): string {
  const lit = hours.filter((h) => h.t.sun?.daylight === true).map((h) => h.t.hour)
  if (lit.some((l) => l < hour)) return 'after sunset'
  if (lit.some((l) => l > hour)) return 'before sunrise'
  return 'the sun is down'
}

export function HourlyDay({ series, selectedDate, onSelectDate, readMs, onRead, showScore, climbHours, rangeF }: HourlyDayProps) {
  const now = useNow()
  const offset = placeClockOf(series)
  const { rows, scale, good, noGood } = hourRows(series, selectedDate, { showScore }, (w) => windowValue(w, offset))
  const byMs = new Map(rows.map((r) => [r.ms, r]))
  const hours: Hour[] = todayHours(series, selectedDate, stripHours(climbHours)).map((t) => ({ t, r: byMs.get(t.startMs) ?? null }))
  const chips = dayChips(series.days)
  const chip = chips.find((c) => c.local_date === selectedDate)
  const isToday = chips[0]?.local_date === selectedDate
  const nowCol = isToday ? hours.find((h) => h.t.startMs <= now && now < h.t.startMs + HOUR_MS) : undefined
  const nowHour = nowCol?.t.hour ?? null
  const picked = defaultHour(hours, readMs, isToday ? now : null, good?.from ?? null)
  const dayLabel = chip === undefined ? EM_DASH : isToday ? 'Today' : chip.name
  // Only a day the readings scored and found no window may say so (defect class 2).
  const dayLine = !showScore ? null : good !== null ? `Good ${good.label}.` : noGood ? `No good hours ${isToday ? 'today' : `on ${dayLabel}`}.` : null

  const pick = (hour: number): void => {
    const h = hours.find((x) => x.t.hour === hour)
    if (h !== undefined && Number.isFinite(h.t.startMs)) onRead(h.t.startMs)
  }

  const dayFrom = rows[0]?.validAt
  const dayTo = rows[rows.length - 1]?.validAt
  // Said only while it is so: the score's model can be missing where another one answered.
  const scoreModel = showScore && series.model !== null && series.readings?.model === series.model
  const model = series.model === null || dayFrom === undefined || dayTo === undefined ? null : seamlessModelName(series.model, series.hrrr_through, dayFrom, dayTo)
  const sunModel =
    series.sky?.model == null || !rows.some((r) => r.sunMin !== null) || dayFrom === undefined || dayTo === undefined
      ? null
      : seamlessModelName(series.sky.model, series.hrrr_through, dayFrom, dayTo)

  return (
    <div>
      <div
        style={{
          position: 'sticky',
          top: 'var(--slim-header-h, 0px)',
          zIndex: 4,
          background: colorsV2.bg,
          margin: `0 -${spacing.sectionGap}px`,
          padding: `${spacing.tight}px ${spacing.sectionGap}px 0`,
          borderBottom: `1px solid ${colorsV2.line}`,
        }}
      >
        <DayStrip series={series} selectedDate={selectedDate} onSelectDate={onSelectDate} />
      </div>
      {picked === undefined || rows.length === 0 ? (
        <p style={{ ...typeV2.daySub, margin: '16px 0' }}>No hour-by-hour forecast for this day.</p>
      ) : (
        <>
          <Hero h={picked} dayLabel={dayLabel} dayLine={dayLine} isNow={picked.t.hour === nowHour} showScore={showScore} precipLabel={spanPrecipLabel(hours.map((x) => x.t))} snowBesideDry={hours.some((x) => rockWords(x.t.reading, 'short') === 'Dry, snow')} />
          <section style={{ padding: '36px 2px 0' }}>
            <Sect title="Hour by hour" aside="Slide to read an hour" />
            <HourByHour hours={hours} picked={picked.t.hour} nowHour={nowHour} onPick={pick} showScore={showScore} scale={scale} rangeF={rangeF} />
          </section>
          <section style={{ padding: '36px 2px 0' }}>
            <Sect title={`At ${clock12(picked.t.hour, 'upper')}`} aside={null} />
            <HourTiles h={picked} hours={hours} scale={scale} rangeF={rangeF} showScore={showScore} />
            <HourScrubber hours={hours} picked={picked.t.hour} onPick={pick} />
          </section>
        </>
      )}
      <AboutNote label="About these hours">
        An hour is the one that starts at its time.
        {model === null ? '' : ` Temperature, humidity, dew point, wind and gusts are ${model}’s${scoreModel ? ', the model the score uses' : ''}.`} The likely range under Air is where most of many forecast
        runs land, so the temperature can sit outside it. Rain is those runs’ mean, and the chance is the share of them wet in the hour.
        {sunModel === null ? '' : ` Sun is ${sunModel}’s sunlight on flat ground: the lane is its strength, the tile its minutes of bright sun.`}
      </AboutNote>
    </div>
  )
}

/**
 * The days as words over their dates, an underline sliding to the open one.
 * **Pressed buttons, not a second tablist**: the dock's tabs are the screen's
 * tablist, and this picks which day that tab shows. A day the ensemble never
 * reached keeps its place, disabled, so counting from Today lands on the right one.
 */
export function DayStrip({ series, selectedDate, onSelectDate }: { series: HourlySeries; selectedDate: string; onSelectDate: (d: string) => void }) {
  const rowRef = useRef<HTMLDivElement>(null)
  const rect = useSelectedRect(rowRef, '[aria-pressed="true"]', selectedDate)
  const chips = dayChips(series.days)
  if (chips.length === 0) return null
  return (
    <div ref={rowRef} role="group" aria-label="Day" style={{ display: 'grid', gridTemplateColumns: `repeat(${chips.length}, minmax(0,1fr))`, position: 'relative' }}>
      <SelectionIndicator rect={rect} style={{ bottom: 2, height: 2, background: `linear-gradient(${colorsV2.brand}, ${colorsV2.brand}) center / 56% 100% no-repeat` }} />
      {chips.map((c) => {
        const on = c.local_date === selectedDate
        return (
          <button
            key={c.local_date}
            type="button"
            aria-pressed={on}
            aria-label={`${c.name}, ${c.date}`}
            disabled={!c.drawable}
            onClick={() => onSelectDate(c.local_date)}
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
              ...(c.drawable ? {} : { opacity: 0.35, cursor: 'default' }),
            }}
          >
            <span style={{ ...typeV2.hourPick, color: on ? colorsV2.txt1 : colorsV2.txtTab }}>{c.label}</span>
            <span style={{ ...typeV2.daySmall, fontWeight: 600 }}>{c.date.replace(/^(\w{3})\w*/, '$1')}</span>
            {on && rect === null ? <span style={{ position: 'absolute', left: '22%', right: '22%', bottom: 2, height: 2, borderRadius: 1, background: colorsV2.brand }} /> : null}
          </button>
        )
      })}
    </div>
  )
}


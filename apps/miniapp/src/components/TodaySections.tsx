import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { colorsV2 } from '@weatherteam6/design/tokens'
import {
  EM_DASH,
  SKY_DAY_LABEL,
  TEMP_RANGE_DEFAULT_F,
  cToF,
  clock12,
  formatHumidity,
  kmhToMph,
  rockWords,
  type RangeF,
} from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton } from '../theme/styles.js'
import { scoreRampColor } from './charts/chartStyle.js'
import { StripScale } from './charts/StripKey.js'
import { Steady, WIDEST } from './Steady.js'
import {
  dayParts,
  dryFrom,
  hourWord,
  spanText,
  sunHoursText,
  spanPrecipLabel,
  sunLevel,
  tick,
  windowRuns,
  type SunLevel,
  type TodayHour,
  type WindowRun,
} from '../lib/todayView.js'

/**
 * The Today tab's day sections (WT6 UI Fix mockup, version K): Your window
 * today with the sun under it, Best part of the day, and Before you go. Pure
 * drawing over `todayView.ts`, which decides every word.
 */

const mph = (kmh: number): number => Math.round(kmhToMph(kmh))

/** An hour's fill: a scored hour its own score's colour, rain the rain mark, an unread hour the empty track. */
function hourFill(h: TodayHour): string {
  if (h.score !== null) return scoreRampColor(h.score)
  return h.rain ? colorsV2.rainMark : colorsV2.raised
}

function runInk(run: WindowRun): string {
  if (run.tone === 'rain') return colorsV2.rain
  if (run.tone === 'gap' || run.worst === null) return colorsV2.txtMuted
  return scoreRampColor(run.worst)
}

const SUN_FILL: Record<SunLevel, string | null> = {
  sun: colorsV2.sun,
  some: colorsV2.sunSome,
  little: colorsV2.sunLittle,
  rain: colorsV2.rainMark,
  dark: null,
  gap: null,
}

/** Neighbouring hours with the same sun, as one segment. */
function sunSegments(hours: readonly TodayHour[]): { level: SunLevel; n: number }[] {
  const out: { level: SunLevel; n: number }[] = []
  for (const h of hours) {
    const level = sunLevel(h)
    const last = out[out.length - 1]
    if (last !== undefined && last.level === level) last.n++
    else out.push({ level, n: 1 })
  }
  return out
}

/**
 * The day hour by hour: each hour's cell in its own score's colour (so the hour
 * the hero reads matches it), runs of hours that read alike set apart by a gap,
 * the sun on flat ground as a thin lane under it, the hour scale, and each
 * run's word and span. Slide along the bar, or use the arrow keys, to read any
 * hour's score; it starts on the hour covering now.
 *
 * Every column is one hour, so a run's width is its length and the scale lines
 * up with the bar. A run's label shows only where it fits its hours at the
 * narrowest phone, so no label can run into the next.
 */
const NARROWEST_PX = 320

function labelFits(run: WindowRun, n: number): boolean {
  const need = Math.max(run.label.length * 7.5, spanText(run.from, run.to).length * 6.5) + 8
  return need <= ((run.to - run.from + 1) * NARROWEST_PX) / n
}

export function WindowCard({
  hours,
  nowHour,
  sunMin,
  summary,
}: {
  hours: readonly TodayHour[]
  /** The column covering now, today only; null on any other day or outside the strip. */
  nowHour: number | null
  /** The day's minutes of bright sun, `SkyDay.sun_min`; null is no answer. */
  sunMin: number | null
  summary: keyof typeof SKY_DAY_LABEL | null
}) {
  const [chosen, setChosen] = useState<number | null>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const n = hours.length
  if (n === 0) return null
  const first = hours[0]!.hour
  const last = hours[n - 1]!.hour
  const runs = windowRuns(hours)
  const columns = `repeat(${n}, minmax(0, 1fr))`
  const runCol = (r: WindowRun): string => `${r.from - first + 1} / span ${r.to - r.from + 1}`
  const sunText = sunHoursText(sunMin)
  const anySun = hours.some((h) => h.sun !== null)

  // Until the reader slides, the bar reads the hour covering now.
  const pickedHour = chosen !== null && chosen >= first && chosen <= last ? chosen : nowHour
  const picked = pickedHour === null ? null : (hours.find((h) => h.hour === pickedHour) ?? null)
  const pickedWord = picked === null ? null : hourWord(picked).label
  const pickedText =
    picked === null
      ? null
      : [clock12(picked.hour, 'upper'), picked.score === null ? `no score` : `score ${picked.score}`, pickedWord].join(', ')

  const pickAt = (clientX: number): void => {
    const el = barRef.current
    if (el === null) return
    const box = el.getBoundingClientRect()
    if (box.width <= 0) return
    const i = Math.min(n - 1, Math.max(0, Math.floor(((clientX - box.left) / box.width) * n)))
    setChosen(hours[i]!.hour)
  }
  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    dragging.current = true
    e.currentTarget.setPointerCapture?.(e.pointerId)
    pickAt(e.clientX)
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (dragging.current) pickAt(e.clientX)
  }
  const stop = (): void => {
    dragging.current = false
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const at = pickedHour ?? first - 1
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowUp'
        ? Math.min(last, at + 1)
        : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
          ? Math.max(first, at - 1)
          : e.key === 'Home'
            ? first
            : e.key === 'End'
              ? last
              : null
    if (next === null) return
    e.preventDefault()
    setChosen(next)
  }

  const centre = (hour: number): string => `${(((hour - first + 0.5) / n) * 100).toFixed(2)}%`

  return (
    <div>
      {/* The read hour: its time, its own score and its word. The time and the
          score hold their widest width, so the word does not hop as you slide. */}
      <p
        aria-live="polite"
        style={{ display: 'flex', alignItems: 'baseline', gap: '8px', minHeight: '26px', margin: '0 0 6px', ...typeV2.keyRow, fontSize: '13px', color: colorsV2.txt2 }}
      >
        {picked === null ? (
          <span style={{ color: colorsV2.txtMuted }}>Slide along the bar for each hour’s score</span>
        ) : (
          <>
            <b data-window-hour="" style={{ ...typeV2.whyFigure, fontSize: '15px', color: colorsV2.txt1 }}>
              <Steady widest={WIDEST.hour}>{clock12(picked.hour, 'upper')}</Steady>
            </b>
            <b
              data-window-score=""
              style={{
                ...typeV2.whyFigure,
                fontSize: '22px',
                fontVariantNumeric: 'tabular-nums',
                color: picked.score === null ? colorsV2.txtMuted : scoreRampColor(picked.score),
              }}
            >
              <Steady widest={WIDEST.score} align="end">
                {picked.score ?? EM_DASH}
              </Steady>
            </b>
            <span>{[pickedWord, picked.hour === nowHour ? 'now' : null].filter((s) => s !== null).join(' · ')}</span>
          </>
        )}
      </p>
      <div
        ref={barRef}
        role="slider"
        tabIndex={0}
        aria-label="Score by hour"
        aria-valuemin={first}
        aria-valuemax={last}
        aria-valuenow={pickedHour ?? first}
        aria-valuetext={pickedText ?? 'No hour picked'}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stop}
        onPointerCancel={stop}
        onKeyDown={onKeyDown}
        style={{ position: 'relative', display: 'grid', gridTemplateColumns: columns, height: '28px', touchAction: 'pan-y', cursor: 'pointer', userSelect: 'none' }}
      >
        {hours.map((h, i) => {
          const run = runs.find((r) => h.hour >= r.from && h.hour <= r.to)
          const startsRun = run?.from === h.hour
          const endsRun = run?.to === h.hour
          return (
            <span
              key={h.hour}
              data-window-cell={h.score ?? ''}
              style={{
                position: 'relative',
                height: '28px',
                background: hourFill(h),
                borderTopLeftRadius: startsRun ? '5px' : 0,
                borderBottomLeftRadius: startsRun ? '5px' : 0,
                borderTopRightRadius: endsRun ? '5px' : 0,
                borderBottomRightRadius: endsRun ? '5px' : 0,
                marginRight: endsRun && i < n - 1 ? '3px' : 0,
              }}
            >
              {/* Hourly's bar (owner, 2026-12-10): a faint tick between hours of one run. */}
              {!endsRun && i < n - 1 ? (
                <i aria-hidden="true" style={{ position: 'absolute', right: 0, top: '18%', bottom: '18%', width: '1px', background: colorsV2.bg, opacity: 0.5, display: 'block' }} />
              ) : null}
            </span>
          )
        })}
        {nowHour !== null && nowHour !== pickedHour ? (
          <i
            aria-hidden="true"
            style={{ position: 'absolute', top: '-9px', left: centre(nowHour), width: '5px', height: '5px', marginLeft: '-2.5px', borderRadius: '50%', background: colorsV2.txt1 }}
          />
        ) : null}
        {pickedHour === null ? null : (
          <i
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: '-6px',
              bottom: '-6px',
              left: centre(pickedHour),
              width: '3px',
              marginLeft: '-1.5px',
              borderRadius: '2px',
              background: colorsV2.txt1,
              boxShadow: `0 0 0 2px ${colorsV2.bg}`,
              pointerEvents: 'none',
            }}
          />
        )}
      </div>
      {anySun ? (
        <div style={{ display: 'grid', gridTemplateColumns: columns, columnGap: 0, marginTop: '6px' }}>
          {runs.map((r, i) => (
            <span key={`sun-${r.from}`} style={{ gridColumn: runCol(r), display: 'flex', gap: '2px', height: '4px', marginRight: i < runs.length - 1 ? '3px' : 0 }}>
              {sunSegments(hours.filter((h) => h.hour >= r.from && h.hour <= r.to)).map((s, k) => {
                const fill = SUN_FILL[s.level]
                return (
                  <i
                    key={k}
                    style={{
                      flex: s.n,
                      height: '4px',
                      borderRadius: '2px',
                      display: 'block',
                      boxSizing: 'border-box',
                      // A gap in the sun is a dashed mark, never an empty bar (`readings.md`).
                      ...(s.level === 'gap'
                        ? { borderTop: `1.5px dashed ${colorsV2.txtTab}`, height: '2px', alignSelf: 'center' }
                        : { background: fill ?? 'transparent' }),
                    }}
                  />
                )
              })}
            </span>
          ))}
        </div>
      ) : null}
      <StripScale span={{ from: first, to: last }} style={{ marginTop: '6px' }} />
      <div
        role="img"
        aria-label={runs.map((r) => `${r.label} ${spanText(r.from, r.to)}`).join(', ')}
        style={{ display: 'grid', gridTemplateColumns: columns, marginTop: '6px' }}
      >
        {runs.map((r) =>
          !labelFits(r, n) ? null : (
            <span
              key={`lab-${r.from}`}
              style={{
                gridColumn: runCol(r),
                ...typeV2.keyRow,
                fontSize: '13px',
                color: colorsV2.txt2,
                whiteSpace: 'nowrap',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <b style={{ display: 'block', ...typeV2.whyFigure, fontSize: '14px', color: runInk(r) }}>{r.label}</b>
              {spanText(r.from, r.to)}
            </span>
          ),
        )}
      </div>
      {/* Always said: no answer reads `Sun —`, never a missing line (`readings.md`). */}
      <p style={{ ...typeV2.keyRow, fontSize: '13px', color: colorsV2.txt2, margin: '12px 0 0', display: 'flex', flexWrap: 'wrap', gap: '4px 10px' }}>
        <b style={{ ...typeV2.whyFigure, fontSize: '14px', color: sunText === null ? colorsV2.txtMuted : colorsV2.sun }}>
          {sunText === null ? `Sun ${EM_DASH}` : sunText}
        </b>
        <span>{['on flat ground', summary === null ? null : SKY_DAY_LABEL[summary]].filter((s) => s !== null).join(' · ')}</span>
      </p>
    </div>
  )
}

/** Four parts of the day, each its worst hour's score; the part covering now is lit. */
export function PartsRow({ hours, nowHour }: { hours: readonly TodayHour[]; nowHour: number | null }) {
  const parts = dayParts(hours)
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${parts.length}, minmax(0, 1fr))`, marginTop: '4px' }}>
      {parts.map((p, i) => {
        const now = nowHour !== null && nowHour >= p.from && nowHour <= p.to
        return (
          <div
            key={p.name}
            style={{ padding: i === 0 ? '8px 0' : '8px 0 8px 10px', borderLeft: i === 0 ? 'none' : `1px solid ${colorsV2.line}`, minWidth: 0 }}
          >
            <span style={{ display: 'block', ...typeV2.statLabel, fontWeight: 600, color: now ? colorsV2.txt1 : colorsV2.txt2 }}>{p.name}</span>
            <b
              style={{
                display: 'block',
                ...typeV2.statFigure,
                fontSize: '30px',
                lineHeight: '32px',
                marginTop: '2px',
                color: p.score === null ? colorsV2.txtMuted : scoreRampColor(p.score),
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {p.score ?? EM_DASH}
            </b>
            <small style={{ display: 'block', ...typeV2.keyRow, color: p.note.startsWith('rain') ? colorsV2.rain : colorsV2.txtMuted, marginTop: '2px' }}>
              {p.note}
              {now ? ' · now' : ''}
            </small>
          </div>
        )
      })}
    </div>
  )
}

/** A tile's gauge: a 4 px track, filled spans, and ticks. Positions are 0–1 on the tile's fixed scale. */
function Gauge({ fills, ticks = [] }: { fills: { a: number; b: number; color: string }[]; ticks?: { at: number; strong?: boolean }[] }) {
  const pct = (v: number): string => `${(Math.min(1, Math.max(0, v)) * 100).toFixed(1)}%`
  return (
    <span aria-hidden="true" style={{ position: 'relative', display: 'block', height: '4px', borderRadius: '2px', background: colorsV2.raised, margin: '9px 0 8px' }}>
      {fills.map((f, i) => (
        <i
          key={i}
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: pct(f.a),
            width: `max(1.5%, ${pct(f.b - f.a)})`,
            borderRadius: '2px',
            background: f.color,
            display: 'block',
          }}
        />
      ))}
      {ticks.map((t, i) => (
        <s
          key={`t${i}`}
          style={{
            position: 'absolute',
            top: '-3px',
            left: pct(t.at),
            width: '2px',
            height: '10px',
            marginLeft: '-1px',
            borderRadius: '1px',
            background: t.strong === true ? colorsV2.txt1 : colorsV2.txtTab,
          }}
        />
      ))}
    </span>
  )
}

function Tile({ label, value, valueColor, gauge, note }: { label: string; value: string; valueColor?: string; gauge: ReactNode; note: string | null }) {
  return (
    <div style={{ background: colorsV2.surface, borderRadius: '14px', padding: '12px 14px 13px', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <span style={{ ...typeV2.statLabel, color: colorsV2.txtMuted }}>{label}</span>
      <b style={{ ...typeV2.statFigure, fontSize: '26px', lineHeight: '29px', marginTop: '2px', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: valueColor ?? colorsV2.txt1 }}>
        {value}
      </b>
      {gauge}
      {note === null ? null : <small style={{ ...typeV2.whyText, color: colorsV2.txt2, lineHeight: '17px' }}>{note}</small>}
    </div>
  )
}

/** Gusts at or over this read as worth a word on the Wind tile. Display only: wind is not in the score. */
export const GUSTY_MPH = 25
const WIND_SCALE_MPH = 40

/**
 * Before you go, as four tiles: what it is, one figure, one gauge on a fixed
 * scale, one line. Rock and Rain draw the day's hours; Air its range against
 * the reader's; Wind its strongest gust.
 */
export function BeforeYouGo({
  hours,
  nowHour,
  pastEnd = false,
  rangeF,
  sinceRealRainText,
  nextRainText,
}: {
  hours: readonly TodayHour[]
  nowHour: number | null
  /** Now is after the last hour drawn: nothing here is "now", and every hour is behind. */
  pastEnd?: boolean
  rangeF: RangeF
  /** `14 h since real rain`, or null when it is not known. */
  sinceRealRainText: string | null
  /** Rain beyond today, from `nextLikelyRain`: `Next: Thu 60%`. Null when unknown. */
  nextRainText: string | null
}) {
  const n = hours.length
  const first = hours[0]?.hour ?? 0
  const at = (hour: number): number => (n === 0 ? 0 : (hour - first) / n)
  const nowTick = nowHour === null ? [] : [{ at: at(nowHour + 0.5), strong: true }]
  // Before the first hour, "from now" starts at it; after the last, every hour is behind.
  const fromHour = nowHour ?? (pastEnd ? (hours[n - 1]?.hour ?? first) + 1 : first)

  // Rock: the hour's word, the day's rock hour by hour.
  const nowReading = hours.find((h) => h.hour === fromHour)?.reading ?? null
  const word = rockWords(nowReading, 'short')
  // Neighbouring hours of one state are one fill: per-hour pieces read as a dashed gap mark.
  const rockFills: { a: number; b: number; color: string }[] = []
  for (const h of hours) {
    const l = h.reading?.rock?.level
    if (l == null) continue
    const color = l === 'dry' ? colorsV2.txtMuted : l === 'drying' ? colorsV2.rainLine : colorsV2.rainMark
    const last = rockFills[rockFills.length - 1]
    if (last !== undefined && last.color === color && last.b === at(h.hour)) last.b = at(h.hour + 1)
    else rockFills.push({ a: at(h.hour), b: at(h.hour + 1), color })
  }
  const dry = dryFrom(hours, fromHour)
  const rockNote =
    nowReading?.rock?.level === 'dry'
      ? sinceRealRainText
      : word === null
        ? null
        : dry === null
          ? hours.some((h) => h.hour >= fromHour && h.reading?.rock == null)
            ? null
            : `Not dry by ${tick(hours[n - 1]?.hour ?? fromHour)}`
          : `Dry ≈ ${tick(dry)}`

  // Air: the day's low and high over the hours drawn, against the reader's range.
  const range = rangeF ?? TEMP_RANGE_DEFAULT_F
  const temps = hours.flatMap((h) => (h.sample?.temp_c == null ? [] : [{ hour: h.hour, f: cToF(h.sample.temp_c) }]))
  const lo = temps.length === 0 ? null : Math.min(...temps.map((t) => t.f))
  const hi = temps.length === 0 ? null : Math.max(...temps.map((t) => t.f))
  const scaleLo = range.low - 20
  const scaleHi = range.high + 20
  const sc = (f: number): number => (f - scaleLo) / (scaleHi - scaleLo)
  // From now on: the first hour is either out of range (until when) or in it (out from when).
  const ahead = temps.filter((t) => t.hour >= fromHour)
  const airNow = ahead[0] ?? null
  const inRange = (f: number): boolean => f >= range.low && f <= range.high
  const backIn = airNow === null ? null : (ahead.find((t) => inRange(t.f))?.hour ?? null)
  const outFrom = ahead.find((t) => !inRange(t.f)) ?? null
  // "All day" and "from now" speak for every hour, so an hour with no figure takes them away (WEB-09).
  const airRead = (from: number): boolean => hours.every((h) => h.hour < from || h.sample?.temp_c != null)
  const outWord = (f: number): string => (f < range.low ? `Under ${range.low}°` : `Over ${range.high}°`)
  const airNote =
    lo === null || hi === null
      ? null
      : lo >= range.low && hi <= range.high && airRead(first)
        ? 'In your range all day'
        : airNow === null
          ? null
          : !inRange(airNow.f)
            ? backIn === null
              ? airRead(fromHour)
                ? `${outWord(airNow.f)} the rest of the day`
                : null
              : `${outWord(airNow.f)} until ≈ ${tick(backIn)}`
            : outFrom === null
              ? airRead(fromHour)
                ? 'In your range from now'
                : null
              : `${outWord(outFrom.f)} from ≈ ${tick(outFrom.hour)}`

  // Wind: the strongest gust over the hours drawn.
  const gusts = hours.flatMap((h) => (h.sample?.wind_gust_kmh == null ? [] : [mph(h.sample.wind_gust_kmh)]))
  const gust = gusts.length === 0 ? null : Math.max(...gusts)
  const gustNote =
    gust === null ? null : gust >= GUSTY_MPH ? `Gusty: over ${GUSTY_MPH} mph` : gusts.length === n ? `Under ${GUSTY_MPH} mph all day` : null

  // Rain: the hours it falls in, and whether any is still to come.
  const rainFills: { a: number; b: number; color: string }[] = []
  for (const h of hours) {
    if (!h.rain) continue
    const last = rainFills[rainFills.length - 1]
    if (last !== undefined && last.b === at(h.hour)) last.b = at(h.hour + 1)
    else rainFills.push({ a: at(h.hour), b: at(h.hour + 1), color: colorsV2.rainMark })
  }
  const comingRain = hours.find((h) => h.rain && h.hour >= fromHour) ?? null
  const earlierRain = hours.some((h) => h.rain && h.hour < fromHour)
  // An hour with no rain figure is not a dry one: "None today" needs them all, "Over" the ones still to come (WEB-09).
  const unread = (from: number): boolean => hours.some((h) => h.rain === null && h.hour >= from)
  const noRainWord = unread(fromHour) ? EM_DASH : earlierRain ? 'Over' : unread(first) ? 'None ahead' : 'None today'
  // The coming rain's last hour in a row; rain still falling in the last hour drawn may run on past it.
  let rainEnd: number | null = null
  if (comingRain !== null) {
    rainEnd = comingRain.hour
    for (const h of hours) if (h.rain && h.hour === rainEnd + 1) rainEnd = h.hour
  }
  // It ends at the first hour known to be dry: an unread hour, or the end of the hours drawn, leaves the end unknown.
  const afterRain = rainEnd === null ? undefined : hours.find((h) => h.hour === (rainEnd ?? 0) + 1)
  const endKnown = afterRain?.rain === false
  const chance = hours.find((h) => h.hour === fromHour)?.chance ?? null

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '4px' }}>
      <Tile
        label="Rock"
        value={word ?? EM_DASH}
        gauge={<Gauge fills={rockFills} ticks={nowTick} />}
        note={rockNote}
      />
      <Tile
        label="Air"
        value={lo === null || hi === null ? EM_DASH : Math.round(lo) === Math.round(hi) ? `${Math.round(hi)}°` : `${Math.round(lo)}–${Math.round(hi)}°`}
        gauge={
          <Gauge
            fills={lo === null || hi === null ? [] : [{ a: sc(lo), b: sc(hi), color: colorsV2.airNeutral }]}
            ticks={[{ at: sc(range.low) }, { at: sc(range.high) }]}
          />
        }
        note={airNote}
      />
      <Tile
        label="Wind gusts"
        value={gust === null ? EM_DASH : `${gust} mph`}
        gauge={<Gauge fills={gust === null ? [] : [{ a: 0, b: gust / WIND_SCALE_MPH, color: colorsV2.wind }]} ticks={[{ at: GUSTY_MPH / WIND_SCALE_MPH }]} />}
        note={gustNote}
      />
      <Tile
        label={spanPrecipLabel(hours)}
        value={comingRain !== null ? `From ${tick(comingRain.hour)}` : noRainWord}
        {...(comingRain !== null ? { valueColor: colorsV2.rain } : {})}
        gauge={<Gauge fills={rainFills} ticks={nowTick} />}
        note={
          comingRain !== null && rainEnd !== null
            ? !endKnown
              ? `Still falling at ${tick(rainEnd)}`
              : `Until ≈ ${tick(rainEnd + 1)}`
            : [chance === null ? null : `${formatHumidity(chance)} chance ${nowHour === null ? `at ${tick(fromHour)}` : 'now'}`, nextRainText].filter((s) => s !== null).join(' · ') || null
        }
      />
    </div>
  )
}

/** A full-width row into Hourly, a well with a chevron. */
export function HourlyLink({ onOpen }: { onOpen: () => void }) {
  const style: CSSProperties = {
    ...bareButton,
    display: 'flex',
    width: '100%',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: '52px',
    padding: '0 16px',
    borderRadius: '14px',
    background: colorsV2.surface,
    color: colorsV2.txt1,
    ...typeV2.lead,
    fontWeight: 500,
  }
  return (
    <button type="button" onClick={onOpen} style={style}>
      <span>Every hour, in Hourly</span>
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" style={{ color: colorsV2.txtMuted }}>
        <path d="M5 3l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

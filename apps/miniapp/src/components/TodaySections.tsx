import type { CSSProperties, ReactNode } from 'react'
import { colorsV2 } from '@weatherteam6/design/tokens'
import {
  EM_DASH,
  SKY_DAY_LABEL,
  TEMP_RANGE_DEFAULT_F,
  cToF,
  formatHumidity,
  kmhToMph,
  type RangeF,
} from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton } from '../theme/styles.js'
import { scoreRampColor } from './charts/chartStyle.js'
import {
  dayParts,
  dryFrom,
  rockWord,
  spanText,
  sunHoursText,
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

/** A run's fill: a score run its worst hour's colour, rain the rain mark, an unread run the empty track. */
function runFill(run: WindowRun): string {
  if (run.tone === 'rain') return colorsV2.rainMark
  if (run.tone === 'gap' || run.worst === null) return colorsV2.raised
  return scoreRampColor(run.worst)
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
 * The day as a few runs of hours: a bar per run in its worst hour's colour,
 * its word and span under it, the sun on flat ground as a thin lane between.
 * With five or more runs only those of three hours or more are labelled, so
 * no label can push the row past the screen.
 */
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
  const runs = windowRuns(hours)
  const wide = runs.length <= 4
  const columns = runs.map((r) => `minmax(${wide ? 'max-content' : '0'}, ${r.to - r.from + 1}fr)`).join(' ')
  const sunText = sunHoursText(sunMin)
  const anySun = hours.some((h) => h.sun !== null)
  return (
    <div>
      <div
        role="img"
        aria-label={runs.map((r) => `${r.label} ${spanText(r.from, r.to)}`).join(', ')}
        style={{ display: 'grid', gridTemplateColumns: columns, columnGap: '3px', rowGap: '6px', marginTop: '4px' }}
      >
        {runs.map((r, i) => {
          const len = r.to - r.from + 1
          const now = nowHour !== null && nowHour >= r.from && nowHour <= r.to ? ((nowHour - r.from + 0.5) / len) * 100 : null
          return (
            <span
              key={`bar-${r.from}`}
              style={{ gridRow: 1, gridColumn: i + 1, height: '34px', borderRadius: '8px', background: runFill(r), position: 'relative' }}
            >
              {now === null ? null : (
                <i
                  style={{
                    position: 'absolute',
                    top: '-6px',
                    bottom: '-6px',
                    left: `${now.toFixed(1)}%`,
                    width: '3px',
                    marginLeft: '-1.5px',
                    borderRadius: '2px',
                    background: colorsV2.txt1,
                    boxShadow: `0 0 0 2px ${colorsV2.bg}`,
                  }}
                />
              )}
            </span>
          )
        })}
        {anySun
          ? runs.map((r, i) => (
              <span key={`sun-${r.from}`} style={{ gridRow: 2, gridColumn: i + 1, display: 'flex', gap: '2px', height: '4px' }}>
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
            ))
          : null}
        {runs.map((r, i) =>
          !wide && r.to - r.from + 1 < 3 ? null : (
            <span
              key={`lab-${r.from}`}
              style={{
                gridRow: anySun ? 3 : 2,
                gridColumn: i + 1,
                paddingRight: '8px',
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
  const word = rockWord(nowReading?.rock?.level)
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
          ? `Not dry by ${tick(hours[n - 1]?.hour ?? fromHour)}`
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
  const outWord = (f: number): string => (f < range.low ? `Under ${range.low}°` : `Over ${range.high}°`)
  const airNote =
    lo === null || hi === null
      ? null
      : lo >= range.low && hi <= range.high
        ? 'In your range all day'
        : airNow === null
          ? null
          : !inRange(airNow.f)
            ? backIn === null
              ? `${outWord(airNow.f)} the rest of the day`
              : `${outWord(airNow.f)} until ≈ ${tick(backIn)}`
            : outFrom === null
              ? 'In your range from now'
              : `${outWord(outFrom.f)} from ≈ ${tick(outFrom.hour)}`

  // Wind: the strongest gust over the hours drawn.
  const gusts = hours.flatMap((h) => (h.sample?.wind_gust_kmh == null ? [] : [mph(h.sample.wind_gust_kmh)]))
  const gust = gusts.length === 0 ? null : Math.max(...gusts)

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
  // The coming rain's last hour in a row; rain still falling in the last hour drawn may run on past it.
  let rainEnd: number | null = null
  if (comingRain !== null) {
    rainEnd = comingRain.hour
    for (const h of hours) if (h.rain && h.hour === rainEnd + 1) rainEnd = h.hour
  }
  const lastHour = hours[n - 1]?.hour ?? null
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
        note={gust === null ? null : gust >= GUSTY_MPH ? `Gusty: over ${GUSTY_MPH} mph` : `Under ${GUSTY_MPH} mph all day`}
      />
      <Tile
        label="Rain"
        value={comingRain !== null ? `From ${tick(comingRain.hour)}` : earlierRain ? 'Over' : 'None today'}
        {...(comingRain !== null ? { valueColor: colorsV2.rain } : {})}
        gauge={<Gauge fills={rainFills} ticks={nowTick} />}
        note={
          comingRain !== null && rainEnd !== null
            ? rainEnd === lastHour
              ? `Still falling at ${tick(rainEnd)}`
              : `Until ≈ ${tick(rainEnd + 1)}`
            : [chance === null ? null : `${formatHumidity(chance)} chance now`, nextRainText].filter((s) => s !== null).join(' · ') || null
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

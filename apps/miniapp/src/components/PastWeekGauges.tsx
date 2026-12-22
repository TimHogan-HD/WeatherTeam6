import { useState } from 'react'
import { colorsV2, motion } from '@weatherteam6/design/tokens'
import { EM_DASH, formatPrecipIn, mmToIn } from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton, wellV2 } from '../theme/styles.js'
import { dayLabel, type HourCell, type PrecipDay } from '../lib/precipHistory.js'

/**
 * The Precip tab's past week (WT6 UI Fix mockup, owner 2026-12-06: "This chart
 * is good and should be in the live app"): a gauge per day, filled to the day's
 * rain on one scale, and the picked day by hour under them as guide-line bars
 * (owner, 2026-12-10: Hourly's lane style, narrow bars over dashed guides).
 *
 * Every figure is the tab's own past-week series (the four models' median,
 * checked against radar), so the day totals add up to the This week tile. A
 * date the response skipped is an empty gauge with a dash, never a dry `0`; an
 * hour it skipped is hatched, an hour still ahead today is a faint stub, and
 * the hour the clocks jump over in spring is left empty.
 * **A rain bar covers the hour before its stamp** (`miniapp-patterns`), so the
 * axis marks each hour at its bar's right edge.
 */

const DAYS_SHOWN = 7
/** The gauges' floor: a week of drizzle fills them no further than 0.4 in would. */
const WEEK_FLOOR_MM = 0.4 * 25.4
/** The hours' floor: 0.05 in in an hour, so a trace stays a trace. */
const HOUR_FLOOR_MM = 0.05 * 25.4
const TUBE_H = 110
const HOURS_H = 84

/** Ruled vertically: an hour nobody reported, never an empty (dry) one. */
const MISSING = `repeating-linear-gradient(0deg, ${colorsV2.line} 0 1px, transparent 1px 4px)`

/** `0.12`, `0` for a dry day, a dash for a day with no hours. */
function amount(mm: number | null): string {
  if (mm === null) return EM_DASH
  const inches = mmToIn(mm)
  return inches < 0.005 ? '0' : inches.toFixed(2)
}

export function PastWeekGauges({ days, grid, today }: { days: readonly PrecipDay[]; grid: readonly HourCell[][]; today: string }) {
  const shown = days.slice(-DAYS_SHOWN)
  const cells = grid.slice(-DAYS_SHOWN)
  const lastWet = [...shown].reverse().find((d) => d.totalMm !== null && mmToIn(d.totalMm) >= 0.005)
  const [picked, setPicked] = useState<string | null>(null)
  const on = picked ?? lastWet?.localDate ?? shown[shown.length - 1]?.localDate ?? null
  if (shown.length === 0 || on === null) return null

  const weekMax = Math.max(WEEK_FLOOR_MM, ...shown.map((d) => d.totalMm ?? 0))
  const wettestHour = Math.max(
    0,
    ...cells.flat().map((c) => (c.state === 'value' ? c.hour.precip_mm : 0)),
  )
  const hourMax = Math.max(HOUR_FLOOR_MM, wettestHour)
  const onIndex = shown.findIndex((d) => d.localDate === on)
  const onDay = shown[onIndex]
  const onHours = cells[onIndex] ?? []

  return (
    <div>
      <div role="group" aria-label="Day" style={{ display: 'grid', gridTemplateColumns: `repeat(${shown.length}, minmax(0,1fr))`, gap: 6 }}>
        {shown.map((d) => {
          const sel = d.localDate === on
          const name = dayLabel(d.localDate, today)
          const dry = d.totalMm !== null && mmToIn(d.totalMm) < 0.005
          const fill = d.totalMm === null ? 0 : (d.totalMm / weekMax) * 100
          return (
            <button
              key={d.localDate}
              type="button"
              aria-pressed={sel}
              aria-label={`${name}, ${d.totalMm === null ? 'no reading' : formatPrecipIn(d.totalMm)}`}
              onClick={() => setPicked(d.localDate)}
              style={{ ...bareButton, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, minWidth: 0 }}
            >
              <span
                style={{
                  ...typeV2.gradeValue,
                  height: 15,
                  color: dry || d.totalMm === null ? colorsV2.txtMuted : colorsV2.txt1,
                  fontWeight: dry ? 500 : 600,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {amount(d.totalMm)}
              </span>
              <span
                aria-hidden="true"
                style={{
                  ...wellV2,
                  position: 'relative',
                  display: 'block',
                  width: '100%',
                  maxWidth: 40,
                  height: TUBE_H,
                  borderRadius: 14,
                  overflow: 'hidden',
                  ...(d.totalMm === null ? { background: MISSING } : {}),
                  boxShadow: sel ? `inset 0 0 0 2px ${colorsV2.rainMark}` : `inset 0 0 0 1px ${colorsV2.line}`,
                }}
              >
                <i
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: 0,
                    height: `${fill.toFixed(1)}%`,
                    background: `linear-gradient(180deg, ${colorsV2.rainMark}, ${colorsV2.rainCapsuleBottom})`,
                    borderTop: fill > 0 ? `2px solid ${colorsV2.rainCapsuleTop}` : 'none',
                    transition: `height ${motion.slideMs}ms ${motion.easeOut}`,
                  }}
                />
              </span>
              <span style={{ ...typeV2.cragLabel, color: sel ? colorsV2.txt1 : colorsV2.txtMuted, fontWeight: sel ? 600 : 500 }}>{name}</span>
            </button>
          )
        })}
      </div>

      <div style={{ marginTop: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
          <b style={{ ...typeV2.rockLine, color: colorsV2.txt1 }}>{onDay === undefined ? '' : `${dayLabel(onDay.localDate, today)}, by hour`}</b>
          <span style={{ ...typeV2.cragLabel, fontVariantNumeric: 'tabular-nums' }}>
            {onDay?.totalMm == null ? EM_DASH : formatPrecipIn(onDay.totalMm)} · bars to {formatPrecipIn(hourMax)}
          </span>
        </div>
        <div aria-hidden="true" style={{ position: 'relative', display: 'flex', gap: 3, height: HOURS_H, marginTop: 12 }}>
          {[1 / 3, 2 / 3].map((f) => (
            <i key={f} style={{ position: 'absolute', left: 0, right: 0, bottom: `${(f * 100).toFixed(2)}%`, borderTop: `1px dashed ${colorsV2.line}`, display: 'block' }} />
          ))}
          <i style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, background: colorsV2.line, display: 'block' }} />
          {onHours.map((c, i) => {
            const mm = c.state === 'value' ? c.hour.precip_mm : 0
            const wet = mm > 0
            return (
              <span key={i} style={{ position: 'relative', flex: 1, height: '100%', ...(c.state === 'missing' ? { background: MISSING, borderRadius: 3 } : {}) }}>
                {c.state === 'missing' || c.state === 'skipped' ? null : (
                  <i
                    style={{
                      position: 'absolute',
                      left: '22%',
                      right: '22%',
                      bottom: 0,
                      display: 'block',
                      borderRadius: `3px 3px 1px 1px`,
                      height: wet ? `${Math.max(6, Math.min(1, mm / hourMax) * 100)}%` : 3,
                      background: wet ? colorsV2.rainMark : colorsV2.line,
                      opacity: c.state === 'ahead' ? 0.3 : 1,
                    }}
                  />
                )}
              </span>
            )
          })}
        </div>
        <div aria-hidden="true" style={{ position: 'relative', height: 16, marginTop: 6 }}>
          {[
            [6, '6 AM'],
            [12, 'Noon'],
            [18, '6 PM'],
          ].map(([h, label]) => (
            <span
              key={label}
              style={{ ...typeV2.cragLabel, position: 'absolute', left: `${(((h as number) + 1) / 24) * 100}%`, transform: 'translateX(-50%)', whiteSpace: 'nowrap' }}
            >
              {label}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

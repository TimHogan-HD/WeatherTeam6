import { useState, type CSSProperties, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { colors, colorsV2 } from '@weatherteam6/design/tokens'
import {
  DRYNESS_LABEL,
  EM_DASH,
  rockTypeLabel,
  skyDayIcon,
  summarizeReadings,
  type Location,
  placeClockOf,
  placeClockOrNull,
} from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { useAlerts, useConditions, useForecast, useRainNow } from '../hooks/useWeather.js'
import { hourlyQuery } from '../hooks/useHourly.js'
import { useNow } from '../hooks/useNow.js'
import { shortDay, shortSpan } from '../lib/overview.js'
import { OTHER_DAY_HOUR, cragWeek, localHour, markScore, marksSpan } from '../lib/listWeek.js'
import { DayStrip } from './charts/DayStrip.js'
import { StripScale } from './charts/StripKey.js'
import { SkyIcon } from './Icons.js'
import { conditionsAsOf, forecastAsOf, isCurrentHour, localToday, readingTime } from '../lib/asOf.js'
import { ALERTS_UNCHECKED_LINE, alertsFailed, alertsUnchecked, findToday, sortBySeverity } from '../lib/forecast.js'
import { prefetchDetail } from '../lib/prefetchDetail.js'
import { formatTempRangeF } from '../lib/format.js'
import { cardSummary } from '../lib/locationList.js'
import { scoreRampColor } from './charts/chartStyle.js'
import { InlineError, Skeleton } from './States.js'
import { FadeIn } from './FadeIn.js'
import { HIGH_LOW_COLUMN, HighLow } from './HighLow.js'
import { RainNowPill } from './RainNowPill.js'
import { RollingFigure, usePreviousFigure } from './RollingFigure.js'
import { Steady, WIDEST } from './Steady.js'
import type { RememberedCard } from '../lib/rememberedCards.js'
import { CRAG_FLY_ATTR, CRAG_FLY_ID_ATTR, flyingCragId } from '../lib/cragFly.js'

/**
 * One crag as a row of the Conditions list, in the hybrid look
 * (`docs/handoffs/design-mockups/weatherteam6-hybrid.html`, `listScreen`): the
 * name, Dryness and the rock, today's good hours and score, the picked
 * day's high and low (`HighLow`), and the hour's score large on the right with
 * "now" under it. Radar's "Raining" pill, when
 * there is one, closes the text column (#313).
 *
 * **The conditions call is skipped entirely for a non-climbing location.** A
 * saved location may be a city, and `computeLiveForecast` does not branch on
 * `is_climbing_location` — it would return a rock-drying score for Chicago if
 * asked, so the client does not ask. A city's row carries today's low and high.
 *
 * The glyph on the left is **today's** sky from the crag's hourly run. Not the
 * hour's: the run's sky has daylight hours only, and a moon would claim a night
 * sky nothing measured. No glyph while it loads or where the day has a gap.
 *
 * **A crag reads it from `/conditions`** (`sky_today`), which slices the same
 * series server-side: the full `/hourly` series per card was the costliest call
 * on the list, and the most cold starts, for one word (#598). Pressing a card
 * still prefetches `/hourly` for the crag screen. **A city has no conditions
 * call**, so its row alone still fetches `/hourly`.
 */

/**
 * Wraps a control that lives inside the row's own tap target, so activating it
 * does not also open the location. Click only — the row's key handler already
 * ignores events that did not originate on the row itself.
 */
function RowControl({ children }: { children: ReactNode }) {
  return <span onClick={(e) => e.stopPropagation()}>{children}</span>
}

const small: CSSProperties = { ...typeV2.rowSmall, display: 'block' }

export function LocationCard({
  location,
  remembered,
  listSettled,
  onOpen,
  index,
  day = 0,
}: {
  location: Location
  /** What this row showed last time on this device, drawn until all three live answers are in. */
  remembered: RememberedCard | undefined
  /** False while the list's one request is in flight: this card's own weather queries wait for it (#606). */
  listSettled: boolean
  onOpen: (id: string) => void
  /** The row's place in the list: the first has no rule above it, and each rises a step after the one above. */
  index: number
  /**
   * The day picked over the list, counted from the crag's own today (`lib/listWeek.ts`).
   * Today reads the hour covering now; any other day reads 1 PM, as the mockup does.
   */
  day?: number
}) {
  const first = index === 0
  // Fixed at mount, so a list re-sorting as answers arrive never restarts a rise. The
  // row a crag is being left back to stays put: its name and score fly into it.
  const [riseAt] = useState(() => (flyingCragId() === location.id ? null : index))
  const rise = riseAt === null ? undefined : ({ '--wt6-i': riseAt } as CSSProperties)
  const queryClient = useQueryClient()
  const forecast = useForecast(location.id, listSettled)
  const alerts = useAlerts(location.id, listSettled)
  const conditions = useConditions(location.id, location.is_climbing_location, listSettled)
  const hourly = useQuery({ ...hourlyQuery(location.id), enabled: !location.is_climbing_location })
  const rainNow = useRainNow(listSettled)
  const now = useNow()

  // A non-crag's conditions query is disabled and stays pending forever.
  const settled =
    !forecast.isPending && !alerts.isPending && !(location.is_climbing_location && conditions.isPending)
  // Whole or not at all — see `RememberedCard`.
  const shown = remembered !== undefined && !settled ? remembered : null
  const alertsData = shown === null ? alerts.data : shown.alerts
  const conditionsData = conditionsAsOf(shown === null ? conditions.data : shown.conditions, now)
  const forecastData = forecastAsOf(
    shown === null ? forecast.data : shown.forecast,
    localToday(now, placeClockOrNull(conditionsData?.readings ?? hourly.data)),
  )

  const [settledAtMount] = useState(settled)
  const appear = (node: ReactNode) => (settledAtMount || shown !== null ? node : <FadeIn>{node}</FadeIn>)

  /**
   * From **the same endpoint the detail screen reads**, through the same
   * summary the list sorts by — so a crag cannot show one number here, another
   * on its own screen, and rank by a third.
   */
  const summary = cardSummary(conditionsData)
  const readings = conditionsData?.readings
  const dayScore =
    readings === undefined
      ? null
      : summarizeReadings({
          reading: readings.today?.best ?? null,
          window: null,
          utcOffsetSeconds: placeClockOf(readings),
          unavailableReason: readings.unavailable_reason,
        }).score
  // "now" only while the hour read still covers now; after that, the hour itself.
  const readAt = readings?.now?.valid_at ?? null
  const current = readAt === null || isCurrentHour(readAt, now)
  const readLabel =
    current || readAt === null || readings === undefined
      ? 'now'
      : (readingTime(readAt, placeClockOf(readings), now, 'upper') ?? EM_DASH)
  const dryness = summary?.readings.find((f) => f.label === DRYNESS_LABEL)?.value ?? null
  const rock = location.rock_type == null || location.rock_type === 'unknown' ? null : rockTypeLabel(location.rock_type)
  const alert = alertsData === undefined ? undefined : sortBySeverity(alertsData)[0]
  const today = findToday(forecastData)
  // Joined on the date, never assumed: the forecast and conditions answers can straddle local midnight.
  const todaySky =
    today === null
      ? null
      : location.is_climbing_location
        ? conditionsData?.forecast_date === today.forecast_date
          ? (conditionsData.sky_today ?? null)
          : null
        : (hourly.data?.sky?.days.find((d) => d.local_date === today.forecast_date)?.summary ?? null)

  // The picked day's strip, good hours and score (owner, 2026-12-06). Absent
  // for a city, a failed reading, or an older API: the row keeps its old line.
  const week = location.is_climbing_location ? cragWeek(conditionsData) : null
  const picked = week?.[day] ?? null
  const offset = placeClockOrNull(readings)
  const nowHour = offset === null ? null : localHour(now, offset)
  const stripHour =
    day !== 0
      ? markScore(picked?.marks ?? null, OTHER_DAY_HOUR) === null
        ? null
        : OTHER_DAY_HOUR
      : // Now is lit only when it is a scored hour on the strip: outside the
        // strip's hours, none is lit, as on Daily (owner, 2026-12-07).
        markScore(picked?.marks ?? null, nowHour) !== null
        ? nowHour
        : null
  const pickedLabel = picked === null || conditionsData?.forecast_date == null ? null : shortDay(picked.local_date, conditionsData.forecast_date)
  // The picked day's high and low, joined on the crag's own date.
  const pickedDate = picked?.local_date ?? (day === 0 ? (today?.forecast_date ?? null) : null)
  const pickedWeather = pickedDate === null ? null : (forecastData?.find((d) => d.forecast_date === pickedDate) ?? null)
  const strip =
    picked === null || picked.marks === null || offset === null ? null : (
      <span data-list-strip={picked.local_date} style={{ gridColumn: '2 / 5', display: 'flex', flexDirection: 'column', gap: '3px' }}>
        <DayStrip marks={picked.marks} height={22} selectedHour={stripHour} />
        {/* Each card's own hours (owner, 2026-12-07): a scale above the list sat too far from most strips. */}
        <StripScale span={marksSpan([picked.marks])} ends />
        <span style={{ ...typeV2.rowSmall, display: 'flex', justifyContent: 'space-between', color: colorsV2.txtMuted }}>
          <span data-list-good>
            {(() => {
              const window = picked.day?.window ?? null
              // "No good hours" only for a day that was scored without a run; a
              // day the readings never scored says nothing (defect class 2), as
              // `hourRows`' `noGood` rule does.
              if (window === null) return picked.score === null ? null : 'No good hours'
              return `Good ${shortSpan(window, offset).toLowerCase()}`
            })()}
          </span>
          <span data-list-day-score>
            {pickedLabel}{' '}
            <span
              style={{
                fontWeight: 600,
                fontVariantNumeric: 'tabular-nums',
                color: picked.score === null ? colorsV2.txtMuted : scoreRampColor(picked.score),
              }}
            >
              <Steady widest={WIDEST.score} align="end">
                {picked.score === null ? EM_DASH : picked.score}
              </Steady>
            </span>
          </span>
        </span>
      </span>
    )

  let second: ReactNode = null
  let third: ReactNode = null
  if (location.is_climbing_location) {
    // Dryness is now's: on another day it would read as that day's, so only the rock stays.
    const parts = [day !== 0 || dryness === null || !current ? null : `${DRYNESS_LABEL}: ${dryness}`, rock].filter((s): s is string => s !== null)
    second = parts.length === 0 ? null : <small style={small}>{parts.join(' · ')}</small>
    if (shown === null && conditions.isLoadingError) {
      third = (
        <RowControl>
          <InlineError message="Couldn't load conditions." onRetry={() => void conditions.refetch()} />
        </RowControl>
      )
    } else if (summary?.unavailableLine != null) {
      third = <small style={small}>{summary.unavailableLine}</small>
    } else if (strip !== null) {
      // The strip's own foot says the good hours and the day's score.
      third = null
    } else if (summary?.window != null && readings !== undefined) {
      // Daily's words: `good 7a–11p · today 89`. "good", not the mockup's "best": the span is
      // the day's good hours, not the three-hour run its score comes from.
      const span = shortSpan(readings.today?.window ?? null, placeClockOf(readings))
      // A day with no score was not read: it has no good hours to deny, as the strip's foot has it.
      third = span === 'None' && dayScore === null ? null : (
        <small style={small}>
          {span === 'None' ? 'no good hours today' : `good ${span.toLowerCase()}`}
          {dayScore === null ? '' : ` · today ${dayScore}`}
        </small>
      )
    }
  } else if (shown === null && forecast.isLoadingError) {
    third = (
      <RowControl>
        <InlineError message="Couldn't load weather." onRetry={() => void forecast.refetch()} />
      </RowControl>
    )
  } else if (today !== null) {
    second = <small style={small}>{`Today: ${formatTempRangeF(today.temp_c_min, today.temp_c_max)}`}</small>
  }

  // Alerts outrank everything, so the alert line takes the place of the day's line.
  // A warning NWS was not asked about lately is as unknown as a failed call.
  const alertLine =
    shown === null && alertsFailed(alerts) ? (
      <small style={{ ...small, color: colorsV2.txtMuted }}>Alerts unavailable</small>
    ) : alert !== undefined ? (
      <small style={{ ...small, color: colors.fair }}>{alert.event}</small>
    ) : alertsData !== undefined && alertsUnchecked(location.alerts_checked_at, now) ? (
      <small style={{ ...small, color: colorsV2.txtMuted }}>{ALERTS_UNCHECKED_LINE}</small>
    ) : null

  const loading = shown === null && (forecast.isPending || (location.is_climbing_location && conditions.isPending))

  return (
    // A div, not a button: it can contain a retry button, and a <button>
    // inside a <button> is invalid markup that browsers reparse.
    <div
      role="button"
      tabIndex={0}
      className={rise === undefined ? undefined : 'wt6-rise'}
      style={{
        ...rise,
        display: 'grid',
        gridTemplateColumns: '30px minmax(0, 1fr) auto auto 10px',
        columnGap: '12px',
        // Tight between the text and the strip (owner, 2026-12-07: dead space around the charts).
        rowGap: '6px',
        alignItems: 'center',
        padding: '12px 0',
        minHeight: '64px',
        cursor: 'pointer',
        borderTop: first ? 'none' : `1px solid ${colorsV2.line}`,
      }}
      // Opens at once; the crag's hourly fetch starts on touch-down.
      onPointerDown={() => prefetchDetail(queryClient, location)}
      onClick={() => onOpen(location.id)}
      onKeyDown={(e) => {
        // Only when the row itself has focus, so Enter on the retry button retries.
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen(location.id)
        }
      }}
    >
      {todaySky === null ? (
        <span />
      ) : (
        <span className={rise === undefined ? undefined : 'wt6-pop'} style={rise}>
          <SkyIcon sky={skyDayIcon(todaySky)} size={30} />
        </span>
      )}
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        {/* Wraps rather than truncating: the tail often tells two places apart. */}
        <span
          {...{ [CRAG_FLY_ATTR]: 'name', [CRAG_FLY_ID_ATTR]: location.id }}
          style={{ ...typeV2.listName, overflowWrap: 'anywhere' }}
        >
          {location.name}
        </span>
        {loading ? (
          <Skeleton height={30} />
        ) : (
          appear(
            <>
              {second}
              {alertLine}
              {/* A failed load keeps its Retry under an alert; only the day's line gives way to it. */}
              {alertLine !== null && summary?.window != null && !(shown === null && conditions.isLoadingError) ? null : third}
            </>,
          )
        )}
        {day !== 0 ? null : <RainNowPill
          rainNow={rainNow.data}
          locationId={location.id}
          utcOffsetSeconds={placeClockOrNull(readings ?? hourly.data)}
          size="card"
          precipKind={readings?.now?.precip_kind}
        />}
      </span>
      {!location.is_climbing_location ? (
        <span />
      ) : loading ? (
        // The figure's own width while it loads, so the name beside it never reflows.
        <span style={{ width: HIGH_LOW_COLUMN }} />
      ) : (
        // On the score's own lines, so the two figures and their labels sit level.
        <HighLow
          highC={pickedWeather?.temp_c_max ?? null}
          lowC={pickedWeather?.temp_c_min ?? null}
          label
          style={{ width: HIGH_LOW_COLUMN, fontSize: '24px', lineHeight: typeV2.listScore.lineHeight }}
        />
      )}
      {location.is_climbing_location ? (
        <RowScore
          locationId={location.id}
          score={loading ? undefined : day === 0 ? (summary?.score ?? null) : markScore(picked?.marks ?? null, OTHER_DAY_HOUR)}
          under={day === 0 ? readLabel : '1 PM'}
        />
      ) : (
        <span />
      )}
      <span aria-hidden="true" style={{ ...typeV2.listName, color: colorsV2.txtMuted }}>
        ›
      </span>
      {loading ? null : strip}
    </div>
  )
}

/** The hour's score, with "now" under it; a dash over "no score" when there is none. */
function RowScore({ locationId, score, under }: { locationId: string; score: number | null | undefined; under: string }) {
  const value = score == null ? EM_DASH : String(score)
  const was = usePreviousFigure(value)
  if (score === undefined) return <span style={{ width: '64px' }} />
  return (
    <span
      style={{
        ...typeV2.listScore,
        width: '64px',
        textAlign: 'right',
        fontVariantNumeric: 'tabular-nums',
        color: score === null ? colorsV2.txtMuted : scoreRampColor(score),
      }}
    >
      <span {...{ [CRAG_FLY_ATTR]: 'score', [CRAG_FLY_ID_ATTR]: locationId }} style={{ display: 'inline-block' }}>
        <RollingFigure value={value} from={was} />
      </span>
      <small style={{ ...typeV2.daySmall, display: 'block', fontWeight: 500 }}>{score !== null ? under : 'no score'}</small>
    </span>
  )
}

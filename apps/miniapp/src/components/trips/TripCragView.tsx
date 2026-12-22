import { useState } from 'react'
import { colors, colorsV2, radius, spacing } from '@weatherteam6/design/tokens'
import { openMeteoModels, type StripHours, type TripOutlook } from '@weatherteam6/types'
import { typeV2 } from '../../theme/tokens.css.js'
import { choicePill, row, stack, wellV2 } from '../../theme/styles.js'
import {
  dateLabel,
  dayTrendSpan,
  deviceToday,
  forecastOpens,
  hasDayTrend,
  highChangeChip,
  outlookState,
  rainChangeChip,
  type TrendSeries,
} from '../../lib/trips.js'
import { GuideCard } from '../guidebook/parts.js'
import { InlineError, Skeleton } from '../States.js'
import { TripDays, TripRain, type TripCrag } from './TripDays.js'
import { TripDayTrendChart } from './TripDayTrendChart.js'
import { TripTrendChart } from './TripTrendChart.js'

export type QueryState<T> = { data: T | undefined; isPending: boolean; isError: boolean; refetch: () => void }

/**
 * One crag's trip: its days as Daily's rows (`TripDays`), the rain over the
 * trip, and how the forecast has moved. Weather on every day is the trip
 * outlook's; scores and words are the crag's `/hourly` readings.
 */
export function TripCragView({
  crag,
  startDate,
  today,
  outlook,
  span,
  onOpenDay,
  trend,
}: {
  /** The crag's days, joined (`buildTripCrag`). */
  crag: TripCrag
  startDate: string
  today: string
  outlook: QueryState<TripOutlook | undefined>
  span: StripHours
  onOpenDay: (date: string) => void
  trend: QueryState<TrendSeries>
}) {
  if (outlook.isPending) return <Skeleton height={180} />
  if (outlook.isError) {
    return (
      <GuideCard title={null}>
        <InlineError message="Couldn't load the trip forecast." onRetry={outlook.refetch} />
      </GuideCard>
    )
  }

  const state = outlookState(outlook.data)
  return (
    <div style={stack(spacing.listGapLg)}>
      {crag.scoresFailed === null ? null : (
        <GuideCard title={null}>
          <InlineError message="Couldn't load the scores." onRetry={crag.scoresFailed} />
        </GuideCard>
      )}
      {state.kind === 'unavailable' ? (
        <GuideCard title={null}>
          <InlineError message="Couldn't load the forecast for this crag." onRetry={outlook.refetch} />
        </GuideCard>
      ) : state.kind === 'notYet' ? (
        <GuideCard title={null}>
          <p style={typeV2.body}>{opensLine(startDate, today)}</p>
        </GuideCard>
      ) : (
        <>
          <TripDays crag={crag} span={span} onOpenDay={onOpenDay} />
          <TripRain crag={crag} tripDays={state.outlook.trip_days} />
        </>
      )}
      <TrendCard trend={trend} opens={forecastOpens(startDate, today)} />
    </div>
  )
}

export function opensLine(startDate: string, today: string): string {
  const opens = forecastOpens(startDate, today)
  return opens === null ? 'No forecast for these days yet.' : `Forecast opens ${dateLabel(opens)}.`
}

function Swatch({
  color,
  hollow = false,
  round = false,
  dashed = false,
}: {
  color: string
  hollow?: boolean
  round?: boolean
  dashed?: boolean
}) {
  return (
    <span
      aria-hidden
      style={{
        display: 'inline-block',
        width: '8px',
        height: round ? '8px' : '10px',
        borderRadius: round ? `${radius.full}px` : '2px',
        backgroundColor: hollow ? 'transparent' : color,
        border: `1.2px ${dashed ? 'dashed' : 'solid'} ${color}`,
      }}
    />
  )
}

type TrendView = 'day' | 'total'

const TREND_VIEWS: readonly { value: TrendView; label: string }[] = [
  { value: 'day', label: 'By day' },
  { value: 'total', label: 'Whole trip' },
]

/**
 * How the forecast has moved, two ways: each trip day's first forecast against
 * its latest, and the whole trip's rain total and warmest high at every
 * recording. Both are recordings of the forecast, never the trip days' own
 * timeline, and each view says so in a line above its chart.
 *
 * The by-day view needs `days`, which an older API does not send; then only
 * the whole-trip chart shows, with no toggle.
 */
export function TrendCard({
  trend,
  opens = null,
}: {
  trend: QueryState<TrendSeries>
  /** The day the forecast first reaches the trip, while that is still ahead: nothing is recorded before it. */
  opens?: string | null
}) {
  const empty =
    opens === null ? 'Trend starts after the next forecast update.' : `Trend starts once the forecast opens ${dateLabel(opens)}.`
  const [view, setView] = useState<TrendView>('day')
  const points = trend.data?.points ?? []
  const days = trend.data?.days ?? null
  const byDay = hasDayTrend(days) ? days : null
  const shown: TrendView = byDay === null ? 'total' : view
  const first = points[0]
  return (
    <GuideCard
      title="How the forecast has moved"
      aside={
        first === undefined
          ? null
          : `${points.length} ${points.length === 1 ? 'recording' : 'recordings'} since ${dateLabel(deviceToday(new Date(first.recorded_at)))}`
      }
      label="Forecast trend"
    >
      {trend.isPending ? (
        <Skeleton height={120} />
      ) : trend.isError ? (
        <InlineError message="Couldn't load the trend." onRetry={trend.refetch} />
      ) : points.length === 0 && byDay === null ? (
        <p style={typeV2.note}>{empty}</p>
      ) : (
        <>
          {byDay === null ? null : (
            <div role="group" aria-label="Trend view" style={row(spacing.listGapSm)}>
              {TREND_VIEWS.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  aria-pressed={shown === t.value}
                  onClick={() => setView(t.value)}
                  style={{ ...choicePill(shown === t.value), ...typeV2.dayPick }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
          {shown === 'day' && byDay !== null ? <DayTrendView days={byDay} /> : <TotalTrendView points={points} empty={empty} />}
        </>
      )}
    </GuideCard>
  )
}

function DayTrendView({ days }: { days: NonNullable<TrendSeries['days']> }) {
  const span = dayTrendSpan(days)
  const firstName = span.first === null ? 'first forecast' : dateLabel(span.first)
  const lastName = span.last === null ? 'latest' : dateLabel(span.last)
  return (
    <>
      <p style={{ ...typeV2.note, color: colorsV2.txt2 }}>
        Each trip day: {span.first === null ? 'its first forecast' : `the first forecast (${firstName})`} against{' '}
        {span.last === null ? 'its latest' : `the latest (${lastName})`}.
      </p>
      <TripDayTrendChart days={days} />
      <div style={{ ...row(spacing.sectionGap), flexWrap: 'wrap' }}>
        <span style={{ ...row(spacing.tight), ...typeV2.keyRow }}>
          <Swatch color={colorsV2.rainMark} hollow dashed /> Rain, {firstName}
        </span>
        <span style={{ ...row(spacing.tight), ...typeV2.keyRow }}>
          <Swatch color={colorsV2.rainMark} /> Rain, {lastName}
        </span>
        <span style={{ ...row(spacing.tight), ...typeV2.keyRow }}>
          <Swatch color={colors.sun} hollow round /> High, {firstName} → <Swatch color={colors.sun} round /> {lastName}
        </span>
      </div>
    </>
  )
}

function TotalTrendView({ points, empty }: { points: TrendSeries['points']; empty: string }) {
  if (points.length === 0) return <p style={typeV2.note}>{empty}</p>
  const chips = [rainChangeChip(points), highChangeChip(points)].filter((c): c is string => c !== null)
  const anyPartial = points.some((p) => p.days_covered === null || p.days_covered < p.trip_days)
  return (
    <>
      <p style={{ ...typeV2.note, color: colorsV2.txt2 }}>
        What each forecast update said about the whole trip. Newest on the right.
      </p>
      <TripTrendChart points={points} />
      <div style={{ ...row(spacing.sectionGap), flexWrap: 'wrap' }}>
        <span style={{ ...row(spacing.tight), ...typeV2.keyRow }}>
          <Swatch color={colorsV2.rainMark} /> Rain, trip total · Range
        </span>
        <span style={{ ...row(spacing.tight), ...typeV2.keyRow }}>
          <Swatch color={colors.sun} round /> High, warmest day
        </span>
        {anyPartial ? (
          <span style={{ ...row(spacing.tight), ...typeV2.keyRow }}>
            <Swatch color={colorsV2.rainMark} hollow /> Part of the trip
          </span>
        ) : null}
      </div>
      {chips.length === 0 ? null : (
        <div style={{ ...row(spacing.listGapSm), flexWrap: 'wrap' }}>
          {chips.map((c) => (
            <span
              key={c}
              style={{ ...wellV2, ...typeV2.note, color: colorsV2.txt2, padding: `${spacing.micro}px ${spacing.listGap}px` }}
            >
              {c}
            </span>
          ))}
        </div>
      )}
    </>
  )
}

/**
 * Where the figures came from, named from the responses, said once in the
 * trip's closing card. `models` empty names none.
 */
export function SourcesNote({ models }: { models: readonly string[] }) {
  return (
    <div style={stack(spacing.micro)}>
      <p style={typeV2.note}>
        Weather on every day is the trip outlook&rsquo;s; scores and words are each crag&rsquo;s hourly readings.
      </p>
      {models.length === 0 ? null : <p style={typeV2.note}>Weather: {openMeteoModels(models)}.</p>}
    </div>
  )
}

/** Every model the trip's outlooks name, in the order they first appear. */
export function outlookModels(outlooks: readonly TripOutlook[] | undefined): string[] {
  return [...new Set((outlooks ?? []).flatMap((o) => (o.days ?? []).flatMap((d) => d.models)))]
}

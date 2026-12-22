import { useCallback, type CSSProperties } from 'react'
import { useParams } from 'react-router-dom'
import { useNavigate } from '../hooks/useNavigate.js'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { colorsV2, spacing } from '@weatherteam6/design/tokens'
import {
  climbHoursLabel,
  effectiveClimbHours,
  stripHours,
  rockTypeLabel,
  type HourlySeries,
  type Location,
  type TripOutlook,
  type WeatherAlert,
  type UtcOffset,
  placeClockOf,
  placeClockOrNull,
} from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton, navClearance, row, stack } from '../theme/styles.js'
import { GuideCard } from '../components/guidebook/parts.js'
import { InlineError, Skeleton } from '../components/States.js'
import { SourcesNote, TripCragView, outlookModels, type QueryState } from '../components/trips/TripCragView.js'
import { TripHead } from './Trips.js'
import { TripCrags, TripRainByCrag, buildTripCrag } from '../components/trips/TripDays.js'
import { usePreferences } from '../hooks/usePreferences.js'
import { DEFAULT_PREFERENCES } from '@weatherteam6/types'
import { TripLookBackGrid, TripLookBackView } from '../components/trips/TripLookBack.js'
import { hourlyQuery } from '../hooks/useHourly.js'
import { alertsQuery } from '../hooks/useWeather.js'
import { DataAge } from '../components/DataAge.js'
import { alertsFailed, alertsUnchecked } from '../lib/forecast.js'
import { AlertBanner } from '../components/Alerts.js'
import { Steady } from '../components/Steady.js'
import { useLocations } from '../hooks/useLocations.js'
import { forgetTrip, useDeleteTrip, useTrip, useTripForecast, useTripSummary, useTripTrend } from '../hooks/useTrips.js'
import { useNow } from '../hooks/useNow.js'
import { useDrawTogether } from '../hooks/useDrawTogether.js'
import { triedOnce } from '../lib/firstTry.js'
import { useSecondTap } from '../hooks/useSecondTap.js'
import { NEW_TRIP_PATH, backTarget, checkInPath, editTripPath, hourlyDayPath, tripCragPath } from '../lib/backTarget.js'
import type { DayReadings } from '../lib/overview.js'
import {
  cragCount,
  deviceToday,
  formatTripDates,
  planAgainDraft,
  tripDates,
  tripIsOver,
  tripTiming,
  type TrendSeries,
} from '../lib/trips.js'

/**
 * What a day's score is read from at one crag, or `null` when there is nothing
 * to score with: `/hourly` in flight or failed, an API older than `readings`,
 * a location that is not a crag.
 */
export function dayReadingsFor(hourly: { data: HourlySeries | undefined }): DayReadings | null {
  const readings = hourly.data?.readings
  if (hourly.data === undefined || readings === undefined || readings.unavailable_reason !== null) return null
  return {
    days: readings.days,
    utcOffsetSeconds: placeClockOf(hourly.data),
  }
}

/**
 * `/trips/:tripId`, and `/trips/:tripId/crag/:locationId` for one crag of a
 * several-crag trip. A one-crag trip opens straight on its crag's view.
 */
export function TripScreen() {
  const { tripId, locationId: cragParam } = useParams<{ tripId: string; locationId?: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const today = deviceToday()
  const now = useNow()
  const trip = useTrip(tripId)
  // Once the trip is over nothing is forecast for it: the screen reads what was stored.
  const over = trip.data !== undefined && tripIsOver(trip.data, today)
  const forecast = useTripForecast(tripId, trip.data !== undefined && !over)
  const summary = useTripSummary(tripId, over)
  const trend = useTripTrend(tripId)
  const locations = useLocations()
  const remove = useDeleteTrip()
  const prefs = usePreferences()
  const onDelete = useCallback(() => {
    if (tripId === undefined) return
    remove.mutate(tripId, {
      onSuccess: () => {
        void navigate('/trips', { replace: true })
        setTimeout(() => forgetTrip(queryClient, tripId), 0)
      },
    })
  }, [tripId, remove, navigate, queryClient])
  const deleteTap = useSecondTap(`${tripId ?? ''}/${cragParam ?? ''}`, onDelete)

  const ids = (trip.data?.locations ?? []).map((l) => l.locationId)
  const byId = new Map<string, Location>((locations.data ?? []).map((l) => [l.id, l]))
  // Scores only for a crag: a city's hourly readings are a sentinel, never asked for.
  const scoredIds = ids.filter((id) => byId.get(id)?.is_climbing_location === true)
  // An older API sends no `climbHours`, which reads as Profile hours.
  const climbHours = trip.data?.climbHours ?? null
  const hourly = useQueries({
    queries: ids.map((id) => ({ ...hourlyQuery(id, climbHours), enabled: !over && scoredIds.includes(id) })),
  })
  const readingsFor = (id: string): DayReadings | null => {
    const h = hourly[ids.indexOf(id)]
    return h === undefined || !scoredIds.includes(id) ? null : dayReadingsFor(h)
  }
  // The crags' active warnings, shown above the days: no alert withholds a score
  // (owner, 2026-10-29), so the warning has to be on screen beside it. An ended
  // trip reads storage, not forecasts, and asks for none.
  const alerts = useQueries({ queries: ids.map((id) => ({ ...alertsQuery(id), enabled: !over })) })
  const alertsFor = (id: string): TripAlertsCrag => {
    const a = alerts[ids.indexOf(id)]
    return {
      id,
      name: byId.get(id)?.name ?? 'Crag',
      alerts: a?.data ?? [],
      // A failed check is said, never read as "no warnings" (defect class 2).
      retry: a !== undefined && alertsFailed(a) ? () => void a.refetch() : null,
      unchecked: a?.data !== undefined && alertsUnchecked(byId.get(id)?.alerts_checked_at, now),
      utcOffsetSeconds: placeClockOrNull(hourly[ids.indexOf(id)]?.data),
    }
  }

  // The trip form offers only crags; until the list loads, a location is taken to be one.
  const isCrag = (id: string): boolean => byId.get(id)?.is_climbing_location !== false
  const scoresFailed = (id: string): (() => void) | null => {
    const h = hourly[ids.indexOf(id)]
    return h?.isLoadingError === true ? () => void h.refetch() : null
  }

  const single = ids.length === 1 ? ids[0] : undefined
  const focus = cragParam ?? single ?? null
  const back =
    cragParam === undefined
      ? { label: 'Trips', to: backTarget({ route: 'trip' }).to }
      : { label: trip.data?.name ?? 'Trip', to: backTarget({ route: 'tripCrag', tripId: tripId ?? '' }).to }

  const t = trip.data
  const focusLocation = focus === null ? undefined : byId.get(focus)
  const rock =
    focusLocation?.rock_type == null || focusLocation.rock_type === 'unknown' ? null : rockTypeLabel(focusLocation.rock_type)
  const meta =
    t === undefined
      ? null
      : [
          formatTripDates(t.startDate, t.endDate),
          tripTiming(t, today),
          focus === null ? cragCount(ids.length) : null,
          // A one-crag trip's title is the trip, so its crag is named here.
          cragParam === undefined && single !== undefined ? (byId.get(single)?.name ?? null) : null,
          focus === null ? null : rock,
          climbHours === null ? null : `Climbing ${climbHoursLabel(climbHours)}`,
        ]
          .filter((p): p is string => p !== null)
          .join(' · ')
  const title = cragParam === undefined ? (t?.name ?? null) : (focusLocation?.name ?? null)

  const findOutlook = (id: string): TripOutlook | undefined => forecast.data?.find((o) => o.locationId === id)
  const outlookQuery = (id: string): QueryState<TripOutlook | undefined> => ({
    data: findOutlook(id),
    isPending: forecast.isPending,
    isError: forecast.isLoadingError,
    refetch: () => void forecast.refetch(),
  })

  const trendFor = (id: string): QueryState<TrendSeries> => {
    const series = trend.data?.find((s) => s.locationId === id)
    return {
      data: trend.data === undefined ? undefined : { points: series?.points ?? [], days: series?.days ?? null },
      isPending: trend.isPending,
      isError: trend.isLoadingError,
      refetch: () => void trend.refetch(),
    }
  }

  const span = stripHours(climbHours ?? effectiveClimbHours(prefs.data ?? DEFAULT_PREFERENCES))
  // Profile hours shape the strips of a trip without its own; drawing the default
  // first would jump once they load. A failed read falls back to the default.
  const spanReady = climbHours !== null || !prefs.isPending
  const tripCrag = (id: string) =>
    buildTripCrag({
      locationId: id,
      name: byId.get(id)?.name ?? 'Crag',
      dates: trip.data === undefined ? [] : tripDates(trip.data.startDate, trip.data.endDate),
      today,
      outlook: findOutlook(id),
      readings: readingsFor(id),
      series: hourly[ids.indexOf(id)]?.data ?? null,
      isCrag: isCrag(id),
      scoresFailed: scoresFailed(id),
    })

  // The warnings sit above the days and the trip's own card under them, so all of it is
  // drawn in one go: as they answered one by one, each moved Delete under a thumb.
  const drawn = useDrawTogether(
    trip.isLoadingError ||
      (triedOnce(trip) &&
        triedOnce(locations) &&
        (over
          ? triedOnce(summary)
          : (climbHours !== null || triedOnce(prefs)) && triedOnce(forecast) &&
            alerts.every(triedOnce) &&
            // The crags are listed best first, so a score arriving late would swap two rows.
            hourly.every((h, i) => !scoredIds.includes(ids[i] ?? '') || triedOnce(h)))),
  )

  const body =
    !drawn || trip.isPending ? (
      <Skeleton height={320} />
    ) : trip.isLoadingError ? (
      <InlineError message="Couldn't load this trip." onRetry={() => void trip.refetch()} />
    ) : over && focus !== null ? (
      <TripLookBackView
        summary={{
          data: summary.data === undefined ? undefined : (summary.data.find((s) => s.locationId === focus)?.days ?? []),
          isPending: summary.isPending,
          isError: summary.isLoadingError,
          refetch: () => void summary.refetch(),
        }}
        trend={trendFor(focus)}
        nowMs={now}
        // A check is a crag's: the form lists crags only, and would fall back to another one.
        onCheckIn={
          byId.get(focus)?.is_climbing_location === true
            ? (day) => void navigate(checkInPath(trip.data.id, focus, day))
            : undefined
        }
      />
    ) : over ? (
      <TripLookBackGrid
        summary={{
          data: summary.data,
          isPending: summary.isPending,
          isError: summary.isLoadingError,
          refetch: () => void summary.refetch(),
        }}
        names={new Map(ids.map((id) => [id, byId.get(id)?.name ?? 'Crag']))}
        onOpenCrag={(id) => void navigate(tripCragPath(trip.data.id, id))}
      />
    ) : !spanReady ? (
      <Skeleton height={220} />
    ) : focus !== null ? (
      <TripCragView
        crag={tripCrag(focus)}
        startDate={trip.data.startDate}
        today={today}
        outlook={outlookQuery(focus)}
        span={span}
        onOpenDay={(date) => void navigate(hourlyDayPath(focus, date))}
        trend={trendFor(focus)}
      />
    ) : forecast.isPending ? (
      <Skeleton height={220} />
    ) : forecast.isLoadingError ? (
      <GuideCard title={null}>
        <InlineError message="Couldn't load the trip forecast." onRetry={() => void forecast.refetch()} />
      </GuideCard>
    ) : (
      <div style={stack(spacing.listGapLg)}>
        <TripCrags
          crags={ids.map(tripCrag)}
          dates={tripDates(trip.data.startDate, trip.data.endDate)}
          span={span}
          onOpenCrag={(id) => void navigate(tripCragPath(trip.data.id, id))}
        />
        <TripRainByCrag crags={ids.map(tripCrag)} />
      </div>
    )

  return (
    <main style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
      <TripHead
        back={{ label: back.label, onBack: () => void navigate(back.to) }}
        title={title}
        meta={meta}
        feedbackLocationId={focus}
      />
      <div style={{ ...stack(spacing.listGapLg), padding: `0 ${spacing.sectionGap}px`, paddingBottom: navClearance }}>
        <DataAge />
        {over || !drawn ? null : <TripAlerts crags={(focus === null ? ids : [focus]).map(alertsFor)} now={now} />}
        {body}
        {t === undefined || !drawn ? null : (
          <GuideCard title="Trip" label="Trip">
            {over ? null : (
              <SourcesNote
                // One crag's screen names only the models its own outlook read.
                models={outlookModels(focus === null ? forecast.data : forecast.data?.filter((o) => o.locationId === focus))}
              />
            )}
            <div style={{ ...row(spacing.sectionGap), justifyContent: 'space-between', flexWrap: 'wrap' }}>
              {over ? (
                // A new trip with this one's crags and hours, dates left to pick.
                <button
                  type="button"
                  style={{ ...tripAction, color: colorsV2.brandInk }}
                  onClick={() => void navigate(NEW_TRIP_PATH, { state: { tripDraft: planAgainDraft(t) } })}
                >
                  Plan again
                </button>
              ) : null}
              <button
                type="button"
                style={{ ...tripAction, color: colorsV2.brandInk }}
                onClick={() => void navigate(editTripPath(t.id))}
              >
                Edit trip
              </button>
              <button
                type="button"
                style={{ ...tripAction, color: colorsV2.poorInk }}
                onClick={deleteTap.tap}
                disabled={remove.isPending}
              >
                <Steady widest="Tap again to delete">
                  {remove.isPending ? 'Deleting…' : deleteTap.armed ? 'Tap again to delete' : 'Delete trip'}
                </Steady>
              </button>
            </div>
            {remove.isError ? <p role="alert" style={{ ...typeV2.note, color: colorsV2.poorInk }}>Couldn’t delete the trip.</p> : null}
          </GuideCard>
        )}
      </div>
    </main>
  )
}

const tripAction: CSSProperties = { ...bareButton, ...typeV2.dayPick, width: 'auto', minHeight: '44px' }

export type TripAlertsCrag = {
  id: string
  name: string
  /** `[]` while the check loads, as on the crag screen, and when it failed. */
  alerts: readonly WeatherAlert[]
  /** The alerts check failed: its retry. `null` otherwise. */
  retry: (() => void) | null
  /** NWS was not asked about this crag lately (`alertsUnchecked`). */
  unchecked?: boolean
  /** The crag's offset from `/hourly`, for a warning's end time; null withholds it. */
  utcOffsetSeconds?: UtcOffset | null
}

/**
 * The trip's active warnings, above the days, and any crag whose check failed
 * or went unchecked. One crag's are unlabelled, as on its own screen; several
 * crags each name theirs. Nothing renders when every check answered with no warning.
 */
export function TripAlerts({ crags, now }: { crags: readonly TripAlertsCrag[]; now: number }) {
  const shown = crags.filter((c) => c.alerts.length > 0 || c.retry !== null || c.unchecked === true)
  if (shown.length === 0) return null
  return (
    <div style={stack(spacing.listGapSm)}>
      {shown.map((c) => (
        <div key={c.id} style={stack(spacing.micro)}>
          {crags.length > 1 ? <span style={{ ...typeV2.lineLabel, paddingInline: `${spacing.textInset}px` }}>{c.name}</span> : null}
          {c.retry === null ? <AlertBanner alerts={c.alerts} unchecked={c.unchecked} utcOffsetSeconds={c.utcOffsetSeconds ?? null} now={now} /> : <InlineError message="Couldn't load alerts." onRetry={c.retry} />}
        </div>
      ))}
    </div>
  )
}

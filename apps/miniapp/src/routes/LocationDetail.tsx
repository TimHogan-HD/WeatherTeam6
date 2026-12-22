import { useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useLocation as useRouterLocation, useParams, useSearchParams } from 'react-router-dom'
import { useNavigate } from '../hooks/useNavigate.js'
import { colors, motion, spacing } from '@weatherteam6/design/tokens'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton, navClearance, row, stack } from '../theme/styles.js'
import { backTarget, cragTabPath, detailTabPath, editPath, openedFromMap, wallPath } from '../lib/backTarget.js'
import { rockLocked } from '../lib/editLocation.js'
import { formatRunAge } from '../lib/format.js'
import { useDeleteLocation, useLocation, useLocations } from '../hooks/useLocations.js'
import { recentOf, swipeDirection, swipeOf, switcherOptions, switchState } from '../lib/cragSwitch.js'
import type { CragChoice } from '../components/CragBar.js'
import { usePreferences } from '../hooks/usePreferences.js'
import { draftFromPreferences } from '../lib/preferencesForm.js'
import { detailTabOf, effectiveClimbHours } from '@weatherteam6/types'
import { useAlerts, useConditions, useForecast, useRainGauges, useRainNow, useRiverGauges, useSoil, useVisits } from '../hooks/useWeather.js'
import { useHourly } from '../hooks/useHourly.js'
import { useNow } from '../hooks/useNow.js'
import { useSecondTap } from '../hooks/useSecondTap.js'
import { useRecentPrecip } from '../hooks/useRecentPrecip.js'
import { useWalls } from '../hooks/useWalls.js'
import { useGuidebook } from '../hooks/useGuidebook.js'
import { useWallWatches } from '../hooks/useWallWatches.js'
import { useFeedbackList } from '../hooks/useFeedback.js'
import { DetailHeader } from '../components/DetailHeader.js'
import { DetailView, detailTabs, type DetailTab } from '../components/DetailView.js'
import { dayIsDrawable, firstDrawableDay } from '../components/charts/hourlySeries.js'
import { defaultReadHour } from '../lib/hourlyDay.js'
import { ActionError, InlineError, Skeleton } from '../components/States.js'
import { PullToRefresh } from '../components/PullToRefresh.js'
import { RefreshRow } from '../components/RefreshButton.js'
import { useDrawTogether } from '../hooks/useDrawTogether.js'
import { triedOnce } from '../lib/firstTry.js'
import { usePageTitle } from '../hooks/usePageTitle.js'
import { DataAge } from '../components/DataAge.js'
import { Dock } from '../components/Dock.js'
import { Steady } from '../components/Steady.js'
import { SlimHeader } from '../components/SlimHeader.js'
import { alertsFailed, findToday } from '../lib/forecast.js'
import { conditionsAsOf, forecastAsOf, hourlyAsOf, localToday } from '../lib/asOf.js'
import { flipSource, flyFrom, type FlipRect } from '../lib/flip.js'
import { slimFigure } from '../lib/slimHeader.js'
import { useEdgeSwipeBack } from '../hooks/useEdgeSwipeBack.js'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion.js'
import { openingTabSettled, useTabUsage } from '../lib/usage.js'

const TAB_PANEL_ID = 'detail-tab-panel'
const FORECAST_TABS: ReadonlySet<DetailTab> = new Set(['overview', 'daily', 'hourly', 'precip'])

/**
 * `/location/:id` — a saved location, a screen you drill into from the list
 * (hybrid look, owner 2026-10-19). The app bar slides away as it opens
 * (`barGivesWay`) and the crag's tabs rise in a dock; back, or a swipe in from
 * the left edge in the installed app, returns to the list and the bar. The
 * Overview is headed by the full header; every other tab by the slim one,
 * which carries that tab's key figure.
 */

export function LocationDetail() {
  const navigate = useNavigate()
  const now = useNow()
  // A wall opens inside the Crag tab (`/location/:id/wall/:wallId`, the wall's `WallKey`).
  const { id, wallId } = useParams<{ id: string; wallId?: string }>()
  const inGuide = wallId !== undefined

  const location = useLocation(id)
  const forecast = useForecast(id)
  const alerts = useAlerts(id)
  const river = useRiverGauges(id, location.data?.known_crag)
  const conditions = useConditions(id, location.data?.is_climbing_location)
  const hourly = useHourly(id)
  const recentPrecip = useRecentPrecip(id)
  const rainNow = useRainNow()
  const walls = useWalls(id, location.data?.is_climbing_location)
  const guidebook = useGuidebook(id, location.data?.is_climbing_location)
  const watches = useWallWatches(id, location.data?.is_climbing_location)
  const [searchParams, setSearchParams] = useSearchParams()
  // The Walls card's day rides in the URL (`?day=`), so a wall's page and its
  // way back read the same day. Anything but a date is the crag's today.
  const dayParam = searchParams.get('day')
  const wallDay = dayParam !== null && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : null

  // The tabs live here rather than inside `DetailView` because the header band
  // draws them and the panel shows them. `?tab=` is how other screens link
  // in — a wall's way up to Crag (`cragTabPath`), a trip day's "Hourly ›" to
  // Hourly. A `rock` from before #713 (a saved tab, an old link) opens Crag. Without one it is the reader's saved tab (`usePreferences`,
  // loaded by the signed-in shell), else Overview. Only the opening tab:
  // once the reader picks one, `picked` holds it. **The opening tab is worked
  // out on every render, not once at mount**: on a reload or a deep link the
  // preferences are still loading when this mounts, and reading them once
  // would open Overview whatever was saved. A city asking for Crag falls back
  // to Overview below, like any tab it does not offer.
  const prefs = usePreferences().data
  const preferred = prefs?.default_tab ?? null
  // Quoted in the score's reasons. Unknown while loading, and then unquoted
  // rather than the default range presented as the reader's.
  const range = prefs === undefined ? null : draftFromPreferences(prefs)
  const [picked, setTab] = useState<DetailTab | null>(null)
  const asked = detailTabOf(searchParams.get('tab')) ?? preferred
  const tab = inGuide ? 'crag' : picked ?? asked ?? 'overview'
  // `?date=` is a trip day's "Hourly ›" (`hourlyDayPath`); held only while drawable, as any pick is.
  const [selectedDate, setSelectedDate] = useState<string | null>(() => searchParams.get('date'))

  // The day Hourly opens on.
  //
  // **`firstDrawableDay`, not `days[0]`**: the window's first local day is
  // routinely the tail of a run that has already passed. **A picked day is
  // only kept while the window still covers it** — the window rolls forward as
  // runs are collected, and holding a day that dropped out leaves both charts
  // saying "no hourly forecast for this day".
  //
  // What the screen reads, from the crag's current day: an answer held past
  // midnight there never calls yesterday today (`lib/asOf.ts`).
  const hourlyData = useMemo(() => hourlyAsOf(hourly.data, now), [hourly.data, now])
  const conditionsData = useMemo(() => conditionsAsOf(conditions.data, now), [conditions.data, now])
  const today = localToday(now, hourlyData?.utc_offset_seconds ?? conditionsData?.readings?.utc_offset_seconds)
  const forecastData = useMemo(() => forecastAsOf(forecast.data, today), [forecast.data, today])
  const days = hourlyData?.days ?? []
  const stillDrawable =
    selectedDate !== null && days.some((d) => d.local_date === selectedDate && dayIsDrawable(d))
  const openDate = stillDrawable ? selectedDate : firstDrawableDay(days)

  // The hour Hourly's charts and header read. A scrub is held with its day, so
  // picking another day falls back to that day's default rather than to an
  // hour the new day does not have.
  const [scrub, setScrub] = useState<{ date: string; ms: number } | null>(null)
  const readMs =
    hourly.data === undefined || openDate === null
      ? null
      : scrub !== null && scrub.date === openDate
        ? scrub.ms
        : defaultReadHour(hourly.data.hours, openDate, hourly.data.utc_offset_seconds, now)
  const onRead = useCallback(
    (ms: number) => {
      if (openDate !== null) setScrub({ date: openDate, ms })
    },
    [openDate],
  )

  // A city offers no Crag tab; a tab held from before the location
  // loaded must not point at one.
  const options = location.data === undefined ? null : detailTabs(location.data.is_climbing_location)
  const activeTab = options === null || options.some((o) => o.value === tab) ? tab : 'overview'
  const tabName = options?.find((o) => o.value === activeTab)?.label
  usePageTitle(location.data === undefined ? null : [location.data.name, tabName].filter((p) => p !== undefined).join(' · '))
  const tabSettled = openingTabSettled({
    locationLoaded: location.data !== undefined,
    tabChosen: inGuide || picked !== null || searchParams.get('tab') !== null,
    preferencesLoaded: prefs !== undefined,
  })
  useTabUsage(tabSettled ? activeTab : null)
  const rainGauges = useRainGauges(id, activeTab === 'precip')
  const visits = useVisits(id, activeTab === 'precip')
  const soil = useSoil(id, location.data?.known_crag, activeTab === 'precip')

  // Back names the section it returns to (`backTarget`); the phone's own back
  // still retraces history.
  const { state: routerState } = useRouterLocation()
  const backTo = backTarget({ route: 'location', fromMap: openedFromMap(routerState) }).to
  const backLabel = backTo === '/map' ? 'Map' : 'Conditions'
  const goBack = useCallback(() => void navigate(backTo), [navigate, backTo])
  useEdgeSwipeBack(goBack)

  // The switcher across the top swaps one saved place for the next in place:
  // a replace, so back still leaves for where the first was opened from, and
  // the open tab rides in the URL, whether it came from one or was picked. The content swipes in from the side
  // moved toward.
  const savedQuery = useLocations()
  const saved = savedQuery.data
  const places =
    saved === undefined || location.data === undefined
      ? null
      : switcherOptions(saved, location.data, recentOf(routerState))
  const crags: CragChoice | null =
    places === null || id === undefined
      ? null
      : {
          options: places,
          active: id,
          onChange: (next) => {
            const order = places.map((o) => o.id)
            const direction = swipeDirection(order, id, next)
            void navigate(detailTabPath(next, activeTab), {
              replace: true,
              state: switchState(routerState, direction, order),
            })
          },
        }
  const swipe = swipeOf(routerState)

  // The day score flies between the Overview's hero and the slim header: where
  // it stood is read before the tab changes, and played from after it has.
  const reduced = usePrefersReducedMotion()
  const flight = useRef<FlipRect | null>(null)
  const changeTab = useCallback(
    (next: DetailTab) => {
      flight.current = flipSource('score')
      setTab(next)
      // Off a wall, another tab is the crag's own screen again.
      if (inGuide && id !== undefined) void navigate(detailTabPath(id, next))
    },
    [inGuide, id, navigate],
  )
  useLayoutEffect(() => {
    flyFrom('score', flight.current, reduced)
    flight.current = null
  }, [activeTab, reduced])

  // The wall page is the Crag tab's own level, so the feedback list is asked only there.
  const feedback = useFeedbackList(inGuide)
  const pickWallDay = useCallback(
    (ymd: string | null) =>
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          if (ymd === null) next.delete('day')
          else next.set('day', ymd)
          return next
        },
        { replace: true },
      ),
    [setSearchParams],
  )

  const remove = useDeleteLocation()
  const removingHere = remove.variables === id
  // The crag on screen when the delete answers, which the switcher may have
  // changed since it was sent: only the removed crag's own screen has to close.
  const openId = useRef(id)
  useLayoutEffect(() => {
    openId.current = id
  }, [id])

  const onDelete = useCallback(() => {
    if (id === undefined) return
    remove.mutate(id, {
      onSuccess: () => {
        if (openId.current === id) void navigate('/', { replace: true })
      },
    })
  }, [id, remove, navigate])
  const removeTap = useSecondTap(`${id ?? ''}/${activeTab}`, onDelete)

  // What sits under the tab waits for the tab: drawn first, Remove slid down the screen as each card above it arrived.
  const belowReady = useDrawTogether(
    triedOnce(location) &&
      triedOnce(hourly) &&
      triedOnce(alerts) &&
      (location.data?.is_climbing_location === true ? triedOnce(conditions) : triedOnce(forecast)) &&
      (activeTab !== 'daily' || triedOnce(forecast)) &&
      (activeTab !== 'precip' || (triedOnce(recentPrecip) && triedOnce(rainGauges))) &&
      (activeTab !== 'crag' || triedOnce(guidebook)),
  )

  // When the runs behind the readings and charts were last confirmed current —
  // the stalest of them, never this client's own fetch time.
  const age = hourly.data === undefined ? null : formatRunAge(hourly.data, now)

  const content = location.isPending ? (
    <Skeleton height={200} />
  ) : location.isLoadingError ? (
    <InlineError message="Couldn't load this location." onRetry={() => void location.refetch()} />
  ) : (
    <>
      <DetailView
        isClimbingLocation={location.data.is_climbing_location}
        rangeF={range === null ? null : { low: range.lowF, high: range.highF }}
        forecast={{
          data: forecastData,
          isPending: forecast.isPending,
          isError: forecast.isLoadingError,
          refetch: () => void forecast.refetch(),
        }}
        alerts={{ data: alerts.data, isError: alertsFailed(alerts) }}
        river={{ data: river.data, isError: river.isLoadingError }}
        conditions={{
          data: conditionsData,
          isPending: conditions.isPending,
          isError: conditions.isLoadingError,
          refetch: () => void conditions.refetch(),
          failureCount: conditions.failureCount,
        }}
        hourly={{
          data: hourlyData,
          isPending: hourly.isPending,
          isError: hourly.isLoadingError,
          refetch: () => void hourly.refetch(),
          tabs: {
            active: activeTab,
            onTabChange: changeTab,
            selectedDate: openDate,
            onSelectDate: setSelectedDate,
            readMs,
            onRead,
            panelId: TAB_PANEL_ID,
          },
        }}
        recentPrecip={{
          data: recentPrecip.data,
          isPending: recentPrecip.isPending,
          isError: recentPrecip.isLoadingError,
          refetch: () => void recentPrecip.refetch(),
        }}
        visits={{ data: visits.data, isError: visits.isLoadingError }}
        soil={{ data: soil.data, isPending: soil.isPending, isError: soil.isLoadingError, refetch: () => void soil.refetch() }}
        rainGauges={{
          data: rainGauges.data,
          isPending: rainGauges.isPending,
          isError: rainGauges.isLoadingError,
          refetch: () => void rainGauges.refetch(),
        }}
        rainNow={rainNow.data}
        walls={walls.data}
        location={location.data}
        crag={{
          locationId: id ?? '',
          guidebook: { data: guidebook.data, isPending: guidebook.isPending, isError: guidebook.isLoadingError },
          watched: watches.isLoadingError ? null : watches.data,
          feedback: {
            data: feedback.data,
            isPending: feedback.isPending,
            isError: feedback.isLoadingError,
            refetch: () => void feedback.refetch(),
          },
          day: wallDay,
          onPickDay: pickWallDay,
          openWall: wallId ?? null,
          onOpenWall: (key) => {
            if (id !== undefined) void navigate(wallPath(id, key, wallDay ?? undefined))
          },
          onUp: () => {
            if (id !== undefined) void navigate(cragTabPath(id, wallDay ?? undefined))
          },
        }}
        {...(prefs === undefined ? {} : { climbHours: effectiveClimbHours(prefs) })}
      />

      {/* Outside the tab's panel: the panel's cards pour in by their order in it. */}
      {belowReady && FORECAST_TABS.has(activeTab) ? <RefreshRow age={age} /> : null}

      {/*
        Unsave. A save flow without one is a trap — a mistyped search result
        would be permanent. "Edit crag" changes the rock type, not the place.

        Two taps rather than a `window.confirm`: a native dialog is a separate
        surface the app cannot style, and on iOS an installed PWA renders it
        over the whole screen for a one-word decision.
      */}
      {/* The crag's own actions belong to the crag, not to one of its walls. */}
      {inGuide || !belowReady ? null : (
        <>
          {remove.isError && removingHere ? <ActionError message="Couldn't remove this location." /> : null}
          {/* One row: stacked, the two text buttons and their tap padding were a band of empty space. */}
          <div style={{ ...row(spacing.cellPad), justifyContent: 'center', flexWrap: 'wrap' }}>
            {location.data.is_climbing_location && id !== undefined ? (
              <button
                type="button"
                style={{
                  ...bareButton,
                  ...typeV2.factLabel,
                  width: 'auto',
                  padding: `${spacing.cellPad}px ${spacing.sectionGap}px`,
                }}
                onClick={() => void navigate(`/feedback?location=${encodeURIComponent(id)}`)}
              >
                Check this forecast
              </button>
            ) : null}
            {/* A known crag's rock type is locked, so its editor would have nothing to change. */}
            {location.data.is_climbing_location && !rockLocked(location.data) && id !== undefined ? (
              <button
                type="button"
                style={{
                  ...bareButton,
                  ...typeV2.factLabel,
                  width: 'auto',
                  padding: `${spacing.cellPad}px ${spacing.sectionGap}px`,
                }}
                onClick={() => void navigate(editPath(id))}
              >
                Edit crag
              </button>
            ) : null}
            <button
              type="button"
              style={{
                ...bareButton,
                ...typeV2.factLabel,
                color: colors.poor,
                width: 'auto',
                padding: `${spacing.cellPad}px ${spacing.sectionGap}px`,
              }}
              onClick={removeTap.tap}
              disabled={remove.isPending}
            >
              {/* It goes back by itself after a few seconds, so it holds its width: nothing beside it moves. */}
              <Steady widest="Tap again to remove">
                {remove.isPending && removingHere ? 'Removing…' : removeTap.armed ? 'Tap again to remove' : 'Remove location'}
              </Steady>
            </button>
          </div>
        </>
      )}
    </>
  )

  return (
    <main style={{ display: 'flex', flexDirection: 'column', flex: 1, position: 'relative' }}>
      {/* The forecast tabs pull to refresh (owner, 2026-10-01); Crag is
          reference, with nothing a refetch would change. */}
      <PullToRefresh enabled={FORECAST_TABS.has(activeTab)} freshness={age}>
      {activeTab === 'overview' || location.data === undefined ? (
        <DetailHeader
          heading={{ eyebrow: null, title: null, meta: null }}
          back={{ label: backLabel, onBack: goBack }}
          crags={crags}
          feedbackLocationId={id ?? null}
          tabs={null}
        />
      ) : (
        <SlimHeader
          name={location.data.name}
          tab={activeTab}
          figure={slimFigure(activeTab, {
            isClimbingLocation: location.data.is_climbing_location,
            forecast: forecastData,
            todayDate: findToday(forecastData)?.forecast_date ?? null,
            // The same day readings the Daily rows score from.
            readings:
              location.data.is_climbing_location && hourly.data !== undefined
                ? {
                    days: hourly.data.readings?.days ?? [],
                    utcOffsetSeconds: hourly.data.utc_offset_seconds,
                  }
                : null,
            hours: hourly.data?.hours ?? [],
            selectedDate: openDate,
            readMs,
            hourReadings: location.data.is_climbing_location ? (hourly.data?.readings?.hours ?? []) : [],
            utcOffsetSeconds: hourly.data?.utc_offset_seconds ?? null,
            nowMs: now,
          })}
          back={{ label: backLabel, onBack: goBack }}
          crags={crags}
          // A saved place's switcher lists at least itself once `useLocations` answers, so the name
          // stays hidden while it loads; a failed list has no switcher, and then the name prints.
          nameInSwitcher={crags !== null || savedQuery.isPending}
          feedbackLocationId={id ?? null}
        />
      )}
      <div
        key={id}
        className={swipe === null ? undefined : 'wt6-swipe'}
        style={
          {
            ...stack(spacing.listGapLg),
            padding: `${spacing.sectionGap}px`,
            paddingBottom: navClearance,
            ...(swipe === null ? {} : { '--swipe-dx': `${swipe * motion.swipePx}px` }),
          } as CSSProperties
        }
      >
        <DataAge />
        {content}
      </div>
      </PullToRefresh>
      {/* Outside the pull: a fixed element inside a transformed one is fixed to it, not to the screen. */}
      {options === null ? null : (
        <Dock tabs={{ options, active: activeTab, onChange: changeTab, panelId: TAB_PANEL_ID }} />
      )}
    </main>
  )
}

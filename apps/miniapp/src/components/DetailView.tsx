import type { ReactNode } from 'react'
import { spacing } from '@weatherteam6/design/tokens'
import type {
  ClimbHours,
  DetailTabKey,
  Conditions,
  Feedback,
  ForecastSnapshot,
  Guidebook,
  HourlySeries,
  Location,
  RangeF,
  RainNow,
  RainGaugeReadings,
  RecentPrecip,
  RiverGaugeReading,
  SoilReading,
  Visit,
  Wall,
  WallKey,
  WeatherAlert,
} from '@weatherteam6/types'
import { RiverOverviewLines } from './RiverGauge.js'
import { CLIMB_HOURS_DEFAULT, GUIDEBOOK_SOURCE_LABEL, modelName, RECENT_PRECIP_SOURCE_LABEL, SUN_WALLS_SOURCE_LABEL, riverGaugesFor, soilStationFor, sunWallsFor, placeClockOf, placeClockOrNull, offsetSecondsAt } from '@weatherteam6/types'
import { type } from '../theme/tokens.css.js'
import { stack } from '../theme/styles.js'
import { alertsUnchecked, findToday, forecastSourceLabel } from '../lib/forecast.js'
import { useNow } from '../hooks/useNow.js'
import { AlertBanner } from './Alerts.js'
import { SourcesFooter, type SourceEntry } from './SourcesFooter.js'
import { formatTickDate, localDateString } from '../lib/logbook.js'
import { cragWalls, dampOnDay, findCragWall } from '../lib/cragWalls.js'
import { localYmd } from '../lib/sunOnWall.js'
import { dayOffsetSeconds } from '../lib/daylight.js'
import { InlineError, Skeleton } from './States.js'
import { DailyList } from './DailyList.js'
import { LocationIdentity } from './LocationIdentity.js'
import { CragTab } from './CragTab.js'
import { WallPage } from './WallPage.js'
import type { HeaderTab } from './DetailHeader.js'
import { OverviewTab } from './OverviewTab.js'
import { PrecipTab } from './PrecipTab.js'
import type { GaugeQuery } from './GaugesCard.js'
import { HourlyDay } from './HourlyDay.js'
import { dayIsDrawable } from './charts/hourlySeries.js'
import { TEMP_VIEW_H } from './charts/chartStyle.js'

/**
 * The detail screen's body: **Overview, Daily, Hourly, Precip, Rock and Crag tabs**,
 * from the WT6 Figma "V2" page, with the alert banner above them and the
 * sources footer below. The header band and its tab bar are the route's
 * (`DetailHeader`), because back has to be able to change the tab.
 *
 * - **Overview** — the crag's name and the hour's score, then a card per
 *   section (`OverviewTab`), built to the hybrid mockup (owner, 2026-10-19).
 * - **Daily** — the seven days as tinted rows, built to its V2 frame.
 * - **Hourly** — the open day hour by hour, built like Today: a hero for the
 *   hour read, one slide across the score bar and its lanes, and tiles for that
 *   hour (`HourlyDay`, owner 2026-12-09).
 * - **Precip** — the past week's precipitation: its total, its events and a
 *   bar per day, from the Figma "Precipitation history" frame. Every saved
 *   location has one; a city had rain too.
 * - **Crag** — the rock and the walls (`CragTab`, #713): what the rock is,
 *   its drying and condensation, every wall at the crag (each opening its
 *   page, `WallPage`), how it formed and climbs, rain and sun, how to look
 *   after it, and the identity block (aspect, angle, rain station) last.
 *
 * A city has no Crag tab: it has no rock and no walls, and the header already
 * carries its elevation and coordinates.
 *
 * What stays outside the tabs, and why it is not a layout preference: the alert
 * banner is above everything, always (§7 rule 5), and a tab is a place a reader
 * can be standing when a warning arrives. The sources footer makes a claim
 * about the whole location, not about one view of it.
 *
 * **Without hourly data there are no tabs**: it shows the seven
 * days — the Daily tab without a pager.
 *
 * Sections fail independently. A location whose alerts call failed still shows
 * its weather; the screen is never a whole-screen error takeover (§5).
 */

export type DetailViewProps = {
  isClimbingLocation: boolean
  /** The reader's temperature range, for the score's reasons. Null while it loads. */
  rangeF?: RangeF
  forecast: {
    data: ForecastSnapshot[] | undefined
    isPending: boolean
    isError: boolean
    refetch: () => void
  }
  alerts?: {
    data: WeatherAlert[] | undefined
    isError: boolean
  }
  /**
   * The crag's river gauges (`RIVER_GAUGES`): a card on Rock, and a line on
   * Overview only when a river is above its spot's line or has no reading.
   * Optional only so a test can render without it; `LocationDetail` always passes it.
   */
  river?: {
    data: RiverGaugeReading[] | undefined
    isError: boolean
  }
  conditions?: {
    /** A 200 with `data: null` is the documented "no row for today" answer, not an error (§5). */
    data: Conditions | null | undefined
    isPending: boolean
    isError: boolean
    refetch: () => void
    failureCount?: number
  }
  /**
   * The hourly run **and the tabs that reach it**, which are one feature and
   * are therefore one prop.
   *
   * Optional only so a test can render without it; `LocationDetail` always passes it. Nested rather than side by side because the
   * two states that make sense are both-or-neither: hourly data with no tabs
   * would render no charts at all, silently, and tabs with no hourly data would
   * offer tabs that can never have anything in them.
   */
  hourly?: {
    data: HourlySeries | undefined
    isPending: boolean
    isError: boolean
    refetch: () => void
    /**
     * The open tab and the day open inside Hourly, held by the route — back is
     * a per-route control (§2), so the route has to know which tab it is on.
     */
    tabs: {
      active: DetailTab
      onTabChange: (tab: DetailTab) => void
      /** `null` until a day is picked, and when no day in the window is drawable. */
      selectedDate: string | null
      onSelectDate: (localDate: string) => void
      /** The hour Hourly has open, epoch ms, and the slim header with it. */
      readMs: number | null
      onRead: (ms: number) => void
      /** The id the header's tabs point `aria-controls` at. */
      panelId: string
    }
  }
  /**
   * The past week's precipitation, for the Precip tab and the drying card.
   * Optional only so a test can render without it; `LocationDetail` always passes it.
   */
  recentPrecip?: {
    data: RecentPrecip | undefined
    isPending: boolean
    isError: boolean
    refetch: () => void
  }
  /**
   * The rain gauges near the place (#479), for the Precip tab. Asked only while
   * that tab is open. Optional only so a test can render without it.
   */
  rainGauges?: {
    data: RainGaugeReadings | undefined
    isPending: boolean
    isError: boolean
    refetch: () => void
  }
  /**
   * The reader's own visits here (#589), marked on the Precip tab's Gauges
   * card. Asked only while that tab is open. Optional only so a test can render without it.
   */
  visits?: { data: Visit[] | undefined; isError: boolean }
  /**
   * The soil station's reading (#589: NOAA, or Wisconet at Devil's Lake), the Gauges card's Ground tab. Asked
   * only while the Precip tab is open, for a crag in `SOIL_STATIONS`. Optional only so a test can render without it.
   */
  soil?: GaugeQuery<SoilReading | null>
  /** Radar's rain at every saved place (#313); `undefined` while loading or failed, which says nothing. */
  rainNow?: RainNow | null
  /** The reader's own walls, listed in the Crag tab's Walls card as Yours. Optional only so a test can render without it; `LocationDetail` always passes it. */
  walls?: readonly Wall[]
  /** The saved row behind this screen, for the Crag tab. Optional only so a test can render without it; `LocationDetail` always passes it. */
  location?: Location
  /** The Crag tab's walls and the open wall page. Optional only so a test can render without it; `LocationDetail` always passes it. */
  crag?: CragWallsInput
  /** The reader's climbing hours, the window a wall's damp is read over. The default until preferences load. */
  climbHours?: ClimbHours
}

export type CragWallsInput = {
  locationId: string
  /** The OpenBeta snapshot: `undefined` while loading, `null` when this crag has none. */
  guidebook: { data: Guidebook | null | undefined; isPending: boolean; isError: boolean }
  /** The reader's watched walls: `undefined` while loading, `null` when they failed. */
  watched: readonly WallKey[] | null | undefined
  feedback: { data: Feedback[] | undefined; isPending: boolean; isError: boolean; refetch: () => void }
  /** The day the Walls card picked, `YYYY-MM-DD`; null is the crag's today. */
  day: string | null
  onPickDay: (ymd: string | null) => void
  /** The wall the URL opened (a `WallKey`, or a bare OpenBeta id from an older link); null on the list. */
  openWall: string | null
  onOpenWall: (key: WallKey) => void
  onUp: () => void
}

/** The Next 7 days card's height (the V2 frame's 685), held open while the forecast loads on the Daily tab. */
const DAILY_H = 685

export type DetailTab = DetailTabKey

/**
 * The tabs a location offers. A city gets no Rock or Crag — there is nothing
 * of either to show, and a tab that opens onto an empty panel is a promise the
 * screen cannot keep.
 */
export function detailTabs(isClimbingLocation: boolean): readonly HeaderTab<DetailTab>[] {
  const all: HeaderTab<DetailTab>[] = [
    // A crag's first tab is Today (owner, 2026-12-08, WT6 UI Fix version K): now and this one day. A city keeps Overview.
    { value: 'overview', label: isClimbingLocation ? 'Today' : 'Overview' },
    { value: 'daily', label: 'Daily' },
    { value: 'hourly', label: 'Hourly' },
    { value: 'precip', label: 'Precip' },
  ]
  if (isClimbingLocation) all.push({ value: 'crag', label: 'Crag' })
  return all
}

/**
 * What tapping a day does: select that day, **then** open Hourly.
 *
 * A named function rather than an inline arrow because the order is the whole
 * behaviour. Switching the tab without setting the date lands the reader on
 * whichever day Hourly was already showing — which looks exactly like the
 * drill-down working, and is not. The test environment has no DOM, so an
 * inline arrow would be reachable by nothing.
 */
export function openDayInHourly(
  tabs: NonNullable<DetailViewProps['hourly']>['tabs'],
  localDate: string,
): void {
  tabs.onSelectDate(localDate)
  tabs.onTabChange('hourly')
}

export function DetailView({
  isClimbingLocation,
  rangeF = null,
  forecast,
  alerts,
  river,
  conditions,
  hourly,
  recentPrecip,
  rainGauges,
  visits,
  soil,
  rainNow,
  walls,
  location,
  crag,
  climbHours = CLIMB_HOURS_DEFAULT,
}: DetailViewProps) {
  const now = useNow()
  const showScore = isClimbingLocation
  const activeAlertCount = alerts?.data?.length ?? 0
  const tabs = hourly?.tabs
  // Without hourly data there are no tabs: the seven days alone.
  const active: DetailTab | null = tabs?.active ?? null

  // Which days open a drill-down. **Driven by `days[]`, not by the rows
  // themselves**: a forecast row exists for all seven days whatever the hourly
  // models reached, so tapping one the ensemble never covered would open two
  // empty charts.
  //
  // **Computed only once a response has arrived.** The set also tells
  // `DailyList` to say "days without an hour-by-hour forecast can't be opened"
  // — a statement about the forecast. An empty set derived from a request still
  // in flight, or one that failed, turns a spinner or a network error into that
  // same confident claim (defect class 2).
  const hourlyDays = hourly?.data?.days
  const drawableDates =
    hourlyDays === undefined
      ? undefined
      : new Set(hourlyDays.filter(dayIsDrawable).map((d) => d.local_date))

  const sunWalls = sunWallsFor(location?.known_crag)
  // The model whose sunshine the Sun card and Daily's sun lines read, from the
  // response — and only once one hour of it was answered: a run stored before
  // sunshine was fetched names nothing (defect class 3).
  const sky = hourly?.data?.sky
  const sunshineModel = sky?.model == null || !(sky.sun ?? []).some((h) => h.sun_min !== null) ? null : sky.model

  const sources: SourceEntry[] = [
    { label: 'Forecast', value: forecastSourceLabel(forecast.data) },
    // The Precip tab and the Overview's last rain read this, from a different
    // Open-Meteo call than the drying model's own rainfall. Named once it
    // arrived.
    { label: 'Precip', value: recentPrecip?.data === undefined ? null : RECENT_PRECIP_SOURCE_LABEL },
    // Only claim NWS when an alert is actually being shown. An empty result is
    // not "NWS says no alerts": the table is filled by a cron, so empty can
    // equally mean NWS was never asked.
    { label: 'Alerts', value: activeAlertCount > 0 ? 'NWS' : null },
    // Named only once a crag came back: a location with no guidebook, or one
    // still loading, has shown nothing of OpenBeta's.
    {
      label: 'Crag',
      value:
        crag?.guidebook.data == null
          ? null
          : `${GUIDEBOOK_SOURCE_LABEL}, ${formatTickDate(crag.guidebook.data.snapshot_date)}`,
    },
    // The Crag tab's Walls card: committed skylines, so named
    // whenever the card can show, with the date the lidar was read.
    { label: 'Sunshine', value: sunshineModel === null ? null : `${modelName(sunshineModel)} via Open-Meteo` },
    // What the skyline leaves out, moved here from under the Walls card (variant B, owner 2026-11-29).
    {
      label: 'Sun',
      value:
        sunWalls === null
          ? null
          : `${SUN_WALLS_SOURCE_LABEL}, read ${formatTickDate(sunWalls.computed)}. Hills and ridges only: trees and overhangs are not modelled. ` +
            'Each face carries the nearest OpenBeta wall’s name, which can be off. Times to the nearest 5 minutes.',
    },
    // Named only once a gauge answered with a reading: an empty answer showed nothing of USGS's.
    // Named only once the station answered with soil: a failed read showed nothing of its network's.
    {
      label: 'Ground',
      value:
        soilStationFor(location?.known_crag) !== null && soil?.data != null && soil.data.points.length > 0
          ? `${soil.data.station.network === 'wisconet' ? 'Wisconet' : 'NOAA USCRN'} ${soil.data.station.name}`
          : null,
    },
    {
      label: 'River',
      value: river?.data?.some((r) => r.points.length > 0) === true ? 'USGS Water Data, provisional' : null,
    },
  ]

  const utcOffsetSeconds = placeClockOrNull(hourly?.data)
  // The Overview carries a gauge only when it is above its line or has no
  // reading (owner, 2026-11-09). A failed request shows too: nothing there
  // would read as "low enough".
  const riverOverview: ReactNode =
    river === undefined
      ? null
      : river.isError
        ? <InlineError message="Couldn't load the river gauge." />
        : river.data === undefined
          ? null
          : <RiverOverviewLines readings={river.data} nowMs={now} utcOffsetSeconds={utcOffsetSeconds} />

  // The day scores the Daily rows wear — only for a scored location, and only
  // once `/hourly` has answered; until then the rows carry no pill.
  const dayReadings =
    showScore && hourly?.data !== undefined
      ? {
          days: hourly.data.readings?.days ?? [],
          utcOffsetSeconds: placeClockOf(hourly.data),
        }
      : null

  const daily =
    forecast.isPending ? (
      <Skeleton height={DAILY_H} />
    ) : forecast.isError ? (
      <InlineError message="Couldn't load the forecast." onRetry={forecast.refetch} />
    ) : forecast.data === undefined || forecast.data.length === 0 ? null : (
      <>
        <DailyList
          days={forecast.data}
          readings={dayReadings}
          hours={hourly?.data?.hours ?? []}
          sky={hourly?.data?.sky?.days ?? []}
          series={dayReadings === null ? null : (hourly?.data ?? null)}
          climbHours={climbHours}
          {...(tabs === undefined || drawableDates === undefined
            ? {}
            : {
                onSelectDay: (localDate: string) => openDayInHourly(tabs, localDate),
                drawableDates,
              })}
        />
        {/* The rows' score pills and rain chances come from the hourly run. */}
        {hourly?.isError === true ? (
          <InlineError message="Couldn't load the hour-by-hour forecast." onRetry={hourly.refetch} />
        ) : null}
      </>
    )

  let panel: ReactNode
  if (active === null) {
    panel = daily
  } else if (active === 'overview') {
    panel =
      hourly === undefined || tabs === undefined ? null : (
        <OverviewTab
          todayDate={findToday(forecast.data)?.forecast_date ?? null}
          isClimbingLocation={showScore}
          location={location}
          forecast={forecast}
          conditions={showScore ? conditions : undefined}
          hourly={hourly}
          recentPrecip={recentPrecip?.data}
          rainNow={rainNow}
          rangeF={rangeF}
          drawableDates={drawableDates}
          onOpenDay={(localDate) => openDayInHourly(tabs, localDate)}
          onOpenTab={(tab) => tabs.onTabChange(tab)}
          climbHours={climbHours}
        />
      )
  } else if (active === 'daily') {
    panel = daily
  } else if (active === 'hourly') {
    /*
      The charts fail on their own. `/hourly/:id` takes the cold path — six
      deterministic models and 143 ensemble members — for any location not
      collected since the last `collect-runs`, so this is the slowest query on
      the screen and must not hold up the rest of it.
    */
    panel =
      hourly === undefined ? null : hourly.isPending ? (
        <Skeleton height={TEMP_VIEW_H} />
      ) : hourly.isError ? (
        <InlineError message="Couldn't load the hourly forecast." onRetry={hourly.refetch} />
      ) : hourly.data === undefined ? null : tabs === undefined || tabs.selectedDate === null ? (
        // The response arrived and said the ensemble reached none of these
        // days — distinct from a failed request, which is the branch above.
        <p style={type.bodyMd}>No hour-by-hour forecast for this location yet.</p>
      ) : (
        <HourlyDay
          series={hourly.data}
          selectedDate={tabs.selectedDate}
          onSelectDate={tabs.onSelectDate}
          readMs={tabs.readMs}
          onRead={tabs.onRead}
          showScore={showScore}
          climbHours={climbHours}
          rangeF={rangeF}
        />
      )
  } else if (active === 'precip') {
    panel =
      recentPrecip === undefined ? null : (
        <PrecipTab
          recent={recentPrecip}
          {...(rainGauges === undefined ? {} : { gauges: rainGauges })}
          {...(river === undefined || riverGaugesFor(location?.known_crag).length === 0 ? {} : { river })}
          {...(visits === undefined ? {} : { visits })}
          {...(soil === undefined || soilStationFor(location?.known_crag) === null ? {} : { soil })}
          isClimbingLocation={showScore}
          rockType={location?.rock_type ?? null}
          hours={hourly?.data?.hours ?? []}
          utcOffsetSeconds={utcOffsetSeconds}
          {...(showScore && hourly?.data !== undefined
            ? { rock: { readings: hourly.data.readings, utcOffsetSeconds: placeClockOf(hourly.data) } }
            : {})}
        />
      )
  } else {
    // Crag: the walls list, or one wall's page when the URL names a wall.
    const today =
      findToday(forecast.data)?.forecast_date ??
      (sunWalls === null ? localDateString(now) : localYmd(now, sunWalls.time_zone))
    const day = crag?.day ?? today
    const ownSettled = walls !== undefined
    const list =
      crag === undefined || !ownSettled || crag.guidebook.isPending
        ? null
        : cragWalls({ sunWalls, guidebook: crag.guidebook.isError ? undefined : crag.guidebook.data, own: walls })
    const readings = showScore ? hourly?.data?.readings : undefined
    // `undefined` while `/hourly` loads; null once it answered with no readings.
    const damp =
      hourly?.data === undefined
        ? undefined
        : dampOnDay(readings === undefined ? null : readings, day, placeClockOf(hourly.data), climbHours)
    if (crag !== undefined && crag.openWall !== null) {
      panel =
        list === null ? (
          <Skeleton height={200} />
        ) : (
          <WallPage
            locationId={crag.locationId}
            wall={findCragWall(list, crag.openWall)}
            sunWalls={sunWalls}
            day={day}
            damp={damp}
            watched={crag.watched}
            feedback={crag.feedback}
            onUp={crag.onUp}
          />
        )
    } else {
      panel = (
        <CragTab
          rockType={location?.rock_type ?? null}
          guidebook={crag === undefined || crag.guidebook.isError ? null : crag.guidebook.data}
          sky={
            crag === undefined || location === undefined
              ? null
              : {
                  lat: location.lat,
                  lon: location.lon,
                  // The picked day's own offset: across a DST change it is not today's.
                  utcOffsetSeconds:
                    utcOffsetSeconds === null
                      ? null
                      : dayOffsetSeconds(day, {
                          timeZone: sunWalls?.time_zone ?? location.timezone ?? hourly?.data?.time_zone ?? null,
                          hours: hourly?.data?.hours ?? [],
                          today,
                          todayOffsetSeconds: offsetSecondsAt(now, utcOffsetSeconds),
                        }),
                  nowMs: now,
                  today,
                  day,
                  onPickDay: (ymd) => crag.onPickDay(ymd === today ? null : ymd),
                }
          }
          walls={
            crag === undefined || list === null
              ? null
              : {
                  locationId: crag.locationId,
                  walls: list,
                  sunWalls,
                  day,
                  watched: crag.watched,
                  dampFor: damp ?? null,
                  guidebookFailed: crag.guidebook.isError,
                  onOpen: crag.onOpenWall,
                }
          }
          identity={location === undefined ? null : <LocationIdentity location={location} condensed={false} />}
        />
      )
    }
  }

  return (
    <div style={stack(spacing.listGapLg)}>
      {alerts?.isError === true ? (
        // Alerts outrank everything (§7 rule 5), so their absence must be
        // visible rather than looking like "no alerts".
        <InlineError message="Couldn't load alerts." />
      ) : alerts?.data === undefined ? null : (
        <AlertBanner
          alerts={alerts.data}
          unchecked={alertsUnchecked(location?.alerts_checked_at, now)}
          utcOffsetSeconds={utcOffsetSeconds}
          now={now}
        />
      )}

      {active === 'overview' ? riverOverview : null}

      {/*
        Without tabs this is a plain wrapper: no id and no role. A
        `tabpanel` with no tablist is a lie about the page structure to a screen
        reader. Keyed on the tab, so a tab's cards pour in each time it opens.
      */}
      <div
        key={active ?? 'days'}
        className="wt6-pour"
        {...(tabs === undefined ? {} : { id: tabs.panelId, role: 'tabpanel' })}
        style={stack(spacing.listGapLg)}
      >
        {panel}
      </div>

      <SourcesFooter sources={sources} />
    </div>
  )
}

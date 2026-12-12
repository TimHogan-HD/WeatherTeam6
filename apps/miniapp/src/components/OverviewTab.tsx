import type { CSSProperties, ReactNode } from 'react'
import { colorsV2 } from '@weatherteam6/design/tokens'
import {
  DRYNESS_LABEL,
  EM_DASH,
  formatElevationFt,
  formatHumidity,
  formatLocalHour,
  formatPrecipIn,
  formatTempF,
  kmhToMph,
  knownScoreLimits,
  modelName,
  rainNowIsCurrent,
  rainNowKind,
  readingNow,
  seamlessModelName,
  skyDayIcon,
  summarizeReadings,
  stripHours,
  type ClimbHours,
  type Conditions,
  type ForecastSnapshot,
  type HourlySeries,
  type Location,
  type RangeF,
  type ReadingsSummary,
  type RainNow,
  type RecentPrecip,
} from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton, sectionV2 } from '../theme/styles.js'
import { CardStack } from './CardStack.js'
import { formatTempDeg } from '../lib/format.js'
import { FLIP_ATTR } from '../lib/flip.js'
import { CRAG_FLY_ATTR } from '../lib/cragFly.js'
import { findToday } from '../lib/forecast.js'
import {
  chartWindow,
  dayChance,
  lastRainText,
  nextDays,
  nextLikelyRain,
  rainDueText,
  rainSplitShown,
  rainSplitText,
  shortDate,
  shortDay,
  shortSpan,
} from '../lib/overview.js'
import { formatSince, precipDays, precipSummary } from '../lib/precipHistory.js'
import { breakdownRows, type BreakdownRow } from '../lib/scoreBreakdown.js'
import { liveWindow, todayHours, todayVerdict } from '../lib/todayView.js'
import { wallDayPair, type WallDayPair } from '../lib/wallLine.js'
import { useNow } from '../hooks/useNow.js'
import { useNavigate } from '../hooks/useNavigate.js'
import { RainNowPill } from './RainNowPill.js'
import { RainSplitDots } from './RainSplitDots.js'
import { scoreRampColor } from './charts/chartStyle.js'
import { Sect } from './charts/liquid.js'
import { TodayChart } from './charts/TodayChart.js'
import { coordText } from './DetailHeader.js'
import { SkyIcon } from './Icons.js'
import { RollingFigure, usePreviousFigure } from './RollingFigure.js'
import { SCORE_EXPLAINER_PATH } from './ScoreExplainer.js'
import { InlineError, Skeleton } from './States.js'
import { BeforeYouGo, HourlyLink, PartsRow, WindowCard } from './TodaySections.js'
import { WallLineRow } from './WallSunShade.js'

/**
 * The Overview tab, named **Today at a crag** (owner, 2026-12-09, WT6 UI Fix
 * version K: "push this live"). A city keeps the 2026-10-29 layout: the hero,
 * Today, Next days, Right now.
 *
 * **At a crag: "should I go, and when?"** The hero shows one score, the hour
 * covering now ("Score at 2pm"), beside a verdict from the readings, then Rock,
 * Air, Wind and Rain now and the sun and shade walls line (#445). Below it:
 * Your window today (runs of hours named by their own cause, with a sun lane),
 * Best part of the day, Before you go, Why it is N (the causes, biggest first,
 * never a penalty size) and the link to Hourly over the sources line. No week:
 * the day's score and the next days are Daily's.
 *
 * **Open sections, not cards** (owner, 2026-11-23, #644 variant C): space and a
 * hairline set each section off.
 *
 * **Every reading comes from `/conditions`**, the response the list card
 * reads, so a crag never shows one reading there and another here; the charts
 * and the weather figures read `/hourly`. **Sections fail independently** (§5).
 * How the score works is on Profile, reached from Why it is N.
 */

export type OverviewTabProps = {
  /** `YYYY-MM-DD`, the row the server flagged `is_today`. `null` until the forecast arrives. */
  todayDate: string | null
  isClimbingLocation: boolean
  location: Location | undefined
  forecast: {
    data: ForecastSnapshot[] | undefined
    isPending: boolean
    isError: boolean
    refetch: () => void
  }
  conditions:
    | {
        data: Conditions | null | undefined
        isPending: boolean
        isError: boolean
        refetch: () => void
      }
    | undefined
  hourly: { data: HourlySeries | undefined; isPending: boolean; isError: boolean; refetch: () => void }
  /** The past week's precipitation, for last rain. `undefined` until it arrives or when it failed. */
  recentPrecip: RecentPrecip | undefined
  /** Radar's rain at every saved place (#313). `undefined` until it arrives or when it failed. */
  rainNow?: RainNow | null
  rangeF: RangeF
  /** Days the hourly charts can draw. `undefined` until `/hourly` answers. */
  drawableDates: ReadonlySet<string> | undefined
  onOpenDay: (localDate: string) => void
  /** Right now's figures open the tab that draws them; Today's last row opens Hourly. */
  onOpenTab: (tab: 'precip' | 'hourly') => void
  /** The reader's climbing hours: Today draws them plus one hour each side (`stripHours`). The default until preferences load. */
  climbHours?: ClimbHours
}

/** The hero sits on the ground with no hairline above it; the sections under it are `sectionV2`. */
const heroSect: CSSProperties = { padding: '4px 2px 0' }

/** A row in an open list: a hairline between rows, none above the first. */
function listRow(first: boolean): CSSProperties {
  return { borderTop: first ? 'none' : `1px solid ${colorsV2.line}` }
}

function Card({ title, aside, children }: { title: string; aside?: string | null; children: ReactNode }) {
  return (
    <section style={sectionV2}>
      <Sect title={title} aside={aside ?? null} />
      {children}
    </section>
  )
}

const mph = (kmh: number): number => Math.round(kmhToMph(kmh))

/** The hour's readings. Null without readings to read. */
type Now = {
  summary: ReadingsSummary
  dryness: string | null
  readingAt: string | null
  utcOffsetSeconds: number
  conditions: Conditions
}

function readNow(props: OverviewTabProps): Now | null {
  const data = props.conditions?.data
  if (data == null || data.readings === undefined) return null
  const r = data.readings
  const summary = summarizeReadings({
    utcOffsetSeconds: r.utc_offset_seconds,
    unavailableReason: r.unavailable_reason,
    reading: r.now,
    window: r.today?.window ?? null,
    rangeF: props.rangeF,
  })
  return {
    summary,
    dryness: summary.readings.find((f) => f.label === DRYNESS_LABEL)?.value ?? null,
    readingAt: r.now?.valid_at ?? null,
    utcOffsetSeconds: r.utc_offset_seconds,
    conditions: data,
  }
}

/** The hero: the crag's name, the hour's score large, four readings beside it, and the breakdown under it. */
function Hero({ props, now }: { props: OverviewTabProps; now: Now | null }) {
  const clock = useNow()
  const { location, hourly, recentPrecip, forecast } = props
  const hour = hourly.data === undefined ? null : readingNow(hourly.data.hours, clock)
  const name = location?.name ?? null
  // Radar's word on rain falling now (#313); it does not wait on conditions or alerts.
  const rain =
    location === undefined ? null : (
      <RainNowPill
        rainNow={props.rainNow}
        locationId={location.id}
        utcOffsetSeconds={props.conditions?.data?.readings?.utc_offset_seconds ?? hourly.data?.utc_offset_seconds ?? null}
        size="hero"
        precipKind={props.conditions?.data?.readings?.now?.precip_kind}
      />
    )

  const summary = recentPrecip === undefined ? null : precipSummary(recentPrecip, clock)
  const lastRain = summary === null || recentPrecip === undefined ? null : lastRainText(summary, precipDays(recentPrecip.hours).length)
  // Rain on its way can already read Wet (#402); it is not said while rain is falling now.
  const rainDue =
    hourly.data === undefined || lastRain === 'Now' ? null : rainDueText(hourly.data.hours, clock, hourly.data.utc_offset_seconds)
  const today = findToday(forecast.data)
  if (!props.isClimbingLocation) {
    // A city has no score: the hour's air temperature takes the figure, and the day's labelled high and low sit beside it.
    const weather = [
      lastRain === null ? null : `Last rain: ${lastRain}`,
      rainDue,
      hour?.humidity_pct == null ? null : `Humidity ${formatHumidity(hour.humidity_pct)}`,
      hour?.wind_kmh == null ? null : `wind ${mph(hour.wind_kmh)} mph`,
      hour?.wind_gust_kmh == null ? null : `gusts ${mph(hour.wind_gust_kmh)} mph`,
    ].filter((s): s is string => s !== null)
    return (
      <HeroFrame name={name} rain={rain}>
        <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', alignItems: 'center', gap: '12px', marginTop: '6px' }}>
          <span style={{ ...typeV2.heroScore, fontSize: '112px', color: colorsV2.txt1 }}>
            {hour?.temp_c == null ? EM_DASH : formatTempDeg(hour.temp_c)}
          </span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
            <span style={typeV2.heroSide}>Air now</span>
            {today === null ? null : (
              <span style={typeV2.heroSide}>
                High {formatTempDeg(today.temp_c_max)} · Low {formatTempDeg(today.temp_c_min)}
              </span>
            )}
            {location === undefined ? null : (
              <small style={typeV2.heroSideSm}>
                {[location.elevation_m === null ? null : formatElevationFt(location.elevation_m), coordText(location.lat, location.lon)]
                  .filter((s) => s !== null)
                  .join(' · ')}
              </small>
            )}
          </div>
        </div>
        {weather.length === 0 ? null : <p style={{ ...typeV2.lead, margin: '14px 0 0' }}>{weather.join(' · ')}</p>}
      </HeroFrame>
    )
  }

  const pending = props.conditions === undefined || props.conditions.isPending
  if (pending && props.conditions?.isError !== true) {
    return (
      <HeroFrame name={name} rain={rain}>
        <Skeleton height={124} />
      </HeroFrame>
    )
  }
  if (props.conditions?.isError === true) {
    return (
      <HeroFrame name={name} rain={rain}>
        <InlineError message="Couldn't load conditions." onRetry={props.conditions.refetch} />
      </HeroFrame>
    )
  }
  if (now === null || now.summary.unavailableLine !== null) {
    return (
      <HeroFrame name={name} rain={rain}>
        <p style={typeV2.lead}>{now?.summary.unavailableLine ?? 'No conditions for today yet.'}</p>
      </HeroFrame>
    )
  }

  const at = now.readingAt === null ? null : formatLocalHour(now.readingAt, now.utcOffsetSeconds)
  const reading = now.conditions.readings?.now ?? null
  // Rain in the hour covering now, by the same rule as the window's runs (`todayView.ts`).
  const nowCol =
    hourly.data === undefined || props.todayDate === null
      ? null
      : (todayHours(hourly.data, props.todayDate, { from: 0, to: 23 }).find((h) => h.startMs <= clock && clock < h.startMs + 3_600_000) ?? null)
  const nowChance =
    nowCol === null || !Number.isFinite(nowCol.startMs)
      ? null
      : (hourly.data?.hours.find((h) => Date.parse(h.valid_at) === nowCol.startMs + 3_600_000)?.precip_chance_pct ?? null)
  const radarPlace = location === undefined ? undefined : props.rainNow?.places.find((p) => p.location_id === location.id)
  const radarRaining =
    props.rainNow != null &&
    radarPlace !== undefined &&
    rainNowIsCurrent(props.rainNow.valid_at, clock) &&
    // Drizzle sits under the line that zeroes the score, so it is not "Raining now".
    ![null, 'Drizzle'].includes(rainNowKind(radarPlace.rate_mm_h))
  const verdict = todayVerdict({
    nowMs: clock,
    score: now.summary.score,
    reading,
    window: now.conditions.readings?.today?.window ?? null,
    // Radar's own word wins over the forecast's hour: the pill above says Raining (#313).
    rainingNow: nowCol?.rain === true || radarRaining,
    // The pill's own word, so the two never disagree; the hour's column when the reading has none.
    fallingKind: reading?.precip_kind ?? nowCol?.kind ?? null,
    utcOffsetSeconds: now.utcOffsetSeconds,
  })
  const facts: { label: string; value: string; color?: string }[] = [
    { label: 'Rock', value: now.dryness ?? EM_DASH },
    { label: 'Air', value: hour?.temp_c == null ? EM_DASH : formatTempF(hour.temp_c) },
    { label: 'Wind', value: hour?.wind_kmh == null ? EM_DASH : `${mph(hour.wind_kmh)} mph` },
    // The hour's chance, from the stamp at its end (`weather.md`), as Hourly's row reads it.
    { label: 'Rain', value: nowChance == null ? EM_DASH : formatHumidity(nowChance), color: colorsV2.rain },
  ]
  const caveats = [rainDue, ...now.summary.notes].filter((s): s is string => s !== null)
  // Sun and shade walls (#445): only a crag with `sun_confirmed` carries any; absent is an older API.
  const walls = hourly.data?.readings?.walls ?? []

  return (
    <HeroFrame name={name} rain={rain} when={at === null ? null : `Score at ${at}`}>
      <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', alignItems: 'center', columnGap: '16px', marginTop: '10px' }}>
        <HeroScore score={now.summary.score} size={72} />
        <div style={{ minWidth: 0 }}>
          <b style={{ display: 'block', ...typeV2.heroName, fontSize: '26px', lineHeight: '28px', textWrap: 'pretty' }}>{verdict.head}</b>
          {verdict.line === null ? null : <p style={{ ...typeV2.lead, fontSize: '14px', color: colorsV2.txt2, margin: '5px 0 0', textWrap: 'pretty' }}>{verdict.line}</p>}
        </div>
      </div>
      <p style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', margin: '14px 0 0', ...typeV2.lead, fontSize: '14px', color: colorsV2.txtMuted }}>
        {facts.map((f) => (
          <span key={f.label}>
            {f.label}
            <b style={{ ...typeV2.whyFigure, fontSize: '17px', color: f.color ?? colorsV2.txt1, marginLeft: '5px', fontVariantNumeric: 'tabular-nums' }}>{f.value}</b>
          </span>
        ))}
      </p>
      {location === undefined || now.readingAt === null || walls.length === 0 ? null : (
        <WallLineRow
          key={location.id}
          walls={walls}
          locationId={location.id}
          validAt={now.readingAt}
          utcOffsetSeconds={now.utcOffsetSeconds}
          todayDate={props.todayDate}
        />
      )}
      {caveats.length === 0 ? null : <p style={{ ...typeV2.keyRow, margin: '12px 0 0' }}>{caveats.join(' · ')}</p>}
    </HeroFrame>
  )
}

function HeroFrame({ name, rain, when = null, children }: { name: string | null; rain: ReactNode; when?: string | null; children: ReactNode }) {
  return (
    <section data-hero="" style={heroSect}>
      {name === null ? null : (
        <h1 {...{ [CRAG_FLY_ATTR]: 'name' }} style={{ ...typeV2.heroName, margin: 0, width: 'fit-content' }}>
          {name}
        </h1>
      )}
      {when === null ? null : <p style={{ ...typeV2.heroWhen, margin: '4px 0 0' }}>{when}</p>}
      {rain}
      {children}
    </section>
  )
}

/** The hour's score, rolling to a new value; a dash in the score's place while it is withheld. */
function HeroScore({ score, size = null }: { score: number | null; size?: number | null }) {
  const value = score === null ? EM_DASH : String(score)
  const was = usePreviousFigure(value)
  return (
    <span
      {...{ [FLIP_ATTR]: 'score', [CRAG_FLY_ATTR]: 'score' }}
      style={{
        ...typeV2.heroScore,
        ...(size !== null
          ? { fontSize: `${size}px`, lineHeight: 0.9 }
          : value.length >= 3
            ? { fontSize: 'clamp(72px, 24vw, 108px)' }
            : {}),
        color: score === null ? colorsV2.txtMuted : scoreRampColor(score),
        display: 'inline-block',
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      <RollingFigure value={value} from={was} />
    </span>
  )
}

/**
 * Why it is N (WT6 UI Fix, version K): the hour's score on a 0–100 bar, then
 * each cause costing it points, biggest first, with its rule and when it
 * eases. **Never how much a cause costs** (`readings.md`; owner kept words only
 * on 2026-12-09). Absent with the score; a score nothing holds back says so.
 */
function WhySection({ props, now }: { props: OverviewTabProps; now: Now }) {
  const navigate = useNavigate()
  const score = now.summary.score
  const reading = now.conditions.readings?.now ?? null
  if (score === null || reading === null) return null
  const limits = reading.held_back_by == null ? null : knownScoreLimits(reading.held_back_by)
  const series = props.hourly.data
  const rows =
    limits === null || limits.length === 0
      ? []
      : breakdownRows({
          limits,
          now: reading,
          readings: series?.readings?.hours ?? [],
          hours: series?.hours ?? [],
          sameModel: series !== undefined && series.model !== null && series.model === now.conditions.readings?.model,
          rangeF: props.rangeF,
          utcOffsetSeconds: now.utcOffsetSeconds,
          todayDate: props.todayDate,
        })
  // An older API sends no order: the section says nothing it cannot back.
  if (limits === null) return null
  return (
    <Card title={`Why it is ${score}`} aside={rows.length === 0 ? null : 'Biggest cost first'}>
      <span aria-hidden="true" style={{ display: 'block', height: '6px', borderRadius: '3px', background: colorsV2.raised, overflow: 'hidden' }}>
        <i style={{ display: 'block', height: '100%', width: `${score}%`, borderRadius: '3px', background: scoreRampColor(score) }} />
      </span>
      <span aria-hidden="true" style={{ display: 'flex', justifyContent: 'space-between', ...typeV2.keyRow, color: colorsV2.txtMuted, marginTop: '4px' }}>
        <span>0</span>
        <span>100</span>
      </span>
      {rows.length === 0 ? (
        <p style={{ ...typeV2.lead, fontSize: '14px', color: colorsV2.txt2, margin: '10px 0 0' }}>Nothing is costing this hour points.</p>
      ) : (
        <ol style={{ listStyle: 'none', padding: 0, margin: '6px 0 0' }}>
          {rows.map((row) => (
            <WhyRow key={row.limit} row={row} />
          ))}
        </ol>
      )}
      <p style={{ margin: '4px 0 0', paddingTop: '10px', borderTop: `1px solid ${colorsV2.line}`, ...typeV2.note }}>
        <a
          href={SCORE_EXPLAINER_PATH}
          onClick={(e) => {
            e.preventDefault()
            navigate(SCORE_EXPLAINER_PATH)
          }}
          style={{ color: colorsV2.brandInk, textDecoration: 'none' }}
        >
          How the score works ›
        </a>
      </p>
    </Card>
  )
}

/** One cause: its name and today's figure, the rule and what it means, and when it eases. */
function WhyRow({ row }: { row: BreakdownRow }) {
  return (
    <li style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', columnGap: '10px', rowGap: '3px', padding: '11px 0', borderTop: `1px solid ${colorsV2.line}` }}>
      <b style={{ ...typeV2.lead, fontWeight: 600, color: colorsV2.txt1 }}>{row.label}</b>
      <span style={{ ...typeV2.whyFigure, fontSize: '17px', color: colorsV2.txt1, fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>{row.figure ?? ''}</span>
      <span style={{ gridColumn: '1 / -1', ...typeV2.whyText, fontSize: '13.5px', color: colorsV2.txt2 }}>
        {row.rule} · {row.meaning}
      </span>
      {row.eases === null ? null : <span style={{ gridColumn: '1 / -1', ...typeV2.whyText, color: colorsV2.brandInk }}>{row.eases}</span>}
    </li>
  )
}

/**
 * The Today tab under the hero, at a crag (WT6 UI Fix, version K; owner
 * 2026-12-08, live 2026-12-09): Your window today with the sun under it, Best
 * part of the day, Before you go, Why it is N, and the way into Hourly.
 * **Today only, no week** (owner, 2026-12-08: Daily has the week). Every
 * section reads `/hourly` for the day's hours and `/conditions` for now.
 */
function TodayBody({ props, now }: { props: OverviewTabProps; now: Now | null }) {
  const clock = useNow()
  const { hourly, todayDate, recentPrecip } = props
  let day: ReactNode
  if (hourly.isPending) {
    day = (
      <section style={sectionV2}>
        <Skeleton height={230} />
      </section>
    )
  } else if (hourly.isError) {
    day = (
      <section style={sectionV2}>
        <InlineError message="Couldn't load the hour-by-hour forecast." onRetry={hourly.refetch} />
      </section>
    )
  } else if (todayDate === null && props.forecast.isPending) {
    // Today's date comes from the daily forecast's `is_today` row.
    day = (
      <section style={sectionV2}>
        <Skeleton height={230} />
      </section>
    )
  } else if (todayDate === null && props.forecast.isError) {
    day = (
      <section style={sectionV2}>
        <InlineError message="Couldn't load the forecast." onRetry={props.forecast.refetch} />
      </section>
    )
  } else if (hourly.data === undefined || todayDate === null) {
    day = null
  } else {
    const series = hourly.data
    const span = stripHours(props.climbHours)
    const hours = todayHours(series, todayDate, span)
    const nowCol = hours.find((h) => Number.isFinite(h.startMs) && h.startMs <= clock && clock < h.startMs + 3_600_000) ?? null
    const nowHour = nowCol?.hour ?? null
    const lastCol = hours[hours.length - 1]
    const pastEnd = nowCol === null && lastCol !== undefined && Number.isFinite(lastCol.startMs) && clock >= lastCol.startMs + 3_600_000
    const skyDay = series.sky?.days.find((d) => d.local_date === todayDate) ?? null
    const window = liveWindow(now?.conditions.readings?.today?.window ?? null, clock)
    const summary = recentPrecip === undefined ? null : precipSummary(recentPrecip, clock)
    const since = summary?.hoursSinceReal ?? null
    const next = nextLikelyRain(series.hours, clock)
    const nextText =
      next.kind === 'likely' && next.local_date !== todayDate
        ? `Next ${shortDay(next.local_date, todayDate)} ${next.chancePct}%`
        : next.kind === 'none'
          ? `None likely through ${shortDate(next.throughDate, todayDate)}`
          : null
    day = (
      <>
        <Card title="Your window today" aside={now === null ? null : window === null ? 'No good hours left' : `Good ${shortSpan(window, now.utcOffsetSeconds)}`}>
          <WindowCard hours={hours} nowHour={nowHour} sunMin={skyDay?.sun_min ?? null} summary={skyDay?.summary ?? null} />
        </Card>
        <Card title="Best part of the day" aside="Each part's worst hour">
          <PartsRow hours={hours} nowHour={nowHour} />
        </Card>
        <Card title="Before you go">
          <BeforeYouGo
            hours={hours}
            nowHour={nowHour}
            pastEnd={pastEnd}
            rangeF={props.rangeF}
            sinceRealRainText={since === null ? null : `${formatSince(since)} since real rain`}
            nextRainText={nextText}
          />
        </Card>
      </>
    )
  }
  const sources = sourcesLine(props, clock)
  return (
    <>
      {day}
      {now === null ? null : <WhySection props={props} now={now} />}
      <section style={{ ...sectionV2, borderTop: 'none' }}>
        <HourlyLink onOpen={() => props.onOpenTab('hourly')} />
        {sources === null ? null : <p style={{ ...typeV2.keyRow, margin: '12px 2px 0' }}>{sources}</p>}
      </section>
    </>
  )
}

/**
 * Where the figures came from: the air model `/hourly` chose for the hour, and
 * the drying clock's rain models by name, since the Rock reading rests on them
 * (`dryingRainMechanism`'s rule). Radar only when the response says it decided an hour.
 */
function sourcesLine(props: OverviewTabProps, clock: number): string | null {
  const series = props.hourly.data
  const hour = series === undefined ? null : readingNow(series.hours, clock)
  const rainModels = props.conditions?.data?.readings?.rain_models ?? null
  const rainNames = rainModels === null ? [] : [...new Set(rainModels.map(modelName))]
  const radar = props.conditions?.data?.readings?.rain_radar === true ? ', checked against NOAA radar' : ''
  const parts = [
    series?.model == null || hour === null
      ? null
      : `Air: ${seamlessModelName(series.model, series.hrrr_through, hour.valid_at, hour.valid_at)}`,
    rainNames.length === 0
      ? null
      : `${rainNames.length === 1 ? `rain: ${rainNames[0]}` : `rain: median of ${rainNames.join(', ')}`}${radar}`,
  ].filter((s): s is string => s !== null)
  return parts.length === 0 ? null : parts.join(' · ')
}

/**
 * The chart under the hero. No aside: the hero's Good hours cell, just above,
 * already names the span (interim cleanup, 2026-12-06).
 */
function TodayCard({ props }: { props: OverviewTabProps }) {
  const now = useNow()
  const { hourly, todayDate, isClimbingLocation } = props

  let body: ReactNode
  if (hourly.isPending) {
    body = <Skeleton height={230} />
  } else if (hourly.isError) {
    body = <InlineError message="Couldn't load the hour-by-hour forecast." onRetry={hourly.refetch} />
  } else if (hourly.data === undefined || todayDate === null) {
    return null
  } else {
    const w = chartWindow(hourly.data, now, isClimbingLocation)
    body =
      w === null || w.hours.length === 0 ? (
        <p style={typeV2.body}>No hourly forecast right now.</p>
      ) : (
        <TodayChart window={w} nowMs={now} todayDate={todayDate} sky={hourly.data.sky?.hours ?? []} />
      )
  }
  return (
    <Card title="Today">
      {body}
    </Card>
  )
}

/** Six days on: each day's sky, score, name, high and low, and chance of rain. A button when Hourly can draw it. */
function NextDaysCard({ props }: { props: OverviewTabProps }) {
  const { forecast, todayDate, hourly, isClimbingLocation } = props
  const aside = isClimbingLocation ? 'day score · high/low · chance of rain' : 'high/low · chance of rain'
  // The only place the Overview reads the daily forecast, so its failure is said here.
  if (forecast.isPending) return <Card title="Next days" aside={aside}><Skeleton height={110} /></Card>
  if (forecast.isError) {
    return (
      <Card title="Next days" aside={aside}>
        <InlineError message="Couldn't load the forecast." onRetry={forecast.refetch} />
      </Card>
    )
  }
  if (forecast.data === undefined) return null
  if (todayDate === null) {
    return (
      <Card title="Next days" aside={aside}>
        <p style={{ ...typeV2.body, margin: 0 }}>No reading for today yet.</p>
      </Card>
    )
  }
  const days = nextDays(
    forecast.data,
    todayDate,
    isClimbingLocation && hourly.data !== undefined
      ? {
          days: hourly.data.readings?.days ?? [],
          utcOffsetSeconds: hourly.data.utc_offset_seconds,
        }
      : null,
    6,
    true,
  )
  if (days.length === 0) return null
  const skyDays = hourly.data?.sky?.days ?? []
  // Sun and shade walls (#445): a day whose groups differ by more than ten points shows both in place of the crag's.
  const walls = isClimbingLocation ? (hourly.data?.readings?.walls ?? []) : []
  // A good day where two or more weather models say it'll be wet shows them as dots under the score.
  const readingDays = isClimbingLocation ? hourly.data?.readings?.days : undefined
  const anySplit = days.some((d) => rainSplitShown(readingDays, d.local_date) !== null)
  return (
    <Card title="Next days" aside={aside}>
      {/* One day per row, because days are compared (#644 variant C). */}
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {days.map((day, i) => {
          const summary = skyDays.find((d) => d.local_date === day.local_date)?.summary ?? null
          const chance = hourly.data === undefined ? null : dayChance(hourly.data.hours, day.local_date)
          const open = props.drawableDates?.has(day.local_date) === true ? () => props.onOpenDay(day.local_date) : null
          const pair = walls.length === 0 ? null : wallDayPair(walls, day.local_date)
          const split = rainSplitShown(readingDays, day.local_date)
          const content = (
            <>
              <span style={{ ...typeV2.lead, fontWeight: 600, color: colorsV2.txt1, minWidth: 0 }}>{shortDay(day.local_date, todayDate)}</span>
              {summary === null ? <span /> : <SkyIcon sky={skyDayIcon(summary)} size={22} />}
              <span style={{ ...typeV2.dayTemp, color: colorsV2.txt2, fontVariantNumeric: 'tabular-nums' }}>
                {formatTempDeg(day.highC)}/{formatTempDeg(day.lowC)}
              </span>
              <span style={{ ...typeV2.dayTemp, color: colorsV2.rain, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                {chance === null ? EM_DASH : formatHumidity(chance)}
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '3px' }}>
                {pair?.kind === 'pair' ? (
                  <DayPair pair={pair} />
                ) : isClimbingLocation ? (
                  <b style={{ ...typeV2.dayScore, color: day.score === null ? colorsV2.txtMuted : scoreRampColor(day.score) }}>
                    {day.score ?? EM_DASH}
                  </b>
                ) : null}
                {split === null ? null : <RainSplitDots wet={split.wet} models={split.models} label={rainSplitText(split)} />}
              </span>
            </>
          )
          const style: CSSProperties = {
            display: 'grid',
            gridTemplateColumns: `minmax(0, 1fr) 24px 76px 44px ${isClimbingLocation ? '64px' : '0px'}`,
            columnGap: '10px',
            alignItems: 'center',
            minHeight: '44px',
            padding: '8px 0',
            textAlign: 'left',
            ...listRow(i === 0),
          }
          return open === null ? (
            <div key={day.local_date} style={style}>
              {content}
            </div>
          ) : (
            <button
              key={day.local_date}
              type="button"
              onClick={open}
              aria-label={`${shortDate(day.local_date, todayDate)}: ${
                pair?.kind === 'pair'
                  ? `best wall in sun ${pair.sun ?? 'not scored'}, best wall in shade ${pair.shade ?? 'not scored'}`
                  : day.score === null
                    ? 'no score'
                    : `score ${day.score}`
              }${split === null ? '' : `, ${rainSplitText(split)}`}`}
              style={{ ...bareButton, ...style, width: '100%' }}
            >
              {content}
            </button>
          )
        })}
      </div>
      {anySplit ? (
        <p style={{ ...typeV2.note, margin: '10px 2px 0', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <RainSplitDots wet={1} models={2} label={null} />
          {"weather models that say it'll be wet"}
        </p>
      ) : null}
    </Card>
  )
}

/** A day's best wall in sun over its best in shade, in the crag score's place (#445). A withheld group is a dash. */
function DayPair({ pair }: { pair: Extract<WallDayPair, { kind: 'pair' }> }) {
  const one = (icon: string, iconColor: string, score: number | null) => (
    <b
      style={{
        ...typeV2.dayScore,
        fontSize: '20px',
        lineHeight: '22px',
        color: score === null ? colorsV2.txtMuted : scoreRampColor(score),
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      <span aria-hidden="true" style={{ color: iconColor, fontSize: '14px', marginRight: '1px' }}>
        {icon}
      </span>
      {score ?? EM_DASH}
    </b>
  )
  return (
    <span style={{ display: 'grid', margin: '2px 0 0' }}>
      {one('☀', colorsV2.sun, pair.sun)}
      {one('◐', colorsV2.txtMuted, pair.shade)}
    </span>
  )
}

type Figure = { label: string; value: string; note: string | null; tab: 'precip' | 'hourly'; tabLabel: string }

/** Last rain, next rain and wind, each opening the tab that draws it; then where the figures came from. */
function RightNowCard({ props }: { props: OverviewTabProps }) {
  const now = useNow()
  const { recentPrecip, hourly, todayDate } = props
  const series = hourly.data
  const summary = recentPrecip === undefined ? null : precipSummary(recentPrecip, now)
  const lastText = summary === null || recentPrecip === undefined ? null : lastRainText(summary, precipDays(recentPrecip.hours).length)
  const event = summary?.lastWetEvent ?? null
  const lastDate = summary?.lastWet?.valid_at_local.slice(0, 10) ?? null

  let last: Figure['value'] = EM_DASH
  let lastNote: string | null = null
  if (lastText === 'Now') {
    last = 'Now'
  } else if (summary?.hoursSinceWet != null) {
    // Without today's date the day cannot be named, but the rain is still known: a dash and its age.
    last = lastDate === null || todayDate === null ? EM_DASH : shortDay(lastDate, todayDate)
    lastNote = [event === null ? null : formatPrecipIn(event.totalMm), `${formatSince(summary.hoursSinceWet)} ago`]
      .filter((s): s is string => s !== null)
      .join(' · ')
  } else if (summary?.lastWet === null && lastText !== null) {
    // "None in 7 days": the measured span, never a week asked for but not read.
    last = 'None'
    lastNote = lastText.replace(/^None /, '')
  }

  const next = series === undefined ? null : nextLikelyRain(series.hours, now)
  let nextValue = EM_DASH
  let nextNote: string | null = null
  if (next !== null && todayDate !== null && series !== undefined) {
    if (next.kind === 'likely') {
      // Stamped at the end of the hour it falls in, so it starts an hour before its stamp (as `rainDueText`).
      const startMs = Date.parse(next.from_valid_at) - 3_600_000
      const from = Number.isFinite(startMs) ? formatLocalHour(new Date(startMs).toISOString(), series.utc_offset_seconds) : null
      nextValue = shortDay(next.local_date, todayDate)
      nextNote = [`${next.chancePct}%`, from === null ? null : `from ${from}`].filter((s): s is string => s !== null).join(' · ')
    } else if (next.kind === 'none') {
      // "None likely", never "None": rain past the ensemble's edge is rain these figures cannot see.
      nextValue = 'None likely'
      // With its date: a weekday alone a week out reads as yesterday (`shortDate`).
      nextNote = `through ${shortDate(next.throughDate, todayDate)}`
    }
  }

  const hour = series === undefined ? null : readingNow(series.hours, now)
  const figures: Figure[] = [
    { label: 'Last rain', value: last, note: lastNote, tab: 'precip', tabLabel: 'Precip' },
    { label: 'Next rain', value: nextValue, note: nextNote, tab: 'precip', tabLabel: 'Precip' },
    {
      label: 'Wind',
      value: hour?.wind_kmh == null ? EM_DASH : `${mph(hour.wind_kmh)} mph`,
      note: hour?.wind_gust_kmh == null ? null : `gusts ${mph(hour.wind_gust_kmh)}`,
      tab: 'hourly',
      tabLabel: 'Hourly',
    },
  ]
  if (figures.every((f) => f.value === EM_DASH) && series === undefined && recentPrecip === undefined) return null

  // Named from the responses: the air model `/hourly` chose, and the drying clock's rain models
  // by name, since the hero's Dryness rests on them (`dryingRainMechanism`'s rule).
  const rainModels = props.conditions?.data?.readings?.rain_models ?? null
  const rainNames = rainModels === null ? [] : [...new Set(rainModels.map(modelName))]
  // Radar is named only when the response says it decided an hour (`rain_radar`, 2026-11-02).
  const radar = props.conditions?.data?.readings?.rain_radar === true ? ', checked against NOAA radar' : ''
  const sources = [
    // The hour the figures above read: over the US `gfs_seamless` is HRRR for its first days (#473).
    series?.model == null || hour === null
      ? null
      : `Air: ${seamlessModelName(series.model, series.hrrr_through, hour.valid_at, hour.valid_at)}`,
    rainNames.length === 0
      ? null
      : `${rainNames.length === 1 ? `rain: ${rainNames[0]}` : `rain: median of ${rainNames.join(', ')}`}${radar}`,
  ].filter((s): s is string => s !== null)

  return (
    <Card title="Right now">
      {/* Label and value rows (#644 variant C); each still opens the tab that draws it. */}
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {figures.map((f, i) => (
          <button
            key={f.label}
            type="button"
            onClick={() => props.onOpenTab(f.tab)}
            aria-label={`${f.label}: ${f.value}${f.note === null ? '' : `, ${f.note}`}. Open ${f.tabLabel}`}
            style={{
              ...bareButton,
              display: 'grid',
              gridTemplateColumns: 'auto minmax(0, 1fr) 12px',
              columnGap: '12px',
              alignItems: 'center',
              width: '100%',
              minHeight: '44px',
              padding: '8px 0',
              textAlign: 'left',
              ...listRow(i === 0),
            }}
          >
            <span style={{ ...typeV2.lead, color: colorsV2.txtMuted }}>{f.label}</span>
            <span style={{ display: 'grid', justifyItems: 'end', minWidth: 0, textAlign: 'right' }}>
              <b style={{ ...typeV2.lead, fontWeight: 600, color: colorsV2.txt1 }}>{f.value}</b>
              {f.note === null ? null : <small style={{ ...typeV2.keyRow, color: colorsV2.txtMuted }}>{f.note}</small>}
            </span>
            <span aria-hidden="true" style={{ ...typeV2.lead, color: colorsV2.txtMuted }}>
              ›
            </span>
          </button>
        ))}
      </div>
      {sources.length === 0 ? null : <p style={{ ...typeV2.keyRow, margin: '10px 0 0' }}>{sources.join(' · ')}</p>}
    </Card>
  )
}

export function OverviewTab(props: OverviewTabProps) {
  const now = props.isClimbingLocation ? readNow(props) : null
  if (props.isClimbingLocation) {
    return (
      <>
        <Hero props={props} now={now} />
        <TodayBody props={props} now={now} />
      </>
    )
  }
  return (
    <>
      <Hero props={props} now={now} />
      <CardStack
        tab="overview"
        cards={[
          { id: 'today', title: 'Today', node: <TodayCard props={props} /> },
          { id: 'nextDays', title: 'Next days', node: <NextDaysCard props={props} /> },
          { id: 'rightNow', title: 'Right now', node: <RightNowCard props={props} /> },
        ]}
      />
    </>
  )
}

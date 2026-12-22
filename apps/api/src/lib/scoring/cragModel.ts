/**
 * **Crag A and Wall A — the scoring model every screen reads.** Replaced v2's
 * Layer 3 on 2026-09-24 by owner decision. The research, the test days and the
 * seven corrected errors are in `.claude/docs/crag-a-reference/README.md`;
 * `model.ts` beside it is the reference this file was ported from, and a change
 * here that moves a result there needs an argument, not a commit message.
 *
 * ```
 * score = 100 × dryness × friction
 * ```
 *
 * - **Crag A** (`evaluateCragA`) is a crag's score and the only one a location
 *   carries: the drying clock runs on eight vertical walls, one per compass
 *   point, through `rockThermal`'s wall geometry, and the hour's dryness is
 *   their median.
 * - **Wall A** (`evaluateWallA`) scores one specific wall, with the overhang's
 *   rain shelter applied and its heat and cold read from air plus the direct
 *   sun on that wall (`sunWarmingC`). It is never a crag's score; it is
 *   published beside one as `HourlyReadings.walls` (#445).
 *
 * Friction is the heat/humidity/cold rule (`frictionFactorA`), not v2's sweat
 * balance: it reads air temperature and dew point. Each wall's margin over the
 * dew point (`condensationMarginA`) is published beside it and not scored
 * (owner, 2026-11-27).
 *
 * Built on top of `evaluateHourlyConditions`, which still supplies `T_mass`,
 * `T_surface` and the weather-sped drying rate. Its own score is discarded.
 *
 * Every factor withholds rather than degrades, as v2's did: an hour whose rain
 * was not measured is null, and so is every hour after it until a full drying
 * window has run (issue #34).
 */
import {
  CLIMB_HOURS_DEFAULT,
  REWETTING_PRECIP_MM,
  TEMP_RANGE_DEFAULT_F,
  type ClimbHours,
  WETTING_PRECIP_MM,
  fToC,
  rockGuide,
  type RockSunShade,
  type RockType,
  type ScoreLimit,
  type SunWall,
  sunOnWallAt,
  type UtcOffset,
  wallHourAt,
} from '@weatherteam6/types'
import { MAX_HOURS, MIN_HOURS } from './dryingModel.js'
import {
  dryingWindowHours,
  evaluateHourlyConditions,
  frictionLevel,
  type FallingKind,
  type HourlyConditions,
  type RockLevel,
  type ScorePenalties,
  type WeatherHour,
} from './hourlyConditions.js'
import {
  SOLAR_ABSORPTANCE,
  dryingRateMultiplier,
  isCondensing,
  saturationVapourPressureKpa,
  laggedSurfaceC,
  surfaceCoefficient,
  wallBeamWm2,
  type WallOrientation,
} from './rockThermal.js'

/**
 * Friction starts falling above this air temperature, °C (60 °F) — unless the
 * reader set their own range (`TempRangeC`). Derived from the shared default so
 * the model and the preferences screen cannot disagree about it.
 */
export const HEAT_START_C = fToC(TEMP_RANGE_DEFAULT_F.high)
/** Friction starts falling above this dew point, °C (54 °F). */
export const DEW_START_C = (54 - 32) * (5 / 9)
/** Friction starts falling below this air temperature, °C (30 °F), unless the reader set their own. */
export const COLD_START_C = fToC(TEMP_RANGE_DEFAULT_F.low)

/**
 * **The reader's temperature range, °C** (`user_preferences`, scoring Phase 5):
 * where the cold and heat penalties start. Absent means Crag A's own.
 */
export type TempRangeC = { lowC: number; highC: number }
const DEFAULT_RANGE: TempRangeC = { lowC: COLD_START_C, highC: HEAT_START_C }
/** e-folding scale of the heat and cold penalties, °C. */
export const HEAT_SCALE_C = 12
/** e-folding scale of the humidity penalty, °C. */
export const DEW_SCALE_C = 10

/** A storm of this many inches (or more) needs the rock type's full drying window. */
export const FULL_SOAK_IN = 0.4
/** Rain in an hour that wets an open wall, mm (`packages/types`, so the Precip tab draws the same line). v2 only reset at 0.5. */
export const WET_MM = WETTING_PRECIP_MM
/**
 * The wetting threshold kept for a sheltered overhang, mm/h — its shelter
 * fraction was calibrated against this, so drizzle does not wet it.
 */
export const SHELTERED_WET_MM = 0.5
/**
 * Rain falling at this rate or more, mm/h, is rain you would see on the rock:
 * the hour scores as wet whatever the storm's size (owner, 2026-10-26). Below
 * it, rain sets the clock back by its size and no more. The same line as the
 * Precip tab's "real rain", so "raining now" means one thing everywhere.
 */
export const FALLING_RAIN_MM = REWETTING_PRECIP_MM
/**
 * **Snow on the ground takes points, never the whole score** (owner,
 * 2026-12-09: "it definitely does adjust it a little bit … I don't want to
 * completely nullify the score when snow is in the picture"). The factor falls
 * in a straight line from 1 with no snow to `SNOW_FLOOR` at `SNOW_FULL_IN` and
 * deeper, so it never steps (#148). Both numbers are guesses nothing has
 * checked; forecast checks after a snow are the only evidence that can move
 * them.
 *
 * It replaced a melt model (snow water stored below 0.5 °C, melted at a guessed
 * rate back onto the drying clock, dryness capped at 0.25 while 1 mm lay): melt
 * depends on more than any rate here could know. Snow that lands on the face
 * is the drying clock's, as water (2026-12-16). The weather model runs its own snowpack, so
 * the score reads that model's depth and keeps no snow of its own.
 */
export const SNOW_FULL_IN = 8
export const SNOW_FLOOR = 0.5

/**
 * **An hour with rain or snow falling scores under the Good line** (owner,
 * 2026-12-16: Barn Bluff read 71 and Good under "Snowing now" at 28 °F; light
 * rain on dry rock read 81 under "Raining now"). Water goes on the drying clock
 * as it lands (`WeatherHour.precip_mm`), but under `FALLING_RAIN_MM` rain does
 * not zero the hour, and colder snow never does, so a first light hour on dry
 * rock still scored high. It is a ceiling: an hour already under it is
 * unchanged. It keeps the 2026-12-09 rule that snow never zeroes the score. A
 * judgement call nothing has measured.
 */
export const FALLING_MAX_SCORE = 59

/**
 * The multiplier that brings an hour down to `FALLING_MAX_SCORE` while rain or
 * snow falls (`WeatherHour.falling`), 1 otherwise. Expressed as a factor so the score stays `100 × Π` and
 * `heldBackBy` can name it beside the others. `unsnowed` is the hour's score
 * before it, unrounded.
 */
export function fallingFactorA(falling: FallingKind | null | undefined, uncapped: number | null): number {
  if ((falling !== 'rain' && falling !== 'snow') || uncapped === null || !Number.isFinite(uncapped)) return 1
  return Math.round(uncapped) > FALLING_MAX_SCORE ? FALLING_MAX_SCORE / uncapped : 1
}

/**
 * **Water left on a face at or below freezing is ice** (owner, 2026-12-12:
 * Barn Bluff read upper 70s the day after wet snow froze on it). The face is
 * the air plus the direct sun that reaches that wall (`faceTemperatureC`), so a
 * south face in winter sun thaws in sub-freezing air and a shaded one stays
 * locked, as a winter study of Niagara Escarpment cliffs found (a south-east
 * face never stayed frozen two days; a west face stayed frozen 39).
 */
export const FREEZE_FACE_C = 0
/**
 * Ice credits no drying at all once the air holds this share of the vapour ice
 * at the face's temperature would: it can only sublimate into drier air. A
 * guess; nothing has measured it.
 */
export const ICE_SATURATION_SHARE = 0.95

/** Saturation vapour pressure over ice, kPa (Magnus, WMO coefficients). Null for an unknown temperature. */
export function iceSaturationKpa(tempC: number | null): number | null {
  if (tempC === null || !Number.isFinite(tempC)) return null
  return 0.6112 * Math.exp((22.46 * tempC) / (272.62 + tempC))
}

/**
 * Whether an iced face can sublimate in this hour's air. An unknown dew point or
 * face is no: the clock does not move on what it cannot read.
 */
export function iceCanSublimate(dewpointC: number | null, faceC: number | null): boolean {
  const air = saturationVapourPressureKpa(dewpointC)
  const ice = iceSaturationKpa(faceC)
  return air !== null && ice !== null && air < ICE_SATURATION_SHARE * ice
}

/** The snow factor, 0-1: 1 with no snow, `SNOW_FLOOR` at `SNOW_FULL_IN` or more. Unknown depth is no snow. */
export function snowFactorA(snowDepthM: number | null | undefined): number {
  if (snowDepthM == null || !Number.isFinite(snowDepthM) || snowDepthM <= 0) return 1
  const fullM = (SNOW_FULL_IN * 2.54) / 100
  return 1 - (1 - SNOW_FLOOR) * Math.min(1, snowDepthM / fullM)
}

/**
 * **A rock that breaks when wet never dries faster than the clock on the wall**
 * (F17, 2026-10-21: the owner asked for a wait after rain; this is the form of
 * it that moved the test day, measured in `crag-a-reference/README.md`). Its `MAX_HOURS` are the land-manager rules
 * ("wait 24–48 h"), which are elapsed hours, and the danger is water inside the
 * rock that sun and dry air on the surface do not reach. Red Rock read 76 two
 * days after half an inch in January sun; this reads 39, and five days after
 * still reads 100. With `drynessTrack`'s one-hour floor (2026-11-02) such rock
 * dries at exactly elapsed time: weather no longer slows it either.
 * `unknown` has no guide and counts as fragile, being the most cautious row.
 */
export function maxDryingRate(rockType: RockType): number {
  return breaksWhenWet(rockType) ? 1 : Infinity
}

/** `rockGuide`'s `whenWet: 'fragile'`, and `unknown`, which has no guide. */
function breaksWhenWet(rockType: RockType): boolean {
  return (rockGuide(rockType)?.whenWet ?? 'fragile') === 'fragile'
}

/** A day is worth its best run of this many consecutive hours, each run valued at its worst hour. */
export const DAY_RUN_HOURS = 3
/**
 * The default local hours a day's run may fall in, inclusive. A reader's own
 * climbing hours replace them in the day score (`dayRepresentative`, #401);
 * the rewetting forecast keeps the default end.
 */
export const DAY_FIRST_HOUR = CLIMB_HOURS_DEFAULT.first
export const DAY_LAST_HOUR = CLIMB_HOURS_DEFAULT.last

const CRAG_ASPECTS = [0, 45, 90, 135, 180, 225, 270, 315] as const

/**
 * Fraction of rain reaching an overhanging wall. `cliffAngleDeg` is the stored
 * convention: 0 vertical, 90 slab, negative overhanging.
 */
export function shelterScale(cliffAngleDeg: number): number {
  const past = Math.max(0, -cliffAngleDeg)
  return past < 5 ? 1 : Math.max(0.1, 1 - past / 30)
}

/** Friction's three penalties, each 0-1. Their product is `frictionFactorA`. */
export type FrictionPenalties = Record<Exclude<ScoreLimit, 'wet_rock' | 'raining' | 'snowing' | 'snow'>, number>

/**
 * The median wall's margin over the dew point, °C: `T_mass` plus each wall's
 * lagged solar gain (`diagnostics.solar_gain_c`, #534) less the dew point.
 * **Published for the Crag tab's Condensation card and never scored** (owner,
 * 2026-11-27). Null when any input is missing.
 *
 * Condensation took up to half the score from 2026-11-02 to 2026-11-27 and
 * came out of it on the evidence, not on taste: the two forecast checks that
 * mention it (10/31, 11/1) both found climbable rock through hours it docked,
 * and `compare:condensation-margin` found measured ground surfaces below the
 * dew point in 0–2% of climbing hours (none at all in June–August, at 13 USCRN
 * stations including Sandstone) while this margin docked 2–8% of them, wrong
 * on 48–86% of those and catching at most 15% of the real ones. Reading the
 * lagged surface instead of the mass did no better. Sticky summer air is the
 * humidity penalty's, which reads the dew point alone. Bring condensation back
 * only with a measurement that it predicts wet rock.
 */
export function condensationMarginA(
  massTempC: number,
  dewPointC: number,
  solarGainC: readonly (number | null)[],
): number | null {
  if (solarGainC.length === 0 || !Number.isFinite(massTempC) || !Number.isFinite(dewPointC)) return null
  if (solarGainC.some((x) => x === null || !Number.isFinite(x))) return null
  return median((solarGainC as number[]).map((x) => massTempC + x - dewPointC))
}

/**
 * Null when any input is missing — never a default.
 *
 * Heat and cold read air temperature plus `sunWarmingC`, the direct sun on the
 * wall. Crag A passes 0: it does not know which way any wall faces. Wall A
 * passes its own (`sunWarmingC`), and a null one withholds, because sun nobody
 * measured could be the heat that decides the hour.
 */
export function frictionPenaltiesA(
  airTempC: number | null,
  dewPointC: number | null,
  range: TempRangeC = DEFAULT_RANGE,
  sunWarmingC: number | null = 0,
): FrictionPenalties | null {
  if (airTempC === null || dewPointC === null || sunWarmingC === null) return null
  if (!Number.isFinite(airTempC) || !Number.isFinite(dewPointC) || !Number.isFinite(sunWarmingC)) return null
  const feltC = airTempC + sunWarmingC
  return {
    heat: Math.exp(-Math.max(0, feltC - range.highC) / HEAT_SCALE_C),
    humidity: Math.exp(-Math.max(0, dewPointC - DEW_START_C) / DEW_SCALE_C),
    cold: Math.exp(-Math.max(0, range.lowC - feltC) / HEAT_SCALE_C),
  }
}

/**
 * **Crag A's grip, 0-1**: heat × humidity × cold. Null when any input is
 * missing — never a default.
 */
export function frictionFactorA(
  airTempC: number | null,
  dewPointC: number | null,
  range: TempRangeC = DEFAULT_RANGE,
  sunWarmingC: number | null = 0,
): number | null {
  const p = frictionPenaltiesA(airTempC, dewPointC, range, sunWarmingC)
  return p === null ? null : p.heat * p.humidity * p.cold
}

/** The order ties are broken in: the rock first, as the readings are. */
const LIMIT_ORDER: readonly ScoreLimit[] = ['wet_rock', 'raining', 'snowing', 'snow', 'heat', 'humidity', 'cold']

/**
 * **What is holding the score down, most limiting first** (issue #218).
 *
 * The score is `100 × Π multiplier`, so the smallest multiplier takes the
 * largest share of what was lost and the order is exact. A penalty is named
 * only when it would on its own take at least a point off a perfect score —
 * the score's own resolution, not a new threshold. Each is judged alone so
 * that two penalties both at zero are both named. When several small ones add
 * up to a lost point that none costs alone, the largest is named, so a score
 * below 100 is never "held back by nothing".
 */
export function heldBackBy(penalties: ScorePenalties | null): ScoreLimit[] | null {
  if (penalties === null) return null
  const ordered = [...LIMIT_ORDER].sort((a, b) => penalties[a] - penalties[b])
  const named = ordered.filter((k) => Math.round(100 * penalties[k]) < 100)
  if (named.length > 0) return named
  const product = LIMIT_ORDER.reduce((p, k) => p * penalties[k], 1)
  return Math.round(100 * product) < 100 ? ordered.slice(0, 1) : []
}

/**
 * **No exponent on either factor** (#536, owner 2026-11-10). Dryness is
 * already the squared drying ramp, so the score climbs slowly at first: a
 * quarter of the window dried scores 6, half 25, three quarters 56. v2's
 * `dryness^0.55` survived the switch to Crag A and made that ramp almost a
 * straight line (22, 47, 73). Friction lost its 0.45 for letting heat through.
 */
export function scoreA(dryness: number | null, friction: number | null, snow = 1): number | null {
  if (dryness === null || friction === null) return null
  if (!Number.isFinite(dryness) || !Number.isFinite(friction) || !Number.isFinite(snow)) return null
  const d = Math.min(1, Math.max(0, dryness))
  const f = Math.min(1, Math.max(0, friction))
  const s = Math.min(1, Math.max(0, snow))
  return Math.round(100 * d * f * s)
}

/** The rain inside an hour's precipitation; absent reads as all of it. */
function rainOf(h: WeatherHour): number | null {
  const rain = h.rain_mm === undefined ? h.precip_mm : h.rain_mm
  return rain === null || !Number.isFinite(rain) ? null : rain
}

const remainingRamp = (remaining: number, need: number): number =>
  need <= 0 ? 1 : Math.pow(Math.max(0, need - remaining) / need, 2)

/**
 * **The drying clock, 0-1 per hour.** Ported from the reference `dryTrack`.
 *
 * One figure is carried: `R`, the hours of drying the rock still needs. Rain of
 * `x` inches on dry rock needs `maxHours × min(1, √(x / FULL_SOAK_IN))`, and
 * dryness is `((maxHours − R) / maxHours)²`. Each dry hour takes off at least
 * one hour and at most `maxRate` hours (`maxDryingRate`) of weather-sped drying.
 *
 * **New rain adds to the water still in the rock, not to a storm total**
 * (2026-11-09). `R` is turned back into the rain that would need it, the hour's
 * rain is added, and `R` is sized again from the sum. Rain that never stops
 * adds up exactly as a storm total did. Rain after a dry spell adds to what is
 * left: until this change it was added to everything that had fallen in the
 * last 24 hours and the drying since was thrown away, so 0.3 mm eighteen hours
 * after a soak took dolomite from 74 to 0 for another full day, while the same
 * 0.3 mm twenty-five hours after cost 19 points. The other half of the old
 * rule let rain more than a day after a soak add nothing unless it was the
 * bigger storm; now it adds its share.
 *
 * **The one-hour floor is the drying ceiling** (owner, 2026-11-02): rock reads
 * dry within its `maxHours` of real time after the rain stops, however cool,
 * still or humid those hours were — **above freezing**. Given `faceC`, an hour
 * whose face is at or below `FREEZE_FACE_C` holds its water as ice (owner,
 * 2026-12-12): it dries only at the weather's own rate, with no floor, and not
 * at all when the air is near ice saturation (`iceCanSublimate`). The water
 * left when it thaws still needs its hours, so sandstone's wait starts again
 * from where the ice held it, never from dry. The series' assumed first-hour soak
 * never freezes, before or after real rain: the floor works it off and only the
 * real water above it turns to ice (#787). Before the floor, Sandstone read Wet 17 at 11am on
 * 2026-10-31, three days after rain, while a friend stood at bone-dry rock;
 * the clock had credited a few hours of the seventy since.
 *
 * **Rain sets the clock back by its size** (owner, 2026-10-26). The ramp runs
 * over the rock's whole window, so a mist that needs two hours of a 24-hour
 * window dips the score to ~92 rather than 0, and only a full soak reaches 0.
 * Before, the ramp ran over the storm's own need, so every wetting hour read 0
 * and only the recovery scaled: Barn Bluff on 2026-10-25 scored 0 from noon on
 * about 0.03" forecast over a dry afternoon. The time to dry is unchanged. Rain
 * still falling at `FALLING_RAIN_MM` or more reads wet regardless.
 *
 * The series' first hour is treated as fully soaked, because the rain before it
 * is unknown (issue #176) — the direction to be wrong in.
 */
export function drynessTrack(
  hours: readonly WeatherHour[],
  evaluated: readonly HourlyConditions[],
  maxHours: number,
  wetThresholdMm: number,
  maxRate: number,
  /** Each hour's face temperature (`faceTemperatureC`); absent, no hour freezes. */
  faceC?: readonly (number | null)[],
  /** Which walk: the series' assumed first-hour soak (#176), or rock dry before the series (`pastHours`' bound). */
  start: 'soaked' | 'dry' = 'soaked',
): (number | null)[] {
  const fullSoakMm = FULL_SOAK_IN * 25.4
  const needFor = (mm: number): number => maxHours * Math.min(1, Math.sqrt(mm / fullSoakMm))
  /** The rain that would need `remaining` hours: `needFor` run backwards. A full window is a full soak. */
  const rainFor = (remaining: number): number =>
    maxHours <= 0 ? 0 : fullSoakMm * Math.pow(Math.min(1, remaining / maxHours), 2)
  let remainingR = start === 'soaked' ? maxHours : 0
  // After an hour whose rain is unknown, withhold until a full window would have dried.
  let unknownR = 0
  // **The assumed soak is tracked apart from real water** (#787). It never freezes: the floor
  // works it off within `maxHours`, frozen or not, so rain we never saw cannot read as frozen
  // Wet. Only the water above it, real rain, turns to ice. Until #787 one wetting hour of any
  // size made all of it real: a 0.06 mm trace held soft sandstone's assumed soak frozen for a week.
  let assumedR = remainingR
  const out: (number | null)[] = []

  for (let i = 0; i < hours.length; i++) {
    const h = hours[i]!
    const p = h.precip_mm
    const wetMm: number | null = p === null || !Number.isFinite(p) ? null : p

    if (wetMm === null) {
      unknownR = maxHours
    } else if (wetMm >= wetThresholdMm) {
      // Never less than before: `needFor` rises with rain, and float error must not dry the rock.
      const realMm = Math.max(0, rainFor(remainingR) - rainFor(assumedR)) + wetMm
      remainingR = Math.max(remainingR, needFor(rainFor(remainingR) + wetMm))
      // Past a full soak the real water displaces the assumed: a real soak leaves none of it.
      assumedR = Math.min(assumedR, needFor(Math.max(0, rainFor(remainingR) - realMm)))
    } else {
      const e1 = evaluated[i]?.diagnostics.effective_dry_hours ?? null
      const e0 = i > 0 ? (evaluated[i - 1]?.diagnostics.effective_dry_hours ?? null) : null
      const raw = e1 !== null && e0 !== null ? e1 - e0 : null
      // An unknown face is frozen: the clock does not run on what it cannot read.
      const face = faceC === undefined ? undefined : (faceC[i] ?? null)
      const frozen = face !== undefined && (face === null || face <= FREEZE_FACE_C)
      // Every dry hour above freezing credits at least one (owner, 2026-11-02).
      const floorInc = raw === null ? 0 : Math.min(Math.max(raw, 1), maxRate)
      let inc = 0
      if (raw === null) inc = 0
      else if (!frozen) inc = floorInc
      else if (face !== null && face !== undefined && iceCanSublimate(h.dewpoint_c, face)) {
        // Ice: the weather's own rate at the face, no floor (owner, 2026-12-12).
        // Not `raw`, which ran at a surface the sun warmed past freezing. Water's
        // saturation over-reads ice's by about 3% at -3 °C: a slightly fast clock.
        const rate = dryingRateMultiplier({ surfaceTempC: face, dewPointC: h.dewpoint_c, windKmh: h.wind_kmh })
        inc = rate === null ? 0 : Math.min(Math.max(rate, 0), maxRate)
      }
      // A gap's withholding is not water, so ice does not prolong it.
      unknownR = Math.max(0, unknownR - floorInc)
      if (!frozen) {
        remainingR = Math.max(0, remainingR - inc)
        assumedR = Math.max(0, assumedR - inc)
      } else {
        // The real water is what the clock holds above the assumed soak, as rain; it dries at
        // the ice rate while the assumed soak keeps the floor. Sized together again, as rain adds.
        const realR = Math.max(0, needFor(Math.max(0, rainFor(remainingR) - rainFor(assumedR))) - inc)
        assumedR = Math.max(0, assumedR - floorInc)
        remainingR = needFor(rainFor(assumedR) + rainFor(realR))
      }
      assumedR = Math.min(assumedR, remainingR)
    }

    if (evaluated[i]?.diagnostics.effective_dry_hours == null || wetMm === null || unknownR > 0) {
      out.push(null)
      continue
    }
    // Rain falling zeroes the hour; snow falling is water on the clock and the cap's to hold (2026-12-16).
    const rainMm = rainOf(h)
    out.push(rainMm !== null && rainMm >= FALLING_RAIN_MM ? 0 : remainingRamp(remainingR, maxHours))
  }
  return out
}

/**
 * `wet` while more than `MAX_HOURS − MIN_HOURS` of drying remains, `dry` when
 * none remains. The ramp runs over the full window, so only rain
 * needing more than that reads `wet` once it stops; less reads
 * `drying` from its first dry hour. Rain still falling is the caller's to add
 * (`fallingOn`): `FALLING_RAIN_MM` already zeroes dryness, and rock that
 * breaks when wet reads `wet`, and scores 0, under any rain (`finish`).
 */
export function rockLevelA(dryness: number | null, rockType: RockType): RockLevel | null {
  if (dryness === null || !Number.isFinite(dryness)) return null
  if (dryness >= 1) return 'dry'
  const wetBelow = Math.pow(MIN_HOURS[rockType] / MAX_HOURS[rockType], 2)
  return dryness < wetBelow ? 'wet' : 'drying'
}

/**
 * **Rain landing on rock that breaks when wet makes it `wet`, however light**
 * (review of #397). The scaled ramp reads six hours of 0.4 mm/h drizzle on
 * quartz arenite as dryness 0.27, above its `wet` line, so without this the
 * rock read Drying while it was still drizzling and those hours could join a
 * best window. Since 2026-12-12 (owner) the hour's score is 0 too: Sandstone
 * read 62 and Wet at once under 5 mm/h of radar rain.
 */
function fallingOn(rainMm: number | null, wetThresholdMm: number, rockType: RockType): boolean {
  return breaksWhenWet(rockType) && rainMm !== null && rainMm >= wetThresholdMm
}

function median(xs: readonly number[]): number {
  const a = [...xs].sort((p, q) => p - q)
  const x = 0.5 * (a.length - 1)
  const lo = Math.floor(x)
  return a[lo]! + (a[Math.min(lo + 1, a.length - 1)]! - a[lo]!) * (x - lo)
}

export type CragAOptions = {
  rockType: RockType
  /** The crag itself — where the eight walls are placed for the sun. */
  lat: number
  lon: number
  /** The reader's temperature range; absent is Crag A's own. */
  range?: TempRangeC
}

/**
 * An hour of Crag A: the crag's readings, plus the rock temperature on the
 * warmest and coolest of its eight compass walls. Barn Bluff, 2026-10-04: the
 * south face baked at a modelled 92 °F while a shaded face sat at 74 °F under
 * 68 °F air, and the score, which reads air temperature, cannot tell them apart.
 */
export type CragAHour = HourlyConditions & {
  rock_sun_shade: RockSunShade | null
  /**
   * `T_mass − dew`, °C, with no sun added: a fully shaded wall's margin, the
   * horizontal series' own (`condensationMarginC`). The Crag tab's damp word on
   * a wall the reader watches (#713, owner 2026-11-29). Not scored, and not the
   * gate: `condensation_margin_c` stays that.
   */
  shade_margin_c: number | null
  /**
   * The hour's dryness does not rest on the series' assumed first-hour soak
   * (#176): the walk from rock dry before the series reads the same. Not
   * published; `pastHours` publishes a history hour only when it is true (#787).
   */
  start_free: boolean
}

/** Null when any wall's temperature is missing — a pair from seven walls could miss the sunniest. */
function sunShade(walls: readonly (number | null)[]): RockSunShade | null {
  if (walls.some((t) => t === null || !Number.isFinite(t))) return null
  const ts = walls as number[]
  return { sun_c: Math.max(...ts), shade_c: Math.min(...ts) }
}

/**
 * **Crag A — the crag's score, and the only score a location carries.** The
 * drying clock runs on eight vertical walls, one per compass point, and each
 * hour's dryness is their median. A location's recorded aspect and angle are
 * deliberately not inputs: the crag score describes the crag as a whole, and a
 * specific wall is scored by `evaluateWallA` instead.
 *
 * Returns `HourlyConditions` widened by the sun/shade pair, so `bestWindow` and
 * the published projection read it unchanged.
 */
export function evaluateCragA(
  hours: readonly WeatherHour[],
  options: CragAOptions,
): CragAHour[] {
  const { rockType } = options
  // The rock temperature and margin come from the unscaled horizontal series;
  // only the drying clock runs on the eight walls.
  const flat = evaluateHourlyConditions(hours, { rockType, cliffAngleDeg: 0, wall: null })
  const maxHours = dryingWindowHours(rockType, 0).maxHours
  const walls = CRAG_ASPECTS.map((aspectDeg) => {
    const wall = { lat: options.lat, lon: options.lon, aspectDeg, cliffAngleDeg: 0 }
    const evaluated = evaluateHourlyConditions(hours, { rockType, cliffAngleDeg: 0, wall })
    // No skyline at the crag level: each compass wall sees the sun its direction allows.
    const face = faceTemperatureC(hours, sunWarmingC(hours, wall))
    return {
      evaluated,
      dry: drynessTrack(hours, evaluated, maxHours, WET_MM, maxDryingRate(rockType), face),
      fromDry: drynessTrack(hours, evaluated, maxHours, WET_MM, maxDryingRate(rockType), face, 'dry'),
    }
  })
  return flat.map((h, i) => {
    const xs = walls.map((w) => w.dry[i] ?? null)
    const dry = xs.some((x) => x === null) ? null : median(xs as number[])
    const ys = walls.map((w) => w.fromDry[i] ?? null)
    const fromDry = ys.some((y) => y === null) ? null : median(ys as number[])
    // No one wall's clock, so no one wall's drying hours.
    const raining = fallingOn(rainOf(hours[i]!), WET_MM, rockType)
    const gains = walls.map((w) => w.evaluated[i]?.diagnostics.solar_gain_c ?? null)
    return {
      ...finish(h, hours[i]!, dry, rockType, null, raining, gains, options.range),
      rock_sun_shade: sunShade(walls.map((w) => w.evaluated[i]?.t_surface_c ?? null)),
      // The flat series carries no wall, so its margin is the mass with no sun.
      shade_margin_c: h.condensation_margin_c,
      start_free: dry !== null && dry === fromDry,
    }
  })
}

export type WallAOptions = {
  rockType: RockType
  /** The wall being scored: its aspect, angle (stored convention) and position. */
  wall: WallOrientation
  /**
   * The wall's lidar skyline (`SUN_WALLS`), which decides when terrain lets
   * direct sun reach it. Absent, only the way the wall faces decides, which
   * reads a shaded wall as sunlit: hotter, the direction to be wrong in.
   */
  skyline?: SunWall | null
  /** Trees keep direct sun off this wall (owner field report). No sun warming at all. */
  treeShaded?: boolean
  /** The reader's temperature range, as Crag A takes it; absent is Wall A's own. */
  range?: TempRangeC
}

/** Instants per hour at which the skyline is asked whether the sun is on the wall. */
export const SUN_SAMPLES_PER_HOUR = 4

/**
 * The share of the hour ending at `endMs` that the skyline lets the sun onto
 * the wall, 0-1, from `SUN_SAMPLES_PER_HOUR` instants. Geometry only: cloud is
 * the shortwave's business.
 */
export function sunShareOfHour(skyline: SunWall, endMs: number): number {
  return (
    Array.from({ length: SUN_SAMPLES_PER_HOUR }, (_, k) =>
      sunOnWallAt(skyline, endMs - ((k + 0.5) / SUN_SAMPLES_PER_HOUR) * 3_600_000),
    ).filter(Boolean).length / SUN_SAMPLES_PER_HOUR
  )
}

/**
 * **How much direct sun warms the wall above air temperature, °C, per hour.**
 * Wall A's heat and cold read air plus this (owner, 2026-10-30): on 2026-10-04
 * and 2026-10-19 Winter Wall at Red Wing was too hot to climb in 60s air while
 * the shaded side was jacket weather, and Crag A scored both 100.
 *
 * Only the sun's disc counts (`wallBeamWm2`), times the share of the hour the
 * skyline lets it through, through the same sol-air term and the same
 * `SURFACE_TAU_HOURS` lag as `T_surface`. Sky and ground light are left out on
 * purpose: they reach a shaded face too, and counting them read every shaded
 * Red Wing wall 7-10 °F above air on clear summer afternoons, which climbers
 * do not report. Cloud is already in the shortwave, so an overcast hour warms
 * little.
 *
 * Null when the sun was not measured (shortwave, air or wind missing), except
 * on a tree-shaded wall, which reads 0 whatever the sky did.
 */
export function sunWarmingC(
  hours: readonly WeatherHour[],
  wall: WallOrientation,
  skyline: SunWall | null = null,
  treeShaded = false,
): (number | null)[] {
  if (treeShaded) return hours.map(() => 0)
  const out: (number | null)[] = []
  let previous: number | null = null
  for (const h of hours) {
    const end = Date.parse(h.valid_at)
    let instant: number | null = null
    const ho = surfaceCoefficient(h.air_temp_c, h.wind_kmh)
    if (Number.isFinite(end) && ho !== null && ho > 0) {
      // Open-Meteo's shortwave is the mean of the hour before its stamp.
      const beam = wallBeamWm2(h.shortwave_wm2, new Date(end - 1_800_000), wall)
      if (beam !== null) {
        const reached = skyline === null ? 1 : sunShareOfHour(skyline, end)
        instant = (SOLAR_ABSORPTANCE * beam * reached) / ho
      }
    }
    previous = laggedSurfaceC(previous, instant)
    out.push(previous)
  }
  return out
}

/**
 * **A face's temperature for the freeze lock**, °C per hour: the air plus the
 * direct sun on that wall (`sunWarmingC`). Unmeasured sun counts as none, so a
 * gap reads colder, the direction to be wrong in; unknown air is unknown.
 */
export function faceTemperatureC(hours: readonly WeatherHour[], sunWarming: readonly (number | null)[]): (number | null)[] {
  return hours.map((h, i) => (h.air_temp_c === null || !Number.isFinite(h.air_temp_c) ? null : h.air_temp_c + (sunWarming[i] ?? 0)))
}

/**
 * **Wall A — one specific wall's score, and never a crag's.** The same model as
 * Crag A on the one recorded wall, with the overhang's rain shelter applied.
 *
 * Its heat and cold read the sun on this wall (`sunWarmingC`); its drying
 * clock still credits sun the skyline or trees may block.
 *
 * `buildHourlyReadings` calls it for each lidar wall of a crag with confirmed
 * sun and shade (#445), published beside the crag's score as
 * `HourlyReadings.walls`. It must never be substituted for a location's crag
 * score.
 */
export function evaluateWallA(
  hours: readonly WeatherHour[],
  options: WallAOptions,
): HourlyConditions[] {
  const { rockType, wall } = options
  const scale = shelterScale(wall.cliffAngleDeg)
  const sheltered =
    scale === 1
      ? hours
      : hours.map((h) => ({
          ...h,
          precip_mm: h.precip_mm === null ? null : h.precip_mm * scale,
          ...(h.rain_mm === undefined ? {} : { rain_mm: h.rain_mm === null ? null : h.rain_mm * scale }),
        }))
  const evaluated = evaluateHourlyConditions(sheltered, {
    rockType,
    cliffAngleDeg: wall.cliffAngleDeg,
    wall,
  })
  const maxHours = dryingWindowHours(rockType, Math.max(0, wall.cliffAngleDeg)).maxHours
  const sun = sunWarmingC(hours, wall, options.skyline ?? null, options.treeShaded ?? false)
  const dry = drynessTrack(
    sheltered,
    evaluated,
    maxHours,
    scale < 1 ? SHELTERED_WET_MM : WET_MM,
    maxDryingRate(rockType),
    faceTemperatureC(hours, sun),
  )
  const wetThreshold = scale < 1 ? SHELTERED_WET_MM : WET_MM
  return evaluated.map((h, i) =>
    finish(
      h,
      hours[i]!,
      dry[i] ?? null,
      rockType,
      h.diagnostics.effective_dry_hours,
      fallingOn(rainOf(sheltered[i]!), wetThreshold, rockType),
      [h.diagnostics.solar_gain_c],
      options.range,
      sun[i] ?? null,
    ),
  )
}

function finish(
  base: HourlyConditions,
  weather: WeatherHour,
  dryness: number | null,
  rockType: RockType,
  effectiveDryHours: number | null,
  rainingOnFragile: boolean,
  /** Each wall's lagged solar gain, for the published condensation margin: Crag A's eight, Wall A's one. */
  wallSolarGainC: readonly (number | null)[],
  range?: TempRangeC,
  sunWarming: number | null = 0,
): HourlyConditions {
  const massTempC = base.diagnostics.t_mass_c
  const air = weather.air_temp_c
  const dew = weather.dewpoint_c
  // The median wall's margin, sun included, for the Crag tab's Condensation
  // card. Not scored (2026-11-27, `condensationMarginA`).
  const margin = massTempC === null || dew === null ? null : condensationMarginA(massTempC, dew, wallSolarGainC)
  // **Still a gate, though no longer a factor.** A null margin means the series
  // had too little trailing history for `T_mass` (which is also history the
  // drying clock never saw rain in) or a wall's sun was not measured. Both
  // withheld the score while condensation was scored, and they still do:
  // removing a factor must not start scoring hours nobody could read (#34).
  const fp = margin === null ? null : frictionPenaltiesA(air, dew, range, sunWarming)
  const friction = fp === null ? null : frictionFactorA(air, dew, range, sunWarming)
  const snow = snowFactorA(weather.snow_depth_m)
  // Rain on rock that breaks when wet zeroes the hour, not only its word
  // (owner, 2026-12-12: Sandstone read 62 and Wet under 5 mm/h of radar rain).
  const scoredDryness = rainingOnFragile && dryness !== null ? 0 : dryness
  // Falling rain or snow caps the hour under Good (2026-12-16), after every other factor.
  const uncapped =
    scoredDryness === null || friction === null ? null : 100 * Math.min(1, Math.max(0, scoredDryness)) * Math.min(1, Math.max(0, friction)) * snow
  const fallingCap = fallingFactorA(weather.falling, uncapped)
  const raining = weather.falling === 'rain' ? fallingCap : 1
  const snowing = weather.falling === 'snow' ? fallingCap : 1
  const score = scoreA(scoredDryness, friction, snow * fallingCap)
  const penalties: ScorePenalties | null =
    fp === null || scoredDryness === null || score === null
      ? null
      : { wet_rock: Math.min(1, Math.max(0, scoredDryness)), raining, snowing, snow, ...fp }
  const fLevel = frictionLevel(friction)
  const condensing = fp === null ? null : isCondensing(margin)
  const level = rockLevelA(dryness, rockType)
  const rLevel = level !== null && rainingOnFragile ? 'wet' : level
  return {
    valid_at: base.valid_at,
    // Neither score depends on a wall orientation nobody recorded: Crag A reads
    // every direction by design, and Wall A is handed its wall.
    rock: rLevel === null ? null : { level: rLevel, qualified: true },
    // Grip reads no sunlight, so an unrecorded aspect cannot change it.
    friction:
      fLevel === null || condensing === null ? null : { level: fLevel, condensing, qualified: true },
    score,
    t_surface_c: base.t_surface_c,
    condensation_margin_c: margin,
    diagnostics: {
      t_mass_c: massTempC,
      skin_wettedness: null,
      wetness_factor: dryness,
      friction_factor: friction,
      effective_dry_hours: effectiveDryHours,
      // The median wall's gain, the one the margin read: Crag A's `base` is the
      // horizontal series, whose gain no wall sees.
      solar_gain_c:
        wallSolarGainC.length === 0 || wallSolarGainC.some((g) => g === null || !Number.isFinite(g))
          ? null
          : median(wallSolarGainC as number[]),
      penalties,
    },
  }
}

/** Whether an hour's stamp falls in the reader's climbing hours, local, inclusive: the hours a day is read from. */
export function inClimbHours(validAt: string, utcOffsetSeconds: UtcOffset, climbHours: ClimbHours): boolean {
  const lh = wallHourAt(Date.parse(validAt), utcOffsetSeconds)
  return lh !== null && lh >= climbHours.first && lh <= climbHours.last
}

/**
 * **The day's representative hour: the worst hour of the best
 * `DAY_RUN_HOURS`-hour run inside the reader's climbing hours, local.** The
 * default is `DAY_FIRST_HOUR`–`DAY_LAST_HOUR`. Its score is the day's score. A
 * run containing an unscored hour does not count. Null when no run qualifies.
 */
export function dayRepresentative<H extends HourlyConditions>(
  dayHours: readonly H[],
  utcOffsetSeconds: UtcOffset,
  climbHours: ClimbHours = CLIMB_HOURS_DEFAULT,
): H | null {
  const inDay = dayHours.filter((h) => inClimbHours(h.valid_at, utcOffsetSeconds, climbHours))
  let best: H | null = null
  for (let a = 0; a + DAY_RUN_HOURS <= inDay.length; a++) {
    const run = inDay.slice(a, a + DAY_RUN_HOURS)
    // Consecutive in time, not just in the array: a gap in the series breaks the run.
    const t0 = Date.parse(run[0]!.valid_at)
    if (Date.parse(run[run.length - 1]!.valid_at) - t0 !== (DAY_RUN_HOURS - 1) * 3_600_000) continue
    if (run.some((h) => h.score === null)) continue
    let worst = run[0]!
    for (const h of run) if (h.score! < worst.score!) worst = h
    if (best === null || worst.score! > best.score!) best = worst
  }
  return best
}

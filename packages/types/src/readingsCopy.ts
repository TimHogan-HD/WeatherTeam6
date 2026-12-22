/**
 * The copy model for the **v2 scoring model's two readings**, shared by the
 * API, the client and `check:conditions` exactly as `conditionsCopy.ts` shares
 * the five-component one. Phase 3 of
 * `docs/handoffs/weatherteam6-scoring-model-handoff-v1.md`.
 *
 * ## What changed, and why it is not a rewording
 *
 * The old ladder mapped **a number** to a word — `stateLabel(88)` said *"Dry,
 * settled"* — so the words could only ever be as right as the number. That is
 * how a 104 °F day came to read *"Dry, settled"*: heat could cost at most 12 of
 * 100 points, and no amount of care in the copy could see past the arithmetic.
 *
 * Here the words come **first** and the number is derived from them. There is
 * no step at which a good-looking phrase can be attached to a day the model
 * thinks is greasy: `Friction: Poor` renders as *"Poor"* under the word
 * *Friction* whatever the score says. That is the phase's acceptance criterion,
 * and it is structural rather than enforced by a rule someone has to remember.
 *
 * ## Readings are labelled, not narrated — owner decision 2026-09-21
 *
 * The first version of this file wrote the readings as plain English: *"Dry
 * rock · Great friction"*, over two caveat sentences. The owner's verdict was
 * that it was **too wordy and read as fact** — a fluent sentence claims a
 * confidence an estimate has not earned, and the more of them there are the
 * more it sounds like a report rather than a gauge.
 *
 * So every reading is now a **label and a value**, the way an instrument is
 * read: `Dryness — Dry`, `Score — 100` (a `Friction` word went on 2026-10-05). Three consequences
 * worth keeping:
 *
 * - **A surface composes fields; it does not write sentences.** `ReadingField`
 *   is the unit, and `readingFields` is the only place the labels are chosen,
 *   so the bot and the Mini App cannot name the same reading differently.
 * - **The score is one of the readings, not the verdict.** It sits third in the
 *   same row rather than in a headline, which is what "the number becomes
 *   secondary" means once the readings above it are the subject.
 * - **The caveats are fragments, not sentences.** They are still required copy
 *   (below) and they are still on the surface — they are just no longer prose a
 *   reader has to wade through. The mechanism behind them is
 *   `measurements()`, at the end of this file.
 *
 * ## Three things this file must keep
 *
 * **1. No magnitude ever reaches a surface.** The friction reading rests on one
 * unvalidated step — skin wettedness to grip, which no study has measured (see
 * `apps/api/src/lib/scoring/sweatBalance.ts`). The owner's decision was to keep
 * it and quarantine it: **words and ordering reach a screen, numbers do not.**
 * Nothing here accepts a 0-1 factor, and `HourlyReading` does not carry one.
 *
 * **2. The app says the friction reading is an estimate — once.** On How the
 * score works (the Crag tab's Condensation card, which also did, left 2026-12-06),
 * not under every gauge: repeated on every surface it read as boilerplate
 * (owner, 2026-10-02).
 *
 * **3. An unqualified reading is never presented as a measured one.** But it is
 * also not an asterisk on every line: measured live on 2026-09-21, **half of
 * every location's hours are unqualified**, because no location has an aspect
 * recorded and every sunlit hour therefore depends on one.
 * `UNRECORDED_ASPECT_NOTE` is said once per surface.
 */
import type {
  ConditionsWindow,
  HourlyReading,
  ReadingsUnavailableReason,
  RockLevel,
  RockReading,
  ScoreLimit,
} from './hourly.js';
import { clock12 } from './clock.js';
import { wallHourAt, type UtcOffset } from './placeClock.js';
import { modelName } from './conditionsCopy.js';

/** How far from `now` an hour may be and still be called the current conditions. */
export const CURRENT_HOUR_TOLERANCE_MS = 90 * 60_000;

/**
 * The hour covering `now`, or `null` when the series does not reach it.
 *
 * **Shared rather than reimplemented per surface.** The Mini App picks this
 * hour from `GET /hourly/:id` and the API picks it for `GET /conditions/:id`
 * and the bot; two implementations of "which hour is now" is how one screen
 * comes to show a reading an hour older than another for the same crag. The
 * hero's weather and the Today chart's "Now" read it too, so 21:39 is the
 * 22:00 hour on both.
 *
 * `null` rather than the nearest hour when nothing is close: a stored run can
 * be an hour old, and "now" on a reading from three hours ago is a false claim.
 */
export function readingNow<H extends { valid_at: string }>(
  hours: readonly H[],
  nowMs: number,
): H | null {
  let best: H | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const hour of hours) {
    const t = Date.parse(hour.valid_at);
    if (!Number.isFinite(t)) continue;
    const distance = Math.abs(t - nowMs);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = hour;
    }
  }
  return bestDistance <= CURRENT_HOUR_TOLERANCE_MS ? best : null;
}

/**
 * The rock's state, as one word.
 *
 * Three rungs, and they describe **the rock**, never whether to go. `Drying` is
 * a state and not a promise: the drying ramp is least accurate at its end —
 * the day after rain, when the wall looks dry — so the word deliberately stops
 * short of saying the wall is ready.
 */
export const ROCK_LABELS: Record<RockLevel, string> = {
  wet: 'Wet',
  drying: 'Drying',
  dry: 'Dry',
};

/** What `rockWords` adds to `Dry`: in full, and where a tile or a one-line row has no room for it. */
const SNOW_BESIDE_DRY = { full: 'snow on ground', short: 'snow' } as const;

/**
 * The rock's word for one hour, with the snow lying at the crag beside `Dry`:
 * `Dry, snow on ground` (owner, 2026-12-22). The face can be dry while the
 * ledges, the top and the approach are under snow, and `Dry` alone read as
 * nothing in the way. Words only: the score already counts the snow.
 *
 * The snow is the score's own (`held_back_by`), so the word and the points
 * cannot disagree. An hour with no causes (no score, or an older API) says
 * `Dry` and nothing about snow either way. `Wet` and `Drying` keep their word.
 */
export function rockWords(
  reading: Pick<HourlyReading, 'rock' | 'held_back_by'> | null | undefined,
  room: 'full' | 'short' = 'full',
): string | null {
  const level = reading?.rock?.level;
  if (level === undefined) return null;
  const snow = level === 'dry' && reading?.held_back_by?.includes('snow') === true;
  return snow ? `${ROCK_LABELS[level]}, ${SNOW_BESIDE_DRY[room]}` : ROCK_LABELS[level];
}

/**
 * One reading, as a gauge is read: what it measures, and what it says.
 *
 * **The label is part of the copy model, not of the surface.** A field whose
 * label a component chose would let the bot call this *Rock* while the Mini App
 * calls it *Dryness*, which is the same drift `summarizeConditions` existed to
 * prevent for the sentence it replaced.
 */
export type ReadingField = {
  /** What is being read — `Dryness`, `Score`, `Good hours`. */
  label: string;
  /** What it reads — `Dry`, `100`, `7am–11am`. Never a magnitude. */
  value: string;
};

/** The rock reading's name. A property, like *Humidity* — not the subject, *Rock*. */
export const DRYNESS_LABEL = 'Dryness';
/** Said wherever the drying table's hours print, on screen and read aloud: they are nobody's measurement (UX-05). */
export const DRYING_HOURS_CAVEAT = 'Climbers’ rules of thumb: nobody has measured them.';
/** The derived number's name. Third and last, by the phase's design. */
export const SCORE_LABEL = 'Score';
/** The day's window. Not a reading of *now*, which is why it is not in `readingFields`. */
export const WINDOW_LABEL = 'Good hours';
/**
 * The Today tab's card on what is holding the score down (issue #218), the score
 * after it: `Why it is 58`. How the score works names the card by the same words.
 */
export const WHY_TITLE = 'Why it is';

export const SCORE_LIMIT_LABELS: Record<ScoreLimit, string> = {
  wet_rock: 'Wet rock',
  raining: 'Raining',
  snowing: 'Snowing',
  snow: 'Snow',
  heat: 'Heat',
  humidity: 'Humidity',
  cold: 'Cold',
};

/**
 * The rules behind Crag A's penalties that copy may name. **Pinned to the model
 * by `cragModel.test.ts`**, so an explanation cannot drift from the code it
 * explains. Rules, not readings: none of these is a factor's value.
 */
export const SCORE_MODEL_FACTS = {
  /** Dew point, °F, above which the humidity penalty starts. */
  dewStartF: 54,
  /**
   * Margin, °C, between the rock and its dew point that the Condensation card
   * calls near. Not a penalty: condensation left the score on 2026-11-27.
   */
  condensationClearMarginC: 2,
  /** A day's score: the worst hour of its best run of this many hours… */
  dayRunHours: 3,
  /** …between these local hours, inclusive. */
  dayFirstHour: 8,
  dayLastHour: 18,
  /** Good hours: the longest run of hours scoring at least this. */
  goodHoursMinScore: 60,
  /**
   * °F past either end of the reader's range over which grip fades by a factor
   * of e. Draws the shape of the fade on How the score works; never printed.
   */
  tempFadeScaleF: 21.6,
  /** A storm of this many inches or more needs the rock's full drying time. */
  fullSoakIn: 0.4,
  /** Rain falling at this many inches an hour or more scores the hour 0. */
  fallingRainInPerHour: 0.02,
  /** The drying clock counts rain due up to this many hours ahead. */
  rainLeadHours: 2,
  /** Snow on the ground at or past this many inches takes the most it can; less takes less. */
  snowFullIn: 8,
  /** An hour with rain or snow falling scores at most this: one under the Good line (owner, 2026-12-16). Rain from `fallingRainInPerHour` scores 0. */
  fallingMaxScore: 59,
} as const;

/**
 * The local hour from which today has no score, on the default climbing hours:
 * the last `dayRunHours`-hour run loses its first hour then. An hour is the one
 * that starts at its time, so a last climbing hour of 6 PM runs to 7.
 * `hourlyReadings.test.ts` holds it to the minute.
 */
export const TODAY_SCORE_ENDS_HOUR = SCORE_MODEL_FACTS.dayLastHour - SCORE_MODEL_FACTS.dayRunHours + 2;

/** The reader's temperature range in °F, or null while it is not known. */
export type RangeF = { low: number; high: number } | null;

/**
 * Why one penalty is costing points, in a few words: `air above your 60°F
 * high`. A rule the reader can check against the figures on screen, never the
 * penalty's size. Without the reader's range, the range is named but not
 * quoted rather than guessed.
 */
export function heldBackReason(limit: ScoreLimit, rock: RockReading | null, range: RangeF): string {
  switch (limit) {
    case 'wet_rock':
      return rock?.level === 'wet' ? 'wet' : 'drying';
    case 'raining':
    case 'snowing':
      return 'falling';
    case 'snow':
      return 'on the ground';
    case 'heat':
      return range === null ? 'above your range' : `above ${range.high}°F`;
    case 'humidity':
      return `dew point over ${SCORE_MODEL_FACTS.dewStartF}°F`;
    case 'cold':
      return range === null ? 'below your range' : `below ${range.low}°F`;
  }
}

/**
 * What is holding the score down, most limiting first, one field per penalty:
 * `Heat · air above your 60°F high`. One `Nothing` field when the API named
 * none. **Words and order only**: how much each one costs is a judgement call
 * the screen does not print.
 */
/**
 * The causes this client can name, in the API's order. **API and client deploy
 * separately**: an API from before 2026-11-27, or a cached response, still sends
 * `condensation`, which is no longer a penalty. A cause the client has no words
 * for is left out rather than printed as `undefined`.
 */
export function knownScoreLimits(limits: readonly string[]): ScoreLimit[] {
  return limits.filter((l): l is ScoreLimit => Object.hasOwn(SCORE_LIMIT_LABELS, l));
}

export function heldBackFields(
  limits: readonly ScoreLimit[],
  rock: RockReading | null,
  range: RangeF,
): ReadingField[] {
  // Empty when nothing costs a point on its own; the surface then shows no breakdown at all.
  return knownScoreLimits(limits).map((l) => ({ label: SCORE_LIMIT_LABELS[l], value: heldBackReason(l, rock, range) }));
}

/**
 * The rock reading, as a labelled field.
 *
 * **A missing reading is not invented.** A `Reading` has no "unknown" level —
 * `null` means the model could not read it — and writing *"Dry"* for a wall
 * nobody could measure is defect class 1. It is simply absent: an empty row,
 * not a dash that reads as a measurement of nothing.
 *
 * **The score is deliberately not here**; `summarizeReadings` writes it.
 */
export function readingFields(reading: Pick<HourlyReading, 'rock' | 'held_back_by'> | null): ReadingField[] {
  const value = rockWords(reading);
  return value === null ? [] : [{ label: DRYNESS_LABEL, value }];
}

/**
 * A field on a **text** surface, where there is no layout to do the labelling:
 * `Dryness: Dry`.
 *
 * The Mini App sets the label above the value and needs no punctuation; the bot
 * has one column and does. Shared so that the two cannot come to punctuate the
 * same reading differently — the labels themselves are already shared, and this
 * is the rest of the same argument.
 */
export function fieldLine(field: ReadingField): string {
  return `${field.label}: ${field.value}`;
}

/**
 * An instant on the location's own wall clock, as `7am` / `12pm` / `11pm`.
 *
 * `utcOffsetSeconds` is **the location's**, never the viewer's — the same rule
 * as `HourlySample.local_date`, and for the same reason (#33). A non-finite
 * offset degrades to UTC rather than producing an `Invalid Date`, matching
 * `localDateString`.
 */
export function formatLocalHour(validAt: string, utcOffsetSeconds: UtcOffset): string | null {
  const t = Date.parse(validAt);
  if (!Number.isFinite(t)) return null;
  const hour = wallHourAt(t, utcOffsetSeconds) ?? new Date(t).getUTCHours();
  return clock12(hour, 'compact');
}

/**
 * How many hours a window has to span before it is "all day".
 *
 * A published day runs 00:00 to 23:00 local at an hourly step, so 24 marks is
 * every hour there is. **Today is the exception and it is the common case**:
 * the series starts at the current hour, so a window covering every remaining
 * hour of today is not all day and does not claim to be — it names its span.
 */
const FULL_DAY_HOURS = 24;

/**
 * The day's window, as the **value** of a `Good hours` field: `7am–11am`.
 *
 * It used to be the sentence *"Good from 7am to 11am"*, and the sentence is
 * what the owner's 2026-09-21 verdict was about. The span is the fact; "good"
 * is the label above it. **That word is about the combined number clearing the
 * window minimum**, not about the friction rung that shares it — the friction
 * field beside it names that rung, and the two have different subjects.
 *
 * `null` is a real answer and it is not an error: no contiguous run of hours
 * cleared the minimum. It reads `None` rather than falling back to the day's
 * best hour, which would present the least bad hour of a wet day as a window.
 */
export function windowValue(
  window: ConditionsWindow | null,
  utcOffsetSeconds: UtcOffset,
): string {
  if (window === null) return 'None';
  if (window.hours >= FULL_DAY_HOURS) return 'All day';

  const from = formatLocalHour(window.from, utcOffsetSeconds);
  const to = formatLocalHour(window.to, utcOffsetSeconds);
  // An unparseable instant is a gap, not an hour. Naming a span we cannot read
  // the ends of would print "null–null"; saying how long it runs is the part
  // still backed by the data.
  if (from === null || to === null) return `${window.hours}h`;
  // A one-hour window has no span to name, and "7am–7am" reads as a rendering
  // fault rather than as a single hour.
  if (from === to) return from;
  return `${from}–${to}`;
}

/**
 * Why there are no readings at all. **Named rather than a literal**, so adding
 * a reason is a compile error here until it has copy of its own — the same
 * mechanism as `scoreUnavailableLine`.
 *
 * These stay sentences. They are the one case where there is nothing to label,
 * and none of them may read as "conditions are bad" — they are statements about
 * *us*, exactly as `scoreUnavailableLine`'s are.
 */
export function readingsUnavailableLine(reason: ReadingsUnavailableReason): string {
  switch (reason) {
    case 'model_unavailable':
      // The thermal model is one named model and is never substituted (#155).
      // "No forecast" would be wrong — the weather columns on the same response
      // may well have come back from a different model.
      return 'Rock conditions unavailable right now.';
    case 'insufficient_history':
      // Not a failure and not permanent: `T_mass` needs about four days of
      // trailing temperature, which arrives with the next scheduled collection.
      return 'Rock conditions available in about an hour.';
    case 'not_a_climbing_location':
      // Saved as a place rather than a crag. Deliberately not phrased as an
      // error — nothing went wrong, and the reader chose this.
      return 'Saved as a place, not a crag.';
  }
}

/**
 * The copy for an hour whose answer depends on a wall orientation nobody has
 * recorded. **Unreachable under Crag A**, which reads every direction by design
 * and marks every reading qualified; kept for whatever surface scores walls.
 *
 * **Deliberately not an upper bound.** Those hours use unscaled horizontal
 * irradiance, which reads a vertical wall hot under a high sun — but a
 * sun-facing wall under a low winter sun can exceed horizontal, so the copy
 * must not promise "at most this warm". It says the input is missing and that
 * the reading leans warm, which is what the data supports.
 */
export const UNRECORDED_ASPECT_NOTE = 'Wall direction not set, so sunny hours may read warm';

export type ReadingsSummaryInput = {
  /** The hour being summarised — normally the hour covering now. */
  reading: HourlyReading | null;
  /** The day's best contiguous run, for the window field. */
  window: ConditionsWindow | null;
  /** The location's own offset, for the window's clock times. */
  utcOffsetSeconds: UtcOffset;
  /** Set when there are no readings at all; `reading` and `window` are then null. */
  unavailableReason: ReadingsUnavailableReason | null;
  /**
   * The reader's temperature range, quoted in the heat and cold reasons. Absent
   * or null while preferences load: the reason then names the range unquoted.
   */
  rangeF?: RangeF;
};

export type ReadingsSummary = {
  /**
   * `Dryness`. Empty when the rock could not be read; a surface renders
   * nothing rather than a dash that reads as a measurement of nothing.
   *
   * **No friction word** (owner, 2026-10-05): grip from the air is half of the
   * score and stays in it, but as a word it graded an unvalidated estimate and
   * read `Great` on wet rock. What it costs a score is in the breakdown.
   */
  readings: ReadingField[];
  /**
   * The score as a field, for a surface that writes it — **third, after the
   * readings, never above them**.
   *
   * `null` when the score was not computed. **No alert withholds it** (owner,
   * 2026-10-29): a warning is shown beside the score, never instead of it,
   * until the app has an alert system deep enough to justify hiding a number.
   */
  scoreField: ReadingField | null;
  /** The bare score, for a surface that draws rather than writes it. */
  score: number | null;
  /**
   * What is holding the score down, from `heldBackFields`. `null` with the score, and when the API did not send
   * the order.
   */
  heldBack: ReadingField[] | null;
  /** `Good hours` and its span. `null` when there are no readings at all. */
  window: ReadingField | null;
  /**
   * The caveats this surface must print, in order — fragments, meant to be
   * joined and set small. The friction estimate note is said once, on the
   * Crag tab's Condensation card.
   */
  notes: string[];
  /** The sentence for "no readings at all". `null` when there are readings. */
  unavailableLine: string | null;
};

/**
 * Everything a surface says about one hour's readings, in one place.
 *
 * ## No alert suppression
 *
 * Until 2026-10-29 an active Severe+ alert dropped the number and named the
 * alert, and the number waited for the alerts query. The owner removed both:
 * one warning hid every day's score regardless of when it applied, and any
 * Severe warning counted, relevant to climbing or not. Withholding a score for
 * safety needs a deeper alert and warning system first. Until then the alerts
 * show in their own banner beside the score, and the score stays out of safety
 * by measuring only rock and grip.
 *
 * There is **no component-based suppression**, because there are no components.
 * A day with `Friction: Poor` cannot render a bare good-looking summary for the
 * structural reason that the row on screen *is* the friction reading — not
 * because a rule caught it.
 */
export function summarizeReadings(input: ReadingsSummaryInput): ReadingsSummary {
  const {
    reading,
    window,
    utcOffsetSeconds,
    unavailableReason,
  } = input;

  if (unavailableReason !== null) {
    return {
      readings: [],
      scoreField: null,
      score: null,
      heldBack: null,
      window: null,
      notes: [],
      unavailableLine: readingsUnavailableLine(unavailableReason),
    };
  }

  const rock = reading?.rock ?? null;
  const friction = reading?.friction ?? null;

  const score = reading?.score ?? null;

  const notes: string[] = [];
  // That friction is an estimate is said once, on How the score works — not under every gauge
  // (owner, 2026-10-02).
  // One note for the whole surface rather than a mark per hour. `qualified` is
  // false for roughly half of every location's hours until Phase 4 writes an
  // aspect, so a per-row flag would be on more rows than off.
  if (rock?.qualified === false || friction?.qualified === false) {
    notes.push(UNRECORDED_ASPECT_NOTE);
  }

  return {
    readings: readingFields(reading),
    scoreField: score === null ? null : { label: SCORE_LABEL, value: String(score) },
    score,
    // `== null`: an older API omits the field, and `undefined` is not a gap to print.
    heldBack:
      score === null || reading?.held_back_by == null
        ? null
        : heldBackFields(reading.held_back_by, rock, input.rangeF ?? null),
    window: { label: WINDOW_LABEL, value: windowValue(window, utcOffsetSeconds) },
    notes,
    unavailableLine: null,
  };
}

/** `GFS, ECMWF and ICON`. */
function nameList(names: readonly string[]): string {
  return names.length === 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Where the Precip tab's figures came from, or `null` when the response did
 * not say — an older API, or no model answered — so nothing is named that the
 * response does not back. Radar is named only when the response says it
 * decided an hour (`rain_radar`, issue #468).
 */
export function recentPrecipSource(models: readonly string[] | undefined, radar?: boolean): string | null {
  if (models === undefined || models.length === 0) return null;
  const names = [...new Set(models.map(modelName))];
  return `From ${nameList(names)} forecasts${radar === true ? ', checked against NOAA radar' : ''}.`;
}

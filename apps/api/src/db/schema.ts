import type { FEEDBACK_KINDS, FORECAST_VERDICTS, FrictionLevel, OBSERVED_CONDITIONS, RockLevel, RockType } from '@weatherteam6/types'
import {
  pgTable,
  pgEnum,
  uuid,
  text,
  boolean,
  numeric,
  integer,
  timestamp,
  date,
  jsonb,
  unique,
  doublePrecision,
  primaryKey,
  index,
  check,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'

// Enum types

/**
 * **Spelled out, and then checked against `ROCK_TYPES`.** Drizzle needs literals
 * here — it reads this array to generate the migration, so a spread of an
 * imported constant produces an enum with no members. The `satisfies` below is
 * what stops that literal drifting from the shared list: adding a value to
 * `ROCK_TYPES` without adding it here fails the typecheck rather than shipping a
 * type the database will reject on insert.
 *
 * **Order is append-only.** `ALTER TYPE … ADD VALUE` puts new members at the end
 * of the Postgres type unless told otherwise, and the migration is generated from
 * the diff of this array, so reordering it would produce a migration that
 * recreates the type rather than extends it. The human-facing order lives in
 * `ROCK_TYPES`; this one is history.
 */
const ROCK_TYPE_ENUM_VALUES = [
  'sandstone',
  'limestone',
  'granite',
  'basalt',
  'unknown',
  'basalt_dense',
  'basalt_vesicular',
  // The rest of rock-drying-research.md §7, migration 0015. Appended, never
  // reordered: a Postgres enum's order is its declaration order.
  'granite_weathered',
  'anorthosite',
  'syenite_porous',
  'rhyolite',
  'tuff_welded',
  'tuff_nonwelded',
  'volcanic_breccia',
  'quartzite',
  'slate',
  'gneiss_schist',
  'sandstone_quartz_arenite',
  'sandstone_ferruginous',
  'sandstone_arkose',
  'sandstone_eolian',
  'sandstone_soft',
  'limestone_dense',
  'limestone_porous',
  'dolomite',
  'carbonate_cherty',
  'conglomerate',
] as const satisfies readonly RockType[]

export const rockTypeEnum = pgEnum('rock_type', ROCK_TYPE_ENUM_VALUES)

/**
 * The drift guard promised above, and it has to run in both directions because
 * each catches a different failure.
 *
 * The `satisfies` on the array covers one way: a value here that is not a
 * `RockType` is a database state the app can never produce, and it fails on the
 * line above.
 *
 * This covers the other way, which is the dangerous one — a value in
 * `ROCK_TYPES` and *not* in the enum compiles perfectly and then fails at
 * runtime, as a Postgres `invalid input value for enum` on insert, for the one
 * rock type nobody tested. `Exclude` is `never` when the enum covers everything,
 * and the call fails with the missing value named when it does not.
 */
function assertEveryRockTypeIsInTheEnum<_T extends never>(): void {}
assertEveryRockTypeIsInTheEnum<Exclude<RockType, (typeof ROCK_TYPE_ENUM_VALUES)[number]>>()

export const overallStatusEnum = pgEnum('overall_status', ['dry', 'damp', 'wet', 'icy', 'mixed'])

export const feedbackKindEnum = pgEnum('feedback_kind', ['app', 'forecast'])

export const forecastVerdictEnum = pgEnum('forecast_verdict', ['matched', 'partly', 'missed'])// Tables

/**
 * `username` and `password_hash` are both nullable, and **a row with either one
 * null cannot log in.** That is the intended reading, not an oversight: the
 * seeded owner row predates them and needs no backfill, and a user created by
 * some future path without a passphrase must not become reachable by presenting
 * an empty one. `lib/auth/credentials.ts` requires both to be present and the
 * lookup is the single place that decision is made.
 *
 * There is no signup flow and should not be one — `npm run user:add` creates a
 * row, per the leave-Telegram migration (PR #167).
 */
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name'),
  username: text('username').unique(),
  password_hash: text('password_hash'),
  // Carried in every session token as `ver` and compared by requireApiAuth, so
  // raising it ends every session the user has (`user:add`'s passphrase reset).
  token_version: integer('token_version').notNull().default(0),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

// An owner-minted, single-use link to create an account (`lib/auth/invites.ts`).
// Only the SHA-256 of the code is stored, so a read of this table cannot be
// replayed as a link. `used_at` and `used_by` are set together on redemption.
export const invites = pgTable('invites', {
  id: uuid('id').primaryKey().defaultRandom(),
  code_hash: text('code_hash').notNull().unique(),
  created_by: uuid('created_by')
    .notNull()
    .references(() => users.id),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
  used_at: timestamp('used_at', { withTimezone: true }),
  used_by: uuid('used_by').references(() => users.id),
})

// One row per sign-in attempt inside the throttle window (`lib/auth/loginThrottle.ts`).
// `key_hash` is a SHA-256 of the normalised username, never the username: a
// passphrase typed into the username box must not land here in plain text.
export const loginAttempts = pgTable(
  'login_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    key_hash: text('key_hash').notNull(),
    attempted_at: timestamp('attempted_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('login_attempts_key_attempted_idx').on(t.key_hash, t.attempted_at),
    index('login_attempts_attempted_idx').on(t.attempted_at),
  ],
)

// Adding a table with a `location_id` FK? Add it to DEPENDENT_TABLES in
// `lib/locations/deleteLocation.ts` too. No FK here declares `onDelete`, so a
// dependent table left off that list turns DELETE /locations/:id into a
// foreign-key violation — a 500 that only appears once real data exists.
// `deleteLocation.test.ts` fails until it is on that list or DETACHED_TABLES.
export const locations = pgTable(
  'locations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    user_id: uuid('user_id')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    lat: numeric('lat').notNull(),
    lon: numeric('lon').notNull(),
    elevation_m: numeric('elevation_m'),
    is_climbing_location: boolean('is_climbing_location').default(false).notNull(),
    rock_type: rockTypeEnum('rock_type'),
    /**
     * A `KNOWN_CRAGS` slug (`packages/types/src/knownCrags.ts`) when this
     * location sits on a crag whose rock the research has established. **Set, it
     * means `rock_type` is locked** — written from the research at save time, and
     * never from a request body. Text rather than an enum because the list lives
     * in TypeScript and grows without a migration; a slug this build no longer
     * knows reads as unlocked, not as an error.
     */
    known_crag: text('known_crag'),
    aspect: text('aspect'),
    cliff_angle: numeric('cliff_angle'),
    asos_station: text('asos_station'),
    asos_network: text('asos_network'),
    nws_office: text('nws_office'),
    nws_grid_x: integer('nws_grid_x'),
    nws_grid_y: integer('nws_grid_y'),
    timezone: text('timezone'),
    /**
     * When `check-alerts` last heard NWS answer for this place and stored every
     * warning it gave. **Null means never checked**, so an empty `weather_alerts`
     * set cannot be read as "no warnings" for a new place or a stopped schedule.
     */
    alerts_checked_at: timestamp('alerts_checked_at', { withTimezone: true }),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp('updated_at', { withTimezone: true }),
  },
  (t) => [index('locations_user_id_idx').on(t.user_id)],
)

export const trips = pgTable(
  'trips',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    user_id: uuid('user_id')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    start_date: date('start_date').notNull(),
    end_date: date('end_date').notNull(),
    notes: text('notes'),
    /**
     * The trip's own climbing hours, both included (#401). Both null: the
     * owner's Profile hours. Never one without the other.
     */
    climb_first_hour: integer('climb_first_hour'),
    climb_last_hour: integer('climb_last_hour'),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp('updated_at', { withTimezone: true }),
  },
  (t) => [
    index('trips_user_id_idx').on(t.user_id),
    check(
      'trips_climb_hours_paired',
      sql`(${t.climb_first_hour} IS NULL) = (${t.climb_last_hour} IS NULL)`,
    ),
  ],
)

export const tripLocations = pgTable(
  'trip_locations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    trip_id: uuid('trip_id')
      .notNull()
      .references(() => trips.id),
    location_id: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    // One row per crag on a trip. The routes drop a repeated id first; this is the backstop.
    unique('trip_locations_trip_location').on(t.trip_id, t.location_id),
    index('trip_locations_location_id_idx').on(t.location_id),
  ],
)

/**
 * What the forecast said about one trip day at one location, as of one cron
 * firing: the trend a trip screen plots as the day approaches.
 *
 * **Keyed per location, not per trip**: two trips to one crag share the record,
 * and a trip's dates or crags can change without losing it. `recorded_at` is the
 * firing's hour, so a rerun inside the hour replaces its own row and never adds one.
 *
 * Every value is nullable. A score exists only for days `/hourly` readings reach
 * and only at a climbing location; past that, a row is weather only.
 */
export const tripDayRecords = pgTable(
  'trip_day_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    location_id: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    /** The forecast day, local to the location. */
    local_date: date('local_date').notNull(),
    /** The firing, truncated to the hour. */
    recorded_at: timestamp('recorded_at', { withTimezone: true }).notNull(),
    /** Local days from the location's today at recording to `local_date`; 0 is today. */
    lead_days: integer('lead_days').notNull(),
    /**
     * When the stored run the score came from was fetched: the same value on two
     * rows means the same model run read twice. Null when no score was read.
     * The outlook is a live fetch with no run identity, so its figures have none.
     */
    scored_run_fetched_at: timestamp('scored_run_fetched_at', { withTimezone: true }),
    score: integer('score'),
    dryness: text('dryness').$type<RockLevel>(),
    friction: text('friction').$type<FrictionLevel>(),
    temp_c_max: doublePrecision('temp_c_max'),
    temp_c_min: doublePrecision('temp_c_min'),
    members_wet: integer('members_wet'),
    member_count: integer('member_count'),
    precip_mm_mean: doublePrecision('precip_mm_mean'),
    /**
     * Members with an hour of rain that re-wets rock before the climbing day
     * ends (`RewetDay`), out of `rewet_member_count`. Recorded beside
     * `members_wet` to learn which predicts a wet day; no screen reads it.
     * Null when that request failed: the other figures are still written.
     */
    members_rewet: integer('members_rewet'),
    rewet_member_count: integer('rewet_member_count'),
  },
  (t) => [unique('trip_day_records_location_day_hour').on(t.location_id, t.local_date, t.recorded_at)],
)

/**
 * How one trip day turned out at one location: the model's own look back at
 * the day once it was over (`HourlyReadings.past_days`), scored by the
 * forecast's day rule. The model's analysis, not observations.
 *
 * **One row per location and day**, keyed like `trip_day_records` so trips to
 * one crag share it. The recorder rewrites it at each firing while the day is
 * still in the stored history, so the last write read the most settled
 * analysis; then it stops, and the row is all that remains of the day.
 */
export const tripDayOutcomes = pgTable(
  'trip_day_outcomes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    location_id: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    local_date: date('local_date').notNull(),
    /** The firing that last wrote the row, truncated to the hour. */
    recorded_at: timestamp('recorded_at', { withTimezone: true }).notNull(),
    /** Null when the day's rock could not be read; see `PastReadingsDay.best`. */
    score: integer('score'),
    dryness: text('dryness').$type<RockLevel>(),
    rain_mm: doublePrecision('rain_mm'),
    temp_c_max: doublePrecision('temp_c_max'),
    temp_c_min: doublePrecision('temp_c_min'),
  },
  (t) => [unique('trip_day_outcomes_location_day').on(t.location_id, t.local_date)],
)

/**
 * A rain gauge's measured total for one day: the nearest ASOS station to a
 * trip crag (`nearestGauge`, `lib/weather/asosGauge.ts`), written by the trip
 * recorder beside `trip_day_outcomes` for each trip day it looks back on.
 *
 * **Keyed per station and day, not per location**: a gauge reading belongs to
 * the gauge, two crags near one airport share it, and the reader finds a
 * crag's row by computing its station again. `local_date` is the station's own
 * local day (its IANA zone from the snapshot). No FK, so deleting a location
 * has nothing here to clear, and a deploy that reaches this table before its
 * migration only loses the gauge line, never a location delete.
 *
 * `rain_mm` is null unless every hour of the day reported; the two counts say
 * how short a day was. A row is rewritten while the day is looked back on, so
 * late reports fill in.
 */
export const tripDayGauges = pgTable(
  'trip_day_gauges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    station: text('station').notNull(),
    local_date: date('local_date').notNull(),
    /** The firing that last wrote the row, truncated to the hour. */
    recorded_at: timestamp('recorded_at', { withTimezone: true }).notNull(),
    rain_mm: doublePrecision('rain_mm'),
    hours_reported: integer('hours_reported').notNull(),
    hours_expected: integer('hours_expected').notNull(),
  },
  (t) => [unique('trip_day_gauges_station_day').on(t.station, t.local_date)],
)

/**
 * A volunteer rain gauge's daily report (CoCoRaHS, `lib/weather/cocorahsGauge.ts`):
 * the trip recorder writes the reports of a looked-back crag's nearest
 * `VOLUNTEER_CANDIDATES` stations, and the summary takes, per day, the nearest
 * that reported (`reportForDay`).
 *
 * **One reading a day, not a calendar day**: `report_date` is the date the gauge
 * was read, at `obs_hour` local, and the figure covers the 24 hours before it.
 * A day the volunteer skipped has no row, never a zero. Keyed per station and
 * report like `trip_day_gauges`, with no FK, for the same reasons.
 */
export const tripDayVolunteerGauges = pgTable(
  'trip_day_volunteer_gauges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    station: text('station').notNull(),
    /** The station's own name, e.g. `Hager City 1.8 WNW`, from the report. */
    station_name: text('station_name').notNull(),
    report_date: date('report_date').notNull(),
    /** Local hour the gauge was read; null when IEM has none, and then the report stands for no day. */
    obs_hour: integer('obs_hour'),
    /** The firing that last wrote the row, truncated to the hour. */
    recorded_at: timestamp('recorded_at', { withTimezone: true }).notNull(),
    rain_mm: doublePrecision('rain_mm').notNull(),
  },
  (t) => [unique('trip_day_volunteer_gauges_station_report').on(t.station, t.report_date)],
)

/**
 * The trip's rain total and warmest high at one location, as of one cron
 * firing: the points of a trip screen's forecast trend.
 *
 * **Keyed per trip, unlike `trip_day_records`**, because a rain total is summed
 * over one trip's dates and means nothing for another trip to the same crag.
 * `recorded_at` is the firing's hour, so a rerun inside the hour replaces its row.
 *
 * `days_covered` beside `trip_days` says how much of the trip the total reached:
 * the total jumps when a new day enters the horizon. The rain columns are null
 * when no member reached every covered day; `high_c_max` when no day had a high.
 */
export const tripRainRecords = pgTable(
  'trip_rain_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    trip_id: uuid('trip_id')
      .notNull()
      .references(() => trips.id),
    location_id: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    /** The firing, truncated to the hour. */
    recorded_at: timestamp('recorded_at', { withTimezone: true }).notNull(),
    mean_mm: doublePrecision('mean_mm'),
    p10_mm: doublePrecision('p10_mm'),
    p90_mm: doublePrecision('p90_mm'),
    member_count: integer('member_count'),
    days_covered: integer('days_covered'),
    trip_days: integer('trip_days').notNull(),
    high_c_max: doublePrecision('high_c_max'),
  },
  (t) => [
    unique('trip_rain_records_trip_location_hour').on(t.trip_id, t.location_id, t.recorded_at),
    index('trip_rain_records_location_id_idx').on(t.location_id),
  ],
)

/**
 * App feedback and forecast checks — `lib/feedback/`, `routes/feedback.ts`.
 *
 * A check keeps what the app showed (`app_readings`) beside what the climber
 * saw, which is the only form in which it can later be scored against the
 * model (issue #143).
 *
 * **A check outlives its location.** `deleteLocationCascade` detaches these
 * rows (`location_id` → null) rather than deleting them, and `location_name`,
 * `lat` and `lon` are copied at write time so a detached check still says
 * where it was. Deleting a crag from a list must not delete the evidence about
 * it.
 *
 * The CHECK constraints are the shape rules `parseFeedbackInput` enforces,
 * restated where no future writer can skip them.
 */
export const feedback = pgTable(
  'feedback',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    user_id: uuid('user_id')
      .notNull()
      .references(() => users.id),
    kind: feedbackKindEnum('kind').notNull(),
    location_id: uuid('location_id').references(() => locations.id),
    location_name: text('location_name'),
    lat: doublePrecision('lat'),
    lon: doublePrecision('lon'),
    message: text('message'),
    observed_at: timestamp('observed_at', { withTimezone: true }),
    observed_conditions: overallStatusEnum('observed_conditions'),
    verdict: forecastVerdictEnum('verdict'),
    /**
     * The one-tap "Rock right now?" row (#766): a rock word and the app's
     * reading, with no verdict, stops or message. False for every row before it.
     */
    quick: boolean('quick').notNull().default(false),
    /** `FeedbackAppReadings` — words the screen showed, never a 0-1 factor. */
    app_readings: jsonb('app_readings'),
    /**
     * `ForecastStop[]` — area, wall, routes, hours and sun per place climbed.
     * Null for app feedback and a check that named none. Area ids are OpenBeta's,
     * with no FK, like the logbook's; `parseStops` validates on the way in and out.
     */
    stops: jsonb('stops'),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    /**
     * When the item was acted on. Null is open. A resolved row leaves
     * `GET /feedback` but stays in the table — a forecast check is still
     * evidence after someone has read it.
     */
    resolved_at: timestamp('resolved_at', { withTimezone: true }),
  },
  (t) => [
    index('feedback_user_created_idx').on(t.user_id, t.created_at),
    index('feedback_location_id_idx').on(t.location_id),
    check(
      'feedback_app_has_message',
      sql`${t.kind} <> 'app' OR (${t.message} IS NOT NULL AND length(btrim(${t.message})) > 0)`,
    ),
    check(
      'feedback_forecast_is_complete',
      sql`${t.kind} <> 'forecast' OR (${t.observed_at} IS NOT NULL AND ${t.observed_conditions} IS NOT NULL AND (${t.verdict} IS NOT NULL OR ${t.quick}))`,
    ),
    // A quick check is a tap and nothing more: no verdict, no stops, no note.
    check(
      'feedback_quick_is_bare',
      sql`NOT ${t.quick} OR (${t.kind} = 'forecast' AND ${t.verdict} IS NULL AND ${t.stops} IS NULL AND ${t.message} IS NULL)`,
    ),
  ],
)

// The Postgres enums above spell out `FEEDBACK_KINDS`, `FORECAST_VERDICTS` and
// `OBSERVED_CONDITIONS` from `@weatherteam6/types`; a value added to one side
// only fails to compile here rather than failing an insert in production.
type _FeedbackKindsMatch = Assert<
  Equal<(typeof feedbackKindEnum.enumValues)[number], (typeof FEEDBACK_KINDS)[number]>
>
type _ForecastVerdictsMatch = Assert<
  Equal<(typeof forecastVerdictEnum.enumValues)[number], (typeof FORECAST_VERDICTS)[number]>
>
type _ObservedConditionsMatch = Assert<
  Equal<(typeof overallStatusEnum.enumValues)[number], (typeof OBSERVED_CONDITIONS)[number]>
>
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
type Assert<_T extends true> = never

export const weatherAlerts = pgTable(
  'weather_alerts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    location_id: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    nws_alert_id: text('nws_alert_id').notNull(),
    event: text('event').notNull(),
    severity: text('severity').notNull(),
    certainty: text('certainty').notNull(),
    headline: text('headline'),
    description: text('description'),
    /** NWS's `instruction`: what to do. Null on rows stored before #482 until the next check. */
    instruction: text('instruction'),
    effective: timestamp('effective', { withTimezone: true }),
    /** When the NWS message lapses, not always when the hazard ends. Never printed as "until". */
    expires: timestamp('expires', { withTimezone: true }),
    /** When the hazard ends, when NWS gives it (#482): the only time a screen calls "until". */
    ends: timestamp('ends', { withTimezone: true }),
    /**
     * **Dormant since migration Phase 3 — null on every row, and that means
     * nothing.**
     *
     * It was the claim in a claim-before-send: `notifyPendingAlerts` set it with
     * a conditional UPDATE so two overlapping cron runs could not both deliver
     * the same alert. That function went with the Telegram bot and the product
     * has no notification channel, so nothing writes this and nothing reads it.
     *
     * Kept deliberately rather than dropped: whatever replaces the bot wants
     * exactly this mechanism. **Do not read it as "not yet sent"** — it is
     * "never asked", and the two are the same value.
     */
    notified_at: timestamp('notified_at', { withTimezone: true }),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.location_id, t.nws_alert_id)],
)

export const walls = pgTable(
  'walls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    location_id: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    user_id: uuid('user_id')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    aspect_deg: integer('aspect_deg').notNull(),
    aspect_source: text('aspect_source').notNull(),
    angle_deg: integer('angle_deg').notNull(),
    angle_band: text('angle_band').notNull(),
    route_count: integer('route_count'),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp('updated_at', { withTimezone: true }),
  },
  (t) => [index('walls_location_id_idx').on(t.location_id)],
)

/**
 * The walls a reader watches for damp (#713, owner 2026-11-29): the Crag tab
 * prints the damp word on a watched wall's row. Per account; partners never see
 * each other's. **`wall_key` names a wall in the Crag tab's list, not a row**
 * (`WallKey` in `packages/types`): a lidar face by name, an OpenBeta wall by id,
 * or one of the reader's own `walls` rows by id. No FK for that reason;
 * `DELETE /walls/:wallId` clears its own key in the same transaction.
 */
export const wallWatches = pgTable(
  'wall_watches',
  {
    user_id: uuid('user_id')
      .notNull()
      .references(() => users.id),
    location_id: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    wall_key: text('wall_key').notNull(),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.user_id, t.location_id, t.wall_key] }),
    index('wall_watches_location_id_idx').on(t.location_id),
  ],
)

export const userPreferences = pgTable('user_preferences', {
  id: uuid('id').primaryKey().defaultRandom(),
  user_id: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id),
  temp_unit: text('temp_unit').default('F').notNull(),
  precip_unit: text('precip_unit').default('in').notNull(),
  default_rock_type: text('default_rock_type'),
  alert_enabled: boolean('alert_enabled').default(true).notNull(),
  alert_min_score: integer('alert_min_score').default(70).notNull(),
  /**
   * **What Phase 5 actually built (owner decision 2026-10-01).** The air
   * temperatures, °C, below and above which Crag A's friction starts to fall,
   * and the tab a crag opens on. **Nullable, and null is "the app's default"**,
   * so a row created for one setting does not pin the others — `Preferences` in
   * `packages/types`. Phase 0's unread threshold columns (`ideal_temp_*`,
   * `drying_caution`, `include_sun`, `window_min_*`) were dropped in migration
   * 0048; the five-component scorer's `ideal_temp_*` band is not these.
   */
  temp_low_c: doublePrecision('temp_low_c'),
  temp_high_c: doublePrecision('temp_high_c'),
  default_tab: text('default_tab'),
  /**
   * The local hours, both included, a day's score is read from (#401). Null is
   * the default 8 am–6 pm (`CLIMB_HOURS_DEFAULT`), as for the range above.
   */
  climb_first_hour: integer('climb_first_hour'),
  climb_last_hour: integer('climb_last_hour'),
  /**
   * The welcome screen's version this account last finished or skipped (#543).
   * Null is "never seen it", which every existing row starts as, so every
   * account sees the screen once. A version rather than a flag, so a later
   * setting can ask again by raising `SETUP_VERSION` (`packages/types`).
   */
  setup_version: integer('setup_version'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp('updated_at', { withTimezone: true }),
})

/**
 * One fetch of one model at one point — the parent of every stored hour.
 *
 * **A run belongs to a place, not to a location row.** `point_key` is
 * `pt:<lat4>,<lon4>@<elevation>`, built only by `pointKeyForPlace`, so every
 * user's copy of one crag reads and writes the same runs. There is no
 * `location_id`: deleting one user's copy must not delete what another reads,
 * and the prune removes a place's runs once nothing collects it.
 *
 * `fetched_at` is when **this process asked**, not when the model initialized.
 * Probe A found Open-Meteo exposes no run time under any name, so nothing here
 * may be labelled "12Z run".
 *
 * **`raw` holds one thing: `{ timezone }`, the place's IANA zone**
 * (`lib/runs/runZone.ts`, 2026-12-22). It was the unused column that could take
 * the zone without a migration. Until 2026-09-29 it held the ensemble's
 * 143-member response (~290 KB a run), which nothing ever read; do not put a
 * payload back without a storage plan that can pay for it.
 */
export const weatherRuns = pgTable(
  'weather_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** `pt:<lat4>,<lon4>@<elevation>` from `pointKeyForPlace`. */
    point_key: text('point_key').notNull(),
    /** A deterministic model name, or `'ensemble'` for the pooled ensemble run. */
    model: text('model').notNull(),
    /** `'deterministic'` or `'ensemble'` — which child table carries this run's hours. */
    kind: text('kind').notNull(),
    fetched_at: timestamp('fetched_at', { withTimezone: true }).notNull(),
    /**
     * The last time `collect-runs` confirmed this is still the newest run upstream —
     * set to `fetched_at` on write, then moved forward each hour the model's
     * metadata shows nothing newer and the refetch is skipped.
     *
     * **Freshness is read from here, the data's age from `fetched_at`.** A run
     * fetched five hours ago and checked ten minutes ago is the current forecast;
     * reading freshness off `fetched_at` would refetch every slow model on every
     * request.
     *
     * **Null means never confirmed after the fetch** — every row written before the
     * column existed. A reader takes `fetched_at` in its place, which is exactly
     * when that run was last known to be current.
     */
    checked_at: timestamp('checked_at', { withTimezone: true }),
    /** The one offset every hour of the run was stamped with. For a local hour or day use the zone in `raw`. */
    utc_offset_seconds: integer('utc_offset_seconds').notNull(),
    /** Open-Meteo's resolved elevation for the point — one value per request, not per model. */
    model_elevation_m: doublePrecision('model_elevation_m'),
    /**
     * True when this model's `precipitation_probability` series was byte-identical
     * to another model's in the same response, so the column cannot be attributed
     * to it. **Null means the question does not apply** (an ensemble run), not
     * "no" — a renderer must treat null as unknown and withhold the model name.
     */
    precip_prob_is_shared: boolean('precip_prob_is_shared'),
    /**
     * The models whose median fills this run's `weather_run_hours.rain_median_mm`
     * (`lib/weather/rainMedian.ts`). Set on the thermal model's run only. **Null
     * means no median was stored**, and the drying clock then reads the run's own
     * `precip_mm` and names that model instead.
     */
    rain_models: text('rain_models').array(),
    /**
     * An ensemble run's **daily** figures — `parseEnsemble`'s `days` and
     * `model_sources`, computed from the same response the hours came from — so
     * `GET /forecast` and `GET /conditions` read them instead of fetching the
     * ensemble again (`getEnsembleDaily`). Ensemble runs only. **Null means not
     * stored** (a deterministic run, or one written before the column), and a
     * reader then fetches live; it is never a forecast of nothing.
     */
    ensemble_daily: jsonb('ensemble_daily'),
    raw: jsonb('raw'),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    // Re-collecting the same point/model at the same instant is the retry case:
    // the write is an upsert on this key, so a cron that runs twice leaves one row.
    unique('weather_runs_point_model_fetch').on(t.point_key, t.model, t.fetched_at),
    // Both the prune and "the most recent run for this point" read this way.
    index('weather_runs_point_fetched_at_idx').on(t.point_key, t.fetched_at),
    index('weather_runs_fetched_at_idx').on(t.fetched_at),
  ],
)

/**
 * One hour of one deterministic run.
 *
 * **Every value is nullable and that is the point.** Past a model's own horizon
 * the upstream arrays simply stop, and NBM returns 384 nulls for
 * `surface_pressure` at every point measured. A null stored as 0 is a
 * temperature of 0 °C, a wind of 0 km/h and a pressure of 0 mb that no reader
 * can tell from a measurement.
 *
 * `valid_at` is a real UTC instant, converted from the response's local
 * wall-clock strings through `localTimeToUtc`. Storing the local string would
 * make two points in different zones incomparable.
 *
 * Keyed off `run_id`, **not** `location_id`, so this table is unreachable by
 * `DEPENDENT_TABLES` in `deleteLocation.ts` — see the ordered cascade there.
 */
export const weatherRunHours = pgTable(
  'weather_run_hours',
  {
    run_id: uuid('run_id')
      .notNull()
      .references(() => weatherRuns.id),
    valid_at: timestamp('valid_at', { withTimezone: true }).notNull(),
    temp_c: doublePrecision('temp_c'),
    dewpoint_c: doublePrecision('dewpoint_c'),
    humidity_pct: doublePrecision('humidity_pct'),
    precip_mm: doublePrecision('precip_mm'),
    wind_kmh: doublePrecision('wind_kmh'),
    wind_gust_kmh: doublePrecision('wind_gust_kmh'),
    wind_dir_deg: doublePrecision('wind_dir_deg'),
    cloud_pct: doublePrecision('cloud_pct'),
    /** Not necessarily this model's own field — see `weather_runs.precip_prob_is_shared`. */
    precip_prob_pct: doublePrecision('precip_prob_pct'),
    pressure_hpa: doublePrecision('pressure_hpa'),
    /**
     * Downward shortwave on a **horizontal** surface, W/m². The v2 scoring
     * model's one new input.
     *
     * **Null means the hour was not measured, and 0 means night.** They are not
     * the same and nothing may conflate them: every row written before this
     * column existed is null, and NBM's shortwave horizon (42h measured
     * 2026-09-21) is a fifth of its temperature horizon, so nulls appear
     * mid-series on a model that answered everything else.
     */
    shortwave_wm2: doublePrecision('shortwave_wm2'),
    /**
     * Seconds of bright sun (direct beam ≥ 120 W/m²) in the hour before
     * `valid_at`, 0–3600. Null is no answer, never a dull hour: every row
     * written before 2026-11 is null.
     */
    sunshine_s: doublePrecision('sunshine_s'),
    /**
     * **Not this model's own rain.** The median of `weather_runs.rain_models`' six-hour means
     * from the same fetch, stored beside the thermal model's hours because that
     * is the only run with trailing history. The drying clock reads it; nothing
     * may head it with this run's model name.
     */
    rain_median_mm: doublePrecision('rain_median_mm'),
    /**
     * The snow inside `rain_median_mm`, as water, mm: the same models' median of
     * their own `snowfall` (2026-12-09). Stored only beside `rain_median_mm`.
     * Null is unknown, which the clock reads as all rain.
     */
    snow_median_mm: doublePrecision('snow_median_mm'),
    /**
     * This model's snow on flat ground at `valid_at`, m (`snow_depth`). The
     * score's snow factor reads `THERMAL_MODEL`'s. Null is no answer, read as no
     * snow; every row before 2026-12-09 is null.
     */
    snow_depth_m: doublePrecision('snow_depth_m'),
  },
  (t) => [primaryKey({ columns: [t.run_id, t.valid_at] })],
)

/**
 * One hour of the pooled ensemble, as percentiles rather than members.
 *
 * **Not per-member rows.** 143 members across 384 hours is ~55,000 rows per run,
 * and no member-level payload is kept.
 *
 * `member_count` falls as models reach their horizons, and
 * `model_member_counts` splits it by model so a reader can say *which* models
 * still reach an hour — naming a model that contributed nothing is the
 * attribution defect this repo keeps shipping.
 *
 * These are **hourly** percentiles. They are not the daily figures: `temp_c_max`
 * stays the median of each member's own daily extreme.
 */
export const weatherEnsembleHours = pgTable(
  'weather_ensemble_hours',
  {
    run_id: uuid('run_id')
      .notNull()
      .references(() => weatherRuns.id),
    valid_at: timestamp('valid_at', { withTimezone: true }).notNull(),
    precip_mm_p10: doublePrecision('precip_mm_p10'),
    precip_mm_p50: doublePrecision('precip_mm_p50'),
    precip_mm_p90: doublePrecision('precip_mm_p90'),
    temp_c_p10: doublePrecision('temp_c_p10'),
    temp_c_p50: doublePrecision('temp_c_p50'),
    temp_c_p90: doublePrecision('temp_c_p90'),
    wind_kmh_p10: doublePrecision('wind_kmh_p10'),
    wind_kmh_p50: doublePrecision('wind_kmh_p50'),
    wind_kmh_p90: doublePrecision('wind_kmh_p90'),
    /**
     * The ensemble mean hourly accumulation — the only precipitation figure here
     * that can be added up. A step or a day total comes from summing this;
     * summing `precip_mm_p50` would be the median of nothing.
     */
    precip_mm_mean: doublePrecision('precip_mm_mean'),
    /**
     * Members at or above 0.1 mm this hour. With `member_count` this is a
     * probability of measurable rain derived from the members themselves —
     * unlike `weather_run_hours.precip_prob_pct`, which is a blended upstream
     * field no single model owns.
     *
     * **Nullable, and null means unknown**: a row written before this column
     * existed has no wet count, and a reader must withhold the probability
     * rather than render 0%.
     */
    members_wet: integer('members_wet'),
    member_count: integer('member_count').notNull(),
    /** `{ gfs_seamless: 31, ecmwf_ifs025: 51, ... }` for this hour. */
    model_member_counts: jsonb('model_member_counts').notNull(),
  },
  (t) => [primaryKey({ columns: [t.run_id, t.valid_at] })],
)

/**
 * **Measured rain at a crag, one row per hour:** NOAA MRMS gauge-corrected
 * radar (MultiSensor QPE 01H Pass2), written by `POST /api/cron/collect-radar`
 * (`lib/runs/radarRain.ts`). The drying clock reads it through `radarChecked`
 * (`lib/weather/rainMedian.ts`) to overrule the models' rain.
 *
 * **US only.** A place outside MRMS's CONUS grid gets no rows, and its clock
 * reads the models' median as before.
 *
 * `cell_key` is `radarKeyFor`: coordinates only, because radar does not depend
 * on the elevation a forecast is asked for. No `location_id`, so
 * `deleteLocationCascade` does not touch it. `valid_at` is the END of the hour
 * the rain fell in, the way Open-Meteo stamps hourly rain; it is an observation
 * time, so pruning by it is right here (unlike `weather_run_hours`).
 */
export const radarRainHours = pgTable(
  'radar_rain_hours',
  {
    cell_key: text('cell_key').notNull(),
    valid_at: timestamp('valid_at', { withTimezone: true }).notNull(),
    /** Null when the file was read and radar had no value at this cell (no coverage). Never 0 for that. */
    precip_mm: doublePrecision('precip_mm'),
    fetched_at: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.cell_key, t.valid_at] })],
)

// ─────────────────────────────────────────────
// Guidebook — the logbook and recorded boulder positions
// ─────────────────────────────────────────────
//
// Routes and areas are OpenBeta's and live in the committed snapshot
// (`lib/guidebook/guidebookMn.ts`), not in a table, so `route_id` and `area_id`
// are OpenBeta uuids as text with no FK. The API refuses an id the snapshot
// does not hold. None of these carries a `location_id`: a tick belongs to a
// route, not to anyone's saved copy of the crag.

export const tickStyleEnum = pgEnum('tick_style', ['send', 'flash', 'onsight', 'attempt'])

/** One climb of one route by one user — the app's own logbook, not Mountain Project's. */
export const routeTicks = pgTable(
  'route_ticks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    user_id: uuid('user_id')
      .notNull()
      .references(() => users.id),
    route_id: text('route_id').notNull(),
    /** The climber's local calendar day, as they entered it. */
    ticked_on: date('ticked_on').notNull(),
    style: tickStyleEnum('style').notNull(),
    /** Null when not entered — not zero laps. */
    laps: integer('laps'),
    note: text('note'),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('route_ticks_user_route_idx').on(t.user_id, t.route_id)],
)

/** A route a user wants to climb. At most one row per user and route. */
export const routeTodos = pgTable(
  'route_todos',
  {
    user_id: uuid('user_id')
      .notNull()
      .references(() => users.id),
    route_id: text('route_id').notNull(),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.user_id, t.route_id] })],
)

/**
 * Where a boulder (an OpenBeta area) actually is, recorded from someone's phone
 * standing at it. **Shared by every account** (owner decision 2026-09-29): one
 * row per area, and a later recording replaces the earlier one. OpenBeta's own
 * point is never copied here — it is inherited from parent areas and was wrong
 * on the ground at Barn Bluff.
 */
export const areaLocations = pgTable(
  'area_locations',
  {
    area_id: text('area_id').primaryKey(),
    lat: doublePrecision('lat').notNull(),
    lon: doublePrecision('lon').notNull(),
    /** The phone's own accuracy estimate, metres. */
    accuracy_m: doublePrecision('accuracy_m').notNull(),
    recorded_by: uuid('recorded_by')
      .notNull()
      .references(() => users.id),
    recorded_at: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('area_locations_recorded_by_idx').on(t.recorded_by)],
)

/**
 * **The usage log** (owner, 2026-11-23): one row each time the app opens a
 * screen or a crag tab, to see which screens are used before the next
 * redesign. Temporary: `docs/usage-log.md` says how to remove it.
 * **No account** (owner, 2026-11-23): `visit_id` is a random id per app
 * launch, linked to nobody. `screen` is a route pattern with no ids
 * (`parseUsageEvent`); `tab` is null off the crag screen. No foreign keys,
 * so no delete anywhere has to clear it. `owner` marks the owner's own use
 * (owner, 2026-11-23), so the report can leave it out; it names no one else.
 */
export const usageEvents = pgTable(
  'usage_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    visit_id: uuid('visit_id').notNull(),
    screen: text('screen').notNull(),
    tab: text('tab'),
    owner: boolean('owner').default(false).notNull(),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('usage_events_created_idx').on(t.created_at)],
)

/**
 * **Who has been using the app** (owner, 2026-12-08): one row per account per
 * Central day it opened a screen, written by `POST /usage` alongside the
 * anonymous event, and read only by `npm run users`. It holds the account, the
 * day and the last time that day, and nothing else: no screen, no visit id, so
 * no key joins it to `usage_events`. An account delete must clear it
 * (no route deletes accounts; `check:usage` does).
 */
export const accountDays = pgTable(
  'account_days',
  {
    user_id: uuid('user_id')
      .notNull()
      .references(() => users.id),
    day: date('day').notNull(),
    last_seen_at: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.user_id, t.day] })],
)

/**
 * **The owner's thermometer** (owner, 2026-11-25): one row per online reading
 * of each Govee thermometer on the owner's Govee account, collected by
 * `/api/cron/collect-sensors` for data building. Nothing scores from it.
 * **No location** (owner, 2026-11-25): the device is portable and places are
 * tagged later. **No account column**: the key is the owner's, so every row is
 * the owner's (`isOwner` gates `GET /sensors`). No foreign keys, so no delete
 * has to clear it. `recorded_at` is the minute the server asked (Govee reports
 * no measurement time), which makes a retried collection a no-op. An offline
 * device is not stored: Govee returns its last value, which is not a reading.
 * **The device is Bluetooth**, so the cron sees it only while the phone's Govee
 * app is open near it; a crag day arrives later as an app export, loaded by
 * `npm run sensors:import` into the same key (owner, 2026-11-29).
 */
export const sensorReadings = pgTable(
  'sensor_readings',
  {
    device: text('device').notNull(),
    sku: text('sku').notNull(),
    device_name: text('device_name'),
    recorded_at: timestamp('recorded_at', { withTimezone: true }).notNull(),
    temp_c: doublePrecision('temp_c'),
    humidity_pct: doublePrecision('humidity_pct'),
  },
  (t) => [primaryKey({ columns: [t.device, t.recorded_at] })],
)

# Data Model

**`apps/api/src/db/schema.ts` is the source of truth** for every column, type and constraint,
and its comments explain most of them. This file is the map: which tables exist, how they
hang together, and what the schema cannot show. Behaviour rules live in the scoped rule files
(`weather.md`, `trips.md`, `locations.md`).

## Tables (in dependency order)

```
users
invites                   -- owner-minted account links; POST /invites, /auth/redeem
login_attempts            -- the per-username sign-in cap; POST /auth/login
locations                 -- the hub: saved crags and weather spots
trips
trip_locations
trip_day_records          -- what the forecast said, per location; /api/cron/record-trips
trip_rain_records         -- trip totals for the trend, per trip and location; /api/cron/record-trips
trip_day_outcomes         -- how a day turned out; /api/cron/record-trips
trip_day_gauges           -- airport gauge per station and day (no FK); /api/cron/record-trips
trip_day_volunteer_gauges -- CoCoRaHS report per station (no FK); /api/cron/record-trips
feedback                  -- app feedback and forecast checks
route_ticks               -- logbook (OpenBeta ids, no FK); no screen reads it since #713, kept
route_todos               -- logbook (OpenBeta ids, no FK); no screen reads it since #713, kept
area_locations            -- recorded boulder positions, shared by every account
account_days              -- one row per account per Central day it opened a screen (owner, 2026-12-08); POST /usage writes, npm run users reads; no screen or visit id
usage_events              -- temporary: screens and crag tabs opened, by random visit id, no account (only an owner flag) and no FK; POST /usage (docs/usage-log.md); both paused by the app since 2026-12-17
user_preferences
walls                     -- the reader's own walls, listed as Yours in the Crag tab (#713)
wall_watches              -- walls a reader watches for damp, per account, by WallKey (no FK on the wall); /wall-watches
weather_alerts            -- /api/cron/check-alerts
weather_runs              -- one fetch of one model at one place (point_key, no location_id); /api/cron/collect-runs
weather_run_hours         -- a deterministic run's hours, keyed off run_id
weather_ensemble_hours    -- an ensemble run's hours as percentiles, keyed off run_id
radar_rain_hours          -- observed rain per radar cell (no location_id); /api/cron/collect-radar
sensor_readings           -- the owner's Govee thermometer, one row per online reading (no location_id, no user_id); /api/cron/collect-sensors
```

## Key relationships

- Everything a person owns traces back to `users.id`. The owner is the account
  `DEFAULT_USER_ID` names (`isOwner`).
- `locations` is the hub: trips, alerts, walls and the trip records all FK to it. No FK
  declares `onDelete`, so a new `location_id` FK goes on `DEPENDENT_TABLES`
  (`lib/locations/deleteLocation.ts`) and a new `trip_id` FK is cleared by `DELETE /trips/:tripId`.
- Weather storage hangs off a place, not a location row: `weather_runs.point_key`, and
  `radar_rain_hours.cell_key`. Deleting a location does not touch either.
- A user saves a crag by creating a `locations` row from the `/add` search (OpenBeta snapshots
  and Open-Meteo places).

## Notes the schema does not carry

- **Every foreign key is indexed, or named with a reason** in `foreignKeyIndexes.test.ts`;
  Postgres does not index one by itself. `trip_locations` holds a crag once per trip.
- **`locations.cliff_angle` runs opposite to climbers:** 0 vertical, 90 flat slab, negative
  overhanging. The API speaks `wall_angle_deg = -cliff_angle` (`wallAngle.ts`).
- **`walls.angle_deg` is degrees from vertical**, and `aspect_deg` is the facing direction, 0-359.
  A wall added from the Crag tab (#713) asks only a name and a facing, so it stores `angle_deg`
  0 and `angle_band` vertical as placeholders; nothing reads either.
- **`wall_watches.wall_key` names a wall from one of three sources** (`face:<lidar name>`,
  `ob:<OpenBeta id>`, `own:<walls.id>`), so it has no FK. `DELETE /walls/:id` deletes the
  `own:` key's watch in the same transaction; a lidar face renamed by a new `sun:walls` run
  leaves its old watch behind, matching nothing.
- **`feedback.stops` is `ForecastStop[]`, the climber's word on each wall climbed**: area, wall,
  routes, hours, rock, grip (sticky / fine / greasy, optional; #690's evidence on the friction
  edges), sun, facing, angle and why it was shaded. Grip lives in the jsonb, so it needed no
  migration; a row older than it reads `grip: null`. It is the start of a per-wall
  record (#293, #398), read by nothing yet. `parseStops` validates it on write and on read, and
  `stopsGuidebookProblem` checks area, wall and route ids against the guidebook (no FK).
- **`feedback.quick` marks the one-tap "Rock right now?" check** (#766, migration 0054): a
  rock word and the app's reading, with `verdict`, `stops` and `message` all null
  (`feedback_quick_is_bare`); `feedback_forecast_is_complete` accepts a null verdict only on
  such a row. `overall_status` gained `icy` in the same migration, offered by both the row and
  the full form. `compare:checks` sets each check beside the score saved in its
  `app_readings` (read-only; its header says what it leaves out); nothing feeds the score.
- **`feedback` is detached from a deleted location, and acted-on rows are resolved, not
  deleted**: a forecast check stays evidence for #143.
- **`trip_day_records` writes all or nothing per location, except the rewet pair**
  (`members_rewet`, `rewet_member_count`), which is null when its own read failed.
- **`trip_day_gauges` and `trip_day_volunteer_gauges` are written after the recorder's
  transaction**, so a failure loses the gauge line and never a trip record. Their readers find
  a row by computing the station again.
- **`login_attempts` holds one window at most**: each attempt prunes older rows and a success
  deletes its key's. **Nothing prunes `invites`**; it grows by a few rows a year.
- **`user_preferences`: only `temp_low_c`, `temp_high_c`, `default_tab`, the climbing hours and
  `setup_version` are read.** The rest has no reader, `temp_unit` and `precip_unit` included: the app
  prints °F and inches everywhere. `setup_version` is the welcome screen last finished or skipped
  (#543); null is never, and below `SETUP_VERSION` the app shows it on open.

## Dropped tables

Migration 0040 (2026-11-03) dropped seven tables that nothing read or wrote, all empty on Neon:
`crags`, `rainfall_history`, `forecast_snapshots`, `crag_climbability_history`,
`conditions_reports`, `premium_pulls` and `location_normals`, with the `rainfall_source` enum.
Migration 0023 dropped `conditions_scores`. Forecasts and recent rain are computed live;
forecast checks live in `feedback`. Monthly normals or a climbable-days history would be a new
product decision and a new table, not a revival.

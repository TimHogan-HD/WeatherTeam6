---
paths:
  - "apps/api/src/lib/{locations,guidebook,logbook}/**"
  - "apps/api/src/lib/weather/climbingAreas*"
  - "apps/api/src/lib/runs/scoringLocation.ts"
  - "apps/api/src/lib/scoring/rockThermal.ts"
  - "apps/api/src/routes/{locations,logbook,guidebook,walls,geocode}.ts"
  - "packages/types/src/{wallAngle,geocodeCopy,knownCrags,rockTypeCopy,rockGuide,logbook,wallDamp}.ts"
  - "apps/api/src/scripts/{lockKnownCrags,checkAddLocationApi,checkEditLocationApi,checkLogbook}.ts"
  - ".claude/docs/crag-facts.json"
  - "apps/api/src/db/schema.ts"
  - "apps/miniapp/src/**/*{Add,Crag,Guidebook,Logbook,Route,Wall,Location}*"
---

# Locations and rock

Saved places, known crags, rock types, the guidebook snapshot and the logbook.

## Locations and rock

- **A known crag's rock type is locked, and `resolveRockType`
  (`lib/locations/resolveRockType.ts`) is the only place it is applied** on save;
  `npm run locations:lock-known-crags` applies it to existing rows — **only after the API that
  knows the new types has deployed.** `PATCH /locations/:id` refuses a rock-type change on a
  `known_crag` row with a 409. A `KNOWN_CRAGS` entry needs a `crag-facts.json` family mapping
  to exactly one §7 value and a box no larger than ~30 km (`knownCrags.test.ts`).
  **`sun_confirmed: true` is the owner's word** that sun and shade were checked on the ground;
  set it only on their say-so, then run `npm run sun:walls` (`sun.test.ts` fails on a flagged
  crag without skylines, and on skylines for an unflagged one). **`tree_shaded`** names the
  `SUN_WALLS` faces trees keep the sun off, by the owner's word (Red Wing's four N/NE walls,
  2026-11-02, "not 100%"); the skyline is bare earth, so this list is the only tree shade.
  `wallSunShade.test.ts` fails on a name the crag's walls do not have.
- **`PATCH /locations/:id` speaks climbers' wall angle** (`wall_angle_deg`, degrees past
  vertical, positive overhanging); `cliff_angle` keeps 0 vertical, 90 slab. `wallAngle.ts`
  (`packages/types`) is the only place the sign flips. **An unknown body key is a 400.** Rules
  in `lib/locations/updateLocation.ts`; `check:edit-location` runs them against Postgres.
- **The solar geometry runs only on a recorded wall.** `scoringLocationFor`
  (`lib/runs/scoringLocation.ts`) builds `wall` only when both `aspect` (16-point compass) and
  `cliff_angle` were recorded; the 45° default and `aspectToDegrees`'s 180 fallback are never
  a recorded wall. With a wall, `rockThermal.wallIrradianceWm2` replaces the horizontal value
  (sun position, Erbs split, isotropic sky) and every computed hour is qualified. The sun is
  taken mid-hour, because Open-Meteo stamps shortwave at the end of the hour it averages. Terrain shading is not modelled in the score (the Crag tab's Walls card skylines are display only, `readings.md`) (reads hotter —
  the safe direction). An overhang dries on the vertical factor.
- **`insertGeneralLocation` (`lib/locations/createLocation.ts`) is the one write behind
  `POST /locations`.** `is_climbing_location` is always explicit, never inferred
  (`miniapp-design-v1.md` §12). The `/add` subtitle is `placeSubtitle`
  (`packages/types/geocodeCopy.ts`), one implementation (#82).
  **An account holds at most `MAX_LOCATIONS_PER_USER` (100)**, counted under a lock on the
  user's row; past it a save is a 409, and everything already saved keeps working.
- **The guidebook is a committed OpenBeta snapshot, never a runtime call**
  (`lib/guidebook/guidebookMn.ts`, `npm run guidebook:pull`), linked by `guidebookFor` on every
  request — nothing stored on `locations`. **Every other crag within reach lists its walls
  too** (`Guidebook.nearby`, owner 2026-11-09: Sandstone's Robinson Park and Eldon share one
  location). **`guidebookOverlay.ts` is hand-written boulders and problems** the snapshot
  lacks (Eldon's, by the owner's grouping), laid over each pull by `applyOverlay`; a pull that
  breaks it fails `guidebook.test.ts`. Its ids are fixed: never change one. Conditions are the **crag's**: no wall screen shows its own
  score. **One exception, the damp word** (owner, 2026-11-29, #713): a wall's page, and its row
  once watched, prints `DAMP_WORD` from the shaded margin (`wallDamp.ts`, below).
  Walls are listed A–Z and never placed by OpenBeta's coordinates, which are wrong on the
  ground (owner, 2026-09-29). Grade colours (`gradeScale`/`gradeBoulder`, including status
  hues, owner decision 2026-09-29) are for grade marks only, always beside the printed grade.
  **No filters, and no route lists** (owner, 2026-11-29, #713: "not a Mountain Project-like
  thing"). **The Crag tab counts the crag's routes and draws them by grade band** since the
  WT6 UI Fix mockup (owner, 2026-12-06: "Crag page is good and should be in live app";
  `lib/cragGuide.ts`): routes, walls and each type, grade bars in greys (`gradeStep1`–`5`),
  and each wall row's `14 routes · 5.6–5.11`. A route with no grade is counted and in no band,
  never guessed into one; a snapshot with no routes prints no count. The snapshot also names
  walls, Report's areas and routes, and a wall's OpenBeta link.
- **`/add`'s climbing-area search and browse read per-state OpenBeta snapshots**
  (`lib/weather/climbingAreas<Xx>.ts`, `npm run climbing:pull -- <State> <XX>`, one line in
  `STATES`), never OpenBeta at runtime. Browsing walks `parent_id`, never names, which repeat;
  an area whose parent was filtered out lists at its state's top level, and
  `climbingAreas.test.ts` walks every snapshot to prove nothing is unreachable.
- **The Crag tab lists every wall at the crag** (#713, owner 2026-11-29; mockups
  `crag-tab.html` v2 and `damp-walls.html`; `lib/cragWalls.ts`): lidar faces (`SUN_WALLS`)
  first, each merged with the OpenBeta wall of its name, then OpenBeta walls with no face A–Z,
  then the reader's own `walls` rows A–Z, marked Yours. **Only a lidar face has sun hours**
  (a typed facing is never turned into hours, owner). Since 2026-12-06 a measured face's bar
  spans the hour before sunrise to the hour after sunset and carries a mark at the time the
  sun dial reads (`SunDial.tsx`; rise and set from `solarPosition`, `lib/daylight.ts`, on
  the picked day's own offset, `dayOffsetSeconds`, since a day past a DST change is not on today's; no dial until `/hourly` answers or when nothing pins the day). Since variant B (`crag-tab-focus.html`,
  owner 2026-11-29) the card groups them by the picked day's sun: In sun (a bar each), In
  shade all day, No face measured (OpenBeta walls), and Your walls, whose rows each say
  "Sun not measured".
  A wall's key is `WallKey` (`face:<name>`, `ob:<id>`, `own:<uuid>`); a bare OpenBeta id
  in a URL is a link from before #713 and still finds its wall.
- **Damp is classified on the client from `shade_margin_c`** (`dampOf`, `packages/types/src/wallDamp.ts`):
  ≤ 0 °C damp, under `condensationClearMarginC` (2 °C) near, otherwise clear, missing "No
  reading". A day is its worst hour inside the reader's climbing hours, and an unread hour
  outranks every word. **It is the same for every wall at a crag** (no wall carries its own
  sun into it) and **never changes the score** (owner, 2026-11-29: Harvest Moon is always damp).
- **`wall_watches` is per account, keyed by `WallKey` with no FK on the wall**
  (`GET`/`PUT /wall-watches/:locationId`, `routes/walls.ts`). A watched wall's row prints the
  day's damp word; partners never see another account's watches. `DELETE /walls/:id` takes the
  wall's watch with it; a location delete clears them through `DEPENDENT_TABLES`. An unknown
  or malformed key is a 400 (`isWallKey`); another account's location is a 404
  (`check:auth`).
- **The logbook sits beside the snapshot, keyed by OpenBeta ids with no FK** (`lib/logbook/`,
  `routes/logbook.ts`). **Ticks and to-dos are hidden, not deleted** (owner, 2026-11-29, #713):
  no screen reads `route_ticks` or `route_todos`, and their routes stay so the data survives. A
  wall's recorded position (`area_locations`) is still drawn and recorded on an OpenBeta wall's
  page (`PositionCard`). `route_ticks` and `route_todos` are per user; an unknown id is a 404
  (`routeExists`/`areaExists`). `area_locations` is **shared by every account** — a later
  recording replaces the earlier, so the client asks first. **`recorded_by` never leaves the
  API**; `toPosition` builds the response field by field. `POSITION_ACCURACY_MAX_M` (50 m) is
  a judgement call. None has a `location_id`. The CORS preflight must list `PUT`;
  `check:logbook` asserts it.

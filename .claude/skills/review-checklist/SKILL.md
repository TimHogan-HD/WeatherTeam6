---
name: review-checklist
description: The review checklist for WeatherTeam6. Use once before opening a PR, or when asked to review a diff. Covers Gate 0 (read the diff as prose), TypeScript, architecture drift, external API calls, database and FK-cascade rules, cron idempotency, security, web-app client rules, weather-data surfaces, verification, and the handoff block.
---

# Review Checklist

Run through this once before opening a PR, and fix what fails.

## Gate 0 — read the diff first

Every defect catalogued in `.claude/rules/defect-patterns.md` passed typecheck, lint and the
suite; reading the diff is what caught them.

- [ ] **The actual diff has been read, hunk by hunk, as prose** — not the checklist, not the test output
- [ ] For each hunk: what does it render or do when the input is `null`, `0`, absent, or the network fails?
- [ ] For each "passing" check: what would it actually have caught?
- [ ] **For each test added or changed: which line of the implementation would have to change
      for this to fail?** If you cannot name one, the fixture does not reach it. Then the
      harder version: was this fixture built by the same understanding as the code it checks?
      `npm run test:mutation --workspace=apps/api` answers the first question mechanically —
      but it runs weekly, so here you ask it yourself.

## TypeScript
- [ ] No `any` types anywhere
- [ ] No `as unknown as X` casts unless absolutely necessary and commented
- [ ] `strict: true` in tsconfig — no overrides

## Architecture Drift
- [ ] Route handlers contain no business logic (logic belongs in `src/lib/`)
- [ ] No type definitions duplicated outside `packages/types`
- [ ] `req.userId` used in routes — never `process.env.DEFAULT_USER_ID` directly
- [ ] **A new router is mounted inside `/api/v1`, or brings its own identity** (`architecture.md` § Auth Pattern, defect class 8)
- [ ] A credential is never logged, echoed in a response, or written to the terminal — including **indirectly**. The hidden passphrase prompt in `user:add` leaked on backspace because readline rewrites `prompt + line-so-far` as one chunk; a guard keyed on the prompt let it through
- [ ] API response shape is `{ data, error, status }` — no exceptions
- [ ] No raw SQL queries unless Drizzle cannot express it (comment why if used)

## External API Calls
- [ ] Every fetch is wrapped in try/catch
- [ ] Exponential backoff retry on 429 and 5xx
- [ ] No API keys or secrets in source code
- [ ] NWS calls include `User-Agent` header
- [ ] A new fetch of IEM ASOS current observations (none today, `api-sources.md`) rejects an observation more than 90 min old
- [ ] Array fields are element-validated (non-finite/sentinel → null), and index alignment between parallel arrays (e.g. `time[]` vs value arrays) is preserved — never `.filter()` a parallel axis

## Database
- [ ] No direct DB mutations outside of Drizzle
- [ ] No migrations written by hand — use `drizzle-kit generate`
- [ ] `user_id` included on inserts to tables that have the FK
- [ ] New table with a `location_id` FK? It is added to `DEPENDENT_TABLES` in `lib/locations/deleteLocation.ts` — no FK declares `onDelete`, so a missing entry turns `DELETE /locations/:id` into a 500 that only appears once real data exists
- [ ] New table with a `trip_id` FK? `DELETE /trips/:tripId` clears it too. That endpoint 500'd on **every** trip until 2026-08-26 for exactly this reason — `trip_locations` was never cleared and `POST /trips` requires at least one location
- [ ] No N+1 queries — use joins or batch fetches
- [ ] Route params feeding `uuid`/typed columns are validated (`isUuid`) before the query — an unvalidated id is a leaked-error 500, not a 404

## Cron / on-demand compute
- [ ] No BullMQ/Redis reintroduced — background work is either computed live per-request (`liveForecast.ts`) or an HTTP endpoint on an external schedule (`/api/cron/check-alerts`), never a queue
- [ ] `/api/cron/*` endpoints are idempotent — safe to call twice without creating duplicates or double-sending notifications
- [ ] Purge-and-replace across multiple statements is wrapped in a single `db.transaction` — a crash leaves the old or new set, never a gap or a mix
- [ ] Handlers don't throw unhandled exceptions — errors are caught and logged

## Security
- [ ] No secrets logged at any log level
- [ ] No full API response bodies logged in production
- [ ] 500 handlers return a generic message via `sendServerError` — never raw `err.message` (it leaks DB internals); log the detail server-side
- [ ] `.env` not committed — `.env.example` has all keys with blank values

## Client (the web app)
- [ ] No direct API calls from components — all fetches go through React Query hooks
- [ ] No hardcoded API base URLs — calls go through `config/env.ts`; a production build calls its own `/api/...`, and `VITE_API_BASE_URL` is for development only
- [ ] Tokens follow `miniapp-patterns` § Client Patterns: colours, spacing and type from `packages/design`; `type`, `shadow` and `layout` through `src/theme/tokens.css.ts`; no hand-written `--wt6-*`; a new token property mapped in the adapter, not a widened type or a silenced throw; vertical spacing from tokens
- [ ] Every `env(safe-area-inset-*)` reference keeps its `0px` fallback, and `index.html` still sets `viewport-fit=cover` — without the latter every inset silently computes to 0 on a notched phone, and without the former CSS drops the whole declaration
- [ ] The session token follows `miniapp-patterns` § Client Mandate: only a 401 on an authenticated call clears it, no client-side `expires_at` check, and a new call goes through `request()`
- [ ] A new screen behind the gate is wrapped in `RequireAuth`, and a new back affordance goes through `backTarget` rather than calling `navigate('/')` — two of the five targets are not navigations
- [ ] A colour reaching the manifest, `theme-color` or `public/icons/` still comes from the tokens; `npm run check:icons` passes after any palette change
- [ ] Copy follows the copy rules in `docs/handoffs/design-system-v1.md` — no climbing opinions, imperial units, and a score headlines only beside the hour it is (`readings.md`)
- [ ] Nothing formats a nullable weather value by hand — the `packages/types` formatters return an em dash, and `null` coerced to `0` renders a plausible `32°F` / `0 mph` instead of a visible gap
- [ ] The readings and the score come from `readingsCopy.ts`, and no surface derives a word from the score (`readings.md`) or withholds one for an alert (`architecture.md`)
- [ ] `GET /conditions/:id` is not called for a non-climbing location, and no score, breakdown or hours-since-rain renders for one
- [ ] The sources footer is derived from `model_sources`, and omits a source rather than guessing one — including NWS when the alerts call failed
- [ ] "Today" comes from the server's `is_today` flag, never a date the client derived — and a missing row says so rather than falling back to the first row
- [ ] No route derives its own `todayStr` — `computeLiveForecast` returns the location's local day and every caller uses it
- [ ] A swallowed upstream error does not become a favourable input — an unmeasurable value withholds the score (a null factor, `READINGS_UNAVAILABLE`) rather than scoring as its best case
- [ ] "The call failed" and "the call returned nothing" are handled separately — a genuine empty result still scores
- [ ] No interactive element is nested inside another (`LocationCard` is a `div` with `role="button"` for exactly this reason)
- [ ] Text that changes in place (a slider's readout, a chart's read chip, a timer) holds its widest width through `Steady`, so nothing beside it shifts sideways (`CLAUDE.md` § Rules)
- [ ] No credential is a build-time value — `API_SHARED_SECRET` and `AUTH_TOKEN_SECRET` never reach the client bundle, and no `VITE_*` variable carries one

## Weather data surfaces

- [ ] A precipitation **total** over more than one hour comes from `precip_mm_mean`, never from summing `precip_mm_p10/p50/p90` — a percentile is not additive, and a summed p50 is the median of nothing. A percentile shown against a multi-hour step describes **one hour** of it, and the surface says so
- [ ] A chance of rain is `members_wet / member_count`, never `precipitation_probability` — and a null wet count or a zero member count **withholds** the figure rather than showing 0%
- [ ] "This model has no data here" is decided on the **values**, not on rows being absent — Open-Meteo pads every model out to the longest horizon in the request, so a model past its own horizon returns real rows full of nulls. `precip_prob_pct` cannot be the evidence either way: that series outlives the model it was requested with
- [ ] A friction **magnitude** never reaches a screen, and friction is called an estimate only where `scoring.md`'s fence says
- [ ] A reading is a label and a value, never a sentence (`readings.md`, `ReadingField`)
- [ ] A user-visible source list is derived from what was actually *read*, not what was requested — `model_sources` reports only the models `parseEnsemble` consumes
- [ ] A model added to `ENSEMBLE_MODELS` also has an entry in `ENSEMBLE_MODEL_SUFFIXES` — the key suffix is not derivable from the model name, and a missing entry means the model is fetched and silently ignored
- [ ] A per-day figure a user reads as a forecast (high, low, peak wind) is `ensembleMedian` of per-member daily extremes — **not** a global `Math.max`/`Math.min` across members and hours, which reports the single most extreme member
- [ ] A new chart mark is placed as `miniapp-patterns` § Charts says: a rain span ends at its timestamp, an instantaneous reading is centred on it

## Verification
- [ ] The change was **run**, not just compiled — an external-API call had its response read, a database write was made and read back
- [ ] If the flow can only fail against real Postgres, a `check:*` script under `apps/api/src/scripts/` covers it and was run
- [ ] What was *not* verified is stated explicitly, in the PR body and the final message

## Docs
- [ ] The handoff for the line of work being advanced records what shipped — `miniapp-design-v1.md` or the line's own handoff in `docs/handoffs/`; a scoring change goes in `scoring-algorithm.md`. A new external API goes in `.claude/docs/api-sources.md`
- [ ] No doc still describes the shipped thing as missing, planned, or "does not exist yet" — a stale rule misdirects the next agent more than a missing one does
- [ ] A new invariant future work must uphold is written into the `.claude/rules/` file scoped to its paths (`architecture.md` only if it holds everywhere), and as a checkbox here if it can rot silently
- [ ] Every reference to what changed was grepped and fixed: a spec in the future tense gets a status banner once built, and a phase marked complete in the handoff that owns it
- [ ] A fact the next session needs (an ops gotcha, an owner decision, an owner action) is in the file that governs it — the owner-actions issue `CLAUDE.md` names (an action), `apps/api/README.md`, or a comment beside the code. There is no state document. Before adding a fact to a second file, ask whether the first can be read instead

## Reporting
- [ ] The report ends with a **handoff block**: does the user need to do anything (yes/no, in bold, first), and the single next step — see CLAUDE.md § Reporting Work. Applies to recaps, summaries and PR bodies alike
- [ ] "Yes" names only things the user alone can do — a credential, a dashboard setting, a phone, a product decision. Unstarted work is a next step, not a user action
- [ ] What was **not** verified is stated without being asked

## General
- [ ] No `console.log` left in committed code — use the logger (`src/scripts/` is the documented exception)
- [ ] No commented-out code committed
- [ ] Feature matches the agreed spec — no scope added silently

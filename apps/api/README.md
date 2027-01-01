# apps/api: setup notes

What matters when setting up or repairing a deployment. `CLAUDE.md` holds what every session
needs; the root `README.md` describes the project.

## Vercel

**Never set `NODE_ENV=production` as a Vercel environment variable.** npm then omits
devDependencies, and the root postinstall that builds the shared packages dies with
`tsc: command not found`.

**The framework preset must be "Other", not "Express".** `api/index.ts` exports a
`handler(req, res)`, not an app; the Express preset fails confusingly at runtime.

**`vercel.json` skips the build step deliberately.** `outputDirectory` points at an
intentionally empty `public/`; without it, deploys fail with "No Output Directory named public
found".

**Two channels: beta from `main`, production from `production`** (2026-12-20). **Not set up, and
on full hold** (owner, 2026-12-22): there is no `production` branch, both beta addresses answer
404, and every merge to `main` goes live. The setup steps are in #635. It is active when
`https://weather-team6-api-beta.vercel.app/health` and `https://weatherteam6-beta.vercel.app`
both answer 200. The rest of this section describes it once set up. Each project's Production
Branch (Settings, Environments, Production, Branch Tracking) is `production`, so a push to `main`
is a preview deployment, served at the project's `-beta` domain, which is assigned to the `main`
branch (Settings, Domains): `weatherteam6-beta.vercel.app` and
`weather-team6-api-beta.vercel.app`. The web app's `vercel.json` sends `/api` from the beta host
to the beta API and from any other host to production's. The `release` workflow moves
`production` forward to a commit on `main` whose `ci` passed, then waits until both live sites
serve it. Preview environment variables are the beta's: `DATABASE_URL` there must be
production's, and `API_SHARED_SECRET` differs (below).

**Each beta domain needs a Deployment Protection Exception**, or it asks for a Vercel login. Both
projects use Standard Protection (`all_except_custom_domains`), which
[protects every domain except production domains](https://vercel.com/docs/deployment-protection),
and a domain assigned to `main` is a preview domain (read from Vercel's docs 2026-12-22, untested
until the domains exist). In each project: Settings, Deployment Protection,
[Deployment Protection Exceptions](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/deployment-protection-exceptions),
Add Domain. The web app's beta calls the API's, so both need it.

**Rolling back is Vercel's Instant Rollback, then a fix forward, then a promotion by hand.** After
a rollback Vercel [stops giving new production deployments the domains](https://vercel.com/docs/instant-rollback),
so the next release builds but friends stay on the old version. Release the fix, then on each
rolled-back project's production deployment choose Manage, the newest deployment, Confirm; that
also turns automatic promotion back on. The `release` workflow's last step
(`.github/scripts/check-live.mjs`) fails while a live site serves anything else, by comparing the
commit in the API's `/health` and the web app's `/version.json` with the released one. Both read
`VERCEL_GIT_COMMIT_SHA`, so system environment variables must stay enabled in both projects.

**A release needs a green `ci` on that exact commit.** GitHub starts no run for a Dependabot
auto-merge. If such a commit is main's latest, run the CI workflow on `main` (Actions, CI, Run
workflow), then release.

**Deploys are limited on purpose.** The Hobby plan allows 100 deployments a day; on 2026-09-30 a
morning of PRs spent them all (59 on unused previews) and the last fix could not ship until the
next day. Both `vercel.json` files (this one and `apps/miniapp`'s) set `git.deploymentEnabled`
to `main` and `production` only, and an `ignoreCommand` that skips a build when the app's
directory, `packages/` and the root manifests are unchanged since its last deployment on that
branch. An unknown base builds: a branch's first deployment, where Vercel leaves the previous SHA
empty, or a commit beyond Vercel's 10-commit clone, where `|| exit 1` turns git's error into a
build. `src/deployConfig.test.ts` holds both, and runs the command.

**The function runs in `cle1` (Cleveland, AWS us-east-2), next to Neon.** `regions` in
`vercel.json` overrides the project setting; Hobby allows one region. Vercel's default is `iad1`,
and each database query from there crossed regions. If Neon ever moves, move this with it. The
`x-vercel-id` response header names the region a request ran in (`<edge>::<function>::…`).

**A build stops when its database lacks a migration** (owner, 2026-12-22). `buildCommand` runs
`migrations:applied` first, which compares `drizzle/meta/_journal.json` with the
`DATABASE_URL` of the deployment being built. A failed build leaves the version before it live, and
its log names the migration. Apply it, then Redeploy. The web app is a separate project and does
not wait: its build can go live while the API's is stopped, one more reason the client must accept
an API one release behind. A database that cannot be reached also stops the build, after three
tries; Redeploy when it is back.

## Neon

**Apply a migration yourself; never hand it to the owner** (owner, 2026-12-14). The cloud
environment sets `DATABASE_URL` to production and reaches Neon (2026-12-14: 0053 and 0054
applied from a cloud session). Run `npm run db:migrate` from `apps/api` before the PR that
needs it merges, when the API reads a new column, then check `drizzle.__drizzle_migrations`
and the column. `drizzle-kit` uses Neon's WebSocket driver regardless of app code, so an
environment without `*.aws.neon.tech` allowed cannot run it: say so rather than ask.

**`db:migrate` can report success and skip a migration**: it runs only those stamped later than the
newest one applied. Two branches that each generate one can merge out of order. `migrationJournal.test.ts`
fails then; delete the later-merged branch's migration and generate it again on top of `main`.

**Point-in-time restore covers only 6 hours** (free plan): that window is a migration's rollback,
so check the result at once. A session has no Neon API key to take a snapshot; keep a migration
additive (new nullable or defaulted columns, relaxed checks) so a bad one is fixed forward.

**Dropping a column takes two releases.** `select()` names every column in `schema.ts`, so the live
API fails on each read of a table that lost one. First release code whose `schema.ts` no longer has
the column, without generating a migration; then generate and apply the drop. Until that second step,
anyone else's `db:generate` picks the drop up, so do the two back to back.

**`DELETE` does not free space.** `TRUNCATE` reclaims it; `VACUUM FULL` needs as much free space
as the table and cannot run at the cap.

**The free plan's limits** ([Neon](https://neon.com/docs/introduction/plans), read 2026-12-22): 1 GB of
storage a project, up from 512 MB; 100 CU-hours of compute a month; 5 GB of transfer a month.
Over the storage cap every write fails; over the compute or transfer allowance the database is
suspended until the month turns. Stored forecasts stay at 2 days (audit decision 19, 2026-12-22): the added
room is spare, not a reason to keep more.

**`drizzle-kit generate` needs no database**, only a non-empty `DATABASE_URL`.

## Running against production

The API is `https://weather-team6-api.vercel.app`; `/health` is the unauthenticated probe.

**A fresh merge is not a deploy, and not a release.** Once the two channels are set up (§ Vercel;
until then a merge goes to production), a merge reaches the beta and production changes only when
the `release` workflow moves `production`. Check the deployment's state, target and commit before
probing either. Env vars apply to new deployments only.

**An unauthenticated 401 proves only that the gate is shut.** Every `/api/v1/*` path 401s
whether or not it exists, so check the deployment's commit SHA. A missing `DEFAULT_USER_ID`
shows only as a 500 on an authenticated `Bearer` call; a 503 on every scheme means a secret is
unset. `/api/v1/health` requires auth; the unauthenticated probe is `/health`.

**Vercel will not give a secret back.** Go to the source: Neon's dashboard for `DATABASE_URL`
(pooled for runtime, direct for migrations).

**Hobby keeps function logs about an hour.** Read a cron's logs right after it fires.

**`API_SHARED_SECRET` on preview differs from production** (deliberately); `AUTH_TOKEN_SECRET`
is the same on all three targets.

**Credentials for unattended runs are Windows user environment variables** on the owner's
machine: `DATABASE_URL`, `CRON_SECRET`, `API_SHARED_SECRET` and `VERCEL_TOKEN`. Read one with
`[Environment]::GetEnvironmentVariable('NAME','User')`, because `$env:` can read empty while it
exists, and never echo it. `AUTH_TOKEN_SECRET` is not among them; a local run generates a
throwaway. `VERCEL_TOKEN` is team-scoped and reaches `https://api.vercel.com` with no `teamId`;
it is how env vars get set, because the Vercel MCP's `projectEnvVars` 403s.

**cron-job.org** calls all six routes (checked 2026-12-22): `check-alerts` and
`collect-runs` at :00 and :30, `collect-sensors` at :01 and :31, `collect-radar` and `prune-runs`
at :02, and `record-trips` at :10 every six hours.

**Keep the jobs bunched just after :00 and :30** (2026-12-22, PERF-01). Neon stays awake for 5 minutes
after the last query and bills that time, so a job in a slot of its own costs a wake-up of its own.
Estimated, before anyone opens the app: 39 to 41 of the month's 100 CU-hours bunched, against 64 to 66
spread through the hour (94 to 97 with the thermometer online). A new job goes in one of the two bunches.

A cloud session reads each job's history through `api.cron-job.org` (`/jobs`,
`/jobs/<id>/history`). `collect-sensors` needs `GOVEE_API_KEY` on this project and answers 503
without it; a thermometer Govee's cloud reports offline is `offline` in a 200 and stores nothing.

**A job that saved nothing because something failed answers 500** (2026-12-22), with its counts
still in `data` and the reason in `error`. Before that a day-long outage answered 200 throughout.
A run that saved part of its work, or had nothing to do, answers 200 and its counts name what
failed (`failed`, `deterministicFailed`, `ensembleFailed`, `unavailable`, `hoursFailed`). cron-job.org
switches a job off after more than 25 failures in a row ([its FAQ](https://cron-job.org/en/faq/)),
about 13 hours for a half-hourly one, and it stays off until someone turns it on again there. So
after a long outage, check that all six jobs are still enabled.

**Every job but `prune-runs` answers by 25 s and finishes after** (`answerInTime`): the reply is
then a 200 with `complete: false`, and how the run ended is only in the log, a failed one as
`saved nothing`. A finished run answers `complete: true`.

**`collect-runs` was the first** (2026-11-30). About one call in six ran
past cron-job.org's 30 s and was reported failed while it went on to store every point. Its early
reply also carries the counts so far and `pending` naming the unfinished points,
and the rest runs on through `afterResponse` (Vercel's `waitUntil`) inside the 60 s
`maxDuration`. The `[collectRuns] collection complete`/`incomplete` log line is the record of
how a call ended, not cron-job.org's saved response.

**Its reply counts the fetches and the 429s** (#600, 2026-12-17): `fetches` and
`rateLimited`, each by kind (`thermal`, `forecastOnly`, `ensemble`). Hobby keeps Vercel's logs
for an hour; cron-job.org keeps each saved reply for about 37 hours
(`/jobs/<id>/history/<identifier>`, `jobHistoryDetails.body`), so that is where to read a day of
rate limiting. On a reply sent at 25 s they cover only the points settled by then.

**A collection asks for at most 8 ensembles** (`ENSEMBLE_FETCHES_PER_RUN`, #600, 2026-12-18),
the oldest copies first; the rest are `ensembleDeferred` and go next time, which is why the job
runs twice an hour. The first day of counts showed the ceiling: of 13 ensembles in one burst, 3
ended on Open-Meteo's per-minute limit in 19 of 21 hours, and of 3, none. Raise the cap only
against a day of replies with `rateLimited.ensemble` at 0. Two runs reach 16 places an hour; past
that, add a run rather than raise the cap, and count its wake-ups first (above).

**At most four requests are open at one Open-Meteo host at a time** (`OPEN_METEO_SLOTS`,
2026-12-22); the rest wait their turn. The small dataset files (`/data/.../meta.json`) are not
counted: `fetchAvailability` reads all 18 at once. Sent all at once, 8 and 13 of 26 forecast requests ended
on "Too many concurrent requests" in two runs that day. `rateLimited` still counts what is
refused: the limit is per address, which a second instance or another Vercel customer can share.
The `err` on the log line says which limit it was.

**`check-alerts` followed** (2026-12-15). One slow NWS point held a run to 29.8 s, and
cron-job.org reported six of seven calls failed that evening while every location was stamped.
Its reply counts `locations` and `checked`, and names the locations NWS gave no answer for
(`unavailable`) and those whose warnings could not be stored (`failed`).

**`prune-runs` runs hourly (at :02), not daily.** cron-job.org gives up on a call after 30 s.
Once a day, a prune deleted a whole day of runs in one call: 7.6 s on 2026-11-27, then over 30 s
on 2026-11-28, and cron-job.org reported a timeout. Run hourly, each call deletes about an hour
of runs. A call that overruns does no harm: each batch commits on its own, and the next call
finishes the rest.

**Function CPU is the limit this project hits first.** On 2026-11-14 the Hobby team was paused
after using its 4 h a month of Fluid Active CPU, about 8 min a day, all of it this function; the
logs then showed `check-alerts` every 15 minutes and `collect-runs` hourly storing ~45 runs a
call. Vercel's per-route observability API answers 404 on our plan, so every request logs a
`[cpu] request` line (`middleware/cpuLog.ts`): `cpuMs`, `wallMs`, and on an instance's first
request `cold` with `initCpuMs`, the start-up cost. Sum per `path` over the non-`overlapped`
lines to see what each cron job costs.

## Uptime board

A private Claude artifact, "WT6 uptime board", shows whether the stored data, jobs, keys, outside
services and plan limits are working (owner, 2026-12-31). The page holds no logic about what is
healthy: `npm run --silent uptime:snapshot` takes a reading (selects and GETs only, so it is safe
on production) and prints the JSON document the page stores under `snaps/`. The states and limits
are in `src/lib/uptime/uptimeItems.ts`. A Claude scheduled task runs it twice a day, just after :30 so
it shares a wake-up of Neon's with the jobs. A page cannot fetch, so nothing updates between runs,
and nothing is sent: it is a board to look at, not an alert.

A second private artifact, "WT6 Uptime widget", shows the same reading on the owner's Android home
screen; the same task writes its `data.json`. Its Refresh button asks `GET /health/uptime`, which
takes the whole reading on the API (`liveReading.ts`). That address is public, because a widget can
hold no key, so it gives names, states, counts and ages and nothing about a place or an account; a
reading is reused for a minute. The API has no cron-job.org key, so there each job is judged by what
it stored. Both leave out what nothing live depends on (the
thermometer, the weekly mutation run) and the two limits nothing can read (`uptimeItems.ts`).

**A new cron job, outside service or plan limit goes in `uptimeItems.ts` too** (and a service's
address in `probes.ts`). A job's 200 is not
proof of data: judge a feed by the age of what it stored.

## GitHub Actions

**A check stuck "in progress" after its steps finished is GitHub's**; see githubstatus.com. A
cloud session's token cannot re-run or cancel a run (403).

**Dependabot runs read the Dependabot copy of `CLAUDE_CODE_OAUTH_TOKEN`** (both copies expire
about Aug 2027). `@dependabot rebase` picks up a changed workflow; a re-run does not.

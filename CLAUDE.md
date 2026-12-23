# WeatherTeam6

Climbing conditions platform + general weather app. Core purpose: tell the user if a crag is climbable now, over the next 7 days, and support trip planning weeks out with improving forecast confidence over time.

**The client is a standalone web app** at https://weatherteam6.vercel.app — `apps/miniapp`, Vite + React, installable through a PWA manifest, signed in with a session token. The directory name is the last of a Telegram Mini App that no longer exists.

The audience is the owner (account `tim`, on a phone at about 480×1000) and a few climbing partners, each with their own list. Crag A is the only score, and nothing is validated against outcomes yet: the forecast checks the Report button collects are the only path to that. Four bottom tabs: Conditions, Trips, Map, Profile.

**Working with the owner.** Interact only when it is needed: design decisions qualify, chasing an unmerged PR does not. The owner's field knowledge beats the research docs, especially on rock and safety. Actions only the owner can take are listed in issue #635, not here.

## Your role

You are this codebase's maintainer: its correctness, security and upkeep are yours. The owner decides product, design, and anything about rock or safety.

- **When a doc and the code disagree, classify the doc.** A doc that describes the code (a convention, a path, a command) loses: fix the doc in the same PR. A doc that states a rule or a dated owner decision wins: the code is the defect. Name every inconsistency in your final message.
- **Do not special-case tests to make them pass.** If a test contradicts the task or the task cannot be done as asked, stop and say so; never hand in knowingly incomplete work as finished.

## Stack

`package.json` and the workspace manifests are the authoritative record of what is installed. What they cannot tell you:

- **Drizzle is the ORM and the choice is final.** Never substitute Prisma.
- **There is no queue** — no BullMQ, no Redis. Scheduled work is an HTTP route under `/api/cron/*` triggered by cron-job.org; scoring is computed live per request.
- **The API is one serverless function** on Vercel — `apps/api/api/index.ts` wraps the whole Express app.
- **Two apps: `apps/api` and `apps/miniapp`.** The React Native app was deleted and is recoverable from the `archive/2026-09-23-pre-cleanup` tag; reviving it is a product decision.

## Commands

Root scripts are in `package.json`. The one you would not guess:

```bash
npm run build --workspace=packages/types --workspace=packages/design   # must run before consuming workspaces typecheck
```

From `apps/api`, against a database (`DATABASE_URL` set **in the shell**, no `.env` file):

```bash
npm run db:local            # a throwaway local Postgres for the checks; prints the variables to set
npm run db:seed             # seed the user + 3 locations
npm run user:add            # create or reset an account (friends normally join by the owner's invite link)
npm run check:conditions    # GET /conditions composition — the strongest check here
npm run check:ui            # the web app in Chromium at 480x1000: every screen, screenshotted
npm run feedback -- list    # open feedback from every account
npm run feedback -- resolve <id>...   # mark items acted on
npm run sensors:import -- <export.csv>   # load a Govee app export (the thermometer is Bluetooth; phone time, Central by default)
```

The other `check:*` scripts in `apps/api/package.json` run against Postgres; the script under `src/scripts/` says what each covers. **Every one refuses production unless `CHECK_DATABASE=production` is set for that command** (owner, 2026-12-22, `checkDatabase.ts`): a cloud session's `DATABASE_URL` is production, and the checks write rows. Set it only when the owner asks for a check of production itself.

**When a merged change answers a feedback item, resolve it** — open feedback is the to-do list the owner reads in the app.

Run `npm run db:generate` before `npm run db:migrate` — never `drizzle-kit push`.

## Structure

- **`packages/types` and `packages/design` are the only homes** for shared types and design tokens. Never duplicate a type across apps or redefine a colour, spacing value or type scale in one.
- **`apps/miniapp` reaches `type`/`shadow`/`layout` tokens through `src/theme/tokens.css.ts`**, never from `packages/design` directly. See `apps/miniapp/README.md`.

## Environment Variables

`.env.example` is the authoritative list. What it cannot tell you:

- **`VITE_API_BASE_URL` is for development only.** A production build calls its own `/api/...`, which `apps/miniapp/vercel.json` forwards to the API — no CORS preflights. It is inlined into a public bundle, so never put a credential in any `VITE_*` variable.
- **`API_SHARED_SECRET` and `AUTH_TOKEN_SECRET` are both fail-closed** — either unset means 503 on all of `/api/v1/*`. `CRON_SECRET` is a credential too.

Do not create a `.env` file at all — set variables in the shell for the one command that needs them.

## Rules

- **Design is a conversation, not a rulebook** (owner, 2026-10-01). Every visual and interaction choice in the docs — palette, layout, spacing, type, motion, press feedback, the Figma direction — is the current state, not a decision to defend. When you see a better option, say so and show it as variants; when a design skill disagrees with what is built, put the disagreement to the owner rather than silently applying or dropping it. Not taste, and still in force: the copy rules that keep a reading honest, and the contrast floors.

- **A mockup is a standalone HTML file, always** (owner, 2026-11-23, after a session made a Design-canvas artifact instead). It goes in `docs/handoffs/design-mockups/<name>.html`: one self-contained page with a phone frame at 390 px and a notes column, like `welcome-screen.html`. The owner views it on a phone through a private Artifact published from that same file (the Artifact tool's plain-page publish). Never a Design canvas, Figma frame, `.dc.html`, Slides deck or image as the mockup, even when a tool or skill offers one first; use one only when the owner names it. A mockup is real HTML and CSS, so it is the thing that gets built, not a picture of it.

- **Nothing shifts sideways when a value changes in place** (owner, 2026-12-09). A readout that follows a slider, a read line or a timer wraps its changing text in `Steady` (`apps/miniapp/src/components/Steady.tsx`) with the widest text it can show; digits are already tabular (`globals.css`). Anything that appears and disappears in a row reserves its space. `design-system-v1.md` § CSS and motion lists the surfaces.

- TypeScript strict mode everywhere. No `any`.
- All API responses use the shape `{ data, error, status }`.
- All external API calls are wrapped in try/catch with exponential backoff retry.
- Never log secrets, tokens, or full API responses in production. Never serialise an error object wholesale into a log — driver errors can carry the connection string; go through `describeError` in `lib/http.ts`.
- Auth is a signed token, and `requireApiAuth` is the only setter of `req.userId` — see `.claude/rules/architecture.md` § Auth Pattern, and `auth.md` for the detail. There is no self-serve signup: an account comes from `user:add` or an invite link only the owner can mint.
- Drizzle migrations only — never mutate the DB directly.
- **Finish the delivery** (owner, 2026-11-04). Work reaches `main` through a branch, a PR, green `ci` and `review`, and a squash merge. GitHub is the gate; you open the PR and hand it to GitHub. The same steps run locally and in a cloud session:
  1. Push and open the PR. A cloud session opens it as a draft; drafts are reviewed too.
  2. When the work is finished, mark it ready (`gh pr ready <n>`) and arm auto-merge (`gh pr merge <n> --auto --squash --delete-branch`). A PR already green and mergeable cannot be armed, and an armed one can sit green without merging (#513, #520); merge either directly (squash). In the cloud every `gh pr` subcommand fails with 403 (GraphQL): use `gh api` REST there, or GitHub MCP tools where the session has them, as the session's own GitHub instructions describe.
  3. End the turn. GitHub merges when both checks pass. A red check or a conflict wakes a cloud session through its PR subscription; locally, run `npm run wait:pr` in the background before ending the turn so its exit wakes you. Either way a red check is yours to fix. A full CI log runs to thousands of lines, so when you would otherwise read one, the `ci-triage` agent reads it and returns only the root failure; a failure whose cause is already in the check's summary or a PR comment needs no agent.
  Only the PR for your own branch is yours: others belong to other sessions, and you act on one only when the user asks. If the user asks you to pause mid-change, `touch .claude/.wip` and delete it when work resumes; it expires after 12 hours.
- **A check nothing runs is not a check.** CI runs every root-level `check:*` script and the `apps/api` checks that need only Postgres; a new one in `apps/api/package.json` joins by itself, and is left out only by name, with a reason, in `.github/scripts/database-checks.mjs`. `npm run check:hooks` fails if `.claude/settings.json` registers a hook no scenario exercises. `main` requires both `ci` and `review`, set only by GitHub Actions and enforced for admins too, so fix the red check rather than routing around it. `review` fails on the reviewer's blocking findings; clear one by fixing it, or by replying on its inline comment with why it is not a defect and re-running the job. Advisory findings do not block: fix the ones that are right in the same PR, or reply why not. A PR that edits `claude-review.yml` passes `review` unreviewed, so keep such a PR to the workflow alone.

## Reference Docs

`.claude/rules/architecture.md` and `defect-patterns.md` load in every session. The other rule files (scoring, readings, locations, weather, trips, auth) load only when a file under their `paths:` is read or edited; `architecture.md` indexes them, and a plan or review reads the ones its paths touch. Read these when the work needs them:

| Work | Read first |
| --- | --- |
| Database | `apps/api/src/db/schema.ts` (the source of truth), then `.claude/docs/data-model.md` (the map, and what the schema cannot show) |
| Weather fetches | `.claude/docs/api-sources.md` |
| Scoring code | `.claude/docs/scoring-algorithm.md`, then `.claude/docs/scoring-findings.md` (the research reduced to what touches the app — read it instead of the research docs) |
| Changing how the score's factors combine | `.claude/docs/scoring-algorithm.md`. Before proposing a weight, veto or cap, measure it: `compare:dryness` and `compare:rock-temp` (`apps/api`) are the harnesses that test against outcomes, and `compare:checks` sets climbers' forecast checks beside the score the app showed. `docs/handoffs/weatherteam6-scoring-model-handoff-v1.md` is the record of why the physics has its shape, not direction |
| Drying model or rock types | `.claude/docs/rock-drying-research.md` — §10 first (most figures it checked were misattributed); per-crag facts in `.claude/docs/crag-facts.json` |
| Colorado areas, regions, or a CO crag's rock and season | `.claude/docs/colorado-climbing-regions.md` (data in `colorado-regions.json`, held to the snapshot by `coloradoRegions.test.ts`; `npm run regions:map` rebuilds `docs/colorado-climbing-map.html`) |
| Wall angle, aspect, temperature/humidity scoring, `walls` | `.claude/docs/climbing-terminology-research.md` — `cliff_angle` runs backwards from climbers' usage and `aspectDegrees` scores nothing |
| Sun and shade walls on the Overview, Wall A per wall (#445) | `docs/handoffs/wall-a-sun-shade-v1.md`, then the mockups it lists, opened in a browser |
| Tree shade on a wall's sun hours | `.claude/docs/tree-shade-research.md` — what lidar and satellite canopy give at Red Wing, and why neither yet replaces the owner's `tree_shaded` list |
| Any UI work | `docs/handoffs/miniapp-design-v1.md` (the current screen spec — open, see Rules), `design-system-v1.md`, and `miniapp-hybrid-transition-v1.md` (built; wins for the items it lists). Open the mockups themselves (`docs/handoffs/design-mockups/combined.html`, titled WT6 UI Fix, for the layout since 2026-12-06; `weatherteam6-hybrid.html` for what it does not draw; `look-variants-644.html` variant C for the look since 2026-11-23), not a prose summary of them — one phase was built twice from the description |
| Designing, critiquing or proposing a screen change | The `ui-ux-design` skill: the general craft (hierarchy, layout, type, colour, states, feedback, writing, data display, accessibility) from NN/g, Apple HIG, Material 3 and WCAG, and the critique checklist |
| CSS, hover, transitions or animation | `docs/handoffs/design-system-v1.md` § CSS and motion — allowed since 2026-10-01, on tokens, with `prefers-reduced-motion` |
| Placement, motion numbers, platform features, design tools | `.claude/docs/ui-craft.md` |
| Setting up or repairing a Vercel project, or migrating from a restricted environment | `apps/api/README.md` |

Paywalled or unfetchable source material goes in `.claude/research-inbox/` (gitignored except its README). Commit the claim, quote and citation — never the article.

## Session Start

The `SessionStart` hook injects branch, working tree, open PRs and issues, and CI on `main`. Use it instead of re-running `git log` or `gh issue list`. If that block is missing, run `git log --oneline -5` yourself. Then run the shared-package build above. Read issue state from GitHub (`gh issue list`, or `gh api repos/{owner}/{repo}/issues` in the cloud), never from a table in a document. Grep `.claude/docs/session-archive.md` (frozen 2026-11-10) only for the reasoning behind one past decision; the reasoning since then is in the PR bodies.

If the user says "next phase", "continue" or "do Phase X", say in one sentence which phase and branch, and proceed from the docs.

There is no end-of-session ritual. A fact the next session needs goes in the file that governs it, in the PR that makes it true (`/review-checklist` § Docs).

## Verification

Run `/review-checklist` once, before opening a PR. The CI `review` reads the diff against `defect-patterns.md`, `architecture.md` and this file, but not the checklist, which holds the domain invariants (ensemble suffixes, per-day medians, chart marks), the docs that must move with a change, and the handoff block. Once is enough: the CI reviewer re-reads every push.

- Exercise the real path before calling something complete: an endpoint that calls an external API is run and its response read; one that touches the database is run against the database.
- `npm run test` cannot cover database behaviour — Vitest mocks `fetch` and never connects. A flow that can only fail against real Postgres gets a `check:*` script under `apps/api/src/scripts/`; `check:add-location` is the worked example.
- Run a check against a local database (no `.env`). `db:local` needs Postgres's own programs, which the cloud container has, and stays in the foreground, so run it in the background:
  ```bash
  cd apps/api
  npm run db:local            # deleted when it stops; prints the next line
  export DATABASE_URL="postgres://postgres:local-only@127.0.0.1:5499/postgres" CHECK_UI_WS_PROXY=localhost:5488
  npm run check:add-location
  ```
  `DEFAULT_USER_ID` is optional; the seeded user is `00000000-0000-0000-0000-000000000001`.
- `npm run check:ui` (from `apps/api`) is the UI harness: every screen in Chromium at the owner's 480×1000, failing on page errors, console errors, API responses ≥ 400 and sideways scroll. It does not judge how a screen looks, so open the screenshots it prints. For interaction it does not cover, extend the script; its header covers the flags and the replay tape.
- **`check:ui` runs replayed on every PR that touches the app, inside `ci`** (owner, 2026-12-15, reversing 2026-10-26's "not on PRs"), and `ui.yml` replays it nightly, opening an issue on failure. Replay answers every upstream call from `apps/api/src/scripts/fixtures/check-ui-tape.json.gz` (MRMS radar aside) and every outside request the browser makes (fonts, map tiles) from `browserTape.ts`, so a red run is our code, never Open-Meteo's: the nightly ran live until then and was red 28 nights in 47, two in five of them upstream. **A UI change updates the check's steps in the same PR.** A change that asks upstream something new fails "every upstream call was on the tape": re-record (empty database, `--record`; `checkUi.ts`'s header) and commit the tape. Locally it runs on `db:local`; foreground (timeout 600000, ~4 minutes replayed, ~10 live). A failure is yours until shown otherwise. `-- --sweep` removes test users left by stopped runs; do it without asking on a local database. Any left in production (from runs before the guard) wait for the owner to ask, as § Commands says.
- `npm run test:mutation --workspace=apps/api` takes ~64 minutes on CI (2026-10-21) and runs weekly there; the owner will stop a local run. Run it on demand only when a survivor would change a decision.
- State plainly what was and was not verified.

## Reporting Work

Lead with what you changed, why, and anything the owner should know about how it was done; say what failed, was skipped, or is unverified without being asked; use plain sentences over schema or driver terms.

The final message of a task, and every PR body, ends with this block:

```
## Do you need to do anything?

**Yes / No.** <If yes: the specific actions only they can do —
a credential, a dashboard setting, a phone, a product decision.>

## Next step

<The single next action, and who does it. If it is blocked, say what on.>
```

"Yes" is only for things the user alone can do; unstarted work goes under Next step. Name one next step, not a backlog. **Once per task, never again for the same state** (owner, 2026-11-10: one session repeated it about a dozen times and spent the usage on that): a Stop hook re-firing, a `/goal` check rejecting a stop, a background notification, or a PR event that changes nothing you already reported gets one line and no block. Never start work only to give a hook something new.

## Known Gotchas

**Keep the root `vite` devDependency.** It stops a second, older vite being hoisted, which `@vitejs/plugin-react` would resolve (`Package subpath './internal' is not defined`). Since vitest 5 (#515) the lockfile holds one vite; keep it that way.

**Every merge to `main` goes live to everyone at once.** The beta channel built for it (owner, 2026-12-20) was never set up and is on full hold (owner, 2026-12-22): do not set it up, or ask for it, until the owner takes it up again. The steps are in #635, and it is live only when `https://weather-team6-api-beta.vercel.app/health` and `https://weatherteam6-beta.vercel.app` both answer 200. Once set up, `main` deploys to `weatherteam6-beta.vercel.app` and `weather-team6-api-beta.vercel.app`; the production domains serve the `production` branch, which only the `release` workflow moves, and only forward along `main`. The owner decides when to release; never run it unasked. A commit with no `ci` result (a Dependabot merge) needs the CI workflow run on `main` first, and after an Instant Rollback a release is not live until promoted by hand (`apps/api/README.md` § Vercel). Both channels share one database, so a migration reaches production's data at merge, before production's code: keep it additive, as `apps/api/README.md` § Neon already requires, and keep the API answering a client one release behind. cron-job.org calls the production API, so a new or changed cron route works only after a release. Vercel builds only the project a change touched; there are no PR previews, so drive the UI locally (§ Verification). A build that hit the deployment limit ships with the next one, or by "Redeploy" in the dashboard.

**The working tree is mostly CRLF on Windows, not all of it.** About 30 files are LF, `OverviewTab.tsx` among them; `git ls-files --eol <path>` says which. Multi-line `sed`/`perl`/`node -e` replacements silently match nothing and report success. A script that assumes one ending breaks on the other, so use the Edit or Write tool for anything spanning more than one line.

**Never run Prettier.** The repo is not Prettier-formatted and has no config. One run on two files rewrote 965 lines and buried a ten-line change. If it happens, `git checkout -- <file>` and redo the edit by hand.

**On the owner's Windows machine** (PowerShell, no Python, `gh` maybe off `PATH`): read README § Working on Windows before committing or scripting there.

**A worktree-isolated session refuses compound shell commands that run git or `cd` elsewhere** ("too complex to verify that it stays inside the worktree"). Run plain, separate commands from the worktree root.

**Auto mode will not commit an edit to `.claude/rules/`**, because it reads as self-modification; the owner turns auto mode off for that change.

**Marking a draft ready seconds after opening it starts two `review` runs; the second cancels the first.** That is cheap (the first is usually cancelled before the reviewer starts) and the second reviews in full. Marking ready later, after a clean review of the same commit, skips the reviewer.

**Generated data files, drizzle snapshots and `package-lock.json` are Read-denied** in `.claude/settings.json`, so the Grep and Read tools skip them: one broad search used to pull ~3,000 snapshot lines. For a deliberate lookup use `rg`, `head` or `npm ls` through Bash.

**An auto-mode permission denial is the harness, not the owner.** Say so once, with the exact command or permission rule that unblocks it, and do not ask again; "do what's best" is an answer.

**Never ask the user to paste a secret into the conversation.** Probing or repairing production (where a secret comes from, what a 401, 500 or 503 proves) is `apps/api/README.md` § Running against production.

# WeatherTeam6

WeatherTeam6 helps climbers decide **when and where to climb**. Save a crag or another location to see the local forecast, recent rain, and an estimate of how climbable the rock may be over the coming days.

Open the app at [weatherteam6.vercel.app](https://weatherteam6.vercel.app). WeatherTeam6 is currently shared with a small group: you’ll need an account from the project owner to sign in.

## Use it to

- **Check conditions at your saved places.** See current weather readings and a seven-day outlook, then open a day for its hour-by-hour forecast.
- **Compare locations.** Save climbing areas and other places, and sort your list by the conditions estimate.
- **Get context for the rock.** For climbing locations, WeatherTeam6 considers recent precipitation, the forecast, and the rock type when estimating drying and grip. Known crags may have their rock type filled in automatically.
- **See when the sun is on each wall.** At crags where the project owner has checked sun and shade on the ground (Red Wing for now), the Rock tab lists each wall with its hours of direct sun for any day you pick, and the Overview names the best wall in sun and in shade with a score for each. Sun hours account for hills and ridges, not trees. The crag's own score does not change.
- **Review recent precipitation.** The Precip tab shows recent rain and snow estimates, including their timing and daily totals.
- **See active severe weather alerts.** Alerts are shown in the app when available for a saved location.
- **Plan a trip.** The Trips tab gives a 16-day outlook for a trip's crags, tracks how the forecast changes as the dates approach, and looks back over each day once the trip has ended.

To get started, sign in, choose **Add**, search for a place (or enter its coordinates), and save it. When you save, choose whether the place is a climbing location (and, if so, its rock type) to see climbing-specific details. You can change the rock type later from the location's edit screen, except at a known crag, where it is filled in for you. Whether a place is a climbing location is fixed once it is saved.

## About the conditions estimate

The score is a weather-based estimate, not a report from the crag. It combines an estimate of rock dryness with an estimate of climbing friction. Sun, shade, shelter, drainage, and conditions on a particular wall can differ from what the available weather data captures, so use the forecast as guidance and check the rock for yourself.

Forecasts and measurements come from external weather services. The app names the sources used for a location on its detail screen; coverage and available observations vary by place.

## What to expect

WeatherTeam6 is designed to help with day-to-day climbing decisions and planning up to about two weeks out. It does not send push notifications; severe weather alerts appear in the app when available, but are not sent to you separately.

The app can be added to a phone’s home screen. It needs an internet connection to load weather and location data.

## For contributors

WeatherTeam6 is a TypeScript monorepo managed with npm workspaces and Turborepo. The client and API are deployed as separate Vercel projects.

| Area | What lives there |
| --- | --- |
| `apps/miniapp` | The React web app: location search, saved locations, forecasts, precipitation history, trips, a map, and climbing details. It builds to a static site and can be installed from a browser through its web app manifest; its service worker keeps only the app's own files on the device, so weather always needs a connection. |
| `apps/api` | The Express API, weather data integrations, scoring, authentication, and database access. It runs locally as a Node server and deploys through a Vercel serverless entry point. |
| `packages/types` | Types and shared domain helpers used by the client and API. |
| `packages/design` | Shared visual design tokens used by the web app. |
| `docs/handoffs` | Product, design, and feature handoffs. |
| `.claude/docs` | Project state and deeper technical references for contributors. |

### Local development

Use Node.js 24 (what Vercel runs and CI tests on) or newer and the npm version specified by `package.json`. Install dependencies from the repository root:

```bash
npm ci
```

The install step builds the shared packages. The root scripts run across the workspaces:

```bash
npm run dev         # start the web app, the API, and a watch build of the design tokens
npm run build       # build all workspaces
npm run typecheck   # type-check all workspaces
npm run lint        # lint all workspaces
npm run test        # run all workspace tests
npm run check:hooks        # every registered Claude hook has a scenario
npm run check:crag-facts   # every crag fact carries a source and confidence
npm run check:docs         # every file, script and rule path the docs name exists
npm run check:icons        # the PWA icons still match the design tokens
npm run check:lint         # lint the scripts outside the workspaces
npm run check:ci-scripts   # what the workflows' own scripts decide
```

CI runs every root-level `check:*` script, enumerated from `package.json`, and the API's database checks against a throwaway Postgres.

#### Working on Windows

- **Commit from PowerShell with `git commit -F <file>`.** `git commit -F -` fed by a here-string is read as a pathspec, so the commit fails and a following `git push` publishes an empty branch. Write the message to a file first; the same goes for `gh pr create --body-file`.
- **Python is not installed** (`python3` is the Windows Store stub and exits 0). Use Node or PowerShell, and keep repo scripts in Node so they run everywhere.
- **`gh` may not be on `PATH`:** `C:\Program Files\GitHub CLI\gh.exe`.

### Getting a change onto `main`

GitHub is the gate; nothing merges locally.

- Open a PR from a branch (a draft is fine: drafts are reviewed too).
- Two GitHub Actions checks are required on `main`, for admins as well: `ci` (build, typecheck, lint, tests, every check above) and `review` (an independent Claude reviewer, [`claude-review.yml`](.github/workflows/claude-review.yml)). `review` fails on blocking findings; clear one by fixing it, or by replying on its inline comment and re-running the job. Advisory findings do not block.
- When the work is finished, mark the PR ready and turn on auto-merge (squash). GitHub merges once both checks pass. The repository allows squash merges only.
- A merge to `main` goes live to everyone. A beta channel is built but not set up, and on hold since 2026-12-22; the steps are in [#635](https://github.com/TimHogan-HD/WeatherTeam6/issues/635). Once set up, a merge to `main` deploys to the beta only: [weatherteam6-beta.vercel.app](https://weatherteam6-beta.vercel.app), which calls its own API at `weather-team6-api-beta.vercel.app` and shares the production database. Everyone else gets a version when the owner runs the `release` workflow (Actions tab, "Run workflow"), which moves the `production` branch forward to a commit on `main` whose `ci` passed, then checks that the live sites serve it. It pushes with the `RELEASE_TOKEN` secret, a fine-grained token with Workflows access, because GitHub will not let the workflow's own token move a branch past a workflow change. There are no PR previews.

The API needs database and authentication settings to serve real data. See [.env.example](.env.example) for the variable names and [CLAUDE.md](CLAUDE.md) for project-specific setup and handling instructions. Set variables in the shell for the command that needs them rather than keeping a `.env` file. `npm run dev` reads them from the shell too, so the API it starts uses whatever database `DATABASE_URL` names there. Production settings are held by the Vercel projects.

Database schema changes use Drizzle migrations:

```bash
npm run db:generate  # create a migration from schema changes
npm run db:migrate   # apply pending migrations (never drizzle-kit push)
npm run db:studio    # open the Drizzle database browser
```

### How the weather gets to the app

Forecasts are computed by the API when requested. Separate, authenticated HTTP endpoints collect weather runs and radar rain, prune old runs, record trip forecasts, and refresh severe weather alerts on an external schedule; the project does not run a background queue. Weather providers and observations vary by location, and the detail screen names the sources used.

### How the sun hours are worked out

The Rock tab's sun hours are not fetched per request. `npm run sun:walls --workspace=apps/api` reads USGS 1 m lidar around each confirmed crag, finds the cliff faces, and records the skyline each face sees, using lidar nearby and AWS Terrarium terrain out to 20 km. The result is committed as `packages/types/src/sunWallsData.ts`. The app then checks the sun's position against that skyline every five minutes of the chosen day. The [weather source notes](.claude/docs/api-sources.md) describe the sources and their quirks.

### Scoring models and algorithms

The app’s climbing score is **Crag A**: a weather-based estimate, not a measurement from the wall. These diagrams use one simplified example all the way through: soft sandstone after a 0.4-inch storm, with a warm afternoon forecast. The numbers are illustrative. The diagrams are PNGs so that they render in every GitHub client; their sources are the `.mmd` files in [`docs/images`](docs/images), re-rendered with `npx @mermaid-js/mermaid-cli -i <file>.mmd -o <file>.png -b white -s 2` (it needs `puppeteer` installed beside it).

#### 1. Estimate rock dryness

![Dryness: storm and rock type set the drying need, weather advances it, one wall reads 3/100, the median of eight walls reads about 4/100](docs/images/crag-a-1-dryness.png)

Think of dryness as two timers: one for water on the surface, and one for water soaked deeper into the rock. Rain restarts the surface timer; a bigger storm can add time to the deeper timer. For soft sandstone after a soaking storm, the model allows up to 120 drying-hours. That is not a promise the rock will dry in 120 clock hours: warm, sunny weather advances the timers faster than cold, cloudy weather. “20 hours’ worth of drying” means the forecast adds up to that much drying in the model. It uses whichever timer says the rock is wetter. The 3/100 and 4/100 examples are points on the model’s dryness scale, not measured percentages of water in the rock. Snow can limit the result, and missing rain data leaves it unknown.

#### 2. Estimate grip

“Grip” estimates how temperature and moisture may affect how well the rock can be held. The model checks heat, damp air, and cold. Each check can lower the estimate:

![Grip: heat 0.48, dampness 1.0 and cold 1.0 multiply to about 0.48](docs/images/crag-a-2-grip.png)

Grip asks three simple questions: is it too hot, is the air damp, or is it too cold? A value of 1.0 means that check does not reduce the estimate. Condensation is not one of them: the app's estimate of whether the rock is near its dew point was wrong far more often than right, so since 2026-11-27 it no longer lowers the score, and since 2026-11-28 no screen shows it. The Rock tab's Condensation card shows only how far the forecast air sits above its dew point. The heat formula uses a gradual penalty: `exp` means the factor falls smoothly as air temperature rises above 60°F, rather than dropping suddenly. The damp-air penalty starts above a 54°F dew point; the cold penalty starts below 30°F. The 60°F and 30°F edges are defaults: each person's Temperature range in Profile moves them for their own scores. The 54°F dew point is the same for everyone. Grip is an estimate, not a direct measurement.

#### 3. Turn hourly estimates into a daily score

![Daily score: dryness 4/100 and grip 0.48 give an hourly score of 2; the three-hour block with the better worst hour sets the day at 2](docs/images/crag-a-3-daily-score.png)

The score runs from 0 to 100; higher means the model estimates more favorable conditions. For this example, the hourly calculation is `round(100 × 0.04 × 0.48) = 2`. The daily score uses the best three-hour block between 8 a.m. and 6 p.m.; a block is judged by its worst hour so one brief good hour does not make the whole block look good. A block that contains an unscored hour does not count.

Crag A estimates eight vertical faces around the compass and takes their median dryness; it does not score one specific recorded wall. If required inputs are missing, the score is withheld rather than shown as zero or treated as dry conditions. The model does not know about rain before its weather series begins, so it treats the rock as fully soaked at that point. As a result, a newly added crag can read wet for several days.

The code is in [`cragModel.ts`](apps/api/src/lib/scoring/cragModel.ts). **Wall A** applies the same model to one wall; at crags where the owner has confirmed sun and shade, the app shows it per wall beside the crag's score.

The model contains assumptions that have not been validated against climbing outcomes. Use its scores as decision support, and check actual conditions at the crag. More detail is in the [scoring algorithm notes](.claude/docs/scoring-algorithm.md) and [scoring findings](.claude/docs/scoring-findings.md).

### Useful project references

- [Architecture rules](.claude/rules/architecture.md)
- [Defect patterns](.claude/rules/defect-patterns.md) — read before reviewing a diff
- [Data model](.claude/docs/data-model.md)
- [Scoring model](.claude/docs/scoring-algorithm.md) and [scoring findings](.claude/docs/scoring-findings.md)
- [Weather source notes](.claude/docs/api-sources.md)
- [Web app README](apps/miniapp/README.md)
- [Web app screen spec](docs/handoffs/miniapp-design-v1.md), [design system](docs/handoffs/design-system-v1.md), and the mockups themselves: [layout](docs/handoffs/design-mockups/combined.html) and [look](docs/handoffs/design-mockups/look-variants-644.html)

These references can evolve alongside the code; when they disagree, verify behavior in the current implementation.

## License

WeatherTeam6 is source-available under the [PolyForm Strict License 1.0.0](LICENSE), not open source. You may read the code and run it unchanged for a noncommercial purpose (personal, hobby, research, education, or a noncommercial organization). The license grants no right to sell it, use it commercially, change it, or redistribute it. For anything else, including a modified copy for your own use or a contribution, ask the owner for written permission.

Data the app shows is not covered by this license and stays under its source's terms, including weather from [Open-Meteo](https://open-meteo.com/) (CC BY 4.0; its free API is for noncommercial use only), crag and route data from [OpenBeta](https://openbeta.io/) (CC0), and radar tiles from the [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/). The open-source libraries bundled into the web app keep their own licences too; a production build lists them in `third-party-licenses.md`, served at `/third-party-licenses.md`.

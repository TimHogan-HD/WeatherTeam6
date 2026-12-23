# What the research means for the scoring model

**Read this instead of the research when you are changing scoring code.**

Two research documents totalling ~4,900 lines sit behind this one. They are sources and
reasoning; this is the part that touches the app. Every row links back, so nothing here has to
be taken on trust — but nothing here needs the 4,900 lines read first either.

- `rock-drying-research.md` — absorption, drying, rock families, per-crag facts
- `climbing-terminology-research.md` — angle, aspect, sun, vocabulary, the community pass
- `crag-facts.json` — 96 crags, validated by `npm run check:crag-facts`

**Status of the research itself: closed as of 2026-09-16.** Phases 0–4 complete, Phase 3
scrapped by the owner. Sources were verified at first hand in a browser pass; §10 of the rock
doc lists the six figures of nine that had been attributed to papers not containing them.

---

## How to read this

Every finding carries three things: **what is wrong**, **how sure we are**, and **what it would
change**. Confidence uses the research docs' markers.

| | |
| --- | --- |
| **[M]** | Measured in a peer-reviewed source, read at first hand |
| **[C]** | Climbing-community usage — widely held, rarely written down |
| **[R]** | Read directly from this repository's source |
| **[?]** | Inference — nobody stated this |
| **[X]** | The cited source was opened and **does not** support the claim |

**Nothing in this document has been validated against an outcome.** Not one constant in the
scorer has ever been checked against whether a crag was actually climbable that day. That is
itself the largest finding, and it is §5.4.

---

## 1. The model is wrong in ways that change what a user sees

These are ranked by how much they affect the number on screen.

### 1.1 A crag can get wetter on a dry day — and `dryingModel` cannot express it **[C]**

**Severity: structural.** This is the one that says the model's *shape* is wrong, not its
constants.

`dryingModel` is monotonic in `hoursSinceRain`. The wall can only get drier as time passes.
Climbers describe three separate wetting mechanisms and only one of them behaves that way:

| Mechanism | Driven by | In our model |
| --- | --- | --- |
| Rain landing on the face | The rain event | ✅ this is what we model |
| **Seepage** | Saturation of the ground above, over **weeks** | ❌ a nullable boolean in `crag-facts.json`, read by nothing |
| **Runoff** | Drainage path over the cliff top | ❌ **no representation anywhere** |

Seepage has **two independent time constants** — an onset lag of hours to weeks, and a duration
of days to weeks — so a crag can *begin* seeping on a day it did not rain, while our score is
climbing toward 40/40.

> *"some limestone seeps soon after rain and some has a **multi-week lead in before it seeps**.
> Some limestone takes **many weeks to stop seeping** and some stops seeping in days."*
> — rock research §14.1

**The discriminator is topography, not rock type** — a hillside-backed crag versus a freestanding
block, which can be metres apart in the same stone.

**What it would change:** nothing small. The honest short-term move is **not to model it but to
withhold** — a known-seepage-prone crag within its antecedent-wet window should return
`unavailable_reason`, not a confident 85. The repo already has that mechanism and it is the
right shape for this.

---

### 1.2 The drying ramp is least accurate exactly where it matters most **[M]**

**Severity: high. FIXED 2026-09-16 (issue #137) — the ramp shipped concave.** What follows
is why, kept because the caveat at the end of it still governs the constant.

§2.4 of the rock research had the saturation curve backwards. The corrected finding, from Duda &
Renner (GJI), with five citations behind it:

> *"much of the weakening, if present, occurs at **low moisture contents**"*

The old reading assumed a half-dry rock was nearly back to full strength, so the ramp's tail was
treated as the safe part. **It is the opposite.** `dryingModel` ramps linearly over elapsed time,
which means **the score is least trustworthy at the end of its own ramp** — the day after rain,
when the wall looks dry, the number is climbing through the 30s, and someone is deciding whether
to drive two hours.

**What it would change:** the ramp should be concave, not linear — slow to award points early,
and it should not reach full marks until well past the point the current curve does.
`dryingRaw = (hoursSinceRain / maxDry) * 40` is the line.

**Caveat, and it is real:** the shape is established, the exponent is not. Nobody has measured a
curve for any climbing rock. Changing linear to concave is defensible; picking the specific
exponent is a judgement call and should be written down as one.

**What shipped:** `dryingRaw = (hoursSinceRain / maxDry) ** 2 * 40`, endpoints unchanged — 0 at
0 hours, 40 at `maxDry`. It only moves days partway through drying, and it only moves them
down; the largest move is 10 points, at exactly half the drying window. `MAX_HOURS` was **not**
touched — pushing full marks later is a separate lever, and that ceiling is pinned to
`dryingModel`'s `estimated_dry` by a cross-module test. **The exponent 2 is the judgement
call this caveat demanded be written down**: it is `RAMP_EXPONENT` in `conditionsScore.ts` and
says so there. Crag A kept the square in `dryness` but scored `dryness^0.55`, which undid it
(score ≈ progress^1.1) until 2026-11-10 (#536).

---

### 1.3 Every future day is scored as wet as today — issue #108 **[R]**

**FIXED 2026-09-16.** Built to the design below: the window anchors to the day being
scored and is filled with forecast rain wherever that day is in the future
(`rainfallEventsThrough`). Ours is per **day** rather than per hour, and the window length
stays the rock type’s `MAX_HOURS` rather than becoming a user preference — the two details
in the last paragraph below are still unbuilt, and still worth having.

**The quote below is Climbit's earlier product** (noted 2026-12-23): since 2026-12-14 it
evaluates up to seven days of precipitation and drying weather automatically, so the
competitor precedent for a user-set window length is gone. The anchoring to the hour scored
stands. Current comparison in §4.

Already an open issue. What is new is that **a competitor has shipped the fix and described it**:

> *"By default, we include **12 hours of past precipitation data from the forecasted time
> point**. For instance, if you're viewing the Climbit Score for 11 am on Saturday, it will
> account for rain starting from 11 pm on Friday. **This principle applies to both past
> precipitation and projected precipitation leading up to a forecast in the future.**"*
> — Climbit FAQ, terminology research §21.7

**The window anchors to the hour being scored, not to now, and it is filled with forecast rain
wherever that hour lies in the future.** That is the whole design. Read §21.7 before building
#108.

---

### 1.4 Four good components can outvote one fatal one — issue #21's real cause **[?]**

The scorer is additive: `drying 40 + rain 25 + wind 15 + temp 12 + humidity 8`. Issue #21
records the symptom — 104 °F can only cost 12 points, so extreme heat still reads *"looks great
— go climb"*. **That is not a mis-tuned band. It is what a weighted sum does.**

Climbers do not reason additively. One fatal factor ends the discussion — *"it's seeping, forget
it"* — regardless of how good everything else is. A UKC poster proposed the fix without being
asked:

> *"score them all for rain exposure, dry wind exposure and solar insolation […] then rank them
> e.g. according to the **geometric mean** of those exposures."* — terminology research §21.9

**A geometric mean lets any single near-zero factor drag the whole result to near zero**, which
is both how climbers talk and a structural fix for the entire issue-#21 class rather than a
re-tune of one band.

**What it would change:** `conditionsScore`'s final sum. This is the highest-leverage single
change in this document and also the one most likely to move every score on every screen — it
needs a before/after comparison over real locations before anyone ships it.

---

### 1.5 We may be tracking the wrong strength property entirely **[M]**

Every strength figure in §2.4 is **compressive** strength, topping out at 55% loss. Bruthans et
al. measured an overhang by comparing wet and dry parts of the *same cliff* and found wetting
dropped **tensile** strength to **14% of dry — an 86% loss**.

**A climber breaks a hold in tension, not compression.** A crimp levered outward, a flake pulled
on. The property governing the failure people actually experience is several times more
water-sensitive than the one the research has been quoting.

**What it would change:** nothing directly — no constant in the app is a strength figure. It
matters because it says the wet-rock risk is **larger than §2.4 implies**, which bears on how
conservative 1.2's ramp should be. **Caveats are large**: one sandstone, artificially wetted, at
a site chosen for fast erosion. Direction and scale, not a number.

---

## 2. Dead wiring — things that look live and are not

**Resolved — every row below was fixed or removed by Crag A (2026-09-24 onward).
Rechecked against the code 2026-11-03.** Kept for the pattern at the end, which still holds.

| What | Then (2026-09-16) | Now |
| --- | --- | --- |
| **`ScoreInput.aspectDegrees`** | Passed in, **never read** | Gone with the five-component scorer. A location's aspect is not a Crag A input |
| **Solar radiation** | Fetched, then **dropped** | `shortwave_wm2` is stored per hour and drives `T_surface`, the drying rate and the published per-wall condensation margin (`rockThermal.ts`) |
| **`dewpoint_c`** | Stored, **never read** | Read by Crag A's humidity factor and the published condensation margin (not scored since 2026-11-27) |
| **`ScoreInput.currentTempC`** | **Never read** | Gone with the five-component scorer |
| **`cliff_angle`** | Default `45`, scored as if recorded | Crag A ignores it; Wall A geometry runs only on a recorded aspect and angle (`scoringLocationFor`), never the default |

**`aspectDegrees` was the second instance of `defect-patterns.md` §10 in the same type.** The
pattern is worth naming: *this repo plumbs fields it does not consume, and readers reason
from them.*

---

## 3. Inputs the model does not have, and one it has wrong

### 3.1 The humidity component averages over the thing that decides the answer **[C]**

`conditionsScore` scores relative humidity on a fixed curve: 8 points at ≤50%, 0 at ≥90%.

> *"the key cause for condensation is **rock colder than the air temperature**. If it is 10 °C
> and 90% humidity and **was 0 °C for the previous few days**, then most/all places will be
> **streaming wet**. If it is 10 °C and 90% humidity but **was 25 °C for the previous few
> days** then everywhere not seeping will be **bone dry**."* — rock research §14.3

**Identical humidity, opposite outcomes, discriminated by a variable the scorer does not have.**
A fixed humidity curve cannot be right — it is not mis-weighted, it is incomplete.

**This is also the answer to a question the research had marked open twice.** "How long does a
wall stay greasy" is not a duration; it is a comparison between **rock temperature (a multi-day
lag of air temperature)** and **dew point (current)**. And it is §13.9's Yungang result —
condensation driving wetting cycles in caves rain never reaches — arriving independently from
Peak District climbers.

**Built (Crag A, 2026-09-24; per wall with sun since 2026-11-02).** `T_mass`, a trailing air
average from 7 stored past days, plus each wall's sun, is compared against dew point
(`condensationMarginA`, `scoring.md`). **Out of the score since 2026-11-27**: tested at last,
it did not hold. `compare:condensation-margin` found measured ground surfaces below the dew
point in 0–2% of climbing hours (none in June–August at 13 USCRN stations, Sandstone among
them) while the margin docked 2–8%, wrong on most; both field checks that met it found
climbable rock. Since 2026-11-28 no screen shows it: the Crag tab's Condensation card draws
only the air above its dew point (`readings.md`). The paragraph below is
the original proposal.

**What it would change:** a trailing temperature average as a rock-temperature proxy, compared
against `dewpoint_c`, replacing or gating the RH curve. **Blocked on data we delete:**
`pruneRuns.ts` retains 2 days parsed / 6 hours raw. The history would have to be re-fetched from
the archive API, the way rainfall history already is.

**Confidence: [C], one climber, stated as a belief.** But it is falsifiable, the physics is
standard, and a measured study agrees. **Test it before it becomes a constant.**

### 3.2 Aspect has three jobs and we do none of them **[C]**

| Job | Needs | Have |
| --- | --- | --- |
| Was the rain blown onto this face? | aspect × wind direction **at the hours it rained** | ❌ precip history is **daily totals**, no wind |
| Is this face in the drying wind? | aspect × wind direction after rain | ❌ wind modifier is a scalar speed threshold |
| How much sun does it take? | aspect × sun position × terrain | ❌ in the score, see §2. Display only: the Crag tab's Walls card (#415, #713) has lidar skylines per face on owner-confirmed crags |

**And the same aspect flips sign between seasons** — a crag sheltered from the drying wind is
out of condition in spring and in condition in midsummer because it is also sheltered from the
sun. **So a scalar aspect bonus is wrong in principle: no constant is right in both cases.**

**The design that resolves it, shipped by Climbit:** sun is not a component — it is an input to a
climbing-specific *"feels like"* temperature, alongside humidity, wind and UV. Whether sun helps
or hurts then falls out of the temperature curve automatically, with no seasonal rule.
**Mountain Project reached the same split from the other side:** compute the sun mathematically,
ask humans for the shade, put terrain and trees in free text.

### 3.3 Missing columns both climbers' own schemas listed **[C]**

Two climbers independently wrote out data models for this problem. Both included things we have
no column for: **trees at the base** (and it is *seasonal* — deciduous shade changes), and
**tidal or not** (a whole class of cliff whose condition depends on a variable no weather API we
call reports). Neither listed **wall angle** as an input to condition at all.

---

## 4. Constants that must not become load-bearing

These are in the research and in the code, and **none of them has a source that survives
checking.** Anyone reaching for one should read the linked section first.

| Constant | Status |
| --- | --- |
| `MIN_HOURS` / `MAX_HOURS` per rock type | **Folklore.** No measured drying-rate data exists for any real crag — rock §8 |
| ">90% strength loss in extreme cases" | **[X]** — sourced to nothing found. Rock §13.6 |
| Sorption regime break at RH ≈ 75% | **[X]** — not in Keppert; searched in full. Rock §13.7 |
| Dew point 60 °F threshold | **Unsourced** — terminology §17.2 |
| Temperature vs humidity weighting | **No measured basis in either direction** — terminology §18.2 |
| §3's porosity table | **[S]** industry teaching aid from 1957–1975 textbooks, not measurements |
| Slavík's 0.4–2447 mm/yr, 2.2 orders | **Second-hand** — the one genuine paywall found |

**The honest framing:** the drying constants are the app's core and they are convention, not
measurement. That is not a reason to remove them — a convention that matches climber expectation
is worth something. It is a reason not to build precision on top of them.

**A competitor's alternative is worth knowing:** Climbit encodes rock type since its
2026-12-14 drying model ([updates](https://climbitscore.com/updates), FAQ on
[climbitscore.com/home](https://climbitscore.com/home#faq), read 2026-12-23). Granite recovers
fastest; soft sandstone is capped at 1 star for about 2 days after substantial rain, longer
after heavy rain, snow or cold drying; harder sandstone (Red River and New River Gorges) is
treated separately. Drying uses temperature, humidity, wind, daylight, direct sun and terrain
and tree shade. **Where land managers or local climbers publish a wait (Red Rock, Zion, Stoney
Point, Hueco Tanks), it is a floor**, extended to sub-areas and nearby crags on the same rock:
the rock is never shown ready sooner. Before that model, Climbit encoded no rock type and let
the user set the past-precipitation window. Given §8, **the published-wait floor is the
defensible part**: it rests on a local authority's figure, while our per-type constants, like
the rest of their model, rest on convention.

---

## 5. Product decisions — ANSWERED 2026-09-16

**All four were decided by the owner. They are recorded as decisions, not open questions —
do not reopen them without being asked.** The reasoning each one overrode is kept below,
because a decision is easier to revisit when you can see what it was weighed against.

| Decision | Answer |
| --- | --- |
| **5.1** Score scale | **Stays 0–100.** |
| **5.2** Safety vs performance | **Performance.** Lightning alerts wanted eventually, **not a priority now.** |
| **5.3** Fixed vs user-tunable | **Eventually tunable**, alongside an in-app feedback button. Not now. |
| **5.4** Outcome validation | **Eventually, via the feedback button** rather than via logbook scraping. |

**On 5.1 — the precision objection was heard and rejected**, in the owner's words: *"we don't
need to be concerned with if it means precision, we can use our brains to know it's not
factual."* **So stop raising it.** The corollary matters for copy: a 0–100 score that nobody is
expected to read as precise should not be *presented* as precise either — no decimal places,
and the confidence label carries real weight.

**On 5.3 and 5.4 — these converge on one feature.** The feedback button was already parked as a
design conversation the owner wants to have; it is now also the intended path for both user
calibration and outcome validation. **The logbook-scraping proposal in 5.4 below is therefore
superseded** — it is a worse fit than asking the user directly, and it is kept only as evidence
that the question is answerable.

**What this means for the rest of this document:** §1 is unaffected — the drying ramp, the
geometric mean and #108 are all correctness issues that stand regardless of scale or tuning.
The parts of §5 the owner deferred do not block them.

---

### The original analysis, for when these get revisited

Each was a real fork where the research points somewhere other than where the app currently is.

### 5.1 Is the score 0–100, or 0–5 with a written meaning per level?

**Two independent sources landed on the same answer, neither knowing of this app.** A UKC poster
told the student building it: *"rather than 0-100 you could have more like the **0-5 avalanche
warning** which can be much more descriptive of what each number means."* Climbit ships exactly
that, with prose for each star level.

**The argument for it:** a 0–100 score implies a precision the inputs cannot support (§4). Five
levels with written meanings promise only what they can deliver.

### 5.2 Is this a safety product or a performance product? **Currently it is both, unlabelled.**

> *"Define 'safe'? For the rock or the climbers?"*
> *"The only weather which might make it **unsafe** are **lightning and extreme wind**. Rain etc
> you just **modify the grade**."* — terminology §21.1

**Climbers treat almost everything as performance** and respond by climbing something easier,
not by staying home. Only two inputs are safety inputs. Climbit's copy is purely performance at
every level, including zero.

**If that is right, the alert suppression is the entire safety product** and the number should be
openly about friction and fun. Our copy currently straddles it.

### 5.3 Fixed thresholds, or user-tunable?

The research could not find an agreed numeric threshold for good conditions **because there is
not one** — it is personal, and several sources say so outright. Conditions-sensitivity also
varies by discipline (bouldering runs ~5 °C colder), by intent (projecting vs getting miles in)
and by hold size.

**Climbit's answer is a preferences menu.** That converts our unanswerable §16 into a product
feature.

### 5.4 Should anything be validated before more is built?

**Nothing in either research document has been checked against an outcome.** The browser pass
verified that sources say what they were quoted as saying — not that the model predicts
anything.

The one proposal anyone has made, and it needs no sensors:

> *"the number of climbs **logged on a specific day compared to a multi-year seasonal average for
> that day of week** could give an indirect measurement of local subjective sentiment as to rock
> condition."* — terminology §21.10

**Public logbook ascent counts, day-of-week normalised, are a revealed-preference ground truth.**
It is the only way anyone has suggested to find out whether any of this works.

---

## 6. Accept and stop trying

Things that are real, dominant, and not obtainable. Recorded so nobody spends another session on
them.

- **Vaporization plane depth** — the dominant control on evaporation rate, moving it by up to
  2.2 orders of magnitude. Measuring it is a **patented laboratory technique**.
- **Albedo and lichen cover** — needed for any real rock-temperature model.
- **Terrain occlusion** — Climbit has a DEM. **Partly answered since:** `npm run sun:walls`
  computes lidar skylines for owner-confirmed crags (Red Wing today), used by Wall A and the
  Crag tab's Walls card, not by Crag A's score.
- **Route-level granularity** — one row per crag cannot express a cliff whose drying class
  changes with height, and both the Nuttall result and the wind-driven-rain literature say it
  does. Mountain Project's answer was to attach facts to the smallest area unit; ours has no
  smaller unit.
- **US climbing sandstones have never been studied**, stated outright in the literature
  (rock §13.5).

---

## 6b. Seeing the impact before applying any of it

**History.** This section describes the five-component scorer and its harness, `compare:scoring`.
Both were deleted on 2026-10-01, when Crag A replaced them. To measure a change now, use
`compare:dryness` and `compare:rock-temp` (`apps/api`).

It printed every scenario under that scoring beside the §1.2 concave ramp and the §1.4 geometric
mean, with the deltas. Offline, deterministic, no database. It asserts its own baseline against
the real scorer, so a drift between the harness and production shows up as a `MISMATCH` rather
than as quietly wrong numbers.

**Two things it surfaced that the research did not:**

1. **Sandstone 12 hours after 12 mm of rain scores 66 today.** The drying component correctly
   contributes 6 of its 40 — and the other four hand back a full 60, because nothing about them
   is wrong. **That is a worse example of the additive problem than the 104 °F case issue #21
   was filed over.**
2. **A geometric mean does not fully fix #21 on its own.** A failed temperature component can
   only cost 30% of the score, because the floor and temperature's 0.12 weight bound it. 40 °C
   still scores 70. If "too hot to climb" should read lower, it needs a heavier weight or a hard
   override — **changing the mean alone is not enough.**

---

## 6c. Degradation — the one defect behind #21, #32 and #34

Carried over from the original build plan when it was deleted on 2026-09-23. It is the
shortest true statement about this scorer and it is not written on any of the three issues.

**Every degradation path in the scorer inflates.** Not some — every one measured so far:

- A **missing rainfall fetch** is indistinguishable from a dry month (both are the 720-hour
  sentinel) and hands back the full 40 drying points. Issue #34.
- A **missing today-row** hands back full wind and humidity credit. Issue #32.
- **Brutal heat** maxes out four of the five components, because only temperature notices it
  and temperature is worth 12. Issue #21.

They are the same defect wearing three hats: a weighted sum has no way to say *"this input
was not measured"*, so every gap reads as a favourable value. That is why re-weighting
temperature cannot fix #21 — the temperature component is already saturated at 0 across every
hot location, so only something acting on the **total** can move it.

**The rule this produces:** any change to the score starts from *"what does this say when the
inputs are missing?"*, never from re-weighting a component. The shipped half of the answer is
in `.claude/rules/architecture.md` — an unmeasurable input **withholds** the score rather than
scoring as its best case. The unshipped half is the v2 model.

---

## 6d. Crag A replaced v2's score (2026-09-24, shipped in #186)

A benchmark of v1, v2 and candidate models picked Crag A and Wall A; see
`.claude/docs/crag-a-reference/README.md`. Crag A is now every location's score
(`lib/scoring/cragModel.ts`); Wall A is built but not wired. These are the v2 findings that
decided it:

- **v2's clock keeps drying through drizzle.** `SIGNIFICANT_HOURLY_PRECIP_MM` is 0.5, and most
  wet hours in real Open-Meteo forecasts are 0.1–0.4 mm. Rock under light rain reads dry.
- **The 0.45 friction weight lets heat and humidity through.** Friction of 0.35 still scores 62
  (Go); muggy and hot days score 75–100.
- **The sweat model cannot see grease.** At a 70 °F dew point it still scores 83.
- **v2 returns no score when shortwave is missing**, which Open-Meteo does routinely at the end
  of a model's run.
- **A day scored on its single best hour** reads a 93 °F day as Go from a mild 8 am.

## 6e. A day 3-6 days out is scored on one rain forecast (measured 2026-10-21, not acted on)

The drying clock reads the median of the four global models' rain, so a day where two
models have a shower and two do not scores as if none did. `npm run compare:rain-spread`
(`apps/api`) runs the clock on each model's own rain at 1-6 days' lead against 17 ASOS
gauges; its header holds the numbers. In short: the four models' share of dry days is a
better chance-of-dry than the single forecast at every rock and lead, the mean of their four
day scores is as accurate as the shipped score and fewer of its good days come out bad, and
a shipped good day with even one model's clock disagreeing comes out not dry several times
as often as one where all four agree.

**What it does not cover.** The ensemble's 143 members cannot be backtested: Open-Meteo keeps
no past ensemble runs. And the ensemble's rain chance counts a member wet at 0.1 mm anywhere
in the day, which the clock ignores, so a high chance beside a 100 can be traces overnight —
the owner's Red Wing trip (Oct 24/25) read 68% while all four models' own clocks scored the
day 97-100.

**Recording the stricter chance (2026-10-21).** Since then `trip_day_records` carries
`members_rewet` / `rewet_member_count` beside `members_wet` for trip days 0-6: the share of
members with an hour of at least `REWETTING_PRECIP_MM` (0.5 mm) between midnight and
18:00 local (`parseRewetDays`, from the stored ensemble run). Red Wing on that day's run:
Oct 24 43% on screen against 9% (13/143), Oct 25 62% against 17% (25/143). No screen
shows it. **Next:** once `trip_day_outcomes` holds a few weeks of trip days, compare
which of the two chances separates the days that turned out wet; switch the trip tile
only if the stricter one does.

**The harness exists (2026-11-03): `npm run compare:trip-lead`** (`apps/api`, read-only,
needs `DATABASE_URL`). Its second table is this comparison: Brier for each chance on the
same days, at leads 0-6, against the look back's rain and against the nearest airport
gauge (`trip_day_gauges`) and the nearest volunteer gauge (`trip_day_volunteer_gauges`,
#463, which covers Red Wing), at both 0.1 mm and 0.5 mm. Decide on the gauge rows; the look
back is the model grading itself. **First run, 2026-11-03: too few days to decide** (7 airport
days, 10 volunteer days). `members_wet` scored lower than `members_rewet` on most rows, so
nothing yet argues for switching the tile.

## 7. If you only do three things

1. **Do not let the drying ramp reach full marks as early as it does** (§1.2). It is wrong in
   the direction that matters and it is live now.
2. **Fix #108 using the design in §21.7** — it is written down, shipped, and cheap.
3. ~~Decide 5.1 and 5.2 before building anything else.~~ **Done 2026-09-16 — §5 is answered and
   nothing is blocked on the owner.** The replacement third item: **run
   `compare:dryness` and `compare:rock-temp` before proposing any change to the scorer** (§6b).

**And one thing not to do:** do not add a sun or aspect component that scores `aspectDegrees`
directly. §3.2 explains why no constant works; the "feels like" route is the one two shipped
products chose.

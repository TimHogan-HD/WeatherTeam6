# WeatherTeam6 design review, January 2027

A reference for redesigning the web app: what a first look found on January 1, 2027, and the
design the owner settled on by January 2. Nothing here is built. `docs/handoffs/miniapp-design-v1.md`
still describes the app as it is.

- **To build from this**, use [The final design](#the-final-design) and [The build steps](#the-build-steps).
- **The first look** is a dated record. Several of its 12 steps were changed later, and the table there says which.
- **Before building**, read [Settle these first](#settle-these-first). The design breaks some of this repo's copy rules.

The pictures use the app's real forecast for January 1, 2027, read between 11 AM and 1:30 PM.
They are pictures of a drawn design, not of working code.

## The final design

The bottom menu has three items: Crags, Trips and Settings. A crag has four tabs under its name:
Overview, Hourly, Rain and Crag.

Where pictures differ, **the ones in this section win**, over [the four pictures the owner picked](#the-four-pictures-the-owner-picked)
and over the first look.

### Home, by day

One line per crag: name, good hours, temperature, one reason, and a rating.

| Light | Dark |
| --- | --- |
| <img src="../images/design-review-2027-01/final/home-day-light.png" alt="Home screen listing six crags with a rating each, light" width="360"> | <img src="../images/design-review-2027-01/final/home-day-dark.png" alt="Home screen listing six crags with a rating each, dark" width="360"> |

### Home, by week

One square per crag per day. The mark inside repeats what the color says, and a blue dot means rain could start that day.

| Light | Dark |
| --- | --- |
| <img src="../images/design-review-2027-01/final/home-week-light.png" alt="Week grid of six crags by seven days, light" width="360"> | <img src="../images/design-review-2027-01/final/home-week-dark.png" alt="Week grid of six crags by seven days, dark" width="360"> |

### Overview

| Light | Dark |
| --- | --- |
| <img src="../images/design-review-2027-01/final/overview-light.png" alt="Overview tab with rating, sunrise and sunset, hour strip and next days, light" width="360"> | <img src="../images/design-review-2027-01/final/overview-dark.png" alt="Overview tab with rating, sunrise and sunset, hour strip and next days, dark" width="360"> |

### Hourly

Six cards for the picked hour, then one chart. Tapping a card changes the chart. The cards have no mini charts (owner, 2027-01-02).

| Light | Dark |
| --- | --- |
| <img src="../images/design-review-2027-01/final/hourly-today-light.png" alt="Hourly tab for today, showing the air chart, light" width="360"> | <img src="../images/design-review-2027-01/final/hourly-today-dark.png" alt="Hourly tab for today, showing the air chart, dark" width="360"> |

On a day with rain coming, Hourly opens on the rain chart.

| Light | Dark |
| --- | --- |
| <img src="../images/design-review-2027-01/final/hourly-rainy-sunday-light.png" alt="Hourly tab for Sunday, showing the rain chart, light" width="360"> | <img src="../images/design-review-2027-01/final/hourly-rainy-sunday-dark.png" alt="Hourly tab for Sunday, showing the rain chart, dark" width="360"> |

All the numbers starts closed. Open, it holds every reading for all 13 hours.

| Light | Dark |
| --- | --- |
| <img src="../images/design-review-2027-01/final/hourly-all-the-numbers-light.png" alt="Hourly tab with the full tables open, light" width="360"> | <img src="../images/design-review-2027-01/final/hourly-all-the-numbers-dark.png" alt="Hourly tab with the full tables open, dark" width="360"> |

### Rain

| Light | Dark |
| --- | --- |
| <img src="../images/design-review-2027-01/final/rain-light.png" alt="Rain tab with 13 days, drying times, 48 hours and gauges, light" width="360"> | <img src="../images/design-review-2027-01/final/rain-dark.png" alt="Rain tab with 13 days, drying times, 48 hours and gauges, dark" width="360"> |

### Crag

This page is about the sun and the place, not about routes (owner, 2027-01-01). The rock facts are one closed row (owner, 2027-01-02). The sand warning stays in view.

| Light | Dark |
| --- | --- |
| <img src="../images/design-review-2027-01/final/crag-sun-and-walls-light.png" alt="Crag tab with hours of sun, a time slider and six walls, light" width="360"> | <img src="../images/design-review-2027-01/final/crag-sun-and-walls-dark.png" alt="Crag tab with hours of sun, a time slider and six walls, dark" width="360"> |

The same page with The rock opened:

| Light | Dark |
| --- | --- |
| <img src="../images/design-review-2027-01/final/crag-rock-opened-light.png" alt="Crag tab with the rock facts open, light" width="360"> | <img src="../images/design-review-2027-01/final/crag-rock-opened-dark.png" alt="Crag tab with the rock facts open, dark" width="360"> |

A crag whose walls have no direction set yet:

| Light | Dark |
| --- | --- |
| <img src="../images/design-review-2027-01/final/crag-no-wall-directions-light.png" alt="Crag tab when no wall has a direction, light" width="360"> | <img src="../images/design-review-2027-01/final/crag-no-wall-directions-dark.png" alt="Crag tab when no wall has a direction, dark" width="360"> |

### A wall

| Light | Dark |
| --- | --- |
| <img src="../images/design-review-2027-01/final/wall-light.png" alt="Wall page with the direction it faces, its sun and damp hours, light" width="360"> | <img src="../images/design-review-2027-01/final/wall-dark.png" alt="Wall page with the direction it faces, its sun and damp hours, dark" width="360"> |

### Not drawn

- Weather warnings. See [Settle these first](#settle-these-first).
- Map, Trips, Settings, and the two-column layout for a wide window.
- Saturday to Thursday on the home list.
- Hourly for any day but today and Sunday.
- Overview, Hourly and Rain for any crag but Interstate. They follow the same layouts.

None of this has been on a real phone.

## Settle these first

Most of these need the owner's decision before anyone builds.

1. **Weather warnings.** No picture shows one, and the design must not lose them. `docs/handoffs/miniapp-design-v1.md` puts an active warning above everything else on every screen that shows its crag. That still holds: on the day list it leads the crag's row (step 3), on the week view it sits above the grid (step 4), and on a crag it sits above the tabs (step 5). A trip keeps its warnings above its days. Map pins stay as they are, because `.claude/rules/architecture.md` says a pin carries the score alone. Its look in this design is not drawn.
2. **Copy rules.** `docs/handoffs/design-system-v1.md` says a reading is a label and a value, never a sentence, and bars climbing opinions. The design uses sentences ("The rock is dry") and advice ("Best pick", "Skip Monday"). The repo's rules win until the owner changes them.
3. **The score.** Step 1 makes the word the headline and the score small print. The score also shows beside its hour on Overview and Hourly, as the copy rules ask.
4. **The 30% rain cutoff.** Step 8 stops counting an hour as good at a 30% chance of rain. The number was the reviewer's suggestion, and it changes which hours the app calls good.
5. **Sources.** The copy rules ask for data sources by name. The design moves them into a closed Sources row, and step 13 cuts most captions. Check that every source is still named.
6. **One color clash.** The open tables mark a number outside your limits in amber, the same amber as Marginal. The cards and charts use orange. The review suggests orange in both places.
7. **A light theme.** The repo has none today. The text colors in step 17 measure at least 5.4:1 on their page and card colors, in light and dark, above the repo's 4.5:1 floor. Other pairings, such as text on colored squares, were not measured.

`CLAUDE.md` asks for a standalone HTML mockup before a screen is built. These pictures are the reference for one, not a replacement.

## The build steps

These are the current 17 steps, in priority order. Keep the data sources and saved data as they are, and leave the score itself alone. "Today", "Sunday" and the like mean the week of January 1 to 7, 2027.

### Change the structure

**1. Lead with a word, not a score**

- Where: Conditions, crag header, Daily, Trips
- Change: Make Good, Marginal or Poor the headline, using the 60 and 40 cutoffs the app already has. Show the number once, small, on the crag page.
- Why: The number rarely ranks anything. 33 of this week's 42 crag days score 60 or more, and 16 are exactly 100. The app also says its score "hasn't been checked against real days yet", so two digits promise more than it knows.

**2. Give each day one rating and one window**

- Where: Conditions, Today, Daily
- Change: Work out one rating and one window per crag per day, and reuse them everywhere. Never put a 1 PM reading or "no score" in the main slot of a future day. Delete "Each part's worst hour".
- Why: Interstate today shows 91 and 95, and "Good 11a to 6p" sits above a strip labeled "Good 7a to 7p". On Monday the big slot is a dash marked "no score" while the day's real score, 44, is in small print.

**3. Cut each crag row to four things**

- Where: Conditions list
- Change: Keep name, rating, window and one reason. Remove the hour bars, hour labels, weather icon, rock type, chevron, legend and the "high/low" and "now" captions. Aim for rows about 72px tall. Put one summary sentence above the list. An active weather warning still leads its crag's row, above everything else, and is never dropped to save space.
- Why: Rows are about 165 to 175px tall, so fewer than four crags fit on a screen. All six should.

**4. Replace the week strips with one cell per day**

- Where: "Your crags this week"
- Change: Show a grid of 6 crags by 7 days, one cell each, marked Good, Marginal or Poor by color and shape, with a small blue dot when rain could start, by the rule in step 8. Put it behind a "Week" switch at the top of the list. Active weather warnings sit above the grid, each with its crag's name. Tapping a cell opens that crag on that day.
- Why: It draws 546 bars, each about 3px wide, and rain hides the score. Vicksburg on Sunday was solid rain at 11 AM while its score said 100. By 12:40 PM the score was 59.

**5. Turn the five crag tabs into four**

- Where: Today, Daily, Hourly, Precip, Crag
- Change: Use Overview, Hourly, Rain and Crag, as tabs under the crag's name, and keep the main menu at the bottom. Cut that menu to three items: Crags (now Conditions), Trips and Settings (now Profile). Map becomes a switch beside Day and Week on the crag list. An active weather warning sits above the tabs, so it shows on all four. Merge Today and Daily into Overview. Rebuild Hourly, Rain and Crag as steps 6, 9 and 10 say. Overview order: rating and hours, sunrise and sunset, hour strip, the picked hour, one line for the whole day, what costs points, rock buttons, next 7 days, sources. Keep the wall pages.
- Why: Daily repeats today's hours, and Today repeats Hourly's. Hourly, Precip and Crag hold data found nowhere else, so each keeps a tab. The crag tabs also replace the main menu in the same spot, so the bottom bar changes meaning.

**6. Show the day as shapes, and put numbers on one chart at a time**

- Where: Hourly
- Change: Keep the day picker and all the data. Under the day's rating, draw 13 hour squares for 7 AM to 7 PM with the hour inside: green for good, blue for a 30% rain chance or more, pale for gone by, outline for dark. Put sunrise and sunset under them. Under that, show the picked hour, its sky icon, its rating and its score. Then six boxes, three to a row: Air, Wind, Rain, Sun, Humidity, Rock. Each box has the picked hour's value at 20px, one 14px line under it (likely air range, wind direction and gusts, rain amount, sunlight strength, dew point, snow at the base), and no chart inside it. Tapping a box shows that reading's day as one full width chart below. Open first on what limits the day: the rain chance if it reaches 30%, otherwise whatever is outside a limit. Draw every chart with one line chart component: one 3px line from 7 AM to 7 PM, straight between hours, never curved, on one baseline at one height. Every chart has the same parts in the same places: title at the left, limit at the right, one row of numbers on top, hours below, one line of key, and a dot on the picked hour. The height never changes. Each reading keeps one fixed scale for every day: wind 0 to 50 mph, rain and humidity 0 to 100%, sun 0 to 60 minutes, air a 25 degree window that holds the day. Draw the limit as one dashed line, and change the line's color where it crosses it. Wind has a second, thinner line for the steady speed, and its numbers are the gusts. Air has the likely range as a pale band behind the line. Rock is a state and not an amount, so its line stays flat and only changes color, with Dry, Drying or Wet in the number row, and snow is a dotted line under it. Use gray as the normal line, blue for rain and drying, gold for sun (#b57f00 light, #f0cf5e dark), and orange past a limit. Score opens a chart in the same frame. Let a tap or a drag on the squares or the chart pick the hour, and shade that hour's column. Turn air and gusts orange outside their limits. Fade the dark hours. Remove the second score, the Air, Rock, Wind and Rain line, the small charts, the captions, the At 12 PM heading and the second slider. Keep one closed table, All the numbers, with every reading for all 13 hours.
- Why: Hourly has 61 numbers on its bars, and air, rock, wind and rain each show two or three times. The shapes say when things change. The numbers are for the one reading you are asking about.

**7. Stop the day at sunset**

- Where: Conditions, Overview, Daily
- Change: End each day's good window at sunset and write it as "11 AM to sunset". Draw hours after sunset as empty boxes on the hour strip. Show sunrise and sunset, labeled, under the rating on Overview and for the picked day on Hourly. Keep the daylight line on Crag. Work out Thursday too, since the app stops at Wednesday. Leave the scoring as it is.
- Why: Interstate shows good until 6 PM today, but sunset is 4:38 PM and the app's own sun reading is zero from 5 PM.

**8. Stop the good hours when rain could start**

- Where: Scoring, Overview, Week, Rain
- Change: Don't count an hour as good when its rain chance is 30% or more, and end the good window at the first such hour. If fewer than three good hours in a row are left, the day can't be Good. Use the same 30% for the blue dot on Week and the blue bars on Rain, counting only hours before sunset. Make 30% a setting. Name the gusts in the day's reason when they pass your wind limit.
- Why: On Sunday Interstate scores 90 at noon and calls it a good hour with a 36% chance of rain, rising to 39% by 3 PM, and stays good until 6 PM with gusts up to 49 mph. Tuesday has the opposite problem: rain marks on hours with a 17% chance or less. Inference: the score looks at the amount, about 0.01 in an hour, and not the chance.

**9. Build Rain around one answer**

- Where: Precip
- Change: Open with one sentence: is the rock dry, and when is rain next. Under it draw one line of 13 days: inches for the past 6, then the highest daytime chance for today and the next 6. Start on the next day with a 30% chance or more, and show the picked day's chance by hour. Then show a drying bar in clock times for the next rain, the 48 hour chart with its three numbers, and the gauge table with one sentence on whether the gauges agree. Keep all of these on the page.
- Why: Precip keeps the past and the forecast apart, and on a dry day it fills a screen with empty bars. The drying bar says 2 h and 8 h, which leaves you to work out the time.

**10. Build Crag around the sun and the place**

- Where: Crag, wall pages
- Change: Order: one sentence on the day's sun, hours of sun forecast for each day, a time slider, the walls, damp, the rock, the place. Tap a day to change everything below it. Under the slider, list each wall with a small compass arrow, the way it faces, its sun hours as a bar, and Sun or Shade at the chosen time. Put most sun first. Write under an hour of sun as minutes. Show damp once for the whole crag, by hour, and mark it on walls with under an hour of sun. Put the rock's care advice beside it. Fold the other rock facts, and how the rock formed, into one row that opens with a tap. End with daylight, elevation and a Directions button. Remove the grade chart, route counts and route types from this page, and leave one line with a link on each wall page. When no wall has a direction set, say so and offer to set one.
- Why: The sun data is the best thing on this tab, and it sits under a dial that mostly tells the time. "In sun" lists any wall that gets sun that day, even at sunset. At Barn Bluff a south wall with 8 h 20 min of sun and a north wall with none show the same damp hours, so damp belongs to the crag and not the wall.

**11. Mix the sky into the sun bars**

- Where: Crag, wall pages
- Change: Use the hours of sun from Daily to draw each bar: solid when sun is forecast, pale when the forecasts differ, outline only when clouds are forecast. Use the words Sun, Sun if clear and Shade to match. Treat under 1 hour as clouds.
- Why: The bars come from the shape of the land and ignore clouds. On Saturday Crag draws seven hours of sun on Drill Wall while Daily says none.

### Then change the look

**12. Let color mean conditions only**

- Where: Whole app
- Change: Use green, amber and red for ratings, one blue for rain and damp, and one gold for sun hours. Use orange only for a number outside your limits. Make buttons and links plain ink or white. Swap the neon lime for a calmer green. Drop the teal and pink used for wind and humidity.
- Why: Rain is lavender on Conditions (#a5b4fc) and sky blue on Daily (#7fd1f0), and the sky blue is close to the cyan used for links (#6fe3ec). "Morning rain" looks tappable.

**13. Use four text sizes, real buttons and fewer captions**

- Where: Whole app
- Change: Set 28, 20, 16 and 14px, with nothing smaller. Use the normal-width font for names and text. Give "Rock right now?" four outlined buttons at least 44px tall. Make secondary text dimmer. Delete the gray caption at the right of each heading, and the disclaimers. Keep one line about limits under Sources. Name things once: "Dry, snow on ground" becomes "Rock dry, snow at the base".
- Why: Captions are about 13px and the score is about 80px. "Damp" and "Wet" are loose words 10px apart. Secondary text is nearly as bright as the main text, so nothing recedes. Lines like "Beside the score, never part of it" are the strongest AI tell in the app.

### Finish

**14. Stop the layout stretching**

- Where: Wide windows
- Change: Cap the content at 720px. From 1000px, put the crag list on the left and the chosen crag on the right.
- Why: At 1440px a crag's name and its score sit at opposite edges of the window, and the sign-in boxes run the full width.

**15. Shrink Profile and Trips**

- Where: Profile, Trips, New trip
- Change: Leave only settings on Profile. Move the scoring explanation, invites, feedback and thermometer to their own pages. On Trips keep one create button, and fill the trip name in from its dates.
- Why: Profile is about 3,000px long. Most past trips are named by their dates, and one name does not match its own dates.

**16. Keep the app alive when the map fails**

- Where: Map
- Change: Catch a map error, show the crag list in its place and keep the menu on screen. Map is a switch on that list, as step 5 says.
- Why: Map went blank both times the reviewer opened it, and the menu went with it. Inference: the test browser lacked the graphics support the map needs, so check it on a phone first.

**17. Add a real dark mode**

- Where: Whole app, Settings
- Change: Define each color once as a named value with a light and a dark version, and use only the names. Follow the phone's setting by default, with Match phone, Light and Dark in Settings. Dark values: page #141817, card #1d2321, text #eef2ef, quiet text #a9b3ad, lines #2f3834, good #74c999, marginal #efb65c, poor #ff9a8f, rain #7fb2f0, sun #f0cf5e, pale sun #6a5d2c, outside limits #f0824a, air, wind, humidity and rock #b7c1bc. Filled squares: good #2c7d55, marginal #57431c, poor #b23d34. Light values: page #f5f6f4, card #ffffff, text #1b211f, quiet text #59625f, lines #dcdfdb, good #1e6b45, marginal #8a5200, poor #a8322a, rain #2a62a8, sun #f2c230 with a #7d5a00 edge, pale sun #fbeebf, outside limits #a8480a, air, wind, humidity and rock #7d8a84.
- Why: The app is dark only today, and neon on near black is part of the AI look. Light reads better in the sun at the crag, and dark is easier at night.

## The first look, January 1, 2027

The reviewer went through the app as a first-time user, at 485 px and 1440 px wide, and changed nothing. Every screen was seen except Map, which stayed blank.

**Verdict:** overhaul the layout, and keep the scoring and the data. The app is dense mostly because it repeats itself. Five tabs per crag kept answering one question: where and when can I climb?

### Where the eye goes

This is judgment, based on size, color and position. Lengths were measured at 485 px wide, where one screen is about 840 px.

| Screen | Length | The eye goes to | It should go to |
| --- | --- | --- | --- |
| Conditions | 1,730 px | The column of lime scores, then a wall of green bars | Which crag, and when |
| Today | 1,760 px | The 91 and "Climbable now", which is right | The same, plus the good hours |
| Daily | 1,170 px | A lime 100 for Tuesday, though the list starts at today | The next good day |
| Hourly | 1,510 px | 91, shown twice in the top third | The hour you picked |
| Precip | 1,910 px | Seven tall empty capsules | One line: no rain in 7 days |
| Crag | 2,490 px | The clock inside the sunrise dial | The list of walls |
| Profile | 3,000 px | Temperature settings, which is right, but it runs on | Settings only |
| Trips | Under 1 screen | Two cyan buttons that both start a trip | Your next trip |

### The 12 first steps, and what became of them

| First step | What was wrong | Now |
| --- | --- | --- |
| 1. Lead with a word, not a score | 33 of 42 crag days scored 60 or more, and 16 were exactly 100, so the number rarely ranked anything | Kept, step 1 |
| 2. Give each day one rating and one window | Interstate showed 91 and 95 for one day. Monday's main spot said "no score" while 44 sat in small print | Kept, step 2. Good hours now end at sunset, step 7 |
| 3. Cut each crag row to four things | Rows were 165 to 175 px tall, so fewer than four of six crags fit on a screen | Kept, step 3 |
| 4. Replace the week strips with one cell per day | 546 bars, each about 3 px wide | Kept, step 4, with a blue dot for rain |
| 5. Turn the five crag tabs into one page | The five tabs added up to about ten phone screens, and replaced the main menu in the same spot | **Changed. Do not build one page.** The owner wanted the depth kept, so there are four tabs, step 5 |
| 6. Keep one chart | Every reading had its own graphic, and the largest text on the sunrise dial was the current time | **Changed.** Hourly came back as a tab with one chart at a time, step 6. Rain kept its charts and full data, step 9. Sunrise and sunset must stay easy to find |
| 7. Let color mean conditions only | Rain was lavender on one screen and sky blue on another, close to the cyan of links | Kept, step 12, with gold for sun and orange for numbers outside your limits |
| 8. Use four text sizes and real buttons | Captions were about 13 px beside an 80 px score. "Damp" and "Wet" were loose words 10 px apart | Kept, step 13 |
| 9. Cut the captions and the disclaimers | Lines like "Beside the score, never part of it" argue with a critic who isn't there | Merged into step 13. See [Settle these first](#settle-these-first) |
| 10. Stop the layout stretching | At 1440 px a crag's name and score sat at opposite edges | Kept, step 14 |
| 11. Shrink Profile and Trips | Profile was about 3,000 px long | Kept, step 15, not drawn |
| 12. Keep the app alive when the map fails | Map went blank twice and took the menu with it. Inference: the test browser lacked the graphics support the map needs | Kept, step 16. Check it on a phone first |

### Found later that day

- **Sunset:** good hours ran to 6 PM while sunset was 4:38 PM.
- **Rain and the score:** on Sunday, Interstate scored 90 at noon with a 36% chance of rain and gusts up to 49 mph.
- **Sun and clouds:** Crag's sun bars ignore clouds. On Saturday it drew seven hours of sun on Drill Wall while Daily said none.
- **"In sun":** the heading listed every wall that gets any sun that day, even at sunset.
- **Damp:** at Barn Bluff a south wall with 8 h 20 min of sun and a north wall with none showed the same damp hours.
- **Hourly:** it had 61 numbers on its bars, and showed air, rock, wind and rain two or three times each.
- **Correction:** an early pass read Vicksburg's all-rain Sunday strip, next to a score of 100, as a likely bug. The strip was right: the chance of rain there was 51 to 64%, and the score had dropped to 59 by 12:40 PM.

### What to keep

- The forecast data, the settings and the score.
- The gauge table, the 48 hour chart, each wall's sun hours and the rock guide.
- The top of Today, where the rating, plain words and hours sit together. Overview is built from it.
- The reasons behind a score, in short lines.
- The day picker, Add a location and the past trip page.

### The app on January 1

In the tall pictures the tab bar appears partway down. That comes from how the page was captured, not from the app.

| Conditions | Your crags this week |
| --- | --- |
| <img src="../images/design-review-2027-01/before/conditions-list.png" alt="Conditions: four crags with large lime scores and rows of green bars" width="360"> | <img src="../images/design-review-2027-01/before/conditions-week-strips.png" alt="Conditions, lower down: the week drawn as strips of tiny bars" width="360"> |

| Monday, marked "no score" | Today |
| --- | --- |
| <img src="../images/design-review-2027-01/before/conditions-monday-no-score.png" alt="Monday: a dash marked no score, with 44 in small print" width="360"> | <img src="../images/design-review-2027-01/before/today.png" alt="Today: a large lime 91 and four parts of the day" width="360"> |

| Today, the whole tab | Daily |
| --- | --- |
| <img src="../images/design-review-2027-01/before/today-whole-tab.png" alt="The whole Today tab" width="360"> | <img src="../images/design-review-2027-01/before/daily.png" alt="Daily: seven days of bars" width="360"> |

| Hourly | Hourly on Sunday, read at 4:45 PM |
| --- | --- |
| <img src="../images/design-review-2027-01/before/hourly.png" alt="Hourly today: four small bar charts and six cards" width="360"> | <img src="../images/design-review-2027-01/before/hourly-sunday-noon.png" alt="Hourly on Sunday at noon: 93 and Good with a 37 percent chance of rain" width="360"> |

| Precip | Precip, the whole tab |
| --- | --- |
| <img src="../images/design-review-2027-01/before/precip.png" alt="Precip: a dryness bar and a week of empty capsules" width="360"> | <img src="../images/design-review-2027-01/before/precip-whole-tab.png" alt="The whole Precip tab" width="360"> |

| Crag at sunset, walls still "In sun" | A wall page |
| --- | --- |
| <img src="../images/design-review-2027-01/before/crag-at-sunset.png" alt="Crag at 4:40 PM, with walls still listed under In sun" width="360"> | <img src="../images/design-review-2027-01/before/wall-page.png" alt="A wall page with sun, damp and location" width="360"> |

| Crag on Saturday: seven hours of sun | Daily: Saturday has no sun |
| --- | --- |
| <img src="../images/design-review-2027-01/before/crag-saturday.png" alt="Crag on Saturday: solid yellow sun bars" width="360"> | <img src="../images/design-review-2027-01/before/daily-saturday.png" alt="Daily: Saturday says Sun None" width="360"> |

**Conditions in a wide window**

<img src="../images/design-review-2027-01/before/conditions-wide-window.png" alt="Conditions at 1440 pixels wide, with names and scores at opposite edges" width="720">

## The four pictures the owner picked

On January 2 the owner chose these four rounds as the best, and the final design joins them into one app. They are kept as they were sent, so parts of them are out of date.

| Picture | Out of date in it |
| --- | --- |
| 1. First four pages | The three tabs, this Overview, and the Crag page built on routes and grades |
| 2. Sun and walls | The three tabs, and the open rock facts |
| 3. Overview and tables | The tables sitting open on Hourly |
| 4. Four tabs, light | The mini charts in the Hourly cards, and the open rock facts |

<img src="../images/design-review-2027-01/picked/1-first-four-pages.png" alt="Picture 1: home, Overview, Rain and a routes based Crag page, dark" width="720">

<img src="../images/design-review-2027-01/picked/2-sun-and-walls.png" alt="Picture 2: Rain, the sun and walls Crag page, and a wall, dark" width="720">

<img src="../images/design-review-2027-01/picked/3-overview-and-tables.png" alt="Picture 3: Overview and Hourly tables, dark" width="720">

<img src="../images/design-review-2027-01/picked/4-four-tabs-light.png" alt="Picture 4: Overview, Hourly, Rain and Crag side by side, light" width="720">

## Left out

- Other Hourly designs, a full reset and a later "future version" were tried and dropped. Don't look for them here.
- Profile and Trips have no pictures, because they showed other people's usernames and past trips.

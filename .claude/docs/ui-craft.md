# UI craft: placement, feel, and the tools for it

Research of 2026-10-01, written for the session that next changes a screen. Read it with
`docs/handoffs/miniapp-design-v1.md` (what is built) and `design-system-v1.md`. The design
is open (owner, 2026-10-01): anything here that suggests changing what is built is a
proposal to discuss with the owner, shown as variants. This file collects the numbers and
tools those docs leave out, and checks each one against what the app looks like in
`check:ui`'s screenshots.

## 1. Placement

**The well-known "thumb zone" heatmap was retracted by its author.** Steven Hoober observed
over 1,300 people in 2013 (49% one-handed, 36% cradled, 15% two-handed) and drew the green/yellow
/red reach diagram. He later said the diagram was "a bit of a lie". When he measured
millions of real touches, people touched the **centre** of the screen most often, fastest
and most accurately, and the top and bottom edges least accurately. So:

- **Size a target by where it sits:** about 42 px at the top edge, 46 px at the bottom edge,
  and as little as 27 px in the middle (Hoober's figures, via Smashing). WCAG's 24 px is the
  floor, not the goal.
- **Primary content goes in the middle and controls go at the edges, with bigger targets
  there.** The bottom bar is right for navigation because it sits at the edge with large
  targets, not because it is easy for a thumb to reach.
- **Rare actions can sit in the hard places.** `Feedback` at top right is fine. The six-tab
  row at the top of a location is used constantly and sits at the least accurate edge, so
  its targets should stay generous.
- **A destructive action confirms the removal or offers an undo** (Vercel guidelines).
  `Remove location` already does: it sits beside `Check this forecast` and `Edit crag`, and
  asks for a second tap (`Tap again to remove`). A new one uses `hooks/useSecondTap.ts`,
  which ignores a double tap and stops asking after a few seconds.

## 2. Feel

Most of this comes from Emil Kowalski's skills and Vercel's Web Interface Guidelines, and
both agree on it.

| What moves | Duration | Easing |
| --- | --- | --- |
| Press feedback | 100–160 ms | ease-out |
| Popover, tooltip | 125–200 ms | ease-out from the trigger |
| Dropdown, disclosure | 150–250 ms | `cubic-bezier(0.23, 1, 0.32, 1)` |
| Sheet, drawer | 200–500 ms | `cubic-bezier(0.32, 0.72, 0, 1)` (iOS drawer) |
| Moving on screen | under 300 ms | `cubic-bezier(0.77, 0, 0.175, 1)` |

- **The more often something happens, the less it should move.** Something used 100+ times
  a day gets no animation. Something used occasionally gets a short one. Something rare can
  have some delight. The press dims at once by this rule; its 97% shrink runs alongside
  and never delays the dim.
- **Never `ease-in` on UI**, never `transition: all`, never `scale(0)` (start at 0.95 with
  opacity 0). Animate only `transform` and `opacity`.
- **Use transitions, not keyframes, for anything a person can interrupt.** A transition
  retargets mid-flight; a keyframe restarts from zero.
- **Exits should be faster than entrances.** The system responding should be quicker than
  the person deciding.
- **Stagger a group by 30–80 ms** at most, and never block input while it plays.
- **`prefers-reduced-motion` drops movement but keeps opacity and colour changes.** It does
  not mean "no change at all".
- **Gate hover effects behind `@media (hover: hover) and (pointer: fine)`** so a tap on a
  phone does not leave a hover state stuck on.
- **Show a loader only after 150–300 ms, and keep it up for at least 300–500 ms.** A
  skeleton must have the same shape as the content it stands for, or the screen jumps when
  the content arrives.
- **Use tabular figures for numbers that change or line up in columns**
  (`font-variant-numeric: tabular-nums`). The body sets it since 2026-10-01.

## 3. What the phone's browser can do (checked 2026-10-01)

| Feature | Status | Use here |
| --- | --- | --- |
| View Transitions, same-document | Safari 18+, Chromium | List card → detail, with the crag name carried across |
| View Transitions, cross-document | Safari 18.2+, Chromium | Not needed: the app is a single-page app |
| React `<ViewTransition>`, `addTransitionType` | Stable in **React 19.3** (2026-09-09). The app pins 19.2.3 | Upgrade first, or call `document.startViewTransition` directly |
| `@starting-style` | Safari 17.5+, Chromium | Entrances without a "mounted" state in React |
| Scroll-driven animations | Safari 26+, Chromium; not Firefox | Header shrinking as you scroll. Progressive enhancement only |
| Anchor positioning | Baseline January 2026 | Chart readouts, popovers |
| `popover`, `<dialog>` | Baseline | Sheets and menus, if a screen needs one |
| `interpolate-size` / `height: auto` transitions | Chromium only | Use a `grid-template-rows: 0fr → 1fr` transition for Measurements |
| Web haptics | **None on iOS.** `navigator.vibrate` was never implemented, and iOS 26.5 closed the `<input switch>` workaround | Do not design anything that depends on haptics |

## 4. What makes a screen look AI-generated, checked against this one

Anthropic's `frontend-design` skill and Impeccable list the same defaults: a tracked
ALL-CAPS label above every heading, monospace for small data labels, meta strings joined
with middle dots, one radius and one shadow on a stack of identical cards, bounce easing,
and an arrow appended to every link.

The app has several of these: `WEATHERTEAM6`, `BASALT (DENSE)`, `CONDITIONS NOW · 16:00`
and `THE ROCK HERE` as tracked caps; `1 saved · updated just now` and the coordinates in
monospace; `Hourly ›` and `Daily ›` as links. Most of them came from the Figma file, which
is a starting point rather than a decision. Each is worth asking about: does this label
carry information? `THE ROCK HERE` and the `WEATHERTEAM6` above each section title did
not, and were removed on 2026-10-01; the rest carry a time, a source or a rock. Since
2026-11-24 (#653, the owner's #644 pick) no text is tracked caps: the labels that stayed
are sentence case. Since 2026-12-06 (the interim cleanup) no text is monospace: IBM Plex
Mono is retired, figures take Barlow Condensed and small labels Barlow.

`npx impeccable detect apps/miniapp/src` once found one thing: the bottom bar pill's
`cubic-bezier(.3, 1.25, .45, 1)` overshoot, which it calls bounce easing. The owner picked
a plain ease-out on 2026-10-01; the pill left on 2026-12-10, and the bar's glyph now lands
on Construct's `tab-bar` spring (`motion.tabHop`), which it may flag the same way. **The detector is written for CSS and Tailwind**, so it
misses most problems in inline styles. A clean result here says little.

## 5. Candidates on the current screens

Built on 2026-10-01, from the owner's picks: tabular figures, taller location tabs, the
sliding tab underline and day-chip fill, the growing Measurements panel (since removed), the calmer pill,
the press shrink, pull-to-refresh with the scores' freshness, and a changed score rolling.
Still open, to show as variants (§6):

1. A shared-element view transition from a list card into the location. Screen transitions
   are wanted since 2026-10-19 (the hybrid mockup's in, back and fade, `lib/pageMotion.ts`);
   a card-to-hero shared element is the next step on top of them.

## 6. Tools

**Already here:**

- `npm run check:ui` drives Chromium through Playwright at the owner's 480×1000 viewport and
  screenshots every screen. If port 3096 is taken, another session is running it, and its
  screenshots are under `%TEMP%\wt6-ui-check-*`.
- The Playwright MCP server can click through anything the script does not cover. It can
  also run WebKit, the nearest stand-in for Safari.
- The Figma MCP server is connected. Use it to read the WT6 file as the design source.
- Skills: `dataviz` (charts), `pstack:principle-exhaust-the-design-space` (build two or
  three variants), `pstack:principle-experience-first`.
- **Vendored design skills** (2026-10-01, in `.claude/skills/`, each with an "In this repo"
  section listing where the repo overrides it):
  - `motion`: motion judgement, and a strict motion review as `/motion review`; loads on its
    own for `apps/miniapp` work. Merged on 2026-10-29 from `emil-design-eng` and
    `review-animations`, cut to what the app uses; an owner-chosen `motion` token is never a
    finding.
  - `web-design-guidelines`: Vercel's interface rules, frozen in `RULES.md` rather than
    fetched live; for UI and accessibility reviews.
- **`ui-ux-design`** (2026-11-23, written here, not vendored): the general craft and the
  critique checklist, from NN/g, Apple HIG, Material 3 and WCAG. This file keeps the
  numbers for placement, motion and browser features; that skill points here for them.

**Not installed yet:**

| Tool | What it adds | Why not now |
| --- | --- | --- |
| `frontend-design` (Anthropic, official marketplace) | A design-direction pass and the list of AI defaults in §4 | It pushes hard for a new, distinctive look. Useful if the owner wants to explore a different direction for the whole app |
| Impeccable (Apache-2.0) | `critique`, `polish` and `animate` commands, plus the detector | Its own setup file and anti-patterns overlap the repo's docs; `npx impeccable detect` works without installing |
| `playground` (official) | One HTML page with sliders for a visual decision, which writes out the prompt | Useful for a one-off decision; install when one comes up |

**Process that works with this owner:** mock two or three variants, screenshot them side by
side at 480×1000, let the owner pick, then ship the pick (the
`visual-polish-by-side-by-side-variants` memory). Review each screenshot before reporting
the work done.

## Sources

- Hoober, [How do users really hold mobile devices?](https://www.uxmatters.com/mt/archives/2013/02/how-do-users-really-hold-mobile-devices.php)
  and [Design for Fingers, Touch and People](https://www.uxmatters.com/mt/archives/2017/03/design-for-fingers-touch-and-people-part-1.php);
  [Smashing, accessible target sizes](https://www.smashingmagazine.com/2023/04/accessible-tap-target-sizes-rage-taps-clicks/)
- [Vercel Web Interface Guidelines](https://vercel.com/design/guidelines)
- [emilkowalski/skills](https://github.com/emilkowalski/skills); Rauno Freiberg,
  [Invisible details of interaction design](https://rauno.me/craft/interaction-design)
- [Material 3 easing and duration tokens](https://m3.material.io/styles/motion/easing-and-duration/tokens-specs)
- [WebKit features in Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/);
  [React 19.3](https://react.dev/blog/2026/09/09/react-19-3)
- [web-haptics-polyfill notes on iOS 26.5](https://github.com/doublej/web-haptics-polyfill)
- [pbakaus/impeccable](https://github.com/pbakaus/impeccable);
  [funboy322/avoid-ai-design](https://github.com/funboy322/avoid-ai-design)

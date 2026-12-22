import { useEffect, useRef, type ReactNode } from 'react'
import { colorsV2, spacing } from '@weatherteam6/design/tokens'
import {
  DRYING_HOURS_CAVEAT,
  SCORE_MODEL_FACTS,
  TODAY_SCORE_ENDS_HOUR,
  WHY_TITLE,
  clock12,
  type RangeF,
  type RockType,
} from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { sectionV2, stack } from '../theme/styles.js'
import { Sect } from './charts/liquid.js'
import { DayScoreExample, DryingChart, GripBand, ScoreEquation } from './ScoreExplainerCharts.js'

/** Where the Today tab's Why it is N card links, "How the score works ›". */
export const SCORE_EXPLAINER_ID = 'score'
export const SCORE_EXPLAINER_PATH = `/profile#${SCORE_EXPLAINER_ID}`

/**
 * **How the score works, in full** — the explanation the measurements panel
 * keeps to one line each (owner, 2026-10-01). Every number it quotes comes from
 * `SCORE_MODEL_FACTS`, which `cragModel.test.ts` pins to the model, or from the
 * reader's own range. Rules only: no reading's factor is printed here either.
 */
export function ScoreExplainer({ rangeF }: { rangeF: RangeF }) {
  const ref = useRef<HTMLElement>(null)
  // A hash link does not scroll a client-side route on its own.
  useEffect(() => {
    if (window.location.hash === `#${SCORE_EXPLAINER_ID}`) ref.current?.scrollIntoView()
  }, [])

  return (
    <section id={SCORE_EXPLAINER_ID} ref={ref} style={{ ...sectionV2, ...stack(spacing.listGap) }}>
      <Sect title="How the score works" />
      <ScoreExplainerParts rangeF={rangeF} />
    </section>
  )
}

/**
 * The explanation's parts, for Profile's card (on Profile only since 2026-10-29).
 * `rockType` picks the crag's own rock out in the drying chart; Profile has none.
 */
export function ScoreExplainerParts({ rangeF, rockType = null }: { rangeF: RangeF; rockType?: RockType | null }) {
  const f = SCORE_MODEL_FACTS

  return (
    <>
      <P>
        The score rates one hour at the crag from 0 to 100. It multiplies two things, so if either one is zero, so
        is the score.
      </P>
      <ScoreEquation />

      <Part title="Dry rock">
        <P>
          Rain starts a drying clock. A light shower needs a short wait and only dents the score;
          {` ${f.fullSoakIn}" `}or more needs the rock’s full drying time below and drops it to zero. While rain
          you’d see on the rock is falling ({`${f.fallingRainInPerHour}" `}an hour or more), the score is zero; lighter rain
          holds the hour to {f.fallingMaxScore}, under Good. The clock
          counts rain due in the next {f.rainLeadHours} hours, so rock can read wet just before rain arrives; the
          crag’s overview says when it’s due. Sun, dry air and wind speed drying up. The forecast’s sunshine warms eight
          imagined walls, one facing each direction, by the hour; the crag takes the middle one, so one sunny face
          can’t make it read dry. Cold, damp or still weather never holds rock wet past its full drying time.
          Rock that is weak when wet dries by the clock on the wall, whatever the weather.
        </P>
        <DryingChart rockType={rockType} />
        <Note>Hours after a soaking. {DRYING_HOURS_CAVEAT}</Note>
      </Part>

      <Part title="Good grip">
        <P>
          Grip is an estimate. It’s full inside your temperature range and fades the further outside it the air
          gets. Muggy air (a dew point over {f.dewStartF}°F) lowers it. Condensation doesn’t count, and the app doesn’t
          estimate it: its guess at the rock’s own dew point called dew far more often than the rock was wet.
        </P>
        {rangeF === null ? null : <GripBand rangeF={rangeF} />}
      </Part>

      <Part title="Snow">
        <P>
          Snow that lands on the rock is water on the rock, and the drying clock counts it like rain. On a frozen face it
          stays until the face thaws. While snow falls, the hour scores no more than {f.fallingMaxScore}, under Good; slush
          in air above freezing scores 0, as rain does. Snow on the ground takes points off too, more the deeper it is, up
          to {`${f.snowFullIn}" `}or more, and never the whole score.
          The depth is the forecast model’s, for open ground, so a north face can hold snow after it reads clear.
        </P>
      </Part>

      <Part title="A day’s score">
        <P>
          It’s the lowest hour of the day’s best {f.dayRunHours} hours in a row inside your climbing hours,{' '}
          {clock12(f.dayFirstHour, 'compact')} to {clock12(f.dayLastHour, 'compact')} unless you change them on Profile. Good hours are the
          longest run scoring {f.goodHoursMinScore} or more. Today counts only the hours still ahead, so once fewer than {f.dayRunHours} climbing hours are left it has no score
          (from {clock12(TODAY_SCORE_ENDS_HOUR, 'compact')} on those hours).
        </P>
        <DayScoreExample />
        <Note>An example day, not a forecast.</Note>
      </Part>

      <Part title="When it’s missing or wrong">
        <P>
          A weather warning shows beside the score and never hides it, and a missing forecast hour is a gap,
          never a guess. {WHY_TITLE}, on a crag’s Today tab, lists what’s lowering its score.
        </P>
        <P>
          The rain is from forecast models, not a gauge, so a local shower can be missed. The score can’t see
          terrain shade, seepage, wind on one wall, or your skin and rubber, and it hasn’t been checked against real
          days yet. Use Check this forecast on a crag to report a miss.
        </P>
      </Part>
    </>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={stack(spacing.listGapSm)}>
      <h3 style={{ ...typeV2.kicker, color: colorsV2.txtMuted }}>{title}</h3>
      {children}
    </div>
  )
}

function P({ children }: { children: ReactNode }) {
  return <p style={typeV2.body}>{children}</p>
}

function Note({ children }: { children: ReactNode }) {
  return <p style={{ ...typeV2.body, fontSize: '13px', color: colorsV2.txtMuted }}>{children}</p>
}

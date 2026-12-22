import type { ReactNode } from 'react'
import { spacing } from '@weatherteam6/design/tokens'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton, headerBand, navClearance, quietButton, row, stack } from '../theme/styles.js'
import { clearToken } from '../lib/authToken.js'
import { FeedbackButton } from '../components/FeedbackButton.js'
import { OfflineLine } from '../components/DataAge.js'
import { Settings } from '../components/Settings.js'
import { InviteCard } from '../components/InviteCard.js'
import { EveryonesFeedbackCard } from '../components/EveryonesFeedbackCard.js'
import { ThermometerCard } from '../components/ThermometerCard.js'
import { ScoreExplainer } from '../components/ScoreExplainer.js'
import { Skeleton } from '../components/States.js'
import { usePageTitle } from '../hooks/usePageTitle.js'
import { usePreferences } from '../hooks/usePreferences.js'
import { useAccount, useInvites } from '../hooks/useAccount.js'
import { useAllFeedback } from '../hooks/useFeedback.js'
import { useSensors } from '../hooks/useSensors.js'
import { useDrawTogether } from '../hooks/useDrawTogether.js'
import { triedOnce } from '../lib/firstTry.js'
import { draftFromPreferences } from '../lib/preferencesForm.js'
import { useNavigate } from '../hooks/useNavigate.js'
import type { WelcomeState } from './Welcome.js'

/**
 * A bottom-bar section's first screen, in the Conditions list's header band so
 * the four sections read as one app.
 */
export function SectionScreen({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  usePageTitle(title)
  return (
    <main style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
      <header style={{ ...headerBand, ...row(spacing.cellPad), justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={typeV2.listTitle}>{title}</h1>
        {action}
      </header>
      <div style={{ ...stack(spacing.listGapLg), padding: `0 ${spacing.sectionGap}px`, paddingBottom: navClearance }}>
        <OfflineLine />
        {children}
      </div>
    </main>
  )
}

/**
 * The Map tab while its chunk loads, and if it cannot: the header alone, or a
 * line saying so with a reload, which fetches the build the server now has.
 */
export function MapFallback({ failed }: { failed: boolean }) {
  return (
    <SectionScreen title="Map">
      {failed ? (
        <button type="button" style={{ ...bareButton, ...typeV2.body }} onClick={() => window.location.reload()}>
          Couldn’t load the map. Tap to reload.
        </button>
      ) : null}
    </SectionScreen>
  )
}

/** A screen whose code would not load (offline, or a page from before a deploy). */
export function ScreenFailed({ title }: { title: string }) {
  return (
    <SectionScreen title={title}>
      <button type="button" style={{ ...bareButton, ...typeV2.body }} onClick={() => window.location.reload()}>
        Couldn’t load this screen. Tap to reload.
      </button>
    </SectionScreen>
  )
}

/**
 * Whether every card on Profile can be drawn at once. The owner's three sit
 * between the settings and Sign out and each asks its own question, so drawn as
 * they answered, each pushed the buttons under it down.
 */
function useProfileDrawn(settingsTried: boolean): boolean {
  const account = useAccount()
  const may = account.data
  const feedback = useAllFeedback(may?.can_read_all_feedback === true)
  const sensors = useSensors(may?.can_read_sensors === true)
  const invites = useInvites(may?.can_invite === true)
  return useDrawTogether(
    settingsTried &&
      triedOnce(account) &&
      (may?.can_read_all_feedback !== true || triedOnce(feedback)) &&
      (may?.can_read_sensors !== true || triedOnce(sensors)) &&
      (may?.can_invite !== true || triedOnce(invites)),
  )
}

/**
 * `/profile` — the account's things: Feedback in the corner, as on every
 * signed-in screen, the reader's settings, and Sign out.
 *
 * A login with no way out is the same trap as a save flow with no delete: the
 * token lives in `localStorage`, so without this a shared or borrowed device
 * stays signed in until the token expires; the only server-side end is the
 * owner resetting the passphrase (`token_version`). It clears the token and
 * nothing else — the redirect to `/login` and the cache clear both hang off
 * the token store in `App.tsx`, so signing out and being signed out by a 401
 * take the same path.
 */
export function Profile() {
  const preferences = usePreferences()
  const prefs = preferences.data
  const range = prefs === undefined ? null : draftFromPreferences(prefs)
  const navigate = useNavigate()
  const welcome: WelcomeState = { from: 'profile' }
  const drawn = useProfileDrawn(triedOnce(preferences))
  return (
    <SectionScreen title="Profile" action={<FeedbackButton />}>
      {drawn ? (
        <>
          <Settings />
          <EveryonesFeedbackCard />
          <ThermometerCard />
          <InviteCard />
          <ScoreExplainer rangeF={range === null ? null : { low: range.lowF, high: range.highF }} />
          <button type="button" style={{ ...quietButton, alignSelf: 'flex-start', minHeight: '44px' }} onClick={() => navigate('/welcome', { state: welcome })}>
            Run setup again
          </button>
          <button type="button" style={{ ...quietButton, alignSelf: 'flex-start', minHeight: '44px' }} onClick={clearToken}>
            Sign out
          </button>
        </>
      ) : (
        <Skeleton height={spacing.sectionGap * 24} />
      )}
    </SectionScreen>
  )
}

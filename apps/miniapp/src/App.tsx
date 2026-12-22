import { Suspense, lazy, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation as useRouterLocation,
  useNavigationType,
} from 'react-router-dom'
import { createQueryClient } from './lib/queryClient.js'
import { pageCommitted } from './hooks/useNavigate.js'
import { getToken, subscribeToToken } from './lib/authToken.js'
import { forgetLocations } from './lib/rememberedLocations.js'
import { forgetCards } from './lib/rememberedCards.js'
import { useAuthToken } from './hooks/useAuth.js'
import { AddLocation } from './routes/AddLocation.js'
import { LocationDetail } from './routes/LocationDetail.js'
import { EditLocation } from './routes/EditLocation.js'
import { usePreferences } from './hooks/usePreferences.js'
import { refetchOnReturn } from './lib/refresh.js'
import { LocationList } from './routes/LocationList.js'
import { Login } from './routes/Login.js'
import { Join } from './routes/Join.js'
import { MapFallback, Profile, ScreenFailed } from './routes/Sections.js'
import { Welcome } from './routes/Welcome.js'
import { shouldShowWelcome } from './lib/welcome.js'
import { TabBar } from './components/TabBar.js'
import { LiveStatus } from './components/LiveStatus.js'
import { ScreenArrival } from './components/ScreenArrival.js'
import { LoadingMark } from './components/States.js'
import { arrivalScrollY, barGivesWay, sectionFor } from './lib/bottomNav.js'
import { SpeedInsights } from '@vercel/speed-insights/react'
import { insightsRoute, redactInsightsEvent } from './lib/speedInsights.js'
import { useScreenUsage } from './lib/usage.js'
import { getDeviceToken, setDeviceToken } from './lib/deviceToken.js'
import { apiPost } from './lib/api.js'
import type { DeviceTokenResponse } from '@weatherteam6/types'

const queryClient = createQueryClient()

/**
 * MapLibre is most of a megabyte, so the map is its own chunk, kept out of the
 * list's way: `SignedIn` fetches it once the app has settled, so the tab opens
 * on code already parsed. A chunk that will not load (offline, or a page from
 * before a deploy asking for a file the new build no longer has) says so with a
 * reload rather than taking the app down.
 */
const loadMapScreen = () => import('./routes/MapScreen.js')
/** Long enough for a cold open's list and scores to go first. */
const WARM_MAP_AFTER_MS = 3_000
const MapScreen = lazy(() =>
  loadMapScreen().then(
    (m) => ({ default: m.MapScreen }),
    () => ({ default: () => <MapFallback failed /> }),
  ),
)

/**
 * Trips and Feedback are their own chunks too (Dec 13 review, finding 5): the
 * list is what a cold open draws, and these are a tap away. The same failure
 * rule as the map: a chunk that will not load is a reload line, never a crash.
 * The service worker precaches every chunk, so on an installed app the wait
 * is a frame; `SignedIn` also warms them after the list has settled.
 */
const loadTrips = () => import('./routes/Trips.js')
const loadTripScreen = () => import('./routes/TripScreen.js')
const loadFeedback = () => import('./routes/Feedback.js')
const TripList = lazy(() => loadTrips().then((m) => ({ default: m.TripList }), () => ({ default: () => <ScreenFailed title="Trips" /> })))
const TripCreate = lazy(() => loadTrips().then((m) => ({ default: m.TripCreate }), () => ({ default: () => <ScreenFailed title="Trips" /> })))
const TripEdit = lazy(() => loadTrips().then((m) => ({ default: m.TripEdit }), () => ({ default: () => <ScreenFailed title="Trips" /> })))
const TripScreen = lazy(() => loadTripScreen().then((m) => ({ default: m.TripScreen }), () => ({ default: () => <ScreenFailed title="Trip" /> })))
const Feedback = lazy(() => loadFeedback().then((m) => ({ default: m.Feedback }), () => ({ default: () => <ScreenFailed title="Feedback" /> })))

/**
 * Cached responses outlive the session that fetched them. Two partners sharing
 * a household tablet: the second one signs in and sees the first one's crags on
 * the list for as long as the cache lives — with their own valid token, so
 * nothing 401s and nothing refetches.
 *
 * Subscribed here at module scope rather than in an effect inside `RequireAuth`.
 * The component that notices the token is gone is also the component being
 * unmounted by the redirect, and whether its cleanup wins that race is a
 * question about React's effect ordering rather than about this app. The store
 * outlives every screen, so this cannot be missed.
 */
subscribeToToken(() => {
  if (getToken() !== null) return
  queryClient.clear()
  forgetLocations()
  forgetCards()
})

/**
 * Client-side routes only — list, detail, add, login and feedback, the
 * guidebook's walls and routes (inside a crag's Crag tab), and the bottom bar's other three sections
 * — and no server routes: Vercel rewrites every path to `index.html`
 * (miniapp-design-v1.md §2, plus `/login` from Phase 2 of
 * the leave-Telegram migration (PR #169), and `/feedback`). An unrecognised path lands on the list
 * silently; the app never renders an error for a bad URL.
 */
export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ScrollMemory />
        <ScreenArrival />
        {import.meta.env.PROD && <Insights />}
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/join" element={<Join />} />
          <Route
            element={
              <RequireAuth>
                <SignedIn />
              </RequireAuth>
            }
          >
            <Route path="/" element={<LocationList />} />
            <Route path="/location/:id" element={<LocationDetail />} />
            <Route path="/location/:id/edit" element={<EditLocation />} />
            <Route path="/location/:id/wall/:wallId" element={<LocationDetail />} />
            <Route path="/add" element={<AddLocation />} />
            <Route path="/feedback" element={<Feedback />} />
            <Route
              path="/map"
              element={
                <Suspense fallback={<MapFallback failed={false} />}>
                  <MapScreen />
                </Suspense>
              }
            />
            <Route path="/trips" element={<TripList />} />
            <Route path="/trips/new" element={<TripCreate />} />
            <Route path="/trips/:tripId" element={<TripScreen />} />
            <Route path="/trips/:tripId/edit" element={<TripEdit />} />
            <Route path="/trips/:tripId/crag/:locationId" element={<TripScreen />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/welcome" element={<Welcome />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  )
}

/**
 * The gate. It is a client-side convenience, not a security boundary — every
 * `/api/v1` route requires the token server-side, and rendering a screen
 * without one would produce error states rather than data. What it buys is that
 * a signed-out user sees a login screen instead of three failed cards.
 *
 * **It redirects on the token, not on a 401 it observed.** `api.ts` clears the
 * token when the API rejects it, and that clear is what reaches here — so a
 * session expiring mid-screen lands on `/login` from wherever the user was,
 * with no per-screen handling.
 *
 * `replace` rather than a push: a signed-out user pressing back must not return
 * to a screen that cannot load.
 */
function RequireAuth({ children }: { children: ReactNode }) {
  const token = useAuthToken()
  if (token === null) return <Navigate to="/login" replace />
  return <>{children}</>
}

/**
 * Every signed-in screen, with the bottom bar under it wherever `sectionFor`
 * places the path in a section. One bar for the whole app, so the pill slides
 * between tabs instead of being redrawn by each screen, and so it can slide
 * away under a crag's dock and back again rather than vanish.
 */
function SignedIn() {
  const { pathname, key } = useRouterLocation()
  // The next screen is in the DOM: a page transition waiting on it may take its snapshot.
  useLayoutEffect(() => pageCommitted(), [key])
  // Asked for once here, so a crag opened later finds its opening tab cached.
  const prefs = usePreferences()
  useScreenUsage(pathname)
  const queryClient = useQueryClient()
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refetchOnReturn(queryClient, Date.now())
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [queryClient])
  useEffect(() => {
    // A device signed in before device tokens existed asks for one once, so its
    // next sign-in is counted apart from strangers guessing at the username
    // (lib/deviceToken.ts). A failure costs nothing: the next load asks again.
    if (getDeviceToken() !== null) return
    void apiPost<DeviceTokenResponse>('/device-token', {})
      .then((r) => setDeviceToken(r.device))
      .catch(() => undefined)
  }, [])
  useEffect(() => {
    // A failure here costs nothing: the tab's own load tries again and says so.
    const timer = window.setTimeout(() => {
      for (const load of [loadMapScreen, loadTrips, loadTripScreen, loadFeedback]) void load().catch(() => undefined)
    }, WARM_MAP_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [])
  const section = sectionFor(pathname)
  // The welcome screen (#543) until it is saved or skipped. Decided only once
  // the settings are in: an unread or older answer shows the app as it is.
  if (pathname !== '/welcome' && shouldShowWelcome(prefs.data)) return <Navigate to="/welcome" replace />
  return (
    <>
      <LiveStatus />
      {/* Nothing to see while a screen's chunk loads, never a placeholder that reads as content. */}
      <Suspense fallback={<LoadingMark />}>
        <Outlet />
      </Suspense>
      {section === null ? null : <TabBar active={section} away={barGivesWay(pathname)} />}
    </>
  )
}

/**
 * Vercel Speed Insights: load and tap timings from real phones, by screen.
 * Production builds only: in development the package loads its script from
 * Vercel's CDN, which `check:ui` would count as traffic the app never makes.
 * Every report is named by the route pattern, with no query, hash or id
 * (`lib/speedInsights.ts`): `/join#<code>` carries a live invite code.
 */
function Insights() {
  const { pathname } = useRouterLocation()
  return <SpeedInsights route={insightsRoute(pathname)} beforeSend={redactInsightsEvent} />
}

/**
 * The app is one document, so every screen shares `window`'s scroll, and
 * `arrivalScrollY` decides where each one opens. Keyed on the path only: a tab
 * change inside `/location/:id` keeps its place.
 *
 * Positions are recorded as the reader scrolls, not when they leave: by the
 * time a path change is seen the next screen is already in the DOM and the old
 * position has been clamped to its height. A layout effect, so the path being
 * recorded under changes before the browser can report the clamp as a scroll.
 */
function ScrollMemory() {
  const { pathname } = useRouterLocation()
  const navigation = useNavigationType()
  const saved = useRef(new Map<string, number>())
  const current = useRef(pathname)

  useEffect(() => {
    const record = () => saved.current.set(current.current, window.scrollY)
    window.addEventListener('scroll', record, { passive: true })
    return () => window.removeEventListener('scroll', record)
  }, [])

  useLayoutEffect(() => {
    current.current = pathname
    window.scrollTo(0, arrivalScrollY(pathname, navigation, saved.current.get(pathname)))
  }, [pathname, navigation])
  return null
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation as useRouterLocation } from 'react-router-dom'
import { useNavigate } from '../hooks/useNavigate.js'
import { colorsV2, spacing } from '@weatherteam6/design/tokens'
import { MAX_LOCATIONS_PER_USER, matchKnownCrag, placeSubtitle, type GeocodeResult, type RockType } from '@weatherteam6/types'
import type { RockLock } from '../components/SaveBar.js'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton, brandButton, sectionV2, fieldV2, quietButton, row, stack } from '../theme/styles.js'
import { ChevronRightIcon, LocateIcon } from '../components/Icons.js'
import { backTarget } from '../lib/backTarget.js'
import { fromFix, fromGeocode, fromMapPoint, mapPointFromSearch, type Candidate } from '../lib/addCandidate.js'
import { useCurrentPosition, type Fix, type PositionReading } from '../hooks/useCurrentPosition.js'
import { useDebouncedValue, useGeocode, useReverseGeocode } from '../hooks/useGeocode.js'
import { ApiError } from '../lib/api.js'
import { useCreateLocation } from '../hooks/useLocations.js'
import { Screen } from '../components/Screen.js'
import { InlineError, SkeletonCards } from '../components/States.js'
import { SaveBar, type SaveDraft } from '../components/SaveBar.js'
import { BrowseLevel, BrowseStates, type BrowseAt } from '../components/BrowseAreas.js'
import { forTripFromState, withCrag } from '../lib/tripDraft.js'

/**
 * `/add` — find a place, then save it (§12.1). This works like saving a location
 * in any ordinary weather app; climbing is a property of a saved location, not a
 * precondition for saving one.
 *
 * **There is no weather preview** (owner decision 2026-09-30): picking a place
 * goes straight to the save form, and Save opens the saved location's own
 * screen. The preview was the detail screen in an unsaved mode that could show
 * no readings, so it read as broken.
 *
 * **The save form is a step inside this route, not a sibling of it.** It is held
 * in component state rather than a second URL so that backing out of it returns
 * to the search with the query and results intact (§2).
 *
 * **`/add?lat=…&lon=…` is the Map tab's long-press**: the point is named as a
 * GPS fix is and the form opens on it, and back from that form returns to the
 * map. Coordinates that do not parse are ignored and the search opens as usual.
 *
 * **Opened from a trip form's "Add a crag"** (router state `forTrip`), the
 * climbing toggle starts on, and both back from the search and Save return to
 * that form with its draft — Save with the new crag ticked.
 */

/** The rock a save will be locked to: a known crag's box first, then the picked area's. */
function rockLockFor(place: Candidate): RockLock | null {
  const crag = matchKnownCrag(place.lat, place.lon)
  if (crag !== null) return crag
  return place.climbingArea?.rock ?? null
}

/** A full account needs saying: retrying cannot help, and deleting a place does. */
export function saveError(error: unknown): string {
  return error instanceof ApiError && error.status === 409
    ? `You have ${MAX_LOCATIONS_PER_USER} saved places, the most an account can hold. Delete one to add another.`
    : "Couldn't save this location."
}

export function AddLocation() {
  const navigate = useNavigate()
  const routerState: unknown = useRouterLocation().state
  const [forTrip] = useState(() => forTripFromState(routerState))

  const [query, setQuery] = useState('')
  const [coordsMode, setCoordsMode] = useState(false)
  const [candidate, setCandidate] = useState<Candidate | null>(null)
  // The browse levels opened, outermost first; empty is the search screen. State
  // rather than URLs for the reason the save form is: back keeps what was typed.
  const [trail, setTrail] = useState<BrowseAt[]>([])
  const at = trail.at(-1) ?? null
  const [draft, setDraft] = useState<SaveDraft>({ name: '', isClimbing: false, rockType: 'unknown' })

  const debouncedQuery = useDebouncedValue(query)
  const geocode = useGeocode(coordsMode ? '' : debouncedQuery)
  const create = useCreateLocation()
  // Shown before saving so the picker never offers a choice the API overrules:
  // the server runs the same `matchKnownCrag` and trusts only its own answer.
  // An OpenBeta area's own lock (`AREA_ROCK`, via the API) when no known crag's box matches.
  const knownCrag = useMemo<RockLock | null>(
    () => (candidate === null ? null : rockLockFor(candidate)),
    [candidate],
  )

  // True while the open form is the map's point, so back returns to the map.
  const [fromMap, setFromMap] = useState(false)
  const choose = useCallback((next: Candidate, picked: 'here' | 'map' = 'here') => {
    setCandidate(next)
    setFromMap(picked === 'map')
    // An OpenBeta area is a climbing area by definition; a town is not.
    setDraft({ name: next.name, isClimbing: forTrip !== null || next.climbingArea !== undefined, rockType: 'unknown' })
  }, [forTrip])

  // A fix is named before the form opens. A failed lookup still opens it, with
  // the fallback name and no elevation — the fix itself is good.
  const { reading, locate, cancel: cancelLocating } = useCurrentPosition()
  const reverse = useReverseGeocode()
  const nameFix = useCallback(
    (fix: Fix) =>
      reverse.mutate(fix, {
        onSuccess: (place) => choose(fromFix(fix, place)),
        onError: () => choose(fromFix(fix, null)),
      }),
    [reverse, choose],
  )

  // Opened from a long-press on the map: the point is named exactly as a fix
  // is, once, and the form opens on it.
  const { search } = useRouterLocation()
  const [mapPoint] = useState(() => mapPointFromSearch(new URLSearchParams(search)))
  const namedMapPoint = useRef(false)
  useEffect(() => {
    if (mapPoint === null || namedMapPoint.current) return
    namedMapPoint.current = true
    reverse.mutate(mapPoint, {
      onSuccess: (place) => choose(fromMapPoint(mapPoint, place), 'map'),
      onError: () => choose(fromMapPoint(mapPoint, null), 'map'),
    })
  }, [mapPoint, reverse, choose])
  const locateHere = useCallback(() => locate(nameFix), [locate, nameFix])
  const cancelHere = useCallback(() => {
    cancelLocating()
    reverse.reset()
  }, [cancelLocating, reverse])

  // Naming a place any other way drops a fix still being read or named: its
  // late answer would replace the place just picked, and Save would store the
  // wrong coordinates under it.
  const pick = useCallback(
    (next: Candidate) => {
      cancelHere()
      choose(next)
    },
    [cancelHere, choose],
  )

  // Back from the save form returns here with the search intact; back from the
  // search goes to the list (§2). `backTarget` owns that distinction.
  const onBack = useCallback(() => {
    const action = backTarget({
      route: 'add',
      confirming: candidate !== null,
      browsing: at !== null,
      fromMap,
      forTrip: forTrip?.returnTo ?? null,
    })
    switch (action.kind) {
      case 'closeSaveForm':
        setCandidate(null)
        create.reset()
        reverse.reset()
        return
      case 'browseUp':
        setTrail(trail.slice(0, -1))
        return
      case 'navigate':
        // The form's entry, holding its draft, is the one behind this: step
        // back to it, as the phone's back does, rather than pushing a copy.
        if (forTrip !== null && action.to === forTrip.returnTo) {
          void navigate(-1)
          return
        }
        void navigate(action.to)
        return
    }
  }, [candidate, at, fromMap, forTrip, trail, create, reverse, navigate])

  const onSave = useCallback(() => {
    if (candidate === null) return
    const rockType: RockType | null = draft.isClimbing ? (knownCrag?.rock_type ?? draft.rockType) : null
    create.mutate(
      {
        name: draft.name.trim(),
        lat: candidate.lat,
        lon: candidate.lon,
        // applyLapseRate returns early when this is null, and dropping a known
        // one shifts every reading by the full lapse-rate correction (§12.3).
        elevation_m: candidate.elevationM,
        timezone: candidate.timezone,
        is_climbing_location: draft.isClimbing,
        rock_type: rockType,
      },
      {
        // Replace rather than push, so back from the new location lands on the
        // list and not on the form for a place already saved (§2). From a trip,
        // the trip form, with the new crag ticked.
        onSuccess: (created) =>
          void (forTrip === null
            ? navigate(`/location/${created.id}`, { replace: true })
            : navigate(forTrip.returnTo, { replace: true, state: { tripDraft: withCrag(forTrip.draft, created.id) } })),
      },
    )
  }, [candidate, draft, knownCrag, forTrip, create, navigate])

  if (candidate !== null) {
    return (
      <Screen title={candidate.name} onBack={onBack} feedback>
        {candidate.detail === null ? null : <p style={{ ...typeV2.rowSmall, color: colorsV2.txtMuted, paddingInline: `${spacing.textInset}px` }}>{candidate.detail}</p>}
        <SaveBar
          draft={draft}
          knownCrag={knownCrag}
          onChange={setDraft}
          onSave={onSave}
          saving={create.isPending}
          error={create.isError ? saveError(create.error) : null}
        />
      </Screen>
    )
  }

  if (at !== null) {
    return (
      <Screen title="Add a location" onBack={onBack} feedback>
        <div style={{ marginTop: `${spacing.sectionTop}px` }}>
          <BrowseLevel
            // A fresh level per area, so one never shows the last one's rows while loading.
            key={`${at.state}/${at.areaId ?? ''}`}
            at={at}
            onOpen={(child) => setTrail([...trail, { state: at.state, areaId: child.area_id }])}
            onJump={setTrail}
            onPick={(entry) => pick(fromGeocode(entry.place))}
          />
        </div>
      </Screen>
    )
  }

  return (
    <Screen title="Add a location" onBack={onBack} feedback>
      <div style={{ ...stack(spacing.listGap), marginTop: `${spacing.sectionTop}px` }}>
        <CurrentLocation reading={reading} naming={reverse.isPending} onLocate={locateHere} onCancel={cancelHere} />

        {coordsMode ? (
          <CoordinateEntry onChoose={pick} />
        ) : (
          <>
            <input
              value={query}
              onChange={(e) => {
                cancelHere()
                setQuery(e.target.value)
              }}
              placeholder="Search for a place"
              style={fieldV2}
              aria-label="Search for a place"
            />
            <SearchResults
              pending={geocode.isFetching}
              error={geocode.isLoadingError}
              results={geocode.data}
              queried={debouncedQuery.trim() !== ''}
              onRetry={() => void geocode.refetch()}
              onChoose={pick}
            />
          </>
        )}

        <button
          type="button"
          style={{ ...bareButton, ...typeV2.dayPick, color: colorsV2.brandInk, width: 'auto', alignSelf: 'flex-start', minHeight: '44px', paddingInline: `${spacing.textInset}px` }}
          onClick={() => {
            cancelHere()
            setCoordsMode(!coordsMode)
          }}
        >
          {coordsMode ? 'Search by name instead' : 'Enter coordinates instead'}
        </button>

        {/* Out of the way once a search is typed: the results are the answer then. */}
        {coordsMode || query.trim() !== '' ? null : <BrowseStates onOpen={(next) => { cancelHere(); setTrail([next]) }} />}
      </div>
    </Screen>
  )
}

/**
 * Where the phone is, with no typing. The permission prompt follows the tap,
 * never the screen opening; once there is a fix, `naming` covers the lookup of
 * what the place is called.
 */
function CurrentLocation({
  reading,
  naming,
  onLocate,
  onCancel,
}: {
  reading: PositionReading
  naming: boolean
  onLocate: () => void
  onCancel: () => void
}) {
  if (naming) return <Working line="Finding the place…" onCancel={onCancel} />
  switch (reading.kind) {
    case 'idle':
    case 'fix':
      return (
        <button
          type="button"
          style={{ ...bareButton, ...sectionV2, ...row(spacing.listGapLg), padding: `${spacing.sectionGap}px 2px`, minHeight: '44px' }}
          onClick={onLocate}
        >
          <LocateIcon color={colorsV2.brandInk} />
          <span style={{ ...typeV2.guideRowName, color: colorsV2.txt1 }}>Use my current location</span>
        </button>
      )
    case 'locating':
      return <Working line="Reading location…" onCancel={onCancel} />
    case 'failed':
      return (
        <div style={{ ...sectionV2, ...stack(spacing.listGapLg) }}>
          <span role="status" style={{ ...typeV2.body, fontSize: '15px', color: colorsV2.txt1 }}>
            {reading.message}
          </span>
          <div style={row(spacing.listGap)}>
            <button type="button" style={quietButton} onClick={onLocate}>
              Try again
            </button>
            <button type="button" style={quietButton} onClick={onCancel}>
              Cancel
            </button>
          </div>
        </div>
      )
  }
}

function Working({ line, onCancel }: { line: string; onCancel: () => void }) {
  return (
    <div style={{ ...sectionV2, ...row(spacing.listGap), justifyContent: 'space-between' }}>
      <span role="status" style={{ ...typeV2.body, fontSize: '15px', color: colorsV2.txt1 }}>
        {line}
      </span>
      <button type="button" style={quietButton} onClick={onCancel}>
        Cancel
      </button>
    </div>
  )
}

function SearchResults({
  pending,
  error,
  results,
  queried,
  onRetry,
  onChoose,
}: {
  pending: boolean
  error: boolean
  results: GeocodeResult[] | undefined
  queried: boolean
  onRetry: () => void
  onChoose: (candidate: Candidate) => void
}) {
  if (!queried) return null
  if (error) return <InlineError message="Couldn't search right now." onRetry={onRetry} />
  if (pending) return <SkeletonCards count={3} height={56} />
  if (results === undefined) return null
  if (results.length === 0) return <p style={typeV2.body}>No places match that name.</p>

  return (
    <div style={{ ...sectionV2, paddingBlock: `${spacing.tight}px` }}>
      {results.map((result, i) => (
        <button
          key={result.id}
          type="button"
          style={{
            ...bareButton,
            ...row(spacing.listGapLg),
            paddingBlock: `${spacing.cellPad}px`,
            borderTop: i === 0 ? 'none' : `1px solid ${colorsV2.line}`,
          }}
          onClick={() => onChoose(fromGeocode(result))}
        >
          <span style={{ ...stack(spacing.micro), flex: '1 1 auto', minWidth: 0 }}>
            <span style={{ ...typeV2.guideRowName, color: colorsV2.txt1 }}>{result.name}</span>
            {/* Not decoration: `Red Rock Canyon` returns three near-identically
                named parks in three states, and picking the wrong one silently
                gives a real forecast for the wrong place (§12.2). */}
            <span style={{ ...typeV2.rowSmall, color: colorsV2.txtMuted }}>{placeSubtitle(result)}</span>
          </span>
          <ChevronRightIcon color={colorsV2.txtMuted} />
        </button>
      ))}
    </div>
  )
}

/**
 * The hand-entered path. It exists because a crag frequently has no searchable
 * place name. There is no elevation here, so the lapse-rate correction is
 * skipped (§12.3 change 5).
 */
function CoordinateEntry({ onChoose }: { onChoose: (candidate: Candidate) => void }) {
  const [name, setName] = useState('')
  const [lat, setLat] = useState('')
  const [lon, setLon] = useState('')

  const problem = useMemo(() => {
    if (name.trim() === '') return 'Give the place a name.'
    const latN = Number(lat)
    const lonN = Number(lon)
    if (lat.trim() === '' || !Number.isFinite(latN) || latN < -90 || latN > 90) {
      return 'Latitude must be between -90 and 90.'
    }
    if (lon.trim() === '' || !Number.isFinite(lonN) || lonN < -180 || lonN > 180) {
      return 'Longitude must be between -180 and 180.'
    }
    return null
  }, [name, lat, lon])

  return (
    <div style={{ ...sectionV2, ...stack(spacing.listGapLg) }}>
      {[
        { label: 'Name', value: name, set: setName, mode: 'text' as const },
        { label: 'Latitude', value: lat, set: setLat, mode: 'decimal' as const },
        { label: 'Longitude', value: lon, set: setLon, mode: 'decimal' as const },
      ].map((field) => (
        <label key={field.label} style={stack(spacing.tight)}>
          <span style={typeV2.statLabel}>{field.label}</span>
          <input
            value={field.value}
            inputMode={field.mode === 'decimal' ? 'decimal' : 'text'}
            onChange={(e) => field.set(e.target.value)}
            style={fieldV2}
            aria-label={field.label}
          />
        </label>
      ))}

      <button
        type="button"
        style={{ ...brandButton, width: '100%', opacity: problem === null ? 1 : 0.5 }}
        disabled={problem !== null}
        onClick={() =>
          onChoose({
            name: name.trim(),
            lat: Number(lat),
            lon: Number(lon),
            elevationM: null,
            timezone: null,
            detail: null,
          })
        }
      >
        Next
      </button>

      {problem === null ? null : <span style={typeV2.note}>{problem}</span>}
    </div>
  )
}

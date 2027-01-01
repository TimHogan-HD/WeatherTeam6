/**
 * Turns one reading of the project's parts into the rows the uptime board shows
 * (`uptime:snapshot` takes the full reading, `liveReading.ts` the one behind
 * `GET /health/uptime`). Pure, so the states can be tested.
 *
 * - `stale` and `down` are the two states that ask for a look.
 * - `quiet` is a gap that is expected: no trip coming up, so nothing to record.
 * - **`unknown` is what a failed read of ours is**, never `ok` and never `down`:
 *   the checker being refused says nothing about the service.
 * - `value` is the figure a row leads with, `facts` what it shows when opened,
 *   `feeds` what stops working without it, and `brief` the figure the phone widget shows.
 * - **Only what the app needs, and only what can be read** (owner, 2026-12-31). The thermometer
 *   (its log, job and key) and the weekly mutation run are left out: nothing live depends on
 *   them, and a failed mutation run opens its own issue. Neon's compute hours need an API key and
 *   Vercel's CPU hours have no API on the free plan, so neither gets a row that says "not read".
 */

import { DETERMINISTIC_MODELS, GLOBAL_DETERMINISTIC_MODELS } from '../weather/openMeteo.js'

export type UptimeState = 'ok' | 'stale' | 'down' | 'quiet' | 'unknown'

/** One line of an opened row: text, or an ISO time the page writes in the reader's own zone. */
export type Fact = { k: string; v: string } | { k: string; t: string }

export type UptimeItem = {
  id: string
  group: string
  name: string
  state: UptimeState
  detail: string
  feeds: string
  /** The leading figure. Absent when `last` leads, as an age. */
  value?: string
  /** A few words for the widget: "6 of 6 models". */
  brief?: string
  facts: Fact[]
  /** Oldest first, with what it measures. */
  series?: { label: string; values: number[] }
  /** ISO time of the last good data or last run. */
  last?: string
  /** Hours `last` may age before the item is stale. */
  maxH?: number
  ms?: number
  /** Percent of a plan limit used. */
  pct?: number
  url?: string
}

/** One request to an outside service; `code` null when nothing answered. */
export type Probe = { code: number | null; ms: number | null; body: unknown }

export type JobRun = { status: number; httpStatus: number; duration: number; date: number }

export type JobReading = {
  title: string
  enabled: boolean
  /** cron-job.org's own code: 1 is success, 0 is not run yet. */
  lastStatus: number
  lastDuration: number
  /** Epoch seconds; 0 or null when there is none. */
  lastExecution: number | null
  nextExecution: number | null
  /** Newest first. Null when it could not be read. */
  history: readonly JobRun[] | null
  /** The `data` of the last run's own reply; null when it was not saved or not readable. */
  reply: Readonly<Record<string, unknown>> | null
  /** Epoch seconds the API's certificate runs out, as cron-job.org saw it. */
  certExpiry: number | null
}

export type CiRun = {
  name: string
  status: string
  conclusion: string | null
  created_at: string
  updated_at: string
  head_sha: string
  html_url: string
}

/** When one model at one place was last known to be the newest run. */
export type StoredRun = { point: string; model: string; kind: string; current: Date }

export type DataReading = {
  /** The point key of every saved place old enough to have been collected. */
  points: readonly string[]
  runs: readonly StoredRun[]
  /** `neverChecked` leaves out a place saved within the last hour. */
  alerts: { oldest: Date | null; crags: number; neverChecked: number; active: number }
  radar: { newest: Date | null; cells: number; hoursLastDay: number }
  trips: { newest: Date | null; due: number; rows: number; nextStart: string | null }
  /** A stored forecast has outlived its keep by hours, so `prune-runs` is not deleting. */
  pruneLate: boolean
  bytes: number
  tables: readonly { name: string; bytes: number; rows: number }[]
}

export type UptimeReading = {
  at: Date
  probes: Readonly<Record<string, Probe>>
  /** Null when the database did not answer. */
  data: DataReading | null
  /** Null when cron-job.org did not answer. */
  jobs: readonly JobReading[] | null
  /**
   * Set where cron-job.org cannot be asked (the API holds no key for it): each job is then judged
   * by what it left in the database, and the certificate by this expiry. Null when unread.
   */
  withoutScheduler?: { certExpiry: Date | null }
  /** Runs on `main`, newest first. Null when GitHub did not answer. */
  ciRuns: readonly CiRun[] | null
}

/** Every job the app depends on (not `collect-sensors`). One missing from cron-job.org is a job nobody runs. */
export const JOBS = [
  { title: 'check-alerts', feeds: 'The warnings beside every score. Every 30 minutes' },
  { title: 'collect-runs', feeds: 'Every score and forecast. Every 30 minutes' },
  { title: 'collect-radar', feeds: 'The measured rain the drying clock trusts over the models. Hourly' },
  { title: 'prune-runs', feeds: 'Keeps the database under its storage limit. Hourly' },
  { title: 'record-trips', feeds: 'How trip forecasts change over time. Every six hours' },
] as const

/** How long past its due time a job may be before it counts as missed. */
const LATE_MS = 30 * 60_000
/** Neon's free plan (`apps/api/README.md` § Neon). */
const STORAGE_LIMIT_MB = 1024
const STORAGE_WARN_PCT = 80
const CERT_WARN_DAYS = 14
const HOUR_MS = 3_600_000
const MB = 1_048_576

export const SERVICES: readonly { id: string; name: string; feeds: string }[] = [
  { id: 'ensemble', name: 'Open-Meteo ensemble', feeds: 'Rain chances and the longer outlook' },
  { id: 'geocoding', name: 'Open-Meteo place search', feeds: 'Finding a place by name when you add one' },
  { id: 'nws', name: 'National Weather Service', feeds: 'Weather warnings' },
  { id: 'mrms', name: 'NOAA radar files', feeds: 'Hourly measured rain at each crag' },
  { id: 'iem', name: 'Iowa State radar', feeds: 'The radar loop and airport rain gauges' },
  { id: 'usgs', name: 'USGS rivers', feeds: 'River gauges on crag screens' },
  { id: 'wisconet', name: 'Wisconet', feeds: 'Wisconsin soil and weather stations' },
  { id: 'uscrn', name: 'NOAA climate stations', feeds: 'Soil readings' },
  { id: 'nominatim', name: 'OpenStreetMap place names', feeds: 'Naming a dropped pin' },
  { id: 'tiles', name: 'Map tiles', feeds: 'The base map on the Map tab' },
  { id: 'terrain', name: 'Terrain tiles', feeds: 'Hill shading on the Map tab' },
]

/** A field of a body whose shape is the service's to change. */
function field(body: unknown, ...path: string[]): unknown {
  let value = body
  for (const key of path) value = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined
  return value
}

const isTime = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v))
const text = (k: string, v: string | number): Fact => ({ k, v: String(v) })
const time = (k: string, t: Date | string): Fact => ({ k, t: typeof t === 'string' ? new Date(t).toISOString() : t.toISOString() })
const grouped = (n: number): string => n.toLocaleString('en-US')
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`

/** `ensembleFailed` as "Ensemble failed". */
function words(key: string): string {
  const spaced = key.replace(/([A-Z])/g, (c) => ` ${c.toLowerCase()}`)
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

const TROUBLE = /failed|rateLimited|unavailable|pending|hoursRemaining/i

/** How many a reply's value counts: a number, a list's length, or an object's numbers added up. */
function counted(value: unknown): number | null {
  if (typeof value === 'number') return value
  if (Array.isArray(value)) return value.length
  if (typeof value !== 'object' || value === null) return null
  return Object.values(value).reduce<number>((sum, n) => sum + (typeof n === 'number' ? n : 0), 0)
}

/** What a job said it did, and the part of that which went wrong inside a run that succeeded. */
export function readReply(reply: Readonly<Record<string, unknown>>): { facts: Fact[]; trouble: string[] } {
  const facts: Fact[] = []
  const trouble: string[] = []
  for (const [key, value] of Object.entries(reply)) {
    if (typeof value === 'boolean') {
      facts.push(text(words(key), value ? 'yes' : 'no'))
      if (key === 'complete' && !value) trouble.push('still running when it answered')
      continue
    }
    const n = counted(value)
    if (n === null) continue
    const parts = !Array.isArray(value) && typeof value === 'object' && value !== null
      ? Object.entries(value).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${words(k).toLowerCase()} ${String(v)}`).join(', ')
      : grouped(n)
    facts.push(text(words(key), parts))
    if (n > 0 && TROUBLE.test(key)) trouble.push(`${n} ${words(key).toLowerCase()}`)
  }
  return { facts, trouble }
}

function probeItem(at: Date, group: string, id: string, name: string, feeds: string, probe: Probe | undefined): UptimeItem {
  const code = probe?.code ?? null
  const ms = probe?.ms ?? null
  const base = { id, group, name, feeds, ...(ms === null ? {} : { ms, value: `${ms} ms` }) }
  const facts: Fact[] = code === null ? [] : [text('Answer', `HTTP ${code}`)]
  if (ms !== null) facts.push(text('Time to answer', `${ms} ms, from a cloud machine`))
  if (code === null) return { ...base, facts, state: 'unknown', detail: 'The checker got no answer' }
  // 403 and 429 are about who is asking: the checker shares its outgoing address.
  if (code === 403 || code === 429) {
    return { ...base, facts, state: 'unknown', detail: `Answered ${code} to the checker, which may be its own limit or block` }
  }
  if (code >= 400) return { ...base, facts, state: 'down', detail: `Answered with error ${code}` }

  const body = probe?.body
  if (id === 'iem') {
    const frame = field(body, 'meta', 'valid')
    const radars = field(body, 'meta', 'radar_quorum')
    if (typeof radars === 'string') facts.push(text('Radars reporting', radars.replace('/', ' of ')))
    if (!isTime(frame)) return { ...base, facts, state: 'unknown', detail: 'Answered, but its newest frame time could not be read' }
    facts.push(time('Newest frame', frame))
    const minutes = Math.round((at.getTime() - Date.parse(frame)) / 60_000)
    return { ...base, facts, state: minutes > 60 ? 'stale' : 'ok', detail: `Newest radar frame was ${minutes} min old` }
  }
  if (id === 'nws') {
    const total = field(body, 'total')
    if (typeof total === 'number') return { ...base, facts, state: 'ok', detail: `${grouped(total)} warnings active across the US` }
  }
  if (id === 'nominatim') {
    const updated = field(body, 'data_updated')
    if (isTime(updated)) facts.push(time('Map data updated', updated))
  }
  return { ...base, facts, state: 'ok', detail: 'Answered normally' }
}

export function buildItems({ at, probes, data, jobs, withoutScheduler, ciRuns }: UptimeReading): UptimeItem[] {
  const now = at.getTime()
  const old = (d: Date, maxH: number): boolean => now - d.getTime() > maxH * HOUR_MS
  const COLLECTED = 'Collected data'
  const noDatabase = { state: 'unknown' as const, detail: 'The database did not answer', facts: [] }

  /** Judged on the **oldest** place, so one crag left behind is not hidden by the rest. */
  const stored = (id: string, name: string, kind: string, feeds: string): UptimeItem => {
    const maxH = 3
    const base = { id, group: COLLECTED, name, feeds, maxH }
    if (data === null) return { ...base, ...noDatabase }
    const wanted = new Set(data.points)
    const runs = data.runs.filter((r) => r.kind === kind && wanted.has(r.point))
    // Pruning deletes a lost model's last run after two days, so an absent global model is an
    // outage, not a gap. HRRR and NBM stop at the US border, so they may be absent at some places
    // (`missingModels`), but absent at every one is an outage too: the saved places are in the US.
    const needed: readonly string[] = kind === 'deterministic' ? GLOBAL_DETERMINISTIC_MODELS : ['ensemble']
    const lacking = (model: string): string[] => [...wanted].filter((p) => !runs.some((r) => r.point === p && r.model === model))
    const absent = new Set(needed.flatMap(lacking))
    const seen: readonly string[] = kind === 'deterministic' ? DETERMINISTIC_MODELS : needed
    const behind = seen.filter((m) => lacking(m).length >= (needed.includes(m) ? 1 : wanted.size) || runs.some((r) => r.model === m && old(r.current, maxH)))
    const oldest = runs.reduce<Date | null>((min, r) => (min === null || r.current < min ? r.current : min), null)
    const models = [...new Set(runs.map((r) => r.model))].sort()
    const facts: Fact[] = [text('Places collected', `${wanted.size - absent.size} of ${wanted.size}`)]
    for (const model of needed) {
      const n = lacking(model).length
      if (n > 0) facts.push(text(`${model} missing`, `${n} of ${wanted.size} places`))
    }
    for (const model of models) {
      const own = runs.filter((r) => r.model === model)
      const first = own.reduce((min, r) => (r.current < min ? r.current : min), at)
      facts.push(time(models.length > 1 ? `${model}, ${own.length} places, oldest check` : 'Oldest place checked', first))
    }
    // Said by model, not by place (owner, 2026-12-31): a current model is current everywhere.
    const count = (n: number): string => `${n} ${n === 1 ? 'model' : 'models'}`
    const many = kind === 'deterministic'
    const detail = wanted.size === 0 ? 'No saved places' : behind.length === 0 ? (many ? `All ${count(seen.length)} are current` : 'Current') : many ? `Behind: ${behind.join(', ')}` : 'Behind'
    return { ...base, facts, detail, ...(many && wanted.size > 0 ? { brief: `${seen.length - behind.length} of ${count(seen.length)}` } : {}), state: wanted.size === 0 ? 'quiet' : behind.length > 0 ? 'stale' : 'ok', ...(oldest === null ? {} : { last: oldest.toISOString() }) }
  }

  const aged = (id: string, name: string, feeds: string, maxH: number, last: Date | null, detail: string, facts: Fact[], quiet = false): UptimeItem => ({
    id,
    group: COLLECTED,
    name,
    feeds,
    maxH,
    facts,
    state: quiet ? 'quiet' : last !== null && !old(last, maxH) ? 'ok' : 'stale',
    detail: last === null && !quiet ? 'Nothing stored' : detail,
    ...(last === null ? { value: 'None' } : { last: last.toISOString() }),
  })

  const collected = (): UptimeItem[] => {
    const names: [string, string, string, number][] = [
      ['alerts', 'Weather warnings', 'The warnings beside every score', 2],
      ['radar', 'Radar rain', 'Measured rain, which the drying clock trusts over the models', 4],
      ['trips', 'Trip records', 'How each trip forecast has changed', 13],
    ]
    if (data === null) return names.map(([id, name, feeds, maxH]) => ({ id, group: COLLECTED, name, feeds, maxH, ...noDatabase }))
    const { alerts, radar, trips } = data
    const lines: Record<string, [Date | null, string, Fact[], boolean?]> = {
      alerts: [
        alerts.oldest,
        `${alerts.active} active across ${alerts.crags} saved places${alerts.neverChecked > 0 ? `, ${alerts.neverChecked} never checked` : ''}`,
        [text('Active warnings', alerts.active), text('Saved places', alerts.crags), text('Never checked', alerts.neverChecked)],
      ],
      radar: [
        radar.newest,
        `${radar.hoursLastDay} of the last 24 hours stored at ${radar.cells} radar cells`,
        [text('Radar cells', radar.cells), text('Hours stored, last 24', radar.hoursLastDay), text('Normal delay', 'About an hour behind')],
      ],
      trips: [
        trips.newest,
        trips.due === 0 ? 'No trip in the next week, so nothing is due' : `${trips.due} ${trips.due === 1 ? 'trip' : 'trips'} due a record`,
        [text('Records stored', grouped(trips.rows)), text('Next trip starts', trips.nextStart ?? 'None planned')],
        trips.due === 0,
      ],
    }
    return names.flatMap(([id, name, feeds, maxH]) => {
      const line = lines[id]
      if (line === undefined) return []
      const item = aged(id, name, feeds, maxH, line[0], line[1], line[2], line[3])
      if (id !== 'alerts') return [item]
      // Never checked is older than any age the oldest check can show.
      const state = alerts.neverChecked > 0 ? 'stale' : item.state
      // A count nobody has checked lately has no figure: "0 active" would read as no warnings.
      return [{ ...item, state, ...(state === 'ok' ? { brief: `${alerts.active} active` } : {}) }]
    })
  }

  const ci = (id: string, workflow: string, name: string, feeds: string, maxH?: number): UptimeItem => {
    const base = { id, group: 'App', name, feeds, facts: [], ...(maxH === undefined ? {} : { maxH }) }
    if (ciRuns === null) return { ...base, state: 'unknown', detail: 'GitHub did not answer' }
    const done = ciRuns.filter((r) => r.name === workflow && r.status === 'completed')
    const run = done[0]
    if (run === undefined) return { ...base, state: 'unknown', detail: 'No finished run found' }
    const passed = done.filter((r) => r.conclusion === 'success').length
    const good = done.find((r) => r.conclusion === 'success')
    const minutes = Math.round((Date.parse(run.updated_at) - Date.parse(run.created_at)) / 60_000)
    const facts: Fact[] = [text('Recent runs passed', `${passed} of ${done.length}`), text('Last run took', `${minutes} min`), text('Commit', run.head_sha.slice(0, 7))]
    if (run.conclusion !== 'success') facts.push(good === undefined ? text('Last pass', 'None in recent runs') : time('Last pass', good.created_at))
    const missed = maxH !== undefined && old(new Date(run.created_at), maxH)
    const common = { ...base, facts, last: run.created_at, url: run.html_url }
    if (run.conclusion !== 'success') return { ...common, state: 'down', detail: `Last run ended in ${run.conclusion ?? 'no result'}` }
    return { ...common, state: missed ? 'stale' : 'ok', detail: missed ? 'Has not run when due' : `${passed} of the last ${done.length} runs passed` }
  }

  /** What each job leaves behind, and how old that may be. A run that stored nothing is not seen. */
  const jobByData = ({ title, feeds }: (typeof JOBS)[number]): UptimeItem => {
    const base = { id: `job-${title}`, group: 'Scheduled jobs', name: title, feeds, facts: [] }
    if (data === null) return { ...base, ...noDatabase }
    const { alerts, radar, trips, pruneLate } = data
    // The place least recently collected, not the newest run: opening a crag in the app stores that
    // one place's runs too, and would hide a job that had stopped.
    const collected = data.points.map((point) => Math.max(0, ...data.runs.filter((r) => r.point === point).map((r) => r.current.getTime())))
    const leastRecent = Math.min(...collected)
    const left: Record<Exclude<(typeof JOBS)[number]['title'], 'prune-runs'>, { last: Date | null; maxH: number }> = {
      'check-alerts': { last: alerts.neverChecked > 0 ? null : alerts.oldest, maxH: 2 },
      'collect-runs': { last: leastRecent > 0 && Number.isFinite(leastRecent) ? new Date(leastRecent) : null, maxH: 2 },
      'collect-radar': { last: radar.newest, maxH: 4 },
      'record-trips': { last: trips.newest, maxH: 13 },
    }
    if (title === 'record-trips' && trips.due === 0) return { ...base, state: 'quiet', detail: 'No trip in the next week, so nothing is due' }
    if (title === 'prune-runs') return { ...base, state: pruneLate ? 'stale' : 'ok', detail: pruneLate ? 'Old forecasts are not being deleted' : 'No forecast is past its keep' }
    const { last, maxH } = left[title]
    if (last === null || old(last, maxH)) return { ...base, state: 'stale', detail: 'Nothing new stored when due' }
    return { ...base, state: 'ok', detail: 'Judged by what it stored', last: last.toISOString() }
  }

  const job = ({ title, feeds }: (typeof JOBS)[number]): UptimeItem => {
    const base = { id: `job-${title}`, group: 'Scheduled jobs', name: title, feeds, facts: [] }
    if (jobs === null) return { ...base, state: 'unknown', detail: 'cron-job.org did not answer' }
    const found = jobs.find((j) => j.title === title)
    if (found === undefined) return { ...base, state: 'down', detail: 'Not registered in cron-job.org' }
    const history = found.history ?? []
    const good = history.filter((h) => h.status === 1).length
    const failure = history.find((h) => h.status !== 1)
    const reply = found.reply === null ? null : readReply(found.reply)
    const facts: Fact[] = []
    if (found.nextExecution) facts.push(time('Next run', new Date(found.nextExecution * 1000)))
    if (history.length > 0) {
      const took = history.map((h) => h.duration).sort((a, b) => a - b)
      facts.push(text('Runs succeeded', `${good} of ${history.length}`), text('Usual time', seconds(took[Math.floor(took.length / 2)] ?? 0)), text('Slowest', seconds(took.at(-1) ?? 0)))
      if (failure !== undefined) facts.push(time(`Last failure${failure.httpStatus ? `, HTTP ${failure.httpStatus}` : ''}`, new Date(failure.date * 1000)))
    }
    facts.push(...(reply?.facts ?? [text('Last reply', 'Not saved by cron-job.org')]))
    const run = {
      ...base,
      facts,
      ms: found.lastDuration,
      ...(history.length > 0 ? { value: `${good}/${history.length} runs`, series: { label: 'Seconds per run', values: history.map((h) => Math.round(h.duration / 100) / 10).reverse() } } : {}),
      ...(found.lastExecution ? { last: new Date(found.lastExecution * 1000).toISOString() } : {}),
    }
    if (!found.enabled) return { ...run, state: 'down', detail: 'Switched off in cron-job.org' }
    if (found.lastStatus === 0) return { ...run, state: 'unknown', detail: 'Has not run yet' }
    if (found.lastStatus !== 1) return { ...run, state: 'down', detail: 'Last run failed' }
    if (found.nextExecution && now > found.nextExecution * 1000 + LATE_MS) return { ...run, state: 'stale', detail: 'Missed its next run' }
    const took = `Last run took ${seconds(found.lastDuration)}`
    return { ...run, state: 'ok', detail: reply !== null && reply.trouble.length > 0 ? `${took}, with ${reply.trouble.join(', ')}` : took }
  }

  /** A key is proven by the job that used it; a failed job leaves it unproven, not broken. */
  const key = (id: string, name: string, title: string, feeds: string): UptimeItem => {
    const base = { id, group: 'Keys', name, feeds, facts: [text('Expiry', 'No date to read; proven by use')] }
    if (withoutScheduler !== undefined) {
      const proof = JOBS.filter((j) => j.title === title).map(jobByData)[0]
      if (proof?.state !== 'ok' || proof.last === undefined) return { ...base, state: 'unknown', detail: `Unproven: no good ${title} run to go by` }
      return { ...base, state: 'ok', detail: `Accepted on the last ${title} run`, last: proof.last }
    }
    const used = jobs?.find((j) => j.title === title)
    if (used?.lastStatus !== 1 || !used.lastExecution) return { ...base, state: 'unknown', detail: `Unproven: no good ${title} run to go by` }
    return { ...base, state: 'ok', detail: `Accepted on the last ${title} run`, last: new Date(used.lastExecution * 1000).toISOString() }
  }

  const certificate = (): UptimeItem => {
    const base = { id: 'k-cert', group: 'Keys', name: 'API certificate', feeds: 'Every call to the API. Vercel renews it by itself', facts: [] }
    const expiry = withoutScheduler !== undefined ? (withoutScheduler.certExpiry?.getTime() ?? 0) : Math.max(0, ...(jobs ?? []).map((j) => j.certExpiry ?? 0)) * 1000
    if (expiry === 0) return { ...base, state: 'unknown', detail: 'No expiry date to read' }
    const days = Math.floor((expiry - now) / (24 * HOUR_MS))
    return { ...base, value: `${days} days left`, facts: [time('Expires', new Date(expiry))], state: days < CERT_WARN_DAYS ? 'stale' : 'ok', detail: days < CERT_WARN_DAYS ? 'Should have renewed by now' : withoutScheduler !== undefined ? 'Read by this check' : 'Seen by the last scheduled job' }
  }

  const api = probeItem(at, 'App', 'api', 'API', 'Every screen in the app', probes['api'])
  const commit = field(probes['api']?.body, 'data', 'commit')
  const head = ciRuns?.find((r) => r.name === 'CI')?.head_sha
  if (typeof commit === 'string') api.facts.push(text('Running commit', commit.slice(0, 7)))
  if (head !== undefined) api.facts.push(text('Last commit checked on main', head.slice(0, 7)))
  api.facts.push(text('Not covered', 'This address does not touch the database'))

  const mb = data === null ? null : data.bytes / MB
  const pct = mb === null ? null : Math.round((mb / STORAGE_LIMIT_MB) * 100)
  const limit = { group: 'Free plan limits' }
  return [
    stored('runs', 'Weather models', 'deterministic', 'Every score and hourly chart'),
    stored('ens', 'Ensemble forecast', 'ensemble', 'Rain chances and the longer outlook'),
    ...collected(),
    probeItem(at, 'App', 'web', 'Web app', 'What you and your partners open', probes['web']),
    api,
    // Our own read failing is the one signal there is, so it asks for a look.
    data === null
      ? { id: 'neon', group: 'App', name: 'Database', feeds: 'Everything', facts: [], state: 'down', detail: 'Did not answer a query' }
      : { id: 'neon', group: 'App', name: 'Database', feeds: 'Everything', state: 'ok', value: `${data.tables.length} tables`, detail: `About ${grouped(data.tables.reduce((n, t) => n + t.rows, 0))} rows`, facts: data.tables.slice(0, 6).map((t) => text(t.name, `${(t.bytes / MB).toFixed(1)} MB, about ${grouped(t.rows)} rows`)) },
    ci('ci', 'CI', 'Checks on main', 'Proof that what is live passed its tests'),
    ci('ui', 'UI check', 'Nightly screen check', 'Opens every screen and looks for errors', 48),
    ...JOBS.map((j) => (withoutScheduler === undefined ? job(j) : jobByData(j))),
    key('k-cron', 'Cron secret', 'check-alerts', 'Lets the scheduler start the jobs'),
    { id: 'k-db', group: 'Keys', name: 'Database login', feeds: 'Everything', facts: [text('Expiry', 'No date to read; proven by use')], ...(data === null ? { state: 'unknown' as const, detail: 'Unproven: the query failed' } : { state: 'ok' as const, detail: 'Accepted by this check', last: at.toISOString() }) },
    certificate(),
    ...SERVICES.map((s) => probeItem(at, 'Outside services', s.id, s.name, s.feeds, probes[s.id])),
    data === null || mb === null || pct === null
      ? { ...limit, id: 'l-size', name: 'Neon storage', feeds: 'Every write fails when it is full', facts: [], state: 'unknown', detail: 'The database did not answer' }
      : { ...limit, id: 'l-size', name: 'Neon storage', feeds: 'Every write fails when it is full', facts: [text('Free', `${grouped(Math.round(STORAGE_LIMIT_MB - mb))} MB`), text('Asks for a look at', `${STORAGE_WARN_PCT}%`)], state: pct >= STORAGE_WARN_PCT ? 'stale' : 'ok', value: `${pct}%`, brief: `${pct}% full`, detail: `${Math.round(mb)} MB of ${grouped(STORAGE_LIMIT_MB)} MB`, pct },
  ]
}

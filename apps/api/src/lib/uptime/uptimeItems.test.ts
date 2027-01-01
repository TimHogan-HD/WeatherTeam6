import { describe, expect, it } from 'vitest'
import { DETERMINISTIC_MODELS, GLOBAL_DETERMINISTIC_MODELS } from '../weather/openMeteo.js'
import { buildItems, JOBS, readReply, SERVICES, type JobReading, type UptimeReading } from './uptimeItems.js'

const at = new Date('2027-01-02T12:00:00Z')
const hoursAgo = (h: number): Date => new Date(at.getTime() - h * 3_600_000)
const secs = (d: Date): number => d.getTime() / 1000

const goodJob = (title: string): JobReading => ({
  title,
  enabled: true,
  lastStatus: 1,
  lastDuration: 900,
  lastExecution: secs(hoursAgo(0.25)),
  nextExecution: secs(hoursAgo(-0.25)),
  history: [
    { status: 1, httpStatus: 200, duration: 900, date: secs(hoursAgo(0.25)) },
    { status: 1, httpStatus: 200, duration: 1500, date: secs(hoursAgo(0.75)) },
  ],
  reply: { checked: 21, failed: [], complete: true },
  certExpiry: secs(hoursAgo(-24 * 60)),
})

const healthy: UptimeReading = {
  at,
  probes: Object.fromEntries(['web', 'api', ...SERVICES.map((s) => s.id)].map((id) => [id, { code: 200, ms: 300, body: id === 'iem' ? { meta: { valid: hoursAgo(0.1).toISOString(), radar_quorum: '144/147' } } : null }])),
  data: {
    points: ['a', 'b'],
    runs: ['a', 'b'].flatMap((point) => [
      ...DETERMINISTIC_MODELS.map((model) => ({ point, model, kind: 'deterministic', current: hoursAgo(0.5) })),
      { point, model: 'ensemble', kind: 'ensemble', current: hoursAgo(0.5) },
    ]),
    alerts: { oldest: hoursAgo(0.5), crags: 2, neverChecked: 0, active: 1 },
    radar: { newest: hoursAgo(2), cells: 2, hoursLastDay: 23 },
    trips: { newest: hoursAgo(5), due: 1, rows: 10, nextStart: '2027-01-04' },
    pruneLate: false,
    bytes: 200 * 1_048_576,
    tables: [{ name: 'weather_runs', bytes: 1_048_576, rows: 10 }],
  },
  jobs: JOBS.map((j) => goodJob(j.title)),
  ciRuns: ['CI', 'UI check'].map((name) => ({ name, status: 'completed', conclusion: 'success', created_at: hoursAgo(20).toISOString(), updated_at: hoursAgo(19.9).toISOString(), head_sha: 'abcdef1234', html_url: 'https://github.com/x' })),
}

const read = (over: Partial<UptimeReading>, id: string) => {
  const item = buildItems({ ...healthy, ...over }).find((i) => i.id === id)
  if (item === undefined) throw new Error(`no item ${id}`)
  return item
}
const withJob = (over: Partial<JobReading>) => ({ jobs: JOBS.map(({ title }) => ({ ...goodJob(title), ...(title === 'check-alerts' ? over : {}) })) })

describe('buildItems', () => {
  it('is all ok when healthy', () => {
    expect(buildItems(healthy).filter((i) => i.state !== 'ok').map((i) => [i.id, i.state])).toEqual([])
  })

  it('counts models for the widget, and one that is missing or old at a single place is behind', () => {
    const n = DETERMINISTIC_MODELS.length, [first, second] = GLOBAL_DETERMINISTIC_MODELS
    const all = healthy.data!.runs
    const runs = (r: typeof all) => read({ data: { ...healthy.data!, runs: r } }, 'runs')
    const missing = runs(all.filter((r) => !(r.point === 'a' && r.model === first)))
    expect(missing).toMatchObject({ state: 'stale', brief: `${n - 1} of ${n} models`, detail: `Behind: ${first}` })
    expect(runs(all.map((r) => (r.point === 'b' && r.model === second ? { ...r, current: hoursAgo(9) } : r)))).toMatchObject({ state: 'stale', detail: `Behind: ${second}` })
    // A model with no run anywhere still counts, as behind.
    expect(runs(all.filter((r) => r.model !== first)).brief).toBe(`${n - 1} of ${n} models`)
    // A US-only model may be absent at a place outside the US, never at all of them.
    const regional = DETERMINISTIC_MODELS.filter((m) => !(GLOBAL_DETERMINISTIC_MODELS as readonly string[]).includes(m))
    expect(regional).toHaveLength(2)
    for (const m of regional) {
      expect(runs(all.filter((r) => !(r.point === 'a' && r.model === m)))).toMatchObject({ state: 'ok', brief: `${n} of ${n} models` })
      expect(runs(all.filter((r) => r.model !== m))).toMatchObject({ state: 'stale', brief: `${n - 1} of ${n} models`, detail: `Behind: ${m}` })
    }
    expect(['runs', 'ens', 'alerts', 'l-size'].map((id) => read({}, id).brief)).toEqual([`${n} of ${n} models`, undefined, '1 active', '20% full'])
    expect(read({ data: { ...healthy.data!, runs: all.filter((r) => r.kind !== 'ensemble') } }, 'ens').state).toBe('stale')
  })

  it('judges each job by what it stored where cron-job.org cannot be asked', () => {
    const by = (data: Partial<UptimeReading['data'] & object>, id: string) => read({ jobs: null, withoutScheduler: { certExpiry: hoursAgo(-24 * 60) }, data: { ...healthy.data!, ...data } }, id)
    const all = buildItems({ ...healthy, jobs: null, withoutScheduler: { certExpiry: hoursAgo(-24 * 60) } })
    expect(all.map((i) => i.id)).toEqual(buildItems(healthy).map((i) => i.id))
    expect(all.filter((i) => i.state !== 'ok').map((i) => i.id)).toEqual([])
    const d = healthy.data!
    expect(by({ alerts: { ...d.alerts, oldest: hoursAgo(3) } }, 'job-check-alerts').state).toBe('stale')
    expect(by({ alerts: { ...d.alerts, neverChecked: 1 } }, 'job-check-alerts').state).toBe('stale')
    // The secret is unproven, not broken, when the job that uses it has gone quiet.
    expect(by({ alerts: { ...d.alerts, oldest: hoursAgo(3) } }, 'k-cron').state).toBe('unknown')
    expect(by({ runs: d.runs.map((r) => ({ ...r, current: hoursAgo(3) })) }, 'job-collect-runs').state).toBe('stale')
    expect(by({ runs: [] }, 'job-collect-runs').state).toBe('stale')
    // Someone opened one crag, which stores that place's runs, and the job itself is dead.
    const visited = d.runs[0]!.point
    expect(d.points.length).toBeGreaterThan(1)
    expect(by({ runs: d.runs.map((r) => ({ ...r, current: hoursAgo(r.point === visited ? 0 : 3) })) }, 'job-collect-runs').state).toBe('stale')
    expect(by({ runs: d.runs.filter((r) => r.point === visited) }, 'job-collect-runs').state).toBe('stale')
    expect(by({ radar: { ...d.radar, newest: hoursAgo(5) } }, 'job-collect-radar').state).toBe('stale')
    expect(by({ pruneLate: true }, 'job-prune-runs').state).toBe('stale')
    expect(by({ trips: { ...d.trips, newest: hoursAgo(14) } }, 'job-record-trips').state).toBe('stale')
    expect(by({ trips: { ...d.trips, newest: hoursAgo(14), due: 0 } }, 'job-record-trips').state).toBe('quiet')
    const noDb = buildItems({ ...healthy, jobs: null, withoutScheduler: { certExpiry: null }, data: null })
    expect(noDb.filter((i) => i.id.startsWith('job-') || i.id === 'k-cert').map((i) => i.state)).toEqual(Array(6).fill('unknown'))
  })

  it('gives no warnings figure when the warnings check has stopped or missed a place', () => {
    const alerts = (over: object) => read({ data: { ...healthy.data!, alerts: { ...healthy.data!.alerts, active: 0, ...over } } }, 'alerts')
    expect(alerts({}).brief).toBe('0 active')
    for (const over of [{ oldest: null }, { oldest: hoursAgo(50) }, { neverChecked: 1 }]) {
      expect(alerts(over).state).toBe('stale')
      expect(alerts(over)).not.toHaveProperty('brief')
    }
  })

  it('never calls a part it could not read ok', () => {
    const items = buildItems({ at, probes: {}, data: null, jobs: null, ciRuns: null })
    expect(items.filter((i) => i.state !== 'unknown').map((i) => [i.id, i.state])).toEqual([['neon', 'down']])
  })

  it('goes stale only past the limit, even while the job that fills it succeeds', () => {
    const data = (h: number) => ({ data: { ...healthy.data!, radar: { ...healthy.data!.radar, newest: hoursAgo(h) } } })
    expect(read(data(4), 'radar').state).toBe('ok')
    expect(read(data(4.01), 'radar').state).toBe('stale')
    expect(read(data(4.01), 'job-collect-radar').state).toBe('ok')
  })

  it('reads an empty table as stale, with no time', () => {
    const item = read({ data: { ...healthy.data!, radar: { newest: null, cells: 0, hoursLastDay: 0 } } }, 'radar')
    expect(item).toMatchObject({ state: 'stale', detail: 'Nothing stored' })
    expect(item).not.toHaveProperty('last')
  })

  it('reads old trip records as quiet with no trip due, stale with one', () => {
    const data = (tripsDue: number) => ({ data: { ...healthy.data!, trips: { ...healthy.data!.trips, newest: hoursAgo(300), due: tripsDue } } })
    expect(read(data(0), 'trips').state).toBe('quiet')
    expect(read(data(1), 'trips').state).toBe('stale')
  })

  it.each([
    [200, 'ok'],
    [403, 'unknown'],
    [429, 'unknown'],
    [404, 'down'],
    [503, 'down'],
    [null, 'unknown'],
  ])('reads a probe answering %s as %s', (code, state) => {
    expect(read({ probes: { ...healthy.probes, nws: { code, ms: 1, body: null } } }, 'nws').state).toBe(state)
  })

  it('asks for a look at a job that is off, failing, late or missing', () => {
    expect(read(withJob({ enabled: false }), 'job-check-alerts').state).toBe('down')
    expect(read(withJob({ lastStatus: 4 }), 'job-check-alerts').state).toBe('down')
    expect(read(withJob({ nextExecution: secs(hoursAgo(0.51)) }), 'job-check-alerts').state).toBe('stale')
    expect(read(withJob({ nextExecution: secs(hoursAgo(0.49)) }), 'job-check-alerts').state).toBe('ok')
    expect(read({ jobs: [] }, 'job-check-alerts').state).toBe('down')
  })

  it('leaves a key unproven when its job failed', () => {
    expect(read(withJob({ lastStatus: 4 }), 'k-cron').state).toBe('unknown')
  })

  it('takes the newest finished run, and notices a nightly that stopped', () => {
    const run = (status: string, conclusion: string | null, h: number) => ({ name: 'UI check', status, conclusion, created_at: hoursAgo(h).toISOString(), updated_at: hoursAgo(h).toISOString(), head_sha: 'abcdef1', html_url: 'https://github.com/x' })
    expect(read({ ciRuns: [run('in_progress', null, 0), run('completed', 'failure', 24), run('completed', 'success', 48)] }, 'ui').state).toBe('down')
    expect(read({ ciRuns: [run('completed', 'success', 49)] }, 'ui').state).toBe('stale')
  })

  it('flags storage at 80 percent', () => {
    const data = (mb: number) => ({ data: { ...healthy.data!, bytes: mb * 1_048_576 } })
    expect(read(data(800), 'l-size').state).toBe('ok')
    expect(read(data(820), 'l-size')).toMatchObject({ state: 'stale', pct: 80 })
  })

  it('goes stale when one place is behind, however fresh the rest are', () => {
    const [first, ...rest] = healthy.data!.runs
    const behind = { data: { ...healthy.data!, runs: [{ ...first!, current: hoursAgo(5) }, ...rest] } }
    expect(read(behind, 'runs')).toMatchObject({ state: 'stale', detail: `Behind: ${first!.model}`, last: hoursAgo(5).toISOString() })
    expect(read(behind, 'ens').state).toBe('ok')
  })

  it('counts a place with no run as behind, and ignores a place no longer saved', () => {
    expect(read({ data: { ...healthy.data!, points: ['a', 'b', 'c'] } }, 'runs')).toMatchObject({ state: 'stale', brief: `${DETERMINISTIC_MODELS.length - GLOBAL_DETERMINISTIC_MODELS.length} of ${DETERMINISTIC_MODELS.length} models` })
    const gone = { point: 'z', model: 'gfs_seamless', kind: 'deterministic', current: hoursAgo(40) }
    expect(read({ data: { ...healthy.data!, runs: [...healthy.data!.runs, gone] } }, 'runs').state).toBe('ok')
  })

  it.each(GLOBAL_DETERMINISTIC_MODELS)('stays stale once %s has been pruned away at one place', (model) => {
    const runs = healthy.data!.runs.filter((r) => !(r.point === 'a' && r.model === model))
    const item = read({ data: { ...healthy.data!, runs } }, 'runs')
    expect(item).toMatchObject({ state: 'stale', detail: `Behind: ${model}` })
    expect(item.facts).toContainEqual({ k: `${model} missing`, v: '1 of 2 places' })
  })

  it('goes stale when a place has never had its warnings checked', () => {
    expect(read({ data: { ...healthy.data!, alerts: { ...healthy.data!.alerts, neverChecked: 1 } } }, 'alerts').state).toBe('stale')
  })

  it('reads the radar service by its newest frame, not by its answering', () => {
    const iem = (body: unknown) => ({ probes: { ...healthy.probes, iem: { code: 200, ms: 1, body } } })
    expect(read(iem({ meta: { valid: hoursAgo(2).toISOString() } }), 'iem').state).toBe('stale')
    expect(read(iem({}), 'iem').state).toBe('unknown')
  })

  it('asks for a look when the certificate should have renewed', () => {
    const certExpiry = (days: number) => ({ jobs: JOBS.map((j) => ({ ...goodJob(j.title), certExpiry: secs(hoursAgo(-24 * days)) })) })
    expect(read(certExpiry(14), 'k-cert').state).toBe('ok')
    expect(read(certExpiry(13), 'k-cert').state).toBe('stale')
  })

  it('names what went wrong inside a run that succeeded', () => {
    const reply = { runsStored: 33, ensembleFailed: ['pt:1'], failed: [], rateLimited: { thermal: 0, ensemble: 1 }, complete: true }
    expect(readReply(reply).trouble).toEqual(['1 ensemble failed', '1 rate limited'])
    expect(read(withJob({ reply }), 'job-check-alerts')).toMatchObject({ state: 'ok', detail: 'Last run took 0.9 s, with 1 ensemble failed, 1 rate limited' })
    expect(readReply({ complete: false }).trouble).toEqual(['still running when it answered'])
  })
})

/**
 * Acceptance check for token auth (PR #167, Phase 1 of the leave-Telegram migration).
 *
 * Usage, from `apps/api`:
 *   $env:DATABASE_URL = "<Neon pooled connection string>"
 *   npm run check:auth
 *
 * Why this exists as a script rather than a test: the vitest suite mocks `fetch`
 * and never opens a database connection, so the one property that matters most
 * here is invisible to it — **a token for user A must not read user B's
 * locations.** That is the whole point of the schema change and it cannot be
 * asserted without two real rows and a real query.
 *
 * Section 3c probes every other `/api/v1` route that takes an id, so a new
 * id-taking route belongs on its list.
 *
 * It creates two users and one location each, all under an obvious prefix, and
 * removes them in a `finally` block even when a step fails partway through. It
 * says so loudly if cleanup did not work.
 *
 * This is a **workspace-level** check that needs only Postgres, so `ci.yml`
 * runs it on every PR against a throwaway database ("Database checks"), and the
 * required `ci` check fails with it. Run it by hand against a real
 * DATABASE_URL to reproduce a failure.
 *
 * console rather than the logger is deliberate — this is an operator-facing CLI
 * and its output is the result.
 */

import { MAX_LOCATIONS_PER_USER, type ApiResponse, type AuthLoginResponse, type Location } from '@weatherteam6/types'

// Runtime imports are deferred into run(): `../db/index.js` throws at import
// time when DATABASE_URL is unset, which would pre-empt the explanation below
// with a stack trace. Types are erased at compile time, so they stay static.

const PORT = 3098
const BASE = `http://127.0.0.1:${PORT}/api/v1`

/** Local-only credentials for this process. Never leave it, never touch the real ones. */
const SHARED_SECRET = 'local-acceptance-check'
const TOKEN_SECRET = 'local-acceptance-token-secret'

const PREFIX = 'zz-check-auth'
const STAMP = Date.now()

let passed = 0
let failed = 0

function check(label: string, ok: boolean, detail = ''): void {
  if (ok) {
    passed++
    console.log(`  PASS  ${label}`)
  } else {
    failed++
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

async function call<T>(
  method: string,
  path: string,
  options: { auth?: string; body?: unknown } = {},
): Promise<{ status: number; payload: ApiResponse<T> }> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(options.auth === undefined ? {} : { Authorization: options.auth }),
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  })
  // The API guarantees this envelope on every route, error paths included.
  const payload = (await res.json().catch(() => ({
    data: null,
    error: 'response was not JSON',
    status: res.status,
  }))) as ApiResponse<T>
  return { status: res.status, payload }
}

async function run(): Promise<void> {
  if (!process.env['DATABASE_URL']) {
    console.error(
      '\nMissing DATABASE_URL — the Neon pooled connection string.' +
        '\nNeon dashboard > project > Connect. Vercel will not reveal its copy.\n',
    )
    process.exit(2)
  }

  process.env['API_SHARED_SECRET'] = SHARED_SECRET
  process.env['AUTH_TOKEN_SECRET'] = TOKEN_SECRET
  process.env['LOG_LEVEL'] ??= 'warn'

  const { createApp } = await import('../index.js')
  const { db, pool } = await import('../db/index.js')
  const { users, locations, trips, tripLocations, walls, wallWatches, feedback, loginAttempts, routeTicks } = await import('../db/schema.js')
  const { DEVICE_ATTEMPT_CEILING, LOGIN_ATTEMPT_LIMIT, deviceCeilingKey, deviceLaneKey, keyFor, mintDeviceToken } = await import('../lib/auth/loginThrottle.js')
  const { hashPassword } = await import('../lib/auth/password.js')
  const { signToken, expiryFrom } = await import('../lib/auth/token.js')
  const { eq, inArray, sql } = await import('drizzle-orm')

  // Bearer resolves to DEFAULT_USER_ID. Any real user will do; the seeded one
  // is read from the table when the variable is not already set.
  if (!process.env['DEFAULT_USER_ID']) {
    const seeded = await db.select({ id: users.id }).from(users).limit(1)
    const id = seeded[0]?.id
    if (id === undefined) {
      console.error('\nNo users in the database and no DEFAULT_USER_ID set.\n')
      await pool.end()
      process.exit(2)
    }
    process.env['DEFAULT_USER_ID'] = id
    console.log(`\nUsing the seeded user ${id} for the Bearer scheme`)
  }

  const app = createApp()
  const server = app.listen(PORT)
  await new Promise<void>((resolve) => server.once('listening', resolve))

  const createdUserIds: string[] = []
  const createdLocationIds: string[] = []

  const userA = { username: `${PREFIX}-a-${STAMP}`, passphrase: 'correct-horse-battery-a' }
  const userB = { username: `${PREFIX}-b-${STAMP}`, passphrase: 'correct-horse-battery-b' }
  const throttleKeys = ['a', 'b', 'nobody', 'ghost', 'burst'].map((s) => keyFor(`${PREFIX}-${s}-${STAMP}`))
  throttleKeys.push(deviceCeilingKey(userA.username), deviceCeilingKey(userB.username))

  try {
    console.log('\nCreating two users and one location each')
    for (const u of [userA, userB]) {
      const inserted = await db
        .insert(users)
        .values({
          username: u.username,
          password_hash: await hashPassword(u.passphrase),
          name: `ZZ auth check ${u.username}`,
        })
        .returning({ id: users.id })
      const id = inserted[0]?.id
      if (id === undefined) throw new Error(`could not create ${u.username}`)
      createdUserIds.push(id)

      const loc = await db
        .insert(locations)
        .values({
          user_id: id,
          name: `ZZ auth check crag for ${u.username}`,
          lat: '36.15192',
          lon: '-115.45413',
        })
        .returning({ id: locations.id })
      const locId = loc[0]?.id
      if (locId === undefined) throw new Error(`could not create a location for ${u.username}`)
      createdLocationIds.push(locId)
    }
    const [idA, idB] = createdUserIds
    const [locA, locB] = createdLocationIds
    if (idA === undefined || idB === undefined || locA === undefined || locB === undefined) {
      throw new Error('setup did not produce two users and two locations')
    }
    console.log(`  user A ${idA}\n  user B ${idB}`)

    console.log('\n1. A valid passphrase issues a token, and the token opens a gated route')
    const login = await call<AuthLoginResponse>('POST', '/auth/login', {
      body: { username: userA.username, passphrase: userA.passphrase },
    })
    check('POST /auth/login returns 200', login.status === 200, `got ${login.status}`)
    const token = login.payload.data?.token ?? null
    check('the response carries a token', token !== null)
    check(
      'expires_at is ~30 days out',
      (() => {
        const iso = login.payload.data?.expires_at
        if (iso === undefined) return false
        const days = (Date.parse(iso) - Date.now()) / 86_400_000
        return days > 29.5 && days < 30.5
      })(),
      `got ${String(login.payload.data?.expires_at)}`,
    )
    if (token === null) throw new Error('no token issued — stopping')

    const mine = await call<Location[]>('GET', '/locations', { auth: `Session ${token}` })
    check('GET /locations with the token returns 200', mine.status === 200, `got ${mine.status}`)
    const ids = (mine.payload.data ?? []).map((l) => l.id)
    check("it returns A's own location", ids.includes(locA), `got ${ids.length} rows`)

    console.log('\n2. A wrong passphrase does not, and neither does a tampered token')
    const wrongPass = await call<AuthLoginResponse>('POST', '/auth/login', {
      body: { username: userA.username, passphrase: `${userA.passphrase}x` },
    })
    check('a wrong passphrase is 401', wrongPass.status === 401, `got ${wrongPass.status}`)
    check(
      'the rejection does not say which half was wrong',
      !JSON.stringify(wrongPass.payload).toLowerCase().includes('passphrase is'),
    )

    const unknownUser = await call<AuthLoginResponse>('POST', '/auth/login', {
      body: { username: `${PREFIX}-nobody-${STAMP}`, passphrase: userA.passphrase },
    })
    check('an unknown username is 401', unknownUser.status === 401, `got ${unknownUser.status}`)

    const noBody = await call<AuthLoginResponse>('POST', '/auth/login', { body: {} })
    check('a missing body is 400, not 500', noBody.status === 400, `got ${noBody.status}`)

    // Flip one character of the payload segment. The signature covers it, so
    // this is the "I know a user id" attack and it must not open anything.
    const [payloadSeg, sigSeg] = token.split('.')
    const tampered = `${String(payloadSeg).slice(0, -1)}A.${String(sigSeg)}`
    const withTampered = await call<Location[]>('GET', '/locations', {
      auth: `Session ${tampered}`,
    })
    check('a tampered token is 401', withTampered.status === 401, `got ${withTampered.status}`)

    const expired = signToken({ sub: idA, exp: Math.floor(Date.now() / 1000) - 60 }, TOKEN_SECRET)
    const withExpired = await call<Location[]>('GET', '/locations', { auth: `Session ${expired}` })
    check('an expired token is 401', withExpired.status === 401, `got ${withExpired.status}`)

    const foreign = signToken({ sub: idA, exp: expiryFrom() }, 'a-different-signing-key')
    const withForeign = await call<Location[]>('GET', '/locations', { auth: `Session ${foreign}` })
    check(
      'a token signed with another key is 401',
      withForeign.status === 401,
      `got ${withForeign.status}`,
    )

    const noAuth = await call<Location[]>('GET', '/locations')
    check('no Authorization header is 401', noAuth.status === 401, `got ${noAuth.status}`)

    console.log("\n3. A token for user A cannot read user B's locations")
    check("A's list does not contain B's location", !ids.includes(locB), `got ${ids.join(', ')}`)

    const crossRead = await call<Location>('GET', `/locations/${locB}`, {
      auth: `Session ${token}`,
    })
    check(
      "GET /locations/:id on B's location is 404 for A",
      crossRead.status === 404,
      `got ${crossRead.status}`,
    )

    const crossDelete = await call<null>('DELETE', `/locations/${locB}`, {
      auth: `Session ${token}`,
    })
    check(
      "DELETE on B's location is 404 for A",
      crossDelete.status === 404,
      `got ${crossDelete.status}`,
    )

    const crossGuide = await call<null>('GET', `/guidebook/${locB}`, { auth: `Session ${token}` })
    check(
      "GET /guidebook/:id on B's location is 404 for A",
      crossGuide.status === 404,
      `got ${crossGuide.status}`,
    )
    const ownGuide = await call<null>('GET', `/guidebook/${locA}`, { auth: `Session ${token}` })
    check('GET /guidebook/:id on A\'s own location is 200', ownGuide.status === 200, `got ${ownGuide.status}`)

    // Visits are forecast checks read by location: B's must not reach A.
    const crossVisits = await call<null>('GET', `/visits/${locB}`, { auth: `Session ${token}` })
    check("GET /visits/:id on B's location is 404 for A", crossVisits.status === 404, `got ${crossVisits.status}`)
    const ownVisits = await call<unknown[]>('GET', `/visits/${locA}`, { auth: `Session ${token}` })
    check("GET /visits/:id on A's own location is 200", ownVisits.status === 200, `got ${ownVisits.status}`)

    // Soil is read by location: B's id must not reach the station of B's crag.
    const crossSoil = await call<null>('GET', `/soil/${locB}`, { auth: `Session ${token}` })
    check("GET /soil/:id on B's location is 404 for A", crossSoil.status === 404, `got ${crossSoil.status}`)
    const ownSoil = await call<null>('GET', `/soil/${locA}?basis=recent`, { auth: `Session ${token}` })
    check("GET /soil/:id on A's own location is 200", ownSoil.status === 200, `got ${ownSoil.status}`)

    const stillThere = await db
      .select({ id: locations.id })
      .from(locations)
      .where(eq(locations.id, locB))
      .limit(1)
    check("B's location is still in the database", stillThere.length === 1)

    // Routes that take a location id in the body or read a table keyed by
    // location alone. Each of these once skipped the ownership check.
    const crossTrip = await call<null>('POST', '/trips', {
      auth: `Session ${token}`,
      body: { name: 'ZZ auth check trip', startDate: '2026-10-01', endDate: '2026-10-03', cragIds: [locB] },
    })
    check(
      "POST /trips naming B's location is 404 for A",
      crossTrip.status === 404,
      `got ${crossTrip.status}`,
    )

    const crossWall = await call<null>('POST', '/walls', {
      auth: `Session ${token}`,
      body: {
        locationId: locB,
        name: 'ZZ auth check wall',
        aspectDeg: 180,
        aspectSource: 'manual',
        angleDeg: 90,
        angleBand: 'vertical',
      },
    })
    check(
      "POST /walls on B's location is 404 for A",
      crossWall.status === 404,
      `got ${crossWall.status}`,
    )

    // Watched walls (#713): the location id is in the path, and the table has a user_id.
    const crossWatchRead = await call<null>('GET', `/wall-watches/${locB}`, { auth: `Session ${token}` })
    check("GET /wall-watches on B's location is 404 for A", crossWatchRead.status === 404, `got ${crossWatchRead.status}`)
    const crossWatch = await call<null>('PUT', `/wall-watches/${locB}`, {
      auth: `Session ${token}`,
      body: { wallKey: 'face:ZZ auth check', watching: true },
    })
    check("PUT /wall-watches on B's location is 404 for A", crossWatch.status === 404, `got ${crossWatch.status}`)
    const strayWatches = await db.select({ key: wallWatches.wall_key }).from(wallWatches).where(eq(wallWatches.location_id, locB))
    check('and it wrote no watch', strayWatches.length === 0, `${strayWatches.length} rows`)

    // The round trip on A's own location, and the idempotent repeat.
    const watchKey = 'face:ZZ auth check'
    const putOwn = () =>
      call<string[]>('PUT', `/wall-watches/${locA}`, { auth: `Session ${token}`, body: { wallKey: watchKey, watching: true } })
    const firstWatch = await putOwn()
    const againWatch = await putOwn()
    check(
      'PUT /wall-watches watches a wall on A\'s own location, twice without error',
      firstWatch.status === 200 && againWatch.status === 200 && JSON.stringify(againWatch.payload.data) === JSON.stringify([watchKey]),
      `got ${firstWatch.status}, ${againWatch.status}`,
    )
    const badWatch = await call<null>('PUT', `/wall-watches/${locA}`, {
      auth: `Session ${token}`,
      body: { wallKey: 'nonsense', watching: true },
    })
    check('a key that names no kind of wall is a 400', badWatch.status === 400, `got ${badWatch.status}`)
    const unwatch = await call<string[]>('PUT', `/wall-watches/${locA}`, {
      auth: `Session ${token}`,
      body: { wallKey: watchKey, watching: false },
    })
    const readBack = await call<string[]>('GET', `/wall-watches/${locA}`, { auth: `Session ${token}` })
    check(
      'and unwatching it leaves none',
      unwatch.status === 200 && readBack.status === 200 && Array.isArray(readBack.payload.data) && readBack.payload.data.length === 0,
      `got ${unwatch.status}, ${readBack.status}`,
    )

    // A wall of A's own, watched, then deleted: the watch has no FK and must go with it.
    const ownWall = await call<{ id: string }>('POST', '/walls', {
      auth: `Session ${token}`,
      body: { locationId: locA, name: 'ZZ auth check own wall', aspectDeg: 45, aspectSource: 'manual', angleDeg: 0, angleBand: 'vertical' },
    })
    const ownWallId = ownWall.payload.data?.id ?? ''
    await call<string[]>('PUT', `/wall-watches/${locA}`, {
      auth: `Session ${token}`,
      body: { wallKey: `own:${ownWallId}`, watching: true },
    })
    const delOwn = await call<null>('DELETE', `/walls/${ownWallId}`, { auth: `Session ${token}` })
    const leftWatch = await db.select({ key: wallWatches.wall_key }).from(wallWatches).where(eq(wallWatches.location_id, locA))
    check(
      'DELETE /walls/:id on a watched wall of A\'s takes its watch with it',
      ownWall.status === 201 && delOwn.status === 200 && leftWatch.length === 0,
      `got ${ownWall.status}, ${delOwn.status}, ${leftWatch.length} watches left`,
    )

    const feedbackB = await db
      .insert(feedback)
      .values({ user_id: idB, kind: 'app', message: `${PREFIX} feedback` })
      .returning({ id: feedback.id })
    const fbB = feedbackB[0]?.id ?? ''
    const crossResolve = await call<null>('POST', `/feedback/${fbB}/resolve`, { auth: `Session ${token}` })
    check("POST /feedback/:id/resolve on B's feedback is 404 for A", crossResolve.status === 404, `got ${crossResolve.status}`)
    const fbRow = await db.select({ resolved_at: feedback.resolved_at }).from(feedback).where(eq(feedback.id, fbB))
    check("and B's feedback is still open", fbRow.length === 1 && fbRow[0]?.resolved_at === null)

    const strayTrips = await db.select({ id: trips.id }).from(trips).where(eq(trips.user_id, idA))
    const strayWalls = await db.select({ id: walls.id }).from(walls).where(eq(walls.location_id, locB))
    check('and none of them wrote a row', strayTrips.length === 0 && strayWalls.length === 0)

    console.log("\n3c. Every other route that takes an id refuses B's rows to A")
    // B's own trip, wall and tick, written directly so A has ids to aim at.
    // Each request is valid apart from the owner, so a 400 cannot pass for a 404.
    const [tripB] = await db
      .insert(trips)
      .values({ user_id: idB, name: `${PREFIX} trip`, start_date: '2026-10-01', end_date: '2026-10-03' })
      .returning({ id: trips.id })
    const [wallB] = await db
      .insert(walls)
      .values({ user_id: idB, location_id: locB, name: `${PREFIX} wall`, aspect_deg: 180, aspect_source: 'manual', angle_deg: 90, angle_band: 'vertical' })
      .returning({ id: walls.id })
    const [tickB] = await db
      .insert(routeTicks)
      .values({ user_id: idB, route_id: `${PREFIX}-route`, ticked_on: '2026-10-01', style: 'send' })
      .returning({ id: routeTicks.id })
    if (!tripB || !wallB || !tickB) throw new Error("could not create B's trip, wall and tick")

    const probes: [method: string, path: string, body?: unknown][] = [
      ['PATCH', `/locations/${locB}`, { aspect: 'N' }],
      ...['conditions', 'forecast', 'hourly', 'recent-precip', 'alerts', 'river-gauges', 'rain-gauges', 'walls'].map(
        (r): [string, string] => ['GET', `/${r}/${locB}`],
      ),
      ['DELETE', `/walls/${wallB.id}`],
      ...['', '/forecast', '/trend', '/summary'].map((s): [string, string] => ['GET', `/trips/${tripB.id}${s}`]),
      ['PATCH', `/trips/${tripB.id}`, { name: `${PREFIX} renamed` }],
      ['DELETE', `/trips/${tripB.id}`],
      ['DELETE', `/feedback/${fbB}`],
      ['DELETE', `/logbook/ticks/${tickB.id}`],
      ['POST', '/feedback', { kind: 'app', message: `${PREFIX} feedback`, location_id: locB }],
    ]
    for (const [method, path, body] of probes) {
      const r = await call<null>(method, path, { auth: `Session ${token}`, body })
      check(`${method} ${path.replace(/[0-9a-f-]{36}/g, ':id')} on B's row is 404 for A`, r.status === 404, `got ${r.status}`)
    }

    const [locBAfter] = await db.select({ name: locations.name }).from(locations).where(eq(locations.id, locB))
    const [tripBAfter] = await db.select({ name: trips.name }).from(trips).where(eq(trips.id, tripB.id))
    const wallBAfter = await db.select({ id: walls.id }).from(walls).where(eq(walls.id, wallB.id))
    const tickBAfter = await db.select({ id: routeTicks.id }).from(routeTicks).where(eq(routeTicks.id, tickB.id))
    const fbBAfter = await db.select({ id: feedback.id }).from(feedback).where(eq(feedback.id, fbB))
    const fbA = await db.select({ id: feedback.id }).from(feedback).where(eq(feedback.user_id, idA))
    check(
      "and B's location, trip, wall, tick and feedback are untouched, with no feedback filed for A",
      locBAfter?.name.startsWith('ZZ auth check crag') === true &&
        tripBAfter?.name === `${PREFIX} trip` &&
        wallBAfter.length === 1 &&
        tickBAfter.length === 1 &&
        fbBAfter.length === 1 &&
        fbA.length === 0,
    )

    console.log('\n3b. Sign-in attempts are capped per username, and per device that signed in before')
    const tryLogin = (username: string, passphrase: string, device?: string) =>
      call<AuthLoginResponse>('POST', '/auth/login', { body: { username, passphrase, ...(device === undefined ? {} : { device }) } })
    // Section 2's wrong passphrase for A counts; start every username here from nothing.
    await db.delete(loginAttempts).where(inArray(loginAttempts.key_hash, throttleKeys))

    for (let i = 0; i < LOGIN_ATTEMPT_LIMIT - 1; i++) await tryLogin(userB.username, 'wrong-passphrase-here')
    const lastTry = await tryLogin(userB.username, userB.passphrase)
    check(`the right passphrase on attempt ${LOGIN_ATTEMPT_LIMIT} still signs in`, lastTry.status === 200, `got ${lastTry.status}`)
    const afterSuccess = await db.select({ id: loginAttempts.id }).from(loginAttempts).where(eq(loginAttempts.key_hash, keyFor(userB.username)))
    check('and a successful sign-in clears the count', afterSuccess.length === 0, `${afterSuccess.length} rows left`)

    for (let i = 0; i < LOGIN_ATTEMPT_LIMIT; i++) await tryLogin(userB.username, 'wrong-passphrase-here')
    const capped = await tryLogin(userB.username, userB.passphrase)
    check(`attempt ${LOGIN_ATTEMPT_LIMIT + 1} is 429 even with the right passphrase`, capped.status === 429, `got ${capped.status}`)
    const otherUser = await tryLogin(userA.username, userA.passphrase)
    check('another username is unaffected', otherUser.status === 200, `got ${otherUser.status}`)

    // The lockout a stranger can cause is only for clients with no device token.
    const deviceB = lastTry.payload.data?.device ?? null
    const deviceA = otherUser.payload.data?.device ?? null
    check('a successful sign-in hands back a device token', deviceB !== null && deviceA !== null)
    if (deviceB !== null && deviceA !== null) {
      throttleKeys.push(deviceLaneKey(deviceB), deviceLaneKey(deviceA))
      const viaDevice = await tryLogin(userB.username, userB.passphrase, deviceB)
      check("B's own device signs in while B's username is capped", viaDevice.status === 200, `got ${viaDevice.status}`)
      if (viaDevice.payload.data?.device) throttleKeys.push(deviceLaneKey(viaDevice.payload.data.device))
      check(
        "and that sign-in leaves the username's count for the stranger in place",
        (await db.select({ id: loginAttempts.id }).from(loginAttempts).where(eq(loginAttempts.key_hash, keyFor(userB.username)))).length >= LOGIN_ATTEMPT_LIMIT,
      )
      const borrowed = await tryLogin(userB.username, userB.passphrase, deviceA)
      check("A's device token does not open B's capped username", borrowed.status === 429, `got ${borrowed.status}`)
      for (let i = 0; i < LOGIN_ATTEMPT_LIMIT; i++) await tryLogin(userB.username, 'wrong-passphrase-here', deviceB)
      const deviceCapped = await tryLogin(userB.username, userB.passphrase, deviceB)
      check('a device lane is capped the same way', deviceCapped.status === 429, `got ${deviceCapped.status}`)

      // A session can mint any number of device tokens (SEC-03), so what they
      // open together is capped as well.
      await db.delete(loginAttempts).where(eq(loginAttempts.key_hash, deviceCeilingKey(userB.username)))
      const minted = Array.from({ length: DEVICE_ATTEMPT_CEILING / LOGIN_ATTEMPT_LIMIT + 2 }, (_, i) =>
        mintDeviceToken(userB.username, 0, TOKEN_SECRET, Date.now() - (i + 1) * 60_000),
      )
      throttleKeys.push(...minted.map(deviceLaneKey))
      let guesses = 0
      for (const device of minted) {
        const tries = await Promise.all(Array.from({ length: LOGIN_ATTEMPT_LIMIT }, () => tryLogin(userB.username, 'wrong-passphrase-here', device)))
        guesses += tries.filter((r) => r.status === 401).length
      }
      check(
        `${minted.length} minted device tokens check at most ${DEVICE_ATTEMPT_CEILING} passphrases between them`,
        guesses > LOGIN_ATTEMPT_LIMIT && guesses <= DEVICE_ATTEMPT_CEILING,
        `${guesses} checked`,
      )
      await db.delete(loginAttempts).where(eq(loginAttempts.key_hash, keyFor(userB.username)))
      const noDevice = await tryLogin(userB.username, userB.passphrase)
      check("a full device ceiling does not touch the username's own count", noDevice.status === 200, `got ${noDevice.status}`)
    }

    const bootstrap = await call<{ device: string }>('POST', '/device-token', { auth: `Session ${token}` })
    const bootDevice = bootstrap.payload.data?.device ?? null
    check('a client already signed in can fetch a device token', bootstrap.status === 200 && bootDevice !== null, `got ${bootstrap.status}`)
    if (bootDevice !== null) {
      throttleKeys.push(deviceLaneKey(bootDevice))
      for (let i = 0; i < LOGIN_ATTEMPT_LIMIT; i++) await tryLogin(userA.username, 'wrong-passphrase-here')
      const viaBoot = await tryLogin(userA.username, userA.passphrase, bootDevice)
      check('and it opens its own lane past a capped username', viaBoot.status === 200, `got ${viaBoot.status}`)
      if (viaBoot.payload.data?.device) throttleKeys.push(deviceLaneKey(viaBoot.payload.data.device))
    }

    const ghost = `${PREFIX}-ghost-${STAMP}`
    for (let i = 0; i < LOGIN_ATTEMPT_LIMIT; i++) await tryLogin(ghost, 'wrong-passphrase-here')
    const ghostCapped = await tryLogin(ghost, 'wrong-passphrase-here')
    check('an unknown username is capped the same way, so the cap reveals nothing', ghostCapped.status === 429, `got ${ghostCapped.status}`)

    const stored = await db.select({ key: loginAttempts.key_hash }).from(loginAttempts)
    check(
      'the table holds hashes, never a username',
      stored.every((r) => r.key !== userB.username && r.key !== ghost && /^[0-9a-f]{64}$/.test(r.key)),
    )

    const burstName = `${PREFIX}-burst-${STAMP}`
    const burst = await Promise.all(Array.from({ length: 25 }, () => tryLogin(burstName, 'wrong-passphrase-here')))
    const checked = burst.filter((r) => r.status === 401).length
    check(
      `25 attempts fired at once check at most ${LOGIN_ATTEMPT_LIMIT} passphrases`,
      checked <= LOGIN_ATTEMPT_LIMIT && burst.every((r) => r.status === 401 || r.status === 429),
      `${checked} checked; statuses ${[...new Set(burst.map((r) => r.status))].join(', ')}`,
    )
    const rowsFor = async (name: string) =>
      (await db.select({ id: loginAttempts.id }).from(loginAttempts).where(eq(loginAttempts.key_hash, keyFor(name)))).length
    const atCap = await rowsFor(ghost)
    for (let i = 0; i < 3; i++) await tryLogin(ghost, 'wrong-passphrase-here')
    check('refused attempts on a capped username add no rows', (await rowsFor(ghost)) === atCap, `${atCap} → ${await rowsFor(ghost)}`)

    console.log('\n3c. A passphrase reset signs the user out everywhere')
    const beforeReset = await call<Location[]>('GET', '/locations', { auth: `Session ${token}` })
    check("A's first token still opens a route before the reset", beforeReset.status === 200, `got ${beforeReset.status}`)
    // What `user:add` does on a reset, without its prompt.
    await db.update(users).set({ token_version: sql`${users.token_version} + 1` }).where(eq(users.id, idA))
    const afterReset = await call<Location[]>('GET', '/locations', { auth: `Session ${token}` })
    check('after the reset that token is 401', afterReset.status === 401, `got ${afterReset.status}`)
    // A's username is still capped from 3b, so only a live device lane gets past it.
    if (bootDevice !== null) {
      const staleDevice = await tryLogin(userA.username, userA.passphrase, bootDevice)
      check('and a device token from before it no longer has a lane of its own', staleDevice.status === 429, `got ${staleDevice.status}`)
    }
    await db.delete(loginAttempts).where(eq(loginAttempts.key_hash, keyFor(userA.username)))
    const relogin = await tryLogin(userA.username.toUpperCase(), userA.passphrase)
    check('a username typed in capitals signs in', relogin.status === 200, `got ${relogin.status}`)
    if (relogin.payload.data?.device) throttleKeys.push(deviceLaneKey(relogin.payload.data.device))
    const freshToken = relogin.payload.data?.token ?? null
    const afterRelogin = await call<Location[]>('GET', '/locations', { auth: `Session ${freshToken}` })
    check('and a fresh sign-in works again', relogin.status === 200 && afterRelogin.status === 200, `got ${relogin.status}, ${afterRelogin.status}`)
    const orphan = signToken({ sub: '00000000-0000-4000-8000-0000000000fe', exp: expiryFrom() }, TOKEN_SECRET)
    const orphanCall = await call<Location[]>('GET', '/locations', { auth: `Session ${orphan}` })
    check('a correctly signed token for a user that does not exist is 401', orphanCall.status === 401, `got ${orphanCall.status}`)

    console.log('\n3d. Values Postgres would refuse are a 400')
    const nulLogin = await tryLogin('zz\0', 'wrong-passphrase-here')
    check('a NUL in the login username is 400', nulLogin.status === 400, `got ${nulLogin.status}`)
    const own = { auth: `Session ${freshToken}` }
    const wall = (aspectDeg: number, angleDeg: number) =>
      call<{ id: string }>('POST', '/walls', {
        ...own,
        body: { locationId: locA, name: 'ZZ auth check wall', aspectDeg, aspectSource: 'manual', angleDeg, angleBand: 'vertical' },
      })
    for (const [aspect, angle] of [[180.5, 0], [-1, 0], [360, 0], [3e9, 0], [180, 12.5], [180, 91], [180, -91]] as const) {
      const r = await wall(aspect, angle)
      check(`a wall facing ${aspect} at ${angle} degrees is 400`, r.status === 400, `got ${r.status}`)
    }
    for (const [aspect, angle] of [[0, -90], [359, 90]] as const) {
      const r = await wall(aspect, angle)
      check(`a wall facing ${aspect} at ${angle} degrees is saved`, r.status === 201, `got ${r.status}`)
    }

    console.log(`\n3e. An account holds at most ${MAX_LOCATIONS_PER_USER} places`)
    const seedPlaces = (n: number) =>
      db.insert(locations).values(Array.from({ length: n }, (_, i) => ({ user_id: idA, name: `ZZ auth check place ${i}`, lat: '36.1', lon: '-115.4' })))
    const save = () =>
      call<Location>('POST', '/locations', { ...own, body: { name: 'ZZ auth check new place', lat: 36.1, lon: -115.4, is_climbing_location: false } })
    await seedPlaces(MAX_LOCATIONS_PER_USER - 2) // A has one already, so one place is left
    const saves = await Promise.all(Array.from({ length: 5 }, save))
    check(
      'of five saves at once with one place left, one succeeds and four are 409',
      saves.filter((r) => r.status === 201).length === 1 && saves.filter((r) => r.status === 409).length === 4,
      saves.map((r) => r.status).join(', '),
    )
    // An account past the limit from before it existed.
    await seedPlaces(3)
    const listed = await call<Location[]>('GET', '/locations', own)
    check('an account over the limit still lists every place', listed.payload.data?.length === MAX_LOCATIONS_PER_USER + 3, `got ${listed.payload.data?.length}`)
    await db.update(locations).set({ is_climbing_location: true }).where(eq(locations.id, locA)) // only a crag has a wall to edit
    const edited = await call<Location>('PATCH', `/locations/${locA}`, { ...own, body: { aspect: 'N' } })
    check('and still edits one', edited.status === 200, `got ${edited.status}`)
    const spare = listed.payload.data?.find((l) => l.id !== locA)?.id ?? ''
    const removed = await call<null>('DELETE', `/locations/${spare}`, own)
    check('and still deletes one', removed.status === 200, `got ${removed.status}`)
    const over = await save()
    check('but cannot add another', over.status === 409, `got ${over.status}`)

    console.log('\n4. The other schemes and the mount order still behave')
    const bearer = await call<Location[]>('GET', '/locations', { auth: `Bearer ${SHARED_SECRET}` })
    check('Bearer still works', bearer.status === 200, `got ${bearer.status}`)

    const getLogin = await call<null>('GET', '/auth/login')
    check(
      'GET /auth/login falls through to the gate and 401s',
      getLogin.status === 401,
      `got ${getLogin.status}`,
    )

    const unmatchedAuthPath = await call<null>('GET', '/auth/whatever')
    check(
      'an unmatched path under /auth is 401, not 404',
      unmatchedAuthPath.status === 401,
      `got ${unmatchedAuthPath.status}`,
    )

    delete process.env['AUTH_TOKEN_SECRET']
    const closedGate = await call<Location[]>('GET', '/locations', {
      auth: `Bearer ${SHARED_SECRET}`,
    })
    check(
      'an unset AUTH_TOKEN_SECRET fails CLOSED with 503, for every scheme',
      closedGate.status === 503,
      `got ${closedGate.status}`,
    )
    const closedLogin = await call<AuthLoginResponse>('POST', '/auth/login', {
      body: { username: userA.username, passphrase: userA.passphrase },
    })
    check(
      'and the login route refuses to issue a token, 503',
      closedLogin.status === 503,
      `got ${closedLogin.status}`,
    )
    process.env['AUTH_TOKEN_SECRET'] = TOKEN_SECRET
  } catch (err) {
    failed++
    console.log(`\n  ERROR  ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    let cleaned = true
    try {
      // B's trip, wall and tick from 3c, plus anything a cross-user write left;
      // any of them would block the location and user deletes below.
      if (createdUserIds.length > 0) {
        const ownTrips = await db
          .select({ id: trips.id })
          .from(trips)
          .where(inArray(trips.user_id, createdUserIds))
        const tripIds = ownTrips.map((t) => t.id)
        if (tripIds.length > 0) {
          await db.delete(tripLocations).where(inArray(tripLocations.trip_id, tripIds))
          await db.delete(trips).where(inArray(trips.id, tripIds))
        }
      }
      if (createdUserIds.length > 0) {
        const all = await db.select({ id: locations.id }).from(locations).where(inArray(locations.user_id, createdUserIds))
        createdLocationIds.push(...all.map((l) => l.id))
      }
      if (createdLocationIds.length > 0) {
        await db.delete(walls).where(inArray(walls.location_id, createdLocationIds))
        await db.delete(wallWatches).where(inArray(wallWatches.location_id, createdLocationIds))
      }
      if (createdLocationIds.length > 0) {
        await db.delete(locations).where(inArray(locations.id, createdLocationIds))
      }
      if (createdUserIds.length > 0) {
        await db.delete(feedback).where(inArray(feedback.user_id, createdUserIds))
        await db.delete(routeTicks).where(inArray(routeTicks.user_id, createdUserIds))
        await db.delete(users).where(inArray(users.id, createdUserIds))
      }
      await db.delete(loginAttempts).where(inArray(loginAttempts.key_hash, throttleKeys))
    } catch (err) {
      cleaned = false
      console.log(`\n  CLEANUP FAILED — ${err instanceof Error ? err.message : String(err)}`)
    }
    console.log(
      cleaned
        ? '\n  cleaned up the test users and locations'
        : `\n  COULD NOT CLEAN UP — remove the users named "${PREFIX}-*" and their locations by hand`,
    )
    server.close()
    await pool.end()
  }

  console.log(`\n${failed === 0 ? 'ALL PASSED' : 'FAILURES'} — ${passed} passed, ${failed} failed\n`)
  process.exit(failed === 0 ? 0 : 1)
}

run().catch((err: unknown) => {
  console.error(err)
  process.exit(1)
})

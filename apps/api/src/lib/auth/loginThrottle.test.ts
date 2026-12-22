import { describe, expect, it, vi } from 'vitest'

// attemptLaneFor (given a version lookup) and mintDeviceToken are pure; the counting functions beside
// them need Postgres and are covered by check:auth.
vi.mock('../../db/index.js', () => ({ db: {} }))
const { attemptLaneFor, deviceCeilingKey, keyFor, mintDeviceToken } = await import('./loginThrottle.js')
const { deviceKeyFrom, signToken } = await import('./token.js')

const SECRET = 'test-token-secret'
const VERSION = 3
const attemptKeyFor = async (username: string, device: string | null, version: number | null = VERSION) =>
  (await attemptLaneFor(username, device, SECRET, () => Promise.resolve(version))).key

describe('attemptLaneFor', () => {
  it("counts a device token's attempts apart from the username's", async () => {
    const device = mintDeviceToken('tim', VERSION, SECRET)
    const key = await attemptKeyFor('tim', device)
    expect(key).not.toBe(keyFor('tim'))
    // Stable, so the count accumulates on one key.
    expect(await attemptKeyFor('tim', device)).toBe(key)
  })

  it('binds the device token to its username, case and spaces aside', async () => {
    const device = mintDeviceToken('tim', VERSION, SECRET)
    expect(await attemptKeyFor(' TIM ', device)).not.toBe(keyFor('tim'))
    expect(await attemptKeyFor('alex', device)).toBe(keyFor('alex'))
  })

  it("falls back to the username's count for no token, garbage, a forged, expired or session token", async () => {
    const forged = mintDeviceToken('tim', VERSION, 'another-secret')
    const expired = signToken({ sub: keyFor('tim'), exp: Math.floor(Date.now() / 1000) - 1, ver: VERSION }, deviceKeyFrom(SECRET))
    const session = signToken({ sub: keyFor('tim'), exp: Math.floor(Date.now() / 1000) + 60, ver: VERSION }, SECRET)
    for (const device of [null, 'garbage', forged, expired, session]) {
      expect(await attemptKeyFor('tim', device)).toBe(keyFor('tim'))
    }
  })

  it('ends a lane when the passphrase is reset, and for a token from before versions', async () => {
    const device = mintDeviceToken('tim', VERSION, SECRET)
    expect(await attemptKeyFor('tim', device, VERSION + 1)).toBe(keyFor('tim'))
    expect(await attemptKeyFor('tim', device, null)).toBe(keyFor('tim'))
    const unversioned = signToken({ sub: keyFor('tim'), exp: Math.floor(Date.now() / 1000) + 60 }, deviceKeyFrom(SECRET))
    expect(await attemptKeyFor('tim', unversioned)).toBe(keyFor('tim'))
    expect(await attemptKeyFor('tim', unversioned, 0)).not.toBe(keyFor('tim'))
  })

  it("puts every device lane of one account under one ceiling, and the username's under none", async () => {
    const lane = (nowMs: number) =>
      attemptLaneFor('tim', mintDeviceToken('tim', VERSION, SECRET, nowMs), SECRET, () => Promise.resolve(VERSION))
    const [one, two] = [await lane(Date.now()), await lane(Date.now() - 60_000)]
    expect(one.key).not.toBe(two.key)
    expect(one.ceilingKey).toBe(deviceCeilingKey('tim'))
    expect(two.ceilingKey).toBe(one.ceilingKey)
    expect((await attemptLaneFor('tim', null, SECRET)).ceilingKey).toBeNull()
  })
})

import { describe, expect, it, vi } from 'vitest'

// attemptKeyFor and mintDeviceToken are pure; the counting functions beside
// them need Postgres and are covered by check:auth.
vi.mock('../../db/index.js', () => ({ db: {} }))
const { attemptKeyFor, keyFor, mintDeviceToken } = await import('./loginThrottle.js')
const { deviceKeyFrom, signToken } = await import('./token.js')

const SECRET = 'test-token-secret'

describe('attemptKeyFor', () => {
  it("counts a device token's attempts apart from the username's", () => {
    const device = mintDeviceToken('tim', SECRET)
    const key = attemptKeyFor('tim', device, SECRET)
    expect(key).not.toBe(keyFor('tim'))
    // Stable, so the count accumulates on one key.
    expect(attemptKeyFor('tim', device, SECRET)).toBe(key)
  })

  it('binds the device token to its username, case and spaces aside', () => {
    const device = mintDeviceToken('tim', SECRET)
    expect(attemptKeyFor(' TIM ', device, SECRET)).not.toBe(keyFor('tim'))
    expect(attemptKeyFor('alex', device, SECRET)).toBe(keyFor('alex'))
  })

  it("falls back to the username's count for no token, garbage, a forged, expired or session token", () => {
    const forged = mintDeviceToken('tim', 'another-secret')
    const expired = signToken({ sub: keyFor('tim'), exp: Math.floor(Date.now() / 1000) - 1 }, deviceKeyFrom(SECRET))
    const session = signToken({ sub: keyFor('tim'), exp: Math.floor(Date.now() / 1000) + 60 }, SECRET)
    for (const device of [null, 'garbage', forged, expired, session]) {
      expect(attemptKeyFor('tim', device, SECRET)).toBe(keyFor('tim'))
    }
  })
})

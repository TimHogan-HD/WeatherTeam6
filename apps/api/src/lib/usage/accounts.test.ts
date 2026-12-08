import { describe, expect, it } from 'vitest'
import { agoLabel, summarizeAccounts } from './accounts.js'

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const C = '00000000-0000-4000-8000-00000000000c'

describe('summarizeAccounts', () => {
  const users = [
    { id: A, username: 'alpha', created_at: new Date('2026-10-01T00:00:00Z') },
    { id: B, username: 'bravo', created_at: new Date('2026-11-01T00:00:00Z') },
    { id: C, username: null, created_at: new Date('2026-11-20T00:00:00Z') },
  ]
  const days = [
    { user_id: A, day: '2026-11-01', last_seen_at: new Date('2026-11-01T15:00:00Z') },
    { user_id: A, day: '2026-12-05', last_seen_at: new Date('2026-12-05T15:00:00Z') },
    { user_id: B, day: '2026-12-07', last_seen_at: new Date('2026-12-07T20:00:00Z') },
    { user_id: B, day: '2026-12-06', last_seen_at: new Date('2026-12-06T20:00:00Z') },
  ]
  const lines = summarizeAccounts({
    users,
    days,
    crags: new Map([[A, 3]]),
    feedback: new Map([[B, 2]]),
    windowStart: '2026-11-08',
  })

  it('orders by last seen, with never-seen accounts after', () => {
    expect(lines.map((l) => l.username)).toEqual(['bravo', 'alpha', '(no username)'])
  })

  it("takes each account's own latest day, not the first row's", () => {
    expect(lines[0]?.lastSeen?.toISOString()).toBe('2026-12-07T20:00:00.000Z')
    expect(lines[1]?.lastSeen?.toISOString()).toBe('2026-12-05T15:00:00.000Z')
  })

  it('counts only days inside the window', () => {
    expect(lines.find((l) => l.username === 'alpha')?.activeDays).toBe(1)
    expect(lines.find((l) => l.username === 'bravo')?.activeDays).toBe(2)
  })

  it('reads an account with no days as unknown, and a missing count as zero', () => {
    const never = lines[2]
    expect(never?.lastSeen).toBeNull()
    expect(never?.activeDays).toBe(0)
    expect(never?.crags).toBe(0)
    expect(lines.find((l) => l.username === 'alpha')?.crags).toBe(3)
    expect(lines.find((l) => l.username === 'bravo')?.feedback).toBe(2)
  })
})

describe('agoLabel', () => {
  const now = new Date('2026-12-08T12:00:00Z')
  it('prints a dash for never', () => expect(agoLabel(null, now)).toBe('—'))
  it('prints minutes, hours, then days', () => {
    expect(agoLabel(new Date('2026-12-08T11:30:00Z'), now)).toBe('30 min ago')
    expect(agoLabel(new Date('2026-12-07T12:00:00Z'), now)).toBe('24 h ago')
    expect(agoLabel(new Date('2026-12-05T12:00:00Z'), now)).toBe('3 d ago')
  })
  it('never prints a future time', () => expect(agoLabel(new Date('2026-12-08T13:00:00Z'), now)).toBe('0 min ago'))
})

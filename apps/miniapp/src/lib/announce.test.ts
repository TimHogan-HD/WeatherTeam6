import { describe, expect, it, vi } from 'vitest'
import { announce, announcementText, currentAnnouncement, subscribeToAnnouncements } from './announce.js'

describe('announcementText', () => {
  it('says nothing when nothing is loading or failed', () => {
    expect(announcementText([])).toBe('')
  })
  it('says one word for any number of skeletons', () => {
    expect(announcementText([{ kind: 'loading' }, { kind: 'loading' }, { kind: 'loading' }])).toBe('Loading')
  })
  it('says each failure once, and that the rest is still loading', () => {
    expect(
      announcementText([
        { kind: 'loading' },
        { kind: 'failed', text: "Couldn't load conditions." },
        { kind: 'failed', text: "Couldn't load conditions." },
        { kind: 'failed', text: "Couldn't load alerts." },
      ]),
    ).toBe("Couldn't load conditions. Couldn't load alerts. Loading")
  })
})

describe('announce', () => {
  it('holds "Loading" until the last skeleton is gone, and tells listeners only when the words change', () => {
    const heard = vi.fn()
    const stop = subscribeToAnnouncements(heard)
    const first = announce({ kind: 'loading' })
    const second = announce({ kind: 'loading' })
    expect(currentAnnouncement()).toBe('Loading')
    first()
    expect(currentAnnouncement()).toBe('Loading')
    expect(heard).toHaveBeenCalledTimes(1)
    second()
    expect(currentAnnouncement()).toBe('')
    expect(heard).toHaveBeenCalledTimes(2)
    stop()
  })
})

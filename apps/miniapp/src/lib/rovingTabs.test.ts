import { describe, expect, it, vi } from 'vitest'
import type { KeyboardEvent } from 'react'
import { nextTabIndex, rovingTab } from './rovingTabs.js'

describe('nextTabIndex', () => {
  it('moves one tab, and wraps at both ends', () => {
    expect(nextTabIndex('ArrowRight', 0, 5)).toBe(1)
    expect(nextTabIndex('ArrowRight', 4, 5)).toBe(0)
    expect(nextTabIndex('ArrowLeft', 1, 5)).toBe(0)
    expect(nextTabIndex('ArrowLeft', 0, 5)).toBe(4)
  })

  it('jumps to the ends', () => {
    expect(nextTabIndex('Home', 3, 5)).toBe(0)
    expect(nextTabIndex('End', 1, 5)).toBe(4)
  })

  it('leaves every other key alone', () => {
    for (const key of ['Tab', 'Enter', ' ', 'ArrowDown', 'ArrowUp']) expect(nextTabIndex(key, 1, 5)).toBeNull()
  })
})

describe('rovingTab', () => {
  const tabs = ['overview', 'daily', 'hourly'] as const
  const press = (key: string, mods: Partial<KeyboardEvent> = {}) => {
    const focus = vi.fn()
    const buttons = tabs.map((t) => ({ focus: () => focus(t) }))
    const preventDefault = vi.fn()
    return {
      focus,
      preventDefault,
      event: {
        key,
        preventDefault,
        currentTarget: { closest: () => ({ querySelectorAll: () => buttons }) },
        ...mods,
      } as unknown as KeyboardEvent<HTMLButtonElement>,
    }
  }

  it('makes the chosen tab the only Tab stop', () => {
    expect(tabs.map((t) => rovingTab(tabs, t, 'daily', () => {}).tabIndex)).toEqual([-1, 0, -1])
  })

  it('chooses the next tab and focuses it', () => {
    const onChange = vi.fn()
    const p = press('ArrowRight')
    rovingTab(tabs, 'daily', 'daily', onChange).onKeyDown(p.event)
    expect(onChange).toHaveBeenCalledWith('hourly')
    expect(p.focus).toHaveBeenCalledWith('hourly')
    expect(p.preventDefault).toHaveBeenCalled()
  })

  it('leaves the browser’s own shortcuts alone: Alt+Left is back', () => {
    const onChange = vi.fn()
    const p = press('ArrowLeft', { altKey: true })
    rovingTab(tabs, 'daily', 'daily', onChange).onKeyDown(p.event)
    expect(onChange).not.toHaveBeenCalled()
    expect(p.preventDefault).not.toHaveBeenCalled()
  })
})

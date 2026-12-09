import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Steady } from './Steady.js'
import { ReadChip } from './charts/liquid.js'
import { withoutSizers } from '../test/steady.js'

const sizers = (html: string): string[] => [...html.matchAll(/data-steady-sizer=""[^>]*>([^<]*)</g)].map((m) => m[1] ?? '')

describe('Steady', () => {
  it('holds every widest candidate invisibly in the live text’s cell, hidden from a screen reader', () => {
    const html = renderToStaticMarkup(<Steady widest={['12 AM', '12 PM']}>9 AM</Steady>)
    expect(sizers(html)).toEqual(['12 AM', '12 PM'])
    expect(html).toMatch(/data-steady-sizer="" aria-hidden="true" style="grid-area:1 \/ 1;visibility:hidden"/)
    expect(html).toContain('display:inline-grid')
    expect(withoutSizers(html)).toBe('9 AM')
  })

  it('right-aligns a number so its ones digit stays put', () => {
    expect(renderToStaticMarkup(<Steady widest="100" align="end">61</Steady>)).toContain('justify-items:end')
  })
})

describe('ReadChip', () => {
  it('holds the hour and each figure that names its widest, so the chip keeps one width', () => {
    const html = renderToStaticMarkup(
      <ReadChip hour="9 AM" items={[{ label: 'air', value: '5°', widest: '100°' }, { label: '', value: 'Dry' }]} at={50} span={{ left: 0, right: 390 }} />,
    )
    expect(sizers(html)).toEqual(['12 AM', '12 PM', '100°'])
    expect(withoutSizers(html)).toContain('Dry')
  })
})

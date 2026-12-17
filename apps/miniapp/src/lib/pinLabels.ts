import type { MapPin } from './mapPins.js'

/**
 * How much of a pin's chip shows (#309): its name and score, its score alone,
 * or neither, leaving the dot. Every pin keeps its dot, and its button keeps
 * the name and score for a screen reader at every level.
 */
export type PinLabelLevel = 'full' | 'score' | 'dot'

/** One pin as laid out on screen, in the map container's pixels. */
export type PinLayout = {
  id: string
  /** The dot's centre, where the pin's coordinates project. */
  x: number
  y: number
  /** The chip's size with the name and with the score alone; `scoreWidth` null when there is no score. */
  fullWidth: number
  scoreWidth: number | null
  height: number
}

/** Where a pin's dot and chip sit around its point, shared by every pin. */
export type PinGeometry = {
  /** The dot's diameter, halo included. */
  dot: number
  /** From the dot's centre to the chip's left edge. */
  chipStart: number
  /** Clear space kept between two boxes. */
  margin: number
}

type Box = { left: number; top: number; right: number; bottom: number }

const overlaps = (a: Box, b: Box, margin: number): boolean =>
  a.left < b.right + margin && b.left < a.right + margin && a.top < b.bottom + margin && b.top < a.bottom + margin

function dotBox(p: PinLayout, g: PinGeometry): Box {
  const r = g.dot / 2
  return { left: p.x - r, top: p.y - r, right: p.x + r, bottom: p.y + r }
}

function chipBox(p: PinLayout, width: number, g: PinGeometry): Box {
  const left = p.x + g.chipStart
  return { left, top: p.y - p.height / 2, right: left + width, bottom: p.y + p.height / 2 }
}

/**
 * Which pins name themselves where the map is now, the way the basemap's own
 * labels give way: in `order`, each pin takes the widest chip that touches
 * neither a chip already placed nor another pin's dot, so the first pins keep
 * their names and the rest step down to their score, then to the dot alone.
 * Zooming in spreads the pins and the names come back.
 */
export function labelLevels(order: readonly PinLayout[], g: PinGeometry): Map<string, PinLabelLevel> {
  const dots = order.map((p) => ({ id: p.id, box: dotBox(p, g) }))
  const placed: Box[] = []
  const levels = new Map<string, PinLabelLevel>()
  for (const pin of order) {
    const fits = (box: Box): boolean =>
      placed.every((b) => !overlaps(box, b, g.margin)) &&
      dots.every((d) => d.id === pin.id || !overlaps(box, d.box, g.margin))
    const full = chipBox(pin, pin.fullWidth, g)
    if (fits(full)) {
      placed.push(full)
      levels.set(pin.id, 'full')
      continue
    }
    const score = pin.scoreWidth === null ? null : chipBox(pin, pin.scoreWidth, g)
    if (score !== null && fits(score)) {
      placed.push(score)
      levels.set(pin.id, 'score')
      continue
    }
    levels.set(pin.id, 'dot')
  }
  return levels
}

/**
 * Who keeps a name first when two collide: the higher score, so the best
 * places stay named; a pin with no score after every scored one; then the
 * name and the id, so the choice holds still as the map moves.
 */
export function labelPriority(a: Pick<MapPin, 'id' | 'name' | 'score'>, b: Pick<MapPin, 'id' | 'name' | 'score'>): number {
  if (a.score !== b.score) {
    if (a.score === null) return 1
    if (b.score === null) return -1
    return b.score - a.score
  }
  return a.name.localeCompare(b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

import { fontStacks } from '../theme/fonts.js'

/** The weights `index.html` asks for. */
const FACES = [
  ...[400, 500, 600].map((weight) => `${weight} 16px ${fontStacks.body}`),
  ...[400, 500, 600, 700].map((weight) => `${weight} 16px ${fontStacks.display}`),
]

let ready = typeof document === 'undefined' || document.fonts === undefined
let loading: Promise<void> | null = null

/** Whether the app's faces have loaded or failed. True where there is nothing to load (the tests). */
export function fontsReady(): boolean {
  return ready
}

/**
 * Resolves once the app's faces have loaded or failed. Text laid out in the
 * fallback face wraps differently, so a stack drawn before then moves when
 * the real one arrives.
 */
export function whenFontsReady(): Promise<void> {
  if (ready) return Promise.resolve()
  loading ??= Promise.allSettled(FACES.map((face) => document.fonts.load(face))).then(() => {
    ready = true
  })
  return loading
}

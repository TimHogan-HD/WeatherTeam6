/**
 * How many requests this process has open at Open-Meteo at once, per host.
 *
 * Open-Meteo's free API holds a short queue per address and answers the rest 429
 * "Too many concurrent requests" straight away. Its maintainer put the queue at
 * five (open-meteo/open-meteo#1650, 2026-01-02); another project measured five
 * answered and the sixth refused, counted per host (zimmertr/bluebird#784,
 * 2026-10-21). `collect-runs` sent its 26 forecast requests together, so on
 * 2026-12-22 some were still refused after all four attempts.
 *
 * Four, not five: the count is per address, and a second instance of the
 * function, or another Vercel customer, can share ours. That is also why a
 * refusal is still retried.
 */
export const OPEN_METEO_SLOTS = 4

type Waiter = () => void
type Gate = { open: number; waiting: Waiter[] }

const gates = new Map<string, Gate>()

/**
 * The host to count a request against, or null for one with no such limit.
 *
 * Open-Meteo's dataset files (`/data/<dataset>/static/meta.json`) are not counted:
 * `fetchAvailability` read all 18 at once without a refusal before this limit
 * existed. In the queue, a few slow ones could keep the rest from being read
 * inside `METADATA_BUDGET_MS`, and an unread dataset refetches its model.
 */
export function limitedHost(url: string): string | null {
  const { hostname, pathname } = new URL(url)
  return hostname.endsWith('.open-meteo.com') && !pathname.startsWith('/data/') ? hostname : null
}

/**
 * Wait for a slot at `host`, first come first served. Returns the function that
 * gives it back, or null when none came free within `waitMs`.
 */
export async function takeSlot(host: string, waitMs: number): Promise<(() => void) | null> {
  const gate = gates.get(host) ?? { open: 0, waiting: [] }
  gates.set(host, gate)

  // The slot passes straight to the next in line, so `open` changes only when nobody waits.
  const release = (): void => {
    const next = gate.waiting.shift()
    if (next) next()
    else gate.open -= 1
  }

  if (gate.open < OPEN_METEO_SLOTS) {
    gate.open += 1
    return release
  }
  return new Promise((resolve) => {
    const waiter: Waiter = () => {
      clearTimeout(timer)
      resolve(release)
    }
    const timer = setTimeout(() => {
      gate.waiting.splice(gate.waiting.indexOf(waiter), 1)
      resolve(null)
    }, waitMs)
    gate.waiting.push(waiter)
  })
}

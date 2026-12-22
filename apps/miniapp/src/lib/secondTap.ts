/**
 * A delete that asks for a second tap, as a rule about time (UX-01, December
 * 2026 audit). The second tap lands where the first did, so without the first
 * limit one accidental double tap deleted a crag or a trip, and without the
 * second a tap thought better of stayed armed for as long as the screen was open.
 */

/** A tap this soon after the first is the same gesture, never a confirmation. */
export const SAME_GESTURE_MS = 600

/** How long the first tap stands before it has to be made again. */
export const ARMED_FOR_MS = 5_000

/** What a tap at `now` does, given when the button was armed (`null`: it is not). */
export function secondTapOutcome(armedAt: number | null, now: number): 'arm' | 'ignore' | 'confirm' {
  if (armedAt === null) return 'arm'
  const waited = now - armedAt
  // Checked on the clock as well as by the hook's timer: a phone that slept ran
  // no timers. A clock set back meanwhile proves nothing, so it arms again.
  if (waited < 0 || waited >= ARMED_FOR_MS) return 'arm'
  return waited < SAME_GESTURE_MS ? 'ignore' : 'confirm'
}

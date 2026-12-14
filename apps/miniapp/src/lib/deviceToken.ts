/**
 * This device's login-lane token (`AuthLoginResponse.device`).
 *
 * Not a credential: it signs nobody in. Sent with the next `POST /auth/login`,
 * it makes that attempt count apart from anyone guessing at the same username,
 * so a stranger cannot lock the owner out of their own phone
 * (`apps/api/src/lib/auth/loginThrottle.ts`). That is why it survives sign-out,
 * unlike the session token: a device that signed out is still the device that
 * signed in before.
 *
 * Storage can throw (Safari private mode); a device that cannot keep it just
 * signs in on the username's count, as before device tokens existed.
 */

const STORAGE_KEY = 'wt6.device.token'

export function getDeviceToken(): string | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    return raw !== null && raw !== '' ? raw : null
  } catch {
    return null
  }
}

/** Ignores anything but a non-empty string, so an older API's answer without one changes nothing. */
export function setDeviceToken(device: unknown): void {
  if (typeof device !== 'string' || device === '') return
  try {
    window.localStorage.setItem(STORAGE_KEY, device)
  } catch {
    // Nothing to do: the next sign-in counts under the username, as before.
  }
}

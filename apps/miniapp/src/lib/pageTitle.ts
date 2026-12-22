export const APP_NAME = 'WeatherTeam6'

/** The browser tab's title, and what a screen reader says on arriving: the screen, then the app. The app alone while the screen has no name yet. */
export function pageTitle(title: string | null): string {
  return title === null || title === '' || title === APP_NAME ? APP_NAME : `${title} · ${APP_NAME}`
}

/**
 * The part of a path whose change is a new screen. A trip's crags are picked
 * inside the trip, so moving between them is not an arrival.
 */
export function screenOf(pathname: string): string {
  return pathname.replace(/^(\/trips\/[^/]+)\/crag\/.*$/, '$1')
}

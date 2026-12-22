/**
 * Asks for the Preferences drawer from inside a page.
 *
 * An event rather than shared state: the drawer is in the site's header and the
 * button is in a page, neither contains the other, and a context spanning both
 * would exist only for this.
 */
export const PREFERENCES_EVENT = 'fusion-preferences-open'

export const openPreferences = (): void => {
  window.dispatchEvent(new Event(PREFERENCES_EVENT))
}

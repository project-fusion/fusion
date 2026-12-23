/**
 * Where this site lives, once.
 *
 * `robots.ts`, `sitemap.ts` and the `llms.txt` route all want it, and a copy
 * apiece is a chance for a move to be half made. Nothing here is
 * environment-dependent on purpose: a sitemap and a `.md` link are statements
 * about the published address, so they say the published address even when a
 * build is running on somebody's laptop.
 */
export const SITE = 'https://fusion.dev'

/**
 * The public contact address, once, and the `mailto:` built from it.
 *
 * The contact page alone needs it three ways, as the `href`, as the text inside
 * that link, and as the value a copy control puts on the clipboard, so a second
 * literal lets what a reader copies drift from what the link opens with nothing
 * to catch it. The one address the site publishes has already been found
 * refusing outside senders (269) and dropping mail entirely (283); a second
 * spelling is the one failure of it that is ours to prevent.
 */
export const EMAIL = 'hello@fusion.dev'

/** The contact address as a link target. */
export const MAILTO = `mailto:${EMAIL}`

/**
 * Where `/status` reads each service's state: the console's public status
 * route, which judges the uptime probes the console runs.
 */
export const STATUS_SOURCE = 'https://console.fusion.dev/v1/status'

/** Where `/status` and its feed read the incidents staff posted. */
export const INCIDENT_SOURCE = 'https://console.fusion.dev/v1/incidents'

/**
 * Where the browser sends an address for outage emails, and the secret in an
 * email's link: `subscribe`, `confirm` and `leave` under it.
 */
export const OUTAGE_EMAILS = 'https://console.fusion.dev/v1/outage-emails'

/**
 * The Fusion app, where a reader signs in and joins the waitlist for a new
 * workspace. Every action on the site that starts in a product leads here,
 * Folio's included: the launch plan has one app, at this address (the owner,
 * December 17, 2026, in place of folio.fusion.dev).
 */
export const APP = 'https://app.fusion.dev'

/** An absolute URL for a path this site serves. */
export const absolute = (path: string): string => `${SITE}${path === '/' ? '' : path}`

/**
 * Where to find us: the footer's links under the mark, and the home page's
 * structured data.
 *
 * **An empty `href` renders nothing**, so an account named before it exists can
 * sit here. Never guess the slug: a guessed `linkedin.com/company/...` is a link
 * to whoever does own it.
 */
export const SOCIALS = [
  { href: 'https://github.com/project-fusion', icon: 'github-logo', label: 'Fusion on GitHub' },
  {
    href: 'https://www.linkedin.com/company/fusiondotdev',
    icon: 'linkedin-logo',
    label: 'Fusion on LinkedIn',
  },
  { href: 'https://x.com/fusiondotdev', icon: 'x-logo', label: 'Fusion on X' },
] as const

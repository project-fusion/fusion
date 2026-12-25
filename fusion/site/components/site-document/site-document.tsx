import type { ReactNode } from 'react'
import { API_TIER_KEY } from '@/utils/api-tier/api-tier'
import { COLOR_MODE_KEY } from '@/utils/color-mode/color-mode'
import { MOTION_KEY } from '@/utils/motion/motion'
import { SITE_THEME_KEY, THEME_STYLE_ID, THEME_VERSION } from '@/utils/site-theme/site-theme'
import { INITIAL, SITE_BRAND } from '@/utils/theme-defaults/theme-defaults'

/**
 * Whether a kept theme is from before a control changed only what it names, and
 * holds colors nobody picked: `upgraded` in `site-theme.ts`, in the document's
 * script, so those colors do not show for a frame on the way out.
 */
const UNPICKED = `(t.version===3&&(!s.brand||(s.brand===${JSON.stringify(SITE_BRAND)}&&s.chromaScale===${INITIAL.chromaScale}&&s.radius!==${INITIAL.radius})))`

/** The faces `fonts.css` declares, in the order the page asks for them. */
const FACES = [
  '/fonts/geist-latin.woff2',
  '/fonts/fira-code-latin.woff2',
  '/fonts/funnel-display-latin.woff2',
]

/**
 * The document every page is drawn in: its language, its faces, and the
 * reader's saved appearance.
 *
 * **A component**, because two files draw a whole document: the root layout,
 * and `app/global-not-found.tsx`, which renders outside every layout. Each
 * imports the stylesheets itself.
 */
export function SiteDocument({ children }: { children: ReactNode }) {
  return (
    /* **`suppressHydrationWarning`, and only for this element.**
     *
     * The pre-paint script in `head` writes `data-color-mode` onto this element
     * before React hydrates, so React walks the tree and finds an attribute the
     * server never sent. That is a mismatch by its own definition and it says
     * so, on every load, for a difference that is the entire point of the
     * script: the attribute has to be there before the first paint, and
     * hydration happens after it.
     *
     * The flag is one level deep. It covers `html`'s own attributes and nothing
     * inside it, so a real mismatch anywhere in the page is still reported. It
     * is not a way of quieting hydration generally, and should not be copied to
     * an element that has no script writing to it before React arrives.
     */
    <html lang="en" suppressHydrationWarning>
      {/* biome-ignore lint/style/noHeadElement: the App Router's own form, drawn here for the root layout and the 404 */}
      <head>
        {/* **The preload written by hand, because `localFont` is not in use.**
            The faces live in `public/fonts` so the sandbox frame can name the
            same URL the site does, which costs the automatic preload. Without
            these the first paint is in the fallback stack and reflows when the
            faces land. `crossOrigin` is required rather than decorative: a font
            is fetched in CORS mode, so a preload without it is a second request
            rather than a warm cache entry. */}
        {FACES.map((href) => (
          <link
            as="font"
            crossOrigin="anonymous"
            href={href}
            key={href}
            rel="preload"
            type="font/woff2"
          />
        ))}

        {/*
         * *What the reader chose, applied before the first pixel.**
         *
         * Four things: the color mode, whether the light behind a page may
         * move, the tier of the API the Helix documentation shows, and the
         * theme they made in Preferences. One script, because they are one
         * concern: appearance restored from storage.
         *
         * **A plain script tag, which the browser runs as it reads the head.**
         * `next/script` with `beforeInteractive` puts the code in a queue that
         * Next's own script empties once it has loaded. On December 22, 2026
         * every page of the live site painted first and changed color 35 to 150
         * milliseconds later, on a computer slowed six times.
         *
         * Restoring either in an effect is not early enough: an effect runs
         * after the document has painted, and until then the page follows
         * `prefers-color-scheme` and the shipped palette. Everything on the
         * page survives a frame of that; the aura does not. It reads
         * `--helix-color-background` once on mount to decide which half of its
         * palette to draw, catches the wrong value, and renders a full-viewport
         * field at light-mode brightness under chrome that is already dark. The
         * palette has the same problem an order of magnitude wider: every color
         * on the page changing one frame in.
         */}
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: the text is built here from constants, and holds nothing a reader wrote
          dangerouslySetInnerHTML={{
            __html: `try{var d=document.documentElement;var m=localStorage.getItem(${JSON.stringify(COLOR_MODE_KEY)});if(m==='light'||m==='dark')d.dataset.colorMode=m;if(localStorage.getItem(${JSON.stringify(MOTION_KEY)})==='off')d.dataset.motion='off';var a=new URLSearchParams(location.search).get('tier');if(a!=='headless'&&a!=='styled')a=localStorage.getItem(${JSON.stringify(API_TIER_KEY)});if(a==='headless')d.dataset.apiTier='headless';var t=JSON.parse(localStorage.getItem(${JSON.stringify(SITE_THEME_KEY)})||'null');var s=t&&t.settings;if(s&&typeof t.css==='string'&&(t.version===${THEME_VERSION}||t.version===3)){var e=document.createElement('style');e.id=${JSON.stringify(THEME_STYLE_ID)};e.textContent=${UNPICKED}?':root:root{--helix-seed-radii:'+Number(s.radius)/100+'rem}':t.css;document.head.appendChild(e);if(s.brand&&!${UNPICKED})d.dataset.helixTheme=''}}catch(e){}`,
          }}
          id="site-appearance"
        />
        {/* **A page with scripts off shows its words.** React sends a page behind
            its loading state, in a hidden box that a script puts in place, so
            with none a reader had the loading mark and nothing else. */}
        <noscript>
          <style>
            {`[hidden][id^="S:"]{display:block!important}template[id^="B:"]~:not([id^="S:"]){display:none!important}`}
          </style>
        </noscript>
      </head>
      <body>{children}</body>
    </html>
  )
}

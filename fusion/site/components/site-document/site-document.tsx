import Script from 'next/script'
import type { ReactNode } from 'react'
import { API_TIER_KEY } from '@/utils/api-tier/api-tier'
import { COLOR_MODE_KEY } from '@/utils/color-mode/color-mode'
import { MOTION_KEY } from '@/utils/motion/motion'
import {
  BRAND_FLAG,
  SITE_THEME_KEY,
  THEME_STYLE_ID,
  THEME_VERSION,
} from '@/utils/site-theme/site-theme'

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
         * Three things: the color mode, whether the light behind a page may
         * move, and the palette they derived on the landing page. One script,
         * because they are one concern (appearance restored from storage), and because the second of two
         * `beforeInteractive` scripts is not emitted, measured: only the first
         * reached the document, so the palette silently never restored.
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
        <Script id="site-appearance" strategy="beforeInteractive">
          {`try{var d=document.documentElement;var m=localStorage.getItem(${JSON.stringify(COLOR_MODE_KEY)});if(m==='light'||m==='dark')d.dataset.colorMode=m;if(localStorage.getItem(${JSON.stringify(MOTION_KEY)})==='off')d.dataset.motion='off';var a=new URLSearchParams(location.search).get('tier');if(a!=='headless'&&a!=='styled')a=localStorage.getItem(${JSON.stringify(API_TIER_KEY)});if(a==='headless')d.dataset.apiTier='headless';var t=JSON.parse(localStorage.getItem(${JSON.stringify(SITE_THEME_KEY)})||'null');if(t&&t.version===${THEME_VERSION}&&typeof t.css==='string'){var e=document.createElement('style');e.id=${JSON.stringify(THEME_STYLE_ID)};e.textContent=t.css;document.head.appendChild(e);d.dataset.helixTheme='';if(t.settings&&t.settings.brand)d.dataset[${JSON.stringify(BRAND_FLAG)}]=''}}catch(e){}`}
        </Script>
      </head>
      <body>{children}</body>
    </html>
  )
}

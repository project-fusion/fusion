import { describe, expect, it } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { COLOR_MODE_KEY } from '@/utils/color-mode/color-mode'
import { SiteDocument } from './site-document'

describe('SiteDocument', () => {
  /* `next/script` with `beforeInteractive` leaves its code in a queue that
     runs once Next's own script has loaded, which is after the first paint. */
  it('restores a saved appearance with a script the browser runs in the head', () => {
    const html = renderToStaticMarkup(createElement(SiteDocument, null, 'page'))
    const head = html.slice(0, html.indexOf('</head>'))
    const script = head.match(/<script([^>]*)>(.*?)<\/script>/)

    expect(script?.[1]).toBe(' id="site-appearance"')
    expect(script?.[2]).toContain(`localStorage.getItem("${COLOR_MODE_KEY}")`)
  })
})

import type { HelixCursor } from '@fusion.dev/helix/cursor'
import type { HelixText } from '@fusion.dev/helix/text'
import { useCallback, useEffect, useRef } from 'react'
import './text.css'

export function Example() {
  const page = useRef<HTMLDivElement>(null)
  const words = useRef<HelixText>(null)
  const grace = useRef<HelixCursor>(null)
  const place = useRef(
    'The new ledger opens on Monday, and every invoice moves with it. Reports'.length,
  )

  // Stands in for an editor reporting where a person's caret is: after a letter.
  const put = useCallback(() => {
    const text = words.current?.firstChild
    if (!(text && page.current && grace.current)) {
      return
    }
    const range = document.createRange()
    range.setStart(text, place.current - 1)
    range.setEnd(text, place.current)
    const letter = range.getBoundingClientRect()
    const box = page.current.getBoundingClientRect()
    grace.current.lineHeight = letter.height
    grace.current.x = letter.right - box.left - page.current.clientLeft
    grace.current.y = letter.top - box.top - page.current.clientTop
  }, [])

  // Places it once the text is laid out, and again when its lines wrap anew or its font arrives.
  useEffect(() => {
    const watcher = new ResizeObserver(put)
    if (page.current) {
      watcher.observe(page.current)
    }
    document.fonts.addEventListener('loadingdone', put)
    return () => {
      watcher.disconnect()
      document.fonts.removeEventListener('loadingdone', put)
    }
  }, [put])

  const move = () => {
    const text = words.current?.textContent ?? ''
    const next = text.slice(place.current).search(/\S(?=\s|$)/)
    place.current = next < 0 ? 1 : place.current + next + 1
    put()
  }

  return (
    <helix-flex
      align-items="start"
      direction="column"
      gap="md"
    >
      <div
        className="page"
        ref={page}
      >
        <helix-text
          as="p"
          ref={words}
        >
          The new ledger opens on Monday, and every invoice moves with it. Reports keep their old
          names until the end of the quarter, so a saved link still opens the page it was made for.
        </helix-text>
        <helix-cursor
          caret
          name="Grace"
          ref={grace}
          series={4}
        ></helix-cursor>
      </div>

      <helix-button onClick={move}>Move to the next word</helix-button>
    </helix-flex>
  )
}

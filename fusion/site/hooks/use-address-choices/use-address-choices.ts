import { useCallback, useLayoutEffect, useRef, useState } from 'react'

/**
 * A page's filters and sort, kept in its address and read in the browser.
 *
 * **The page is built once and served from the cache**, so the server never sees
 * the address. The first render is the page at rest, which is what the server
 * drew, and a layout effect then reads what the address asked for, before the
 * browser paints that render. `ArrivingFilter` holds the grid out of sight until
 * then, for the time the server's own HTML is on the screen.
 *
 * `rest` is each choice where nobody has made one. A choice at rest leaves the
 * address, and the address changes in place, so choosing a filter adds nothing
 * to the way back.
 */
export function useAddressChoices<Choice extends string>(
  rest: Record<Choice, string>,
): [Record<Choice, string>, (choice: Choice, value: string) => void] {
  const resting = useRef(rest)
  const [choices, setChoices] = useState(rest)

  useLayoutEffect(() => {
    const asked = new URLSearchParams(window.location.search)
    const names = Object.keys(resting.current) as Choice[]
    const found = names.filter((name) => asked.get(name))
    if (found.length > 0) {
      setChoices((current) => ({
        ...current,
        ...Object.fromEntries(found.map((name) => [name, asked.get(name)])),
      }))
    }
    delete document.documentElement.dataset.arriving
  }, [])

  const choose = useCallback((choice: Choice, value: string): void => {
    setChoices((current) => ({ ...current, [choice]: value }))
    const next = new URLSearchParams(window.location.search)
    if (value && value !== resting.current[choice]) {
      next.set(choice, value)
    } else {
      next.delete(choice)
    }
    const search = next.toString()
    window.history.replaceState(
      null,
      '',
      search ? `${window.location.pathname}?${search}` : window.location.pathname,
    )
  }, [])

  return [choices, choose]
}

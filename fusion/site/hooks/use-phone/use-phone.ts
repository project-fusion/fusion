import { useEffect, useState } from 'react'

/**
 * Whether the window is narrower than 48rem, where the header's links move into
 * the Menu drawer, as a value React can render from.
 *
 * False on the server and on the first paint, then kept in step with the window.
 */
export function usePhone(): boolean {
  const [phone, setPhone] = useState(false)

  useEffect(() => {
    const query = matchMedia('(width < 48rem)')
    const sync = (): void => setPhone(query.matches)
    sync()
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])

  return phone
}

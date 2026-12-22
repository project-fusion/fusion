'use client'

import { useEffect, useState } from 'react'

/**
 * The publication date, with how long ago that was on hover.
 */
export function PublishedOn({ children, date }: { children: string; date: string }) {
  const [ago, setAgo] = useState<string>()

  useEffect(() => {
    const then = new Date(`${date}T00:00:00Z`).getTime()
    const days = Math.round((then - Date.now()) / 86_400_000)
    const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
    const [amount, unit]: [number, Intl.RelativeTimeFormatUnit] =
      Math.abs(days) < 31
        ? [days, 'day']
        : Math.abs(days) < 365
          ? [Math.round(days / 30), 'month']
          : [Math.round(days / 365), 'year']
    setAgo(format.format(amount, unit))
  }, [date])

  return (
    <time dateTime={date} title={ago}>
      {children}
    </time>
  )
}

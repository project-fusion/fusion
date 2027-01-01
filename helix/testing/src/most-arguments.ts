/**
 * The most arguments any one call took while `run` ran, of the calls a list is
 * usually spread into: `Math.min`, `Math.max`, and an array's `push`,
 * `unshift`, and `splice`.
 *
 * An engine limits how many arguments a call takes, about 125,000 in Chromium,
 * and a list spread into one throws past that. A spec hands its code some
 * hundreds of items and expects this to stay small, so it does not need a list
 * long enough to reach any engine's limit.
 */
export const mostArguments = async (run: () => unknown): Promise<number> => {
  let most = 0
  const held: Array<() => void> = []
  const watch = (owner: object, names: readonly string[]): void => {
    for (const name of names) {
      const had = Object.getOwnPropertyDescriptor(owner, name) as PropertyDescriptor
      const call = had.value as (...args: unknown[]) => unknown
      Object.defineProperty(owner, name, {
        ...had,
        value: function (this: unknown, ...args: unknown[]): unknown {
          if (args.length > most) {
            most = args.length
          }
          return call.apply(this, args)
        },
      })
      held[held.length] = () => Object.defineProperty(owner, name, had)
    }
  }
  watch(Math, ['max', 'min'])
  watch(Array.prototype, ['push', 'splice', 'unshift'])
  try {
    await run()
  } finally {
    for (const restore of held) {
      restore()
    }
  }
  return most
}

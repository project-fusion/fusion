/**
 * The steps a number field takes when `step` is not set, read off its format.
 *
 * React Aria's NumberField does not round a typed number to whole steps when
 * no step is given: it keeps the fraction the format shows. A field showing
 * dollars keeps cents, and one showing a percent steps by one percent.
 */

/**
 * The smallest amount a format shows, which is the grid a typed number is
 * rounded to when no `step` is set: `0.01` for a currency in dollars, `0.001`
 * for a plain decimal, and `0.01` for a whole percent, since a percent shows
 * the number a hundred times over.
 */
export const formatGrain = (locale: string, options: Intl.NumberFormatOptions): number => {
  const { maximumFractionDigits = 0 } = new Intl.NumberFormat(
    locale || undefined,
    options,
  ).resolvedOptions()
  const places = maximumFractionDigits + (options.style === 'percent' ? 2 : 0)
  return Number(`1e-${places}`)
}

/**
 * How far one press moves when no `step` is set: one percent for a percent,
 * as React Aria does, and one otherwise.
 */
export const strideOf = (options: Intl.NumberFormatOptions | undefined): number =>
  options?.style === 'percent' ? 0.01 : 1

/**
 * How many decimal places a number is written with.
 *
 * Read off the string rather than computed, because the question is about how
 * the consumer wrote the step and not about what the binary can represent.
 * `1e-7` is handled separately: its string form has no dot at all, so counting
 * after one would say zero and round every result to a whole number. A
 * fraction in front of the exponent, as in `1.5e-7`, adds its own places.
 */
export const decimals = (value: number): number => {
  const [mantissa = '', exponent = '0'] = String(value).split('e')
  return Math.max(0, (mantissa.split('.')[1] ?? '').length - Number(exponent))
}

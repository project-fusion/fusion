/**
 * How many levels a chart's value scale has room for, as arithmetic with no
 * element in it: the web's `PlotLevelsController` measures the plot and asks
 * this, and a phone's charts ask it of the box they were laid out in.
 */

/** The levels a chart aims for before its plot is measured, and the most it aims for after. */
export const RESTING_LEVELS = 5

/** The fewest levels a measured plot aims for: a scale needs two numbers to be read. */
const FEWEST_LEVELS = 2

/** How many lines of the axis' text each level has to itself. */
const LINES_PER_LEVEL = 2.5

/**
 * How many levels a plot this tall has room for, with `LINES_PER_LEVEL` lines
 * of text to each: never fewer than two, and never more than the five a chart
 * aims for before it is measured. Five where either length is unknown.
 *
 * @param height The plot's height, in pixels.
 * @param line The height of a line of the axis' text, in pixels.
 */
export const levelsThatFit = (height: number, line: number): number => {
  if (!(height > 0) || !(line > 0)) {
    return RESTING_LEVELS
  }
  const fit = Math.floor(height / (line * LINES_PER_LEVEL))
  return Math.min(RESTING_LEVELS, Math.max(FEWEST_LEVELS, fit))
}

/**
 * How many numbers this many characters wide stand side by side across a
 * plot this wide, with a line's space between each two. The first stands at
 * the start and the last at the end, so the plot holds one fewer gap than
 * numbers.
 *
 * @param width The plot's width, in pixels.
 * @param characters The widest number's length, in characters.
 * @param char The widest character of the numbers, in pixels.
 * @param line The height of a line of the numbers, which is the space kept between two.
 */
export const levelsAcross = (
  width: number,
  characters: number,
  char: number,
  line: number,
): number => Math.floor(width / (characters * char + line)) + 1

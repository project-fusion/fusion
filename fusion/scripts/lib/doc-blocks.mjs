/**
 * The code blocks of a docs page, so a check can run what the page tells a
 * reader to write instead of a copy that drifts from it.
 */

/**
 * The code block numbered `at` under a heading, or under the page's title where
 * `heading` is the title. A page that no longer has it is refused by name.
 */
export const blockUnder = (page, heading, at = 0) => {
  const blocks = []
  let current = ''
  let fence = null
  for (const line of page.split('\n')) {
    if (fence) {
      if (line === '```') {
        if (current === heading) {
          blocks.push(fence.join('\n'))
        }
        fence = null
      } else {
        fence.push(line)
      }
    } else if (line.startsWith('```')) {
      fence = []
    } else if (/^#{1,6} /.test(line)) {
      current = line.replace(/^#+ /, '')
    }
  }
  if (blocks[at] === undefined) {
    throw new Error(`The page has no code block ${at + 1} under "${heading}"`)
  }
  return blocks[at]
}

/** An example's statements, and the markup after them. */
export const splitMarkup = (block) => {
  const lines = block.split('\n')
  const start = lines.findIndex((line) => line.startsWith('<'))
  if (start === -1) {
    throw new Error('The example holds no markup')
  }
  return { code: lines.slice(0, start).join('\n').trim(), markup: lines.slice(start).join('\n') }
}

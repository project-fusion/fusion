import { mix, token, web } from '../style.js'
import { fragment } from '../table.js'

/**
 * The ring that turns before a collection's loading words, on the web: what
 * the shared collection state sheet holds, for a family whose table writes its
 * stylesheet. Taken in after the rule that draws the `loading` line.
 *
 * **Drawn before the words and in their ink**, so it has their size and wraps
 * with them. Where less motion is asked for it turns slowly and never stops,
 * since a still ring says nothing is happening. A phone draws the words alone.
 */
export default fragment('collection-loading', { parts: ['loading'] }, ({ keyframes, on, rule }) => [
  keyframes('helix-collection-turn', { to: { rotate: '1turn' } }),
  on({ before: 'loading' }, [
    web([
      rule({
        animation: ['helix-collection-turn', token('duration-turn'), 'linear', 'infinite'],
        blockSize: '1em',
        border: [token('border-thick'), 'solid', mix('currentColor', 18, 'transparent')],
        borderBlockStartColor: 'currentColor',
        borderRadius: token('radii-full'),
        boxSizing: 'border-box',
        content: '""',
        display: 'inline-block',
        inlineSize: '1em',
        marginInlineEnd: token('space-xs'),
        verticalAlign: '-0.125em',
      }),
      rule({ reducedMotion: true }, { animationDuration: token('duration-crawl') }),
    ]),
  ]),
])

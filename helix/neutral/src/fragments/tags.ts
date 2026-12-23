import { difference, quotient, token, web } from '../style.js'
import { fragment } from '../table.js'

/**
 * The row of tokens a field draws, and the count of those it folded: what the
 * shared tags sheet holds, for Combobox, Filter Input, Date Input, and Time Input.
 *
 * **The tokens stand in the field's own line**, `display: contents` on the web, so
 * they wrap with the text field. The field's frame and the tokens themselves stay
 * with each family. A phone's field lays its tags out in a row of its own.
 *
 * **Under `expandable` the count is a button** on the web, which a family with the
 * button's selector writes `:where(button)[part="rest"]`, as this does.
 */
export default fragment('tags', { parts: ['tags', 'rest'] }, ({ on, rule }) => [
  on('tags', [rule({ display: web('contents') })]),
  /* Written out: the field is where a removed tag's copy fades, so it is the box
     the copy is placed against, which the web's layout motion lays there. */
  on({ part: 'tags', selector: '[part="field"]:has([part="tags"])' }, [
    web([rule({ position: 'relative' })]),
  ]),
  /* Written out: the tokens hold the field's width, so nothing stands in for the words. */
  on(
    {
      part: 'tags',
      selector: ':host [part="field"]:has(> [part="tags"]):has(> [part="control"])::after',
    },
    [web([rule({ content: 'none' })])],
  ),
  on(
    {
      part: 'tags',
      selector: ':host [part="field"]:has(> [part="tags"]) > [part="control"]:not([type="file"])',
    },
    [web([rule({ contain: 'none' })])],
  ),
  /* Written out: zeroed at the weight of the rule under it, so the order decides. */
  on({ part: 'rest', selector: ':where(button)[part="rest"]' }, [
    web([rule({ all: 'unset', boxSizing: 'border-box' })]),
  ]),
  on('rest', [
    rule({
      alignSelf: 'center',
      color: token('color-foreground-muted'),
      flex: '0 0 auto',
      fontFamily: token('font-sans'),
      fontSize: token('text-xs'),
      fontWeight: token('weight-medium'),
      whiteSpace: 'nowrap',
    }),
  ]),
  /* Written out: only where it is a control, so a word that answers nothing does
     not invite a press. */
  on({ part: 'rest', selector: 'button[part="rest"]' }, [
    web([
      rule({
        borderRadius: token('radii-sm'),
        cursor: 'pointer',
        position: 'relative',
        transition: ['color', token('duration-feedback'), token('easing-feedback')],
      }),
    ]),
  ]),
  /* Written out: the count's button, whose press reaches `size-target` in a
     transparent box, so nothing drawn moves: "+2 Show all" pressed 14 by 18
     on touch (round 22). */
  on({ part: 'rest', selector: 'button[part="rest"]::after' }, [
    web([
      rule({
        content: '""',
        inset: quotient(difference(token('size-target'), '100%'), '-2'),
        position: 'absolute',
      }),
    ]),
  ]),
  on({ part: 'rest', selector: 'button[part="rest"]:hover' }, [
    web([rule({ color: token('color-foreground') })]),
  ]),
  on({ part: 'rest', selector: 'button[part="rest"]:focus-visible' }, [
    web([
      rule({
        outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
        outlineOffset: token('size-focus-offset'),
      }),
    ]),
  ]),
  on({ part: 'rest', selector: 'button[part="rest"] svg' }, [
    web([
      rule({
        blockSize: token('size-icon-tight'),
        flex: '0 0 auto',
        inlineSize: token('size-icon-tight'),
      }),
    ]),
  ]),
])

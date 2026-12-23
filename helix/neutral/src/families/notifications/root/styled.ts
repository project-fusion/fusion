import collectionError from '../../../fragments/collection-error.js'
import densitySm from '../../../fragments/density-sm.js'
import { oneOf } from '../../../render.js'
import { difference, native, product, quotient, sum, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Notifications' styled tier: a column of a header, a list that scrolls, and a
 * footer, so the mark-all control stays in view in a panel of a fixed height.
 *
 * **A feed is dense, and says so once.** It sets the control, checkbox, icon, tag,
 * and avatar sizes a step down for everything inside it, so a control put in a row
 * takes the row's height without being told.
 *
 * **Mark-all and the next page are chrome**, in the muted ink, since the primary color
 * is the unread mark's. **A page that could not be fetched** says so in the danger
 * ink, set as the empty line is.
 *
 * **A feed of boxes** takes away the rule under the header, which reads as a stray
 * line above a box, and stands the first box the same gap below it that falls
 * between the boxes.
 */
export default styles(
  root,
  {
    prefix: 'notifications',
    props: { separation: oneOf(['filled', 'outlined', 'plain']) },
    hooks: {
      errorColor: token('color-danger'),
      itemGap: token('space-xs'),
      maxBlockSize: 'none',
      moveDuration: null,
      moveEasing: null,
      paddingInline: token('space-lg'),
      rule: token('color-border'),
    },
    own: {
      collectionInsetBlock: null,
      collectionInsetInline: null,
    },
    stylesheet: 'notifications/root/notifications-root.generated.css',
  },
  ({ hook, include, on, own, rule }) => [
    include(densitySm),
    /* Rows slide to their new places, and a leaving row fades where it was, at
       the pace of a change that answers a hand. The list reads these from its
       script, so they are set here rather than read with a fallback, and a page
       setting either on the element wins over this rule. A phone moves nothing:
       its rows stand in their new places at once, and a leaving row goes. */
    on('host', [
      web([
        rule({
          '--notifications-move-duration': token('duration-normal'),
          '--notifications-move-easing': token('easing-standard'),
        }),
      ]),
    ]),
    on('host', [
      rule({
        '--helix-size-avatar': token('size-avatar-sm'),
        display: 'grid',
        maxBlockSize: hook.maxBlockSize,
        position: 'relative',
        web: { gridTemplateRows: 'auto minmax(0, 1fr) auto' },
      }),
      web([
        rule(
          { media: true },
          {
            '--notifications-media-column': sum(token('size-avatar'), token('space-sm')),
          },
        ),
        rule({ print: true }, { maxBlockSize: 'none' }),
      ]),
      native([rule({ flexDirection: 'column' })]),
    ]),
    on('header', [
      rule({
        alignItems: 'center',
        borderBlockEnd: [token('border-thin'), 'solid', hook.rule],
        display: 'flex',
        /* A long heading wraps the mark-all control under it, rather than past the edge. */
        flexWrap: 'wrap',
        gap: token('space-sm'),
        justifyContent: 'space-between',
        paddingBlock: token('space-sm'),
        paddingInline: hook.paddingInline,
      }),
      rule({ separation: ['filled', 'outlined'] }, { borderBlockEnd: 'none' }),
      native([rule({ flexDirection: 'row' })]),
      rule({ part: { 'data-empty': true } }, { display: 'none' }),
    ]),
    on('list', [
      /* Relative where a leaving row's copy fades, so the box the copy is placed
         against: the web's layout motion lays it there. */
      rule({ overflowY: 'auto', web: { position: 'relative' } }),
      /* Boxed, the gap stands before the first box and at the sides too. */
      rule(
        { separation: ['filled', 'outlined'] },
        { paddingBlockStart: hook.itemGap, paddingInline: hook.itemGap },
      ),
      web([rule({ print: true }, { overflowY: 'visible' })]),
      native([rule({ flexShrink: 1, minBlockSize: 0 })]),
    ]),
    on('footer', [
      rule({
        borderBlockStart: [token('border-thin'), 'solid', hook.rule],
        paddingBlock: token('space-sm'),
        paddingInline: hook.paddingInline,
      }),
      rule({ part: { 'data-empty': true } }, { display: 'none' }),
    ]),
    /* Boxed, the header and the footer keep their words over the boxes' own inset. */
    on(
      ['header', 'footer'],
      [
        rule(
          { separation: ['filled', 'outlined'] },
          { paddingInline: sum(hook.paddingInline, hook.itemGap) },
        ),
      ],
    ),
    on({ region: 'header', slotted: '*' }, [web([rule({ flex: [1, 1, 'min-content'] })])]),
    on({ part: 'list', selector: '::slotted(helix-notification:last-of-type)' }, [
      web([rule({ '--notifications-rule': 'transparent' })]),
    ]),
    on('mark-all', [
      rule({
        backgroundColor: 'transparent',
        border: '0',
        borderRadius: token('radii-sm'),
        color: token('color-foreground-muted'),
        flex: 'none',
        fontFamily: token('font-sans'),
        fontSize: token('text-sm'),
        paddingBlock: token('space-2xs'),
        paddingInline: token('space-2xs'),
        position: 'relative',
        transitionDuration: token('duration-feedback'),
        transitionProperty: 'color',
        transitionTimingFunction: token('easing-feedback'),
        web: { cursor: 'pointer', whiteSpace: 'nowrap' },
      }),
      rule({ hover: true }, { color: token('color-foreground') }),
      rule(
        { active: true },
        { backgroundColor: token('color-press'), color: token('color-foreground') },
      ),
      rule(
        { focusVisible: true },
        {
          outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
          outlineOffset: token('size-focus-offset'),
        },
      ),
      web([rule({ print: true }, { display: 'none' })]),
    ]),
    /* The press reaches `--helix-size-target`, in a transparent box, so nothing
       drawn moves. */
    on({ after: 'mark-all' }, [
      web([
        rule({
          content: '""',
          inset: quotient(difference(token('size-target'), '100%'), '-2'),
          position: 'absolute',
        }),
      ]),
    ]),
    on('more', [
      rule({
        backgroundColor: 'transparent',
        border: '0',
        borderBlockStart: [token('border-thin'), 'solid', token('color-border')],
        color: token('color-foreground-muted'),
        fontFamily: token('font-sans'),
        fontSize: token('text-sm'),
        inlineSize: '100%',
        paddingBlock: token('space-sm'),
        transitionDuration: token('duration-feedback'),
        transitionProperty: 'color',
        transitionTimingFunction: token('easing-feedback'),
        web: { cursor: 'pointer' },
      }),
      rule({ hover: true }, { color: token('color-foreground') }),
      rule(
        { focusVisible: true },
        {
          outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
          outlineOffset: product(token('size-focus-offset'), '-1'),
        },
      ),
      web([rule({ print: true }, { display: 'none' })]),
      native([
        rule({ alignItems: 'center' }),
        rule(
          { active: true, loading: false },
          { backgroundColor: token('color-press'), color: token('color-foreground') },
        ),
        rule({ loading: true }, { color: token('color-foreground-subtle') }),
      ]),
    ]),
    /* The wash "mark all" takes under a press, across the row. */
    on({ part: 'more', selector: '[part="more"]:active:not([aria-disabled="true"])' }, [
      web([rule({ backgroundColor: token('color-press'), color: token('color-foreground') })]),
    ]),
    /* While the next page is on its way, it keeps its place and its focus, and
       reads as resting, under a pointer as well. */
    on({ part: 'more', selector: '[part="more"][aria-disabled="true"]' }, [
      web([rule({ color: token('color-foreground-subtle'), cursor: 'default' })]),
    ]),
    on({ part: 'more', selector: '[part="more"][aria-disabled="true"]:hover' }, [
      web([rule({ color: token('color-foreground-subtle'), cursor: 'default' })]),
    ]),
    on(
      ['empty', 'loading'],
      [
        rule({
          own: {
            collectionInsetBlock: token('space-lg'),
            collectionInsetInline: token('space-md'),
          },
        }),
        native([
          rule({
            color: token('color-foreground-muted'),
            fontFamily: token('font-sans'),
            fontSize: token('text-sm'),
            margin: token('space-none'),
            paddingBlock: own.collectionInsetBlock,
            paddingInline: own.collectionInsetInline,
            textAlign: 'center',
          }),
        ]),
      ],
    ),
    include(collectionError),
    on('error', [rule({ color: hook.errorColor })]),
    /* What the `error` slot holds, such as a button that tries again, a step after the words. */
    on({ region: 'error', slotted: '*' }, [rule({ marginInlineStart: token('space-sm') })]),
  ],
)

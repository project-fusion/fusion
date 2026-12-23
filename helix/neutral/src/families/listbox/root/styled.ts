import collectionError from '../../../fragments/collection-error.js'
import collectionLoading from '../../../fragments/collection-loading.js'
import collectionState from '../../../fragments/collection-state.js'
import field from '../../../fragments/field.js'
import fieldStacked from '../../../fragments/field-stacked.js'
import printExact from '../../../fragments/print-exact.js'
import { oneOf } from '../../../render.js'
import { first, fn, native, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import listbox from './headless.js'

const ring = [token('size-focus-ring'), 'solid', token('color-focus-ring')] as const

/**
 * A list of options, in its styled tier.
 *
 * **The frame is the list and not the host**, so a filter that empties it leaves a
 * box with a message in it. **Square rows**, which run the full width of the box,
 * through the hook an option reads.
 *
 * **`surface`, and the rows are what decides it**: on a sunken fill a hovered row
 * came out lighter than the list it sits in.
 *
 * **Under `layout="grid"`, as many columns as fit**, each at least the hook's
 * width. A phone reads the same track list from the same hook, and a list of
 * `items` stays a stack.
 *
 * **Options showing stay and dim while a new set arrives**, since removing them
 * would move everything under the reader for as long as the request takes.
 */
export default styles(
  listbox,
  {
    prefix: 'listbox',
    hooks: {
      backgroundColor: token('color-surface'),
      bleed: token('space-row-bleed'),
      border: [token('border-thin'), 'solid', token('color-border')],
      columnMinInlineSize: '8rem',
      draggingOpacity: null,
      dropIndicatorColor: null,
      dropIndicatorSize: null,
      errorColor: token('color-danger'),
      maxBlockSize: '14rem',
    },
    own: {
      collectionInsetBlock: null,
      collectionInsetInline: null,
      fieldDisabledOpacity: null,
      fieldHintColor: null,
      optionBleed: null,
      optionPacked: null,
      optionTickStart: null,
    },
    props: { bleed: oneOf(['none']) },
    stylesheet: 'listbox/root/listbox-root.generated.css',
  },
  ({ hook, include, on, rule }) => {
    const columns = fn(
      'repeat',
      'auto-fill',
      fn('minmax', fn('min', hook.columnMinInlineSize, '100%'), '1fr'),
    )
    return [
      include(field),
      include(fieldStacked),
      include(collectionState),
      include(collectionError),
      on('host', [
        rule({
          display: 'flex',
          flexDirection: 'column',
          gap: token('space-2xs'),
          position: 'relative',
        }),
        rule(
          { formDisabled: true },
          {
            opacity: token('opacity-disabled'),
            own: { fieldDisabledOpacity: 1, fieldHintColor: token('color-foreground') },
          },
        ),
        /* As in a menu: the words stay on the field's column, and the fill
           reaches the bleed past them. Read by every option. */
        rule({ bleed: { not: 'none' } }, { own: { optionBleed: hook.bleed } }),
        /* In cells, the tick beside the words it marks: the words stop
           growing and the tick follows them. Read by every option. */
        rule(
          { layout: 'grid' },
          { own: { optionPacked: 0, optionTickStart: token('space-none') } },
        ),
      ]),
      on('items', [
        rule({
          '--option-radius': token('radii-none'),
          /* The highlight follows the pointer here, so a hovered row is the
             active row and draws the active wash. */
          '--option-hover-background-color': 'transparent',
          backgroundColor: hook.backgroundColor,
          border: hook.border,
          borderRadius: token('radii-sm'),
          display: 'flex',
          flexDirection: 'column',
          gap: token('space-none'),
          maxBlockSize: hook.maxBlockSize,
          overflowY: 'auto',
          paddingBlock: token('space-2xs'),
          paddingInline: token('space-none'),
        }),
        web([rule({ layout: 'grid' }, { display: 'grid', gridTemplateColumns: columns })]),
        rule(
          { focusVisible: true },
          { borderColor: token('color-focus-ring'), outline: ring, outlineOffset: 0 },
        ),
        rule(
          { invalid: true },
          { borderColor: token('color-danger'), outlineColor: token('color-danger') },
        ),
        rule({ formDisabled: true, platform: 'web' }, { cursor: 'not-allowed' }),
        /* Busy, the rows fade and the loading words do not. */
        native([rule({ loading: true }, { opacity: token('opacity-busy') })]),
        /* A phone's move draws on the option, and the web's reorder entry adopts a sheet. */
        native([
          rule({
            '--option-dragging-opacity': first(hook.draggingOpacity, 0.5),
            '--option-drop-color': first(hook.dropIndicatorColor, token('color-primary')),
            '--option-drop-size': first(hook.dropIndicatorSize, token('border-thick')),
          }),
        ]),
        /* A list of `items` scrolls in the list that windows it. */
        native([rule({ part: { 'data-windowed': true } }, { overflowY: 'visible' })]),
      ]),
      /* A phone's grid lays out one region, so the options stand in a part of their own. */
      on('options', [
        native([rule({ layout: 'grid' }, { display: 'grid', gridTemplateColumns: columns })]),
      ]),
      on(
        ['empty', 'loading'],
        [
          rule({
            own: {
              collectionInsetBlock: token('space-xs'),
              collectionInsetInline: token('space-xs'),
            },
          }),
        ],
      ),
      include(collectionLoading),
      /* Written out: the rows and what is passed in fade, and not the
         loading, empty or error words beside them. */
      on(
        {
          part: 'items',
          selector:
            ':host([loading]) [part="items"] > :not([part~="loading"], [part~="empty"], [part~="error"]),\n:host([loading]) ::slotted(:not([slot]))',
        },
        [web([rule({ opacity: token('opacity-busy') })])],
      ),
      on('error', [
        rule({
          color: hook.errorColor,
          padding: token('space-xs'),
        }),
      ]),
      /* What the `error` region holds, such as a button that tries again,
         sits a step after the words, as it does in Table. */
      on({ region: 'error', slotted: '*' }, [
        web([rule({ marginInlineStart: token('space-sm') })]),
      ]),
      on('filter-icon', [
        rule({
          alignItems: 'center',
          color: token('color-foreground-subtle'),
          display: 'inline-flex',
          flex: '0 0 auto',
        }),
      ]),
      on('filter-mark', [
        rule({
          '--icon-size': token('size-icon-tight'),
          blockSize: token('size-icon-tight'),
          inlineSize: token('size-icon-tight'),
        }),
      ]),
      on({ region: 'filter-icon', slotted: '*' }, [
        rule({
          '--icon-size': token('size-icon-tight'),
          blockSize: token('size-icon-tight'),
          inlineSize: token('size-icon-tight'),
        }),
      ]),
      on('search', [
        rule({
          alignItems: 'center',
          borderBlockEnd: [token('border-separator'), 'solid', token('color-border')],
          display: 'flex',
          gap: token('space-2xs'),
          padding: token('space-2xs'),
          paddingInlineStart: token('space-xs'),
        }),
      ]),
      on('search-field', [
        rule({
          web: { appearance: 'none' },
          backgroundColor: 'transparent',
          blockSize: token('size-control-tight'),
          border: 'none',
          boxSizing: 'border-box',
          color: token('color-foreground'),
          flex: '1 1 auto',
          fontFamily: token('font-sans'),
          fontSize: fn('max', token('text-field-min'), token('text-sm')),
          fontWeight: token('weight-medium'),
          inlineSize: '100%',
          minInlineSize: 0,
          paddingInline: token('space-xs'),
        }),
        rule({ focusVisible: true, platform: 'web' }, { outline: 'none' }),
      ]),
      on({ placeholder: 'search-field' }, [
        rule({ color: token('color-foreground-muted'), fontWeight: token('weight-regular') }),
      ]),
      /* The dictation button at the end of the field, a muted mark a pointer darkens. */
      on('voice', [
        web([
          rule({
            all: 'unset',
            '--icon-size': token('size-icon-tight'),
            alignItems: 'center',
            borderRadius: token('radii-sm'),
            boxSizing: 'border-box',
            color: token('color-foreground-muted'),
            cursor: 'pointer',
            display: 'flex',
            flex: '0 0 auto',
            justifyContent: 'center',
            minBlockSize: token('size-icon-loose'),
            minInlineSize: token('size-icon-loose'),
            transition: ['color', token('duration-feedback'), token('easing-feedback')],
          }),
          rule({ hover: true }, { color: token('color-foreground') }),
          rule(
            { focusVisible: true },
            { outline: ring, outlineOffset: token('size-focus-offset') },
          ),
        ]),
      ]),
      include(printExact),
    ]
  },
)

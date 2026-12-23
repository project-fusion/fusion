import legendMore from '../../../fragments/legend-more.js'
import printEconomy from '../../../fragments/print-economy.js'
import { oneOf } from '../../../render.js'
import {
  difference,
  fn,
  measured,
  mix,
  native,
  product,
  quotient,
  token,
  web,
} from '../../../style.js'
import { styles } from '../../../table.js'
import root from './headless.js'

/**
 * Legend's styled tier.
 *
 * **A wrapping row of names, each after a swatch of its series' color**, a
 * small rounded square, since a filled square is what a bar, an arc and a
 * line all have in common. `placement="start"` and `placement="end"` stack
 * the entries in a column, for a legend beside a chart, the swatch on the
 * side the chart is.
 *
 * **The swatches are drawn as the chart's marks are**: `emphasis`, or the
 * names `outlined` and `subtle` list, draws a swatch as an edge over a fill
 * faded toward the page or over a wash, and `material`, or the names `glass`
 * lists, thins it. A hidden series fades, and its swatch empties to an
 * outline in its own color.
 *
 * **Under `toggles` a name is a button that looks like the name it was**,
 * flush with the text, so turning it on does not move a legend already laid
 * out.
 *
 * **Web only:** the hover ink, printing, and forced colors.
 */
export default styles(
  root,
  {
    prefix: 'legend',
    hooks: {
      color: token('color-foreground-muted'),
      direction: 'row',
      entryGap: token('space-2xs'),
      /* The size of the chart's own words, as its axis ticks are. */
      findBackgroundColor: token('color-background'),
      fontSize: token('text-xs'),
      gap: token('space-sm'),
      hiddenOpacity: '0.56',
      moreColor: token('color-foreground'),
      panelBackgroundColor: token('color-surface-overlay'),
      panelSize: '18rem',
      swatchRadius: token('radii-sm'),
      swatchSize: token('space-sm'),
      swatchStroke: token('border-thick'),
    },
    own: {
      legendArea: null,
      legendFindFill: null,
      legendPanelFill: null,
      legendPanelSize: null,
      legendThrough: null,
    },
    props: {
      emphasis: oneOf(['outlined', 'solid', 'subtle']),
      glass: '',
      material: oneOf(['clear', 'frosted', 'glass']),
      outlined: '',
      placement: oneOf(['end', 'start']),
      subtle: '',
    },
    stylesheet: 'legend/root/legend-root.generated.css',
  },
  ({ hook, include, on, own, rule }) => {
    const series = measured('chart-series', token('color-primary'))
    const through = own.legendThrough(1)
    /* The series' color at the share material lets through, toward nothing. */
    const edge = [
      hook.swatchStroke,
      'solid',
      fn('color-mix', ['in', 'oklab'], [series, product(through, '100%')], 'transparent'),
    ]
    return [
      on('host', [rule({ display: 'block' })]),
      on('list', [
        rule({
          web: { listStyle: 'none' },
          display: 'flex',
          flexDirection: hook.direction,
          flexWrap: 'wrap',
          gap: hook.gap,
          margin: token('space-none'),
          padding: token('space-none'),
        }),
      ]),
      on('entry', [
        rule({
          alignItems: 'center',
          color: hook.color,
          display: 'flex',
          fontSize: hook.fontSize,
          gap: hook.entryGap,
          lineHeight: token('leading-tight'),
        }),
      ]),
      /* Beside a chart, the entries stack. */
      on('list', [
        rule([{ placement: 'start' }, { placement: 'end' }], { flexDirection: 'column' }),
      ]),
      on('entry', [rule({ placement: 'end' }, { flexDirection: 'row-reverse', textAlign: 'end' })]),
      /* The mark, on the entry, from the series it carries. */
      on({ before: 'entry' }, [
        rule({
          blockSize: hook.swatchSize,
          borderRadius: hook.swatchRadius,
          content: '""',
          flex: [0, 0, 'auto'],
          inlineSize: hook.swatchSize,
        }),
        rule({
          backgroundColor: fn(
            'color-mix',
            ['in', 'oklab'],
            [series, product(product(own.legendArea(1), through), '100%')],
            'transparent',
          ),
        }),
        /* A phone mixes at fixed shares, a share a custom property computes
           being no color a phone can read, so material does not thin a
           phone's swatch. */
        native([rule({ backgroundColor: series })]),
      ]),
      /* A hidden series' swatch empties to an outline in its own color, which
         an entry's emphasis still draws over, as the web's more particular
         rule does. */
      on({ before: 'entry' }, [
        rule(
          { also: { 'entry-hidden': true } },
          {
            backgroundColor: 'transparent',
            border: [hook.swatchStroke, 'solid', series],
          },
        ),
      ]),
      on({ before: 'entry' }, [
        /* The edge, and the fill stays under it. */
        rule([{ 'data-emphasis': 'outlined' }, { 'data-emphasis': false, emphasis: 'outlined' }], {
          backgroundColor: fn(
            'color-mix',
            ['in', 'oklab'],
            [mix(series, 60, token('color-background')), product(through, '100%')],
            'transparent',
          ),
          border: edge,
        }),
        native([
          rule(
            [{ 'data-emphasis': 'outlined' }, { 'data-emphasis': false, emphasis: 'outlined' }],
            {
              backgroundColor: mix(series, 60, token('color-background')),
              border: [hook.swatchStroke, 'solid', series],
            },
          ),
        ]),
        /* A wash under the same edge. */
        rule([{ 'data-emphasis': 'subtle' }, { 'data-emphasis': false, emphasis: 'subtle' }], {
          border: edge,
          own: { legendArea: '0.2' },
        }),
        native([
          rule([{ 'data-emphasis': 'subtle' }, { 'data-emphasis': false, emphasis: 'subtle' }], {
            backgroundColor: mix(series, 20, 'transparent'),
            border: [hook.swatchStroke, 'solid', series],
          }),
        ]),
        /* Glass thins whatever emphasis drew, and `clear`, glass's other
           name, thins it as much. */
        rule(
          [
            { 'data-material': 'glass' },
            { 'data-material': 'clear' },
            { 'data-material': false, material: 'glass' },
            { 'data-material': false, material: 'clear' },
          ],
          { own: { legendThrough: token('material-glass-opacity') } },
        ),
        rule(
          { 'data-material': false, material: 'frosted' },
          { own: { legendThrough: token('material-frosted-opacity') } },
        ),
      ]),
      /* Under `toggles` a name is a button, and it looks like the name it was. */
      on('toggle', [
        rule({
          web: { all: 'unset', cursor: 'pointer' },
          borderRadius: token('radii-sm'),
          boxSizing: 'border-box',
          position: 'relative',
        }),
        rule(
          { focusVisible: true },
          {
            outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
            outlineOffset: token('size-focus-offset'),
          },
        ),
        web([rule({ canHover: true, hover: true }, { color: token('color-foreground') })]),
      ]),
      /* The press reaches `--helix-size-target`, 24 under a mouse and 44 on a
         touch screen, in a transparent box, so nothing drawn moves: a series
         toggle pressed 14 tall. */
      on({ after: 'toggle' }, [
        web([
          rule({
            content: '""',
            inset: quotient(difference(token('size-target'), '100%'), '-2'),
            position: 'absolute',
          }),
        ]),
      ]),
      /* A press washes the swatch and the name together, with the same step past
         both ends, and moves nothing. The swatch is the entry's, outside the
         button, so the entry draws it. A phone washes the name, which is the
         button there. */
      on({ part: 'entry', selector: '[part~="entry"]:has([part="toggle"]:active)' }, [
        web([
          rule({
            backgroundColor: token('color-press'),
            borderRadius: token('radii-sm'),
            boxShadow: [0, 0, 0, token('space-2xs'), token('color-press')],
          }),
        ]),
      ]),
      on('toggle', [native([rule({ active: true }, { backgroundColor: token('color-press') })])]),
      /* A hidden series fades, and its swatch empties to an outline. */
      on('entry', [rule({ also: { 'entry-hidden': true } }, { opacity: hook.hiddenOpacity })]),
      include(printEconomy),
      /* The shared panel, handed the legend's hooks. */
      on('host', [
        web([
          rule({
            own: {
              legendFindFill: hook.findBackgroundColor,
              legendPanelFill: hook.panelBackgroundColor,
              legendPanelSize: hook.panelSize,
            },
          }),
        ]),
      ]),
      include(legendMore),
      /* **`overflow="more"`: the entries that fit, then "+N more".** The list
         still wraps, and the headless tier hides what does not fit in `lines`
         lines, so the line holds whole entries and the button always lands on the
         last one. */
      on('more', [
        web([
          rule({
            all: 'unset',
            borderRadius: token('radii-sm'),
            boxSizing: 'border-box',
            color: hook.moreColor,
            cursor: 'pointer',
            fontSize: hook.fontSize,
            fontVariantNumeric: 'tabular-nums',
            fontWeight: token('weight-medium'),
            lineHeight: token('leading-tight'),
            position: 'relative',
            whiteSpace: 'nowrap',
          }),
          rule(
            { focusVisible: true },
            {
              outline: [token('size-focus-ring'), 'solid', token('color-focus-ring')],
              outlineOffset: token('size-focus-offset'),
            },
          ),
          rule(
            { canHover: true, hover: true },
            { textDecoration: 'underline', textUnderlineOffset: '0.2em' },
          ),
        ]),
      ]),
      /* The target a finger needs, as a toggle has, without moving the line. */
      on({ after: 'more' }, [
        web([
          rule({
            content: '""',
            inset: quotient(difference(token('size-target'), '100%'), '-2'),
            position: 'absolute',
          }),
        ]),
      ]),
      on('more-item', [web([rule({ alignItems: 'center', display: 'flex' })])]),
      on('more-entry', [
        web([
          rule({ gap: token('space-xs') }),
          rule({ active: true }, { backgroundColor: token('color-press') }),
        ]),
      ]),
      on('more-swatch', [
        web([
          rule({
            backgroundColor: measured('chart-series'),
            blockSize: hook.swatchSize,
            borderRadius: hook.swatchRadius,
            inlineSize: hook.swatchSize,
          }),
        ]),
      ]),
      on({ part: 'more-swatch', selector: '[part~="more-entry-hidden"] [part="more-swatch"]' }, [
        web([
          rule({
            backgroundColor: 'transparent',
            border: [hook.swatchStroke, 'solid', measured('chart-series')],
            boxSizing: 'border-box',
          }),
        ]),
      ]),
      /* An entry past the lines, and "+N more" while everything fits, take no
         room. */
      on(['entry', 'more-item'], [web([rule({ part: { hidden: true } }, { display: 'none' })])]),
      on({ before: 'entry' }, [
        web([
          rule(
            { forcedColors: true },
            {
              forcedColorAdjust: 'none',
              outline: [token('border-thin'), 'solid', 'CanvasText'],
              outlineOffset: product(token('border-thin'), '-1'),
            },
          ),
        ]),
      ]),
    ]
  },
)

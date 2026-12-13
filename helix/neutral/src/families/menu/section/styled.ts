import { inherited, native, sum, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import section from './headless.js'

/**
 * A menu section's styled tier. Its hooks are
 * the menu's, `--menu-*`.
 *
 * **A section decides its own leading column**, so a section of plain rows
 * under a section of icons starts its labels at the row's edge. Its heading
 * is the menu's small type, a step quieter than the rows, starting where
 * their labels start.
 */
export default styles(
  section,
  {
    prefix: 'menu',
    hooks: {
      sectionHeadingColor: token('color-foreground-muted'),
    },
    own: { menuSectionHeading: null },
    stylesheet: 'menu/section/menu-section.generated.css',
  },
  ({ hook, on, own, rule }) => [
    on('host', [
      rule({ '--menu-item-start': '0px', display: 'block' }),
      web([
        rule({ start: true }, { '--menu-item-start': sum(token('size-icon'), token('space-xs')) }),
      ]),
      native([
        rule(
          { started: true },
          { '--menu-item-start': sum(token('size-icon'), token('space-xs')) },
        ),
      ]),
    ]),
    /* The menu's small type, a step quieter than the rows.

       **It starts where its rows' labels start**: the row's inset, which is
       the field's at every density with or without `bleed`, and past the
       leading column where the section holds one open, so the heading lines
       up with the words rather than with the icons. At `space-sm` it stood 4
       pixels right of its rows at `sm` and 4 left at `lg` (December 13,
       2026). */
    on('heading', [
      rule({
        color: hook.sectionHeadingColor,
        fontSize: token('text-xs'),
        fontWeight: token('weight-medium'),
        lineHeight: token('leading-normal'),
        paddingBlock: [token('space-xs'), token('space-2xs')],
        paddingInline: [
          sum(token('space-field'), inherited('menu-item-start', '0px')),
          token('space-sm'),
        ],
        userSelect: 'none',
      }),
      /* A phone's heading stands down on a page below the top, where its
         rows are not, as the web's section draws nothing there. */
      native([rule({ display: own.menuSectionHeading('flex') })]),
    ]),
  ],
)

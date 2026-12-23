import { native, sum, token, web } from '../../../style.js'
import { styles } from '../../../table.js'
import section from './headless.js'

/**
 * A menu section's styled tier. Its hooks are
 * the menu's, `--menu-*`.
 *
 * **A section decides its own leading column**, so a section of plain rows
 * under a section of icons starts its labels at the row's edge. Its heading
 * is the menu's small type, a step quieter than the rows, starting at the
 * rows' inset.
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

       **It starts at the row's inset**, level with its rows' icons or tiles,
       and never past the leading column: a heading names the group it opens, so
       it lines up with the group's left edge, not with the words (the owner,
       December 14, 2026, reversing December 13's indent). The inset is the
       field's at every density, with or without `bleed`. */
    on('heading', [
      rule({
        color: hook.sectionHeadingColor,
        fontSize: token('text-xs'),
        fontWeight: token('weight-medium'),
        lineHeight: token('leading-normal'),
        paddingBlock: [token('space-xs'), token('space-2xs')],
        paddingInline: [token('space-field'), token('space-sm')],
        userSelect: 'none',
      }),
      /* **The section that opens the menu sits as close under its top as a row.**
         The heading's own step above stacked on the surface's padding, so a menu
         that opens on a section started its heading a step lower than a menu that
         opens on a row starts a row's words, 13 pixels down (the owner, December
         17, 2026). Only the first: a later section's step above is what parts it
         from the rows before. */
      rule({ leading: true }, { paddingBlockStart: token('space-2xs') }),
      /* A phone's heading stands down on a page below the top, where its
         rows are not, as the web's section draws nothing there. */
      native([rule({ display: own.menuSectionHeading('flex') })]),
    ]),
  ],
)

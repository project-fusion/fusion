import { difference, quotient, token, web } from '../style.js'
import { fragment } from '../table.js'

/**
 * Time Picker's presses: the box Now's press reaches, and the presses a
 * read-only picker refuses. Time Picker's table takes it in last.
 *
 * **Read-only, drawn as a read-only field is**, the one treatment every
 * control takes. The list keeps its edge and drops its surface, flush
 * with its ground. No pointer cursor and no press wash, since the picker
 * refuses the press. The highlight still follows the pointer: it is the
 * list's current row, which the arrow keys move too.
 */
export default fragment(
  'time-picker-press',
  { parts: ['list', 'now', 'option'], own: { optionPress: null }, props: ['readonly'] },
  ({ on, rule }) => [
    /* The press reaches `--helix-size-target`, in a transparent box, so
       nothing drawn moves: Now was 32 tall to a finger. */
    on({ after: 'now' }, [
      web([
        rule({
          content: '""',
          inset: quotient(difference(token('size-target'), '100%'), '-2'),
          position: 'absolute',
        }),
      ]),
    ]),
    on('list', [rule({ readonly: true }, { backgroundColor: 'transparent' })]),
    on({ part: 'option', selector: ':host([readonly]) [part~="option"]' }, [
      web([rule({ own: { optionPress: 'transparent' } })]),
    ]),
    on({ part: 'option', selector: ':host([readonly]) [part~="option"]::part(item)' }, [
      web([rule({ cursor: 'default' })]),
    ]),
    /* **The chosen time on a wheel, and the ends of a range in the list, are a
       ring at the read-only edge**, as Date Picker's chosen day is when
       read-only: the fill drops to the ground and a ring of
       `color-border-readonly` marks it, in the foreground ink (the owner's
       call, December 9, 2026). A single time in the list keeps its tick,
       which is ink already. */
    on(
      {
        part: 'option',
        selector:
          ':host([readonly]) [part="column"] [part~="option"]:state(selected)::part(label), :host([readonly][mode="range"]) [part~="option"]:state(selected)::part(item)',
      },
      [
        web([
          rule({
            backgroundColor: 'transparent',
            boxShadow: ['inset', 0, 0, 0, token('border-thick'), token('color-border-readonly')],
            color: token('color-foreground'),
          }),
        ]),
      ],
    ),
  ],
)

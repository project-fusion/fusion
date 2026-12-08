# The class comment

"JSDoc contract" in `helix/CONVENTIONS.md` has every rule. This is the block a
family root writes, with the tags in the order `fusion x prose`'s `tag-order`
holds, one blank line between groups:

```ts
/**
 * @summary <One sentence: what it is.>
 *
 * @description
 * <What a reader needs beyond the summary, and never the summary again.>
 *
 * @since <the next minor version>
 * @status experimental
 * @category <the gallery category, on a root only>
 * @aliases <Other names, comma separated, where there are any>
 * @use <A situation it is for.>
 * @instead <family> - <The situation that family is for.>
 * @anatomy <part>, <slot>, <csspart>?
 * @practice {<example slug>} <A rule.> - <Why it holds.>
 * @documentation https://fusion.dev/design/components/<family>
 *
 * @slot - <The default slot.>
 * @slot <name> - <A named slot.>
 *
 * @event {Helix<Verb>Event} helix-<verb> - <When it fires, and whether it is cancelable.>
 *
 * @csspart <name> - <What it draws.>
 *
 * @cssproperty --<family>-<name> - <What it sets.>
 */
```

- `@since`, `@status`, `@documentation`, and a description (or `@summary`)
  are required. `helix component`'s `conventions` rule fails `check:cli`
  without them.
- `@category` is on a family root, never on a part.
- `@use`, `@instead`, and `@practice` take three lines each at most, and both
  roots write the same lines. `helix component`'s `guidance` rule checks the
  counts, that each `@instead` names a real family, that each `@anatomy` name
  is one the family publishes, and that the two roots agree.
- `@slot`, `@event`, `@csspart`, `@cssproperty`, and `@cssstate` sort by name
  inside their group, the default slot first.
- Each event name is `helix-<verb>`, lowercase. A change is requested with a
  cancelable `helix-before-change`, `helix-before-check`, `helix-before-open`,
  or `helix-before-close`, and announced with the native event.
- `bun run fix:tag-order` puts the tags in order.

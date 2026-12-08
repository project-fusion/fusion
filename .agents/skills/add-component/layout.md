# The files of a family

`<family>` is the slug and `<part>` each part, `root` first. `Family` and
`Part` are the same names in PascalCase. Kbd (`helix/headless/src/kbd`,
`helix/styled/src/kbd`) is a small family with every kind of file.

## Headless tier, `helix/headless/src/<family>/`

| Path | Holds |
|---|---|
| `<part>/<family>-<part>.ts` | `HelixHeadless<Family><Part>`, tag `helix-headless-<family>-<part>`: structure, ARIA, slots, `part="…"` on every structural element, events. No CSS and no tokens |
| `<part>/<family>-<part>.dom.spec.ts` | behavior after hydration, in happy-dom |
| `<part>/<family>-<part>.ssr.spec.ts` | the server output carries the right state, in Lit SSR |
| `events/<event>.ts` | one event class, with `static readonly eventName` |
| `events/details.ts` | the detail types |
| `events/index.ts` | exports each class, adds it to `registry`, which types `HTMLElementEventMap` and registers the name with core |
| `index.ts` | `export * from './<part>/<family>-<part>.js'` for each part |
| `.examples/preview.html`, `.examples/preview.tsx`, `.examples/preview.css` | the headline example, against the plain gray sheet |

The two spec kinds cannot share a process, which is why their names differ.
An event more than one family sends goes in `helix/core/src/events/`.

Add `export * from './<family>/index.js'` to `helix/headless/src/index.ts`,
in alphabetical order.

## Styled tier, `helix/styled/src/<family>/`

| Path | Holds |
|---|---|
| `<part>/<family>-<part>.ts` | `Helix<Family><Part>` extending the headless class, tag `helix-<family>-<part>`, `static override styles: CSSResultGroup = styles` |
| `<part>/<family>-<part>.css` | the sheet, imported as `./<family>-<part>.css.js`, which the build writes |
| `<part>/<family>-examples.dom.spec.ts` | each example renders and does what it shows |
| `index.ts` | each part, plus `export { HelixThingEvent, type ThingDetail } from '@fusion.dev/helix-headless/<family>/events'` for each headless event, since the styled tier does not forward headless |
| `.examples/<slug>.html`, `.examples/<slug>.tsx`, `.examples/<slug>.css` | `preview` first, then one pair for each named variant, each with its own sheet |

Add `export * from './<family>/index.js'` to `helix/styled/src/index.ts`, in
alphabetical order. A styled-only event goes in
`helix/styled/src/<family>/events/`, and the family's `index.ts` adds
`export * from './events/index.js'`.

## Hooks and tokens

A hook is read in the sheet with a semantic token as its fallback:

```css
padding: var(--card-padding, var(--helix-space-md));
```

## Numbers and times

A numeric attribute reads through core's `numberConverter('name', default)`,
and one in milliseconds through `timeConverter`, which also takes `0.3s`. A
value that is not a number then keeps the default.

## A child from another family

The family's entry registers its own parts and every element it renders in
its own shadow root. An element the page writes in light DOM that belongs to
another family, such as `<helix-option>` inside a Select, is the page's import:
the container calls core's `auditChildren` with the child's tag and entry. A
helper shared with the child's family is imported from a module that
registers nothing, such as `option/among.ts`.

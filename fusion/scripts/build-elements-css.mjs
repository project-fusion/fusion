#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { root } from '@fusion.dev/scripts/workspace'

/**
 * Generates the light-DOM stylesheet that hides elements until they upgrade.
 *
 * A custom element is an inline, unstyled box until its definition loads. Its
 * light-DOM children render immediately in document order, so a card arrives as
 * a run of unstyled text and then snaps into a card. `:not(:defined)` covers
 * that window.
 *
 * The tag list is read from the source rather than from the manifest, because
 * the manifest is written by `analyze`, which runs inside `build`, and this has
 * to be available before it.
 *
 * CSS has no way to select "any custom element", and a bare `:not(:defined)`
 * rule also catches elements this package does not own, including Next's dev
 * overlay. So the tags are enumerated.
 */
const TAG = /@customElement\(\s*['"]([a-z][a-z0-9]*(?:-[a-z0-9]+)+)['"]\s*\)/g

/**
 * Every element source under a directory, the specs left out, and so are the
 * two kinds of module a generator writes there.
 *
 * **Read, they were the reason a build did not restore.** `styles` writes each
 * `.css.ts` and `element-events` writes its `.generated.ts` beside the sources,
 * and neither can hold a `@customElement`. Hashed as inputs they moved this
 * task's key between a clean checkout, where this runs before them, and every
 * run after, so a build restored on CI missed here and rebuilt every package
 * above `helix-styles`. `turbo.json` leaves them out of `inputs` for the same
 * reason, and the two lists have to agree.
 */
const walk = (dir) =>
  readdirSync(dir, { recursive: true })
    .filter(
      (entry) =>
        entry.endsWith('.ts') &&
        !entry.endsWith('.spec.ts') &&
        !entry.endsWith('.css.ts') &&
        !entry.endsWith('.generated.ts'),
    )
    .map((entry) => join(dir, entry))

/* Two packages, because the tags and the stylesheet no longer live together:
   the list is a fact about the element package, and the rule belongs with the
   rest of the base layer, which is what `@fusion.dev/helix-styles/helix.css` is.

   Resolved from this file rather than taken as arguments, the way the two
   generators beside it already do. A path in a `package.json` script is a path
   out of that package, which `fusion x workspace`'s `reaching` rule reads and is
   right to; and the answer here is not a caller's to give, there being exactly
   one element package and one style package. */
const source = join(root, 'helix/styled')
const target = join(root, 'helix/styles')
const tags = new Set()

for (const file of walk(join(source, 'src'))) {
  for (const match of readFileSync(file, 'utf8').matchAll(TAG)) {
    tags.add(match[1])
  }
}

const sorted = [...tags].sort()
const selector = sorted.map((tag) => `${tag}:not(:defined)`).join(',\n')
/* Every tag, whether or not it has an `align` of its own. A component without
   one never matches, and the point is that a component that gains one later is
   already covered. */
const aligned = sorted.map((tag) => `${tag}[align]`).join(',\n')

/* **`visibility` keeps a box, and for these the box is the wrong one.** An
   element waiting for its definition is laid out by its light-DOM children, so
   a closed menu takes the height of every item it holds, a tooltip the width of
   its words, and a dialog the whole of its content, inline where it was
   written. Each gives that room back when it upgrades and everything after it
   moves. Measured in a Next.js app: a sidebar holding three menus, a tooltip
   and a closed palette scored a layout shift of 0.05 on every cold load, all of
   it from these.

   So each takes the box it will have. What sits in the top layer or floats over
   the page takes no room, open or not, because upgrading takes it out of the
   flow either way. The icon button takes the square its stylesheet draws, so a
   toolbar is its final width before a definition lands.

   A tooltip and a badge wrap what they describe, and take the display they
   have once upgraded: a tooltip none of its own, a badge a flex box. As inline
   boxes they stood 45 pixels around a 40 pixel button, from the line's strut,
   and a rail of buttons under them moved up 5 pixels a button as they arrived.

   Here rather than beside each component, for the reason the table rules below
   are: the selector reaches the component's light DOM, which no component
   stylesheet can. A tag that stops existing fails the build rather than leaving
   a rule that matches nothing. */
const PENDING = [
  {
    rule: 'display: none;',
    select: (tag) => `${tag}:not(:defined)`,
    tags: ['helix-dialog', 'helix-drawer'],
  },
  /* A palette drawn `inline` stands in the page, so only the one in a dialog. */
  {
    rule: 'display: none;',
    select: (tag) => `${tag}:not(:defined):not([inline])`,
    tags: ['helix-command'],
  },
  {
    rule: 'display: none;',
    select: (tag) => `${tag}:not(:defined) > :not([slot="trigger"])`,
    tags: ['helix-megamenu', 'helix-menu', 'helix-popover', 'helix-speed-dial'],
  },
  {
    rule: 'display: none;',
    select: (tag) => `${tag}:not(:defined) > [slot="content"]`,
    tags: ['helix-tooltip'],
  },
  {
    rule: 'display: contents;',
    select: (tag) => `${tag}:not(:defined)`,
    tags: ['helix-tooltip'],
  },
  {
    rule: 'display: inline-flex;',
    select: (tag) => `${tag}:not(:defined)`,
    tags: ['helix-badge'],
  },
  {
    rule: `block-size: var(--icon-button-size, var(--helix-size-control));
  display: inline-flex;
  inline-size: var(--icon-button-size, var(--helix-size-control));
  overflow: hidden;`,
    select: (tag) => `${tag}:not(:defined)`,
    tags: ['helix-icon-button'],
  },
  /* An icon has no content of its own to hold a place with, so a name set
     beside one moved by the icon's width when it arrived: the site's wordmark
     painted without its mark and slid 24 pixels (round 17). Its own box, from
     the hook it is sized by. */
  {
    rule: `block-size: var(--icon-size, var(--helix-size-icon));
  display: inline-flex;
  flex: 0 0 auto;
  inline-size: var(--icon-size, var(--helix-size-icon));`,
    select: (tag) => `${tag}:not(:defined):not([auto-width])`,
    tags: ['helix-icon'],
  },
  /* A header is one row at rest, folded or not, and its regions laid out
     unstyled stood 94 pixels tall: every page under one jumped 63 pixels up
     when it arrived (round 17). The row's height and its rule, in a box that
     shows nothing past them. */
  {
    rule: `block-size: var(--app-header-block-size, var(--helix-size-header));
  border-block-end: var(--helix-border-thin) solid transparent;
  box-sizing: content-box;
  display: block;
  overflow: hidden;`,
    select: (tag) => `${tag}:not(:defined)`,
    tags: ['helix-app-header'],
  },
  /* **A code block takes its lines, its padding and its header.** Its light DOM
     is the highlighted source, newlines included, so the lines are counted by
     `white-space: pre` at the block's own face, size and leading. The padding and
     the borders are the block part's, and a labeled block adds the header with
     its copy button, which supplies the block's top border. Unstyled it stood
     18px tall and grew to 87 when it upgraded, a layout shift of 0.07 on the
     installation guide (December 8, 2026). Measured after: 86.5px before and
     after at 1440, 90.5 at 390 under a coarse pointer. */
  {
    rule: `--_code-block-header-inset: var(--helix-space-2xs);
  border-block: var(--helix-border-thin) solid transparent;
  display: block;
  font-family: var(--code-block-font-family, var(--helix-font-mono));
  font-size: var(--code-block-font-size, var(--helix-text-sm));
  line-height: var(--code-block-line-height, var(--helix-leading-normal));
  overflow: hidden;
  padding-block: var(--helix-space-sm);
  white-space: pre;`,
    select: (tag) => `${tag}:not(:defined)`,
    tags: ['helix-code-block'],
  },
  {
    rule: `border-block-start-width: 0;
  padding-block-start: calc(
    var(--helix-space-sm) + var(--helix-size-control-sm) + 2 * var(--_code-block-header-inset) +
      2 * var(--helix-border-thin)
  );`,
    select: (tag) => `${tag}:not(:defined)[label]:not([no-copy])`,
    tags: ['helix-code-block'],
  },
  /* **A map, a graph and a canvas take their region's height.** Each host is
     `display: contents` and draws a region `--map-block-size` (24rem),
     `--graph-block-size` (32rem) or `--canvas-block-size` (30rem) tall, so
     before it upgrades the box is its markers' and nodes' light DOM, one line
     tall. Measured on fusion.dev on December 8, 2026: the Maps hero stood 28
     pixels tall until the map arrived and pushed the page 727 pixels down,
     a layout shift of 0.48 at 1440 and 0.42 at 768. Positioned, so a snapshot
     the server drew covers the box it will cover once the map has upgraded. */
  {
    rule: `block-size: var(--map-block-size, 24rem);
  box-sizing: border-box;
  display: block;
  overflow: hidden;
  position: relative;`,
    select: (tag) => `${tag}:not(:defined):not([fill])`,
    tags: ['helix-map'],
  },
  /* A map that fills its container covers it and takes no room of its own. */
  {
    rule: `display: block;
  inset: 0;
  overflow: hidden;
  position: absolute;`,
    select: (tag) => `${tag}:not(:defined)[fill]`,
    tags: ['helix-map'],
  },
  /* **The snapshot is the map until the map has drawn**, which is the reason a
     server draws one: hidden with the rest of the undefined element, the
     page showed an empty box where it had a picture of the map. */
  {
    rule: 'visibility: visible;',
    select: (tag) => `${tag}:not(:defined) > [data-helix-map-snapshot]`,
    tags: ['helix-map'],
  },
  {
    rule: `block-size: var(--graph-block-size, 32rem);
  box-sizing: border-box;
  display: block;
  overflow: hidden;`,
    select: (tag) => `${tag}:not(:defined)`,
    tags: ['helix-graph'],
  },
  {
    rule: `block-size: var(--canvas-block-size, 30rem);
  box-sizing: border-box;
  display: block;
  overflow: hidden;`,
    select: (tag) => `${tag}:not(:defined)`,
    tags: ['helix-canvas'],
  },
]
const unknown = PENDING.flatMap((one) => one.tags).filter((tag) => !tags.has(tag))
if (unknown.length > 0) {
  throw new Error(
    `elements.css: no element registers ${unknown.join(', ')}. Take it out of PENDING.`,
  )
}
/* **A layout element lays out before it upgrades, by its own rules.** Flex,
   Grid and Text are a layout and a type ramp. Until their definitions load, a
   column of a heading, a lede and a row of buttons stood as one line of
   overlapping inline boxes, 60px where the column is 254, and every section
   under it moved down when it arrived. A Text stood inline at the inherited
   size, so a guide's headings and paragraphs ran together and grew by 30px
   each when they upgraded. Measured on fusion.dev on December 8, 2026: a
   layout shift of 0.23 on `/contact`, 0.24 on `/design/docs/installation`,
   and 0.12 to 0.23 on `/company/thesis`, all of it between 550 and 950 ms.

   So each takes its own stylesheet early. The root's `:host` rules are read
   from the source and restated on the undefined tag, with `::slotted()` as a
   child combinator and the rules for the shadow tree's own parts left out, all
   inside `:where()`. A `:host` rule loses to any rule on the element from
   outside, and at zero specificity this one does too, so a page's own class
   on the element wins before the upgrade as it does after. */
const MIRRORED = ['flex', 'grid', 'text']

/** Each top-level selector of a list, split on the commas outside parentheses. */
const selectors = (list) => {
  const out = []
  let depth = 0
  let start = 0
  for (let at = 0; at < list.length; at++) {
    const char = list[at]
    if (char === '(') {
      depth++
    } else if (char === ')') {
      depth--
    } else if (char === ',' && depth === 0) {
      out.push(list.slice(start, at))
      start = at + 1
    }
  }
  out.push(list.slice(start))
  return out.map((one) => one.trim()).filter(Boolean)
}

/** The text inside the parentheses that open at `from`, and where they close. */
const inside = (text, from) => {
  let depth = 0
  for (let at = from; at < text.length; at++) {
    if (text[at] === '(') {
      depth++
    } else if (text[at] === ')' && --depth === 0) {
      return [text.slice(from + 1, at), at + 1]
    }
  }
  throw new Error(`elements.css: unbalanced parentheses in ${text}`)
}

/** One `:host` selector, restated on the undefined tag. A bare `::slotted()`
    is a child of the host. */
const restate = (tag, selector) => {
  let out = selector.startsWith('::slotted(') ? `${tag}:not(:defined)` : ''
  let at = 0
  while (at < selector.length) {
    if (selector.startsWith(':host(', at)) {
      const [compound, next] = inside(selector, at + ':host'.length)
      out += `${tag}:not(:defined)${compound}`
      at = next
    } else if (selector.startsWith(':host', at)) {
      out += `${tag}:not(:defined)`
      at += ':host'.length
    } else if (selector.startsWith('::slotted(', at)) {
      const [child, next] = inside(selector, at + '::slotted'.length)
      out = `${out.trimEnd()} > ${child}`
      at = next
    } else {
      out += selector[at]
      at++
    }
  }
  if (!out.includes(`${tag}:not(:defined)`)) {
    throw new Error(`elements.css: ${selector} in ${tag}-root.css is not a :host rule`)
  }
  return `:where(${out.replace(/\s+/g, ' ').trim()})`
}

/** Whether a selector addresses the host or a child slotted into it, and so
    means something in the light DOM. A rule for the shadow tree's own parts,
    `[part="text"]` or `:host([as="em"]) [part="text"]`, does not. */
const outside = (selector) =>
  /^(?::host(?:\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))?)?\s*(?:::slotted\((?:[^()]|\([^()]*\))*\))?$/.test(
    selector,
  ) && selector.length > 0

/** One root stylesheet, its outside rules restated on the undefined tag. */
const mirror = (tag, css) => {
  let out = ''
  let at = 0
  while (at < css.length) {
    const open = css.indexOf('{', at)
    const close = css.indexOf('}', at)
    if (open === -1 || (close !== -1 && close < open)) {
      /* The end of an at-rule's block, or of the file. */
      out += css.slice(at, close === -1 ? css.length : close + 1)
      at = close === -1 ? css.length : close + 1
      continue
    }
    const prelude = css.slice(at, open)
    const trimmed = prelude.trim()
    if (trimmed.startsWith('@')) {
      out += css.slice(at, open + 1)
      at = open + 1
      continue
    }
    const end = css.indexOf('}', open)
    const body = css.slice(open, end + 1)
    if (body.slice(1).includes('{')) {
      throw new Error(`elements.css: ${tag}'s root stylesheet nests a rule in ${trimmed}`)
    }
    const kept = selectors(trimmed).filter(outside)
    if (kept.length > 0) {
      out += `${prelude.slice(0, prelude.length - prelude.trimStart().length)}${kept
        .map((one) => restate(tag, one))
        .join(',\n')} ${body}`
    }
    at = end + 1
  }
  return out
}

const mirrored = MIRRORED.map((name) => {
  const tag = `helix-${name}`
  if (!tags.has(tag)) {
    throw new Error(`elements.css: no element registers ${tag}. Take it out of MIRRORED.`)
  }
  /* The family's own sheet, or the one `helix system stylesheets` writes in
     its place from the family's neutral source. */
  const folder = join(source, 'src', name, 'root')
  const written = join(folder, `${name}-root.css`)
  const sheet = existsSync(written) ? written : join(folder, `${name}-root.generated.css`)
  const css = readFileSync(sheet, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  return mirror(tag, css)
}).join('\n')

const pending = PENDING.map(
  (one) => `${one.tags.map(one.select).join(',\n')} {\n  ${one.rule}\n}`,
).join('\n\n')

/* A touch screen pads a code block's header to the target height, as the
   header's own coarse-pointer rule does, so the reserved box follows it. */
const coarse = `@media (pointer: coarse) {
  helix-code-block:not(:defined) {
    --_code-block-header-inset: max(
      var(--helix-space-2xs),
      (var(--helix-size-target) - var(--helix-size-control-sm)) / 2
    );
  }
}`

/* **A data table's first page, served as rows.** The page writes the first page
   as `helix-table-row` and `helix-table-cell` children under the columns, so the
   values are in the HTML a server sends. These rules lay that markup out as the
   table draws it, from the first paint, and keep it laid out that way once the
   table has upgraded and until it draws its own rows.

   Up to ten columns are counted, more than any example declares, and each
   column takes the track a column with no `width` takes. A `width` is the
   column's own attribute, which no rule on the table can read, so a table that
   serves its rows takes its widths from `columns` on itself, which a rule can. */
const COUNTED = 10
const SERVED = 'helix-data-table:not(:defined):has(> helix-table-row)'
const VISIBLE = 'helix-table-column:not([hidden])'
/* The attributes that put a checkbox or a grip column ahead of the columns. */
const LEAD = '[selectable], [reorderable-rows]:not([child-field])'
const BOTH = '[selectable][reorderable-rows]:not([child-field])'
/* The attributes that draw a pagination under the rows. */
const PAGED = ':is([page-size]:not([page-size="0"]), [paginated])'
/* **The page sizes a stylesheet can compare a served page with.** CSS cannot
   read `page-size` as a number, so each size is its own selector: a table that
   serves fewer rows than the size has served its whole result, which the table
   draws on one page and so with no pagination. Outside `server` mode, where
   `total` could promise more. A size not listed keeps the row. */
const SIZES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 50, 100]
const SHORT = `:not([mode="server"]):is(${SIZES.map(
  (size) => `[page-size="${size}"]:not(:has(> helix-table-row:nth-of-type(${size})))`,
).join(', ')})`
const tracks = Array.from(
  { length: COUNTED },
  (_, at) =>
    `:is(helix-data-table, helix-table):not(:defined):has(> helix-table-column:nth-of-type(${at + 1}):last-of-type) {\n  --_table-count: ${at + 1};\n}`,
).join('\n\n')
/* `end` alone, which every numeric column here sets: a column set to the
   center is centered once the table upgrades. */
const edges = `${Array.from(
  { length: COUNTED },
  (_, at) =>
    `helix-data-table:has(> helix-table-column:nth-of-type(${at + 1})[text-align="end"]) > helix-table-row > :nth-child(${at + 1})`,
).join(',\n')} {\n  text-align: end;\n}`
const served = `/* A data table's first page, served as rows: see \`fusion/scripts/build-elements-css.mjs\`.
 *
 * **Shown before the table upgrades**, which is the point of serving them, and
 * the rows and cells stay shown when \`Table\` is not registered at all.
 */
${SERVED},
${SERVED} > helix-table-column:not(:defined),
helix-data-table > helix-table-row:not(:defined),
helix-data-table > helix-table-row > helix-table-cell:not(:defined) {
  visibility: visible;
}

/* **One grid, as the table's own**, which is what lines every column up across
 * every row: the headings and the cells are its items, and the rows draw no box.
 * The tracks are the ones the table works out for columns with no \`width\`,
 * counted below. With declarative shadow DOM the grid is the shadow root's, and
 * the same count reaches it through \`--data-table-template\`, which inherits
 * until the table writes its own.
 */
${SERVED} {
  display: grid;
  grid-template-columns: var(--data-table-columns, var(--data-table-template));
  overflow-x: auto;
}

helix-data-table:not(:defined) {
  --data-table-template: var(--_data-table-lead,) repeat(var(--_table-count, 1), minmax(max-content, 1fr));
}

${tracks}

/* **The widths a column asks for, from \`columns\`**, where the browser can read
 * an attribute into a track list. Where it cannot, the columns take the tracks
 * counted above until the table upgrades. A server rendering declarative shadow
 * DOM writes the same list into the grid itself, so that path needs no rule.
 */
@supports (grid-template-columns: attr(columns type(*))) {
  helix-data-table:not(:defined)[columns] {
    --data-table-template: var(--_data-table-lead,) attr(columns type(*));
  }
}

/* **The checkbox and grip columns, from the first paint.** The table draws them
 * ahead of the columns, as tracks that take what they hold, and the rows the
 * page served have no cells there. Each row leads with a box of the same size
 * in their place, and the headings start after it, so nothing moves when the
 * table draws its own. Both together are two tracks under one box, each set to
 * the width its cell takes.
 */
helix-data-table:not(:defined):is(${LEAD}) {
  --_data-table-lead: max-content;
}

helix-data-table:not(:defined)${BOTH} {
  --_data-table-lead: calc(1em + 2 * var(--data-table-padding-inline, var(--helix-space-sm)))
    calc(
      var(--checkbox-size, var(--helix-size-checkbox-tight)) +
      var(--data-table-padding-inline, var(--helix-space-none)) +
      var(--data-table-padding-inline, var(--helix-space-md))
    );
}

${SERVED}:is(${LEAD})::before,
helix-data-table:is(${LEAD}) > helix-table-row:not([hidden])::before {
  border-block-end: var(--helix-border-thin) solid
    var(--data-table-rule-color, var(--helix-color-border));
  content: '';
  grid-column: 1;
}

helix-data-table:is(${LEAD}) > helix-table-row:last-of-type::before {
  border-block-end-color: transparent;
}

helix-data-table:where(${LEAD}) > helix-table-row:not([hidden])::before {
  block-size: 1em;
  box-sizing: content-box;
  inline-size: 1em;
  padding-block: var(--data-table-padding-block, calc(var(--helix-space-control) * 0.5));
  padding-inline: var(--data-table-padding-inline, var(--helix-space-sm));
}

/* The checkbox cell's own box: no block padding, flush at the start and a
   step at the end, at the tight step a table's checkbox takes, as the table
   draws it once it upgrades. */
helix-data-table[selectable] > helix-table-row:not([hidden])::before {
  block-size: var(--checkbox-size, var(--helix-size-checkbox-tight));
  inline-size: var(--checkbox-size, var(--helix-size-checkbox-tight));
  padding-block: var(--helix-space-none);
  padding-inline-end: var(--data-table-padding-inline, var(--helix-space-md));
  padding-inline-start: var(--data-table-padding-inline, var(--helix-space-none));
}

${SERVED}${BOTH}::before,
helix-data-table${BOTH} > helix-table-row:not([hidden])::before {
  grid-column: 1 / span 2;
  inline-size: auto;
}


/* **A table served with declarative shadow DOM** lays its headings and cells
 * out in its shadow root's grid, which takes its tracks from the columns once
 * the table upgrades: the same count, at the track a column with no \`width\`
 * takes, until then. A table that sets \`columns\` is sent that list by the
 * server, which wins.
 */
helix-table:not(:defined):has(> helix-table-column) {
  --table-template: var(--_table-lead,) repeat(var(--_table-count, 1), minmax(max-content, 1fr));
}

/* Its grip and checkbox columns, which the rows draw once the table upgrades
 * and tells them it has them: until then each row leads with an empty box in
 * their place, under the headings the server sent for them, at the width
 * their cells take.
 */
helix-table:not(:defined)[reorderable] {
  --_table-lead: calc(var(--helix-space-2xs) + 1em + var(--helix-space-sm));
}

helix-table:not(:defined)[selectable] {
  --_table-lead: calc(var(--checkbox-size, var(--helix-size-checkbox-tight)) + var(--helix-space-md));
}

helix-table:not(:defined)[reorderable][selectable] {
  --_table-lead: calc(var(--helix-space-2xs) + 1em + var(--helix-space-sm))
    calc(var(--checkbox-size, var(--helix-size-checkbox-tight)) + var(--helix-space-md));
}

helix-table:not(:defined):is([reorderable], [selectable]) > helix-table-row:not([hidden])::before {
  border-block-end: var(--helix-border-thin) solid var(--helix-color-border);
  content: '';
  grid-column: 1;
}

helix-table:not(:defined)[reorderable][selectable] > helix-table-row:not([hidden])::before {
  grid-column: 1 / span 2;
}

/* **A table served without declarative shadow DOM** keeps its place too. It
 * stays hidden, as every element does until it upgrades, and is laid out as it
 * lays itself out, so nothing below it moves when it does: the grid, each
 * heading and cell at the box its own shadow root gives it, and a box in each
 * row where the grip and checkbox cells go. Under declarative shadow DOM the
 * table keeps its own box, and each heading is drawn once, by the column.
 */
helix-table:not(:defined) {
  display: grid;
  grid-template-columns: var(--table-columns, var(--table-template, minmax(0, 1fr)));
  overflow-x: auto;
}

@supports (grid-template-columns: attr(columns type(*))) {
  helix-table:not(:defined)[columns] {
    --table-template: var(--_table-lead,) attr(columns type(*));
  }
}

helix-table:not(:defined) > [slot="heading"] {
  grid-column: 1 / -1;
  order: -1;
}

/* **The heading's own look, in a layer of its own.** Once the table upgrades
 * it comes from the table's \`::slotted()\`, which every rule the page writes
 * for the heading beats, \`helix.css\`'s own heading reset included, whatever
 * its weight. A rule in a layer is beaten by every rule outside one, so these
 * lose to the same rules, and the heading takes the same box either way.
 */
@layer {
  helix-table:not(:defined) > [slot="heading"] {
    display: block;
    font-family: var(--helix-font-sans);
    font-size: var(--table-title-text, var(--helix-text-md));
    font-weight: var(--helix-weight-semibold);
    margin-block: var(--helix-space-none) var(--table-title-gap, var(--helix-space-sm));
  }
}

helix-table:not(:defined) > helix-table-column,
helix-table:not(:defined) > helix-table-row > helix-table-cell {
  align-items: center;
  border-block-end: var(--helix-border-thin) solid var(--helix-color-border);
  box-sizing: border-box;
  display: flex;
  font-size: var(--helix-text-control);
  min-inline-size: 0;
  padding-inline: var(--helix-space-none) var(--helix-space-md);
}

helix-table:not(:defined) > helix-table-column {
  font-family: var(--helix-font-sans);
  font-weight: var(--helix-weight-semibold);
  min-block-size: var(--helix-size-control-loose);
}

helix-table:not(:defined) > helix-table-column::part(column) {
  border: none;
  min-block-size: 0;
  padding: 0;
}

helix-table:not(:defined) > helix-table-row > helix-table-cell {
  font-variant-numeric: tabular-nums;
  min-block-size: var(--helix-size-control);
  overflow-wrap: anywhere;
  padding-block: calc(var(--helix-space-control) * 0.5);
}

helix-table:not(:defined) > helix-table-column:last-of-type,
helix-table:not(:defined) > helix-table-row > helix-table-cell:last-child {
  padding-inline-end: var(--helix-space-none);
}

/* The last row draws no rule, as the table's own rows do once it upgrades. */
helix-table:not(:defined) > helix-table-row:last-of-type > helix-table-cell,
helix-table:not(:defined) > helix-table-row:last-of-type::before {
  border-block-end-color: transparent;
}

helix-table:not(:defined) > helix-table-row > helix-table-cell[header] {
  font-weight: var(--helix-weight-medium);
}

helix-table:not(:defined) > helix-table-row:not([hidden]) {
  display: contents;
}

helix-table:not(:defined):is([reorderable], [selectable])::before {
  border-block-end: var(--helix-border-thin) solid var(--helix-color-border);
  content: '';
  grid-column: 1;
}

helix-table:not(:defined)[reorderable][selectable]::before {
  grid-column: 1 / span 2;
}

helix-table:not(:defined) > :is([slot="empty"], [slot="error"], [slot="loading"]) {
  display: none;
}

/* A windowed table scrolls a box of its own height, so its rows take no more
 * room than that before it upgrades. */
helix-table:not(:defined)[windowed] {
  block-size: var(--table-block-size, 24em);
  overflow-y: auto;
}

/* A heading, as the column draws it in its own shadow root once it upgrades:
 * the same rule, height, inset and weight. Under declarative shadow DOM the
 * column's own box is emptied, so the heading is drawn once.
 */
${SERVED} > ${VISIBLE} {
  align-items: center;
  border-block-end: var(--helix-border-thin) solid
    var(--data-table-rule-color, var(--helix-color-border));
  box-sizing: border-box;
  color: var(--data-table-heading-color, var(--helix-color-foreground-muted));
  display: flex;
  font-family: var(--helix-font-sans);
  font-size: var(--data-table-text, var(--helix-text-control));
  font-weight: var(--helix-weight-semibold);
  min-block-size: var(--helix-size-control-loose);
  min-inline-size: 0;
  padding-block: var(--data-table-padding-block, var(--helix-space-none));
  padding-inline: var(--data-table-padding-inline, var(--helix-space-none) var(--helix-space-md));
}

${SERVED} > helix-table-column:last-of-type {
  padding-inline: var(--data-table-padding-inline, var(--helix-space-none));
}

${SERVED} > helix-table-column[text-align="center"] {
  justify-content: center;
}

${SERVED} > helix-table-column[text-align="end"] {
  justify-content: flex-end;
}

${SERVED} > helix-table-column::part(column) {
  border: none;
  min-block-size: 0;
  padding: 0;
}

/* A cell, as the table draws one: the same box whether \`Table\` has upgraded
 * it or not, so nothing moves when the table draws its own rows in their place.
 */
helix-data-table > helix-table-row:not([hidden]) {
  display: contents;
}

helix-data-table > helix-table-row > helix-table-cell {
  border-block-end: var(--helix-border-thin) solid
    var(--data-table-rule-color, var(--helix-color-border));
  box-sizing: border-box;
  align-content: center;
  color: var(--data-table-color, var(--helix-color-foreground));
  display: block;
  font-family: var(--helix-font-sans);
  font-size: var(--data-table-text, var(--helix-text-control));
  font-variant-numeric: tabular-nums;
  font-weight: inherit;
  min-block-size: var(--helix-size-control);
  min-inline-size: auto;
  overflow-wrap: normal;
  padding-block: var(--data-table-padding-block, calc(var(--helix-space-control) * 0.5));
  padding-inline: var(--data-table-padding-inline, var(--helix-space-none) var(--helix-space-md));
}

helix-data-table > helix-table-row > helix-table-cell:last-child {
  padding-inline: var(--data-table-padding-inline, var(--helix-space-none));
}

helix-data-table > helix-table-row:last-of-type > helix-table-cell {
  border-block-end-color: transparent;
}

/* Each cell takes its column's edge, by its place in the row. */
${edges}

/* The first heading and each row's first cell, after the checkbox and grip
 * columns. A tree grid draws no grips.
 */
${SERVED}:is(${LEAD}) > helix-table-column:first-of-type,
helix-data-table:is(${LEAD}) > helix-table-row > :first-child {
  grid-column-start: 2;
}

${SERVED}${BOTH} > helix-table-column:first-of-type,
helix-data-table${BOTH} > helix-table-row > :first-child {
  grid-column-start: 3;
}

/* The toolbar above the rows and the footer below them, across every column,
 * and the status lines left to the table, which says them once it upgrades.
 * Under declarative shadow DOM the gaps taken here stand in for the regions'
 * own.
 */
${SERVED} > [slot="toolbar"] {
  grid-column: 1 / -1;
  margin-block-end: var(--data-table-toolbar-gap, var(--helix-space-sm));
  order: -1;
}

${SERVED}::part(toolbar) {
  padding-block-end: 0;
}

${SERVED} > [slot="footer"] {
  grid-column: 1 / -1;
  margin-block-start: var(--data-table-footer-gap, var(--helix-space-sm));
  order: 1;
}

${SERVED}:has(> [slot="footer"])::part(footer) {
  padding-block-start: 0;
}

/* **The pagination's row, held from the first paint.** The table draws its
 * pagination once it knows how many rows there are, below the rows and beside
 * anything in the footer, so the room it takes is kept here: under the rows,
 * or as the least height of the footer, whose content sits in the middle of
 * it as the pagination's row sets it.
 */
${SERVED}${PAGED}:not(:has(> [slot="footer"]))::after {
  block-size: var(--pagination-size, var(--helix-size-control-tight));
  content: '';
  grid-column: 1 / -1;
  margin-block-start: var(--data-table-footer-gap, var(--helix-space-sm));
  order: 1;
}

${SERVED}${PAGED} > [slot="footer"] {
  align-content: center;
  min-block-size: var(--pagination-size, var(--helix-size-control-tight));
}

/* **Not for a page shorter than its size**, which is the whole result: the
 * table draws it with no pagination, so a row held for one would close up at
 * the upgrade and move everything under the table. The footer's gap stays,
 * since the table keeps it above the empty pagination.
 */
${SERVED}${SHORT}::after {
  block-size: 0;
}

${SERVED}${SHORT} > [slot="footer"] {
  min-block-size: auto;
}

${SERVED} > :is([slot="empty"], [slot="error"], [slot="loading"]) {
  display: none;
}
`

/* Written into `helix/styles/src`, beside the three layers it is imported with,
   so `helix.css` reaches it with a relative `@import` like the others. A bare
   specifier in an `@import` is resolved by the bundler rather than by CSS, so
   the cross-package version worked in most toolchains and silently did not in
   the rest. That is what kept these apart, and moving the file removes it.

   **The tags are read from the element package and the sheet is written to the
   style package**, which is a build step rather than a dependency: nothing in
   `helix/styles`' manifest points at `helix/styled`, and the generator reads
   source text, so it needs nothing built. Were it the other way round the two
   packages could not both be built, `helix/styled` depending on this one. */
const out = join(target, 'src')
mkdirSync(out, { recursive: true })

writeFileSync(
  join(out, 'elements.css'),
  `/* Generated by fusion/scripts/build-elements-css.mjs. Do not edit.
 *
 * Carried by \`helix.css\`, which is the one import an app needs:
 *
 *   import '@fusion.dev/helix-styles/helix.css'
 *
 * Without it, every component renders as unstyled light-DOM content until its
 * definition loads and then snaps into place. With it, the element reserves its
 * place in the layout and reveals itself already styled.
 *
 * \`visibility\` rather than \`display\`, so the element still takes part in
 * layout and the page does not reflow when it upgrades. The content is in the
 * markup either way, so a crawler reads it regardless.
 */
${selector} {
  visibility: hidden;
}

/* Where keeping the box in place is wrong: what floats or sits in the top
 * layer takes no room before it upgrades, and an icon button takes its square.
 * The reasoning is beside \`PENDING\` in the generator.
 */
${pending}

${coarse}

/* Flex, Grid and Text, laid out by their own rules before they upgrade: see
 * \`MIRRORED\` in the generator.
 */
${mirrored}

/* \`align\` is a legacy presentational hint, and a browser applies it to any
 * element it appears on, including one it has never heard of. So a component
 * with an \`align\` property for its own layout silently gets \`text-align\` as
 * well: every \`<helix-flex align="center">\` was centering its text, which is a
 * thing nobody asked for and nothing in the component could be blamed for.
 *
 * Neutralized here rather than in each component, so the next component with an
 * \`align\` property does not have to remember. Enumerated for the same reason
 * the hiding rule is: CSS cannot select "any custom element".
 *
 * \`:where()\` keeps this at zero specificity, so a consumer setting
 * \`text-align\` on the same element still wins.
 */
:where(
${aligned}
) {
  text-align: inherit;
}

${served}`,
)

console.log(`elements.css: ${sorted.length} tags`)

---
name: helix
description: Plans, writes, reviews, and verifies pages built with Helix, the web components in @fusion.dev/helix, and checks each page in a browser at desktop and phone widths in light and dark. Use when building, changing, restyling, or reviewing any user interface in a project that installs @fusion.dev/helix, and when code has helix- elements, Helix tokens, or the helix command line.
---

# Helix

This skill follows the latest release of Helix. A project that installed Helix has the copy for its own version at `node_modules/@fusion.dev/helix/skills/helix/`, and where the two differ, that copy is right.

Work in four phases, in order, and finish each before you start the next. Copy
this checklist into your notes and tick each line as you finish it:

```
- [ ] 1. Plan: a family for every region of the page, written down
- [ ] 2. Implement: imports, markup, state, and styles
- [ ] 3. Review: every line of the review list, with each finding fixed
- [ ] 4. Verify: scripts/verify.mjs exits 0, and the four pictures meet the bar
```

Run every `helix` command from the project's root with
`npx @fusion.dev/helix-cli`, which runs the version the project installed. Write
the package's full name each time. Each command answers from the installed
packages, so it is right for this project. Where the Helix MCP server is
connected, each lookup has an MCP tool, named beside it below.

`guide.md` explains each rule below and the
mistakes that look like Helix bugs. Read it when a rule here does not settle
your case.

## 1. Plan

1. List each region of the page and each control in it: a header, a form, a
   table, a dialog, a button.
2. Find the family for each: `npx @fusion.dev/helix-cli api find <word>`
   (`helix_find`), with a purpose, a name, or a native tag such as `button` or
   `h1`.
   - A family exists: use it.
   - None exists and the element is page structure (`main`, `section`,
     `article`, `header`, `footer`, `nav`, `form`, `label`, `div`, `span`,
     `a`): write the native element.
   - None exists otherwise: write the native element, and say so in the plan.
3. Read each family: `npx @fusion.dev/helix-cli api family <family>`
   (`helix_family`).
   - Under `instead`, if a line describes your case better, switch to that
     family and read it.
   - Copy its import lines and keep its `practice` rules.
   - A tag, a property, or a value that is not in the family's file does not
     exist.
4. Write the plan before any code, as a table:

   | Region | Family | Tags | Imports | Practice to keep |
   |---|---|---|---|---|

Leave the phase when every region has a family or is page structure, and every
tag in the plan is in its family's file.

## 2. Implement

1. **Styles first.** Import `@fusion.dev/helix-styles/helix.css` once, before
   any element.
2. **Imports.** Import the entry of every family whose tag you write, children
   included: a Select needs `@fusion.dev/helix/select` and
   `@fusion.dev/helix/option`.
   `npx @fusion.dev/helix-cli api imports <tag> <tag>` (`helix_imports`) prints
   the lines for a set of tags.
3. **Markup.** Copy the shape of the closest example:
   `npx @fusion.dev/helix-cli api example <family> <slug>` (`helix_example`).
4. **State.** Set `value`, `open`, `checked`, or `active` to set the starting
   state. To refuse a change, call `event.preventDefault()` on the matching
   `helix-before-*` event. In React, set the state inside `flushSync`.
5. **Events in React.** Write the event name after `on`, exactly:
   `onhelix-before-open`. `onHelixOpen` and `onOpen` never run.
6. **Styles.** Change the look in this order, and stop at the first that does
   it:
   1. A token at `:root`. For rounding, set `--helix-seed-radii`.
   2. The family's hook, such as `--card-padding`.
   3. A part, such as `helix-select::part(trigger)`.
7. **Size.** A control has no `size`. Set `data-density` (`sm`, `md`, `lg`) on
   a region to change the height of every control in it.
8. **Theme.** For a brand color, write the intent with
   `npx @fusion.dev/helix-cli theme init --brand <hex>`, then the CSS with
   `npx @fusion.dev/helix-cli theme build --out theme.css`
   (`helix_derive_theme`), and import it after `helix.css`.
   `npx @fusion.dev/helix-cli theme check` exits 1 when a pair misses its contrast
   target. Never write color tokens by hand.

## 3. Review

Read every file you wrote against each line, for every change, a one-line
change included. Fix what it finds, and then go to Verify. Each line names what to search for.

| # | Search for | Right |
|---|---|---|
| 1 | each `helix-` tag | its family's entry is imported; `npx @fusion.dev/helix-cli api imports` lists the lines |
| 2 | `button`, `input`, `select`, `textarea`, `dialog`, `details`, `h1` to `h6`, `p`, `img`, `hr`, `ul`, `ol`, `table`, `progress` | a Helix family, unless the plan says none exists |
| 3 | `--_helix-` | never read; read the semantic token instead |
| 4 | `[disabled]` on a Helix control | `:disabled`, which also matches a disabled `fieldset` |
| 5 | `on` props and `addEventListener` | the exact `helix-` event name, on the element that sends it |
| 6 | a handler meant to block a change | `preventDefault()` on the `helix-before-*` event |
| 7 | each attribute and value | in the family's file, inside its declared union |
| 8 | `size=` on a control, `--helix-radii-md` | `data-density` on the region; `--helix-seed-radii` |
| 9 | `style=` in markup | a class in the stylesheet |

## 4. Verify

1. Find how the project serves its pages: the `dev` script in `package.json`,
   and the address it prints. Vite serves `http://localhost:5173` unless its
   config says otherwise.
2. Run the check from the project's root, with no pipe after it, so its exit
   code is the one you read:

   ```sh
   node <this skill's folder>/scripts/verify.mjs --url <address> --start "<dev command>"
   ```

   It runs three checks and exits 1 when any fails:
   - `helix scan`: any finding at `error` or `warn`, or a project with no file
     read.
   - `helix diagnostics --once`: any finding at `error` on the running page.
   - `helix visual`: pictures at 1440 and 390 pixels wide, each in light and
     dark, then the page checks on them: text cut off, boxes that overlap,
     contrast under WCAG AA, and the accessibility tree.

   It prints one JSON summary with every finding and the path of each
   picture.
3. Fix every finding and run it again. Repeat until it exits 0. Never report
   the work done while it exits 1.
4. Open each of the four pictures with the Read tool, and hold it to the bar
   in
   `visual.md`. Fix what misses it, and run
   the check again.
5. Report in this shape. Every line is required; write `none` where one has
   nothing:

   ```
   Plan: <the table, or one line per region>
   Changed: <each file>
   Review: <each finding and its fix, or "no findings">
   Verify: verify.mjs exited 0. Scan <n> files, page <n> findings, visual 4 pictures.
   Pictures: <each path, and one line on what you checked in it>
   Not verified: <what the checks could not cover, or "nothing">
   ```

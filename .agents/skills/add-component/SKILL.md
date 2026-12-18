---
name: add-component
description: Plans, builds, reviews, and verifies a component in the Helix design system across the headless and styled tiers, with examples, specs, JSDoc guidance, and pictures at 1440 and 390 in light and dark. Use when creating a new Helix component or family, adding a part to a family, or when the user mentions Helix components, helix/headless, helix/styled, or a component name such as Button, Tabs, or Dialog.
---

# Adding a Helix component

The rules are in `helix/CONVENTIONS.md`, which loads for `helix/**`. This is
the procedure. Work in four phases, in order, and copy this checklist into your
notes:

```
- [ ] 1. Plan: .local/components/<family>/plan.md written, all eight answers
- [ ] 2. Implement: headless, styled, examples, specs, barrels
- [ ] 3. Review: every line of the review list, each finding fixed
- [ ] 4. Verify: scripts/verify.sh <family> exits 0, and the pictures meet the bar
```

`layout.md` lists every file a family has, with its path. `jsdoc.md` is the
class comment, in its tag order. Read both before phase 2.

## 1. Plan

Answer each question with the default unless the request says otherwise, and
write the answers to `.local/components/<family>/plan.md`:

1. **Family or part?** A part, when it only makes sense inside an existing
   family (`Tabs.Tab`). A family, otherwise. A group is a part when it reports
   a form value (`Radio.Group`), and its own family when it does not
   (`Checkbox Group`). Check the name is free:
   `ls helix/headless/src helix/styled/src`.
2. **Slug and parts.** The slug is lowercase and hyphenated. `root` is the
   primary element; list every other part.
3. **Form-associated?** Yes when it submits a value: extend
   `HelixFormElement`. No otherwise: extend `HelixElement`.
4. **State.** For open, checked, value, disabled, or selection, reuse the
   core mixin that has it. Name each `helix-before-*` event it sends.
5. **Guidance**, the same lines on both tiers:
   - `@use`: one to three situations it is for.
   - `@instead <family> - <when>`: up to three real families for nearby
     situations. Run `ls helix/styled/src` to confirm each slug.
   - `@anatomy`: the parts, slots, and csspart names the preview draws, in
     order, `?` after an optional one.
   - `@practice`: up to three rules for using it, each with its reason.
6. **Visual axes.** Only `emphasis`, `material`, `separation`, and `tone`. No
   `appearance`, no `size`, no `dense`.
7. **Files.** Every path from `layout.md`, filled in for this family.
8. **Verify.** The command that will verify it:
   `bash .agents/skills/add-component/scripts/verify.sh <family>`.

Leave the phase when the plan answers all eight and names every file.

## 2. Implement

Follow `layout.md` file by file, in this order, and the plan's answers:

1. Headless root and parts: structure, ARIA, slots, events, no CSS.
2. Its events, if any, in the family's `events/` folder.
3. Styled root and parts, each with a sibling `.css` that reads semantic
   tokens through per-component hooks.
4. Barrels: each tier's family `index.ts`, and the line in each tier's
   `src/index.ts`.
5. Examples: `preview.html` and `preview.tsx` in each tier's `.examples`, and
   one pair for each `@practice` that names an example.
6. Specs: `*.dom.spec.ts` and `*.ssr.spec.ts` beside each headless part, and
   a styled `*.dom.spec.ts` for each hook or geometry the sheet owns.

## 3. Review

Read every file you wrote against each line, for every change, a one-file
change included. Fix each finding before Verify.

| # | Check | Right |
|---|---|---|
| 1 | Class JSDoc on both roots | the tags in `jsdoc.md`, in its order, with `@category` on a root only |
| 2 | `@use`, `@instead`, `@anatomy`, `@practice` | identical on both roots; each `@instead` slug is a folder in `helix/styled/src` |
| 3 | Each `@property` | a one-line description; a camelCase name has a dashed `attribute` |
| 4 | Server render | no state read in `connectedCallback`, no `querySelector` before hydration |
| 5 | Another family's element in light DOM | imported by the page, and named to `auditChildren`, never registered by this family |
| 6 | Styled sheet | semantic tokens through hooks named `--<family>-*`, no `--_helix-` primitive |
| 7 | ARIA in specs | each reference resolved with `getElementById` on the root node |
| 8 | Prose the reader sees (JSDoc, `@practice`, examples) | `.github/VOICE.md`: no contractions, no "rather than", no em dash, American spelling |
| 9 | Examples | no inline `style=`, no commentary, the two syntaxes written by hand |
| 10 | Keyline | content starts on the 24px `--helix-space-keyline`; a bordered control puts its outer edge on it and a borderless one its words; a selected, hover, or focus fill hangs `--helix-space-fill-outdent`, 12px, before it, read through a `--<family>-bleed` hook, with a line in the `data-keyline` rules of `base.css` for a family whose rows sit in a pane, and a `bleed` attribute for a segmented track, whose thumb hangs concentric with the track, and for a ghost Button. The rules are under "One content keyline" in `helix/CONVENTIONS.md` |

## 4. Verify

1. Format what you wrote, from the repository root:
   `bunx biome check --write helix/headless/src/<family> helix/styled/src/<family>`.
2. Run `bash .agents/skills/add-component/scripts/verify.sh <family>` from the
   repository root, with no pipe after it, so its exit code is the one you
   read. It stops at the first gate that fails and exits 1:
   formatting, both tiers' typecheck, the family's specs (pure, dom, ssr) in
   each tier, every `helix component` rule, the scoped prose rules, and
   pictures of the family's examples at 1440 and 390 in light and dark with
   the page checks on.
3. Fix the failure, and run it again until it exits 0. When a rule fails,
   fix the component, never the rule.
4. Open each picture it lists with the Read tool, every one, and hold it to
   this bar. The work is not done until you have looked at them:
   - the preview shows the component at rest, with every `@anatomy` part
     drawn;
   - at 390, nothing is cut off or wider than the page;
   - in dark, every surface, border, and text is dark mode, with nothing left
     light;
   - controls in one row share a height and a baseline.
5. Report in this shape. Every line is required; write `none` where one has
   nothing:

   ```
   Plan: .local/components/<family>/plan.md
   Files: <each file>
   Review: <each finding and its fix, or "no findings">
   Verify: verify.sh exited 0
   Pictures: <each path, and one line on what you checked in it>
   Not verified: baselines (CI retakes them with /retake), WebKit, and anything else
   ```

CI takes the committed baselines on Linux. The pictures here are in
`.local/visual-review/sources/<family>/`, one folder per example, and never in
the tree.

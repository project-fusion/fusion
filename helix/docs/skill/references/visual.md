# The visual check

`scripts/verify.mjs` writes `.helix/skill/visual.config.mjs` and runs
`helix visual update`, then `helix visual test`, with it. Everything it writes
stays in `.helix/skill/`, so add `.helix/` to `.gitignore`. These pictures are
for you to look at. They are not baselines for the project to keep.

## What it takes

| Shot | Width | Scheme |
|---|---|---|
| `wide` | 1440 | light |
| `wide-dark` | 1440 | dark |
| `phone` | 390 | light |
| `phone-dark` | 390 | dark |

Each picture is the whole page. The pictures are in
`.helix/skill/baselines/`, named `<route>.<shot>.png`, and the summary the
script prints lists each path.

## What fails the check

`helix visual test` exits 1 on any of these, on each route:

- **clipped**: a box with `overflow: hidden` or `clip` cuts off its own text,
  where no `text-overflow` or line clamp says it means to.
- **overlap**: two boxes of text or controls draw over each other in the flow.
- **contrast**: text under 4.5:1 against its ground, or an icon under 3:1, in
  light or dark.
- **accessibility tree**: the page's tree is written beside the pictures, so a
  lost label shows in the summary.
- **not defined**: a `helix-` tag on the page that nothing defines after 20
  seconds, which is a missing import.

## The bar

Open each picture and answer each question. A "no" is a finding: fix it, and
run the script again.

1. Does the page show what the request asked for, with every region in the
   plan?
2. At 390, does everything fit the width, with no sideways scroll and no
   control cut off at the edge?
3. At 1440, does the content keep a readable width, aligned to one grid, with
   no stray gap or region stretched past its content?
4. In dark, does every surface, border, and text read as dark mode, with no
   white panel or light-only color left over?
5. Do controls in one row share a height and a baseline?
6. Is every label, value, and message whole, with no text cut off or drawn
   over another?

## Pages behind a route

`--route <path>` adds a route to picture, and repeats. `/` is pictured when
none is given.

# The Toggle Trial: a Web Element From the Neutral Source

Can the compiler write a family's web element, as it writes the React Native
one? This trial wrote Toggle's headless Lit element from its intermediate form
on December 23, 2026, and ran it in place of the hand-written element. Nothing
ships it, and no package exports it.

## The Verdict

**Change something first, and never run the machines on the web.** The written
element does everything the hand-written one does and is 43 B smaller. The
source did not say enough to write it, though: most of the element is web
knowledge that the generator holds for Toggle alone. Writing more elements
this way pays only after the source says the seven things listed under "What
the Source Cannot Say Yet".

- **What it could save soon:** 45 elements have simple behavior or none. Their
  hand-written code is about 4,800 of the headless tier's 65,000 lines, or 7%.
- **What it would not reach:** 102 of 171 elements run a machine of their own,
  such as Combobox or Data Table. Their web behavior would stay hand-written.
- **What it would cost:** the trial's generator is 316 lines for an element of
  121. It pays back only when many elements share it.

If the work goes on, the next step is 16 other elements with only a press or
a toggle. Stop there if the generator grows by more lines than it removes.
The generated stylesheets reach every family, so switching the web to those
comes first in value.

## Two Designs

| | Hand-written | Plain element code | Runs core's toggle machine |
| --- | --- | --- | --- |
| Toggle's element, gzip | 734 B | 691 B | 1,895 B |
| Toggle and Toggle Group, gzip | 2,090 B | 2,072 B | 3,303 B |
| Added to core's floor | 0 B | 0 B | 0 B, or 1,107 B if core carried it |
| Lines of code | 121 | 106 | 128 |

Each size is what the element adds to a bundle that already holds Lit and all
of core, whose floor is 140,199 B. All three were compiled by `tsc` and bundled
the same way.

**The plain design** writes the press as element code and calls the
controllers core has already. **The machine design** sends the press to core's
compiled toggle machine. The runner costs 539 B once, the toggle machine 568 B,
and the code between them about 100 B.

**For ten families**, the plain design adds nothing to the floor, and each
element should come out near its hand-written size. That is an estimate from
one element. The runner and all nine of core's machines together measure
10,130 B, against the 600 B bar the Tabs trial was held to.

## What Was Checked

Each design replaced the hand-written element under its own checks. The
hand-written Toggle Group drove it in all of them.

| Check | Result for both designs |
| --- | --- |
| DOM and server specs, headless and styled | 72 of 72 pass |
| Browser specs in Chromium and WebKit | 105 of 106 pass in each |
| Conformance records | The same bytes as the hand-written element's |
| Server markup of all 11 examples | The same bytes |
| Hydration of all 11 examples | No error, and every toggle kept the server's button |
| Late upgrade of all 11 examples | The same markup, states, and events |
| Pictures, light and dark, both engines | 88 of 88 are the same file |

The one browser spec that fails, "a scale alone keeps the fraction of a pixel",
fails the same way for the hand-written element on this Mac.

These ran on one Mac, against Fusion's published base stylesheet. The machine
design's cost comes from size alone, and its behavior was correct.

## What the Source Cannot Say Yet

The generator read these from the form: the tag, the props, the parts and
slots, the event asked before a press, the prop a press turns, what disables
it, and its role inside a group. It held the rest itself.

| Missing from the source | What it blocks |
| --- | --- |
| **How a group and its items talk.** Toggle Group writes `focusable` and `pressed` on each item, and the item reads them to know if it stands alone. | The 17 elements that are items of a set, such as Tab, Radio, and Menu Item |
| **Which item holds the tab stop**, and what a server draws before a group can say | The same 17, and the 13 elements with roving focus |
| **How a state is worked out.** The form names `icon-only` and gives no rule for it. | Every element with a state its props do not give |
| **Where a host's label goes.** `aria-label` on the host has to reach the button inside. | Every element with a press, 80 in all |
| **Form behavior on the web:** the submitted value, reset, restore, and the message's anchor | The 21 elements that validate, Toggle Group among them |
| **Members a script calls:** `click()`, `select()`, and `defaultSelected` | Most interactive elements |
| **The reference text:** summary, usage, slots, parts, and hooks, which the docs read from the element's comments | Every element |

Two things need no source, because they are the same for every element: the call
that ends hydration, and core's upgrade handling.

## What a Rust Output Could Take

[The Rust branch](https://github.com/project-fusion/fusion/pull/591) is
deferred, and this trial changes nothing on it. Its assessment found that
behavior was the main cost: 112 of 180 elements waited on it.

**As it is.** The generator keeps two steps apart. `facts` reads what any
platform needs, and `write` holds what only Lit needs. A Rust output could take
what `facts` reads without a change:

- The props with their types and defaults, and the states
- The tree of parts and regions
- The event asked before a press, and whether it can be refused
- The prop a press turns, and what disables it
- An item's role, worked out from the role of its set

**What belongs in the form for every platform.** Four of the seven gaps above
are not about the web:

- How a group and its items talk
- Which item holds focus
- How a state is worked out
- Where a label goes

Saying them in the source would help Lit, React Native, and Rust alike.

**What stays with Lit.** Slots, hydration, `ElementInternals`, form callbacks,
late upgrade, and the reference comments have no use in Rust.

**What Rust would still need.** This trial makes none of these smaller:

- The guards and updates of core's nine machines, written again in Rust. The
  machines themselves are data, and Rust has no size bar against running them.
- About 180 functions that work out values, held to shared test cases.
- The 83 feature machines, which are TypeScript in `helix/native` today.
- Types for each event's details, which the form gives by name alone.

So the web and Rust want different outputs from one source. The web wants plain
code that calls core. Rust wants the machines compiled. The form can serve
both, provided that a machine stays a name with bindings and no output is
forced to run it.

## Run It Again

```bash
bun helix/neutral/scripts/web-element/emit.ts toggle/root
```

Add `--machine` for the second design. Both files go to
`helix/neutral/build/web-elements`, which git ignores. The generator refuses any
element whose form it does not know.

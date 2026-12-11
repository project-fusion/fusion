# Intermediate layer spec

Written October 10, 2026, and kept here as it was decided. The plan the pilot was built to: every family as data in six layers, one compiler, and an adapter per platform. What changed since is in `helix/neutral/README.md` and the pull request.

Every Helix family is data in six layers that the compiler checks, and each platform implements each vocabulary once. Behavior is written as state tables that the compiler turns into plain functions, so it runs the same on every platform, carries to later targets, and stays simple enough to review. A family adds no behavior or style code of its own. Revised the same day after two adversarial reviews; the changes are listed at the end.

## At a glance

*A diagram in the original document: The intermediate layer · six layers, one compiler, two adapters.*

A family's source describes it in six layers. The compiler checks every layer against its vocabulary and writes one versioned file per element. Each platform's adapter reads that file, and both run the same machines and token registry from core, so behavior is written once and only platform access differs.

## Goals and constraints

Each goal has a measure that CI or a release check holds. The owner's decisions of October 10, 2026 are folded in.

| Goal | Measure |
| --- | --- |
| The web output does not change | A family lands held: its stylesheet must equal what its tables compile to, after the build's own flattening, which strips comments and trims lines. Its specs, its `helix visual` baselines, and its server-rendering check pass unchanged. It flips to generated in a separate commit. |
| The web stays within its size bars | The bars become numbers that CI enforces: a family's headless code grows by at most 150 bytes gzip, and core's floor by at most 600, the bars the Tour pilot was judged by. Phase 0 measures Tabs and List against them before any wave. |
| Behavior and styles are written once | A family's behavior comes from machine tables and its styles from style tables. On the web its Lit template stays until a generated one meets its size bar, and a structural judge holds the template equal to the tree: the same parts, nesting, roles, and ARIA bindings. |
| One behavior on every platform | The conformance suite runs scenarios written as intents against the web element and the native component, and compares their events and final states. |
| Deterministic outputs | Two builds give the same bytes, and every output has a check that `verify` runs by name. |
| Portable to later targets | Machines are tables and capabilities are schemas, both readable by Rust, so a SwiftUI or Compose emitter can carry behavior. Each pure function a table calls ships with test vectors that a port must pass. |
| Accessible on every platform | Role, name, states, value, and actions reach VoiceOver and TalkBack as they reach a screen reader on the web, and a hardware keyboard reaches every control on iPad and Android. |
| Helix's conventions hold natively | No controlled mode. A written value is a seed. Events ask with a request that can be refused, and then tell. |
| Native performance | Gestures, glides, and scrolling run on the UI thread. A drag renders React only when an item's place changes. Resolved styles are cached per family and state. A 1,000-row list scrolls at 60 frames a second on the reference Android device, a Galaxy A35 today. |
| Native ships as each family lands | Under the `react-native` export condition, with a status per platform, marked experimental until its family passes every judge. |

**Not in scope.** Generating SwiftUI or Jetpack Compose code, which the decision record keeps for later. Proof drawn in a browser, such as react-native-web, which the owner ruled out. The map, the 3D charts, Aura, and the sandbox's code editor, which join in a later wave.

## The contract

The intermediate form is a versioned file per element, defined once in Rust and published in the packages with its schema. Today each `dist/ir/<family>/<element>.json` holds `api`, `name`, `rules`, `tag`, and `tree`, with no version, and `native.ts` copies its types by hand.

**The file.** One per element, `dist/ir/<family>/<element>.json`, written by `helix family build`.

| Key | Holds | Layer |
| --- | --- | --- |
| `version` | `major.minor`. A renderer refuses a major it does not know, and ignores additions it does not know within a major it does. | All |
| `family`, `element`, `tag` | The family's name, the element's name, and the web element's tag. | All |
| `api` | Props with their types and defaults, events with their detail and whether they can be refused, regions, states, and the collection or item the element joins. | 1 |
| `tree` | The parts, with roles, names, states, and which part each region fills. | 1 |
| `machines` | The machine tables the element runs, by name and version, with their configuration and the props, events, and parts they bind. | 2 |
| `inputs` | Which inputs trigger which intents on which parts. | 4 |
| `motion` | The element's transitions and animations, by part and state. | 5 |
| `rules` | The style rules, with their conditions and specificity. | 6 |
| `platforms` | The status on each platform, and each member one platform does not have. | All |

Capabilities have no key of their own: each machine table names the capabilities its effects call.

**One definition.** The Rust structs are the source of truth for the file, the machine tables, and the capability contracts. The build generates the JSON Schema and the TypeScript types that both adapters import, and CI fails when any generated file is stale. No hand-written copy of a type remains.

**Compatibility.** A minor version only adds optional fields. A major version may remove or change fields, and each package release states the major it writes. The files are untracked in git, built in CI and in each package build, and published in the packages, as the decision record's plan requires.

**What the compiler refuses.** Each refusal names the file, the line, and the fix.

- An unknown key at any level, an unknown node kind, or an unknown node attribute.
- A reference that does not resolve: a prop, an event, a state, a part, a machine, a capability, an intent, a token, or a pure function.
- A style property or value outside the style language. Web-only constructs are written as the named constructs layer 6 lists, and raw selector text is refused everywhere.
- An expression in a source. The compiler reads every source and never runs it, as it does today.
- A machine table that is not total, has a state it can never reach, or calls an effect outside the capability contracts.
- A family that claims a platform where a machine, capability, or construct it uses has no implementation.

**Determinism.** Keys keep the order the source writes them, numbers print one way, and outputs carry no timestamps or absolute paths. `helix family build` gains a `--check` flag, since today it takes only the package path. `verify` runs it and `helix family check` by name, and builds twice to compare the bytes.

## Engineering standards

These rules apply to the compiler, the machines, the capabilities, and both adapters, and CI enforces each one.

**Deterministic patterns.**

- A machine is pure: no clock, no randomness, no timers, and no I/O in a guard or an update. Time enters as an event, such as a `tick` from the timers capability, carrying its timestamp. Biome's `style/noRestrictedGlobals` forbids `Date`, `Math.random`, `window`, and `document` in machines and pure functions, and their tsconfig sets `lib` to `ES2022` with no ambient types, so a DOM call does not type-check there.
- An adapter runs each event to completion, then commits, renders, and runs the effects of the states it passed through. Events raised meanwhile, by an effect or by a consumer inside an `onBefore*` handler, wait in a queue.
- Effects are data. A machine returns requests, and the adapter performs them, so a test asserts the requests without performing them.
- Every asynchronous completion carries a token: a glide's end, a timer, a finished motion, a measurement. A completion whose token is stale is ignored. Tokens are counters local to one machine, and never identify an item.
- Items are identified by keys, never by mount order, so a row drawn in a scrolling window keeps its identity.
- Order with meaning is an array. Biome's `useSortedKeys` sorts object keys, so no meaning may hang on them.

**State machines where they fit.**

- A component with two or more modes is a machine: opening phases, a drag's life, a picker's editing, a tour's steps. Flags that together encode a mode, such as the pilot's `lifted`, `landing`, and `ticking`, are refused in review.
- A computation with one mode is a pure function: `clamp`, `nearest`, `passedCount`, a typeahead match.
- Machines are statecharts written as data in core, read by the compiler like the families' sources and never run. Layer 2 defines what they may hold. The compiler flattens each into a TypeScript module with one `switch` per state, so nothing interprets a machine at runtime.

**Modular code.**

- One module per machine, per capability, and per adapter concern: drawing the tree, resolving styles, hosting machines, gestures, motion, and theming. Today's 2,292-line `render.ts`, and the compiler's `ir.rs` (734 lines), `api.rs` (668), and `css.rs` (585), split along these lines in Phase 0.
- Each capability is a module of its own with a setter, so an app replaces one by calling it, and a capability nothing uses is removed by tree-shaking. No registry holds them all.
- Import boundaries hold the layers apart. A machine imports only machines and pure functions, a capability contract imports nothing from a platform, and a family source imports only the vocabulary. Biome's `style/noRestrictedImports` enforces this per folder through `overrides`, and per-layer tsconfigs back it.
- Core holds no platform-specific code. Each capability's native implementation lives in the native adapter, so `react-native` and Expo never enter core's import graph.

**Low complexity.**

- Biome's `complexity/noExcessiveCognitiveComplexity`, off in the repository today, turns on through `overrides` with `maxAllowedComplexity` 12, below its default of 15, for core's machines, pure functions, and capabilities and for `helix/neutral`. Generated modules are excluded, because their size comes from a machine that is reviewed.
- Biome's `style/noExcessiveLinesPerFile` holds TypeScript files to 400 lines. Biome has no baseline, so a small repository check reads a committed list of the files already over, 127 today, that may only shrink. The same check holds Rust files to 400 lines.
- In Rust, `clippy::too_many_lines` is already an error everywhere, through the pedantic group and `-D warnings`, with 12 files allowing it. The family compiler forbids the allowance with `#![forbid(clippy::too_many_lines)]` and adds `clippy::cognitive_complexity`.

**Organization.**

```text
helix/core/src/machines/<machine>/       machine.ts, <machine>.generated.ts, <machine>.pure.spec.ts
helix/core/src/capabilities/<name>/      contract.ts, web.ts, server.ts, fake.ts
helix/core/src/pure/<function>/          <function>.ts, vectors.json, <function>.pure.spec.ts
helix/neutral/src/families/<family>/<element>/   headless.ts, styled.ts
helix/neutral/src/native/                render/, styles/, machines/, capabilities/, gestures/, motion/, theme/
```

Generated modules are untracked, written by the build, and judged by `--check`, like the intermediate form.

**Scaling.**

- Adding a family is data only, and the compiler checks it.
- Adding a machine or a capability has a rule: at least two families need it, or a platform service does. It lands in a change of its own, with its table or contract, its specs and vectors, an implementation for every platform, and its conformance scenarios, reviewed by a maintainer of core.
- A wave's machines and capabilities land before its families, so the wave's families migrate in parallel without touching core.

**Errors.**

- The compiler names the file, the line, and the fix for every refusal.
- In development, the native adapter warns once for an unknown token, a web-only prop, a missing root provider, and an unknown hook. Production builds strip the warnings and fall back without a message.

## Layer 1: structure and semantics

The part tree names every part a family draws and what an assistive technology learns about it, in a closed set of node kinds with typed attributes. Today's tree has seven kinds (`box`, `pressable`, `region`, `text`, `wrap`, `when`, `live`) whose attributes take any key, so a misspelled attribute does nothing.

| Node kind | Is | Web | Native |
| --- | --- | --- | --- |
| `box` | A part that groups or draws, with no behavior | An element with a `part` | `View` |
| `press` | What a person presses, and the intents it raises | A `<button>` or a role on the host | `Pressable` |
| `link` | A part with a destination, raised as the `follow` intent | `<a href>` | A press that calls the `openLink` capability |
| `field` | A text field | `<input>` or `<textarea>` | `TextInput` |
| `region` | Where passed content goes | A slot | A prop |
| `text` | Words from a prop | Text | `Text` |
| `layer` | A surface above the page | `popover` or `<dialog>` | A portal |
| `when` | Parts drawn while a prop holds | A conditional template | A conditional element |
| `live` | Words said to a screen reader | A live region | `announceForAccessibility` |

`wrap` goes: today it only draws a list row's link, which becomes a `link` node.

**Semantics on every node.** A role, a name (from words, a label prop, or another part), a description, states (`selected`, `checked`, `expanded`, `disabled`, `busy`, `current`, `pressed`, `invalid`, `required`), a value (`min`, `max`, `now`, `text`), named actions for screen readers, and `hidden`. Each is bound to a prop, a state, or the words registry.

| Role | Web | iOS | Android |
| --- | --- | --- | --- |
| button, link, tab, tablist, checkbox, switch, radio, radiogroup, menu, menuitem, progressbar, combobox, toolbar, alert, image | The ARIA role | The role of the same name | The role of the same name |
| heading | `heading` with a level | `header`, with no level | `header`, with no level |
| slider, spinbutton | The ARIA role and `aria-valuenow` | `adjustable`, with `increment`, `decrement`, and a value | The same |
| grid | `grid` | No role | `grid` |
| dialog | `dialog` and `aria-modal` | A label and `accessibilityViewIsModal` | A label, with the content behind it hidden |
| listbox, option, tree, treeitem, tabpanel | The ARIA role | No role: a label and the `selected` or `expanded` state | The same |

The roles React Native's newer `role` prop accepts on each platform are to be confirmed against its documentation before Phase 0 ends.

| State | Web | React Native |
| --- | --- | --- |
| selected, checked (including mixed), expanded, disabled, busy | `aria-*` | `accessibilityState` |
| current | `aria-current` | No state. The words registry adds the current word to the name, such as “current page”. |
| invalid, required | `aria-invalid`, `aria-required` | No state. The hint carries the words. |

**Virtual focus.** A combobox keeps focus in its field while the arrows move through its options, which the web expresses with `aria-activedescendant`. Native has no equivalent: the field's value carries the active option's words, and each move announces them.

**Keyboard focus.** On the web, focus belongs to the browser. On native, iPad with Full Keyboard Access and Android with a keyboard move focus between focusable views, and the focus capability follows it. Layer 4 covers the keys themselves.

**Nesting.** VoiceOver does not expose an accessible element inside another, and React Native's docs warn about it. So a press that holds other interactive parts is not itself an accessibility element. Its own actions become named screen-reader actions, such as “Move up” and “Move down” on a reorderable row, and the parts inside it stay reachable. The compiler refuses an interactive node inside another unless the family says how each is reached.

**Order.** Reading order follows the tree. Where a family needs another order, React Native 0.82's `experimental_accessibilityOrder` carries it on native.

**What the compiler refuses here**, as the decision record planned: an interactive node with no name, a role missing a state it requires, words outside a `text` node, and the nesting above.

## Layer 2: behavior

Behavior is a catalog of machines in core, 31 kinds today, each written once as a statechart and run by both adapters. A family composes machines and binds them to its props, events, and parts, and writes no behavior of its own.

**What a machine table holds.**

- **States**, nested one level deep where a mode has modes of its own, and **parallel regions** where two things progress at once, such as a landing glide and the page drawing the new order. Final states mark where a region is done.
- **Events**, each answered or marked `ignore` in every state, with each guarded set of answers ending in an unguarded one. The compiler refuses a state that leaves an event unanswered.
- **Context**: plain data, such as the held item. Values that change every frame live elsewhere, as described below.
- **Transitions**: an event, a guard, a target, an update to the context, and the effects the move runs. Guards and updates are named pure functions, and targets are static, so the compiler sees every path.
- **Requests**: `{ ask, guard?, accept, refuse }`, where `ask` names one cancelable event or several in order, and `accept` and `refuse` are each a way with its own target, update, and effects. The runner hands the platform the events and the context the request would leave. The web adapter sends them as `helix-before-*` through `requestChange`, and the native adapter calls `onBefore*` with an object that has `detail` and `preventDefault()`, each stopping at the first refusal.
- **Deadlines**: `after: { ms, ...way }` on a state. The compiler adds the effects that start a deadline as its state is entered and end it as the state is left, and the runner keeps them on the timers capability, so a host never sees them.
- **A cancel from any state**: one way that leaves every state. A runner stopping for good, as on unmounting, takes it and runs its effects except those that tell the consumer something.
- **Effects ride moves and states.** A move runs the exit effects of the states it leaves, deepest first, then its own, then the entry effects of the states it enters, outermost first. A one-shot effect, such as a haptic or an announcement, rides the move that causes it, and an effect that lasts while a state does rides its entry and exit. Each machine has a host module beside it that turns its effects into capability calls and into callbacks the family binds.
- **Pure functions** carry what a machine cannot, such as `passedCount` for where a dragged row lands. Each has a signature in the schema and a file of test vectors that any port must pass.

**What the compiler proves.** Every state is reachable from a state the seeds can produce, following static targets and setting guards aside. Every state other than a rest state has a cancel and a deadline, so nothing waits forever, which is how the pilot's landing could hang. Every request names both outcomes.

**Values that change every frame stay on the UI thread.** A drag's travel, a glide's offset, and the scroll near an edge live in the gesture and motion drivers, as Reanimated shared values updated with `useFrameCallback` and Reanimated's `scrollTo`. The machine hears only discrete events: lifted, passed a row, entered or left an edge, dropped, canceled. React renders only when one of those changes the state.

**Machines compiled to functions.** The compiler flattens nesting and parallel regions into a TypeScript module with one `switch` per state and numeric codes, so nothing interprets a machine at runtime and its names cost no bytes. States a stylesheet reads keep their names in a small table for the web's `:state()` marks, which 271 rules use. Core's interpreted helper grew Tour by 398 bytes against a 150-byte bar, and the names were the cost. Phase 0 measures compiled machines in Tabs and List against the bars. If a bar fails, that family keeps a hand-written pure function, as the conventions allow, and a differential spec runs it and its machine over every pair of state and event, so the two cannot drift.

**Server rendering.** Machines are pure, so they run on the server. A machine's first state comes from the seeds alone, so the server's render and the first render in the browser agree, as the conventions require of `willUpdate`. Most capabilities do nothing on the server. Locale and environment return what the request states, so the browser's first read matches. A collection is unknown on the server, which differs from empty, until the browser raises `collected`, as the conventions' `childrenKnown` already does.

**Events.** The library asks, then tells, and a refused request sends no notification. The headless manifest lists 13 `before-*` names sent by 61 elements, and the styled manifest 16 names sent by 64. Twelve events can be refused without a `before-` prefix, such as `select`, `dismiss`, `sort`, and `reorder`, and they keep their names, because renaming them would break the web. Inside a family, elements stop coordinating through bubbling events, as the decision record decided: an item and its set share the collection machine. The events a consumer hears keep their order on both platforms, the item's first and then the set's, each able to refuse.

**Collections are data.** A collection machine works over a list of keys, with each item's words, disabled state, and value, supplied by the set. On the web the list comes from the children. On native it comes from the children or, for a long list drawn in a scrolling window, from a `data` prop. Rows register by key, so a row that scrolls out of the window keeps its place, its selection, and its typeahead words.

**Values are seeds.** A written value starts the state and corrects it when it changes, and the component always holds its own state. A React prop that does not change cannot assert the same value twice, so each native component also exposes a ref handle whose setters apply a value as a web property write does.

| Machine | Families | Reference today | Pure pieces in core |
| --- | --- | --- | --- |
| Press | 6, and the press parts of many more | Button, native today | `pressType`, `plainClick`, once they take plain data |
| Toggle | 6 | The checked mixin | None |
| Disclosure | 8 in the page, 21 with overlays | The open mixin, Accordion | None |
| Overlay: opening phases, modal, focus scope, scroll lock | 16 | Popover, Dialog | The open-phase counter |
| Dismissal | 17 by Escape or a press outside, 7 that dismiss themselves | The dismiss controller and dismissible mixin | None |
| Single selection | About 22 | Tabs, native today | `resolveActiveItem` |
| Multiple selection, with ranges and select all | 17 | List, native today | `choiceValue`, `rangeAdd`, `chosenValues` |
| Roving focus | About 25 | The keyboard navigation controller | `rovingStop`, `inlineStep` |
| Virtual focus | 4: Combobox, Select, Command, Filter Input | The option window controller | None |
| Grid focus and tree focus | 6 and 4 | Table, Tree | `gridMove`, `treeArrow` |
| Typeahead | 15 | The keyboard navigation controller | `Typeahead` |
| Value range | 6 | Slider, Number Input | `clamp`, `nearest` |
| Hold to repeat | Number Input | Number Input | None |
| Text entry | 12 | Input, the field mixin | `own-rule` |
| Validation | 19, through the field mixin | The field mixin | `verdict-flags` |
| Date and time segments, calendar | 4 | Date Input, Date Picker | `date-segments`, `calendar`, `clock` |
| Reorder | 7 | List, native today | `reorderStep`, already exported to native |
| Resize drag | 4 | Splitter | Splitter's snap |
| Point drag | 5 | Color Picker | None |
| Swipe and paging | 3 and 2 | Drawer, Toast, Carousel | `swipe` |
| Long press | 2 | Speed Dial | None |
| Viewport pan and zoom | 4, and the later wave | The viewport mixin | None |
| Windowing and load more | 9 and 5 | The virtualize controller | `heights`, `waterfall` |
| Scroll state and scroll spy | 5 | Scroll Area, Outline | None |
| Navigation stack | 3 | Drilldown | None |
| Sequence | 2 | Tour | None |
| Timers: delay, countdown, idle, clock | 13, 2, 2, 3 | The timer controllers | `ticker` |
| Load state | 6 | Image | None |
| Reading cursor over chart data | 13 | The chart pointer controller | `reading-step` |
| Indicator | 4 | Tabs, native today | None |
| Media | 2 | Video | None |

**How a family uses them (decided October 11, 2026).** A source declares behavior at the level a reader thinks of it, and the compiler expands each declaration into the machines it means. Tabs' `collection` names the prop that holds the chosen item, its seed, and its events, and expands into single selection, roving focus over the tabs, typeahead, and the indicator its tree marks. List's adds a selection mode, which makes the selection multiple, and a `reorder`, which adds the reorder machine. The compiler writes the expansion into the intermediate form's `machines` key, with each binding resolved to a prop, an event, or a part, and refuses one that names nothing. A later wave adds a helper per behavior, such as `toggle` or `disclosure`. One machine can feed another through intents, so in a set where selection follows focus, roving focus raises `select` when it lands on an item.

## Layer 3: capabilities

A capability is a platform service a machine's effects call by name. Its contract is a schema in Rust, as the decision record planned, and the build generates its TypeScript interface. Core holds each contract with its web, server, and fake implementations, and the native implementation lives in the native adapter. Today most platform calls sit in the families themselves: `.focus()` in 54 headless families, `getBoundingClientRect` in 32, live regions in 29, and `ResizeObserver` in 16. Moving a family therefore means moving its calls behind capabilities.

| Capability | Contract | Web | React Native | Gap on native |
| --- | --- | --- | --- | --- |
| focus | Move focus to a part, restore it, read where it is | `focus({preventScroll})`, `activeElement` | `focus()` on element nodes for fields and keyboard focus; `sendAccessibilityEvent(node, 'focus')` for a screen reader | A screen reader's focus cannot be read, so restoring it is best effort |
| focusScope | Enter, contain, and restore focus | Tab loop, `inert`, `showModal()` | `accessibilityViewIsModal` on iOS, `importantForAccessibility` on Android | Partial |
| layer | Show a surface above everything else | `popover`, `dialog.showModal()` | A portal host at the root, inside Gesture Handler's root view, that provides the theme, direction, and collection contexts again | No top layer; stacked layers are ordered by the host |
| dismiss | Report a request to close, with its reason | Escape, a press outside, blur | A press on the backdrop, Android's back button, `onAccessibilityEscape` | None |
| position | Place a panel against an anchor, flip, and report the side | Floating UI | Element nodes' `getBoundingClientRect`, Floating UI for React Native, safe-area insets | None |
| measure | A part's box, and notice when it changes | `getBoundingClientRect`, `ResizeObserver` | `getBoundingClientRect` on element nodes from React Native 0.82, and `onLayout` for changes | Unknown before the first layout |
| measureText | Text width before drawing | Canvas `measureText` | `onTextLayout` after drawing, or Skia | No measurement before drawing |
| scroll | Scroll to an offset or item, scroll near an edge while dragging, lock | `scrollTo`, `scrollIntoView`, scroll lock | `ScrollView.scrollTo`, `FlatList.scrollToIndex`, `scrollEnabled`, and Reanimated's `scrollTo` during a gesture | None |
| window | Which slice of a long set to draw | The virtualize controller | `FlatList` or FlashList over the collection's keys | Delegated, not ported |
| announce | Say a message, politely or at once | A delayed status region | `announceForAccessibilityWithOptions` | None |
| haptics | lift, pass, drop, cancel, select, notify | Nothing | `expo-haptics` | Web has none, by design |
| openLink | Follow a destination | A link click | The app's router, then `Linking.openURL` | Modifiers, `target`, and `download` mean nothing |
| clipboard | Write text and report failure | `navigator.clipboard` | `expo-clipboard` | None |
| filePicker | Choose files | `<input type="file">` and dropping | `expo-document-picker` | No dropping |
| timers | A timeout, a shared tick, a frame, and pausing in the background | `setTimeout`, `requestAnimationFrame`, `visibilitychange` | The same, and `AppState` | None |
| environment | Reduced motion, color scheme, direction, font scale, platform | `matchMedia`, computed `direction` | `AccessibilityInfo` and `reduceMotionChanged`, `useColorScheme`, `I18nManager.isRTL`, `PixelRatio.getFontScale` | None |
| locale | The locale and `Intl`, for the words registry and the formatters | `Intl`, `navigator.language` | Hermes's `Intl` covers `Collator`, `NumberFormat`, and `DateTimeFormat`. `PluralRules`, `RelativeTimeFormat`, and `Locale`, which the words registry uses, come from FormatJS polyfills. | `formatToParts` on numbers is Android-only in Hermes |
| keys | Key events for a part with keyboard focus | `keydown` | Nothing in React Native on iOS or Android; a native module, to be measured in Phase 0 | No key events in core React Native |
| textInput | Caret, selection, a veto before input, paste | `setSelectionRange`, `beforeinput` | `TextInput` with `selection` and `onSelectionChange` | No veto before input |
| form | Submit a value, validity, reset | `ElementInternals`, `requestSubmit` | Nothing | Web-only; the app owns its forms |
| motionDone | Wait for an entry or exit to finish | `getAnimations().finished` | The motion driver's completion callback | None |
| vectorDrawing | Draw paths, shapes, and text | SVG | `react-native-svg` | None |
| media | Fullscreen, now playing, remote playback, captions | Fullscreen API, Media Session | expo-video | Casting needs a native module |

Two more capabilities wait for the later wave: `gpuDrawing`, which is WebGL on the web and Skia or expo-gl on native, and `renderer`, which drives an external renderer such as MapLibre or three.js on the web and MapLibre Native or expo-three on native.

**Gestures and motion are drivers.** A gesture driver tracks a gesture's travel and a motion driver animates values, both on the UI thread through Reanimated shared values on native. They send a machine only discrete events, such as lifted, passed a row, entered an edge, dropped, or canceled, and report each finish with its completion token. Both are contracts like capabilities, with web, native, and fake implementations, so a drag machine is tested in `verify` by feeding it synthetic events through the fake driver, and only the drivers themselves need devices.

**An app can replace an implementation through its setter**, as it already replaces `haptic` and `open`. The shadow-root, slot, upgrade, and attribute-reflection plumbing in core is not a capability: on native it becomes props, context, and style tables, so it belongs to layers 1 and 6.

## Layer 4: input and gestures

Machines hear intents and never inputs. Each platform's adapter turns its own inputs into the same intents, so a key on the web, a touch on a phone, a hardware key on a tablet, and a screen-reader action reach a machine as one event.

**The intents.** `activate`, `toggle`, `select`, `follow`, `moveFocus` (by direction, to first or last, by page), `typeahead`, `increment` and `decrement` (by step or by page), `moveItem` (to a place, or by one), `drag` (start, move, end, cancel), `resize`, `dismiss` (with its reason), `expand` and `collapse`, `scroll`, and `zoom`.

| Intent | Web | Native touch | Native hardware keyboard | Screen reader, both platforms |
| --- | --- | --- | --- | --- |
| activate, follow | Click, Enter, Space | Tap | Space or Enter on the focused view | The default action |
| select | Click, Space, or focus where selection follows it | Tap | Space | The default action, with the `selected` state read back |
| moveFocus, typeahead | Arrows, Home, End, Page Up and Down, letters | None: views have no focus under touch | Tab moves between views; arrows inside a set need the keys capability | The reader's own swipe moves its focus and raises no intent |
| increment, decrement | Arrows, Page Up and Down | A drag on the thumb | Arrows, through the keys capability | `increment` and `decrement` on an adjustable part |
| moveItem | A drag on the grip, or Space and then arrows | A pan on the grip after a small travel | Space and then arrows, through the keys capability | Named actions “Move up” and “Move down” on the row |
| dismiss | Escape, a press outside | A press on the backdrop, Android's back button, a swipe on a sheet | Escape | `escape` on iOS |
| expand, collapse | Enter, arrows in a tree | Tap | Enter | `expand` and `collapse` on Android, the default action on iOS |
| zoom | Ctrl and the wheel, a trackpad pinch | Pinch | Plus and minus, through the keys capability | Named actions |

**Keyboards are a requirement.** iPad with Full Keyboard Access and Android with a keyboard must reach every control. React Native moves focus between focusable views itself, but it delivers no key events to views on iOS or Android, so arrows inside a set need the keys capability, built as a small Expo module. It lands in wave 0, through the Phase 0 spike, because List and Tabs already move by arrows. Today the pilot's arrow keys and its Delete to dismiss reach no phone: they fire only in a browser through react-native-web, which this spec does not target.

**Right to left.** Direction is an input to every machine that moves along a line, read from the environment capability or a subtree's `dir`. Arrows and horizontal gestures mirror in a right-to-left layout, as the web's `inlineStep` already does.

**The gestures.** Tap, long press, pan with a minimum travel and an axis, swipe with a release velocity and snap points, pinch, and hover, which only pointer devices have. They compose as simultaneous, exclusive, or competing, and move through begin, activate, deactivate, and finalize, as Gesture Handler 3 defines them. The web lowers them to Pointer Events with pointer capture, and native to Gesture Handler 3, whose callbacks run on the UI thread. Both reach machines through the gesture driver of layer 3.

**A press, as React Aria defines it.** Its pointer type is mouse, touch, pen, keyboard, or virtual, where virtual is a screen reader's activation. Releasing outside the part cancels it, and so does scrolling.

**Every pointer-only intent needs another way in.** The compiler refuses a long press, drag, swipe, or pinch whose intent has no keyboard route on the web and no screen-reader action on native. React Aria's long-press documentation warns about exactly this gap.

**Gestures the library uses today**, which this layer has to carry.

| Gesture | Families | Native gesture |
| --- | --- | --- |
| Drag to reorder, with scrolling near an edge | Data Table, List, Listbox, Table, Tree, Video Playlist, Virtual List | Pan on the grip, with the scroll capability |
| Divider and column resize | Splitter, Sandbox, Table, Data Table | Pan on the divider |
| Thumb and point drag | Slider, Color Picker, Rating, Number Input's scrub, Scroll Area | Pan |
| Hold to repeat | Number Input's step buttons | Long press, repeating while held |
| Swipe | Drawer with snap points, Toast, Lightbox | Pan with velocity and snap |
| Paging | Carousel, Time Picker's wheels | A paged scroll view |
| Pan, pinch, and wheel zoom | Canvas, Lightbox, and the later wave | Pan and pinch, simultaneous |
| Long press and context menu | Speed Dial, Menu | Long press |
| Hover intent | Megamenu, Tooltip | Long press, or the part's own press |
| Chart hover, scrub, and tap | The 2D charts, Heatmap | Tap and pan |
| File drop | File Input | The file picker |

## Layer 5: motion

Motion is data: what moves, for how long, along which curve, and what happens under reduced motion. The web lowers it to CSS and the Web Animations API, and native lowers it to Reanimated 4 on the UI thread, both through the motion driver of layer 3. Today the stylesheets hold 176 transitions, 26 keyframe animations, and 18 entry transitions, while the native renderer animates six properties on the JavaScript thread.

**The tokens.** `duration-instant` (0 ms), `duration-fast` (120 ms), `duration-normal` (200 ms), and `duration-slow` (320 ms), and the easings `standard`, `emphasized`, `decelerate`, `accelerate`, and `spring`. Some are literals, such as `duration-instant` and two of the easings, and the theme engine's motion input scales the durations. `easing-spring` is a `linear()` curve sampled from a spring whose parameters were never recorded. It becomes a spring token with mass, stiffness, and damping: native passes them to `withSpring`, and the web keeps today's curve, checked against the spring within a set tolerance. In the Design Tokens Format Module, the durations are `duration` tokens, the curves `cubicBezier`, and the spring an `$extensions` entry, since the format has no spring type.

**The animatable set.** Opacity, the transforms (translate, scale, rotate), the colors (color, background color, border color), and sizes animate on both platforms. The compiler refuses a transition on any other property unless it is marked web-only.

- **Discrete properties** (`display`, `overlay`, `visibility`) do not transition on native. A part's entry and exit are its mount and unmount there, animated with Reanimated's entering and exiting animations.
- **A height that opens**, which the web animates through `grid-template-rows`, is a measured height on native.
- **Web-only motion**: `clip-path`, `backdrop-filter`, background position, and SVG path data. Native shows their end state.

| Construct | Written as | Web | React Native |
| --- | --- | --- | --- |
| Transition | A property from the animatable set, a duration, an easing, and a delay | A CSS transition | A Reanimated 4 CSS transition |
| Animation | Keyframes, a duration, an easing, iterations, direction, and fill | `@keyframes` | A Reanimated 4 CSS animation, which runs on Android, iOS, and the web |
| Entry and exit | The values a part starts from when it appears and ends at when it leaves | `@starting-style`, with `overlay` and `display` transitioning discretely | Mount and unmount, with Reanimated's entering and exiting animations |
| Following a gesture | A part's offset bound to a gesture's travel | A transform written each frame | A shared value, updated in a gesture callback on the UI thread |
| Settling | A glide or spring to a resting place after a gesture | The Web Animations API, whose `finished` promise ends it | `withTiming` or `withSpring` |
| Layout change | Parts that glide to their new places when an order changes | First, last, invert, play with the Web Animations API | A Reanimated layout transition |

**Reduced motion is required on every loop.** Each animation that repeats states its policy: `stop` draws a still frame, `crawl` slows it to a named duration, and `keep` runs it, as the toast's timer does. The compiler refuses a repeating animation without one. Everything else jumps to its end and skips exits.

| Under reduced motion | Web | React Native |
| --- | --- | --- |
| Transitions | Durations become 0.01 ms, so `transitionend` still fires, as `base.css` does today | The motion driver sets durations to 0 itself, because Reanimated documents reduced motion for `withTiming` and layout animations and not for its CSS transitions |
| Entries and exits | Instant | Instant, and exits skipped |
| Loops | The loop's policy, through `prefers-reduced-motion` | The loop's policy |
| Knowing an animation ended | `transitionend` and the `finished` promise | The motion driver's completion callback, since native has no `transitionend` |
| The setting changes while running | The media query updates | The environment capability listens for `reduceMotionChanged`, because Reanimated's `useReducedMotion` reads the setting only at start |

**A spring can be interrupted on native and not on the web.** CSS can only sample a spring into a `linear()` curve, which cannot react when a new target arrives mid-flight. Gesture settling therefore uses the Web Animations API on the web, which can be canceled and restarted from where the part is.

## Layer 6: styles and tokens

One closed style language writes every rule, and one token registry feeds both platforms, while the web's CSS stays equal to today's. The 193 component stylesheets hold about 3,560 rules over 215 properties, so the language has to express all of them for the web and name exactly which have no native form.

**What the stylesheets use today.**

| Feature | Use in the stylesheets | On native |
| --- | --- | --- |
| Flex layout | `display: flex` 180, `inline-flex` 98, `gap` 177 | Yes |
| Grid | `display: grid` about 104, subgrid 5 | No. A `columns` construct with fixed, `auto`, and `fr` tracks writes grid on the web and rows of flex on native. Template areas and subgrid stay web-only. |
| Logical box properties | Sizes, padding, margins, insets, borders, corners | Yes, except sticky and fixed position and overflow per axis |
| State and interaction selectors | `:host()` 1,494, `:state()` 271, `:focus-visible` 210, `:hover` 170 | Conditions resolved from props, state, and Pressable's `hovered` and `pressed` |
| `:has()` | 38 in 17 sheets | A condition on passed content, computed from props |
| Pseudo-elements | `::before` 75, `::after` 58 | Parts in the tree |
| `::slotted()` | 349 in 107 sheets | A style handed to children through context |
| Sibling and position selectors | `+` 86 in 40 sheets, `:nth-*` 47 | Named web-only constructs |
| Generated content and counters | `content` and counters 60 | Named web-only constructs, or text parts where native needs the words |
| Top layer and outside parts | `:popover-open` 12, `::backdrop` 9, `::part()` 30 | The layer node, or web-only |
| Vendor pseudo-elements | 27 | Web-only |
| `color-mix()` | 184 in 70 sheets | An OKLab mix on the device, with gamut mapping |
| Effects | `box-shadow` 118, `clip-path` 39, `mask` 36, `backdrop-filter` 27 | `boxShadow` yes. Clip, mask, and backdrop need native libraries |
| Motion | `transition` 176, `animation` 53, `@keyframes` 26, `@starting-style` 18 | Layer 5 |
| Web only | `print` in 121 media blocks, `forced-colors` 25, `cursor` 192, scrollbar styling, `touch-action` | Web only |

**The grammar.** A rule is `{on, when, set, values, slotted}`, where `on` names a part or region and every property takes one typed value.

| Value type | Written as |
| --- | --- |
| Length | Points, `rem(n)`, `em(n)`, `pct(n)`, `auto`, a space, size, radius, or border token, a reference, and `sum`, `difference`, `product`, `min`, `max`, or `clamp` of lengths |
| Color | A color or material token, `mix(color, percent, color)`, `alpha(color, n)`, hex, `transparent`, `currentColor`, or a reference |
| Number | A literal, or a layer, leading, or weight token |
| Duration and easing | A token, `ms(n)`, `linear`, `bezier(a, b, c, d)`, or a spring token |
| Shadow and gradient | A token, a list of offsets, blur, spread, and color, or `linear(angle, stops)` |

A reference is `hook`, `own`, `inherited`, or `measured`, each with a typed fallback. Conditions are a prop, an absent prop, a state, `disabled`, hover, pressed, `focusVisible`, `focusWithin`, a part, `dir`, a child's place, passed content, `reducedMotion`, `contrast`, a coarse or fine pointer, a box width from breakpoint tokens, and the web-only `print` and `forcedColors`. A viewport width is allowed only on a `layer` node, because the conventions forbid a component to read the viewport and make Dialog's layer the one exception.

**Web-only constructs are named, never raw.** The grammar lists each construct the web needs and native cannot draw: sibling and position selectors, `::part()`, vendor pseudo-elements, `:popover-open`, `::backdrop`, generated content and counters, subgrid, `print`, and `forced-colors`. Each is written as a typed construct that the compiler lowers to exactly today's selector on the web and leaves out on native. Raw selector text is refused everywhere.

**Lowering keeps today's CSS.** Where the source models something differently from the CSS it replaces, the web lowering writes the original form. A `before` part lowers to `::before`, and a condition on passed content lowers to `:has()`, while native computes it from props.

**A dry compile decides the grammar.** Phase 0 compiles all 193 stylesheets through the grammar before any wave and counts the rules it cannot express. Each one becomes a named construct or a reviewed web-only rule, until the count is zero. The three pilot families already needed 11 escape hatches, so this count gates the language.

**Tokens today.** `tokens.ts` holds 199 semantic tokens over seeds and primitives that the CSS derives in the browser. The theme engine, Rust compiled to WebAssembly, solves about 28 colors against a contrast target, and `paint.mjs` evaluates colors a third time for the docs, checked against Chromium. Most tokens are expressions: 34 are density arithmetic, 3 are radius multiples, 7 are derived from others, and about 95 colors are relative colors or mixes. Native has no token module, and the pilot's gallery types its tokens by hand. Only light and dark modes exist.

**The token pipeline.**

1. Each token becomes a typed expression, such as a dimension of `rem(2.5)` times the density seed, or a color with a light and a dark value. The CSS is written from the expression and held equal to today's `tokens.css`.
2. Rust in `helix/theme` evaluates the expressions with the CSS Color 4 gamut mapping `paint.mjs` uses, so the docs, the engine, and native share one implementation. The Chromium check stays.
3. One registry writes `tokens.css`, `tokens.json`, a Design Tokens Format Module file, and a native module per mode.
4. The engine also runs on the device as a native module built from the same Rust with UniFFI, as the decision record planned, so an app can derive a brand at runtime. Hermes does not run WebAssembly, and Expo Go cannot load custom native modules, so the gallery and apps without the module use colors derived at build time, and the provider recomputes size arithmetic in JavaScript.
5. A `HelixTheme` provider reads the color scheme, reduced motion, and the font scale, and feeds the `useTokens` hook. A nested provider stands in for `[data-color-mode]` and `[data-helix-theme]`.
6. Text follows the system's font size, capped per tier. Line height is computed after scaling, and control heights become minimums that grow with their text, so labels do not clip.
7. At runtime only colors passed through hooks are mixed, and the parser accepts `rgb()`, `hsl()`, and `oklch()` and gamut-maps them.

A higher-contrast mode, derived with the engine's contrast target of 7, would answer the decision record's question about phones' increased-contrast setting; it is not planned for now, by the owner's decision. To confirm against the React Native 0.82 docs: which `filter` functions work on both platforms, and the status of gradient backgrounds.

## Worked examples

Four of the hardest families, written in the spec's terms before any code, to test it. Each exposed a gap, now closed in the layers above.

**List: selection and reorder.** Machines: multiple selection, roving focus, typeahead, and reorder. The reorder machine, drawn below, has six states.

- A touch on the grip holds the page still, and travel past a small distance lifts the row. While it is lifted, the gesture driver owns the row's travel and the scroll near an edge on the UI thread, and the machine hears only that the row passed another.
- A drop at a new place asks with `before-reorder` and tells with `reorder`, and a refusal of either puts the row back. A drop at its origin, Escape, a cancel from the system, the held row's removal, or the list turning off reordering puts the row back without asking.
- Landing waits in two parallel regions, for the page to draw the new order and for the glide to end, with a one-second deadline that puts the row back. Every glide's end carries its move's token.
- From a keyboard, Space lifts the row and Enter drops it. A screen reader's Move up and Move down ask straight from rest.
- Unmounting cancels from any state with no notification, and a row drawn in a scrolling window stays pinned while it is held.

Gaps found: the page drawing the new order is an input, so the adapter raises `drawn` when the collection's keys change; and a request needs a refusal target, which core's helper lacks. The pilot's bug, a canceled drag that came back to life, cannot be written: its flags became states, and the edge scroll belongs to the lifted state's driver.

*A diagram in the original document: The reorder machine · six states, every exit named.*

**Dialog: overlay, focus scope, and dismissal.** On the web, `<dialog>` with `showModal()`, Escape, and a press on the backdrop. On native, the layer capability's portal, `accessibilityViewIsModal` on iOS and hidden siblings on Android, and Android's back button raising `dismiss` with the reason `back`. Focus returns to the opener on the web; on native a screen reader's focus cannot be read, so restoring it is best effort. Gap found: a portal at the root lost the theme and collection contexts, so the layer capability provides them again.

**Slider: value range and point drag.** On the web, arrows, Page Up and Down, and a drag on the thumb. On native, a pan on the thumb through the gesture driver, and `adjustable` with `increment`, `decrement`, and a value for screen readers. Right to left mirrors the arrows and the drag. Gap found: the semantics table needed separate iOS and Android columns, because `grid` and other roles exist on one platform only.

**Combobox: text entry, overlay, selection, and virtual focus.** Focus stays in the field while arrows move through the options. On the web that is `aria-activedescendant`. On native, the field's value carries the active option's words and each move announces them. A long option list draws in a scrolling window. Gaps found: virtual focus, now a machine and a semantic, and collections as data, so an option scrolled out of the window keeps its place and its typeahead words.

## Adapters and packaging

Each platform has one adapter that runs every family, and a developer on either platform imports the same family by the same name from the same package.

**The web adapter.** The Lit elements stay hand-written until a generated element meets its size bar. Their behavior moves to the generated machines, their platform calls move behind capabilities, and their events still leave through `requestChange`. A structural judge compares each element's server-rendered output with its tree: the same parts, nesting, roles, and ARIA bindings, so the template and the tree cannot drift apart. Server rendering and hydration follow the conventions unchanged, and `check:spec:dsd` keeps judging them.

**The native adapter.** One renderer reads the intermediate form, hosts each machine through `useMachine`, and reaches the platform through capability and driver implementations. It is split into modules for the tree, styles, machines, gestures, motion, and theme, under the limits in the engineering standards.

**The API a developer writes.**

- **Names.** A native component has its web element's class name: `HelixTabs`, `HelixTab`, `HelixTabPanel`, `HelixList`, `HelixListItem`, `HelixButton`.
- **Props.** The web's property names, in camel case. Regions are props, such as `start`, `end`, and `description`. Web-only members are absent from the native types.
- **Events.** `on` and the event's name without `helix-`, such as `onSelect`, `onBeforeReorder`, and `onReorder`. The event object carries `detail` as the web's does, with `preventDefault()` and `defaultPrevented`, so a handler that reads an event works on both platforms.
- **Values.** A written value is a seed that the component still updates, a changed prop corrects it, and a consumer who wants the last word refuses the `before` event and writes the value. A ref handle applies a value as a web property write does, and a field's handle adds a validate method. List gains a seed for its first value, as Tabs already has.
- **The root.** `HelixRoot` at the app's root holds the theme provider, Gesture Handler's root view, and the portal host for layers. `HelixTheme` changes the theme or mode for a subtree.
- **Extending.** A `parts` prop overrides styles by part name, and a `hooks` prop sets the web's custom-property hooks, so a consumer styles a native component as it styles the web element's parts and hooks. A headless native component draws the headless tier's tree with no styled tables, for teams that bring their own styles.

**Packages.**

| Piece | Decision |
| --- | --- |
| Export condition | Each family's subpath, such as `@fusion.dev/helix/tabs`, gains a nested `react-native` condition with its own `types` and `default`, placed before the web's `types`. A React Native app sets TypeScript's `customConditions` to `react-native` and gets the native types. |
| Peer dependencies | `react`, `react-native`, `react-native-reanimated` 4, `react-native-worklets`, and `react-native-gesture-handler` 3, all marked optional in `peerDependenciesMeta`, because the same package serves the web. The native entry throws an error that names any that is missing. `expo-haptics`, `expo-clipboard`, and `expo-document-picker` are optional, and without them those capabilities do nothing. |
| Versions | Expo SDK 58: React Native 0.88, React 19.3, Gesture Handler 3.2, Reanimated 4.7, and react-native-worklets 0.13, following the newest Expo SDK as each one ships, and supporting only that one. |
| Types | `.d.ts` files for each native component, generated from the intermediate form, with each event's `detail` typed. |
| Status | A status per platform in the manifest, so `helix api` and the MCP server tell an agent which families are native and what their props are called there. |
| Reference | Native API pages generated from the same source, shown by the site's platform preference. |

**Why Gesture Handler and Reanimated.** A drag or a glide on the JavaScript thread competes with the list's own renders, and both libraries ship in Expo Go and in nearly every production React Native app. A slower path without them would be a second implementation to keep correct, so a native app that uses Helix installs both. They are optional only in the package's metadata, because the package also serves the web. Tests stay free of both, because they run against fakes of the drivers.

**The gallery.** A committed private workspace at helix/app, with exact versions. It shows native examples written against the generated types and typechecked in CI, built by `expo export` in CI, and served as static files over HTTPS with a manifest written for each deployment. It runs in Expo Go, so it uses colors derived at build time.

## Verification

Seven judges hold the layer. The first five run on every pull request, devices run nightly, and audits run before each release.

| Judge | What it proves | Where it runs |
| --- | --- | --- |
| The compiler | Every source uses only the vocabularies, every reference resolves, every machine table is total, and two builds give the same bytes. Held families equal today's CSS after the build's flattening. | `verify` |
| Size bars | Each family's headless code and core's floor stay within their bars, as numbers. | `verify` |
| The structural judge | Each web element's server-rendered parts, nesting, roles, and ARIA bindings match its tree, beside the existing server-rendering check. | `verify` |
| Machine and pure-function specs | Each machine's transitions, guards, and effects as data, with no platform at all: a generated spec for every pair of state and event, property tests with fast-check over random sequences of events, and whole traces compared. Each pure function against its test vectors, and a hand-written machine against its definition over every pair. | `verify` |
| The conformance suite | Scenarios written as intents, including the shortest path to every transition with coverage reported, run against the web element in a browser and against the native component under React Native Testing Library. Each platform's harness turns an intent into its own inputs. The events, with their names, order, refusal, and detail, and the final states are compared per intent. Fields that differ by design, such as a dismissal's reason, are normalized, and an intent a platform lacks is declared per scenario. Drag machines run through the fake gesture driver. | Web: `verify`. Native: also verify, under Bun. |
| Devices | Maestro flows on an iOS simulator and an Android emulator press, drag, adjust, and use a hardware keyboard on each migrated family. They take a screenshot per family in each mode, at the default and the largest text size, measure a 1,000-row list's frame rate, and record a short video of each family for its reference page. | Nightly, macOS and Linux |
| Accessibility audits | VoiceOver with Accessibility Inspector, and TalkBack with Accessibility Scanner, each with a keyboard. Each audit is recorded in `helix/audits/<family>/<platform>-<date>.md`, with the device, the system and screen reader versions, the tasks, the result, and who ran it. | Before each release, by hand |

**Native tests run under Bun.** jest-expo runs under Bun like the repository's other checks, so CI keeps its rule of no Node on the runner, and the native half of the suite runs in `verify`'s shards within the five-minute budget.

A family is marked experimental on native until it passes every judge, and the status per platform comes from the last recorded result.

## Prior art

Each layer has a precedent, and none of them covers both web components and React Native from one checked source. Pages read on October 10, 2026.

| Project | What it does | What this spec takes | Where this spec differs |
| --- | --- | --- | --- |
| [Zag.js](https://zagjs.com/guides/building-machines) | Component behavior as state machines, with a `connect` step and an adapter per framework | The split between a machine and the parts it drives, and effects that clean up when their state ends | Zag's effects reach the DOM through a scope object, so it runs only on the web. Here an effect asks for a capability. |
| [React Aria and React Stately](https://react-aria.adobe.com/blog/introducing-react-spectrum) | State hooks that assume no platform, and web-only interaction hooks | Press, long press, and move as interactions with a pointer type that includes keyboard and virtual, and the rules that cancel a press | Aria returns DOM props. Here each input maps to intents on both platforms. |
| [Tamagui](https://tamagui.dev/docs/intro/why-a-compiler) | A compiler that extracts styles to atomic CSS on the web and flat styles on native, with tokens, themes, and swappable animation drivers | Tokens that become CSS variables, nested themes, and one motion description with a driver per platform | Tamagui falls back to runtime styling when a style is an open expression. A closed language never does. |
| [React Strict DOM](https://react.github.io/react-strict-dom/api/css/) | Meta's subset of web elements and CSS, rendered on React Native | Its support table, as evidence of what a style language can promise natively: no grid, no `calc()`, no keyframes, no fixed or sticky position | It brings the web's API to native. This spec writes a neutral source and lowers it to each. |
| [Design Tokens Format Module 2025.10](https://www.w3.org/community/reports/design-tokens/CG-FINAL-format-20251028/) and [Resolver](https://www.designtokens.org/TR/2025.10/resolver/) | The W3C community group's token file format, with typed tokens, aliases, and modes | The token types and the modes as the registry's interchange format | There is no spring type, so springs go in `$extensions`. [Style Dictionary](https://styledictionary.com/info/dtcg/) does not yet fully support 2025.10, so the Rust compiler writes each platform's format. |
| [Gesture Handler 3.0](https://swmansion.com/blog/introducing-gesture-handler-3-0-hook-based-api-deeper-reanimated-integration-more-9185b0c8e305) | Native gestures on the UI thread, with hook-based gestures and composition, New Architecture only | Composition as simultaneous, exclusive, and competing, and gesture states as begin, activate, deactivate, and finalize | None |
| [Reanimated 4](https://docs.swmansion.com/react-native-reanimated/docs/css-animations/animation-name) | Animations on the UI thread, including CSS-shaped transitions and keyframe animations on Android, iOS, and the web | The native lowering of layer 5, and “jump to the end and skip exits” as the reduced-motion default | None |
| [React Native 0.82 element nodes](https://reactnative.dev/docs/element-nodes) | DOM-like nodes on refs, with `getBoundingClientRect`, `focus`, and pointer capture | One shape for the measure and focus capabilities on both platforms | Native measurement stays asynchronous where layout has not run. |

## Migration

Button, List, and Tabs are rebuilt on the spec first, and no wave starts until every judge passes for those three. Then the families move in waves ordered by the machines and capabilities they need, so each wave builds on the last. Phase 0 and the waves stay on the proof-of-concept PR, and nothing native merges until development is done; the PR splits near the end if it meets GitHub's limits. Development tracks the newest Expo SDK, and native output publishes once its SDK is stable.

**Phase 0: the pilot, rebuilt.**

1. **The style spike.** All 193 stylesheets through the grammar, and the count of rules it cannot express brought to zero. It decides the style language before anything is built on it.
2. **The size spike.** Tabs and List on compiled machines, measured against the size bars. It decides whether machines compile into the web elements or stay as the specification of hand-written functions.
3. **The contract.** The versioned file, its schema and types generated from Rust, the machine and capability formats, and every refusal the compiler owes.
4. **The judges in CI.** `helix family build --check` and `helix family check` in `verify` by name, two builds compared, numeric size bars, the structural judge, the neutral sources in the scoped checks, and the native tests under Bun.
5. **Core.** Machines for press, single and multiple selection, roving focus, typeahead, reorder, validation, and indicator, compiled to functions. Their pure functions with test vectors. Capability contracts with web, server, and fake implementations for focus, measure, scroll, announce, haptics, openLink, environment, timers, locale, keys, and form, with the `Intl` polyfills. The gesture and motion drivers.
6. **The web elements adopt them.** Button, List, and Tabs move their behavior to the machines, with every spec, baseline, and server-rendering check unchanged.
7. **The native adapter.** Split into modules, on Gesture Handler 3 and Reanimated 4, with the native capability implementations. The review's renderer findings close by construction: moves are states with tokens, landings happen in layout effects, and rows group for VoiceOver.
8. **Tokens.** The typed registry, its evaluation in Rust, the native modules per mode, and `HelixRoot` with `HelixTheme`.
9. **Tests.** Machine specs, the conformance suite on both platforms, and Maestro nightly.
10. **Proof of the CSS.** Tabs and List go back through held, so CI proves equality with the CSS they replaced.
11. **The keys capability.** A small Expo module that delivers arrow keys on iPad and Android.
12. **Packages and the gallery.** The `react-native` condition, generated types, optional peers, and the gallery committed as `helix/app` with native examples.
13. **The site.** The platform preference beside “API reference”, native reference pages generated from the intermediate form, and the gallery hosted on fusion.dev over HTTPS with the “View on your phone” dialog, rebuilt from the saved experiment.

**The waves.** Families are from the behavior survey of October 10, 2026, reordered where one family composes another. Wave 7 is the later wave the owner set aside. Graph, Orb, and Strands join it because they draw through the same kind of renderers and shaders.

| Wave | Families | New machines | New capabilities |
| --- | --- | --- | --- |
| 0 | Button, List, Tabs (3) | Press, selection, roving focus, typeahead, reorder, validation, indicator | Focus, measure, scroll, announce, haptics, openLink, environment, timers, locale, keys, form |
| 1 | Badge, Blockquote, Breadcrumbs, Button Group, Card, Checkbox, Checkbox Group, Code, Description List, Divider, Empty, Flex, Grid, Icon Button, Kbd, Meter, Motion Toggle, Progress, Quote, Radio, Skeleton, Skip Link, Stat, Steps, Switch, Text, Toggle, Toolbar, Trend (29) | Toggle | None |
| 2 | Accordion, Announcement, Avatar, Callout, Code Block, Copy Button, Format Date, Icon, Image, Loader, Tag, Timeline (12) | Disclosure, self-dismissal, timers, load state | Clipboard |
| 3 | Color Picker, File Input, Input, Number Input, Pin Input, Rating, Slider, Textarea (8) | Text entry, value range, point drag, hold to repeat | Text input, file picker |
| 4a | App Header, Dialog, Drawer, Megamenu, Menu, Navigation, Popover, Speed Dial, Toast, Tooltip, Tour (11) | Overlay, dismissal, swipe, long press, navigation stack, sequence | Layer, focus scope, position, dismiss, motionDone |
| 4b | Color Input, Combobox, Command, Date Input, Date Picker, Filter Input, Option, Pagination, Select, Time Input (10) | Virtual focus, date and time segments, calendar | None |
| 5 | Carousel, Chat, Data Table, Drilldown, Lightbox, Listbox, Log, Notifications, Object Inspector, Outline, Scroll Area, Splitter, Table, Time Picker, Tree, Video, Video Playlist, Virtual List (18) | Grid and tree focus, windowing, scroll state, resize drag, paging, viewport pan and zoom, media | Window, media |
| 6 | Area Chart, Bar Chart, Canvas, Donut Chart, Heatmap, Legend, Line Chart, QR Code, Scatter Chart, Sparkline (10) | Reading cursor | Vector drawing, measureText |
| 7 | Map, the six spatial charts, Aura, Sandbox, Graph, Orb, Strands (12) | Renderer drivers, shaders, an editor | gpuDrawing, renderer |

The order follows what each family composes and uses. Pagination is in wave 4b because it composes Select, Option sits with the families that list options, Time Picker waits for paging in wave 5, and Navigation waits for Megamenu in wave 4a. Typeahead, validation, keys, and form are in wave 0 because List, Button, and the wave 1 controls already use them, and viewport pan and zoom lands in wave 5 with Lightbox. The counts sum to the repository's 113 families.

**After wave 1**, the simulator companion lands in the public `helix` CLI: it opens a reader's own iOS simulator or Android emulator on a family's examples, as the owner decided. Device recordings come from the nightly device runs, which record a short video of each family for its reference page.

**Each wave runs the same way.** Its new machines and capabilities land first, under the governance rule. Then its families migrate in parallel, each landing held and then flipped to generated. The wave is one PR, kept under the 100 commits a rebase merge allows, and it merges once its families pass every judge.

## Phase 0 results

The two spikes ran on October 11, 2026, and the contract work started the same night. Each result is on the proof-of-concept PR.

**The style spike.** `bun run survey:style` in helix/neutral reads every hand-written stylesheet in the styled package against layer 6's grammar, and two runs give the same bytes. The branch has 188: the five Tabs and List sheets are generated now.

|  | Total | Expressible | Web only | Not expressible |
| --- | --- | --- | --- | --- |
| Rules | 3,516 | 2,277 | 251 | 988 |
| Selectors | 4,110 | 3,676 | 130 | 304 |
| Declarations | 10,565 | 8,778 | 477 | 1,310 |
| At-rules | 256 | 100 | 149 | 7 |

Of the 988 blocked rules, 839 have one reason. The additions that unblock the most, in order: SVG paint and geometry (149 rules), grid placement (119), part names for shadow nodes that have none (105), a web-only reset for `all: unset` (54), a visually hidden construct and clipping (48), conditions on passed content (41), prop prefix and suffix matches (40), a prop not equal to a value (29), physical insets (29), and the material's backdrop blur (27). After those, each addition unblocks 25 rules or fewer.

What the survey found wrong or missing in layer 6:

- No breakpoint tokens exist. The seven container queries use five literal widths, and `container-type` is not in the grammar.
- Material has no property for its blur: `backdrop-filter` is missing.
- `all: unset` is in neither the grammar nor the web-only set.
- Prop conditions lack not-equal (35 rules) and prefix or suffix matches (40).
- Negated states, such as `:not(:disabled)` and `:not(:state())`, appear 129 times and are not stated.
- The index place and the web-only `:nth-*` overlap, and “not the last” has no place.
- `visibility` is a discrete transition and is not an allowed property.
- The animatable set lacks `grid-template-rows`, `backdrop-filter`, `outline-color`, and `caret-color`.
- Viewport lengths are missing, and Dialog, Drawer, Command, and Lightbox use them.
- `:defined`, `:focus`, `:checked`, `:empty`, and `::placeholder` are unlisted.
- The contrast condition has no uses.

**The size spike.** Tabs ran on compiled roving-focus and single-selection machines. Core's floor grew 885 B gzip against its 600 B bar, about 230 B of dispatch per machine, while Tabs' own code shrank 150 B. Roving focus alone cost 333 B and single selection 557 B.

**Decision: on the web, the elements keep hand-written pure functions, and each machine is their specification.** A spec holds each function to its machine over every pair of state and event, as the verification table's hand-written machine already allows. The compiled modules run in the native renderer. The keyboard controller's arithmetic is now `rove`, held to the roving-focus machine at a cost of 33 B on the floor. The spike's adoption of the generated modules is saved in the gitignored `.local/spike/web-adoption.patch`.

**The contract so far.**

- The intermediate form carries version 1.0, and the native runtime refuses another major.
- Each kind of node takes a fixed set of attributes with typed values, and a role is one of the five the pilot uses.
- Every name resolves: `bind()`, `not()`, `when()`, `sends`, the collection's fields, each rule's target, each condition and its value, `own()` across a family, and each item's collection.
- The press that chooses an item says so with `chooses`. A List row borrowed the `select` event's name for it before.
- `helix family build --check` compares a second build with the first, and `check:families` runs every family check in `verify`'s floors job.

**Later the same night.**

- Every field of the form is typed in Rust: a prop's type and default, the collection and its item, and each node's attributes. `dir` and the calculation's operator are closed sets.
- `helix family types` writes the form's TypeScript from the structs with ts-rs, walking every type the form reaches, and `helix family build` writes its JSON Schema with schemars. The native runtime imports the generated types, read-only at any depth, and holds no copy. The copy it had called `tag` optional; the compiler always writes one.
- `helix family machines` compiles each machine in core to its flat module. A machine must be total, closed, reachable and ordered, or it does not compile. Every module has one shape, `start`, `step`, `entering`, `expire`, `cancel` and `mark`, so one runner runs them all, and `conforms` in `conformance.ts` holds each module to the reference interpreter over every state, event, deadline and cancel.
- A headless or styled source with a field its helper does not take is refused.
- The compiler is split into modules under 400 lines, and Clippy's `too_many_lines` is forbidden in it. Biome holds the machines, `rove`, and helix/neutral to cognitive complexity 12, with the pilot's renderer listed by name until the adapter split. A machine may not reach `Date`, `window`, `document`, or timers. `check:lengths` holds every TypeScript and Rust file to 400 lines, with the 342 files over it today listed, and the list only shrinks.
- A change to a neutral family's source scopes the browser checks to that family.
- All eight Phase 0 machines are written and compiled: press, single and multiple selection, roving focus, typeahead, reorder, validation, and indicator, with 189 specs and about 250,000 checks. Each describes the web behavior it names as it is, cites the web spec each case restates, and records where the web or the native pilot looks inconsistent. The reorder machine replaces the pilot's drag flags with states and events that carry tokens.

Also landed: the structural judge renders each web element on the server and holds its parts, nesting, roles, and decorative nodes to its tree, with its defaults and with each attribute that turns on a `when`; all ten renders agree. And native words now start in the page's color, as `body` gives the web: plain words in a tab panel were black on black in dark mode.

**What writing the machines taught the format.** Each point needs the owner's call before the native host is built.

- Effects run only when a state is entered, so the indicator, validation, and reorder machines each added states that exist only to run effects. Effects on a transition would remove them.
- A refused request leaves the context as it was. Multiple selection moves its anchor in an event of its own because the web moves it before asking, press cannot keep a refused Enter's key note, and reorder's canceled words name the last move's item.
- A request has one `ask`, and reorder's two events, the one before and the one after, share it.
- Effects take no arguments, so the length of a wait, such as typeahead's half second, lives in the host.
- A machine's functions may not take the names a compiled module exports, such as `start`, `step`, and `enter`; the compiler refuses them with a sentence.

**The proof of the CSS, run by hand.** Each of the five Tabs and List tables was held to the hand-written stylesheet it replaced, as main still has it, with `helix family check`. List's root and the tab panel ship the same bytes. The other three differ by changes the pilot made on purpose or that mean the same thing: Tabs root has the `width="full"` rules this branch added; the tab writes `:not(:disabled, [aria-disabled="true"]):hover` where the original wrote `:hover:not(...)`; and the list item's start slot became a part, so its rule selects `[part="start"]::slotted(*)` and the part itself carries the muted color with `display: contents`, a slot's default. The visual baselines pass on the generated sheets. Holding the tables to copies of the originals would mean keeping hand-written sheets again, so the check stays a one-time record here unless the owner wants it in CI.

**The format revision, decided October 11, 2026.** The owner accepted these recommendations, and the compiler and the machines move to them together.

- **A move carries effects.** A way may list `effects`, and a move runs them in one order: the exit effects of the states it leaves, deepest first, then the way's own, then the entry effects of the states it enters, outermost first. The compiled `step` returns them with the move as data, and the host performs them. Entry and exit effects stay for what belongs to a state, and states that existed only to run an effect go.
- **A request is two moves.** A request is `{ ask, guard?, accept, refuse }`, where `accept` and `refuse` are each an ordinary way with its own target, update, and effects. A refusal can change the context too, as the web moves a range's anchor before it asks.
- **A request asks one or more events, in order.** `ask` names one cancelable event or a list of them. The host sends them in order and stops at the first refusal, so reorder's `helix-before-reorder` and `helix-reorder` are one request.
- **An effect may take a literal argument.** An effect is a name or `{ effect, with }`, where `with` holds literals, such as `{ effect: 'wait', with: { ms: 500 } }`. Anything that depends on the moment stays in the context.
- **A deadline is `after`.** A state may give `after: { ms, ... }`, a way taken when the state has lasted `ms`. The compiler adds the effects that start and end the deadline, owned by the state, and the timers capability every host shares discards a deadline that ended with its state.
- **One level of nesting, parallel regions, and final states.** A state may hold child states and name its `initial` one; a child answers what it names and its parent answers the rest. A state may instead hold regions, each with its own states and `initial`, where at most one region answers any event and a region's `final` state marks it done; the parallel state's `done` way is taken when every region is done. The compiler flattens both into the same switch, so nothing interprets a machine at runtime.
- **A cancel from any state.** A machine may give `cancel`, one way that leaves every state, which the compiled module exports as `cancel`.
- **Every set of answers ends unguarded.** A list of ways ends in a way with no guard or in `'ignore'`, so what happens when no guard passes is written down, as Layer 2 already requires.
- **No held copies of the CSS in CI.** The visual baselines and the structural judge guard the web output; the hand-run proof above stays the record.
- **The hosted gallery answers `/message`.** Expo Go's retries are stopped by an endpoint the deployment answers; what it must answer is proved on a device before the site work.

**The revision landed on October 11, 2026.** The compiler, the format's types, a reference interpreter that says what each part means, and all eight machines moved together. Every machine compiles under the new rules, and each spec holds its compiled module to the reference interpreter over every state, event, deadline and cancel: 232 specs in 14 files.

- **What went.** Every state that existed only to run an effect on entry, every timer token with its `wait` effect and `EXPIRE` event, and multiple selection's `ANCHOR` event, since a refusal now moves the anchor itself.
- **Four places now match the web.** Roving focus no longer focuses the item a press starts from. Single selection announces a choice of nothing and leaves the set unresolved. Press keeps keyboard and pointer presses going side by side in two regions. A refused nudge in reorder names the item it nudged.
- **Parallel regions.** Press uses them. Reorder tried them for its landing, but waiting for the glide as well as the page changed when a landing ends, so the landing stays one state that ends when the page draws.
- **Gaps left open.** A guard reads the context before the move's update, so a target that depends on the updated context needs a guard that repeats the update, as validation's `showsJudged` does; moves taken after an update without an event would remove that. A deadline cannot carry the time left across a remount, so typeahead restarts its 500 ms there, where the web counts from the last letter. A long press's claim on the next click crosses press's regions, so it lives in the context. And `coverage` names only the states `start` reaches, so a machine that always starts in one state adds a walk of its own.

**Capabilities, the runner, and the first native module, October 11, 2026.** Each is on the proof-of-concept PR.

- **The eleven wave 0 capabilities** are contracts in Rust, which `helix family capabilities` writes into core, each with a slot and its setter and with web, server, and fake implementations. A review moved scroll's `lock` to name the layer that holds the page, and gave a key press `claimed`, which typeahead needs.
- **`run` runs any compiled machine.** Each event runs to completion, a move commits before its effects, a request asks its events in order, and deadlines run on the timers capability. `revise` takes a property changed partway through, and a stop runs the cancel without telling the consumer. Every machine but indicator and reorder has a host module that maps its effects to capabilities and to callbacks a family binds.
- **The workspace moved to Bun 1.4.3**, because Jest cannot start on 1.1.43. Native specs run under jest-expo with React Native Testing Library on Bun, with Reanimated and worklets as their published mocks.
- **`useMachine` hosts a compiled machine in React Native**, drawing each move before its effects run, and every capability but keys has a native implementation. Hermes lacks PluralRules, RelativeTimeFormat, and Locale, so the locale capability's polyfills come next.

The adapter's drivers, renderer, and bindings, later on October 11, 2026. Each is on the proof-of-concept PR.

- **The gesture and motion drivers** are contracts beside the capabilities, with web, server, and fake implementations in core and native ones on Gesture Handler and Reanimated. The gesture driver tells a machine only down, lift, pass, drop, and cancel, and the part follows the pointer on the UI thread between them. Its lift is Gesture Handler's activation with the slop as its minimum distance, which both platforms measure in a straight line, as core's reorder machine does. The motion driver places a part or glides it to a frame and calls back once it arrives, and a glide stopped or replaced never calls back.
- **The drawing half of the pilot's renderer moved into the adapter's modules.** `element(family, useBehavior)` draws any family from its intermediate form, and what a part does comes from the machines through one seam: a binding laid over the part's view, its states read as conditions of its style, and the element's marks read by every part.
- **`behaviorFor(family)` composes the machines the expansion binds.** It reads them once, as the element is made, so every render runs the same hooks: the item's join, the set's selection and keys, and a press for each part that takes one. A choosing press tells its event, the set hears it as it bubbles on the web, and then the set chooses. A tab's link opens once its choice is sent, and a refusal at the tab or the set keeps both.
- **Gap: the form does not say how a set's keys move.** A set that chooses one wraps and chooses on arrival, and a set that chooses many only moves focus, stops at its ends, and leaves Left and Right to its rows, as the web's tabs and list do. The composer reads these from the set's kind until the expansion binds them.
- **Hermes still lacks Locale, PluralRules, and RelativeTimeFormat**, so the native install loads FormatJS's polyfills for them behind FormatJS's own checks, with English data. An app with words in another locale loads that locale's data from the same packages. hermes-intl, a native module built on ICU4X, is a faster replacement for an app with a development build, and it does not load in Expo Go.
- **The indicator draws natively.** Its host measures the chosen item and the surface through the measure capability and moves the mark through the motion capability. The surface is the box that holds the mark, or that box's content where it scrolls. The mark's frame is its style resolved at the placement, so an underline keeps its offset, and its glide takes the style's transition. A binding can now ask for a part drawn as Reanimated's view and wrap a part's view, which the reorder binder needs for Gesture Handler's detector. A device still has to confirm the mark's travel on the UI thread, its place while the strip is scrolled and right to left, and the first placement, where the mark's state and its motion arrive on different threads.
- **The reorder host maps every effect to a capability.** A family hears each item's drag for as long as items may move, since a drag hears only a pointer it heard go down, and the drag's stops include lines through the scroller's edge zones, so an edge scroll starts as the pointer enters one. Gaps the native binder handles: the gesture driver's follow ignores scrolling, a drag's stops are fixed for its life, nothing puts a landed item at rest, and each frame of an edge scroll commits a move. Gaps in the format: `track` runs after the press it should hear, `dragging` checks neither the pointer nor the item, and no capability hears Escape outside a focused part.
- **A list's rows move natively.** The set holds the reorder machine, core's host, every row's drag, and the page's scroll lock while a pointer is down. Each row draws three views: a place the set measures, the view the gesture driver moves after the finger, and the row the motion driver glides. The others make room only as the lifted row passes them. The gesture driver now shifts a dragged part by the scroll under it, and core's host counts that scroll where the row is let go. Still open: a drag's stops go stale after an edge scroll, so the lifted row can pass another up to one row early or late, and every row carries the extra views and a Reanimated host even while reordering is off.
- **Every token is typed and evaluated in Rust.** All 200 tokens in tokens.ts parse to typed expressions that print back as written, and each is evaluated per mode by a port of paint.mjs, which a spec holds to the same hex for every color. `helix family tokens` writes a module per mode and a module of each token's kind, and check:families runs it. paint.mjs clips each channel into sRGB, as Chromium does, where its header claimed CSS Color 4's chroma reduction.
- **`HelixRoot` and `HelixTheme` exist.** The root installs the capabilities as it first draws, holds Gesture Handler's root view, and gives the theme. A theme inside another takes what it does not change, and the outermost follows the system's scheme. The renderer gets each length as px, each time as ms, and each font family as the platform names it, and `useTokens` gives an app the numbers. Font scaling, the Design Tokens Format Module file, the UniFFI module, and typed builders in tokens.ts are still to come.
- **The gallery runs on the new adapter on the iOS simulator.** Tabs choose, glide their mark, switch panels, and follow links; a list chooses several rows; and a row drags to a new place and lands. The device found a bug the specs missed: a quick tap calls `onPressIn`, `onPress`, and then `onPressOut`, because React Native holds press-out for 130 ms, so the press binder now takes `onPress` while a finger is down as the release over the part.
- **The native runtime is a package of its own.** `@fusion.dev/helix-native`, in `helix/native`, holds the renderer, the machines, the theme, the capabilities, and the keys module. `@fusion.dev/helix` ships `./button`, `./list`, and `./tabs` with a `react-native` condition ahead of its types and default, and every React and React Native peer of both packages is optional, so a web app installs no React Native. The new package's first publish was by hand, as `0.0.0-dev`, on October 11, 2026, and both release workflows are registered as its trusted publishers.
- **The keys capability has a native module.** On iOS it swaps `UIApplication.sendEvent` and reads each `UIPressesEvent`; on Android it stands in front of the window's callback. A press waits up to 100 ms on the main thread for JavaScript to claim it and answer whether it took it. The contract gained `listenAnywhere`, which hears a press before any part, as reorder's Escape needs. Expo Go and Jest have no module, so there the components hear no keys and nothing fails. The iOS half ran in a release build on the simulator. The Android half compiles in a workflow of its own, `native`, which runs only when the module's Android files change: its first run took 5 minutes 43 seconds and cached 39 MB.
- **The form says how a set's keys move.** A collection declares `keys: { chooses, keeps, wrap }`, required, and the compiler refuses a kept key that moves no focus: Tabs wrap and choose on arrival, and List stops at its ends and keeps Left and Right for its rows. That closes the gap above, and the composer no longer reads the set's kind.
- **The gaps the owner listed are closed.** A held row is heard again after an edge scroll, so it passes the others at their places. Rows draw plain views while reorder is off. A move that changes nothing drawn skips the render. The reorder host numbers each press and checks the pointer and the item, and Escape reaches it through `listenAnywhere`. List's events carry the sending element's value as `target.value`. The theme and sandbox pages wait for their preview to draw before `helix visual` takes a picture.
- **Focus moves on a phone.** React Native moves keyboard focus to a plain view only where the app turns on `enableImperativeFocus`, and a library cannot turn it on. The keys module now holds the view roving focus moves to, so the next key starts there, and on Android it also asks the item's Pressable for the system's focus, which a Pressable can take. The simulator showed each press starting at the item focus had just moved to. Arrow keys, Tab, and the iPad's focus ring still need a device.
- **A part has one drag at a time on every platform.** A later drag of the same part replaces the earlier one, and a press already down carries on into it and passes the later stops, on the web, in the fake, and in the native driver alike.
- **A phone's text size scales Helix.** The token modules keep rems as rems, and the theme scales them by the reader's text size and draws again when it changes. Text sizes and line heights grow to the largest accessibility size, 3.571 times on iOS. Padding, gaps, radii, icons, and control heights stop at iOS's largest standard size, 1.353 times, as the owner decided after the first device run showed a List row wrapping a letter per line. Helix draws its own text with React Native's `allowFontScaling` off, so nothing is scaled twice, and a tab strip that overflows scrolls.
- **The gallery is a package.** `helix/app` is private and runs the families' own examples through a JSX adapter. Its `export` writes a static gallery that Expo Go opens, with manifests written at build time, and two exports give the same bytes. Expo Go retries `/message` every 2.1 seconds against every answer but one: a WebSocket accepted and held open drew 1 request in two minutes, against 56. `/message` goes to the host the bundle is on.
- **The conformance suite runs on both platforms.** 28 scenarios with 94 intents for Button, List, and Tabs run against the web elements in Chromium and WebKit and against React Native in Jest. Each CI job writes its own record, and a `conformance` job compares them; no record is committed. What it found is fixed: the native Button and List hear their keys and treat disabled rows as the web does, the web Tabs moves to a tab by its first letters, and native typeahead passes over an item with no words, as the machine says.
- **The site has a platform preference.** Web or Native sits beside API reference in Preferences. Under Native, the reference for Button, List, and Tabs is generated from the modules `helix family components` writes, and a family with no native component says so in one line.
- **Devices run each night.** `native-devices` builds the gallery in Release and runs Maestro flows on an iOS 27 simulator and an Android 15 emulator: presses, a row's drag, hardware keys on Android, screenshots in light and dark at the default and largest sizes, a short video per family, and the frame rate of a 1,000-row list, about 60 a second on iOS. It runs only when the native sources changed since the last passing run, and its first full pass was on October 12, 2026. Maestro cannot send arrow keys to an iOS simulator, or a screen reader's adjust action to either platform.
- **fusion.dev hosts the gallery.** The site's Vercel build exports `helix/app` under `/helix/app`, which answers Expo Go with the manifest for its platform and a browser with a page about the gallery. A route at `/message` accepts Expo Go's WebSocket and holds it for up to 800 seconds, as the owner decided on October 13, 2026: under `vercel dev` Expo Go opened 1 connection in two minutes, against 56 before. Previews sit behind Vercel's deployment protection, so the socket is proved on Vercel itself once the project merges.
- **The sandbox opens an example on your phone.** For a family with a React Native version, “View on your phone” shows a code beside the steps, or a button on a phone. The code opens `/helix/app/open/<family>/<example>`, which sends a phone into Expo Go at that example and shows a computer the code again. Under the Native platform the sandbox shows the example's TSX, the file the phone runs, without writing that choice into the address.
- **tokens.ts is written with typed builders.** All 200 tokens are calls such as `rem(2.5)`, `times(rem(0.25), density)`, and `mix(...)`, so a wrong unit or a misspelled function is a type error. The registry reads them as syntax, tokens.css is byte-identical, and the registry also writes a Design Tokens Format Module 2025.10 file with a Resolver for the modes and the density stops, valid against the published schemas. The spring's physics, damping 14.2, mass 1, and stiffness 100, are a proposal for the owner.
- **The theme engine runs on the phone.** A UniFFI module in `@fusion.dev/helix-native` derives a brand's colors on the device, and `HelixRoot`'s `seeds` uses it where the module is present and the build-time colors where it is not. On the iOS simulator it matched the WebAssembly engine for 25 intents in both modes, every one of 2,252 colors, in about 7 ms. Releases build the engine on macOS and Linux and refuse to publish without it. Colors derived from other colors, density, and radius are not yet derived on the device.
- **Nothing generated is committed.** The native runtime's types and token modules, like the conformance records, are written by the build that needs them.
- **Phase 0 is built.** Wave 1 starts once every judge passes for Button, List, and Tabs in CI, the engine's Android half included, which has not compiled yet.

## Wave 1 results

- **Wave 1 is built (October 16, 2026, PR #429).** 37 families are written once in `helix/neutral` and drawn on React Native, experimental, under the `react-native` export condition. The shared grammar, vocabulary and native runtime landed first; then 1a: Flex, Grid, Text, Code, Divider, Quote, Blockquote, Kbd, Skip Link, Description List, Card, Empty and Icon; 1b: Checkbox, Radio and Radio Group, Switch, Toggle and Toggle Group, Motion Toggle, Checkbox Group, Button Group, Icon Button and Toolbar; 1c: Meter, Progress, Skeleton, Badge, Trend, Stat and Stat Group, Steps and Breadcrumbs. Toggle Group joined the wave because every Toggle example is a group. Skip Link is web-only: a phone has no repeated header to pass, and its native component is typed and draws nothing.
- **Every web stylesheet is written by the compiler.** Button, List and Tabs left the held sheets too, and the held comparison is removed. The check is the drawn result: for every family, screenshots of every example and extra fixtures at 1440 and 390 in light and dark, and the computed style of each host, part and child at rest, hovered and focused, matched before and after. The grammar never copies a hand-written sheet's selector order; where a spec asserted selector text, the assertion takes the grammar's spelling.
- **Contract 1.1.** The grammar gained derived values, keywords, quoted words and division in `calc`; rules aimed at regions and the children in them; conditions on several values, negation, forced colors, reduced motion, `:defined`, places, ancestor parts and interactions; hooks onto another family and to CSS-wide keywords; shared fragments; `platform: 'native'` rules; container conditions; and arrows bound to an orientation. The vocabulary gained vector attributes, roles, ARIA states and range values, element kinds, `host` (role, name, range values, busy), computed values from core derivations, `repeat`, events that follow a value, live nodes that speak on arrival or change, a validation API, and collections whose items press on their own (`presses`), rove, clear, keep or select all.
- **Native runtime.** Keyframes on Reanimated, transforms, transitions, shadows, edges and gradients; vectors through `react-native-svg`, an optional peer; a grid engine for track lists, placement and spans; one path for live words; the reader's locale and number formats on Hermes; widths in characters; the toolbar's axis and stops; and a held press marked active, with pressed kept for what a group pressed.
- **Conformance.** Toggle, Motion Toggle, Checkbox, Switch, Toggle Group, Checkbox Group, Toolbar and Button Group joined Button, List and Tabs in the comparison of the web's and React Native's records. Native matches Chromium on every scenario, and the known-differences list is empty. macOS WebKit does not focus a checkbox on a label click, which the comparison does not hold native to.
- **Owner decisions during wave 1.** Generated stylesheets for every family. A native press on Checkbox, Switch or a Checkbox Group box takes focus. A pressed Icon Button in a Button Group looks pressed. Native pressed values read `a, b`, as the web writes them. A Button Group inside a Toolbar gives its arrows to the toolbar on both platforms, as the web already did. A phone announces Empty on arrival. Native Description List shares one term column. Card and Description List take a role and a name from `label`. Grid spans by `data-grid-span`, rem tracks grow with the reader's text size, and `autoFlow` stays web-only.
- **What stays web-only, per family,** is recorded in the families' sources and in `helix/native/README.md`; the native gaps found during the wave are listed in the Helix notes.
- **Device checks are still to run.** Everything native has run in Jest and the conformance harness; announcements, keyframes, vectors, shadows, Hermes number formats, right-to-left, the grid and large text need the nightly device run to cover every wave 1 family.
- **Next (owner, October 16, 2026):** Tag, then device flows for every wave 1 family, then a survey that sets the next waves.

**Found on the way.** Expo Go on the simulator sent the spike's static gallery server about 16,000 requests for `/message` overnight, the socket it opens to a development server, and the waiting sockets used up this machine's outbound ports. A gallery hosted on fusion.dev must answer `/message` in a way that stops the retries, or every reader's phone will do the same to it. Core also has an older, unexported `MachineController` from the October 6 Tour pilot, which the compiled machines replace; it should go once the native host runs the compiled ones.

## Settled questions

The owner settled these on October 10 and 11, 2026, some by decision and the rest by accepting a recommendation that stays open to change.

| Question | Decision | Why |
| --- | --- | --- |
| Which Expo SDKs the packages support | Only the newest, today SDK 58 with React Native 0.88 | The owner's decision: work with the latest |
| When native output publishes | Once its Expo SDK is stable; development tracks the newest | The owner's decision |
| How the work lands | Phase 0 and the waves stay on the proof-of-concept PR, and nothing native merges until development is done; the PR splits near the end if it meets GitHub's limits | The owner's decision |
| Which spikes go first | The style spike and the size spike open Phase 0 | Each decides a design that the rest builds on |
| Which SDK the public gallery uses | The newest SDK that the App Store's Expo Go supports | Readers' phones run the store's Expo Go, so the gallery has to open there between Expo releases |
| Where the gallery lives | `helix/app`, a private workspace | `helix/gallery` is already the card-art package, and this app becomes Helix's own app later |
| What Expo Go cannot show | Arrow keys from a hardware keyboard and themes derived on the device | Both need custom native code, which Expo Go cannot load; Helix's own app carries them later |
| The reference Android device | A mid-range Samsung Galaxy A-series phone about two years old, the Galaxy A35 today, measured by hand before each release, with nightly emulator runs catching slowdowns in between | Mid-range Samsung phones are among the most used Android phones, a two-year-old one is a cautious floor, and an owned phone costs nothing per run |
| When the theme engine runs on the device | Right after Phase 0, beside wave 1, as its own track | It reuses the Rust token evaluation Phase 0 builds, and wave 1 adds no capabilities, so the track does not compete with core work |
| Menus | Helix's own Menu on every platform, and later a `presentation="system"` option that hands simple long-press menus to the platform's own | Helix's menu carries sections, shortcuts, checkable items, submenus, typeahead, and the theme, and the conformance suite can test it; the system menus feel native but cannot hold that content |
| A higher-contrast mode | Not now | The owner's decision |
| Forms | Form submission stays web-only. Validation works on both: `required`, `invalid`, messages, and `validate()` on the ref handle. | React Native has no form element, and apps manage forms with their own libraries, but every field still has to say what is wrong |
| When the site and the CLI catch up | The platform preference, native reference pages, and the hosted gallery with its dialog in Phase 0; the simulator companion in the public CLI after wave 1; device recordings from the nightly device runs | Each lands when the native output it shows exists |

## Open questions

- **An Android phone.** The owner has an iPhone and the iOS simulator, so iOS audits run on both. Android audits run on the emulator, and the 60 frames a second budget waits for a Galaxy A35 or a phone like it, a one-time purchase.
- **Grid layouts.** Template areas stay web-only. Families laid out by them, such as Data Table and the calendar, need a native layout of their own, settled in their waves.
- **The later wave.** The map, the 3D charts, Aura, and the code editor need native drawing: MapLibre Native, a GPU canvas such as Skia or expo-gl, and an editor. Each gets its own design when its wave starts.

## Changes after review

An adversarial review of the first draft, run against the code and the cited docs on October 10, 2026, found the problems below. Each is fixed in the section named.

| Finding | Change | Section |
| --- | --- | --- |
| The Lit template and the tree were held together only by matching names | A structural judge compares the server-rendered parts, nesting, roles, and ARIA bindings | Adapters, Verification |
| Raw selectors were both allowed and refused | Web-only constructs are named in the grammar, and raw selector text is refused everywhere | Contract, Layer 6 |
| Required peers would install React Native into web apps, and `react-native-worklets` was missing | Optional peers with a clear error, and worklets added | Adapters |
| Behavior written only in TypeScript closed the path to SwiftUI and Compose | State tables and capability schemas readable by Rust, and test vectors for pure functions | Layers 2 and 3 |
| Colors only at build time dropped the decision record's theme engine on the device | The engine as a UniFFI native module, with build-time colors for Expo Go | Layer 6 |
| Events kept bubbling between Helix's own elements | Elements share the collection machine, and the order a consumer hears is kept | Layer 2 |
| Server rendering was missing | Machines run on the server, capabilities have server implementations, and the first state comes from seeds alone | Layer 2 |
| A viewport condition was allowed | Only on a `layer` node, as the conventions allow for Dialog | Layer 6 |
| `helix family build --check` was described as existing | It is new work | Contract |
| “Byte for byte” overstated the CSS check | Equal after the build's flattening | Goals |
| The `before-*` counts mixed two manifests | Counted per manifest | Layer 2 |
| No token was said to be a literal, and the spring had parameters it does not | Literals named, and a spring token defined | Layers 5 and 6 |
| Core's `ask` returns a DOM `Event` | A plain request description | Layer 2 |
| Measuring was called asynchronous only | Element nodes measure at once from React Native 0.82 | Layer 3 |
| The role table had one column for both phones | Separate iOS and Android columns | Layer 1 |
| Hermes lacks `PluralRules`, `RelativeTimeFormat`, and `Locale` | FormatJS polyfills in the locale capability | Layer 3 |
| The version floor read “the newest the three share” | Expo SDK 58 with React Native 0.88, chosen by the owner | Adapters, Open questions |
| The size bars were not enforced | Numeric bars in CI, measured in Phase 0 | Goals, Verification |
| The closed grammar was untested against the real stylesheets | A dry compile of all 193 gates the language | Layer 6, Migration |
| The animatable set, discrete properties, reduced motion for CSS transitions, and `transitionend` were undefined | Each defined | Layer 5 |
| Gestures and motion had no fakes, so drags went untested | Gesture and motion drivers with fakes | Layer 3, Verification |
| jest-expo was thought to need Node, which CI runners do not carry | It runs under Bun in verify's shards, as the owner confirmed | Verification |
| Collections followed mounted rows, which a scrolling window unmounts | Collections are data keyed by item | Layer 2 |
| A portal lost the theme and collection contexts, and the gesture root was missing | `HelixRoot`, and layers that provide contexts again | Layer 3, Adapters |
| Pagination, Option, and Time Picker came before the families they compose | Moved, and every capability scheduled | Migration |
| No IR compatibility, diagnostics, extension, TypeScript conditions, performance budgets, right to left, validation, keyboards, ref handle, governance, or audit format | Each added | Throughout |

**One finding did not hold.** The review said `reorder` can be refused only on Data Table. Core creates `HelixReorderEvent` with `cancelable: true` for every family (`helix/core/src/events/reorder.ts`), so it stays among the events that can be refused.

## Changes after the second review

A second adversarial review read the revised spec against the code, Biome 2.5.15, and the conventions on October 10, 2026. Each finding below is fixed in the section named.

| Finding | Change | Section |
| --- | --- | --- |
| The wave order broke its own rule that a wave's machines land first: typeahead, validation, form, keys, pinch, and Navigation | Each moved to the wave that first needs it; pinch is part of viewport pan and zoom in wave 5 | Migration |
| Wave 7 named capabilities that did not exist | `gpuDrawing` and `renderer` added | Layer 3 |
| Machines would have run on the JavaScript thread every frame of a drag | Drivers keep values that change every frame on the UI thread, and machines hear discrete events | Layers 2 and 3 |
| The reorder machine missed exits: a drop at the origin, a page that never draws, a refused `reorder`, the landing glide, system cancels, removal, unmounting, and keyboard and screen-reader moves | Six states, a deadline, a landing in two parallel regions, and every exit named | Worked examples |
| A request had no target for a refusal | Each request names both outcomes | Layer 2 |
| Effects per transition contradicted the conventions | Effects belong to states, and a one-shot rides an entry the compiler checks on every path | Layer 2 |
| Totality and reachability were loosely defined, with no check that a state can end | Explicit `ignore`, unguarded fallbacks, static targets, reachability from seeds, and a cancel and a deadline for every state that is not at rest | Layer 2 |
| No nesting, parallel regions, delays, or final states | Statecharts, flattened by the compiler | Layer 2 |
| Effect timing and events raised by consumers were undefined | Run to completion, commit, render, then effects, with a queue for raised events | Engineering standards |
| Only glides carried a completion token | Every asynchronous completion carries one | Engineering standards |
| No model-based tests | A generated spec per state and event, shortest-path scenarios with coverage, property tests, and whole traces | Verification |
| Nothing enforced the purity of guards | Restricted globals and a DOM-free tsconfig for machines and pure functions | Engineering standards |
| Tool names and the Clippy policy were imprecise | Biome 2.5.15's exact rules, a file-length check with a list that may only shrink, `forbid` in the compiler, and cognitive complexity in Rust | Engineering standards |
| Native implementations sat in core | They live in the native adapter | Engineering standards, Layer 3 |
| Every server capability did nothing, and a collection had no unknown state | Locale and environment answer from the request, and a collection is unknown until `collected` | Layer 2 |
| Numeric state codes lost the names `:state()` needs | Names kept for every state a stylesheet reads | Layer 2 |
| A registry of capabilities would defeat tree-shaking | One module per capability, with a setter | Engineering standards |
| A hand-written fallback machine could drift from its definition | A differential spec over every pair of state and event | Layer 2 |
| Arrows on native relied on react-native-web, which is out of scope | The keys capability lands in wave 0 | Layer 4, Migration |

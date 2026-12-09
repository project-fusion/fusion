# Helix native pipeline review

Written October 10, 2026, and kept here as it was decided. The review of the first three families that set what had to hold before the other families moved. What changed since is in `helix/neutral/README.md` and the pull request.

The pipeline is deterministic and the native renderer works on the three migrated families, but it is not ready to scale to 116 families or to ship. Behavior is written twice with no parity check, the compiler checks the shape of a source and not its meaning, nothing renders real React Native in CI, and native tokens are kept by hand.

## The direct answers

| Question | Answer | Why |
| --- | --- | --- |
| Is it hacky? | In the behavior layer and the delivery path, yes. The compiler and the web output are not. | The compiler parses without running code, writes the same bytes on every machine, and compares Button's CSS byte for byte. The native behavior was built feature by feature with no model under it: state spread across refs, timers, and frame loops, writes to the view during render, and branches for single families. The gallery hides API gaps behind an adapter, tokens are typed by hand, and the Expo manifest is written by hand. |
| Is it formidable? | The idea is. The execution is a pilot. | Few libraries compile one source to both web components and React Native behind a deterministic compiler. Today 3 of 116 families draw natively, behavior is not shared, nothing is installable, and a careful evaluator would find the VoiceOver gap and the invisible spinner within an hour. |
| Is it best practice on the web? | Mostly. | The web elements are unchanged, and their generated CSS passes the existing baselines. Two gaps: Tabs and List skipped the byte comparison that held mode exists for, and the family check runs in CI only by accident. |
| Is it best practice on mobile? | No. | Production React Native components drag with react-native-gesture-handler and animate with Reanimated on the UI thread, test with React Native Testing Library, and group accessibility elements so VoiceOver reaches every control. The renderer does none of these. It also brings back a controlled mode that Helix's own conventions forbid. |
| Is it done properly on both outputs? | The web output is. The native output works in a demo and is not production quality. | See the findings below. |

**The cause behind most findings is one missing layer.** The intermediate form describes structure and styles well, and says nothing about behavior, capabilities, gestures, or motion. So each native feature was written straight into the renderer. Prior art defines that layer first: Zag.js writes each component's behavior once as a state machine with an adapter per framework, Adobe's React Stately keeps component state free of the DOM, Tamagui compiles one style language to CSS and to React Native styles, and Style Dictionary turns one token set into every platform's format.

**Several of the hacks are mine from this branch.** Holding the page still through React state, keeping the smallest scroll offset ever read as the resting offset, the 1000 ms fallback that puts a row back, writing the drop to the view during render, the gallery's `held()` wrapper, and the hand-typed tokens. Each solved the symptom in front of it. None came from a model of the behavior, and that is the gap the next phase has to close.

## How it works

*A diagram in the original document: The native pipeline today · sources, compiler, outputs.*

The Rust compiler reads each family's source without running it. It writes the web's stylesheets and an intermediate form that the native renderer draws on a phone. Styles come from one source. Behavior is written once in the web's Lit elements and again in the renderer. The gallery that shows it to readers does not open on iPhones.

## Verdict by area

Five reviewers each read one area adversarially and cited a file and line for every claim. I checked the critical and high findings against the code and against Expo's documentation before they went in here.

| Area | Verdict | What holds up | What fails |
| --- | --- | --- | --- |
| Compiler and determinism | Deterministic, but it checks shape and not meaning | Parses the TypeScript source with oxc and never runs it. Output order and numbers are the same on every machine. Button's hand-written CSS is compared byte for byte with the table. | A typo in an attribute, a state, or a part name compiles silently. The style language is open, and no capability set exists. The intermediate form has no version and no schema, and CI never builds it. |
| Native renderer | The design is sound; the reorder move is not ready to copy | One renderer reads the intermediate form, with React and React Native passed in. The finger-follow needs no React render, and items join their set once. | A canceled drag near an edge can stay lifted and scroll the page alone. Moves keep state in refs, timers, and frame loops with no cleanup. VoiceOver cannot reach the grip. |
| Web and native parity | Names match; behavior does not | The reorder arithmetic is shared. Tabs send their events in the web's order. | Behavior is written twice and nothing compares it. Native brings back the controlled mode the conventions forbid. Several declared props do nothing on a phone. |
| Testing, CI, and theming | The logic is tested; the output is never seen | The cascade and specificity specs, and the OKLab mixing math for hex colors. | No spec renders a real family with React Native, on any device. Native tokens are kept by hand in a gitignored file. Mixing a non-hex color fails silently, which hides Button's spinner. |
| Delivery and packaging | A spike, not a product | Hosting the gallery as static files, and plain JavaScript bundles. | Nothing is installable. The gallery's Code tab shows an API that no package has. |

## Findings

Four findings are critical: each one either blocks readers today or would multiply across 116 families. Rows marked “checked” I confirmed in the code or the source documentation myself; the others rest on the reviewer's citation.

| Severity | Area | Finding | Evidence | Fix |
| --- | --- | --- | --- | --- |
| Withdrawn | Delivery | iPhone readers cannot open the gallery. Withdrawn: the owner's iPhone opens the SDK 57 gallery through the QR code, so the documentation page below is out of date. | Expo's docs: “Expo Go on the Apple App Store stops at SDK 54.” The gallery pins `expo ~57.0.27`, and the manifest writes `sdkVersion: '57.0.0'`. | Expo Go supports one SDK per build and can lag a release, so check that the gallery's SDK matches the stores' Expo Go. |
| Critical | Parity | Behavior is written twice, and nothing compares it. Checked. | `helix family check` compares names only (`api.rs:445-525`). `render.ts` writes its own versions of `reorderStep`, `resolveActiveItem`, and the choice rules, which core already exports. | Move behavior into DOM-free state tables in core, with the web controllers and a native hook as thin adapters. Add a conformance suite that runs the same scenarios against the Lit element and the native component and compares the events and the final state. |
| Critical | Parity | Native brings back the controlled mode the conventions forbid. Checked. | `CONVENTIONS.md`: “Do not reintroduce a controlled mode.” `render.ts` stops holding the choice when `value` is passed. The gallery's `held()` wrapper hides this. | Seed and correct, as the web does: a written `value` is a starting point the component still updates. Delete `held()`. |
| Critical | Testing | Nothing automated draws a real family with React Native. | The specs use a fake React whose effects never run, with hand-written families. No script runs `helix family build`. Properties the renderer cannot draw are dropped without a message. | Render every migrated family from its built intermediate form with jest-expo and React Native Testing Library in CI, light and dark, queried by role and name. Fail on any dropped property or missing token. |
| Critical | Theming | Native tokens are kept by hand in a gitignored file, and nothing that ships provides them. | `.local/native-preview/scripts/tokens.ts` types sizes, motion, and fonts by hand. Density, radii, and motion are CSS arithmetic on the web. The theme engine ships as WebAssembly, which Hermes does not run. | Generate a native token module per mode from the token registry in Rust, beside the CSS. Ship it with a theme provider. In CI, fail on a missing token and compare values with Chromium's computed properties. |
| High | Compiler | Typos compile silently. | Unknown `when` keys become attribute selectors (`ir.rs:508-518`). `on` targets, node attribute names, binds, and `sends` are never checked against the family's API or tree. An unknown top-level key such as `wbe` is ignored. | Check every reference against the merged API and tree, refuse unknown keys at every level, and give node attributes a closed, typed vocabulary. |
| High | Compiler | The style language is open, and the capability set does not exist. These are recorded decisions that are not built yet. | Property names and text values are any string (`ir.rs:539, 556`). `selector`, `inner`, and `supports` are raw CSS. Web-only rules are counted and never gated. | A property allowlist with a value grammar. Allow raw selectors only with `platform: 'web'`, under a per-family budget. Define the capability set before any behavior migrates. |
| High | Compiler | The intermediate form has no version and no schema, CI never builds it, and its TypeScript copy has already drifted. | `ir.rs:26-41` has no version. `native.ts` copies the types by hand and omits `not` and nested `also`, so `render.ts` casts around them. | Add a version, generate the JSON Schema and TypeScript types from the Rust structs, and add `helix family build --check`. |
| High | Compiler | Tabs and List switched to generated CSS without the byte comparison held mode gives. Checked. | Commit `3b922fc2a` deleted the hand-written Tabs stylesheets in the same change that generated them. The baselines picture only the states the examples show. | Land each family held first, so CI proves byte equality for every rule, then flip it to generated in a separate commit. |
| High | CI | The family check runs only by accident. Checked. | `check:css:families` is not in `verify`; the floors script runs it because `check` reaches it and no shard does. `stylesheets --check` mostly compares the compiler's output with itself. | Put it in `verify` explicitly, and build twice and compare the bytes. |
| High | Theming | Mixing a color that is not hex returns the first color unmixed. Checked. | `mix` parses only hex and `transparent` (`native.ts`). Button's spinner ring mixes a color that is already `rgba(…)`, so the ring and its arc match and the turning cannot be seen. | Parse `rgb`, `hsl`, named colors, and `oklch`, report an unparsed color as dropped, and test against values Chromium computes. |
| High | Parity | VoiceOver likely cannot reach the grip or controls in `end`. Checked in code; needs a device. | The row's press is accessible by default and wraps both. Only the grip sets `accessible: true`. | Make the row not accessible where it holds controls, expose the grip and `end` as siblings, and test with VoiceOver on a device. |
| High | Parity | Rows are identified differently. Checked. | The web uses `row.value \|\| row.words`; native uses `value` only. Rows without a value select together, and a reorder does nothing. | Fall back to the row's words, as the web does. |
| High | Parity | Declared props do nothing on a phone. | `load-more`, `disabled-behavior`, a tab's own `selected` inside a set, the picked-up, dropped, and canceled announcements, and `current`. | Implement each one, or mark it `platform: 'web'`. |
| High | Delivery | Nothing is installable. | `@fusion.dev/helix-neutral` is private with no exports. No package has a `react-native` condition. `component()` takes untyped props. `helix api` tells an agent `onhelix-*` for React Native. | Publish the renderer, the intermediate form, and generated types under the condition, with optional React Native peers, a status per platform, and a native API reference. |
| High | Delivery | The gallery cannot be rebuilt reliably and has drifted. | It is gitignored, reads ignored site output, and its hand-written prop types lack `href` and `onAction`. | Commit it as a private workspace with exact pins, generate its types, and run `expo export` in CI. |
| High | Delivery | The Code tab shows an API that no package has. | A Metro alias runs the web example's TSX through a gallery-only adapter. `App.tsx` says each tag “is drawn as its native component”. | Author native examples against the generated types, typecheck them in CI, and show those. |
| High | Delivery | The links use plain HTTP. | `exp://` fetches over HTTP, the origin is fixed at build time, and preview deployments from forks could host code under the Helix name. | Use `exps://` over HTTPS, write the manifest per deployment, and publish the gallery only from production. |
| Medium | Compiler | The family check compares names only. | Types, defaults, `cancelable`, and event detail are not compared. | Extend it to compare them. |
| Medium | CI | Scoped checks ignore the neutral sources. | `scope.mjs` leaves out `helix/neutral/` and `helix/cli/src/family/`. | Map each family's source to its family, and add the compiler to the run-everything list. |
| Medium | Parity | Event detail and order differ. | Reorder sends `{keys}` natively and six fields on the web. Multiple selection is in press order natively and row order on the web. A screen-reader step commits a reorder on every adjustment. | Match the web. |
| Medium | Parity | Focus and keyboard behavior differ. | List follows focus natively, so focus selects rows. Arrows wrap natively and not on the web. | Match the web, from the shared tables. |
| Medium | Parity | A link in a list that selects both selects and opens on a phone. | The web follows the link only. | Match the web. |
| Medium | Theming | Some native values skip tokens. | The list marker is fixed at 16 and 8. Reorder glides last 150 ms and two ignore reduced motion. Button's height is fixed at 40 points, so large text clips, and the target is under 44. | Use tokens and reduced motion, and size by content. |
| Medium | Delivery | The manifest copies an Expo contract that is not published. | Protocol 0 and internal fields; the published spec is version 1. | Implement version 1, tied to each store's SDK. |
| Medium | Delivery | `nativeDescription` is a weak name. | “Native” already means HTML elements in Helix, and `helix api family` drops it. | Key it by platform, and surface it in `helix api`. |
| Medium | Delivery | The sandbox dialog must not ship as it stands. | It points at a local network address and fetches its icon from the spike server. | Configure the origin, and record native availability per example in the manifest. |

## Native renderer findings

One renderer reading the intermediate form, with React and React Native passed in, is the right design. The reorder move built on it is not ready to copy to more families. Its state is spread across refs, writes during render, timers, and frame loops, with no id per move and no cleanup on unmount. It reads row positions that can lag the order it draws, and no test runs it under a real React. The target runtime is Expo 57 with React Native 0.86, which uses only the New Architecture.

| Severity | Finding | Evidence | Fix |
| --- | --- | --- | --- |
| High | A canceled drag near an edge can come back to life. The row stays lifted, the page scrolls to its end with no finger down, and every other grip is refused. Checked. | `back()` glides the row home and clears the hold when the glide stops, without checking that it finished. The edge-scroll tick keeps running while a row is held, calls `follow()`, which stops the glide, and then writes the stale move back. The frame loop and the 1000 ms timer are never canceled on unmount. | Drive moves from core's `reorderStep` with an id per move, check `finished` and the id, run the tick only while a finger holds the row, and cancel every frame and timer on drop, cancel, and unmount. |
| High | VoiceOver cannot reach the grip or controls in `end`. Checked in code; needs a device. | Same root cause as the parity finding: the row's press is accessible by default and wraps both. | Put “Move up” and “Move down” on the row as named actions, keep separate controls outside an accessible container, and give the move a value such as “3 of 20”. |
| Medium | The landing writes to the view during render. | The landing path calls `offset.setValue(0)` during render, which on the New Architecture updates the view before React commits the new order. It also stops the glide into place, so the glide the README describes rarely runs. `latest` is written during render too. | Detect the landing in a layout effect and glide from the drawn position to the new slot. Write `latest` in a layout effect. |
| Medium | Row offsets are reset on both sides of the commit. | The other rows reset their shift in a passive effect after the reorder commit, while values written outside React reach the view first. A row can show its new place plus its old shift for a frame. Two glides ignore reduced motion. | Reset shifts in the same layout effect as the landing, and respect reduced motion everywhere. |
| Medium | Every move re-renders the whole list and reruns the style cascade for every part. | The context value is a new object on every render, and each row filters and sorts every rule. The lifted look adds a border, which changes the lifted row's height and moves every row below it. | Cache the cascade per family and state, split the context into stable methods and move state, and draw the lifted border as an overlay. |
| Medium | The scroll area's measurements are fragile. | `scrollBy` and a late `onScroll` both write the offset, so a late event rewinds it. The resting offset keeps the smallest reading forever, so a press during a bounce corrupts it. The scroll limit ignores the bottom inset. | One writer for the offset, a resting offset read once per layout, and the inset in the limit. |
| Medium | The drag and its glides run on the JavaScript thread. | A recorded decision, made because a value the native driver animated seemed to ignore a later `setValue`. The reviewer found that `setValue` does reach the native driver, so the stated reason does not hold. | See decision 4. |
| Low | Smaller gaps. | Reorder handles the vertical axis only. Rows of a selectable list have no role. The React hooks lint rule cannot see hooks called through `platform.React`. | Use core's inline axis and right-to-left support, give rows a role, and add a hook-order spec. |

**The rows drawn six places off, seen once on the simulator.** The likely cause is a stale step size. Each shifted row moves by the held row's height plus the gap between the first two rows, and that gap is read from row positions that arrive one layout event at a time. Right after a drop moves a row into the second slot, the gap can briefly span several rows, so a quick second drag slides the rows it passes by too much. The order the page receives stays correct, because it comes from row centers. Logging the gap and the step size during a drag would confirm it. The fix takes the spacing from the held row's own neighbor and draws no shifts until every row has reported its new position.

## Decisions for the owner

Four calls shape what gets built next, and the first is settled. Each has a recommendation.

**1. How readers see the components on their phone.** Settled by your test: the App Store's Expo Go opens the SDK 57 gallery through the QR code.

Expo Go supports one SDK per build and can lag a new release, so the gallery has to follow the SDK the stores carry, and a check should catch a mismatch.

Recommendation: keep Expo Go as the path for readers now, and keep Helix's own app as the target you named.

**2. Where behavior lives.** Today the web's Lit elements and the native renderer each implement behavior. The decision record intended shared state tables in core. Recommendation: build them before wave 1, and make the web controllers and a native hook thin adapters over them. This changes the web elements' internals, which their specs and baselines guard. The cheaper alternative, two implementations held together by a conformance suite, drifts with every family.

**3. The native API a developer writes.** The web examples only run on a phone through a gallery adapter. Three choices settle what ships:

- Component names: `Tabs` with `Tabs.Tab`, or `HelixTabs` with `HelixTab`.
- Event shape: flat fields such as `event.keys`, or `event.detail.keys` as on the web. Recommendation: `detail`, so code that reads an event ports between platforms.
- A starting value for List, such as `default-value`, so a written value is a seed that the list still updates, as the conventions require.

**4. The gesture and animation stack.** The renderer drags with React Native's PanResponder and animates on the JavaScript thread, so a drag competes with the list's own renders. The usual mobile approach is react-native-gesture-handler with Reanimated, which run the drag, the glide, and the scroll on the UI thread. Recommendation: keep the renderer free of both, and accept a gesture and animation adapter through `Platform`, as it already accepts haptics, with the two libraries as optional peers.

## Before wave 1

No family migrates in parallel until these hold, because each gap below would otherwise be copied 113 times. They are in the order I would land them.

1. **Make the compiler check meaning.**
   - Refuse unknown keys at every level, check every reference against the family's API and tree, and close the style language with a property allowlist.
   - Version the intermediate form, and generate its JSON Schema and TypeScript types from the Rust structs.
2. **Run every judge in CI on purpose.**
   - Put `check:css:families` in `verify`, add `helix family build --check`, and add the neutral sources to the scoped checks.
   - Build twice and compare the bytes.
3. **Land each family held, then generated.** CI proves byte equality with today's CSS for every rule before a family flips. Tabs and List go back through held to prove it.
4. **Share behavior.** Build the state tables in core, make the web controllers and a native hook adapters over them, fix the controlled mode, row identity, and the declared props that do nothing, and drive moves from core's \`reorderStep\` with an id per move and cleanup on unmount.
5. **Render real output in CI.** jest-expo and React Native Testing Library render every migrated family from its built intermediate form, light and dark, queried by role and name. A dropped property or a missing token fails the run.
6. **Generate native tokens.** A token module per mode from the registry, a theme provider, and a color mix that parses every color form.
7. **Check accessibility on devices.** VoiceOver and TalkBack on Button, List, and Tabs, with the row and grip nesting fixed.
8. **Package it.** The `react-native` export condition, generated types, optional React Native peers, a status per platform, and a native API reference.
9. **Make the gallery real.** A committed private workspace, generated types, native examples in the Code tab, `expo export` in CI, a check that its SDK matches the stores' Expo Go, HTTPS links, and a manifest written per deployment.
10. **Add device runs.** Maestro flows and a screenshot per family, nightly, on an iOS simulator and an Android emulator.

Then wave 1, as decided: shared capabilities first, then the wave's families in parallel, one PR per wave. The map, the 3D charts, Aura, and the code editor join as a later wave.

## What holds up

The foundation is worth building on; what needs work sits on top of it.

- **The compiler's output is deterministic.** It never runs the source, walks directories in sorted order, uses no hash map in the family code, and prints numbers the same on every machine.
- **Specificity travels with each rule**, so the native renderer applies rules in the browser's order, and the cascade specs prove it.
- **Button is held byte for byte.** Its hand-written CSS is compared with what its table compiles to, flattened the way the build ships it.
- **The renderer takes React and React Native as inputs** and depends on neither, which keeps its logic testable without a device and makes them optional peers.
- **The reorder arithmetic is shared and has no DOM in it**, and web-only props are marked in the source.
- **Hosting the gallery as static files** works, and the plain JavaScript export avoids a bytecode mismatch with Expo Go.

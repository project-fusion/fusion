# Rust components from the neutral source

An assessment of how `helix system` could write Rust UI components from the
families in `helix/neutral/src`, with GPUI, the UI framework of the Zed editor,
as the first target. It answers five questions for the owner, gives a phased
plan, and ends with the decisions left open. Written November 20, 2026, against
the pilot branch at `0ddf2951a5`, and brought up to date December 8, 2026,
after a second spike on Helix's own families against `c0f7a3254e`.

## The recommendation in brief

**December 8, 2026: do not start the five-month plan now.** The second spike
drew six of Helix's families in GPUI from the neutral source, close to the
web, and showed that the lowering is not the hard part. The hard part is
writing core's logic again in Rust, and no app needs Helix in GPUI yet. Desktop
apps draw Helix through a webview. "GPUI or a webview" in section 3 says why,
and "The spikes" says what was measured. The plan below stands for the day an
app needs native Rust components.

**December 9, 2026: the owner's decision.** Rust components are deferred, and
are expected sooner than this plan assumed: Helix is to be a design system
that supports Rust components. Desktop apps use Tauri meanwhile. The spike
branch stays open as an internal experiment and is not merged. When the work
resumes, it starts with the three-day Blitz spike, Dioxus Native, in "GPUI or a
webview" below, before more GPUI work.

- **Write a GPUI emitter inside the compiler.** It reads the intermediate form
  in memory as `ir::Family`, the struct `helix system build` serializes, and
  writes one Rust module per family. Each element becomes a GPUI component with
  typed props, and its style table becomes ordered conditional style calls. The
  compiler works out the cascade before any code runs.
- **Pair the generated code with a small runtime crate written by hand**, as
  `helix/native` pairs the React Native components. The crate holds the theme,
  units, focus rings, transitions, layers, and the state of each element.
- **Split the Rust work in two.** A crate with no UI framework holds core's
  machines, its derivations, and the token values, all ported to Rust. A second
  crate is the GPUI runtime. A later Iced, egui, or Blitz target would reuse the
  first crate and write its own emitter stage and runtime.
- **Start with the families that are drawn and pressed**: Badge, Tag, Kbd,
  Divider, Card, Button, Icon Button, and the rest of wave 1 below. They need
  the press machine and nothing more. Layers and text fields come later, since
  they need the most runtime code.
- **Budget about five months of one engineer for waves 1 to 4**, which covers
  about 70 of the 180 elements. Charts, Map, Sandbox, Terminal, and Data Table
  are each a project of their own.

## 1. The source the emitter reads

### What the intermediate form carries today

`helix system build` writes the intermediate form of 180 elements on the pilot
branch, each `build/ir/<family>/<element>.json`. Its version is 2.0. The
struct is defined once, in `helix/cli/src/family/ir/mod.rs`, and it carries
the following:

| Field | What it holds | Size on the pilot |
|---|---|---|
| `api.props` | Each prop's name, type, default, tier, and whether only the web has it | 180 elements |
| `api.events` | Each event's name, whether it can be canceled, and its detail's field names | 180 elements |
| `api.states` | The custom states an element sets | 180 elements |
| `api.derived` | Values computed from props by a derivation in core, by name | 49 elements, 180 derivation names |
| `api.host` | What a screen reader hears of the host: role, label, range values, `busy` | 28 elements |
| `api.<feature>` | A feature's configuration: `toggle`, `collection`, `validation`, `entry`, `stack`, and about 80 others | 1 to 27 elements each |
| `machines` | Which machine runs, and what each binding names: a part, a prop, an event, a key, a state | 92 machine names |
| `tree` | The part tree: `box`, `text`, `pressable`, `region`, `when`, `wrap`, `repeat`, `live`, `layer`, `field`, `image`, with attributes that are literals or `{ "bind": prop }` | 3,392 nodes |
| `rules` | Each rule's target, conditions, declarations, private values, specificity, and order | 7,338 rules, 29 keyframe sets |

The conditions a rule applies under, by how often each appears:

| Condition | Uses | What it asks |
|---|---|---|
| `attribute` | 1,585 | A prop's value, or a `data-` flag on a part |
| `state` | 603 | A custom state |
| `media` | 564 | Forced colors (163), print (149), reduced motion (157), pointer and hover kind (95) |
| `part` | 525 | An attribute a part carries |
| `pseudo` | 448 | `focus-visible` (218), `hover` (185), `active` (68), `focus-within` (33) |
| `not`, `one-of`, `also` | 342 | Combinations |
| `disabled` | 145 | A part's `disabled` |
| `absent`, `filled` | 157 | Whether a prop or a region holds anything |
| `dir` | 87 | Left to right or right to left |
| `within`, `place`, `child`, `host-place`, `host-of-type` | 146 | Where a part stands among others |
| `entering` | 38 | The first frame, `@starting-style` on the web |
| `container`, `window` | 26 | The size of a container or the window |

A declaration's value is a token (11,351 uses), a hook (2,904), a private value
(1,786), a measured length (777), arithmetic (1,850), a color mix (330), a
light and dark pair (120), or raw CSS text (12,075). Of the 7,338 rules, 2,342
are the web's alone and 1,047 carry a selector written out for the web, so a
non-web target reads about two thirds of the rules.

### What a Rust target needs that the form lacks

1. **Typed values.** Most declarations hold CSS text, such as `22%`, `flex`,
   `50% -50%`, or a shadow list. The React Native runtime parses that text on
   the phone, in `helix/native/src/style/values.ts` and `properties.ts`. A Rust
   emitter has to parse it in the compiler. The parser should produce a lowered
   form with typed lengths, colors, keywords, and expanded shorthands, and it
   should list each property a target cannot draw, as native's `dropped` list
   does.
2. **Event detail types.** An event names its detail's fields, such as
   `press: ['pointerType']`, with no types. The React Native emitter types
   them from the TypeScript event classes. A Rust struct needs the types, so
   the form needs them too, or the emitter needs its own table.
3. **The machines' guards and updates.** Core's statecharts are data, and
   `helix system machines` already flattens them into a switch for each state.
   Their guards and updates are TypeScript functions, such as `changeable` and
   `flip` in `core/src/machines/toggle/machine.ts`. The structure can be
   emitted as a Rust `match`. The functions have to be written again in Rust.
   They are small and pure, and core's conformance vectors can hold the Rust
   copies to the same answers.
4. **The derivations.** 180 derivation names point at functions in
   `@fusion.dev/helix-core/derivations`, such as `badgeText`. Each needs a
   Rust copy, held to shared vectors.
5. **The feature machines.** The form names 92 machines. Nine of them are
   core's statecharts. The other 83, such as `combobox`, `date-picker`, and
   `data-table`, exist only as TypeScript in `helix/native/src/machines`,
   about 50,000 lines. A Rust target writes each one again by hand.
6. **Locale words.** Number formats, plurals, and dates come from `Intl` on
   both existing platforms. Rust has no `Intl`. ICU4X is the usual crate.

### In memory, from the form

**The emitter should read `ir::Family` inside the compiler**, the same value
the web emitter in `css/` reads, after `Family::named` has expanded the
machines and tagged the tree. The compiler is Rust, so nothing is gained by
writing JSON and reading it back, and reading the struct keeps the emitter in
step with the type checker. Reading the resolved families before that point
would skip the machine expansion and the tagging, which every platform reads.
The JSON stays the contract for an emitter written outside the compiler.

The typed-value parser and the lowered form belong in the compiler too, beside
`ir/`, so a second emitter reuses them. The React Native runtime could later
read lowered values as well and drop its own parser, which is an option and
part of no phase below.

## 2. The output: GPUI

### The shape of the generated code

Two designs are possible:

- **An interpreter**, as `helix/native` is: one Rust renderer reads each form
  at run time, finds the rules that hold, and draws the tree. A family needs no
  code of its own.
- **Generated code**: the compiler writes Rust source for each element, and a
  runtime crate supplies what the code calls.

**Generated code fits GPUI and Rust better.** Props become a struct with
builder methods, so a wrong prop fails to compile. GPUI's style methods are
typed calls, which generated code can call directly. Rules that can never hold
on a desktop drop out at build time. The result reads like Zed's own `ui`
crate, which writes each component as a `RenderOnce` struct.

The cascade lowers cleanly. The web output writes every condition inside
`:where()`, so every rule on one target has the same specificity, and the
later rule wins. The emitter can therefore write a target's rules in source
order, each as a conditional write, and the last write wins in GPUI's style
refinement too:

```rust
div()
    .flex()
    .bg(theme.color_accent)
    .when(self.emphasis == Emphasis::Outlined, |el| {
        el.bg(gpui::transparent_black()).border_color(theme.color_line)
    })
    .when(self.disabled, |el| el.opacity(0.5))
```

### Where the model maps cleanly

| Neutral model | GPUI |
|---|---|
| An element with props and regions | A `#[derive(IntoElement)]` struct with builder methods, and `impl RenderOnce` |
| A `box` part | `div()` with the part's style calls |
| A `text` part | A `div()` holding a `SharedString`. GPUI passes text color, size, and weight down to the text inside a `div` |
| Flex layout | Taffy flex: `flex()`, `flex_col()`, `gap()`, `items_center()`, `justify_between()`, `flex_grow()`, `flex_wrap()` |
| Block layout, `display: none` | Taffy block; a part that is not drawn |
| `display: contents` | The emitter places the part's children in its parent |
| Sizes, padding, margin, borders, radii, opacity, `overflow` | `Styled` methods, with lengths in pixels and `relative()` for percentages |
| `box-shadow`, including `inset` and a spread | `shadow(vec![BoxShadow { .. }])`, with `.inset()` |
| A prop condition, a state, `absent`, `filled` | `.when(..)` on a value the render function holds |
| `hover`, `active`, `focus-visible` on a part | `.hover(..)`, `.active(..)`, `.focus_visible(..)` on that part |
| `hover` on the host styling a part | `.group("host")` on the host and `.group_hover("host", ..)` on the part |
| Tokens, by mode | A theme struct read through a global, as Zed's `ActiveTheme` does, written by a token emitter beside `helix system tokens` |
| Light and dark values, color mixes | Worked out once for each mode when the theme loads, with the OKLCH code `fusion-helix-theme` already has in Rust |
| Private values (`own`) set on the host | `let` bindings in the render function, set in rule order, and read by the parts below |
| A press | `.id(..)`, `.on_click(..)`, and an action bound to Space and Enter under the element's `key_context` |
| Tab order | A `FocusHandle` per pressable, with `.tab_index()` and `.tab_stop()` |
| Keyframe animations | `with_animation(id, Animation::new(..).repeat().with_easing(..), ..)` |
| A layer placed against an anchor | `deferred(anchored().child(..))`, with a priority for stacking |
| Long lists | `uniform_list` and `list` |
| Roles, labels, and range values | `.role(Role::..)`, `.aria_label(..)`, and `.aria_numeric_value(..)`, through AccessKit since May 2026 |

### Where it does not

These are the hard spots, each with the way through it:

- **One hover style per element.** GPUI keeps one `hover_style`, one
  `group_hover_style`, and one `focus_visible_style` per element, and a second
  `.hover()` call replaces the first. The web has many hover rules on one part,
  each under other conditions. The emitter merges them into one closure that
  applies each conditional write in order. A rule that asks for hover on the
  host and focus on the part at once has no GPUI form, and the emitter works it
  out from state the runtime tracks.
- **No transforms on a `div`.** GPUI transforms only an `svg`. `translate`
  (52 elements), `scale`, and `rotate` have no direct meaning. A translate in
  lengths becomes an offset. A translate in percentages of the element's own
  size, as Badge's `50% -50%`, needs the element's size, which a custom element
  in the runtime can measure in its layout pass. Scale and rotate are dropped
  until GPUI draws them.
- **No implicit transitions.** 88 elements declare `transition`. GPUI animates
  only what `with_animation` names. The runtime needs a transition driver,
  which "Motion and computed values" below describes.
- **No outline.** Focus rings are outlines, with an offset, in 293 rules. The
  runtime draws a ring as an absolute child with a border, sized by the offset.
- **Grid tracks.** GPUI exposes Taffy grid as `grid_cols(n)` with equal
  tracks, and `col_span` and `row_span`. Helix's tables write track lists,
  `minmax()`, and named areas (41 elements). Taffy supports them, and GPUI
  needs either a change upstream or a custom element that sets the Taffy style
  itself. `helix/native/src/render/grid.tsx` solved the same problem on a
  phone by measuring and laying out cells by hand.
- **Inline flow.** A paragraph that holds other elements, such as Code, Kbd,
  or Quote inside Text, has no GPUI form. GPUI lays out boxes, and text runs
  only within one text element. The emitter can join runs of plain text into
  one styled text. Elements inside a line need a custom element, or wait.
- **Right to left.** GPUI has no direction. The emitter maps logical
  properties, such as `padding-inline-start`, to physical sides for left to
  right, and the 87 `dir` conditions drop out until a right-to-left mode
  exists.
- **Custom properties across elements.** A hook one element sets on another
  (39 elements) and a value the page sets (`inherited`, 26 elements) reach
  down the tree on the web. A GPUI component cannot read anything from its
  parent. The runtime needs a scope element that pushes values while its
  children lay out and paint. Inside one element, the emitter resolves every
  value at build time.
- **Slots and slotted styles.** A named region becomes a builder method that
  takes `impl IntoElement`, and the default region takes `.child(..)` through
  `ParentElement`. Whether a region holds something is `Option::is_some`.
  A rule that styles what is passed in (106 elements) cannot reach into an
  `AnyElement`. Text styles still reach it, since GPUI passes them down. Box
  styles land on a wrapper `div` around each child, as native's
  `slotted-box.ts` does.
- **Styling a part from outside.** The web's `::part()` lets a page style a
  part. GPUI has no such channel. The hooks become typed fields a caller sets,
  and the owner decides whether each part also takes a style refinement.
- **Text fields.** GPUI has no text field. Its `input` example builds one in
  912 lines, through `EntityInputHandler`, with IME and selection. Seven
  elements use the entry machine. The runtime either writes its own field from
  that example or depends on `gpui-component`'s `Input`.
- **State the caller does not hold.** A checkbox that keeps its own checked
  value needs state that outlives one render. `window.use_keyed_state` holds
  it by the element's ID, and the generated component also takes the value as
  a prop for a caller that controls it, as Radix's controllable state does.
- **Media.** Print and forced colors have no meaning on a desktop window and
  drop out. Reduced motion needs the system setting, which the runtime reads.
- **Accessibility is new.** GPUI reports an element to assistive technology
  when it has an ID and a role, since PR 56065 in May 2026. The form already
  says every role, label, state, and live region, so the emitter writes them.
  How complete the screen reader support is on each platform is unknown, and
  Zed's own issue about Windows is still open. Each family's screen reader
  behavior needs testing on macOS before it is called done.

### Motion and computed values

**On React Native, Reanimated plays most of Helix's motion.** It reads the
CSS `transition` and `@keyframes` a style table writes and runs them on the UI
thread, so `helix/native` adds only what Reanimated lacks, such as presence
and opening to a measured height. GPUI has no such engine. It gives
`with_animation(id, Animation, |el, t| ..)`, `window.request_animation_frame()`,
keyed state that lasts across frames, and springs. A Rust target therefore
splits motion in two:

- **The compiler parses every motion declaration** into typed data at build
  time: each transition's properties, durations, curves, and delays, each
  keyframe table, and each rule under `entering` or reduced motion.
- **The runtime crate plays that data** each frame, in pieces written by
  hand.

The motion and computed values on the pilot branch, and how each ports:

| What | Uses | How it ports |
|---|---|---|
| `transition` | 88 elements | A transition driver in the runtime |
| `@keyframes` and `animation` | 29 elements | Keyframe tables the compiler writes, played with `with_animation` |
| `entering` and the `exiting` and `closed` states | 38 `entering` rules | A presence phase in the runtime: closed, opening, open, and closing |
| Reduced motion | 157 rules | A flag the runtime reads from the system setting and the app's Motion Toggle |
| `translate`, `scale`, `rotate` | 52 elements | A translate through a runtime element; scale and rotate wait on GPUI |
| `calc()`, `color-mix()`, `light-dark()` | 1,850, 330, and 120 uses | Folded at build time where they read tokens alone |
| Measured lengths, `clip-path`, backdrop blur | 777 uses, 41 and 16 elements | Runtime elements that measure in the layout pass |

The spike eases Button's `transition`, as the next two paragraphs describe,
and holds none of the rest. The keyframe code further down is the planned
output.

**A transitioned property is resolved into one value first.** Without a
transition, the emitter writes each rule as a style call and the last call
wins. A transition needs the final value in one place, so the driver can ease
toward it. For each transitioned property, the emitter applies the rules in
order to a variable and hands the variable to the driver:

```rust
let button_background_color = {
    let mut value;
    value = theme.color_accent;
    if emphasis == Some(ButtonEmphasis::Outlined) {
        value = gpui::transparent_black();
    }
    value
};
let button_background_color = super::theme::eased_color(
    window, cx, &id, "button-background-color",
    button_background_color, theme.duration_quick, theme.easing_out,
);
// … and on the part, once:
div().bg(button_background_color)
```

That is the spike's output for Acme's Button, formatted. `eased_color` is the
driver. It keeps keyed state on the element: the color it eases from, the
target, and when the move began. It interpolates in sRGB with premultiplied
alpha along the token's Bézier curve, as CSS interpolates a color, so a fill
fades to transparent without darkening. It asks for the next frame until the
value arrives. A first render shows the target at once, and so does every
render while `cx.reduce_motion()` holds. GPUI holds that flag for the app and
does not read the system setting, so the runtime sets it from the system
setting and the Motion Toggle. The driver is about 100 lines.
`helix/native/src/drivers/motion.ts` does the same on a phone in about 300.

**A hover that transitions is tracked in state.** GPUI applies a `.hover()`
style at paint, with no render, so the driver never sees it. For a property
that transitions, the emitter tracks hover with `on_hover` in keyed state and
reads it while it resolves the value. A property with no transition keeps the
`.hover()` closure.

**Keyframes become constant tables.** Badge's `badge-bounce` becomes the
offset at each stop, played over the duration its hook or token gives:

```rust
const BADGE_BOUNCE: &[(f32, f32)] = &[
    (0.0, 0.0), (0.2, 0.0), (0.4, -0.3), (0.43, -0.3),
    (0.53, 0.0), (0.7, -0.15), (0.9, -0.04), (1.0, 0.0),
];
indicator.when(attention == Some(BadgeAttention::Bounce) && !blank && !motion.reduced(), |el| {
    el.with_animation(
        "bounce",
        Animation::new(hooks.attention_duration.unwrap_or(theme.duration_turn * 1.25)).repeat(),
        |el, t| helix::translate_y(el, relative(sample(BADGE_BOUNCE, t))),
    )
})
```

**Transforms are the largest gap.** GPUI transforms an `svg` alone:

- A translate in pixels becomes a relative offset, which GPUI draws today.
- A translate in percentages of the element's own size, as the bounce above
  and Badge's `50% -50%`, needs that size. A runtime element reads its bounds
  in the layout pass and offsets its child as it paints.
- Scale and rotate need GPUI to transform a paint layer, upstream or in a
  fork. Until then they are dropped and named, as native's `dropped` list
  names a property a phone cannot draw.

**Presence and opening port from `helix/native`.** A dialog or a toast stays
drawn through its exit transition, its first frame takes its `entering`
values, and an accordion's content moves to its measured height. The runtime
holds each in a phase of closed, opening, open, and closing, as
`render/presence.ts` and `useOpenPhase` do on a phone. The compiler marks the
rules under `entering`, so the first frame draws them and the driver moves
away from them.

**Reduced motion is a runtime value.** A rule under
`prefers-reduced-motion: reduce` becomes a condition on `motion.reduced()`,
which holds while the system asks for less motion or the app's Motion Toggle
has paused it. Every transition takes no time while it holds.

**Most computed values are folded at build time.** A `calc()` or a color mix
that reads tokens alone becomes one value for each mode when the compiler
writes the theme, with the OKLCH code `fusion-helix-theme` already has in
Rust. A value that reads a prop or a hook a caller sets becomes a small
expression in the render, such as
`hooks.size.unwrap_or(theme.size_badge) / 4.0`.

The motion work sits in three phases below:

- **Phase 1:** the parsing, the keyframe tables, and the dropped list.
- **Phase 3:** the transition driver, reduced motion, and translate.
- **Phase 5:** presence and opening, which the layers need.

Scale and rotate wait on GPUI. After the machines, the motion runtime is
likely the largest piece written by hand, since Reanimated supplied most of
it on React Native.

## 3. Scope: GPUI and the other Rust options

The research behind the table below was done on November 20, 2026, from
crates.io, the projects' sources, and their pull requests.

| | Styling | Layout | State | AccessKit | Text field | Platforms | Release and license |
|---|---|---|---|---|---|---|---|
| **GPUI** | Typed style methods, named as Tailwind names them; no cascade | Taffy flex, block, simple grid | Entities, with `Render` and `RenderOnce` | Yes, since May 2026 | None built in | macOS, Linux, Windows; basic web (February 2026) and iOS (October 2026) | `gpui` 0.2.2 on crates.io is a year old; weekly snapshots ship as `gpui-pre` 0.3.x; pre-1.0; Apache-2.0 |
| **Dioxus Native (Blitz)** | Real CSS through Stylo, Servo's engine, with selectors, media queries, and custom properties | Taffy flex, grid, block, table | Signals and hooks | Yes | HTML `input` | Desktop and mobile through winit | Blitz 0.3 beta, "many bugs" by its own account; MIT or Apache-2.0 |
| **Iced** | A style function per widget | Its own rows and columns | Messages, update, and view | Not upstream | Yes | Desktop, web | 0.14; MIT |
| **egui** | A global style; immediate mode | Its own | The app holds it | Yes | Yes | Desktop, web | 0.37; MIT or Apache-2.0 |
| **Slint** | Its own language, with built-in styles | Its own | Reactive properties | Yes | Yes | Desktop, embedded, web, Android | 1.19; GPL-3.0, royalty-free, or commercial |

What each comparison says about Helix:

- **Blitz is the one target that reads Helix's CSS as it is.** A Dioxus
  emitter could write the part tree as elements and ship the generated
  stylesheet, with hover, custom properties, grid, transforms, and transitions
  handled by Stylo. It would still need every machine in Rust, and the
  stylesheets lean on shadow DOM, `:host`, `::part()`, and `:state()`, which
  the emitter would have to flatten. Blitz is in beta.
- **Iced and egui fit a cascade poorly.** Iced styles each widget with a
  function of its status, and egui redraws everything each frame from code.
  Generated components would be possible, and each would need a runtime as
  large as GPUI's.
- **Slint's license** leaves an open source user with GPL-3.0 or Slint's
  royalty-free terms, which a library that ships Helix under MIT would pass on
  to its users.
- **GPUI** is the framework of a large editor, has AccessKit, and is the one a
  Rust desktop app in Fusion's orbit would most likely pick. Its API changes
  often.

**The November recommendation among the Rust targets: GPUI first, with the
framework-neutral parts in their own crate.** The December spike puts a short
Blitz spike before it, as "GPUI or a webview" below says. A generic Rust runtime trait with GPUI behind it would sit at the
level where the frameworks differ most: state, events, and drawing. The parts
that are the same for any Rust target are the machines, the derivations, the
token values, and the lowered style form. Those go in a crate that depends on
no UI framework, and in the compiler. The emitter's last stage and the runtime
crate are GPUI's. A second target later is a new last stage and a new runtime,
which is the cost the React Native target paid too.

### GPUI or a webview

The question the December spike was asked to answer: should Helix's
desktop components be GPUI components written from the neutral source, or
the web components in a webview, or another Rust framework?

**Recommendation: a webview, Tauri, for every desktop app now; no-go on the
GPUI program until an app needs native Rust components.** The emitter, the
runtime module, and the spike stay on this branch as an internal experiment.

- **A webview costs nothing to port.** Tauri draws Helix's web components as
  they are, with the platform's screen reader, text fields, layers, and
  motion. The "Hartley: Tauri vs GPUI" session of November reached the same
  answer for Hartley, whose panes are Helix web components.
- **GPUI's cost is the logic, and it is most of the plan.** 112 of 180
  elements wait on derivations, repeats, layers, and text fields, and the
  68 written draw their machines at rest. Each piece is core's TypeScript
  written again in Rust, about 50,000 lines in `helix/native/src/machines`
  alone, held to shared vectors so the two copies agree.
- **GPUI's gaps are GPUI's to close.** Transforms, a border color per side,
  letter spacing, backdrop blur, grid tracks, and live regions need a change
  upstream or a custom element. Each snapshot of `gpui-pre` may move the API.
- **The speed is not there yet.** GPUI by hand draws about twice as fast as
  the web lays out, but the written elements draw no faster than the web,
  as "The spikes" measures. Winning it back means resolving at build time what
  does not change and caching what does, more work again. Speed matters most
  for a terminal, a code editor, or a large table, which are the families the
  plan puts last, and which a webview app can optimize one surface at a time.
- **Dioxus Native (Blitz) is the cheaper native bet if one is wanted.** It
  reads CSS through Stylo, so most of what the December spike lowered by hand
  would not need lowering. It still needs every machine in Rust, and it is in
  beta. A three-day spike drawing the same six families from the pilot's
  generated stylesheets would say whether it holds.
- **Slint and Iced stay out**, for the license and the styling model given
  above.

What would change the recommendation: a Rust app that wants Helix and cannot
use a webview, such as a GPUI editor surface or an embedded target; or GPUI
closing transforms and live regions upstream, which takes two of its gaps
away.

## 4. Families

The order follows what each element needs from a runtime. 60 elements run the
press machine or no machine at all.

| Wave | Families | What the runtime needs first |
|---|---|---|
| 1 | Badge, Tag, Kbd, Divider, Card, Empty, Skeleton, Text, Flex, Blockquote, Quote, Description List, Stat, Trend, Progress, Meter, Button, Icon Button, Icon, Avatar | Theme, units, press, focus ring, transitions, image loading, icon assets |
| 2 | Checkbox, Switch, Toggle, Radio, Tabs, Accordion, Toggle Group, Button Group, Toolbar, Breadcrumbs, Steps, Pagination, List, Callout, Loader | Core's toggle, roving focus, typeahead, single and multiple selection, delay, and validation machines in Rust; the scope element for cross-element values |
| 3 | Tooltip, Popover, Menu, Dialog, Drawer, Toast, Speed Dial, Megamenu, Select, Navigation | The layer host: placement, a modal focus trap, the scrim, Escape, entering and exiting motion |
| 4 | Input, Textarea, Number Input, Pin Input, Slider, Rating, Color Input, Combobox, Filter Input | The text field, the range, spin, and scale machines, and the combobox machine |
| Later | Charts, Graph, Heatmap, Map, Canvas, Sandbox, Terminal, Code Block, Data Table, Video, Lightbox, Date Picker, Chat | Each needs a large hand-written machine, vector drawing through GPUI's `canvas` and paths, or an engine of its own |

Skip Link, Device Screen, and Sandbox Preview are the web's alone, as they are
on React Native.

The runtime pieces a Rust target writes by hand, and the React Native file
each one answers:

| Runtime piece | What it does | React Native counterpart |
|---|---|---|
| Theme | Token values by mode and density, the reader's text size | `theme/`, `style/variables.ts` |
| Units and colors | Rem, em, percentages, color mixes, light and dark values | `style/values.ts`, `style/color.ts`, `style/oklch.ts` |
| Transition driver | Eases each declared property toward its new value | `drivers/motion.ts`, `style/animations.ts` |
| Focus ring | Draws an outline with its offset | `render/ring.tsx` |
| Scope | Carries hooks and inherited values into children | `style/context.ts`, `render/inheritance.ts` |
| Slotted box | Wraps a passed child to give it box styles | `render/slotted-box.ts` |
| Press and keys | Space and Enter, focus when disabled, key contexts | `machines/press.ts`, `capabilities/keys.ts` |
| Layer host | Overlays, placement, the focus trap, the scrim | `render/layer.tsx`, `machines/layer*.ts`, `root/layers.tsx` |
| Text field | Typing, selection, IME, clearing | `render/field.tsx` |
| Grid | Track lists and areas through Taffy | `render/grid.tsx` |
| Live regions | Announces words as they change | `render/live.tsx`, `capabilities/announce.ts` |
| Locale words | Numbers, plurals, dates | `capabilities/intl.ts`, `capabilities/number-format.ts` |

For scale, `helix/native/src` holds about 72,000 lines of TypeScript outside
its tests: 50,000 in `machines`, 12,000 in `render`, and 5,000 in `style`.
The machines are the largest share there, and they would be the largest share
in Rust.

## The spikes

### November: Acme

The first spike compiled the Acme fixture in `helix/cli/tests/fixtures/acme`
to Rust and drew its Button and Badge in a GPUI window. It showed that the
generated code compiles, that a transition can be eased by a small driver,
and that GPUI needs a newer Rust than the workspace (1.100 against 1.97). It
wrote none of Helix's own elements: every one of the 180 sets a custom state,
which the first emitter refused.

### December: Helix's own families

The second spike, on December 8, 2026, ran the emitter on `helix/neutral`
itself, on the pilot branch at `c0f7a3254e`. It has four pieces:

- **The emitter reads Helix's token layer.** `helix system gpui` reads a
  styles package's `tokens.ts` as well as a Design Tokens Format Module file.
  The theme holds 241 of the layer's 247 tokens in light and dark mode, and
  names the six it leaves out in its header: four lengths in ems, one
  filter, and one `linear()` curve.
- **The cascade is resolved in the render.** Each property of each styled
  place (the host, a part, the box around a region, the box around each child
  passed in) is one variable, written in rule order under each rule's
  conditions, and set once. Private values and hooks are worked out first, in
  the order they read one another, as a `var()` resolves on the web. Hover and
  press are kept in keyed state, so a rule under `:hover` is an `if` like any
  other. GPUI's one hover style per element no longer limits anything, and a
  transition sees a change that hover makes.
- **A runtime module written by hand**, `src/runtime/`, about 480 lines:
  lengths in pixels or shares, OKLab and sRGB mixing, relative OKLCH
  lightness, the transition driver, focus rings drawn as a bordered box, and
  hover and press tracking. `src/derive.rs` holds a Rust copy of core's
  `badgeMark`, the one derivation the spike ported.
- **A gallery** in `src/gallery.rs` draws Button, Icon Button, Badge, Tag,
  Card, and Divider in light or dark mode, and `web/` draws the same page with
  the web components, so the two can be captured side by side.

#### What the emitter writes

| | Elements |
|---|---|
| Written as Rust | 68 of 180 |
| Compiled against `gpui-pre` 0.3.12 | all 68, with no errors and no warnings |
| Left out: reads a derived value with no Rust copy | 82 |
| Left out: a `repeat` node | 36 |
| Left out: a `layer` node | 16 |
| Left out: a text `field` node | 14 |
| Left out: no part tree | 9 |
| Left out: an `image` node | 2 |

An element can be left out for more than one reason, so the rows below the
first two add up to more than 112.

The 68 written modules carry 748 notes in their headers, each a rule, a
value, a property, or a behavior the element is drawn without. By kind:

| What is drawn without | Notes |
|---|---|
| A hook set on another element, which needs the scope element | 124 |
| A property with no meaning in a GPUI layout: `cursor`, `box-sizing`, `vertical-align`, `z-index`, and others | 111 |
| A property the spike has no GPUI form for: grid tracks and areas, `aspect-ratio`, `background-image`, strokes, and others | 111 |
| A rule or a value the spike cannot lower | 103 |
| Roles with no AccessKit form, letter spacing, backdrop blur, prop types, and the rest | 82 |
| A custom state with no Rust form | 61 |
| A machine other than press: the element is drawn at rest | 41 |
| A derivation with no Rust copy | 31 |
| A transition of something other than a color, or under a condition | 23 |
| A translate, scale, or rotate | 19 |
| Another family's hook, which reads its default | 18 |
| Keyframes | 12 |
| A live region | 12 |

Plan wave 1, family by family:

| Family | December |
|---|---|
| Button, Icon Button, Card, Divider, Tag, Badge | Written and drawn in the gallery |
| Empty, Skeleton, Text, Flex, Blockquote, Quote, Description List, Icon | Written, not drawn |
| Kbd | Left out: a `repeat` over the keys, and words its derivation writes |
| Stat, Trend, Progress, Meter | Left out: derived values with no Rust copy |
| Avatar | Left out: an `image` node |

#### Drawn beside the web

`captures/` holds the gallery in GPUI (`gpui-light.png`, `gpui-dark.png`) and
the same page built from the web components (`web-light.png`,
`web-dark.png`). The two draw the same layout: sizes, padding, gaps, radii,
borders, the tone and emphasis fills, the elevated card's shadow, text color,
and dark mode all match by eye. What differs:

- **The badge's mark sits inside its box's corner.** The web moves it half
  its own size up and out with `translate`, which GPUI does not draw.
- **The pending spinner does not turn and draws one color all round.** GPUI
  holds one border color for all four sides, and the runtime plays no
  keyframes yet.
- **The neutral outlined and default buttons, and some dark tag fills,
  differ.** The web page is built from `main`'s `@fusion.dev/helix` 0.258.0,
  and `main` changed Button's states and fills after the pilot branched. The
  GPUI page follows the pilot's source. A fair comparison needs the pilot's
  own web build, which this spike did not make.

**The gallery drives itself** with `cargo run -- top selftest`: it presses Tab
and Enter, then moves the pointer over Ghost Primary, presses, and releases,
through GPUI's own event dispatch. Tab reaches the first button and draws its
focus ring with the offset gap the web's outline draws (`gpui-focus.png`),
Enter presses it, which prints "pressed a button with keyboard", hover and
press draw their washes (`gpui-press.png`), and the pointer's press prints
"pressed a button with mouse". It found one bug: GPUI takes the Tab order from
a tracked focus handle, never from the `div`, so the November spike's buttons
were never reached by Tab. The emitter now sets the tab index and stop on the
handle.

Not checked: the transitions by eye, the screen reader, and Linux and
Windows.

#### Measurements

On the owner's MacBook Pro (M2 Max, 12 cores, 32 GB, macOS 26.6), with the
load average between 6 and 130 from other sessions' Rust builds, so the build
times are upper bounds.

| What | GPUI | Web |
|---|---|---|
| First build of the spike, debug, all dependencies, through the shared compile cache | 59 minutes at 1% CPU: the cache stalled under other sessions' builds, so the figure measures the machine | |
| First build, release, through the cache | 30 minutes at 2% CPU, for the same reason | |
| First build, release, with no compile cache and a target of its own | 2 minutes 23 seconds, 353 seconds of CPU, at a load average near 20 | |
| Rebuild after 39 of the 68 modules are written again, debug | 5.5 seconds | |
| Rebuild after 39 of the 68 modules are written again, release | 5.7 seconds | |
| `helix system gpui` over all 180 elements | about 4 seconds | |
| The spike's `target`, debug and release | 1.4 GB and 850 MB | |
| What ships | 9.5 MB release binary, 7.3 MB stripped, with GPUI and 68 elements | 44 KB of JavaScript gzipped for six families, and 11 KB of CSS gzipped, on top of a browser or webview |
| Window open after launch, release | 0.55 to 0.9 seconds under load | |

Frame time, drawing every element again each frame: a Button, a Badge, and a
Tag side by side, repeated. Each figure is the mean and the 95th percentile of
600 frames after 60 to warm up.

- **GPUI, written** is `Window::draw` from GPUI's frame profiler, built with
  the spike's `profile` feature: the layout and painting of the whole window,
  drawing the written Helix elements.
- **GPUI, by hand** draws plain boxes of the same shape, written by hand, with
  no state and no resolved values, as a floor for what GPUI itself costs.
  They have fewer parts than Helix's Badge and Tag.
- **Web** is the style and layout of the page after two tokens every element
  reads change, forced at once and timed in Chrome. Its paint and compositing
  are not in it, so the web's real frame is longer than its figure.

| Elements | GPUI, written | GPUI, by hand | Web style and layout |
|---|---|---|---|
| 300 | 5.5 ms, 6.0 ms | 2.4 ms, 2.5 ms | 4.4 ms, 5.5 ms |
| 1,500 | 28.0 ms, 30.1 ms | 10.2 ms, 11.3 ms | 24.3 ms, 28.2 ms |
| 3,000 | 55.5 ms, 60.0 ms | 20.3 ms, 23.2 ms | 49.9 ms, 57.8 ms |
| 6,000 | 113.8 ms, 125.6 ms | 49.1 ms, 53.1 ms | 100.7 ms, 111.4 ms |

**GPUI itself draws about twice as fast as the web lays out, and the written
code gives most of that back.** Per element, GPUI by hand costs about 7 to 8
microseconds, the web about 16 without paint, and the written elements about
18. Part of the difference is structure: Badge and Tag have more parts than
the plain boxes. The rest is work the written code does on every frame that
the plan can move to build time or cache: a keyed-state lookup for each
tracked part's hover and focus, one for each eased color, and about 40
optional variables resolved per element whether or not a prop changed. A
frame at 120 Hz has 8.3 ms, which the written code fills at about 450
elements.

#### What the December spike says

- **The lowering works for the families that are drawn and pressed.**
  Phase 1 of the plan, the typed values and the cascade lowered to
  conditional writes, is mostly done in the spike. What it took that the plan
  did not say: resolving private values in dependency order, tracking hover in
  state for every part a rule reads it on, taking regions so a tree can name
  one in two branches, and a region box that is a flex column so a child can
  align itself as a grid cell does.
- **The cost moves to the parts the plan already called large.** The 112
  elements left out wait on derivations, repeats, layers, and text fields,
  and the 41 notes on machines are elements drawn at rest. None of that is
  lowering. It is core's logic written again in Rust: about 180 derivations
  and 83 feature machines, about 50,000 lines of TypeScript.
- **Fidelity is good where GPUI has the primitive, and the gaps are
  GPUI's.** Transforms, per-side border colors, letter spacing, backdrop
  blur, grid tracks, and live regions each need a change to GPUI or a custom
  element.
- **GPUI's API moved under the spike once.** A role GPUI filters out of the
  accessibility tree, `GenericContainer`, panics at run time in a debug build.
  Each snapshot bump is work, as the risks below say.

### Next steps, ranked

1. **The three-day Blitz spike**, Dioxus Native, first when the work
   resumes, as the owner decided on December 9, 2026: see "GPUI or a
   webview" in section 3.
2. **If GPUI goes on after it:** build the pilot's own web page for the comparison,
   so the captures differ by renderer alone, and add a pixel diff of the
   two.
3. **Port the derivations behind core's shared vectors**: 82 elements wait
   on them, the largest single gate.
4. **Write `repeat`** in the emitter, with a keyed list in GPUI: 36
   elements.
5. **Make the written code cheap per frame**: resolve at build time the
   variables no prop or state reaches, and track hover and focus only on parts
   a rule reads them on while the pointer is near. The written elements draw
   at about 18 microseconds each against GPUI's 7 to 8 by hand.
6. **Keyframes and translate in the runtime**: Badge, the spinner, Icon, and
   Skeleton draw without them.
7. **The scope element** for hooks one element sets on another: 124 notes.
8. **A screen reader pass on macOS** for Button and Tag. The self-test
   covers the keyboard and the pointer, and could grow into the visual tests
   the risks below ask for.

## 5. Phases

The estimates are weeks of one engineer who knows Rust and the compiler. The
two spikes corrected phases 0 and 1; the rest are the November estimates.

| Phase | What it delivers | Weeks |
|---|---|---|
| 0. Spikes | Done on `feat/helix-rust-components`: Acme in November, and 68 of Helix's elements written and six drawn in December | 1.5 |
| 1. Lowering | Mostly done in the December spike: typed values, the dropped list, the cascade as conditional writes, the token module, the verb. Left: grid tracks, em lengths in the theme, keyframe tables, tests of the written code, and the per-frame cost | 2 |
| 2. Rust core | The nine statecharts emitted as Rust from `helix system machines`, with their guards and updates ported and held to core's conformance vectors; the derivations waves 1 and 2 need, about 60 of 180 | 4 |
| 3. Runtime and wave 1 | Theme, units, press, focus ring, transition driver, image, icons; wave 1's families with screenshots compared with the web's | 4 |
| 4. Wave 2 | Toggles, sets, and roving focus; the scope element; screen reader checks on macOS | 3 |
| 5. Wave 3 | The layer host and its families | 4 |
| 6. Wave 4 | The text field and the range families | 5 |

Waves 1 to 4 come to about 22 weeks after the spikes, or five months, for
about 70 elements.
The later families are not estimated.

### Risks

- **GPUI's API changes often.** It is pre-1.0, the crates.io release is a year
  old, and the weekly snapshots are published by the author of
  `gpui-component`. The runtime has to pin one snapshot or one Zed commit, and
  each upgrade is work.
- **Two copies of core's logic.** Machines and derivations in TypeScript and in
  Rust can drift. Shared test vectors, as core's conformance specs already use,
  keep them answering alike, and CI has to run them on both sides.
- **Visual drift from the web.** The existing visual tests capture the web.
  Rust components need captures of their own. GPUI can draw offscreen on
  macOS, which is unconfirmed for CI's Linux runners.
- **Accessibility coverage is young.** GPUI's AccessKit support is six months
  old.
- **The toolchain runs ahead.** GPUI tracks the latest stable Rust, and the
  workspace pins 1.97. The spike already needed 1.100.
- **Rust build load.** GPUI is a large dependency, and the owner's Mac builds at
  most about three Rust sessions at a time. The GPUI crates should stay outside the
  default workspace build, so the CLI and the rest of the workspace build as
  fast as they do now.

## Decisions for the owner

1. **The GPUI dependency.** Decided on November 20, 2026 for the spike: an
   exact `gpui-pre` snapshot from crates.io, 0.3.12. Open for the real crates:
   whether to stay on those snapshots, which the author of `gpui-component`
   publishes, or pin a Zed commit by git.
2. **The Rust toolchain.** GPUI needs the latest stable Rust. Either the GPUI
   crates keep a toolchain of their own, as the spike does, or the workspace
   moves its `rust-version` with each GPUI bump.
3. **Generated code or an interpreter.** The plan recommends generated code.
4. **One framework-neutral Rust core crate under the GPUI runtime**, as
   recommended, or GPUI alone in one crate.
5. **Where the crates live and whether they publish.** For example
   `helix/rust/core` and `helix/rust/gpui`, outside the default workspace
   members.
6. **The text field.** Write Helix's own from GPUI's example, or depend on
   `gpui-component`'s `Input`.
7. **ICU4X** for number, plural, and date words, a new dependency.
8. **Styling parts from outside.** Hooks alone, or a style refinement for each
   part as well.
9. **What "done" means for a family.** Drawn to match the web's screenshot,
   keyboard behavior held to the web's specs, and a macOS screen reader pass,
   or a subset of those for the first release.
10. **Blitz.** Decided on December 9, 2026: a three-day Dioxus Native spike,
   which reads the web stylesheet as it is, comes first when the Rust work
   resumes, before more GPUI work.

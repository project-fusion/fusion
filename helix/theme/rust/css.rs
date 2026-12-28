//! Rendering a derived theme as a CSS custom-property block.
//!
//! **The seeds are emitted beside the tokens, and that is what stops the two
//! derivations disagreeing.** `helix/styles` derives a ramp of its own from
//! `--helix-seed-*`, including the twenty-four series colors a chart reads, and
//! nothing in the engine reaches those. Emit the tokens alone and the buttons,
//! the tags and the surfaces move while every chart on the page stays the
//! original blue. The two name sets are held to each other, in both directions.
//!
//! Everything below the tokens is emitted **only where it was asked for**. An
//! omitted policy leaves the stylesheet's own defaults standing, which is not
//! the same as emitting a copy of them: a copy is a value this engine then owns,
//! and it stops tracking the stylesheet the moment either moves.

use std::fmt::Write as _;

use crate::derive::theme::Theme;
use crate::intent::{Character, Mechanism, Scheme, Weight};

/// The three durations a pace applies to. `instant` is 0 and is a statement.
const DURATIONS: [(&str, f64); 3] = [("fast", 120.0), ("normal", 200.0), ("slow", 320.0)];

/// What each mechanism means for an edge.
///
/// `fill` and `space` both come out as no edge and no lift, which is not a bug:
/// the difference between them lives in the surface colors and in `density`.
fn edge(mechanism: Mechanism) -> &'static str {
    match mechanism {
        Mechanism::Border => "1px",
        Mechanism::Fill | Mechanism::Shadow | Mechanism::Space => "0",
    }
}

/* Stated rather than referenced, because the emitted file has to stand on its
own: a consumer who takes the block and not the stylesheet still gets a lift. */
const SHADOW_IN_FLOW: &str = "0 4px 12px color-mix(in oklab, oklch(0.13 0 0) 10%, transparent)";
/* **A contact layer under the lift**, as the stylesheet's `shadow-floating` is
`shadow-sm` under `shadow-lg`. The lift alone is a faint ink spread over 32px,
so a menu over a white dialog was white on white with nothing at its edge but
the hairline. The contact layer is first, so it paints over the lift. Its 8%
is the stylesheet's dark `shadow-sm` ink, as the 14% beside it is the dark
`shadow-lg` ink and the 10% above is the dark `shadow-md` ink. */
const SHADOW_FLOATING: &str = "0 1px 2px color-mix(in oklab, oklch(0.13 0 0) 8%, transparent), 0 12px 32px color-mix(in oklab, oklch(0.13 0 0) 14%, transparent)";

/* The rung under it, as the stylesheet's `shadow-raised` is `shadow-sm` under
`shadow-md`: a Carousel's arrow over a slide, a Speed Dial. */
const SHADOW_RAISED: &str = "0 1px 2px color-mix(in oklab, oklch(0.13 0 0) 8%, transparent), 0 4px 12px color-mix(in oklab, oklch(0.13 0 0) 10%, transparent)";

const SPRING: &str = "spring";

/// What a character does to the pace and to the three curves.
///
/// **Pace and curve together, because they are one decision.** A spring over
/// 120ms is a twitch and a soft curve over 120ms is a fade, so a character that
/// set the curve and left the duration alone would produce neither of the two
/// things it names.
struct Feel {
    decelerate: &'static str,
    emphasized: &'static str,
    pace: f64,
    standard: &'static str,
}

fn feel(character: Character) -> Feel {
    match character {
        Character::Gentle => Feel {
            decelerate: "cubic-bezier(0, 0, 0.2, 1)",
            emphasized: "cubic-bezier(0.4, 0, 0, 1.2)",
            pace: 1.35,
            standard: "cubic-bezier(0.4, 0, 0.2, 1)",
        },
        /* **Not a pace and not a curve: the absence of both.** The curves are
        never emitted for it, the emission refusing to write curves nothing will
        run, so the three fields below are unreachable and are the standard ones
        rather than an invented set. */
        Character::Instant => Feel {
            decelerate: "cubic-bezier(0.4, 0, 0.2, 1)",
            emphasized: "cubic-bezier(0.4, 0, 0.2, 1)",
            pace: 0.0,
            standard: "cubic-bezier(0.4, 0, 0.2, 1)",
        },
        /* **Constant speed, which is the one thing the other characters cannot
        be.** It is also the only curve character legible on a short travel,
        because constancy shows in the timing where an overshoot shows in the
        distance: a spring is one pixel past the finish on a dialog's rise and
        twelve on a drawer's slide. */
        Character::Precise => Feel {
            decelerate: "linear",
            emphasized: "linear",
            pace: 0.85,
            standard: "linear",
        },
        Character::Snappy => Feel {
            decelerate: "cubic-bezier(0, 0, 0.1, 1)",
            emphasized: "cubic-bezier(0.2, 0, 0, 1.2)",
            pace: 0.7,
            standard: "cubic-bezier(0.3, 0, 0.1, 1)",
        },
        Character::Springy => Feel {
            decelerate: SPRING,
            emphasized: SPRING,
            pace: 1.1,
            standard: SPRING,
        },
    }
}

/// The ramp, as steps away from the body size.
///
/// Negative steps are the UI ramp and go down a pixel each: 12 and 13 sit a
/// pixel apart because a label has to be smaller than its field and still be
/// read, which is a floor rather than a ratio. Positive steps are the display
/// ramp and compound by the scale.
const TEXT_STEPS: [(&str, i32); 7] = [
    ("2xl", 3),
    ("3xl", 4),
    ("lg", 1),
    ("md", 0),
    ("sm", -1),
    ("xl", 2),
    ("xs", -2),
];

/// Below this a label stops being small and starts being unreadable.
const TEXT_FLOOR: f64 = 11.0;

/// The body size a ramp is built from when a theme sets only the ratio.
const TEXT_BASE: f64 = 14.0;

/// The ratio a ramp compounds by when a theme sets only the body size.
///
/// **At this ratio and `TEXT_BASE` the ramp is the one `helix/styles` ships.**
/// A theme that sets a size or a ratio replaces the shipped ramp with this one,
/// so a shipped step that differed would move under a theme that asked for the
/// defaults. The test below holds the two equal.
const TEXT_RATIO: f64 = 1.32;

/// What each character does to the three weights, which move together.
fn weights(weight: Weight) -> [(&'static str, u32); 3] {
    match weight {
        Weight::Light => [("medium", 400), ("regular", 300), ("semibold", 500)],
        Weight::Regular => [("medium", 500), ("regular", 400), ("semibold", 600)],
        Weight::Strong => [("medium", 600), ("regular", 500), ("semibold", 700)],
    }
}

/// Renders a derived theme as a CSS custom-property block.
#[must_use]
pub fn to_css(theme: &Theme, selector: &str) -> String {
    let namespace = &theme.intent.namespace;
    let mut lines: Vec<String> = theme
        .tokens
        .iter()
        .map(|token| format!("  --{namespace}-{}: {};", token.name, token.hex))
        .collect();

    for (name, value) in &theme.seeds {
        lines.push(format!("  --{namespace}-{name}: {value};"));
    }

    /* **The separation policy, which is what makes the knob turn.** The audit
    that produced these tokens put every surface's edge and lift behind a hook
    defaulting to one of them, so a single declaration here reaches thirteen
    surfaces. */
    if let Some(surface) = theme.intent.separation.surface {
        lines.push(format!(
            "  --{namespace}-border-surface: {};",
            edge(surface)
        ));
        let shadow = if surface == Mechanism::Shadow {
            SHADOW_IN_FLOW
        } else {
            "none"
        };
        lines.push(format!("  --{namespace}-shadow-surface: {shadow};"));
    }
    if let Some(floating) = theme.intent.separation.floating {
        let mechanism = floating.into();
        /* **A hairline under a shadow in the dark**, where a shadow is not
        seen: a dark ink at low alpha composites to nearly the ground it falls
        on, which the stylesheet measured at 1.006 for an elevated card on
        black. A theme floating on shadow alone left a select's list, a menu
        and a popover on a card with no edge at all (#430). */
        let width = if mechanism == Mechanism::Shadow && theme.intent.scheme == Scheme::Dark {
            edge(Mechanism::Border)
        } else {
            edge(mechanism)
        };
        lines.push(format!("  --{namespace}-border-floating: {width};"));
        /* A control lifted over content floats too, so it goes with the same
        choice: left out, it kept a shadow the theme had turned off. */
        let (shadow, raised) = if mechanism == Mechanism::Shadow {
            (SHADOW_FLOATING, SHADOW_RAISED)
        } else {
            ("none", "none")
        };
        lines.push(format!("  --{namespace}-shadow-floating: {shadow};"));
        lines.push(format!("  --{namespace}-shadow-raised: {raised};"));
    }

    font_faces(theme, namespace, &mut lines);
    motion(theme, namespace, &mut lines);
    text_ramp(theme, namespace, &mut lines);
    material(theme, namespace, &mut lines);

    format!("{selector} {{\n{}\n}}\n", lines.join("\n"))
}

/// Renders a light and a dark derivation of one intent as one block, for a site
/// with both modes.
///
/// **Each color as a `light-dark()` pair**, which is how the shipped stylesheet
/// writes every token: one declaration, and `color-scheme` picks the half. A
/// site that wanted both modes derived twice and merged the two blocks by hand,
/// key by key (#421).
///
/// **A value that is not a color and still differs by mode cannot be a pair**,
/// since `light-dark()` takes colors only: the accent seed's lightness and a
/// floating surface's edge, which a shadow keeps only in the dark. The block
/// carries the light value, and rules scoped to the same selector carry the
/// dark one, for the operating system's dark mode and for
/// `[data-color-mode="dark"]` on the element or inside it, with
/// `[data-color-mode="light"]` restoring the light one, the way the stylesheet
/// decides a mode.
///
/// Rendered from the two blocks `to_css` writes, line by line, so the two
/// cannot drift apart: a line both modes write the same is written once.
#[must_use]
pub fn to_css_modes(light: &Theme, dark: &Theme, selector: &str) -> String {
    let lines = |theme: &Theme| -> Vec<String> {
        to_css(theme, "x")
            .lines()
            .filter(|line| line.starts_with("  "))
            .map(str::to_owned)
            .collect()
    };
    let name = |line: &str| line.trim().split(':').next().unwrap_or_default().to_owned();
    let value = |line: &str| {
        line.trim()
            .split_once(':')
            .map(|(_, rest)| rest.trim().trim_end_matches(';').to_owned())
            .unwrap_or_default()
    };
    let is_hex = |text: &str| text.starts_with('#') && text.len() == 7;

    let dark_lines = lines(dark);
    let mut base = Vec::new();
    let mut lights = Vec::new();
    let mut darks = Vec::new();
    for line in lines(light) {
        let key = name(&line);
        let other = dark_lines
            .iter()
            .find(|candidate| key.starts_with("--") && name(candidate) == key);
        match other {
            Some(other) if *other != line => {
                let (bright, dim) = (value(&line), value(other));
                if is_hex(&bright) && is_hex(&dim) {
                    base.push(format!("  {key}: light-dark({bright}, {dim});"));
                } else {
                    base.push(line.clone());
                    lights.push(line.clone());
                    darks.push(format!("  {key}: {dim};"));
                }
            }
            _ => base.push(line),
        }
    }

    let mut out = format!("{selector} {{\n{}\n}}\n", base.join("\n"));
    if !darks.is_empty() {
        let scoped = |mode: &str| {
            selector
                .split(',')
                .map(str::trim)
                .flat_map(|one| {
                    [
                        format!("{one}[data-color-mode=\"{mode}\"]"),
                        format!("{one} [data-color-mode=\"{mode}\"]"),
                    ]
                })
                .collect::<Vec<_>>()
                .join(",\n")
        };
        let _ = write!(
            out,
            "@media (prefers-color-scheme: dark) {{\n  {selector} {{\n  {}\n  }}\n}}\n",
            darks.join("\n  ")
        );
        let _ = write!(out, "{} {{\n{}\n}}\n", scoped("dark"), darks.join("\n"));
        let _ = write!(out, "{} {{\n{}\n}}\n", scoped("light"), lights.join("\n"));
    }
    out
}

/// **Families are emitted and the rest of the type system is not**, which is the
/// honest half of this: a consumer picks faces, where the size scale, the
/// weights, the leading and the tracking are a system rather than a choice.
///
/// **The body face is emitted as `font-sans`, which is the name the stylesheet
/// reads.** Nothing consumes `font-body`, so emitting that name sets a face no
/// word on the page takes. The intent field stays `body`, that being what a
/// consumer means; the token is what the token layer calls it.
fn font_faces(theme: &Theme, namespace: &str, lines: &mut Vec<String>) {
    let font = &theme.intent.font;
    if font.body.is_some() || font.display.is_some() || font.mono.is_some() {
        /* **The block names the faces and does not fetch them**, which is the
        line between a preview and an artifact. A builder trying a face on may
        reach for whatever host has it; a block a consumer pastes into their own
        stylesheet must not thereby acquire a dependency on a host they did not
        pick. */
        lines.push("  /* Assumes these faces are already loaded. */".to_owned());
    }
    if let Some(body) = &font.body {
        lines.push(format!("  --{namespace}-font-sans: {};", stack(body, SANS)));
    }
    if let Some(display) = font.display.as_ref().or(font.body.as_ref()) {
        lines.push(format!(
            "  --{namespace}-font-display: {};",
            stack(display, SANS)
        ));
    }
    if let Some(mono) = &font.mono {
        lines.push(format!("  --{namespace}-font-mono: {};", stack(mono, MONO)));
    }
}

/// What a sans or display face falls back to.
const SANS: &str = "ui-sans-serif, system-ui, sans-serif";
/// What a monospace face falls back to.
const MONO: &str = "ui-monospace, monospace";

/// A face as a family list: the face, quoted, then the generic stack.
///
/// **A face alone left nothing under it.** The token replaces the stack the
/// stylesheet falls back through, so a face that failed to load, or one the
/// reader's machine lacked, drew in the browser's default face, a serif in
/// every engine. A value with a comma in it is already a list, and is the
/// consumer's to keep.
fn stack(face: &str, generic: &str) -> String {
    let face = face.trim();
    if face.contains(',') {
        return face.to_owned();
    }
    if face.starts_with('"') || face.starts_with('\'') {
        return format!("{face}, {generic}");
    }
    format!("\"{face}\", {generic}")
}

fn motion(theme: &Theme, namespace: &str, lines: &mut Vec<String>) {
    let Some(character) = theme.intent.motion.character else {
        if let Some(pace) = theme.intent.motion.scale {
            durations(namespace, pace, lines);
        }
        return;
    };
    /* `instant` is 0 whatever the scale says, which is what makes it a statement
    rather than a very small duration. */
    let multiplier = if character == Character::Instant {
        0.0
    } else {
        feel(character).pace * theme.intent.motion.scale.unwrap_or(1.0)
    };
    durations(namespace, multiplier, lines);

    if character == Character::Instant {
        return;
    }
    /* The spring is a token rather than a literal, so it has to be written under
    whatever namespace this theme is emitting. A hardcoded
    `var(--helix-easing-...)` is correct for exactly one namespace and silently
    dead for every other, which is the gap `namespace` as an input closes. */
    let curves = feel(character);
    for (role, value) in [
        ("standard", curves.standard),
        ("emphasized", curves.emphasized),
        ("decelerate", curves.decelerate),
    ] {
        let rendered = if value == SPRING {
            format!("var(--{namespace}-easing-spring)")
        } else {
            value.to_owned()
        };
        lines.push(format!("  --{namespace}-easing-{role}: {rendered};"));
    }
}

fn durations(namespace: &str, multiplier: f64, lines: &mut Vec<String>) {
    for (step, ms) in DURATIONS {
        /* `Math.round` rounds half *up*, where Rust's `f64::round` rounds half
        away from zero. Every duration here is positive, so the two agree, and
        stating it is cheaper than discovering later that a negative scale is
        reachable. */
        lines.push(format!(
            "  --{namespace}-duration-{step}: {}ms;",
            (ms * multiplier).round()
        ));
    }
}

/// The ramp, emitted only where a base or a ratio was asked for, so a theme that
/// says nothing about size leaves the shipped scale standing.
fn text_ramp(theme: &Theme, namespace: &str, lines: &mut Vec<String>) {
    let font = &theme.intent.font;
    if font.base.is_none() && font.scale.is_none() {
        if let Some(weight) = font.weight {
            emit_weights(namespace, weight, lines);
        }
        return;
    }
    let body = font.base.unwrap_or(TEXT_BASE);
    let step = font.scale.unwrap_or(TEXT_RATIO);

    /* **Compounded from the rounded step, not from the base.** A designer builds
    a scale by taking the last round number and multiplying it, which is why real
    ramps are whole pixels the whole way up; compounding from the base and
    rounding once at the end makes each step a ratio of a size nobody sees.
    Measured at 1.32: 18, 24, 32, 42 from the rounded chain against 18, 24, 32,
    43 from the base, and 43 is 1.34 times the 32 below it. */
    let mut above: Vec<f64> = Vec::with_capacity(4);
    for index in 0..4 {
        let from = if index == 0 { body } else { above[index - 1] };
        above.push((from * step).round());
    }

    for (name, distance) in TEXT_STEPS {
        let px = match usize::try_from(distance) {
            /* Negative steps are the UI ramp, a pixel apart with a floor under
            them; `try_from` failing *is* the sign test, so the cast that would
            lose it cannot be written. */
            Err(_) => TEXT_FLOOR.max(body + f64::from(distance)),
            Ok(0) => body,
            Ok(step) => above[step - 1],
        };
        lines.push(format!("  --{namespace}-text-{name}: {}rem;", px / 16.0));
    }
    if let Some(weight) = font.weight {
        emit_weights(namespace, weight, lines);
    }
}

fn emit_weights(namespace: &str, weight: Weight, lines: &mut Vec<String>) {
    for (name, value) in weights(weight) {
        lines.push(format!("  --{namespace}-weight-{name}: {value};"));
    }
}

fn material(theme: &Theme, namespace: &str, lines: &mut Vec<String>) {
    let material = &theme.intent.material;
    if let Some(blur) = material.blur {
        let backdrop = if blur == 0.0 {
            "none".to_owned()
        } else {
            format!("blur({blur}px)")
        };
        lines.push(format!("  --{namespace}-material-backdrop: {backdrop};"));
    }
    if let Some(opacity) = material.opacity {
        lines.push(format!(
            "  --{namespace}-material-translucent: color-mix(in oklab, \
             var(--{namespace}-color-surface) {}%, transparent);",
            (opacity * 100.0).round()
        ));
        /* **The scalar as well as the color**, because the two halves of
        material reach different things. The color is what a translucent
        *surface* is filled with; the scalar is what every wash drawn at its own
        strength gets multiplied by, which is how a chart's area and a faded
        group follow the same policy as a glass header. Emit one without the
        other and the flat half of the language is left behind. */
        lines.push(format!(
            "  --{namespace}-material-opacity: {};",
            crate::derive::seeds::trimmed(opacity, 3)
        ));
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::{to_css, TEXT_BASE, TEXT_RATIO};
    use crate::derive::theme::derive_theme;
    use crate::intent::{Color, Font, ThemeIntent};

    /// The shipped ramp, in rem by token name, read from the token layer's
    /// source: each `text-*` token names a size primitive, and the primitive
    /// carries the value.
    fn shipped() -> BTreeMap<String, f64> {
        let primitives = include_str!("../../styles/src/primitives.css");
        let tokens = include_str!("../../styles/src/tokens.ts");
        let size = |primitive: &str| -> f64 {
            primitives
                .lines()
                .find_map(|line| line.trim().strip_prefix(&format!("--{primitive}:")))
                .and_then(|value| value.trim().strip_suffix("rem;"))
                .and_then(|value| value.parse().ok())
                .unwrap_or_else(|| panic!("primitives.css declares {primitive} in rem"))
        };
        tokens
            .lines()
            .filter_map(|line| {
                let rest = line.trim().strip_prefix("['text-")?;
                let (name, rest) = rest.split_once("', 'var(--")?;
                let primitive = rest.strip_suffix(")'],")?;
                primitive
                    .starts_with("_helix-size-")
                    .then(|| (name.to_owned(), size(primitive)))
            })
            .collect()
    }

    /// The ramp the engine emits, in rem by token name.
    fn emitted(css: &str) -> BTreeMap<String, f64> {
        css.lines()
            .filter_map(|line| {
                let rest = line.trim().strip_prefix("--helix-text-")?;
                let (name, value) = rest.split_once(": ")?;
                let value = value.strip_suffix("rem;")?.parse().ok()?;
                Some((name.to_owned(), value))
            })
            .collect()
    }

    #[test]
    fn the_ramp_at_the_defaults_is_the_ramp_that_ships() {
        let intent = ThemeIntent {
            font: Some(Font {
                base: Some(TEXT_BASE),
                scale: Some(TEXT_RATIO),
                ..Font::default()
            }),
            ..ThemeIntent::new(Color::Hex("#3b82f6".to_owned()))
        };
        let theme = derive_theme(&intent).expect("the default ramp derives");
        let shipped = shipped();
        assert_eq!(shipped.len(), 7, "tokens.ts maps seven text steps to sizes");
        assert_eq!(
            emitted(&to_css(&theme, ":root")),
            shipped,
            "the engine's ramp at its defaults differs from helix/styles"
        );
    }
}

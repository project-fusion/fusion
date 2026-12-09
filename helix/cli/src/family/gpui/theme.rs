//! The theme module: each token as a field of a `Theme` struct, with a
//! constructor for each mode, and the helpers the element modules call.
//!
//! **A field's type follows the token's kind**, as the native theme names
//! it: a color is an `Hsla`, a length in pixels or rems an `AbsoluteLength`,
//! a duration a `Duration`, a weight or a number an `f32`, a timing function
//! its four control points, and a font family the first family the text
//! system holds. A token of another kind, or a length in ems or `calc()`, has
//! no field yet, and the module's header names it.

use std::fmt::Write as _;

use fusion_helix_theme::tokens::Native;

use super::{field, header};
use crate::family::tokens::Values;

/// What a field holds, as the element modules check a token they read.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Color,
    Easing,
    Family,
    Length,
    Number,
    Shadow,
    Time,
}

/// The tokens a theme module holds, each by its name with its kind.
#[derive(Debug, Default)]
pub struct Tokens {
    pub fields: Vec<(String, Kind)>,
    /// Each token left out, with why.
    pub left: Vec<String>,
    modes: Vec<(&'static str, Vec<(String, String)>)>,
}

impl Tokens {
    /// The fields of `values`, and each mode's Rust expression for each.
    pub fn new(values: &Values) -> Self {
        let mut tokens = Self::default();
        for (mode, entries) in &values.modes {
            let mut written = Vec::new();
            for (name, value) in entries {
                let Some((_, kind)) = values.kinds.iter().find(|(one, _)| one == name) else {
                    continue;
                };
                match expression(kind, value) {
                    Ok((kind, rust)) => {
                        if *mode == "light" {
                            tokens.fields.push((name.clone(), kind));
                        }
                        written.push((name.clone(), rust));
                    }
                    Err(why) => {
                        if *mode == "light" {
                            tokens.left.push(format!("`{name}`: {why}"));
                        }
                    }
                }
            }
            tokens.modes.push((mode, written));
        }
        tokens
    }

    /// The kind of the token `name`, where the theme holds it.
    pub fn kind(&self, name: &str) -> Option<Kind> {
        self.fields
            .iter()
            .find(|(one, _)| one == name)
            .map(|(_, kind)| *kind)
    }
}

/// The theme module, opening with `source`.
pub fn module(tokens: &Tokens, source: &str) -> String {
    let mut out = header(source, &tokens.left);
    out.push_str(
        "use std::time::Duration;\n\n\
         use gpui::{AbsoluteLength, App, BoxShadow, Global, Hsla, SharedString};\n\n",
    );
    out.push_str(
        "/// Each token's value in one mode.\n#[derive(Clone, Debug)]\npub struct Theme {\n    /// Whether this is the dark mode, which a light and dark pair reads.\n    pub dark: bool,\n",
    );
    for (name, kind) in &tokens.fields {
        let _ = writeln!(
            out,
            "    /// `{name}`.\n    pub {}: {},",
            field(name),
            rust_type(*kind)
        );
    }
    out.push_str("}\n\nimpl Global for Theme {}\n\nimpl Theme {\n");
    for (mode, written) in &tokens.modes {
        let _ = writeln!(
            out,
            "    /// The tokens in {mode} mode. `cx` picks each font family the text system holds.\n    pub fn {mode}(cx: &App) -> Self {{\n        Self {{"
        );
        for (name, rust) in written {
            let _ = writeln!(out, "            {}: {rust},", field(name));
        }
        let _ = writeln!(out, "            dark: {},", *mode == "dark");
        out.push_str("        }\n    }\n\n");
    }
    out.truncate(out.trim_end().len());
    out.push_str("\n}\n\n");
    out.push_str(RUNTIME);
    out
}

/// What the element modules call that belongs with the theme: reading it,
/// picking a font, and building a shadow. The rest is the spike's `runtime` module, written
/// by hand.
const RUNTIME: &str = r#"/// Reads the theme an app sets as a global with `cx.set_global(Theme::light(cx))`.
pub trait ActiveTheme {
    /// The theme in use.
    fn theme(&self) -> &Theme;
}

impl ActiveTheme for App {
    fn theme(&self) -> &Theme {
        self.global::<Theme>()
    }
}

/// The first of `families` the text system holds, or the system's own font.
fn family(families: &[&str], cx: &App) -> SharedString {
    let held = cx.text_system().all_font_names();
    for family in families {
        if matches!(*family, "sans-serif" | "system-ui" | "monospace") {
            break;
        }
        if held.iter().any(|one| one == family) {
            return SharedString::new((*family).to_owned());
        }
    }
    if families.contains(&"monospace") {
        return SharedString::new_static("Menlo");
    }
    SharedString::new_static(".SystemUIFont")
}

/// A shadow from the parts its token resolves to.
fn shadow(inset: bool, x: f32, y: f32, blur: f32, spread: f32, color: Hsla) -> BoxShadow {
    BoxShadow {
        color,
        offset: gpui::point(gpui::px(x), gpui::px(y)),
        blur_radius: gpui::px(blur),
        spread_radius: gpui::px(spread),
        inset,
    }
}
"#;

/// The Rust type of a field of `kind`.
fn rust_type(kind: Kind) -> &'static str {
    match kind {
        Kind::Color => "Hsla",
        Kind::Easing => "[f32; 4]",
        Kind::Family => "SharedString",
        Kind::Length => "AbsoluteLength",
        Kind::Number => "f32",
        Kind::Shadow => "Vec<BoxShadow>",
        Kind::Time => "Duration",
    }
}

/// A token's kind and its value as a Rust expression.
fn expression(kind: &str, value: &Native) -> Result<(Kind, String), String> {
    match (kind, value) {
        ("color", Native::Text(hex)) => Ok((Kind::Color, color(hex)?)),
        ("length", Native::Number(points)) => Ok((
            Kind::Length,
            format!("AbsoluteLength::Pixels(gpui::px({}))", float(*points)),
        )),
        ("length", Native::Text(text)) => Ok((Kind::Length, length(text)?)),
        ("time", Native::Number(ms)) => Ok((
            Kind::Time,
            format!("Duration::from_secs_f64({})", float(ms / 1000.0)),
        )),
        ("number", Native::Number(number)) => Ok((Kind::Number, float(*number))),
        ("easing", Native::Text(text)) => Ok((Kind::Easing, easing(text)?)),
        ("family", Native::Text(text)) => Ok((Kind::Family, families(text))),
        ("shadow", Native::Text(text)) => Ok((Kind::Shadow, shadows(text)?)),
        (other, _) => Err(format!(
            "a `{other}` token has no field in the GPUI theme yet"
        )),
    }
}

/// `#rrggbb` or `#rrggbbaa` as an `Hsla`.
pub fn color(hex: &str) -> Result<String, String> {
    let digits = hex
        .strip_prefix('#')
        .ok_or_else(|| format!("`{hex}` is no hex color"))?;
    let digits = match digits.len() {
        6 => format!("{digits}ff"),
        8 => digits.to_owned(),
        _ => return Err(format!("`{hex}` is no hex color")),
    };
    Ok(format!("gpui::rgba(0x{}).into()", digits.to_lowercase()))
}

/// A length in rems or pixels as an `AbsoluteLength`.
pub fn length(text: &str) -> Result<String, String> {
    if let Some(number) = text.strip_suffix("rem") {
        let number: f64 = number
            .parse()
            .map_err(|_| format!("`{text}` is no length"))?;
        return Ok(format!(
            "AbsoluteLength::Rems(gpui::rems({}))",
            float(number)
        ));
    }
    if let Some(number) = text.strip_suffix("px") {
        let number: f64 = number
            .parse()
            .map_err(|_| format!("`{text}` is no length"))?;
        return Ok(format!(
            "AbsoluteLength::Pixels(gpui::px({}))",
            float(number)
        ));
    }
    if text == "0" {
        return Ok("AbsoluteLength::Pixels(gpui::px(0.))".to_owned());
    }
    Err(format!(
        "`{text}` is a length GPUI resolves only against a font size, which the spike does not track"
    ))
}

/// `cubic-bezier(a, b, c, d)` as its four control points.
fn easing(text: &str) -> Result<String, String> {
    let inner = text
        .strip_prefix("cubic-bezier(")
        .and_then(|rest| rest.strip_suffix(')'))
        .ok_or_else(|| format!("`{text}` is no cubic Bézier curve"))?;
    let points: Vec<String> = inner
        .split(',')
        .map(|one| {
            one.trim()
                .parse::<f64>()
                .map(float)
                .map_err(|_| format!("`{text}` is no cubic Bézier curve"))
        })
        .collect::<Result<_, _>>()?;
    Ok(format!("[{}]", points.join(", ")))
}

/// A CSS shadow list, each entry `inset`, two to four lengths in pixels, and
/// a hex color, as a `Vec<BoxShadow>`.
fn shadows(text: &str) -> Result<String, String> {
    if text.trim() == "none" {
        return Ok("Vec::new()".to_owned());
    }
    let mut out = Vec::new();
    for entry in text.split(',') {
        let mut words: Vec<&str> = entry.split_whitespace().collect();
        let inset = words.first() == Some(&"inset");
        if inset {
            words.remove(0);
        }
        let Some((hex, lengths)) = words.split_last() else {
            return Err(format!("`{text}` is a shadow with no parts"));
        };
        let color = color(hex)?;
        let mut numbers = Vec::new();
        for one in lengths {
            let digits = one.strip_suffix("px").unwrap_or(one);
            let number: f64 = digits
                .parse()
                .map_err(|_| format!("`{one}` in the shadow `{text}` is no length in pixels"))?;
            numbers.push(float(number));
        }
        while numbers.len() < 4 {
            numbers.push("0.0".to_owned());
        }
        if numbers.len() != 4 {
            return Err(format!(
                "`{text}` is a shadow of other than two to four lengths"
            ));
        }
        out.push(format!(
            "shadow({inset}, {}, {}, {}, {}, {color})",
            numbers[0], numbers[1], numbers[2], numbers[3]
        ));
    }
    Ok(format!("vec![{}]", out.join(", ")))
}

/// A CSS font family list as the first family the text system holds.
fn families(text: &str) -> String {
    let names: Vec<String> = text
        .split(',')
        .map(|one| format!("{:?}", one.trim().trim_matches(['"', '\''])))
        .collect();
    format!("family(&[{}], cx)", names.join(", "))
}

/// A number as an `f32` literal.
pub fn float(number: f64) -> String {
    let text = format!("{number}");
    if text.contains('.') || text.contains('e') {
        text
    } else {
        format!("{text}.0")
    }
}

//! A declaration's value as a typed Rust expression, and a property as the
//! GPUI call that sets it.
//!
//! **Every value is resolved in the render.** A token reads the theme, a
//! hook the caller's value or the element's own, a private value the
//! variable the render worked out for it, and a mix, a light and dark pair
//! or `calc()` the runtime's arithmetic. A length is a `runtime::L`: pixels,
//! a share of the parent, or `auto`.
//!
//! **An expression may hold nothing.** A hook with no default, or a private
//! value no rule sets, is an `Option`, as a `var()` with no fallback is
//! invalid on the web, and the declaration that reads it then sets nothing.

use std::collections::BTreeMap;
use std::fmt::Write as _;

use super::field;
use super::theme::{float, Kind, Tokens};
use crate::family::ir::{Keyword, MixSpace, Op, Value};

/// What an expression holds.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Ty {
    Color,
    Len,
    Num,
    Time,
    Easing,
    Family,
    Shadows,
    /// `flex`: grow, shrink, and basis.
    Flex,
    /// A keyword, as `&'static str`.
    Word,
}

impl Ty {
    /// The Rust type.
    pub fn rust(self) -> &'static str {
        match self {
            Self::Color => "gpui::Hsla",
            Self::Len => "crate::runtime::L",
            Self::Num => "f32",
            Self::Time => "std::time::Duration",
            Self::Easing => "[f32; 4]",
            Self::Family => "gpui::SharedString",
            Self::Shadows => "Vec<gpui::BoxShadow>",
            Self::Flex => "(f32, f32, crate::runtime::L)",
            Self::Word => "&'static str",
        }
    }

    fn of(kind: Kind) -> Self {
        match kind {
            Kind::Color => Self::Color,
            Kind::Easing => Self::Easing,
            Kind::Family => Self::Family,
            Kind::Length => Self::Len,
            Kind::Number => Self::Num,
            Kind::Time => Self::Time,
            Kind::Shadow => Self::Shadows,
        }
    }
}

/// A lowered value: its Rust code, and whether that code is an `Option`.
#[derive(Clone, Debug)]
pub struct Expr {
    pub code: String,
    pub optional: bool,
}

impl Expr {
    fn sure(code: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            optional: false,
        }
    }

    /// The code as an `Option`.
    pub fn some(&self) -> String {
        if self.optional {
            self.code.clone()
        } else {
            format!("Some({})", self.code)
        }
    }

    /// The code inside a closure that returns an `Option`, unwrapped with `?`.
    fn inner(&self) -> String {
        if self.optional {
            format!("({})?", self.code)
        } else {
            format!("({})", self.code)
        }
    }
}

/// Builds an expression from `parts`: an `Option` where any part is one.
fn compound(parts: &[&Expr], build: impl FnOnce(&[String]) -> String, ty: Ty) -> Expr {
    if parts.iter().any(|part| part.optional) {
        let inner: Vec<String> = parts.iter().map(|part| part.inner()).collect();
        Expr {
            code: format!(
                "(|| -> Option<{}> {{ Some({}) }})()",
                ty.rust(),
                build(&inner)
            ),
            optional: true,
        }
    } else {
        let codes: Vec<String> = parts
            .iter()
            .map(|part| format!("({})", part.code))
            .collect();
        Expr::sure(build(&codes))
    }
}

/// Why a declaration is not written.
#[derive(Debug)]
pub enum Skip {
    /// The web's alone, or `inherit`, which GPUI does by itself: nothing to say.
    Quiet,
    /// Something the spike cannot write, with why.
    Fault(String),
}

impl From<String> for Skip {
    fn from(why: String) -> Self {
        Self::Fault(why)
    }
}

/// What lowering reads.
pub struct Reads<'a> {
    pub tokens: &'a Tokens,
    /// Each hook the element reads, with its type, added to as it is read.
    pub hooks: &'a mut BTreeMap<String, Ty>,
    /// Each private value's type, where it is known.
    pub owns: &'a BTreeMap<String, Ty>,
    /// The font size an `em` is a share of, as an expression of a `L`.
    pub em: String,
    /// The color `currentColor` is.
    pub current: String,
    /// The derived values, by name, with their Rust expression and type.
    pub derived: &'a BTreeMap<String, (String, Ty)>,
    /// Notes on what is left out, which the caller keeps.
    pub notes: Vec<String>,
}

/// `value` as `ty`.
///
/// # Errors
///
/// [`Skip`] when the declaration is not written.
pub fn lower(value: &Value, ty: Ty, reads: &mut Reads) -> Result<Expr, Skip> {
    match value {
        Value::Web(_) | Value::Keyword(Keyword::Inherit) => Err(Skip::Quiet),
        Value::Keyword(_) => Ok(nothing(ty)),
        Value::Token(name) => token(name, ty, reads),
        Value::Hook { name, fallback, of } => {
            hook(name, fallback.as_deref(), of.as_deref(), ty, reads)
        }
        Value::Own { name, fallback } => own(name, fallback.as_deref(), ty, reads),
        Value::Derived { name, fallback, .. } => match reads.derived.get(name) {
            Some((code, known)) if *known == ty => Ok(Expr::sure(code.clone())),
            _ => match fallback {
                Some(fallback) => lower(fallback, ty, reads),
                None => Err(Skip::Fault(format!(
                    "the derived value `{name}` has no Rust copy"
                ))),
            },
        },
        Value::Number(number) => number_as(*number, ty),
        Value::Text(text) => text_as(text, ty, reads),
        Value::Mix {
            first,
            percent,
            second,
            space,
        } => mix(first, *percent, second, space.as_ref(), ty, reads),
        Value::Scheme { light, dark } => {
            let light = lower(light, ty, reads)?;
            let dark = lower(dark, ty, reads)?;
            Ok(compound(
                &[&light, &dark],
                |codes| format!("if rt.dark {{ {} }} else {{ {} }}", codes[1], codes[0]),
                ty,
            ))
        }
        Value::Calc { op, operands } => calc(*op, operands, ty, reads),
        Value::Function { name, arguments } => function(name, arguments, ty, reads),
        Value::Space(parts) if ty == Ty::Shadows => shadow(parts, reads),
        Value::List(entries) if ty == Ty::Shadows => {
            let mut lowered = Vec::new();
            for entry in entries {
                lowered.push(lower(entry, Ty::Shadows, reads)?);
            }
            let refs: Vec<&Expr> = lowered.iter().collect();
            Ok(compound(
                &refs,
                |codes| format!("[{}].concat()", codes.join(", ")),
                ty,
            ))
        }
        Value::Space(parts) if ty == Ty::Flex => flex(parts, reads),
        other => Err(Skip::Fault(format!(
            "{} read as a {ty:?} is a later phase's",
            describe(other)
        ))),
    }
}

/// An expression of `ty` that holds nothing.
fn nothing(ty: Ty) -> Expr {
    Expr {
        code: format!("Option::<{}>::None", ty.rust()),
        optional: true,
    }
}

/// A hook: the element's own, which the render resolved into `hook_<name>`,
/// or another family's, which nothing here sets, so its fallback stands.
fn hook(
    name: &str,
    fallback: Option<&Value>,
    of: Option<&str>,
    ty: Ty,
    reads: &mut Reads,
) -> Result<Expr, Skip> {
    if let Some(family) = of {
        reads.notes.push(format!(
            "`{family}`'s hook `{name}`, set from outside, reads its default"
        ));
        return fallback.map_or_else(|| Ok(nothing(ty)), |fallback| lower(fallback, ty, reads));
    }
    if let Some(known) = reads.hooks.get(name) {
        if *known != ty {
            return Err(Skip::Fault(format!(
                "the hook `{name}` is read as a {known:?} and as a {ty:?}"
            )));
        }
    }
    reads.hooks.insert(name.to_owned(), ty);
    read_with_fallback(&format!("hook_{}", field(name)), fallback, ty, reads)
}

/// A private value, which the render resolved into `own_<name>`.
fn own(name: &str, fallback: Option<&Value>, ty: Ty, reads: &mut Reads) -> Result<Expr, Skip> {
    match reads.owns.get(name) {
        Some(known) if *known == ty => {
            read_with_fallback(&format!("own_{}", field(name)), fallback, ty, reads)
        }
        Some(known) => Err(Skip::Fault(format!(
            "the private value `{name}` holds a {known:?}, read here as a {ty:?}"
        ))),
        /* A private value the rules never set: the fallback stands, as an
        invalid `var()` takes it. */
        None => fallback.map_or_else(|| Ok(nothing(ty)), |fallback| lower(fallback, ty, reads)),
    }
}

/// `percent` of `first` mixed with `second`, in `OKLab` or in sRGB.
fn mix(
    first: &Value,
    percent: f64,
    second: &Value,
    space: Option<&MixSpace>,
    ty: Ty,
    reads: &mut Reads,
) -> Result<Expr, Skip> {
    if ty != Ty::Color {
        return Err(Skip::Fault(format!("a mix read as a {ty:?}")));
    }
    let first = lower(first, Ty::Color, reads)?;
    let second = lower(second, Ty::Color, reads)?;
    let function = match space {
        Some(MixSpace::Srgb) => "mix_srgb",
        None => "mix",
    };
    let amount = float(percent / 100.0);
    Ok(compound(
        &[&first, &second],
        |codes| {
            format!(
                "crate::runtime::{function}({}, {amount}, {})",
                codes[0], codes[1]
            )
        },
        ty,
    ))
}

/// `variable`, an `Option`, or its fallback where it holds nothing.
fn read_with_fallback(
    variable: &str,
    fallback: Option<&Value>,
    ty: Ty,
    reads: &mut Reads,
) -> Result<Expr, Skip> {
    let Some(fallback) = fallback else {
        return Ok(Expr {
            code: format!("{variable}.clone()"),
            optional: true,
        });
    };
    let fallback = lower(fallback, ty, reads)?;
    if fallback.optional {
        Ok(Expr {
            code: format!("{variable}.clone().or_else(|| {})", fallback.code),
            optional: true,
        })
    } else {
        Ok(Expr::sure(format!(
            "{variable}.clone().unwrap_or_else(|| {})",
            fallback.code
        )))
    }
}

fn describe(value: &Value) -> &'static str {
    match value {
        Value::Calc { .. } => "arithmetic",
        Value::Derived { .. } => "a derived value",
        Value::Fit(_) => "a grid share",
        Value::Function { .. } => "a function",
        Value::Hook { .. } => "a hook",
        Value::List(_) => "a list",
        Value::Inherited { .. } => "a value the element around sets",
        Value::Keyword(_) => "a keyword",
        Value::Measured { .. } => "a measured length",
        Value::Mix { .. } => "a mix",
        Value::Number(_) => "a number",
        Value::Own { .. } => "a private value",
        Value::Quote { .. } => "a quotation mark",
        Value::Scheme { .. } => "a light and dark pair",
        Value::Space(_) => "a value of several parts",
        Value::Text(_) => "words",
        Value::Token(_) => "a token",
        Value::Web(_) => "the web's value",
    }
}

fn token(name: &str, ty: Ty, reads: &Reads) -> Result<Expr, Skip> {
    let kind = reads
        .tokens
        .kind(name)
        .ok_or_else(|| Skip::Fault(format!("the theme holds no `{name}`")))?;
    let field = field(name);
    match (Ty::of(kind), ty) {
        (Ty::Len, Ty::Len) => Ok(Expr::sure(format!("rt.px(theme.{field})"))),
        (Ty::Family | Ty::Shadows, wanted) if wanted == Ty::of(kind) => {
            Ok(Expr::sure(format!("theme.{field}.clone()")))
        }
        (held, wanted) if held == wanted => Ok(Expr::sure(format!("theme.{field}"))),
        (held, wanted) => Err(Skip::Fault(format!(
            "`{name}` is a {held:?} token, read here as a {wanted:?}"
        ))),
    }
}

fn number_as(number: f64, ty: Ty) -> Result<Expr, Skip> {
    match ty {
        Ty::Num => Ok(Expr::sure(format!("{}_f32", float(number)))),
        Ty::Len if number == 0.0 => Ok(Expr::sure("crate::runtime::L::Px(0.0)")),
        Ty::Shadows if number == 0.0 => Ok(Expr::sure("Vec::new()")),
        _ => Err(Skip::Fault(format!("`{number}` read as a {ty:?}"))),
    }
}

/// Words written in the source, read as `ty`.
fn text_as(text: &str, ty: Ty, reads: &mut Reads) -> Result<Expr, Skip> {
    let text = text.trim();
    match ty {
        Ty::Color => match text {
            "transparent" => Ok(Expr::sure("gpui::transparent_black()")),
            "currentColor" | "currentcolor" => Ok(Expr::sure(reads.current.clone())),
            hex if hex.starts_with('#') => {
                let rust = super::theme::color(hex)?;
                Ok(Expr::sure(format!(
                    "gpui::Hsla::from({})",
                    rust.trim_end_matches(".into()")
                )))
            }
            other => Err(Skip::Fault(format!(
                "`{other}` is a color the spike does not read"
            ))),
        },
        Ty::Len => length(text, reads).map(Expr::sure),
        Ty::Num => {
            if let Some(percent) = text.strip_suffix('%') {
                return percent
                    .parse::<f64>()
                    .map(|number| Expr::sure(format!("{}_f32", float(number / 100.0))))
                    .map_err(|_| Skip::Fault(format!("`{text}` is no number")));
            }
            text.parse::<f64>()
                .map(|number| Expr::sure(format!("{}_f32", float(number))))
                .map_err(|_| Skip::Fault(format!("`{text}` is no number")))
        }
        Ty::Shadows if text == "none" => Ok(Expr::sure("Vec::new()")),
        Ty::Flex => flex_words(text).map(Expr::sure).map_err(Skip::Fault),
        Ty::Word => Ok(Expr::sure(format!("{text:?}"))),
        _ => Err(Skip::Fault(format!("`{text}` read as a {ty:?}"))),
    }
}

/// A length written in the source, as the code of a `L`.
fn length(text: &str, reads: &Reads) -> Result<String, Skip> {
    let number = |digits: &str| -> Result<f64, Skip> {
        digits
            .parse::<f64>()
            .map_err(|_| Skip::Fault(format!("`{text}` is no length")))
    };
    if text == "auto" {
        return Ok("crate::runtime::L::Auto".to_owned());
    }
    if text == "0" || text == "none" {
        return Ok("crate::runtime::L::Px(0.0)".to_owned());
    }
    if let Some(digits) = text.strip_suffix('%') {
        return Ok(format!(
            "crate::runtime::L::Frac({}_f32)",
            float(number(digits)? / 100.0)
        ));
    }
    if let Some(digits) = text.strip_suffix("px") {
        return Ok(format!(
            "crate::runtime::L::Px({}_f32)",
            float(number(digits)?)
        ));
    }
    if let Some(digits) = text.strip_suffix("rem") {
        return Ok(format!(
            "crate::runtime::L::Px({}_f32 * rt.rem)",
            float(number(digits)?)
        ));
    }
    if let Some(digits) = text.strip_suffix("em") {
        return Ok(format!("(({}) * {}_f32)", reads.em, float(number(digits)?)));
    }
    Err(Skip::Fault(format!(
        "`{text}` is a length the spike does not read"
    )))
}

fn calc(op: Op, operands: &[Value], ty: Ty, reads: &mut Reads) -> Result<Expr, Skip> {
    let [left, right] = operands else {
        return Err(Skip::Fault(
            "arithmetic on other than two operands".to_owned(),
        ));
    };
    let (left_ty, right_ty, symbol) = match (op, ty) {
        (Op::Add, _) => (ty, ty, "+"),
        (Op::Subtract, _) => (ty, ty, "-"),
        (Op::Multiply, Ty::Len) => (Ty::Len, Ty::Num, "*"),
        (Op::Divide, Ty::Len) => (Ty::Len, Ty::Num, "/"),
        (Op::Multiply, Ty::Num | Ty::Time) => (ty, Ty::Num, "*"),
        (Op::Divide, Ty::Num | Ty::Time) => (ty, Ty::Num, "/"),
        _ => return Err(Skip::Fault(format!("arithmetic read as a {ty:?}"))),
    };
    let left = lower(left, left_ty, reads)?;
    let right = lower(right, right_ty, reads)?;
    Ok(compound(
        &[&left, &right],
        |codes| match (ty, symbol) {
            (Ty::Time, "*") => format!("{}.mul_f32({})", codes[0], codes[1]),
            (Ty::Time, "/") => format!("{}.div_f32({})", codes[0], codes[1]),
            _ => format!("{} {symbol} {}", codes[0], codes[1]),
        },
        ty,
    ))
}

fn function(name: &str, arguments: &[Value], ty: Ty, reads: &mut Reads) -> Result<Expr, Skip> {
    match (name, arguments, ty) {
        ("round", [value, step], Ty::Len) => {
            let value = lower(value, Ty::Len, reads)?;
            let step = lower(step, Ty::Len, reads)?;
            Ok(compound(
                &[&value, &step],
                |codes| format!("{}.round({})", codes[0], codes[1]),
                ty,
            ))
        }
        ("max", [first, second], Ty::Len) => {
            let first = lower(first, Ty::Len, reads)?;
            let second = lower(second, Ty::Len, reads)?;
            Ok(compound(
                &[&first, &second],
                |codes| format!("{}.max({})", codes[0], codes[1]),
                ty,
            ))
        }
        /* `oklch(from <color> calc(l - 0.03) c h)`: the lightness stepped. */
        ("oklch", [Value::Space(parts)], Ty::Color) => match parts.as_slice() {
            [Value::Text(from), color, Value::Text(lightness), Value::Text(c), Value::Text(h)]
                if from == "from" && c == "c" && h == "h" =>
            {
                let step = lightness
                    .strip_prefix("calc(l")
                    .and_then(|rest| rest.strip_suffix(')'))
                    .map(|rest| rest.replace(' ', ""))
                    .and_then(|rest| rest.parse::<f64>().ok())
                    .ok_or_else(|| {
                        Skip::Fault(format!(
                            "`{lightness}` is a lightness the spike does not read"
                        ))
                    })?;
                let color = lower(color, Ty::Color, reads)?;
                let step = float(step);
                Ok(compound(
                    &[&color],
                    |codes| format!("crate::runtime::lighten({}, {step})", codes[0]),
                    ty,
                ))
            }
            _ => Err(Skip::Fault(
                "a relative `oklch()` the spike does not read".to_owned(),
            )),
        },
        _ => Err(Skip::Fault(format!(
            "`{name}()` read as a {ty:?} is a later phase's"
        ))),
    }
}

/// One `box-shadow` entry: `inset`, two to four lengths, and a color.
fn shadow(parts: &[Value], reads: &mut Reads) -> Result<Expr, Skip> {
    let (inset, rest) = match parts.first() {
        Some(Value::Text(word)) if word == "inset" => (true, &parts[1..]),
        _ => (false, parts),
    };
    let Some((color, lengths)) = rest.split_last() else {
        return Err(Skip::Fault("a shadow with no parts".to_owned()));
    };
    if !(2..=4).contains(&lengths.len()) {
        return Err(Skip::Fault(
            "a shadow without two to four lengths".to_owned(),
        ));
    }
    let mut lowered = Vec::new();
    for one in lengths {
        lowered.push(lower(one, Ty::Len, reads)?);
    }
    while lowered.len() < 4 {
        lowered.push(Expr::sure("crate::runtime::L::Px(0.0)"));
    }
    lowered.push(lower(color, Ty::Color, reads)?);
    let refs: Vec<&Expr> = lowered.iter().collect();
    Ok(compound(
        &refs,
        |codes| {
            format!(
                "vec![crate::runtime::shadow({inset}, {}, {}, {}, {}, {})]",
                codes[0], codes[1], codes[2], codes[3], codes[4]
            )
        },
        Ty::Shadows,
    ))
}

/// `flex` written as words: `none`, `auto`, or grow, shrink, and basis.
fn flex_words(text: &str) -> Result<String, String> {
    let parts: Vec<&str> = text.split_whitespace().collect();
    let basis = |word: &str| -> Result<String, String> {
        match word {
            "auto" => Ok("crate::runtime::L::Auto".to_owned()),
            "0" | "0%" | "0px" => Ok("crate::runtime::L::Px(0.0)".to_owned()),
            other => Err(format!("a flex basis of `{other}`")),
        }
    };
    let number = |word: &str| -> Result<String, String> {
        word.parse::<f64>()
            .map(|one| format!("{}_f32", float(one)))
            .map_err(|_| format!("`{word}` in a `flex`"))
    };
    match parts.as_slice() {
        ["none"] => Ok("(0.0_f32, 0.0_f32, crate::runtime::L::Auto)".to_owned()),
        ["auto"] => Ok("(1.0_f32, 1.0_f32, crate::runtime::L::Auto)".to_owned()),
        [grow] => Ok(format!(
            "({}, 1.0_f32, crate::runtime::L::Px(0.0))",
            number(grow)?
        )),
        [grow, shrink, basis_word] => Ok(format!(
            "({}, {}, {})",
            number(grow)?,
            number(shrink)?,
            basis(basis_word)?
        )),
        _ => Err(format!("`flex: {text}`")),
    }
}

/// `flex` written as parts: grow, shrink, and a basis that may be a token.
fn flex(parts: &[Value], reads: &mut Reads) -> Result<Expr, Skip> {
    let [grow, shrink, basis] = parts else {
        return Err(Skip::Fault("a `flex` of other than three parts".to_owned()));
    };
    let grow = lower(grow, Ty::Num, reads)?;
    let shrink = lower(shrink, Ty::Num, reads)?;
    let basis = lower(basis, Ty::Len, reads)?;
    Ok(compound(
        &[&grow, &shrink, &basis],
        |codes| format!("({}, {}, {})", codes[0], codes[1], codes[2]),
        Ty::Flex,
    ))
}

/// What a property becomes.
pub enum Property {
    /// Longhands, each with its value.
    Longhands(Vec<(&'static str, Value)>),
    /// Not drawn by GPUI, with why: a note, not a fault.
    Dropped(&'static str),
    /// Not the spike's to write, with why.
    Unknown,
}

/// Each property that is one longhand, by its name on the web, logical
/// sides read as physical ones for left to right.
const DIRECT: &[(&str, &str)] = &[
    ("display", "display"),
    ("flex-direction", "flex-direction"),
    ("flex-wrap", "flex-wrap"),
    ("align-items", "align-items"),
    ("align-self", "align-self"),
    ("justify-content", "justify-content"),
    ("align-content", "align-content"),
    ("position", "position"),
    ("overflow", "overflow"),
    ("overflow-x", "overflow-x"),
    ("overflow-y", "overflow-y"),
    ("visibility", "visibility"),
    ("white-space", "white-space"),
    ("text-overflow", "text-overflow"),
    ("text-align", "text-align"),
    ("background-color", "background-color"),
    ("color", "color"),
    ("opacity", "opacity"),
    ("font-size", "font-size"),
    ("font-weight", "font-weight"),
    ("font-family", "font-family"),
    ("line-height", "line-height"),
    ("box-shadow", "box-shadow"),
    ("gap", "gap"),
    ("column-gap", "column-gap"),
    ("row-gap", "row-gap"),
    ("outline-offset", "outline-offset"),
    ("transition", "transition"),
    ("flex", "flex"),
    ("flex-grow", "flex-grow"),
    ("flex-shrink", "flex-shrink"),
    ("flex-basis", "flex-basis"),
    ("grid-template-columns", "grid-template-columns"),
    /* A grid of one column is drawn as a flex column, whose cross axis is
    the one `justify-self` moves a cell along. */
    ("justify-self", "align-self"),
    ("inline-size", "width"),
    ("width", "width"),
    ("block-size", "height"),
    ("height", "height"),
    ("min-inline-size", "min-width"),
    ("min-width", "min-width"),
    ("min-block-size", "min-height"),
    ("min-height", "min-height"),
    ("max-inline-size", "max-width"),
    ("max-width", "max-width"),
    ("max-block-size", "max-height"),
    ("max-height", "max-height"),
    ("padding-inline-start", "padding-left"),
    ("padding-left", "padding-left"),
    ("padding-inline-end", "padding-right"),
    ("padding-right", "padding-right"),
    ("padding-block-start", "padding-top"),
    ("padding-top", "padding-top"),
    ("padding-block-end", "padding-bottom"),
    ("padding-bottom", "padding-bottom"),
    ("margin-inline-start", "margin-left"),
    ("margin-left", "margin-left"),
    ("margin-inline-end", "margin-right"),
    ("margin-right", "margin-right"),
    ("margin-block-start", "margin-top"),
    ("margin-top", "margin-top"),
    ("margin-block-end", "margin-bottom"),
    ("margin-bottom", "margin-bottom"),
    ("inset-inline-start", "left"),
    ("left", "left"),
    ("inset-inline-end", "right"),
    ("right", "right"),
    ("inset-block-start", "top"),
    ("top", "top"),
    ("inset-block-end", "bottom"),
    ("bottom", "bottom"),
    ("border-start-start-radius", "radius-top-left"),
    ("border-top-left-radius", "radius-top-left"),
    ("border-start-end-radius", "radius-top-right"),
    ("border-top-right-radius", "radius-top-right"),
    ("border-end-end-radius", "radius-bottom-right"),
    ("border-bottom-right-radius", "radius-bottom-right"),
    ("border-end-start-radius", "radius-bottom-left"),
    ("border-bottom-left-radius", "radius-bottom-left"),
    ("border-block-start-color", "border-top-color"),
    ("border-top-color", "border-top-color"),
];

/// Each shorthand of four sides, with its longhands top, right, bottom, left.
const SIDES: &[(&str, [&str; 4])] = &[
    (
        "padding",
        [
            "padding-top",
            "padding-right",
            "padding-bottom",
            "padding-left",
        ],
    ),
    (
        "margin",
        ["margin-top", "margin-right", "margin-bottom", "margin-left"],
    ),
    ("inset", ["top", "right", "bottom", "left"]),
    (
        "border-color",
        [
            "border-top-color",
            "border-right-color",
            "border-bottom-color",
            "border-left-color",
        ],
    ),
    (
        "border-width",
        [
            "border-top-width",
            "border-right-width",
            "border-bottom-width",
            "border-left-width",
        ],
    ),
];

/// Each shorthand of two sides, with its longhands, start then end.
const PAIRS: &[(&str, [&str; 2])] = &[
    ("padding-inline", ["padding-left", "padding-right"]),
    ("padding-block", ["padding-top", "padding-bottom"]),
    ("margin-inline", ["margin-left", "margin-right"]),
    ("margin-block", ["margin-top", "margin-bottom"]),
    ("inset-inline", ["left", "right"]),
    ("inset-block", ["top", "bottom"]),
];

/// Each property GPUI does not draw, with why.
const DROPPED: &[(&[&str], &str)] = &[
    (
        &["animation", "animation-duration"],
        "keyframes are a later phase's: the runtime plays none yet",
    ),
    (
        &["translate", "rotate", "scale", "transform"],
        "GPUI transforms no `div`, so a translate, a scale, or a rotate waits",
    ),
    (&["backdrop-filter"], "GPUI blurs nothing behind a `div`"),
    (
        &["letter-spacing"],
        "GPUI's text style has no letter spacing",
    ),
    (
        &["font-feature-settings", "font-variant-ligatures"],
        "font features are a later phase's",
    ),
    (
        &["z-index"],
        "GPUI stacks children in order, and a layer by its deferred priority",
    ),
    (
        &[
            "transition-property",
            "transition-duration",
            "transition-timing-function",
            "transition-delay",
        ],
        "a transition written in longhands is not eased",
    ),
    (
        &[
            "vertical-align",
            "overflow-wrap",
            "pointer-events",
            "object-fit",
            "order",
            "box-sizing",
            "text-decoration",
            "font",
            "all",
            "cursor",
            "user-select",
            "-webkit-user-select",
            "touch-action",
            "scrollbar-width",
            "scrollbar-gutter",
            "-webkit-tap-highlight-color",
        ],
        "it has no meaning in a GPUI layout, or GPUI already does it",
    ),
];

/// The parts of `value`, one where it is not written with spaces.
fn parts(value: &Value) -> Vec<Value> {
    match value {
        Value::Space(parts) => parts.clone(),
        other => vec![other.clone()],
    }
}

/// A shorthand of four sides as its longhands.
fn sides(names: [&'static str; 4], value: &Value) -> Property {
    let parts = parts(value);
    let [top, right, bottom, left] = match parts.as_slice() {
        [all] => [all, all, all, all],
        [block, inline] => [block, inline, block, inline],
        [top, inline, bottom] => [top, inline, bottom, inline],
        [top, right, bottom, left] => [top, right, bottom, left],
        _ => return Property::Unknown,
    };
    Property::Longhands(
        names
            .into_iter()
            .zip([top, right, bottom, left])
            .map(|(name, value)| (name, value.clone()))
            .collect(),
    )
}

/// A shorthand of two sides as its longhands.
fn pair(names: [&'static str; 2], value: &Value) -> Property {
    match parts(value).as_slice() {
        [both] => Property::Longhands(names.into_iter().map(|name| (name, both.clone())).collect()),
        [start, end] => {
            Property::Longhands(vec![(names[0], start.clone()), (names[1], end.clone())])
        }
        _ => Property::Unknown,
    }
}

/// The longhand a declaration of `property` expands to, in physical sides
/// for left to right.
pub fn expand(property: &str, value: &Value) -> Property {
    if let Some((_, longhand)) = DIRECT.iter().find(|(name, _)| *name == property) {
        return Property::Longhands(vec![(longhand, value.clone())]);
    }
    if let Some((_, names)) = SIDES.iter().find(|(name, _)| *name == property) {
        return sides(*names, value);
    }
    if let Some((_, names)) = PAIRS.iter().find(|(name, _)| *name == property) {
        return pair(*names, value);
    }
    if let Some((_, why)) = DROPPED.iter().find(|(names, _)| names.contains(&property)) {
        return Property::Dropped(why);
    }
    match property {
        "border-block-start" | "border-top" => side_border("top", value),
        "border-block-end" | "border-bottom" => side_border("bottom", value),
        "border-inline-start" | "border-left" => side_border("left", value),
        "border-inline-end" | "border-right" => side_border("right", value),
        "border" => border(value),
        "border-radius" => Property::Longhands(
            [
                "radius-top-left",
                "radius-top-right",
                "radius-bottom-right",
                "radius-bottom-left",
            ]
            .into_iter()
            .map(|name| (name, value.clone()))
            .collect(),
        ),
        "border-style" => match value {
            Value::Text(none) if none == "none" => {
                expand("border-width", value).with_value(&Value::Number(0.0))
            }
            _ => Property::Dropped("GPUI draws a solid border alone"),
        },
        "background" => match value {
            Value::Text(none) if none == "none" => Property::Longhands(vec![(
                "background-color",
                Value::Text("transparent".to_owned()),
            )]),
            _ => Property::Unknown,
        },
        "outline" => match value {
            Value::Space(parts) => match parts.as_slice() {
                [width, Value::Text(style), color] if style == "solid" => {
                    Property::Longhands(vec![
                        ("outline-width", width.clone()),
                        ("outline-color", color.clone()),
                    ])
                }
                _ => Property::Unknown,
            },
            Value::Text(none) if none == "none" => {
                Property::Longhands(vec![("outline-width", Value::Number(0.0))])
            }
            _ => Property::Unknown,
        },
        _ => Property::Unknown,
    }
}

impl Property {
    fn with_value(self, value: &Value) -> Self {
        match self {
            Self::Longhands(names) => Self::Longhands(
                names
                    .into_iter()
                    .map(|(name, _)| (name, value.clone()))
                    .collect(),
            ),
            other => other,
        }
    }
}

/// One side's `border`: its width and its color, or `none` or `0`.
fn side_border(side: &'static str, value: &Value) -> Property {
    let (width, color): (&'static str, &'static str) = match side {
        "top" => ("border-top-width", "border-top-color"),
        "bottom" => ("border-bottom-width", "border-bottom-color"),
        "left" => ("border-left-width", "border-left-color"),
        _ => ("border-right-width", "border-right-color"),
    };
    match value {
        Value::Number(number) if *number == 0.0 => {
            Property::Longhands(vec![(width, Value::Number(0.0))])
        }
        Value::Text(none) if none == "none" || none == "0" => {
            Property::Longhands(vec![(width, Value::Number(0.0))])
        }
        Value::Space(parts) => match parts.as_slice() {
            [one, Value::Text(style), paint] if style != "none" => {
                Property::Longhands(vec![(width, one.clone()), (color, paint.clone())])
            }
            [_, Value::Text(_), _] => Property::Longhands(vec![(width, Value::Number(0.0))]),
            _ => Property::Unknown,
        },
        _ => Property::Unknown,
    }
}

/// `border: <width> <style> <color>`, or `none` or `0`.
fn border(value: &Value) -> Property {
    const WIDTHS: [&str; 4] = [
        "border-top-width",
        "border-right-width",
        "border-bottom-width",
        "border-left-width",
    ];
    const COLORS: [&str; 4] = [
        "border-top-color",
        "border-right-color",
        "border-bottom-color",
        "border-left-color",
    ];
    let zero = || {
        Property::Longhands(
            WIDTHS
                .into_iter()
                .map(|name| (name, Value::Number(0.0)))
                .collect(),
        )
    };
    match value {
        Value::Number(number) if *number == 0.0 => zero(),
        Value::Text(none) if none == "none" || none == "0" => zero(),
        Value::Space(parts) => match parts.as_slice() {
            [width, Value::Text(style), color] => {
                if style == "none" {
                    return zero();
                }
                let mut longhands: Vec<(&'static str, Value)> = WIDTHS
                    .into_iter()
                    .map(|name| (name, width.clone()))
                    .collect();
                longhands.extend(COLORS.into_iter().map(|name| (name, color.clone())));
                Property::Longhands(longhands)
            }
            _ => Property::Unknown,
        },
        _ => Property::Unknown,
    }
}

/// The keywords a keyword longhand takes, each with the GPUI calls that draw
/// it.
fn words(longhand: &str) -> Option<&'static [(&'static str, &'static str)]> {
    Some(match longhand {
        "display" => &[
            ("flex", ".flex()"),
            ("inline-flex", ".flex()"),
            ("block", ".block()"),
            ("inline-block", ".block()"),
            ("none", ".hidden()"),
            /* A grid of one column is a column of rows, which flex draws. */
            ("grid", ".flex().flex_col()"),
        ],
        "flex-direction" => &[
            ("row", ".flex_row()"),
            ("column", ".flex_col()"),
            ("row-reverse", ".flex_row_reverse()"),
            ("column-reverse", ".flex_col_reverse()"),
        ],
        "flex-wrap" => &[("wrap", ".flex_wrap()"), ("nowrap", ".flex_nowrap()")],
        "align-items" => &[
            ("center", ".items_center()"),
            ("start", ".items_start()"),
            ("flex-start", ".items_start()"),
            ("end", ".items_end()"),
            ("flex-end", ".items_end()"),
            ("baseline", ".items_baseline()"),
            ("stretch", ".items_stretch()"),
        ],
        "align-self" => &[
            ("center", ".self_center()"),
            ("start", ".self_start()"),
            ("flex-start", ".self_flex_start()"),
            ("end", ".self_end()"),
            ("auto", ""),
            ("flex-end", ".self_flex_end()"),
            ("baseline", ".self_baseline()"),
            ("stretch", ".self_stretch()"),
        ],
        "justify-content" => &[
            ("center", ".justify_center()"),
            ("start", ".justify_start()"),
            ("flex-start", ".justify_start()"),
            ("end", ".justify_end()"),
            ("flex-end", ".justify_end()"),
            ("space-between", ".justify_between()"),
            ("space-around", ".justify_around()"),
            ("space-evenly", ".justify_evenly()"),
        ],
        "align-content" => &[
            ("start", ".content_start()"),
            ("center", ".content_center()"),
            ("end", ".content_end()"),
            ("space-between", ".content_between()"),
            ("stretch", ".content_stretch()"),
        ],
        "position" => &[
            ("relative", ".relative()"),
            ("absolute", ".absolute()"),
            /* Static ignores the insets, which a flex layout keeps. */
            (
                "static",
                ".relative().top(gpui::Length::Auto).right(gpui::Length::Auto).bottom(gpui::Length::Auto).left(gpui::Length::Auto)",
            ),
        ],
        "overflow" => &[("hidden", ".overflow_hidden()"), ("clip", ".overflow_hidden()")],
        "visibility" => &[("hidden", ".invisible()"), ("visible", ".visible()")],
        "white-space" => &[
            ("nowrap", ".whitespace_nowrap()"),
            ("normal", ".whitespace_normal()"),
        ],
        "text-overflow" => &[("ellipsis", ".text_ellipsis()")],
        "text-align" => &[
            ("left", ".text_left()"),
            ("start", ".text_left()"),
            ("center", ".text_center()"),
            ("right", ".text_right()"),
            ("end", ".text_right()"),
        ],
        "overflow-x" => &[
            ("hidden", ".overflow_x_hidden()"),
            ("clip", ".overflow_x_hidden()"),
            ("auto", ".overflow_x_scroll()"),
            ("scroll", ".overflow_x_scroll()"),
        ],
        "overflow-y" => &[
            ("hidden", ".overflow_y_hidden()"),
            ("clip", ".overflow_y_hidden()"),
            ("auto", ".overflow_y_scroll()"),
            ("scroll", ".overflow_y_scroll()"),
        ],
        "grid-template-columns" => &[("minmax(0, 1fr)", "")],
        _ => return None,
    })
}

/// A longhand's type, and the call that sets it on `el` from `v`.
pub fn setter(longhand: &str) -> Option<(Ty, String)> {
    if let Some(arms) = words(longhand) {
        let mut out = "match v { ".to_owned();
        for (word, call) in arms {
            let _ = write!(out, "{word:?} => el{call}, ");
        }
        out.push_str("_ => el }");
        return Some((Ty::Word, out));
    }
    let call = |ty: Ty, call: &str| Some((ty, call.to_owned()));
    match longhand {
        "background-color" => call(Ty::Color, "el.bg(v)"),
        "flex-grow" => call(Ty::Num, "crate::runtime::grow(el, v)"),
        "flex-shrink" => call(Ty::Num, "crate::runtime::shrink(el, v)"),
        "flex-basis" => call(Ty::Len, "el.flex_basis(v.len())"),
        "column-gap" => call(Ty::Len, "el.gap_x(v.def())"),
        "row-gap" => call(Ty::Len, "el.gap_y(v.def())"),
        "color" => call(Ty::Color, "el.text_color(v)"),
        /* GPUI holds one border color: the top's stands for every side. */
        "border-top-color" => call(Ty::Color, "el.border_color(v)"),
        /* Read by the top's color, the ring, or nothing: set by no call. */
        "border-right-color" | "border-bottom-color" | "border-left-color" | "outline-color" => {
            call(Ty::Color, "el")
        }
        "border-top-width" => call(Ty::Len, "el.border_t(v.abs())"),
        "border-right-width" => call(Ty::Len, "el.border_r(v.abs())"),
        "border-bottom-width" => call(Ty::Len, "el.border_b(v.abs())"),
        "border-left-width" => call(Ty::Len, "el.border_l(v.abs())"),
        "radius-top-left" => call(Ty::Len, "el.rounded_tl(v.abs())"),
        "radius-top-right" => call(Ty::Len, "el.rounded_tr(v.abs())"),
        "radius-bottom-right" => call(Ty::Len, "el.rounded_br(v.abs())"),
        "radius-bottom-left" => call(Ty::Len, "el.rounded_bl(v.abs())"),
        "width" => call(Ty::Len, "el.w(v.len())"),
        "height" => call(Ty::Len, "el.h(v.len())"),
        "min-width" => call(Ty::Len, "el.min_w(v.len())"),
        "min-height" => call(Ty::Len, "el.min_h(v.len())"),
        "max-width" => call(Ty::Len, "el.max_w(v.len())"),
        "max-height" => call(Ty::Len, "el.max_h(v.len())"),
        "padding-top" => call(Ty::Len, "el.pt(v.def())"),
        "padding-right" => call(Ty::Len, "el.pr(v.def())"),
        "padding-bottom" => call(Ty::Len, "el.pb(v.def())"),
        "padding-left" => call(Ty::Len, "el.pl(v.def())"),
        "margin-top" => call(Ty::Len, "el.mt(v.len())"),
        "margin-right" => call(Ty::Len, "el.mr(v.len())"),
        "margin-bottom" => call(Ty::Len, "el.mb(v.len())"),
        "margin-left" => call(Ty::Len, "el.ml(v.len())"),
        "top" => call(Ty::Len, "el.top(v.len())"),
        "right" => call(Ty::Len, "el.right(v.len())"),
        "bottom" => call(Ty::Len, "el.bottom(v.len())"),
        "left" => call(Ty::Len, "el.left(v.len())"),
        "gap" => call(Ty::Len, "el.gap(v.def())"),
        "opacity" => call(Ty::Num, "el.opacity(v)"),
        "font-size" => call(Ty::Len, "el.text_size(v.pixels())"),
        "font-weight" => call(Ty::Num, "el.font_weight(gpui::FontWeight(v))"),
        "font-family" => call(Ty::Family, "el.font_family(v)"),
        /* A multiple of the font size; a length is read the same way, as
        pixels over the font size, by the render. */
        "line-height" => call(Ty::Num, "el.line_height(gpui::relative(v))"),
        "box-shadow" => call(Ty::Shadows, "el.shadow(v)"),
        "flex" => call(Ty::Flex, "crate::runtime::flex(el, v)"),
        "outline-width" | "outline-offset" => call(Ty::Len, "el"),
        _ => None,
    }
}

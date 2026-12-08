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

mod property;
mod setter;
mod values;

use std::collections::BTreeMap;

pub use property::{expand, Property};
pub use setter::setter;
use values::{calc, describe, flex, function, number_as, shadow, text_as, token};

use super::field;
use super::theme::{float, Kind, Tokens};
use crate::family::ir::{Keyword, MixSpace, Value};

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

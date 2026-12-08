//! Values read as a type: tokens, numbers, words, lengths, arithmetic,
//! functions, shadows, and `flex`.

use super::{compound, lower, Expr, Reads, Skip, Ty};
use crate::family::gpui::field;
use crate::family::gpui::theme::float;
use crate::family::ir::{Op, Value};

pub(super) fn describe(value: &Value) -> &'static str {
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

pub(super) fn token(name: &str, ty: Ty, reads: &Reads) -> Result<Expr, Skip> {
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

pub(super) fn number_as(number: f64, ty: Ty) -> Result<Expr, Skip> {
    match ty {
        Ty::Num => Ok(Expr::sure(format!("{}_f32", float(number)))),
        Ty::Len if number == 0.0 => Ok(Expr::sure("crate::runtime::L::Px(0.0)")),
        Ty::Shadows if number == 0.0 => Ok(Expr::sure("Vec::new()")),
        _ => Err(Skip::Fault(format!("`{number}` read as a {ty:?}"))),
    }
}

/// Words written in the source, read as `ty`.
pub(super) fn text_as(text: &str, ty: Ty, reads: &mut Reads) -> Result<Expr, Skip> {
    let text = text.trim();
    match ty {
        Ty::Color => match text {
            "transparent" => Ok(Expr::sure("gpui::transparent_black()")),
            "currentColor" | "currentcolor" => Ok(Expr::sure(reads.current.clone())),
            hex if hex.starts_with('#') => {
                let rust = crate::family::gpui::theme::color(hex)?;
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
pub(super) fn length(text: &str, reads: &Reads) -> Result<String, Skip> {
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

pub(super) fn calc(op: Op, operands: &[Value], ty: Ty, reads: &mut Reads) -> Result<Expr, Skip> {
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

pub(super) fn function(
    name: &str,
    arguments: &[Value],
    ty: Ty,
    reads: &mut Reads,
) -> Result<Expr, Skip> {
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
pub(super) fn shadow(parts: &[Value], reads: &mut Reads) -> Result<Expr, Skip> {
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
pub(super) fn flex_words(text: &str) -> Result<String, String> {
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
pub(super) fn flex(parts: &[Value], reads: &mut Reads) -> Result<Expr, Skip> {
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

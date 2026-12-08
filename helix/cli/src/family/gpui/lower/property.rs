//! A property as the longhands GPUI draws, with logical sides read as
//! physical ones for left to right, or dropped with why.

use crate::family::ir::Value;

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

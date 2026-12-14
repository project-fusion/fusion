//! Builder calls read into typed expressions, in the shape a reader asks for.
//!
//! **Each builder is read by its name and nothing else.** A call the shape does
//! not take, such as `ms()` where a length belongs or `rem2()` anywhere, is
//! refused with a sentence quoting it, so a value that type-checks in
//! `tokens.ts` and a value this reads are the same set.

use super::super::builder::print::DENSITY;
use super::super::builder::Built;
use super::super::expr::{
    Channel, Color, Easing, Expr, Families, Family, Filter, Filters, Func, Layer, Math, Mix, Oklch,
    Op, Quantity, Shadow, Shape, Shaped, Space, Spring, Time, Unit, Var, Weight,
};
use super::{component, is_hex, Reader};

/// A builder value's arguments, where it is a call to `name`.
fn arguments<'b>(built: &'b Built, name: &str) -> Option<&'b [Built]> {
    match built {
        Built::Call(called, arguments) if called == name => Some(arguments),
        _ => None,
    }
}

fn number(built: &Built) -> Result<f64, String> {
    match built {
        Built::Number(value) => Ok(*value),
        other => Err(format!("`{other}` is not a number")),
    }
}

fn numbers(values: &[Built]) -> Result<Vec<f64>, String> {
    values.iter().map(number).collect()
}

fn unit(name: &str) -> Option<Unit> {
    match name {
        "em" => Some(Unit::Em),
        "px" => Some(Unit::Px),
        "rem" => Some(Unit::Rem),
        "vmax" => Some(Unit::Vmax),
        _ => None,
    }
}

fn op(name: &str) -> Option<Op> {
    match name {
        "divide" => Some(Op::Divide),
        "minus" => Some(Op::Subtract),
        "plus" => Some(Op::Add),
        "times" => Some(Op::Multiply),
        _ => None,
    }
}

/// `rem(2.5)` and its kind, as a number and a unit.
fn length(built: &Built) -> Option<Result<(f64, Unit), String>> {
    let Built::Call(name, arguments) = built else {
        return None;
    };
    let unit = unit(name)?;
    Some(match arguments.as_slice() {
        [Built::Number(value)] => Ok((*value, unit)),
        _ => Err(format!("`{built}` does not hold one number")),
    })
}

impl Reader<'_> {
    /// Reads the builder value `built` as `shape`. A refused value leaves no
    /// references behind.
    ///
    /// # Errors
    ///
    /// A sentence saying what in `built` the shape does not admit.
    pub fn read_built(&mut self, built: &Built, shape: Shape) -> Result<Expr, String> {
        let mark = self.references.len();
        let read = match shape {
            Shape::Channels => Err(format!(
                "`{built}` is a token, and a token is not a list of components"
            )),
            Shape::Color => self.built_color(built).map(Expr::Color),
            Shape::Easing => self.built_easing(built).map(Expr::Easing),
            Shape::Families => self.built_families(built).map(Expr::Families),
            Shape::Filters => self.built_filters(built).map(Expr::Filters),
            Shape::Quantity => self.built_quantity(built).map(Expr::Quantity),
            Shape::Shadow => self.built_shadow(built).map(Expr::Shadow),
            Shape::Time => self.built_time(built).map(Expr::Time),
        };
        if read.is_err() {
            self.references.truncate(mark);
        }
        read
    }

    /// `ref('name')`, `primitive('name')` or `density`, each with a fallback
    /// read by `fallback` where one is given, or none where `built` is not a
    /// reference.
    fn named<T: Shaped>(
        &mut self,
        built: &Built,
        fallback: impl FnOnce(&mut Self, &Built) -> Result<T, String>,
    ) -> Option<Result<Var<T>, String>> {
        let (prefix, arguments) = match built {
            Built::Name(name) if name == "density" => {
                return Some(self.reference(DENSITY.to_owned(), None));
            }
            Built::Call(name, arguments) if name == "ref" => ("--helix-", arguments),
            Built::Call(name, arguments) if name == "primitive" => ("--_helix-", arguments),
            _ => return None,
        };
        Some(match arguments.as_slice() {
            [Built::Text(name)] => self.reference(format!("{prefix}{name}"), None),
            [Built::Text(name), other] => match fallback(self, other) {
                Ok(read) => self.reference(format!("{prefix}{name}"), Some(read)),
                Err(why) => Err(why),
            },
            _ => Err(format!(
                "`{built}` does not name a property and at most one fallback"
            )),
        })
    }

    pub(super) fn built_color(&mut self, built: &Built) -> Result<Color, String> {
        if let Some(var) = self.named(built, Self::built_color) {
            return var.map(Color::Var);
        }
        let not = || format!("`{built}` is not a color");
        let Built::Call(name, arguments) = built else {
            return match built {
                Built::Name(name) if name == "transparent" => Ok(Color::Transparent),
                _ => Err(not()),
            };
        };
        match (name.as_str(), arguments.as_slice()) {
            ("hex", [Built::Text(digits)]) if is_hex(digits) => Ok(Color::Hex(digits.clone())),
            ("lightDark", [light, dark]) => Ok(Color::LightDark(
                Box::new(self.built_color(light)?),
                Box::new(self.built_color(dark)?),
            )),
            ("alpha", [first, Built::Number(percent)]) => self.built_mix(
                first,
                &Built::Name("transparent".to_owned()),
                Weight::First(*percent),
            ),
            ("alpha", [first, Built::Number(percent), by]) => {
                let by = Box::new(self.built_quantity(by)?);
                self.built_mix(
                    first,
                    &Built::Name("transparent".to_owned()),
                    Weight::Scaled(*percent, by),
                )
            }
            /* `alpha(color, ref('material-clear-dim'))`: the share is a
            reference to a percentage. */
            ("alpha", [first, by]) => {
                let by = Box::new(self.built_quantity(by)?);
                self.built_mix(
                    first,
                    &Built::Name("transparent".to_owned()),
                    Weight::By(by),
                )
            }
            ("mix", [first, Built::Number(percent), second, Built::Text(space)])
                if space == "srgb" =>
            {
                let mixed = self.built_mix(first, second, Weight::First(*percent))?;
                Ok(match mixed {
                    Color::Mix(mut mix) => {
                        mix.space = Space::Srgb;
                        Color::Mix(mix)
                    }
                    other => other,
                })
            }
            ("mix", [first, Built::Number(percent), second]) => {
                self.built_mix(first, second, Weight::First(*percent))
            }
            ("mix", [first, second, Built::Number(percent)]) => {
                self.built_mix(first, second, Weight::Second(*percent))
            }
            ("mix", [first, second]) => self.built_mix(first, second, Weight::Even),
            ("relative", [origin, channels @ ..]) if channels.len() == 3 => {
                let origin = Some(self.built_color(origin)?);
                self.built_oklch(origin, channels)
            }
            ("oklch", channels) if channels.len() == 3 => self.built_oklch(None, channels),
            _ => Err(not()),
        }
    }

    fn built_mix(
        &mut self,
        first: &Built,
        second: &Built,
        weight: Weight,
    ) -> Result<Color, String> {
        Ok(Color::Mix(Box::new(Mix {
            first: self.built_color(first)?,
            second: self.built_color(second)?,
            space: Space::Oklab,
            weight,
        })))
    }

    fn built_oklch(&mut self, origin: Option<Color>, channels: &[Built]) -> Result<Color, String> {
        let relative = origin.is_some();
        let channels = channels
            .iter()
            .map(|one| self.built_channel(one, relative))
            .collect::<Result<_, _>>()?;
        Ok(Color::Oklch(Box::new(Oklch {
            origin,
            channels,
            alpha: None,
        })))
    }

    fn built_channel(&mut self, built: &Built, relative: bool) -> Result<Channel, String> {
        if let Some(var) = self.named(built, |reader, fallback| match fallback {
            Built::List(items) => items
                .iter()
                .map(|one| reader.built_channel(one, true))
                .collect(),
            other => Err(format!("`{other}` is not a list of components")),
        }) {
            return var.map(Channel::Var);
        }
        match built {
            Built::Number(value) => Ok(Channel::Number(*value)),
            Built::Name(name) if relative => built_component(name).map(Channel::Component),
            Built::Call(name, parts) if name == "clamp" => match parts.as_slice() {
                [low, value, high] => Ok(Channel::Clamp(Box::new([
                    self.built_math(low, relative)?,
                    self.built_math(value, relative)?,
                    self.built_math(high, relative)?,
                ]))),
                _ => Err(format!(
                    "`{built}` does not hold a minimum, a value and a maximum"
                )),
            },
            /* `max(lightness, 0.65)`: a component held to a floor or a ceiling. */
            Built::Call(name, parts) if name == "min" || name == "max" => {
                let func = if name == "min" { Func::Min } else { Func::Max };
                let read = parts
                    .iter()
                    .map(|one| self.built_math(one, relative))
                    .collect::<Result<Vec<_>, _>>()?;
                Ok(Channel::Extreme(func, read))
            }
            Built::Call(name, _) if op(name).is_some() => {
                self.built_math(built, relative).map(Channel::Calc)
            }
            other => Err(format!("`{other}` is not a component of a color")),
        }
    }

    fn built_math(&mut self, built: &Built, components: bool) -> Result<Math, String> {
        if let Some(var) = self.named(built, Self::built_quantity) {
            return var.map(Math::Var);
        }
        if let Some(read) = length(built) {
            return read.map(|(value, unit)| Math::Length(value, unit));
        }
        let not = || format!("`{built}` is not a number or a length");
        match built {
            Built::Number(value) => Ok(Math::Number(*value)),
            Built::Name(name) if components => built_component(name).map(Math::Component),
            Built::Call(name, arguments) => match (op(name), arguments.as_slice()) {
                (Some(op), [left, right]) => Ok(Math::Binary(
                    Box::new(self.built_math(left, components)?),
                    op,
                    Box::new(self.built_math(right, components)?),
                )),
                (Some(_), _) => Err(format!("`{built}` does not hold two operands")),
                (None, _) => Err(not()),
            },
            _ => Err(not()),
        }
    }

    pub(super) fn built_quantity(&mut self, built: &Built) -> Result<Quantity, String> {
        if let Some(var) = self.named(built, Self::built_quantity) {
            return var.map(Quantity::Var);
        }
        if let Some(read) = length(built) {
            return read.map(|(value, unit)| Quantity::Length(value, unit));
        }
        match built {
            Built::Number(value) => Ok(Quantity::Number(*value)),
            Built::Call(name, arguments) if name == "percent" => match arguments.as_slice() {
                [Built::Number(value)] => Ok(Quantity::Percent(*value)),
                _ => Err(format!("`{built}` does not hold one number")),
            },
            Built::Call(name, _) if op(name).is_some() => {
                self.built_math(built, false).map(Quantity::Calc)
            }
            Built::Call(name, arguments) if name == "round" => match arguments.as_slice() {
                [value, step] => Ok(Quantity::Round(
                    Box::new(self.built_quantity(value)?),
                    Box::new(self.built_quantity(step)?),
                )),
                [value, step, Built::Text(strategy)] if strategy == "up" => Ok(Quantity::RoundUp(
                    Box::new(self.built_quantity(value)?),
                    Box::new(self.built_quantity(step)?),
                )),
                _ => Err(format!("`{built}` does not hold a value and a step")),
            },
            Built::Call(name, arguments) if name == "min" || name == "max" => {
                if arguments.len() < 2 {
                    return Err(format!("`{built}` does not hold two values"));
                }
                let values = arguments
                    .iter()
                    .map(|one| self.built_quantity(one))
                    .collect::<Result<Vec<_>, _>>()?;
                Ok(if name == "min" {
                    Quantity::Min(values)
                } else {
                    Quantity::Max(values)
                })
            }
            other => Err(format!("`{other}` is not a number or a length")),
        }
    }

    pub(super) fn built_time(&mut self, built: &Built) -> Result<Time, String> {
        if let Some(var) = self.named(built, Self::built_time) {
            return var.map(Time::Var);
        }
        match built {
            Built::Call(name, arguments) if name == "ms" || name == "s" => {
                let [value] = arguments.as_slice() else {
                    return Err(format!("`{built}` does not hold one number"));
                };
                let value = number(value)?;
                Ok(if name == "ms" {
                    Time::Milliseconds(value)
                } else {
                    Time::Seconds(value)
                })
            }
            Built::Call(name, arguments) if name == "times" || name == "divide" => {
                let [inner, by] = arguments.as_slice() else {
                    return Err(format!("`{built}` does not hold a duration and a number"));
                };
                let op = if name == "divide" {
                    Op::Divide
                } else {
                    Op::Multiply
                };
                Ok(Time::Scaled(
                    Box::new(self.built_time(inner)?),
                    op,
                    number(by)?,
                ))
            }
            other => Err(format!("`{other}` is not a duration")),
        }
    }

    pub(super) fn built_easing(&mut self, built: &Built) -> Result<Easing, String> {
        if let Some(var) = self.named(built, Self::built_easing) {
            return var.map(Easing::Var);
        }
        if let Some(points) = arguments(built, "cubicBezier") {
            return numbers(points)?
                .try_into()
                .map(Easing::CubicBezier)
                .map_err(|_| format!("`{built}` does not hold four numbers"));
        }
        if let Some(stops) = arguments(built, "linear") {
            return numbers(stops).map(Easing::Linear);
        }
        match arguments(built, "spring") {
            Some([Built::Object(physics), curve]) => {
                let stops = arguments(curve, "linear").ok_or_else(|| {
                    format!("`{curve}` is not the `linear()` curve a spring draws")
                })?;
                let field = |key: &str| {
                    physics
                        .iter()
                        .find(|(name, _)| name == key)
                        .ok_or_else(|| format!("`{built}` gives no {key}"))
                        .and_then(|(_, value)| number(value))
                };
                Ok(Easing::Spring(Box::new(Spring {
                    damping: field("damping")?,
                    mass: field("mass")?,
                    stiffness: field("stiffness")?,
                    stops: numbers(stops)?,
                })))
            }
            _ => Err(format!("`{built}` is not a timing function")),
        }
    }

    pub(super) fn built_shadow(&mut self, built: &Built) -> Result<Shadow, String> {
        if let Some(var) = self.named(built, Self::built_shadow) {
            return var.map(Shadow::Var);
        }
        if let Some(layers) = arguments(built, "shadows") {
            /* A list that names a reference is a list of shadows; a list of
            layers alone stays one shadow of layers. */
            if layers.iter().any(
                |one| matches!(one, Built::Call(name, _) if name == "ref" || name == "primitive"),
            ) {
                return layers
                    .iter()
                    .map(|one| self.built_shadow(one))
                    .collect::<Result<_, _>>()
                    .map(Shadow::List);
            }
            return layers
                .iter()
                .map(|one| self.built_layer(one))
                .collect::<Result<_, _>>()
                .map(Shadow::Layers);
        }
        match built {
            Built::Name(name) if name == "none" => Ok(Shadow::None),
            _ => self.built_layer(built).map(|one| Shadow::Layers(vec![one])),
        }
    }

    fn built_layer(&mut self, built: &Built) -> Result<Layer, String> {
        if let Some(inner) = arguments(built, "inset") {
            let [inner] = inner else {
                return Err(format!("`{built}` does not hold one shadow"));
            };
            let mut layer = self.built_layer(inner)?;
            if layer.inset {
                return Err(format!("`{built}` is inset twice"));
            }
            layer.inset = true;
            return Ok(layer);
        }
        let (lengths, color) = match arguments(built, "shadow") {
            Some([Built::List(lengths)]) => (lengths, None),
            Some([Built::List(lengths), color]) => (lengths, Some(self.built_color(color)?)),
            _ => return Err(format!("`{built}` is not a shadow")),
        };
        if !(2..=4).contains(&lengths.len()) {
            return Err(format!("`{built}` does not hold two to four lengths"));
        }
        let lengths = lengths
            .iter()
            .map(|one| self.built_quantity(one))
            .collect::<Result<_, _>>()?;
        Ok(Layer {
            inset: false,
            lengths,
            color,
        })
    }

    pub(super) fn built_filters(&mut self, built: &Built) -> Result<Filters, String> {
        if let Some(var) = self.named(built, Self::built_filters) {
            return var.map(Filters::Var);
        }
        if matches!(built, Built::Name(name) if name == "none") {
            return Ok(Filters::None);
        }
        match arguments(built, "filters") {
            Some(list) => list
                .iter()
                .map(|one| self.built_filter(one))
                .collect::<Result<_, _>>()
                .map(Filters::List),
            None => self.built_filter(built).map(|one| Filters::List(vec![one])),
        }
    }

    fn built_filter(&mut self, built: &Built) -> Result<Filter, String> {
        match built {
            Built::Call(name, arguments)
                if name == "blur" || name == "brightness" || name == "saturate" =>
            {
                let [amount] = arguments.as_slice() else {
                    return Err(format!("`{built}` does not hold one value"));
                };
                let amount = self.built_quantity(amount)?;
                Ok(match name.as_str() {
                    "blur" => Filter::Blur(amount),
                    "brightness" => Filter::Brightness(amount),
                    _ => Filter::Saturate(amount),
                })
            }
            other => Err(format!("`{other}` is not a filter")),
        }
    }

    pub(super) fn built_families(&mut self, built: &Built) -> Result<Families, String> {
        if let Some(var) = self.named(built, Self::built_families) {
            return var.map(Families::Var);
        }
        let names = arguments(built, "families")
            .ok_or_else(|| format!("`{built}` is not a family list"))?;
        names
            .iter()
            .map(|one| match one {
                Built::Text(name) if !name.trim().is_empty() => Ok(Family::Named(
                    name.split_whitespace().map(str::to_owned).collect(),
                )),
                _ => match arguments(one, "quoted") {
                    Some([Built::Text(name)]) => Ok(Family::Quoted(name.clone())),
                    _ => Err(format!("`{one}` is not a family name")),
                },
            })
            .collect::<Result<_, _>>()
            .map(Families::List)
    }
}

fn built_component(name: &str) -> Result<super::super::expr::Component, String> {
    let letter = match name {
        "chroma" => "c",
        "hue" => "h",
        "lightness" => "l",
        _ => "",
    };
    component(letter).ok_or_else(|| format!("`{name}` is not a component of the origin"))
}

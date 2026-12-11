//! The typed expressions a token's value is read into.
//!
//! **Each shape is its own type, and a reference carries the shape it is read
//! as.** `var(--_helix-neutral-0)` in a color slot is a [`Var<Color>`], and its
//! fallback, where it has one, is a [`Color`] too, so a fallback of the wrong
//! shape is refused where it is read. The declaration a reference names is read
//! as the shape its reader takes, which is how one primitive such as
//! `--_helix-seed-neutral-chroma` is a number inside `calc()` and a channel of
//! `oklch()` where it is spread into one.

/// A reference to a custom property, and what to read where it is not set.
#[derive(Clone, Debug, PartialEq)]
pub struct Var<T> {
    /// The property's whole name, such as `--_helix-neutral-0`.
    pub name: String,
    /// What `var()` reads where the property is unset or invalid.
    pub fallback: Option<Box<T>>,
}

/// A declaration's value, in the shape it is read as.
#[derive(Clone, Debug, PartialEq)]
pub enum Expr {
    /// Components spread into `oklch()`, such as `--_helix-neutral-cast`.
    Channels(Vec<Channel>),
    Color(Color),
    Easing(Easing),
    Families(Families),
    Filters(Filters),
    /// A number or a length, whose dimension the arithmetic decides.
    Quantity(Quantity),
    Shadow(Shadow),
    Time(Time),
}

/// The shapes a value is read as, which is the type a reference names.
#[derive(Clone, Copy, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
pub enum Shape {
    Channels,
    Color,
    Easing,
    Families,
    Filters,
    Quantity,
    Shadow,
    Time,
}

/// A color.
#[derive(Clone, Debug, PartialEq)]
pub enum Color {
    /// `#` and its hex digits as written, without the `#`.
    Hex(String),
    /// `light-dark(<light>, <dark>)`.
    LightDark(Box<Color>, Box<Color>),
    /// `color-mix(in oklab, ...)`.
    Mix(Box<Mix>),
    /// `oklch(...)`, absolute or relative to an origin.
    Oklch(Box<Oklch>),
    /// `color(from <origin> xyz-d65 <x> <y> <z>)`, the origin's CIE XYZ
    /// components read as `x`, `y` and `z`: a fill scaled in luminance.
    Xyz(Box<Xyz>),
    Transparent,
    Var(Var<Color>),
}

/// `color-mix(in <space>, <first> <weight>, <second>)`.
#[derive(Clone, Debug, PartialEq)]
pub struct Mix {
    pub first: Color,
    pub second: Color,
    pub space: Space,
    pub weight: Weight,
}

/// The space a mix is taken in: oklab, which the token layer mixes in, or
/// sRGB, where a gray is meant to land on the gray between its two ends.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Space {
    Oklab,
    Srgb,
}

/// Which side of a mix states its percentage. Stating both is refused.
#[derive(Clone, Debug, PartialEq)]
pub enum Weight {
    /// Neither, so each takes half.
    Even,
    /// The first color's percentage, from 0 to 100.
    First(f64),
    /// The first color's percentage times a number, held at 100:
    /// `min(100%, <percent>% * <by>)`, as a material's strength times
    /// `material-opacity`.
    Scaled(f64, Box<Quantity>),
    /// The second color's percentage, from 0 to 100.
    Second(f64),
    /// The first color's percentage as a reference to one, such as
    /// `var(--helix-material-clear-dim)`, which a preference can move.
    By(Box<Quantity>),
}

/// `color(from <origin> xyz-d65 <x> <y> <z>)`, or `srgb <r> <g> <b>`,
/// with an alpha after a `/` where one is written.
#[derive(Clone, Debug, PartialEq)]
pub struct Xyz {
    pub origin: Color,
    pub space: Gamut,
    pub channels: Vec<Channel>,
    pub alpha: Option<Channel>,
}

/// The space a relative `color()` reads its origin in.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Gamut {
    /// CIE XYZ, D65, where a fill is scaled in luminance.
    Xyz,
    /// Gamma-encoded sRGB, where a color is clipped into the gamut.
    Srgb,
}

/// A function of arithmetic that `calc()` and a component can hold.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Func {
    /// `clamp(<min>, <value>, <max>)`.
    Clamp,
    /// `max(...)`.
    Max,
    /// `min(...)`.
    Min,
    /// `round(<value>, <step>)`, to the nearest multiple of the step.
    Round,
    /// `round(up, <value>, <step>)`, to the multiple at or above.
    RoundUp,
}

/// `oklch(<l> <c> <h>)`, or `oklch(from <origin> <l> <c> <h>)`.
#[derive(Clone, Debug, PartialEq)]
pub struct Oklch {
    pub origin: Option<Color>,
    /// Three once every spread reference is substituted.
    pub channels: Vec<Channel>,
    /// The alpha after a `/`, where one is written.
    pub alpha: Option<Channel>,
}

/// One component of `oklch()`.
#[derive(Clone, Debug, PartialEq)]
pub enum Channel {
    Calc(Math),
    /// `clamp(<min>, <value>, <max>)`, each as the inside of `calc()`.
    Clamp(Box<[Math; 3]>),
    /// `min(...)` or `max(...)`, each as the inside of `calc()`.
    Extreme(Func, Vec<Math>),
    /// The origin's own `l`, `c` or `h`, in a relative color.
    Component(Component),
    Number(f64),
    /// A reference spread into the components, which may hold several.
    Var(Var<Vec<Channel>>),
}

/// The origin's components a relative color reads by name.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Component {
    Chroma,
    Hue,
    Lightness,
    /// The origin's CIE XYZ components, in `color(from ... xyz-d65 ...)`.
    X,
    Y,
    Z,
    /// The origin's sRGB components, in `color(from ... srgb ...)`.
    Red,
    Green,
    Blue,
    /// The origin's alpha.
    Alpha,
}

/// A number or a length, outside `calc()` or as a whole `calc()`.
#[derive(Clone, Debug, PartialEq)]
pub enum Quantity {
    Calc(Math),
    /// `clamp(<min>, <value>, <max>)` written alone, outside `calc()`, as a
    /// step a relative color reads its origin's components through.
    Clamp(Math),
    Length(f64, Unit),
    Number(f64),
    /// A percentage, as written: `45` for `45%`. It is a share, such as a
    /// mix's weight, and evaluates to its fraction.
    Percent(f64),
    /// The largest of two or more quantities, `max(...)`.
    Max(Vec<Quantity>),
    /// The smallest of two or more quantities, `min(...)`.
    Min(Vec<Quantity>),
    /// `round(<value>, <step>)`, to the nearest multiple of the step.
    Round(Box<Quantity>, Box<Quantity>),
    /// `round(up, <value>, <step>)`, to the multiple of the step at or above.
    RoundUp(Box<Quantity>, Box<Quantity>),
    Var(Var<Quantity>),
}

/// The length units the token layer writes.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Unit {
    /// The font size of the element the value lands on.
    Em,
    /// A CSS pixel, which is a point on a device.
    Px,
    /// The root font size, 16 pixels.
    Rem,
    /// The larger side of the viewport, in hundredths: a spread that covers
    /// whatever the shadow is drawn on.
    Vmax,
}

/// The arithmetic inside `calc()`.
#[derive(Clone, Debug, PartialEq)]
pub enum Math {
    Binary(Box<Math>, Op, Box<Math>),
    /// `clamp()`, `min()` or `max()` inside the arithmetic.
    Call(Func, Vec<Math>),
    Component(Component),
    Length(f64, Unit),
    Number(f64),
    Var(Var<Quantity>),
    /// A `calc()` inside the arithmetic, which groups as a parenthesis does.
    Nested(Box<Math>),
}

/// The four operators of `calc()`.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Op {
    Add,
    Divide,
    Multiply,
    Subtract,
}

/// A duration.
#[derive(Clone, Debug, PartialEq)]
pub enum Time {
    Milliseconds(f64),
    Seconds(f64),
    /// A duration multiplied or divided by a number, `times(<time>, <n>)` or
    /// `divide(<time>, <n>)`, as `calc(<time> * <n>)` or `calc(<time> / <n>)`.
    /// A step from one rung of the scale, such as two thirds of `fast`.
    Scaled(Box<Time>, Op, f64),
    Var(Var<Time>),
}

/// A timing function.
#[derive(Clone, Debug, PartialEq)]
pub enum Easing {
    /// `cubic-bezier(x1, y1, x2, y2)`.
    CubicBezier([f64; 4]),
    /// `linear(...)`, as its stops' outputs, evenly spaced.
    Linear(Vec<f64>),
    /// A spring, which CSS has no function for, written as the `linear()`
    /// curve that draws it.
    Spring(Box<Spring>),
    Var(Var<Easing>),
}

/// A spring's physics, and the curve a stylesheet draws it with.
///
/// **The curve is written beside the physics, and never computed from it.**
/// A `linear()` curve has no duration and a spring has no end, so the stops
/// are a reading of one spring over one length of time, and they are what
/// the stylesheet ships.
#[derive(Clone, Debug, PartialEq)]
pub struct Spring {
    /// The damping coefficient, in newton-seconds per meter.
    pub damping: f64,
    /// The mass, in kilograms.
    pub mass: f64,
    /// The stiffness, in newtons per meter.
    pub stiffness: f64,
    /// The `linear()` curve's outputs, evenly spaced.
    pub stops: Vec<f64>,
}

/// A `box-shadow`.
#[derive(Clone, Debug, PartialEq)]
pub enum Shadow {
    Layers(Vec<Layer>),
    /// Two or more shadows drawn together where one of them is a reference,
    /// such as a contact shadow under a lift: `var(--a), var(--b)`.
    List(Vec<Shadow>),
    None,
    Var(Var<Shadow>),
}

/// One shadow: its offsets, blur and spread, then its color.
#[derive(Clone, Debug, PartialEq)]
pub struct Layer {
    /// Whether it is drawn inside the box, `inset`.
    pub inset: bool,
    /// Two to four lengths.
    pub lengths: Vec<Quantity>,
    pub color: Option<Color>,
}

/// A `filter` or `backdrop-filter`.
#[derive(Clone, Debug, PartialEq)]
pub enum Filters {
    List(Vec<Filter>),
    /// No filter at all, `none`.
    None,
    Var(Var<Filters>),
}

/// One filter function.
#[derive(Clone, Debug, PartialEq)]
pub enum Filter {
    Blur(Quantity),
    Brightness(Quantity),
    Saturate(Quantity),
}

/// A `font-family` list.
#[derive(Clone, Debug, PartialEq)]
pub enum Families {
    List(Vec<Family>),
    Var(Var<Families>),
}

/// One family in a list.
#[derive(Clone, Debug, PartialEq)]
pub enum Family {
    /// An unquoted name, as the words it is written in, such as `system-ui`.
    Named(Vec<String>),
    /// A quoted name, such as `"Segoe UI"`.
    Quoted(String),
}

/// What a token is, which decides what the native renderer takes for it.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Kind {
    Color,
    Easing,
    Family,
    Filter,
    Length,
    Number,
    Shadow,
    Time,
}

/// A shape a reference resolves to, and how to find it in a declaration.
pub trait Shaped: Sized {
    /// The shape a reference of this type reads its declaration as.
    const SHAPE: Shape;

    /// This shape's value, where `expr` holds one.
    fn within(expr: &Expr) -> Option<&Self>;
}

macro_rules! shaped {
    ($type:ty, $variant:ident) => {
        impl Shaped for $type {
            const SHAPE: Shape = Shape::$variant;

            fn within(expr: &Expr) -> Option<&Self> {
                match expr {
                    Expr::$variant(value) => Some(value),
                    _ => None,
                }
            }
        }
    };
}

shaped!(Vec<Channel>, Channels);
shaped!(Color, Color);
shaped!(Easing, Easing);
shaped!(Families, Families);
shaped!(Filters, Filters);
shaped!(Quantity, Quantity);
shaped!(Shadow, Shadow);
shaped!(Time, Time);

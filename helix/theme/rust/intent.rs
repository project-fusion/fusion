//! The intent inputs and the shapes they resolve to.
//!
//! Separate from the derivation because the vocabulary a consumer writes is a
//! language, and a reader arriving to find out what they may write should not
//! have to read a solver to find out.
//!
//! **The argument for each field lives in `src/types.ts` and not here.** That is
//! the consumer-facing declaration and it carries a paragraph per field saying
//! what was measured and what was refused; copying it here would make two
//! statements of one argument that drift the first time either is edited. So
//! each field below carries the contract, the shape and the default, plus its
//! *meaning* where that is not recoverable from its type.
//!
//! Almost all of this is declaration. The runtime is two constant tables and one
//! conversion, and those are what the oracle asserts.

use crate::oklch::{hex_to_oklch, Oklch};

/// A color a consumer supplies. Hex is accepted and converted at the edge.
#[derive(Clone, Debug, PartialEq)]
pub enum Color {
    Hex(String),
    Oklch(Oklch),
}

/// **Rendered as the consumer wrote it**, which matters because these strings
/// reach a person: `IntentError` quotes the offending value, and the CLI prints
/// that message verbatim. `{:?}` on the enum emits `Hex("not-a-color")`, which
/// names a Rust variant to somebody looking at a JSON file.
impl std::fmt::Display for Color {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Hex(hex) => write!(out, "{hex}"),
            Self::Oklch(color) => write!(
                out,
                "oklch({} {} {})",
                color.lightness, color.chroma, color.hue
            ),
        }
    }
}

/// How a role departs from the role it derives from.
///
/// Written as a relationship rather than a second color because a literal
/// drifts out of relation the moment anybody rethemes, which is the failure of
/// every palette with two hardcoded colors in it.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(deny_unknown_fields, expecting = "an object", rename_all = "camelCase")
)]
pub struct Relation {
    /// How far, in degrees, the angle may move to clear a role it cannot be told
    /// apart from. 45 by default, and 0 holds the angle exactly. The accent is
    /// the role that yields, having no meaning to lose where a status hue does.
    pub allowance: Option<f64>,
    /// Multiplier on the source's chroma, capped at 1: an accent louder than the
    /// thing it accents is a second primary.
    pub chroma: Option<f64>,
    /// The role this one departs from. Only `brand` today, and the field exists
    /// so a third role can relate to the second without a new mechanism.
    pub from: From,
    /// Degrees around the hue circle. 180 is the complement, 30 analogous, 120 a
    /// triad.
    pub rotate: f64,
}

/// The roles a [`Relation`] may depart from. One today, deliberately named.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(rename_all = "lowercase")
)]
pub enum From {
    Brand,
}

/// A role takes a color, or says how it relates to one.
#[derive(Clone, Debug, PartialEq)]
pub enum Seed {
    Color(Color),
    Relation(Relation),
}

/// A status role. A color pins it outright; a hue nudges it within the meaning
/// it already carries, which is its band in [`STATUS_BAND`].
///
/// **Never a [`Relation`]**, which is the asymmetry with `accent` and is
/// deliberate: a `danger` that rotates with the brand is a warning a reader has
/// to re-learn per product.
#[derive(Clone, Debug, PartialEq)]
pub enum StatusSeed {
    Color(Color),
    Hue(Option<f64>),
}

/// One pair to measure, by token name, without the namespace prefix.
#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(deny_unknown_fields, expecting = "an object", rename_all = "camelCase")
)]
pub struct PairingRequest {
    /// The ground. `color-well over color-surface` names a field's well over
    /// the surface it sits on: 5% of the theme's `color-foreground` laid over
    /// that surface, as the stylesheet paints it. `color-hover over
    /// color-surface` names a lit row over it: 8% of `color-foreground` in
    /// light and 12% in dark.
    pub background: String,
    pub foreground: String,
    /// The ratio this pair has to reach. Carried per pair rather than taken from
    /// the theme, because a focus ring answers to WCAG 1.4.11 at 3:1 while body
    /// text answers to the contrast target, and one number cannot be both.
    pub target: f64,
}

/// How saturated the palette is, independent of which hue it is. Never applied
/// to a value the consumer pinned, a pinned color being a fact.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(deny_unknown_fields, expecting = "an object", rename_all = "camelCase")
)]
pub struct Chroma {
    pub ceiling: Option<f64>,
    pub scale: Option<f64>,
}

/// Translucency and blur. **The one material choice that can invalidate the
/// guarantee**: a translucent surface has no known ground, so a pair over it
/// comes back unverifiable rather than measured.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(deny_unknown_fields, expecting = "an object", rename_all = "camelCase")
)]
pub struct Material {
    pub blur: Option<f64>,
    pub opacity: Option<f64>,
}

/// How heavy the three weights run. A character rather than three numbers,
/// because the three move together or the relationships stop meaning anything.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(rename_all = "lowercase")
)]
pub enum Weight {
    Light,
    Regular,
    Strong,
}

/// The faces the theme is set in. Families are the half a consumer chooses; the
/// size scale, the weights and the spacing are the half that is a system.
#[derive(Clone, Debug, Default, PartialEq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(deny_unknown_fields, expecting = "an object", rename_all = "camelCase")
)]
pub struct Font {
    /// Body size in pixels, 14 being what ships. The whole ramp is built from it.
    pub base: Option<f64>,
    pub body: Option<String>,
    /// Falls back to `body`, which is what the stylesheet already does.
    pub display: Option<String>,
    pub mono: Option<String>,
    /// The ratio between the display steps, and it applies above the body size
    /// and not below it: the steps under body are a UI ramp and the steps above
    /// are a display ramp, and one ratio across both crushes one end.
    pub scale: Option<f64>,
    pub weight: Option<Weight>,
}

/// How the theme's motion feels.
///
/// `Instant` is not scaled. It is 0 and means "do not animate", which is a
/// statement rather than a duration, and it emits no curves at all. `Precise` is
/// the one character that is not physical: the other three accelerate, settle or
/// overshoot, where linear reads as moved by a mechanism.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(rename_all = "lowercase")
)]
pub enum Character {
    Gentle,
    Instant,
    Precise,
    Snappy,
    Springy,
}

/// The curve every component reaches for by default, and a multiplier on top for
/// a theme that wants the character and not the pace.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(deny_unknown_fields, expecting = "an object", rename_all = "camelCase")
)]
pub struct Motion {
    pub character: Option<Character>,
    pub scale: Option<f64>,
}

/// The page's own color, for each scheme.
///
/// **Unset is pure white in light and pure black in dark**, the stylesheet's
/// page. Set, the surfaces step from it as they step from white or black, the
/// grays take its cast unless `neutral` says otherwise, and every ink is
/// solved against it. A page no ink can clear the contrast target on is
/// refused: black on a light page, white on a dark one, is the strongest ink
/// there is.
#[derive(Clone, Debug, Default, PartialEq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(deny_unknown_fields, expecting = "an object", rename_all = "camelCase")
)]
pub struct Background {
    #[cfg_attr(
        feature = "serde",
        serde(default, deserialize_with = "crate::wire::dark_page")
    )]
    pub dark: Option<Color>,
    #[cfg_attr(
        feature = "serde",
        serde(default, deserialize_with = "crate::wire::light_page")
    )]
    pub light: Option<Color>,
}

impl Background {
    /// The page given for a scheme, where one is.
    #[must_use]
    pub fn for_scheme(&self, scheme: Scheme) -> Option<&Color> {
        match scheme {
            Scheme::Dark => self.dark.as_ref(),
            Scheme::Light => self.light.as_ref(),
        }
    }
}

/// The brand: one color for both schemes, or one for each.
///
/// **One color is solved against each scheme's page**, which is what most
/// consumers want. A pair names the color each scheme takes, the way
/// [`Background`] does, for a brand whose light and dark faces are two colors: a
/// navy that turns sky blue, or a near-black that turns near-white. A scheme the
/// pair leaves out has no brand, and is ink.
#[derive(Clone, Debug, PartialEq)]
pub enum Brand {
    Each(BrandPair),
    One(Color),
}

/// A brand color for each scheme. Either may be left out.
#[derive(Clone, Debug, Default, PartialEq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(deny_unknown_fields, expecting = "an object", rename_all = "camelCase")
)]
pub struct BrandPair {
    pub dark: Option<Color>,
    pub light: Option<Color>,
}

impl Brand {
    /// The color a scheme takes, where it takes one.
    #[must_use]
    pub fn for_scheme(&self, scheme: Scheme) -> Option<&Color> {
        match self {
            Self::One(color) => Some(color),
            Self::Each(pair) => match scheme {
                Scheme::Dark => pair.dark.as_ref(),
                Scheme::Light => pair.light.as_ref(),
            },
        }
    }
}

/// The cast every gray carries. Chroma 0 is a dead gray and is the default,
/// matching `primitives.css`: a fixed chroma is a rising *saturation* as a
/// surface darkens, so a trace that looks right on a light page reads navy
/// across a dark one.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(deny_unknown_fields, expecting = "an object", rename_all = "camelCase")
)]
pub struct Neutral {
    pub chroma: Option<f64>,
    pub hue: Option<f64>,
}

/// What tells a surface from what is behind it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(rename_all = "lowercase")
)]
pub enum Mechanism {
    Border,
    Fill,
    Shadow,
    Space,
}

/// The two policies for how a surface separates.
///
/// `Space` is offered for a surface in the flow and refused for a floating one.
/// A floating panel with neither edge nor lift nor fill is unreadable over
/// content nobody can predict, and it is the one failure the engine cannot
/// detect, the ground being unbounded. Hence two fields and two types rather
/// than one with a comment asking nicely.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(deny_unknown_fields, expecting = "an object", rename_all = "camelCase")
)]
pub struct Separation {
    pub floating: Option<Floating>,
    pub surface: Option<Mechanism>,
}

/// The mechanisms a floating surface may use. No `Space`, per [`Separation`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(rename_all = "lowercase")
)]
pub enum Floating {
    Border,
    Fill,
    Shadow,
}

/// **`Space` is the one mechanism a floating panel cannot use**, which is why
/// [`Floating`] is its own enum rather than an alias: a dropdown separated from
/// the page by nothing but a gap is a dropdown nobody can see, the gap being
/// occupied by whatever it opened over. Every other mechanism means the same
/// thing in both places, so the conversion is total in this direction and
/// deliberately absent in the other.
impl std::convert::From<Floating> for Mechanism {
    fn from(floating: Floating) -> Self {
        match floating {
            Floating::Border => Self::Border,
            Floating::Fill => Self::Fill,
            Floating::Shadow => Self::Shadow,
        }
    }
}

/// Light or dark surface.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(rename_all = "lowercase")
)]
pub enum Scheme {
    Dark,
    #[default]
    Light,
}

/// Status roles. **Hue is fixed by meaning and everything else derives.**
///
/// `allowance` is how far a status may rotate to clear a collision. Unset, it is
/// 20, and up to 45 inside the status's band where nothing nearer clears, rather
/// than 0: a palette that ships reporting a collision it has the means to fix is
/// a palette nobody trusts the report of. `harmony` is how far the statuses
/// follow the palette's own loudness, hue being meaning and loudness not.
#[derive(Clone, Debug, Default, PartialEq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(deny_unknown_fields, expecting = "an object", rename_all = "camelCase")
)]
pub struct Status {
    pub allowance: Option<f64>,
    #[cfg_attr(
        feature = "serde",
        serde(default, deserialize_with = "crate::wire::danger")
    )]
    pub danger: Option<StatusSeed>,
    pub harmony: Option<f64>,
    #[cfg_attr(
        feature = "serde",
        serde(default, deserialize_with = "crate::wire::info")
    )]
    pub info: Option<StatusSeed>,
    #[cfg_attr(
        feature = "serde",
        serde(default, deserialize_with = "crate::wire::success")
    )]
    pub success: Option<StatusSeed>,
    #[cfg_attr(
        feature = "serde",
        serde(default, deserialize_with = "crate::wire::warning")
    )]
    pub warning: Option<StatusSeed>,
}

/// Everything a consumer may say about a theme.
#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(
    feature = "serde",
    derive(serde::Deserialize),
    serde(deny_unknown_fields, expecting = "an object", rename_all = "camelCase")
)]
pub struct ThemeIntent {
    /// The second emphasis. Unnamed, it is the brand, or the ink where there is
    /// no brand.
    pub accent: Option<Seed>,
    /// The page's color for each scheme. Unset is pure white and pure black.
    pub background: Option<Background>,
    /// The one color most consumers care about, or one for each scheme.
    /// **Unnamed, the theme is ink**: the primary is the neutral's own
    /// near-black on a light page and near-white on a dark one, and a filled
    /// control is drawn in it with the page's color for its label.
    #[cfg_attr(feature = "serde", serde(default))]
    pub brand: Option<Brand>,
    pub chroma: Option<Chroma>,
    /// 4.5 is WCAG AA and the default, being the figure with legal weight; 7 is
    /// AAA.
    pub contrast_target: Option<f64>,
    /// Scales spacing and control heights. 1 is default, 0.875 is compact.
    pub density: Option<f64>,
    pub font: Option<Font>,
    pub material: Option<Material>,
    pub motion: Option<Motion>,
    /// The token prefix, without dashes. `helix` by default. With this and
    /// `pairings`, a team on their own tokens gets the solver and the
    /// verification without adopting the components.
    pub namespace: Option<String>,
    pub neutral: Option<Neutral>,
    /// Which pairs to measure. Anything not emitted comes back unverifiable
    /// rather than being dropped.
    pub pairings: Option<Vec<PairingRequest>>,
    /// Base corner radius in rem.
    pub radius: Option<f64>,
    pub scheme: Option<Scheme>,
    pub separation: Option<Separation>,
    pub status: Option<Status>,
    /// Values that replace what derivation would have produced, set after it,
    /// so nothing is solved against them. Every pairing naming one measures it.
    /// A name the engine does not emit is appended, in no default pairing, and
    /// an unreadable value is skipped.
    #[cfg_attr(
        feature = "serde",
        serde(default, deserialize_with = "crate::wire::tokens")
    )]
    pub tokens: Option<Vec<(String, Color)>>,
}

impl ThemeIntent {
    /// A theme is a brand and whatever else the consumer chose to say.
    #[must_use]
    pub fn new(brand: Color) -> Self {
        Self {
            brand: Some(Brand::One(brand)),
            ..Self::ink()
        }
    }

    /// A theme with no brand, which is ink.
    #[must_use]
    pub fn ink() -> Self {
        Self {
            accent: None,
            background: None,
            brand: None,
            chroma: None,
            contrast_target: None,
            density: None,
            font: None,
            material: None,
            motion: None,
            namespace: None,
            neutral: None,
            pairings: None,
            radius: None,
            scheme: None,
            separation: None,
            status: None,
            tokens: None,
        }
    }
}

impl Status {
    /// The seed for one status by name, in the order [`STATUS_NAMES`] gives.
    ///
    /// By name because the derivation walks the four in declaration order and
    /// that order is load bearing: a status rotated clear of the brand must not
    /// land on one already decided, so the set it clears against accumulates as
    /// the loop runs.
    #[must_use]
    pub fn seed(&self, name: &str) -> Option<&StatusSeed> {
        match name {
            "danger" => self.danger.as_ref(),
            "info" => self.info.as_ref(),
            "success" => self.success.as_ref(),
            "warning" => self.warning.as_ref(),
            _ => None,
        }
    }
}

/// The four statuses, in the declared order the derivation walks.
pub const STATUS_NAMES: [&str; 4] = ["danger", "info", "success", "warning"];

/// The hue each status carries, in degrees, taken from what already ships.
/// Indexed by [`STATUS_NAMES`].
pub const STATUS_HUE: [f64; 4] = [27.0, 245.0, 155.0, 75.0];

/// The chroma each status carries, taken from the same shipped primitives.
///
/// **Per status, because sRGB is not chroma-uniform.** These are not four ways
/// of saying "saturated": each hue holds a different maximum at the lightness a
/// status sits at, which is the same fact `tokens.css` records for the series
/// ramp, where one number for eight hues had three of them silently clipped.
///
/// **Never the *brand's* chroma, which is what these replace.** A brand at 0.035
/// gives a danger at 0.035, a near-gray error; a magenta brand at 0.257 asks
/// amber for a chroma its hue cannot hold and gets 0.115 back after clipping, a
/// muddy beige. A status's saturation is part of what it means and is not the
/// brand's to set.
pub const STATUS_CHROMA: [f64; 4] = [0.21, 0.16, 0.15, 0.185];

/// The hues a status may be moved to with `{ hue }`, in degrees, from and to.
/// Indexed by [`STATUS_NAMES`].
///
/// **Each band is where the status still reads as itself**, measured on
/// shipped palettes, and the gaps between bands are hues that read as neither:
///
/// - `danger`, 15 to 40: the reds, from Tailwind's rose-500 at 16.4 to
///   Material's deep orange at 36.5. The pinks end at 10.2 and the oranges
///   start at 41.1.
/// - `info`, 200 to 280: from Polaris's cyan info at 204.2 to Tailwind's
///   indigo-500 at 277.1. The violets start at 285.5.
/// - `success`, 125 to 186: from CSS `yellowgreen` at 126.6 past Radix's jade at
///   170.7 to its teal at 181.9, and as far as a dark green brand's success
///   turns to be told from the brand. The cyans start at 200.
/// - `warning`, 45 to 105: from Radix's orange at 45 through the ambers to
///   Material's yellow at 102.5.
///
/// The same in every locale. Danger is red and a warning amber wherever a
/// status is read, and a market where red marks a rising price is a chart's
/// concern.
pub const STATUS_BAND: [(f64, f64); 4] =
    [(15.0, 40.0), (200.0, 280.0), (125.0, 186.0), (45.0, 105.0)];

/// What each band holds, for the refusal that names it. Indexed by
/// [`STATUS_NAMES`].
pub const STATUS_BAND_HOLDS: [&str; 4] = [
    "the reds from crimson to red-orange",
    "cyan and blue to indigo",
    "the greens from yellow-green to teal",
    "orange and amber to yellow",
];

/// The hue and chroma a status carries, by name.
#[must_use]
pub fn status_seed(name: &str) -> Option<(f64, f64)> {
    let at = STATUS_NAMES.iter().position(|status| *status == name)?;
    Some((STATUS_HUE[at], STATUS_CHROMA[at]))
}

/// The band a status's hue stays in, and what it holds, by name.
#[must_use]
pub fn status_band(name: &str) -> Option<((f64, f64), &'static str)> {
    let at = STATUS_NAMES.iter().position(|status| *status == name)?;
    Some((STATUS_BAND[at], STATUS_BAND_HOLDS[at]))
}

/// Accepts a hex string or an OKLCH triple and always returns the triple.
///
/// `None` rather than a triple of `NaN`, for the reason [`hex_to_oklch`] gives:
/// a `NaN` compares false against everything and travels into a palette looking
/// like a color.
#[must_use]
pub fn to_oklch(color: &Color) -> Option<Oklch> {
    match color {
        Color::Hex(hex) => hex_to_oklch(hex),
        Color::Oklch(oklch) => Some(*oklch),
    }
}

/// True when a seed says how it relates rather than what it is.
#[must_use]
pub fn is_relation(seed: &Seed) -> bool {
    matches!(seed, Seed::Relation(_))
}

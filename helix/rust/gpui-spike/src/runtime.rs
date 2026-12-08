//! What the generated components call, written by hand: the spike's stand-in
//! for the runtime crate `helix/neutral/RUST.md` plans.
//!
//! - **[`Rt`]** holds what a render reads once: the rem in pixels, the mode,
//!   and whether motion is reduced.
//! - **[`L`]** is a resolved length, in pixels or as a share of the parent,
//!   with the arithmetic `calc()` needs.
//! - **Colors** mix in OKLab or sRGB with premultiplied alpha, as
//!   `color-mix()` does, and step their OKLCH lightness, as a relative
//!   `oklch(from ..)` color does.
//! - **[`Interaction`]** tracks hover and press on a part in keyed state, so
//!   a rule under `:hover` or `:active` is a condition like any other, and a
//!   transition sees it.
//! - **[`eased_color`]** is the transition driver for colors.
//! - **[`ring`]** draws an outline with its offset, which GPUI has no form
//!   of, as a bordered box laid over the part.

use std::time::{Duration, Instant};

use gpui::{
    div, px, relative, AbsoluteLength, AnyElement, App, BoxShadow, DefiniteLength, ElementId,
    Hsla, IntoElement, Length, ParentElement as _, Pixels, Rgba, Styled, Window,
};

/// What a render reads once.
#[derive(Clone, Copy, Debug)]
pub struct Rt {
    /// The rem, in pixels.
    pub rem: f32,
    /// Whether the theme is the dark one, which `light-dark()` reads.
    pub dark: bool,
    /// Whether motion is reduced, which `prefers-reduced-motion` reads.
    pub reduced: bool,
}

impl Rt {
    /// The values for this render.
    pub fn new(window: &Window, cx: &App, dark: bool) -> Self {
        Self {
            rem: f32::from(window.rem_size()),
            dark,
            reduced: cx.reduce_motion(),
        }
    }

    /// A theme length in pixels.
    pub fn px(&self, length: AbsoluteLength) -> L {
        L::Px(match length {
            AbsoluteLength::Pixels(pixels) => f32::from(pixels),
            AbsoluteLength::Rems(rems) => rems.0 * self.rem,
        })
    }
}

/// A resolved length.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum L {
    /// Pixels.
    Px(f32),
    /// A share of the parent's size, `1.0` for `100%`.
    Frac(f32),
    /// `auto`.
    Auto,
}

impl L {
    /// As a size, which takes `auto`.
    pub fn len(self) -> Length {
        match self {
            Self::Px(pixels) => px(pixels).into(),
            Self::Frac(share) => relative(share).into(),
            Self::Auto => Length::Auto,
        }
    }

    /// As padding or a gap, which take no `auto`: `auto` is nothing.
    pub fn def(self) -> DefiniteLength {
        match self {
            Self::Px(pixels) => px(pixels).into(),
            Self::Frac(share) => relative(share),
            Self::Auto => px(0.).into(),
        }
    }

    /// As a border width or a radius, which take pixels alone.
    pub fn abs(self) -> AbsoluteLength {
        AbsoluteLength::Pixels(self.pixels())
    }

    /// In pixels: a share is nothing, since nothing here knows the parent.
    pub fn pixels(self) -> Pixels {
        match self {
            Self::Px(pixels) => px(pixels),
            Self::Frac(_) | Self::Auto => px(0.),
        }
    }

    /// The larger, by pixels.
    pub fn max(self, other: Self) -> Self {
        Self::Px(f32::from(self.pixels()).max(f32::from(other.pixels())))
    }

    /// Rounded to the nearest multiple of `step`, as CSS `round()` does.
    pub fn round(self, step: Self) -> Self {
        let step = f32::from(step.pixels());
        match self {
            Self::Px(pixels) if step > 0.0 => Self::Px((pixels / step).round() * step),
            other => other,
        }
    }
}

impl std::ops::Add for L {
    type Output = Self;
    fn add(self, other: Self) -> Self {
        match (self, other) {
            (Self::Px(a), Self::Px(b)) => Self::Px(a + b),
            (Self::Frac(a), Self::Frac(b)) => Self::Frac(a + b),
            /* A share plus pixels has no one form here: the share stands. */
            (Self::Frac(a), _) | (_, Self::Frac(a)) => Self::Frac(a),
            _ => Self::Auto,
        }
    }
}

impl std::ops::Sub for L {
    type Output = Self;
    fn sub(self, other: Self) -> Self {
        self + other * -1.0
    }
}

impl std::ops::Mul<f32> for L {
    type Output = Self;
    fn mul(self, by: f32) -> Self {
        match self {
            Self::Px(a) => Self::Px(a * by),
            Self::Frac(a) => Self::Frac(a * by),
            Self::Auto => Self::Auto,
        }
    }
}

impl std::ops::Div<f32> for L {
    type Output = Self;
    fn div(self, by: f32) -> Self {
        self * (1.0 / by)
    }
}

/// `amount` of `first` mixed with `second`, in OKLab, with premultiplied
/// alpha, as `color-mix(in oklab, first amount, second)` mixes.
pub fn mix(first: Hsla, amount: f32, second: Hsla) -> Hsla {
    mix_in(first, amount, second, true)
}

/// The same mix in sRGB.
pub fn mix_srgb(first: Hsla, amount: f32, second: Hsla) -> Hsla {
    mix_in(first, amount, second, false)
}

fn mix_in(first: Hsla, amount: f32, second: Hsla, oklab: bool) -> Hsla {
    let (a, b) = (first.to_rgb(), second.to_rgb());
    let p = amount.clamp(0.0, 1.0);
    let alpha = a.a * p + b.a * (1.0 - p);
    if alpha <= 0.0 {
        return gpui::transparent_black();
    }
    let channels = |color: Rgba| -> [f32; 3] {
        if oklab {
            to_oklab([color.r, color.g, color.b])
        } else {
            [color.r, color.g, color.b]
        }
    };
    let (x, y) = (channels(a), channels(b));
    let mut out = [0.0; 3];
    for i in 0..3 {
        out[i] = (x[i] * a.a * p + y[i] * b.a * (1.0 - p)) / alpha;
    }
    let [r, g, bl] = if oklab { from_oklab(out) } else { out };
    Rgba {
        r: r.clamp(0.0, 1.0),
        g: g.clamp(0.0, 1.0),
        b: bl.clamp(0.0, 1.0),
        a: alpha,
    }
    .into()
}

/// `color` with its OKLCH lightness moved by `step`, as
/// `oklch(from color calc(l + step) c h)` draws it.
pub fn lighten(color: Hsla, step: f32) -> Hsla {
    let rgb = color.to_rgb();
    let [l, a, b] = to_oklab([rgb.r, rgb.g, rgb.b]);
    let [r, g, bl] = from_oklab([(l + step).clamp(0.0, 1.0), a, b]);
    Rgba {
        r: r.clamp(0.0, 1.0),
        g: g.clamp(0.0, 1.0),
        b: bl.clamp(0.0, 1.0),
        a: rgb.a,
    }
    .into()
}

fn linear(c: f32) -> f32 {
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

fn gamma(c: f32) -> f32 {
    if c <= 0.003_130_8 {
        c * 12.92
    } else {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    }
}

fn to_oklab([r, g, b]: [f32; 3]) -> [f32; 3] {
    let (r, g, b) = (linear(r), linear(g), linear(b));
    let l = (0.412_221_46 * r + 0.536_332_55 * g + 0.051_445_995 * b).cbrt();
    let m = (0.211_903_5 * r + 0.680_699_5 * g + 0.107_396_96 * b).cbrt();
    let s = (0.088_302_46 * r + 0.281_718_85 * g + 0.629_978_7 * b).cbrt();
    [
        0.210_454_26 * l + 0.793_617_8 * m - 0.004_072_047 * s,
        1.977_998_5 * l - 2.428_592_2 * m + 0.450_593_7 * s,
        0.025_904_037 * l + 0.782_771_77 * m - 0.808_675_77 * s,
    ]
}

fn from_oklab([l, a, b]: [f32; 3]) -> [f32; 3] {
    let l_ = (l + 0.396_337_78 * a + 0.215_803_76 * b).powi(3);
    let m_ = (l - 0.105_561_346 * a - 0.063_854_17 * b).powi(3);
    let s_ = (l - 0.089_484_18 * a - 1.291_485_5 * b).powi(3);
    [
        gamma(4.076_741_7 * l_ - 3.307_711_6 * m_ + 0.230_969_94 * s_),
        gamma(-1.268_438 * l_ + 2.609_757_4 * m_ - 0.341_319_38 * s_),
        gamma(-0.004_196_086_3 * l_ - 0.703_418_6 * m_ + 1.707_614_7 * s_),
    ]
}

/// A shadow, from the parts of a `box-shadow` entry.
pub fn shadow(inset: bool, x: L, y: L, blur: L, spread: L, color: Hsla) -> BoxShadow {
    BoxShadow {
        color,
        offset: gpui::point(x.pixels(), y.pixels()),
        blur_radius: blur.pixels(),
        spread_radius: spread.pixels(),
        inset,
    }
}

/// Hover and press on one part, kept across renders by the part's key.
#[derive(Clone, Copy, Debug, Default)]
pub struct Interaction {
    pub hovered: bool,
    pub active: bool,
}

impl Interaction {
    /// The part `part` of the element `id`: its state now, and the handle a
    /// part's listeners write.
    pub fn of(
        window: &mut Window,
        cx: &mut App,
        id: &ElementId,
        part: &'static str,
    ) -> (Self, gpui::Entity<Self>) {
        let state = window.with_element_namespace(id.clone(), |window| {
            window.use_keyed_state(part, cx, |_, _| Self::default())
        });
        (*state.read(cx), state)
    }
}

/// Listens on `el` for what [`Interaction`] tracks, and asks for a render
/// when it changes.
pub fn track<E>(el: E, state: gpui::Entity<Interaction>) -> E
where
    E: gpui::InteractiveElement + gpui::StatefulInteractiveElement,
{
    let (hover, down, up, out) = (state.clone(), state.clone(), state.clone(), state);
    el.on_hover(move |hovered, _, cx| {
        hover.update(cx, |one, cx| {
            if one.hovered != *hovered {
                one.hovered = *hovered;
                if !*hovered {
                    one.active = false;
                }
                cx.notify();
            }
        });
    })
    .on_mouse_down(gpui::MouseButton::Left, move |_, _, cx| {
        down.update(cx, |one, cx| {
            one.active = true;
            cx.notify();
        });
    })
    .on_mouse_up(gpui::MouseButton::Left, move |_, _, cx| {
        up.update(cx, |one, cx| {
            one.active = false;
            cx.notify();
        });
    })
    .on_mouse_up_out(gpui::MouseButton::Left, move |_, _, cx| {
        out.update(cx, |one, cx| {
            one.active = false;
            cx.notify();
        });
    })
}

/// Whether `focus` shows a focus ring: it holds focus, and a key moved it,
/// as `:focus-visible` holds on the web.
pub fn focus_visible(focus: &gpui::FocusHandle, window: &Window) -> bool {
    focus.is_focused(window) && window.last_input_was_keyboard()
}

/// An outline `width` wide in `color`, `offset` outside the part, drawn as a
/// box laid over it with a border, its corners `radius` plus the offset.
pub fn ring(width: L, offset: L, radius: L, color: Hsla) -> AnyElement {
    let (w, o) = (f32::from(width.pixels()), f32::from(offset.pixels()));
    let r = (f32::from(radius.pixels()) + o + w).max(0.0);
    div()
        .absolute()
        .top(px(-(o + w)))
        .left(px(-(o + w)))
        .right(px(-(o + w)))
        .bottom(px(-(o + w)))
        .border(px(w))
        .border_color(color)
        .rounded(px(r))
        .into_any_element()
}

/// What the transition driver holds for one property of one part: where
/// the last move started, where it is going, and when it began.
struct Easing {
    from: Hsla,
    to: Hsla,
    start: Option<Instant>,
}

impl Easing {
    /// The color shown at `now`.
    fn at(&self, now: Instant, duration: Duration, curve: [f32; 4]) -> Hsla {
        let Some(start) = self.start else {
            return self.to;
        };
        let progress = (now.duration_since(start).as_secs_f32() / duration.as_secs_f32()).min(1.0);
        mix_srgb(self.to, bezier(curve, progress), self.from)
    }
}

/// `target`, eased from the color the part showed before it changed, over
/// `duration` along `curve`, as a CSS transition moves a color. The part's
/// element `id` and `property` name the move. A first render shows `target`
/// at once, and so does every render while motion is reduced.
pub fn eased_color(
    window: &mut Window,
    cx: &mut App,
    id: &ElementId,
    property: &'static str,
    target: Hsla,
    duration: Duration,
    curve: [f32; 4],
) -> Hsla {
    let reduced = cx.reduce_motion();
    let state = window.with_element_namespace(id.clone(), |window| {
        window.use_keyed_state(property, cx, |_, _| Easing {
            from: target,
            to: target,
            start: None,
        })
    });
    let now = Instant::now();
    let (shown, moving) = state.update(cx, |easing, _| {
        if easing.to != target {
            let shown = easing.at(now, duration, curve);
            easing.from = shown;
            easing.to = target;
            easing.start = (!reduced && !duration.is_zero()).then_some(now);
        }
        if easing
            .start
            .is_some_and(|start| reduced || now.duration_since(start) >= duration)
        {
            easing.start = None;
        }
        (easing.at(now, duration, curve), easing.start.is_some())
    });
    if moving {
        window.request_animation_frame();
    }
    shown
}

/// How far along a `cubic-bezier(x1, y1, x2, y2)` curve is at `progress`.
fn bezier([x1, y1, x2, y2]: [f32; 4], progress: f32) -> f32 {
    let sample = |p1: f32, p2: f32, t: f32| {
        let inverse = 1.0 - t;
        3.0 * p1 * inverse * inverse * t + 3.0 * p2 * inverse * t * t + t * t * t
    };
    let (mut low, mut high, mut t) = (0.0_f32, 1.0_f32, progress);
    for _ in 0..32 {
        let x = sample(x1, x2, t);
        if (x - progress).abs() < 1e-5 {
            break;
        }
        if x < progress {
            low = t;
        } else {
            high = t;
        }
        t = (low + high) / 2.0;
    }
    sample(y1, y2, t)
}

/// Sets `el`'s flex grow, shrink, and basis, as `flex: grow shrink basis`.
pub fn flex<E: Styled>(el: E, (grow, shrink, basis): (f32, f32, L)) -> E {
    el.flex_grow_n(grow).flex_shrink_n(shrink).flex_basis(basis.len())
}

/// Sets `el`'s flex grow, as `flex-grow` does.
pub fn grow<E: Styled>(el: E, grow: f32) -> E {
    el.flex_grow_n(grow)
}

/// Sets `el`'s flex shrink, as `flex-shrink` does.
pub fn shrink<E: Styled>(el: E, shrink: f32) -> E {
    el.flex_shrink_n(shrink)
}

/// The grow and shrink setters GPUI names by their value alone.
trait FlexN {
    fn flex_grow_n(self, grow: f32) -> Self;
    fn flex_shrink_n(self, shrink: f32) -> Self;
}

impl<E: Styled> FlexN for E {
    fn flex_grow_n(mut self, grow: f32) -> Self {
        self.style().flex_grow = Some(grow);
        self
    }
    fn flex_shrink_n(mut self, shrink: f32) -> Self {
        self.style().flex_shrink = Some(shrink);
        self
    }
}

/// Wraps a passed child in a box that takes `style`, as `::slotted()` styles
/// what is passed in.
pub fn slotted(child: AnyElement, style: impl FnOnce(gpui::Div) -> gpui::Div) -> AnyElement {
    style(div().flex()).child(child).into_any_element()
}

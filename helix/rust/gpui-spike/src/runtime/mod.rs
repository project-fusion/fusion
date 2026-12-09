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

mod color;
mod motion;

pub use color::{lighten, mix, mix_srgb, shadow};
pub use motion::eased_color;

use gpui::{
    div, px, relative, AbsoluteLength, AnyElement, App, DefiniteLength, ElementId,
    Hsla, IntoElement, Length, ParentElement as _, Pixels, Styled, Window,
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

//! Colors: mixed in OKLab or sRGB with premultiplied alpha, as
//! `color-mix()` mixes, stepped in OKLCH lightness, and made into shadows.

use gpui::{BoxShadow, Hsla, Rgba};

use super::L;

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

//! A longhand as the GPUI call that sets it.

use std::fmt::Write as _;

use super::Ty;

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

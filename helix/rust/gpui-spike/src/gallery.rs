//! The gallery's sections: each family in its tones and emphases, and the
//! grid of elements `bench` draws.

use gpui::prelude::*;
use gpui::{div, px, AnyElement, App, Window};

use crate::helix::badge::{Badge, BadgeEmphasis, BadgeTone};
use crate::helix::button::{Button, ButtonEmphasis, ButtonTone};
use crate::helix::card::{Card, CardSeparation};
use crate::helix::divider::{Divider, DividerOrientation};
use crate::helix::icon_button::{IconButton, IconButtonEmphasis};
use crate::helix::tag::{Tag, TagEmphasis, TagTone};
use crate::helix::theme::ActiveTheme as _;
use crate::Gallery;

pub(crate) const TONES: [(ButtonTone, &str); 4] = [
    (ButtonTone::Neutral, "Neutral"),
    (ButtonTone::Primary, "Primary"),
    (ButtonTone::Accent, "Accent"),
    (ButtonTone::Danger, "Danger"),
];

pub(crate) const EMPHASES: [(ButtonEmphasis, &str); 4] = [
    (ButtonEmphasis::Solid, "Solid"),
    (ButtonEmphasis::Outlined, "Outlined"),
    (ButtonEmphasis::Subtle, "Subtle"),
    (ButtonEmphasis::Ghost, "Ghost"),
];

fn section(title: &str, cx: &App) -> gpui::Div {
    let theme = cx.theme();
    div()
        .flex()
        .flex_col()
        .gap_2()
        .child(
            div()
                .text_size(px(12.))
                .text_color(theme.color_foreground_muted)
                .child(title.to_owned()),
        )
}

fn row() -> gpui::Div {
    div().flex().flex_row().flex_wrap().items_center().gap_3()
}

fn pressed(name: &'static str) -> impl Fn(&crate::helix::button::ButtonPressEvent, &mut Window, &mut App) {
    move |event, _, _| println!("pressed {name} with {}", event.pointer_type)
}

impl Gallery {
    pub(crate) fn buttons(&self, cx: &App) -> AnyElement {
        let mut grid = div().flex().flex_col().gap_2();
        for (emphasis, emphasis_name) in EMPHASES {
            let mut line = row();
            for (tone, tone_name) in TONES {
                let id = format!("button-{emphasis_name}-{tone_name}");
                line = line.child(
                    Button::new(gpui::SharedString::from(id))
                        .emphasis(emphasis)
                        .tone(tone)
                        .on_press(pressed("a button"))
                        .child(format!("{emphasis_name} {tone_name}")),
                );
            }
            grid = grid.child(line);
        }
        section("Button: emphasis by tone, then disabled and pending", cx)
            .child(grid)
            .child(
                row()
                    .child(Button::new("plain").child("Default"))
                    .child(
                        Button::new("disabled")
                            .disabled(true)
                            .emphasis(ButtonEmphasis::Solid)
                            .tone(ButtonTone::Primary)
                            .child("Disabled"),
                    )
                    .child(
                        Button::new("pending")
                            .pending(true)
                            .emphasis(ButtonEmphasis::Solid)
                            .child("Saving"),
                    ),
            )
            .into_any_element()
    }

    pub(crate) fn icon_buttons(&self, cx: &App) -> AnyElement {
        let glyph = |cx: &App| {
            div()
                .size(px(14.))
                .rounded(px(3.))
                .border_2()
                .border_color(cx.theme().color_foreground_muted)
        };
        section("Icon Button: a box stands in for the glyph", cx)
            .child(
                row()
                    .child(IconButton::new("ib-1").label("Settings").child(glyph(cx)))
                    .child(
                        IconButton::new("ib-2")
                            .label("Settings")
                            .emphasis(IconButtonEmphasis::Solid)
                            .child(glyph(cx)),
                    )
                    .child(
                        IconButton::new("ib-3")
                            .label("Settings")
                            .emphasis(IconButtonEmphasis::Outlined)
                            .child(glyph(cx)),
                    )
                    .child(
                        IconButton::new("ib-4")
                            .label("Settings")
                            .emphasis(IconButtonEmphasis::Ghost)
                            .child(glyph(cx)),
                    ),
            )
            .into_any_element()
    }

    pub(crate) fn badges(&self, cx: &App) -> AnyElement {
        let target = |cx: &App| {
            div()
                .size(px(32.))
                .rounded(px(6.))
                .bg(cx.theme().color_surface_sunken)
        };
        section("Badge: on a box, inline, tones and emphases", cx)
            .child(
                row()
                    .child(Badge::new("b-1").value("8").child(target(cx)))
                    .child(Badge::new("b-2").value("120").max(99.0).child(target(cx)))
                    .child(Badge::new("b-3").child(target(cx)))
                    .child(
                        Badge::new("b-4")
                            .value("New")
                            .tone(BadgeTone::Accent)
                            .placement(crate::helix::badge::BadgePlacement::Inline)
                            .child("Inbox"),
                    )
                    .child(
                        Badge::new("b-5")
                            .value("3")
                            .tone(BadgeTone::Danger)
                            .emphasis(BadgeEmphasis::Subtle)
                            .placement(crate::helix::badge::BadgePlacement::Inline)
                            .child("Alerts"),
                    )
                    .child(
                        Badge::new("b-6")
                            .value("12")
                            .tone(BadgeTone::Success)
                            .emphasis(BadgeEmphasis::Outlined)
                            .placement(crate::helix::badge::BadgePlacement::Inline)
                            .child("Done"),
                    ),
            )
            .into_any_element()
    }

    pub(crate) fn tags(&self, cx: &App) -> AnyElement {
        let tones = [
            (None, "Neutral"),
            (Some(TagTone::Primary), "Primary"),
            (Some(TagTone::Accent), "Accent"),
            (Some(TagTone::Success), "Success"),
            (Some(TagTone::Warning), "Warning"),
            (Some(TagTone::Danger), "Danger"),
        ];
        let mut lines = div().flex().flex_col().gap_2();
        for (emphasis, name) in [
            (None, "subtle"),
            (Some(TagEmphasis::Solid), "solid"),
            (Some(TagEmphasis::Outlined), "outlined"),
        ] {
            let mut line = row();
            for (tone, tone_name) in tones {
                let mut tag = Tag::new(gpui::SharedString::from(format!("tag-{name}-{tone_name}")))
                    .child(tone_name);
                if let Some(tone) = tone {
                    tag = tag.tone(tone);
                }
                if let Some(emphasis) = emphasis {
                    tag = tag.emphasis(emphasis);
                }
                line = line.child(tag);
            }
            lines = lines.child(line);
        }
        section("Tag: tones by emphasis", cx)
            .child(lines)
            .into_any_element()
    }

    pub(crate) fn cards(&self, cx: &App) -> AnyElement {
        let card = |id: &'static str, separation: Option<CardSeparation>, name: &str| {
            let mut card = Card::new(id)
                .header(div().text_size(px(15.)).child(format!("{name} card")))
                .child("A card holds one subject: a header, a body and a footer.")
                .footer(Button::new(gpui::SharedString::from(format!("{id}-action"))).child("Open"));
            if let Some(separation) = separation {
                card = card.separation(separation);
            }
            div().w(px(240.)).child(card)
        };
        section("Card: outlined, elevated, filled", cx)
            .child(
                row()
                    .items_start()
                    .child(card("card-1", None, "Outlined"))
                    .child(card("card-2", Some(CardSeparation::Elevated), "Elevated"))
                    .child(card("card-3", Some(CardSeparation::Filled), "Filled")),
            )
            .into_any_element()
    }

    pub(crate) fn dividers(&self, cx: &App) -> AnyElement {
        section("Divider: plain, with words, vertical", cx)
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap_3()
                    .w(px(480.))
                    .child(Divider::new("d-1"))
                    .child(Divider::new("d-2").child("or"))
                    .child(
                        row()
                            .h(px(24.))
                            .child("Left")
                            .child(Divider::new("d-3").orientation(DividerOrientation::Vertical))
                            .child("Right"),
                    ),
            )
            .into_any_element()
    }

    /// Three plain boxes for each of `count`, shaped as a button, a badge,
    /// and a tag are, with no state and no resolved values.
    pub(crate) fn plain(&self, count: usize, cx: &App) -> AnyElement {
        let theme = cx.theme();
        let mut grid = div().flex().flex_row().flex_wrap().gap_1();
        for index in 0..count {
            grid = grid
                .child(
                    div()
                        .id(("plain-button", index))
                        .flex()
                        .items_center()
                        .h(px(32.))
                        .px(px(12.))
                        .rounded(px(4.))
                        .border_1()
                        .border_color(theme.color_border)
                        .bg(theme.color_background)
                        .text_color(theme.color_foreground)
                        .child("Button"),
                )
                .child(
                    div()
                        .id(("plain-badge", index))
                        .relative()
                        .flex()
                        .child("Mail")
                        .child(
                            div()
                                .absolute()
                                .top(px(-4.))
                                .right(px(-4.))
                                .px(px(4.))
                                .rounded_full()
                                .bg(theme.color_primary)
                                .text_color(theme.color_foreground_on_primary)
                                .child("8"),
                        ),
                )
                .child(
                    div()
                        .id(("plain-tag", index))
                        .flex()
                        .items_center()
                        .h(px(24.))
                        .px(px(8.))
                        .rounded(px(4.))
                        .bg(theme.color_neutral_subtle)
                        .child("Tag"),
                );
        }
        grid.into_any_element()
    }

    pub(crate) fn bench(&self, count: usize) -> AnyElement {
        let mut grid = div().flex().flex_row().flex_wrap().gap_1();
        for index in 0..count {
            let tone = TONES[index % TONES.len()].0;
            let emphasis = EMPHASES[index % EMPHASES.len()].0;
            grid = grid
                .child(
                    Button::new(("bench-button", index))
                        .tone(tone)
                        .emphasis(emphasis)
                        .child("Button"),
                )
                .child(Badge::new(("bench-badge", index)).value("8").child("Mail"))
                .child(Tag::new(("bench-tag", index)).child("Tag"));
        }
        grid.into_any_element()
    }
}

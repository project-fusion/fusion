//! Draws Helix's own families, written as Rust by `helix system gpui` from
//! `helix/neutral`, in a GPUI window, and Acme's from the test fixture.
//!
//! `cargo run` opens the gallery in light mode, and `cargo run -- dark` in
//! dark mode. Tab moves focus between the buttons, and a press prints the
//! button and how it was pressed.
//!
//! - `selftest` presses Tab and Enter, then moves the pointer over a ghost
//!   button and presses it, a second apart, printing each step, and quits:
//!   `capture.sh` captures between the steps.
//! - `top` keeps the window above every other, so macOS keeps drawing its
//!   frames while another app is in front, as a capture needs.
//! - `reduce` sets GPUI's reduce-motion flag.
//! - `bench <count>` draws `count` buttons, badges and tags, asks for a new
//!   frame every frame, prints the frame times of 600 frames after a warm
//!   up, and quits. With `profile` built in, it prints how long each frame's
//!   draw took as well. `plain` draws hand-written boxes of the same shape.

mod acme;
mod derive;
mod helix;
mod runtime;

use std::time::Instant;

use gpui::prelude::*;
use gpui::{
    actions, div, px, size, AnyElement, App, Bounds, Context, FocusHandle, KeyBinding, Window,
    WindowBounds, WindowOptions,
};
use gpui_platform::application;

use helix::badge::{Badge, BadgeEmphasis, BadgeTone};
use helix::button::{Button, ButtonEmphasis, ButtonTone};
use helix::card::{Card, CardSeparation};
use helix::divider::{Divider, DividerOrientation};
use helix::icon_button::{IconButton, IconButtonEmphasis};
use helix::tag::{Tag, TagEmphasis, TagTone};
use helix::theme::{ActiveTheme as _, Theme};

actions!(spike, [Next, Previous]);

/// The window's one view.
struct Gallery {
    focus: FocusHandle,
    /// In `bench`, how many of each element to draw, and the frames seen.
    bench: Option<(usize, Vec<Instant>)>,
    /// Whether `bench` draws plain boxes written by hand in place of Helix's
    /// elements, to tell GPUI's own cost from the written code's.
    plain: bool,
}

const TONES: [(ButtonTone, &str); 4] = [
    (ButtonTone::Neutral, "Neutral"),
    (ButtonTone::Primary, "Primary"),
    (ButtonTone::Accent, "Accent"),
    (ButtonTone::Danger, "Danger"),
];

const EMPHASES: [(ButtonEmphasis, &str); 4] = [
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

fn pressed(name: &'static str) -> impl Fn(&helix::button::ButtonPressEvent, &mut Window, &mut App) {
    move |event, _, _| println!("pressed {name} with {}", event.pointer_type)
}

impl Gallery {
    fn buttons(&self, cx: &App) -> AnyElement {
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

    fn icon_buttons(&self, cx: &App) -> AnyElement {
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

    fn badges(&self, cx: &App) -> AnyElement {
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
                            .placement(helix::badge::BadgePlacement::Inline)
                            .child("Inbox"),
                    )
                    .child(
                        Badge::new("b-5")
                            .value("3")
                            .tone(BadgeTone::Danger)
                            .emphasis(BadgeEmphasis::Subtle)
                            .placement(helix::badge::BadgePlacement::Inline)
                            .child("Alerts"),
                    )
                    .child(
                        Badge::new("b-6")
                            .value("12")
                            .tone(BadgeTone::Success)
                            .emphasis(BadgeEmphasis::Outlined)
                            .placement(helix::badge::BadgePlacement::Inline)
                            .child("Done"),
                    ),
            )
            .into_any_element()
    }

    fn tags(&self, cx: &App) -> AnyElement {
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

    fn cards(&self, cx: &App) -> AnyElement {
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

    fn dividers(&self, cx: &App) -> AnyElement {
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
    fn plain(&self, count: usize, cx: &App) -> AnyElement {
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

    fn bench(&self, count: usize) -> AnyElement {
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

impl Render for Gallery {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = cx.theme().clone();
        let root = div()
            .id("gallery")
            .track_focus(&self.focus)
            .on_action(cx.listener(|_, _: &Next, window, cx| window.focus_next(cx)))
            .on_action(cx.listener(|_, _: &Previous, window, cx| window.focus_prev(cx)))
            .size_full()
            .bg(theme.color_background)
            .text_color(theme.color_foreground)
            .font_family(theme.font_sans.clone())
            .text_size(px(14.))
            .p_6()
            .flex()
            .flex_col()
            .gap_6()
            .overflow_y_scroll();
        if let Some((count, frames)) = &mut self.bench {
            frames.push(Instant::now());
            if frames.len() == 60 + 601 {
                let intervals: Vec<f64> = frames[60..]
                    .windows(2)
                    .map(|pair| (pair[1] - pair[0]).as_secs_f64() * 1000.0)
                    .collect();
                let mut sorted = intervals.clone();
                sorted.sort_by(f64::total_cmp);
                let mean = intervals.iter().sum::<f64>() / intervals.len() as f64;
                let at = |share: f64| sorted[((sorted.len() - 1) as f64 * share) as usize];
                println!(
                    "bench {count}: {} elements, 600 frames, mean {mean:.2} ms, p50 {:.2} ms, p95 {:.2} ms, p99 {:.2} ms, max {:.2} ms",
                    *count * 3,
                    at(0.5),
                    at(0.95),
                    at(0.99),
                    sorted[sorted.len() - 1]
                );
                #[cfg(feature = "profile")]
                {
                    let draws = window.frame_duration_snapshot().draw_duration_histogram;
                    let ms = |ns: u64| ns as f64 / 1_000_000.0;
                    println!(
                        "draw {count}: {} frames, mean {:.2} ms, p50 {:.2} ms, p95 {:.2} ms, p99 {:.2} ms, max {:.2} ms",
                        draws.len(),
                        draws.mean() / 1_000_000.0,
                        ms(draws.value_at_quantile(0.5)),
                        ms(draws.value_at_quantile(0.95)),
                        ms(draws.value_at_quantile(0.99)),
                        ms(draws.max())
                    );
                }
                cx.quit();
            }
            window.request_animation_frame();
            let count = *count;
            return if self.plain {
                root.child(self.plain(count, cx))
            } else {
                root.child(self.bench(count))
            };
        }
        root.child(self.buttons(cx))
            .child(self.icon_buttons(cx))
            .child(self.badges(cx))
            .child(self.tags(cx))
            .child(self.cards(cx))
            .child(self.dividers(cx))
    }
}

/// Drives the window as a person would, printing each step, so a capture
/// taken between the steps shows what each one drew: Tab to the first
/// button, Enter on it, then the pointer over a ghost button, pressed, and
/// released, then quits. The steps are a second apart, with the first at two
/// seconds.
fn drive(window: &mut Window, cx: &mut App) {
    use gpui::{
        Keystroke, Modifiers, MouseButton, MouseDownEvent, MouseMoveEvent, MouseUpEvent,
        PlatformInput,
    };
    /* A key down and up, as a person presses one: GPUI clicks a focused
       element when Enter or Space comes up after it went down. */
    fn press(window: &mut Window, cx: &mut App, key: &'static str) {
        let keystroke = Keystroke::parse(key).expect("a key");
        window.dispatch_keystroke(keystroke.clone(), cx);
        let _ = window.dispatch_event(
            PlatformInput::KeyUp(gpui::KeyUpEvent { keystroke }),
            cx,
        );
    }
    /* "Ghost Primary", the second button of the ghost row, in window points. */
    let ghost = gpui::point(px(214.), px(219.));
    let steps: Vec<(&'static str, Box<dyn Fn(&mut Window, &mut App)>)> = vec![
        (
            "tab: focus moves to the first button by key",
            Box::new(|window, cx| {
                press(window, cx, "tab");
            }),
        ),
        (
            "enter: the focused button is pressed",
            Box::new(|window, cx| {
                press(window, cx, "enter");
            }),
        ),
        (
            "the pointer moves over Ghost Primary",
            Box::new(move |window, cx| {
                let _ = window.dispatch_event(
                    PlatformInput::MouseMove(MouseMoveEvent {
                        position: ghost,
                        pressed_button: None,
                        modifiers: Modifiers::default(),
                    }),
                    cx,
                );
            }),
        ),
        (
            "the pointer presses Ghost Primary",
            Box::new(move |window, cx| {
                let _ = window.dispatch_event(
                    PlatformInput::MouseDown(MouseDownEvent {
                        button: MouseButton::Left,
                        position: ghost,
                        modifiers: Modifiers::default(),
                        click_count: 1,
                        first_mouse: false,
                    }),
                    cx,
                );
            }),
        ),
        (
            "the pointer releases Ghost Primary",
            Box::new(move |window, cx| {
                let _ = window.dispatch_event(
                    PlatformInput::MouseUp(MouseUpEvent {
                        button: MouseButton::Left,
                        position: ghost,
                        modifiers: Modifiers::default(),
                        click_count: 1,
                    }),
                    cx,
                );
            }),
        ),
    ];
    window
        .spawn(cx, async move |cx| {
            cx.background_executor()
                .timer(std::time::Duration::from_secs(2))
                .await;
            for (said, step) in steps {
                println!("step: {said}");
                let _ = cx.update(|window, cx| step(window, cx));
                cx.background_executor()
                    .timer(std::time::Duration::from_secs(1))
                    .await;
            }
            let _ = cx.update(|_, cx| cx.quit());
        })
        .detach();
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let dark = args.iter().any(|one| one == "dark");
    let top = args.iter().any(|one| one == "top");
    let reduce = args.iter().any(|one| one == "reduce");
    let bench = args
        .iter()
        .position(|one| one == "bench")
        .and_then(|at| args.get(at + 1))
        .and_then(|count| count.parse::<usize>().ok());
    let plain = args.iter().any(|one| one == "plain");
    let selftest = args.iter().any(|one| one == "selftest");
    let started = Instant::now();
    application().run(move |cx: &mut App| {
        let theme = if dark { Theme::dark(cx) } else { Theme::light(cx) };
        cx.set_global(theme);
        cx.set_reduce_motion(reduce);
        cx.bind_keys([
            KeyBinding::new("tab", Next, None),
            KeyBinding::new("shift-tab", Previous, None),
        ]);
        let bounds = Bounds::new(gpui::point(px(40.), px(60.)), size(px(1200.), px(1000.)));
        let window = cx
            .open_window(
                WindowOptions {
                    window_bounds: Some(WindowBounds::Windowed(bounds)),
                    kind: if top {
                        gpui::WindowKind::PopUp
                    } else {
                        gpui::WindowKind::Normal
                    },
                    titlebar: Some(gpui::TitlebarOptions {
                        title: Some("Helix on GPUI".into()),
                        ..Default::default()
                    }),
                    ..Default::default()
                },
                |window, cx| {
                    if selftest {
                        drive(window, cx);
                    }
                    cx.new(|cx| {
                        let focus = cx.focus_handle();
                        window.focus(&focus, cx);
                        Gallery {
                            focus,
                            bench: bench.map(|count| (count, Vec::new())),
                            plain,
                        }
                    })
                },
            )
            .expect("the window opens");
        let _ = window;
        eprintln!("first window open after {:?}", started.elapsed());
        cx.activate(true);
    });
}

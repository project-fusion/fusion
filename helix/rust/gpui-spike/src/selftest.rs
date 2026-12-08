//! `selftest`: the window driven as a person would drive it.

use gpui::{px, App, Window};

/// Drives the window as a person would, printing each step, so a capture
/// taken between the steps shows what each one drew: Tab to the first
/// button, Enter on it, then the pointer over a ghost button, pressed, and
/// released, then quits. The steps are a second apart, with the first at two
/// seconds.
pub(crate) fn drive(window: &mut Window, cx: &mut App) {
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

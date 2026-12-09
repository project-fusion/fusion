//! The transition driver: a color eased toward its new value each frame,
//! along the token's cubic Bézier curve.

use std::time::{Duration, Instant};

use gpui::{App, ElementId, Hsla, Window};

use super::mix_srgb;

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

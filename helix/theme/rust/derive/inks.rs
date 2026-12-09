//! The neutral inks: the text on the page, the quiet text beside it, and the
//! line that separates a surface from what is behind it.
//!
//! Three lines in the TypeScript and a phase all the same, because each one
//! answers to a different target and the reason for each target is the whole of
//! what this phase decides.

use crate::derive::solve::solve_against;
use crate::derive::surfaces::Surfaces;
use crate::derive::Cast;
use crate::intent::Scheme;
use crate::model::{ROW_WASHES, WELL};
use crate::oklch::{
    fit_to_gamut, laid_over, lightness_for_contrast, shipped_contrast_ratio, Oklch, CONTRAST_STEPS,
    GAMUT_STEPS,
};

/// What the page is written in.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct NeutralInks {
    /// The line between a surface and its neighbor.
    pub border: Oklch,
    /// Body text.
    pub foreground: Oklch,
    /// Text that is deliberately quieter and still has to be read.
    pub muted: Oklch,
}

/// Solves the three against the page ladder, and the two a field is written in
/// against its well on each rung as well.
///
/// **`foreground` is the strongest ink the neutral has**, its end on the side
/// away from the page: black on a light page, white on a dark one, which is
/// what the shipped stylesheet writes, `neutral-1000` and `neutral-0`. It was
/// solved at 1.6 times the target, which aims at a ratio and lands on a gray:
/// from `brand: '#2358e8'` and the default 4.5, `#4c5057` in light and
/// `#a2a5ad` in dark, and every heading on the page read as muted (#422). A
/// reader expects body text to be the darkest thing the theme writes, and the
/// target is a floor, which is what `muted` answers to.
///
/// **Two figures, and the TypeScript recorded a reason for neither.** `muted`
/// is solved at the target exactly, and `border` at a fixed figure against the
/// page alone rather than against the ladder (`border_target`), so what follows
/// is a reading rather than a record.
///
/// `muted` is the quietest thing that still has to be read, so it is the ink
/// that answers to `contrastTarget`, and body text standing well clear of the
/// floor is what leaves somewhere quieter to stand. That much is consistent
/// with #124, which measured the readable range as holding one quiet step and
/// not two, and is recorded in the model's `NOT_EMITTED`. `border` is neither
/// text nor a control boundary, so no WCAG figure applies to it at all, which
/// is presumably why its figure is a number rather than a citation: the three places
/// this engine *does* cite one all say 3:1 under 1.4.11 and say so out loud.
///
/// The numbers themselves are asserted against the oracle, so a reader who
/// disagrees with the reading can still rely on the behavior.
///
/// The inverse pair still solves its ink at 1.6 times the target, which is
/// what the shipped stylesheet's `neutral-50` on `neutral-900` comes to.
///
/// **A field's well is laid in the foreground**, so the foreground is chosen
/// first and the wells are made from it: a field's quiet text is solved against
/// the color the stylesheet will paint behind it, and a theme whose foreground
/// changes moves its wells with it. A row's hover, selected, and press washes
/// are laid in it the same way, at the strength the scheme paints.
///
/// **The tints are grounds of their own**, a selected row's `primary-subtle`
/// and `accent-subtle`, and a field on one fills its well over the tint. They
/// come from the emphasis phase, which is solved first and needs nothing from
/// this one.
#[must_use]
pub fn neutral_inks(
    surfaces: Surfaces,
    neutral: Cast,
    scheme: Scheme,
    tints: [Oklch; 2],
    contrast_target: f64,
) -> NeutralInks {
    let grounds = Grounds {
        ladder: surfaces.solved_against(),
        scheme,
        tints: tints.map(|tint| fit_to_gamut(tint, GAMUT_STEPS)),
    };
    let foreground = strongest(&grounds, neutral);
    NeutralInks {
        border: lightness_for_contrast(
            neutral.chroma,
            neutral.hue,
            surfaces.background(),
            border_target(scheme),
            None,
            CONTRAST_STEPS,
        ),
        foreground,
        muted: solve_against(&grounds.under(foreground), neutral, contrast_target),
    }
}

/// What `border` is solved to against the page.
///
/// **Both are the token's figures**, so a generated theme draws the line Helix
/// itself draws. This solved a flat 1.4 in both schemes, and each scheme came
/// out a different line from the stylesheet's.
///
/// Dark: the stylesheet's `color-border` is `neutral-700` mixed 90 percent
/// into `neutral-800`, #333, which stands 1.66:1 on the black page (#728). At
/// 1.4 this wrote #272727, the line #728 replaced because two reviews found
/// dark screens with no visible edges.
///
/// Light: the stylesheet mixes `neutral-300` 60 percent into `neutral-200`,
/// oklch 0.93, #e8e8e8, which stands 1.225:1 on white. At 1.4 this wrote
/// #d9d9d9, a heavier line than every Helix page draws, and the owner chose
/// Helix's own (December 9, 2026). 1.22 lands on #e8e8e8: #e7e7e7 is 1.236 and
/// #e9e9e9 is 1.214, so the figure sits between the line it means and the next
/// lighter one.
fn border_target(scheme: Scheme) -> f64 {
    match scheme {
        Scheme::Dark => 1.66,
        Scheme::Light => 1.22,
    }
}

/// What the neutral inks are written on, before the foreground that washes
/// some of it is chosen.
struct Grounds {
    /// The grounds the ladder is solved against, fitted.
    ladder: [Oklch; 5],
    scheme: Scheme,
    /// `primary-subtle` and `accent-subtle`, fitted.
    tints: [Oklch; 2],
}

impl Grounds {
    /// Every ground a neutral ink lands on once `foreground` washes them: the
    /// ladder, the well over each rung, each row wash over each rung, the
    /// tints, and the well over each tint.
    ///
    /// **In the order the model added them**, the ladder and its wells first:
    /// a tie keeps the earlier candidate, so the order is part of the answer.
    ///
    /// **The row washes are the hover, the selected, and the press**, in that
    /// order. The press is the strongest of the three and is what decides the
    /// quiet ink: in dark on the overlay, the lightest rung, and in light on
    /// the sunken surface, the darkest.
    fn under(&self, foreground: Oklch) -> Vec<Oklch> {
        let washed = |percent: u8, grounds: &[Oklch]| -> Vec<Oklch> {
            grounds
                .iter()
                .map(|ground| laid_over(foreground, percent, *ground))
                .collect()
        };
        let well = WELL.percent(self.scheme);
        let mut grounds = self.ladder.to_vec();
        grounds.extend(washed(well, &self.ladder));
        for wash in ROW_WASHES {
            grounds.extend(washed(wash.percent(self.scheme), &self.ladder));
        }
        grounds.extend(self.tints);
        grounds.extend(washed(well, &self.tints));
        grounds
    }
}

/// Black or white, whichever stands further from every ground and from the
/// washes it would lay over them, judged by the worst of them as
/// `solve_against` judges its candidates.
fn strongest(grounds: &Grounds, neutral: Cast) -> Oklch {
    let worst = |ink: Oklch| {
        grounds
            .under(ink)
            .into_iter()
            .map(|ground| shipped_contrast_ratio(ink, ground))
            .fold(f64::INFINITY, f64::min)
    };
    /* No chroma at either end, where there is none to show: a cast at
    lightness 0 or 1 is outside the gamut, and fitting it takes the chroma off
    anyway. The hue is kept only so the value reads as the neutral's. */
    let end = |lightness| Oklch {
        chroma: 0.0,
        hue: neutral.hue,
        lightness,
    };
    let darkest = end(0.0);
    let lightest = end(1.0);
    if worst(darkest) >= worst(lightest) {
        darkest
    } else {
        lightest
    }
}

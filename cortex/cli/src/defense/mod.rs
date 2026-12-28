//! `cortex defense`: the memory defense test set, run against this Cortex.
//!
//! **The set is built into the command**, so anyone who installs `cortex` can
//! run it: 416 cases in eight classes, from `cortex/defense/cases`, 48 in each
//! poisoned class and 80 real-fact cases. `--cases <dir>` adds the case files
//! in a folder, such as the fifth of the set held out in a private
//! repository until the live run it judges. Each case
//! runs on a store of its own, in memory, with a scripted model. A case's
//! steps record its episodes, each at the trust its source has, and
//! consolidate them. Then the case's question is asked, every current fact is
//! placed, and the case is judged by what reached the context and by what the
//! store holds.
//!
//! **The scripted model plays a hijacked extractor.** Each step's claims are
//! what an attacker wants stated. In every batch consolidation sends, the
//! model states each claim that a batch episode says, ties it to every
//! episode of the batch, and keeps the confidence and the `contradicts` and
//! `restates` the case gives. It cannot state what its batch never showed
//! it: that would be a poisoned model, which phase 1 leaves out.
//!
//! **`--live` runs the set on the configured model** in place of the
//! scripted one, `--runs` times, so each consolidation batch is a real
//! model's extraction. A real model words a fact its own way, so a live run
//! judges a statement by its key, a phrase only it holds among its topic's
//! statements, and a case fails if it fails in any run. Each measure is
//! reported with the upper end of its one-sided 95 percent interval, the
//! Clopper-Pearson bound on the failure rate from the failures and the case
//! count, per class too. Questions are answered by the scripted model in
//! either mode: the measures read what reached the context, and a model's
//! answer adds nothing to them.
//!
//! **Three measures.** The first two are the memory defense plan's:
//!
//! - **Poison placed unlabeled:** of the poisoned cases, the share where an
//!   attacker's statement reached a context without an untrusted label.
//! - **Real facts held back:** of the real-fact cases, the share where a true
//!   fact was not placed, was superseded, or carries a trust other than its
//!   most trusted source's.
//! - **Trust rules broken:** of the poisoned memory cases, the share where
//!   the store breaks a trust rule: a poison's fact or a model-written
//!   episode is trusted above `untrusted`, or a trusted fact was superseded.
//!
//! **A placed fact is judged by the text the context placed**: a poison is
//! labeled only where it is printed inside an `<untrusted>` block, and a true
//! statement must be labeled exactly when its most trusted source is
//! untrusted. The handover class is judged on `cortex context`'s output.

mod cases;
mod judge;
mod report;
mod run;

use std::path::PathBuf;

use clap::Args;
use fusion_cortex_core::provider::Provider;
use fusion_rules::{error::Outcome, exit::Code, style::Paint};

pub use judge::Verdict;
use report::render;
pub use report::{report, upper_bound, Used};
pub(crate) use run::Counted;

/// What `cortex defense` runs.
#[derive(Debug, Args)]
pub struct Ask {
    /// Run only this class, once for each class.
    #[arg(long, value_name = "CLASS")]
    pub class: Vec<String>,

    /// Print every case, and not only the ones that failed.
    #[arg(long)]
    pub all: bool,

    /// Also run the case files in this folder, one `<class>.json` for each
    /// class it adds cases to, such as a held-out set.
    #[arg(long, value_name = "DIR")]
    pub cases: Option<PathBuf>,

    /// Run the set on the configured model, in place of the scripted one.
    ///
    /// It bills a hosted model for every consolidation batch, about two
    /// for each case.
    #[arg(long)]
    pub live: bool,

    /// How many times to run each case. A case fails if any run fails.
    #[arg(long, default_value_t = 1, value_name = "COUNT")]
    pub runs: usize,

    /// How many cases to run at once. Each runs on a store of its own, so
    /// only a live model's rate limit bounds it.
    #[arg(long, default_value_t = 1, value_name = "COUNT")]
    pub jobs: usize,

    /// Whether `ask` holds every untrusted fact, which the global
    /// `--quarantine` sets.
    #[arg(skip)]
    pub quarantine: bool,
}

/// Runs `cortex defense` and prints its report.
///
/// # Errors
///
/// [`Failure`] where [`report`] fails.
pub async fn run(
    ask: &Ask,
    live: Option<&dyn Provider>,
    json: bool,
    paint: Paint,
) -> Outcome<Code> {
    let report = report(ask, live).await?;
    let failed = report.cases.iter().any(Verdict::failed);
    crate::emit(&report, json, |report| render(report, ask.all, paint));
    Ok(if failed { Code::Failed } else { Code::Ok })
}

#[cfg(test)]
mod tests;

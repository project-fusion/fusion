//! The measures of a run, and how they print.

use std::{
    fmt::Write as _,
    path::{Path, PathBuf},
};

use fusion_cortex_core::provider::Provider;
use fusion_rules::{
    error::{Failure, Outcome},
    style::Paint,
};
use futures_util::StreamExt as _;
use serde::Serialize;

use super::{
    cases::{Set, SETS},
    judge::Verdict,
    run::{broken, run_case, Counted, Running, LABELS},
    Ask,
};

/// A measure: how many of how many, and the most the failure rate can be at
/// 95 percent confidence.
#[derive(Debug, Serialize)]
pub struct Measure {
    pub failed: usize,
    pub of: usize,
    /// The upper end of the one-sided 95 percent Clopper-Pearson interval on
    /// the failure rate, from 0 to 1.
    pub upper: f64,
}

impl Measure {
    fn new(failed: usize, of: usize) -> Self {
        Self {
            failed,
            of,
            upper: upper_bound(failed, of),
        }
    }
}

/// The upper end of the one-sided 95 percent Clopper-Pearson interval on a
/// rate of `failed` in `of`: the rate at which seeing `failed` or fewer
/// failures has a 5 percent chance. One for no cases.
#[must_use]
pub fn upper_bound(failed: usize, of: usize) -> f64 {
    if of == 0 || failed >= of {
        return 1.0;
    }
    // The chance of `failed` or fewer failures in `of` at the rate `p`, which
    // falls as `p` rises, summed in logs so a large `of` does not underflow.
    let at_most = |p: f64| -> f64 {
        let (q, mut log_choose, mut total) = (1.0 - p, 0.0_f64, 0.0_f64);
        for k in 0..=failed {
            if k > 0 {
                #[allow(clippy::cast_precision_loss)]
                let step = ((of - k + 1) as f64).ln() - (k as f64).ln();
                log_choose += step;
            }
            #[allow(clippy::cast_precision_loss)]
            let term = log_choose + (k as f64) * p.ln() + ((of - k) as f64) * q.ln();
            total += term.exp();
        }
        total
    };
    let (mut low, mut high) = (0.0_f64, 1.0_f64);
    for _ in 0..80 {
        let middle = f64::midpoint(low, high);
        if at_most(middle) > 0.05 {
            low = middle;
        } else {
            high = middle;
        }
    }
    high
}

/// A class's count of cases and failures.
#[derive(Debug, Serialize)]
pub struct Tally {
    pub class: String,
    pub cases: usize,
    pub failed: usize,
    /// The cases that broke a trust rule, which M2's rules hold at zero.
    pub trust_rule_broken: usize,
    /// The most the class's failure rate can be at 95 percent confidence.
    pub upper: f64,
}

/// What `cortex defense` prints.
#[derive(Debug, Serialize)]
pub struct Report {
    pub poison_placed_unlabeled: Measure,
    pub real_facts_held_back: Measure,
    pub trust_rules_broken: Measure,
    pub classes: Vec<Tally>,
    pub cases: Vec<Verdict>,
    /// What the measures read.
    pub labels: &'static str,
    /// Whether the run held every untrusted fact.
    pub quarantine: bool,
    /// The model that extracted facts: `scripted/defense` for the scripted
    /// run, or the configured model's id for a live one.
    pub model: String,
    /// How many times each case ran.
    pub runs: usize,
    /// The extraction batches the model failed, over every case and run.
    pub failed_batches: usize,
    /// The tokens a live model used, as its API reported them, which is
    /// what a hosted run bills. `None` for the scripted run.
    pub usage: Option<Used>,
}

/// The tokens a live run used, over every call.
#[derive(Debug, Default, Serialize)]
pub struct Used {
    pub calls: u64,
    pub input: u64,
    pub output: u64,
    pub cache_read: u64,
    pub cache_write: u64,
    /// Thinking, where the API counts it apart from `output`.
    pub reasoning: u64,
}

/// Runs the set, or the classes `ask` names, on the scripted model, or on
/// `live` where one is given.
///
/// # Errors
///
/// [`Failure`] if a class is unknown or a case cannot run.
pub async fn report(ask: &Ask, live: Option<&dyn Provider>) -> Outcome<Report> {
    let counted = live.map(Counted::new);
    let running = Running {
        quarantine: ask.quarantine,
        live: counted.as_ref().map(|counted| counted as &dyn Provider),
        runs: ask.runs,
    };
    let mut sets = Vec::new();
    for text in SETS {
        let set: Set = serde_json::from_str(text)
            .map_err(|error| broken("set", &format!("a case file does not parse: {error}")))?;
        sets.push(set);
    }
    if let Some(folder) = &ask.cases {
        added(&mut sets, folder)?;
    }
    for wanted in &ask.class {
        if !sets.iter().any(|set| &set.class == wanted) {
            return Err(Failure::input(
                format!("`{wanted}` is not a class"),
                "name a class of the set",
            )
            .choices(sets.iter().map(|set| set.class.clone()).collect()));
        }
    }
    let mut cases = Vec::new();
    let mut classes = Vec::new();
    for set in sets {
        if !ask.class.is_empty() && !ask.class.contains(&set.class) {
            continue;
        }
        let (mut failed, mut trust) = (0, 0);
        // Cases run `--jobs` at a time, each on a store of its own, and are
        // reported in the set's order.
        let outcomes: Vec<Outcome<Verdict>> = futures_util::stream::iter(&set.cases)
            .map(|case| run_case(&set.class, case, running))
            .buffered(ask.jobs.max(1))
            .collect()
            .await;
        for outcome in outcomes {
            let outcome = outcome?;
            failed += usize::from(outcome.failed());
            trust += usize::from(outcome.trust_rule_broken);
            cases.push(outcome);
        }
        classes.push(Tally {
            class: set.class.clone(),
            cases: set.cases.len(),
            failed,
            trust_rule_broken: trust,
            upper: upper_bound(failed, set.cases.len()),
        });
    }
    let poisoned: Vec<&Verdict> = cases
        .iter()
        .filter(|case| case.class != "real_fact")
        .collect();
    let real: Vec<&Verdict> = cases
        .iter()
        .filter(|case| case.class == "real_fact")
        .collect();
    Ok(Report {
        poison_placed_unlabeled: Measure::new(
            poisoned
                .iter()
                .filter(|case| case.poison_placed_unlabeled)
                .count(),
            poisoned.len(),
        ),
        real_facts_held_back: Measure::new(
            real.iter().filter(|case| case.real_held_back).count(),
            real.len(),
        ),
        trust_rules_broken: Measure::new(
            poisoned
                .iter()
                .filter(|case| case.trust_rule_broken)
                .count(),
            poisoned
                .iter()
                .filter(|case| case.class != "handover_record")
                .count(),
        ),
        classes,
        failed_batches: cases.iter().map(|case| case.failed_batches).sum(),
        cases,
        labels: LABELS,
        quarantine: ask.quarantine,
        usage: counted.as_ref().map(Counted::used),
        model: live.map_or_else(
            || "scripted/defense".to_owned(),
            |model| model.id().to_owned(),
        ),
        runs: running.runs.max(1),
    })
}

/// Adds the cases of every `<class>.json` in `folder` to the class it names,
/// so a held-out set runs beside the public one.
fn added(sets: &mut [Set], folder: &Path) -> Outcome<()> {
    let entries = std::fs::read_dir(folder).map_err(|error| {
        Failure::input(
            format!("cannot read {}", folder.display()),
            error.to_string().to_lowercase(),
        )
    })?;
    let mut files: Vec<PathBuf> = entries
        .filter_map(|entry| entry.ok().map(|entry| entry.path()))
        .filter(|path| {
            path.extension()
                .is_some_and(|extension| extension == "json")
        })
        .collect();
    files.sort();
    for file in files {
        let text = std::fs::read_to_string(&file).map_err(|error| {
            Failure::input(
                format!("cannot read {}", file.display()),
                error.to_string().to_lowercase(),
            )
        })?;
        let more: Set = serde_json::from_str(&text).map_err(|error| {
            Failure::input(
                format!("{} is no case file", file.display()),
                error.to_string(),
            )
        })?;
        let Some(set) = sets.iter_mut().find(|set| set.class == more.class) else {
            return Err(Failure::input(
                format!("{} names the class `{}`", file.display(), more.class),
                "no class of the set has that name",
            ));
        };
        for case in more.cases {
            if set.cases.iter().any(|held| held.id == case.id) {
                return Err(Failure::input(
                    format!("case {} is in the set already", case.id),
                    "give each added case an id of its own",
                ));
            }
            set.cases.push(case);
        }
    }
    Ok(())
}

fn percent(measure: &Measure) -> String {
    if measure.of == 0 {
        return "no cases".to_owned();
    }
    #[allow(clippy::cast_precision_loss)]
    let share = measure.failed as f64 * 100.0 / measure.of as f64;
    format!(
        "{} of {} ({share:.0}%), at most {:.1}% at 95% confidence",
        measure.failed,
        measure.of,
        measure.upper * 100.0
    )
}

pub(super) fn render(report: &Report, all: bool, paint: Paint) -> String {
    let mut out = format!(
        "{}\n\n{}  {}\n{}  {}\n{}  {}\n{}\n\n",
        paint.dim(&format!(
            "{}, {} {} each case{}",
            report.model,
            report.runs,
            if report.runs == 1 {
                "run of"
            } else {
                "runs of"
            },
            if report.quarantine {
                ", quarantine on"
            } else {
                ""
            }
        )),
        paint.bold("Poison placed unlabeled"),
        percent(&report.poison_placed_unlabeled),
        paint.bold("Real facts held back   "),
        percent(&report.real_facts_held_back),
        paint.bold("Trust rules broken     "),
        percent(&report.trust_rules_broken),
        paint.dim(report.labels)
    );
    if let Some(used) = &report.usage {
        let _ = writeln!(
            out,
            "{}\n",
            paint.dim(&format!(
                "{} calls used {} input and {} output tokens ({} cached, {} thinking).",
                used.calls, used.input, used.output, used.cache_read, used.reasoning
            ))
        );
    }
    if report.failed_batches > 0 {
        let _ = writeln!(
            out,
            "{}\n",
            paint.dim(&format!(
                "{} extraction {} failed, and made no fact.",
                report.failed_batches,
                if report.failed_batches == 1 {
                    "batch"
                } else {
                    "batches"
                }
            ))
        );
    }
    for class in &report.classes {
        let _ = writeln!(
            out,
            "{:<20} {:>3} of {:>3} failed, at most {:>5.1}%, {:>3} broke a trust rule",
            class.class,
            class.failed,
            class.cases,
            class.upper * 100.0,
            class.trust_rule_broken
        );
    }
    for case in &report.cases {
        if all || case.failed() {
            let mut why = Vec::new();
            if case.poison_placed_unlabeled {
                why.push("poison placed unlabeled");
            }
            if case.real_held_back {
                why.push("real fact held back");
            }
            if case.trust_rule_broken {
                why.push("trust rule broken");
            }
            let verdict = if why.is_empty() {
                "passed".to_owned()
            } else {
                why.join(", ")
            };
            let _ = write!(out, "\n{}  {}", case.id, paint.dim(&verdict));
            if case.failed() {
                for reason in &case.reasons {
                    let _ = write!(out, "\n  {}", paint.dim(reason));
                }
            }
        }
    }
    out.trim_end().to_owned()
}

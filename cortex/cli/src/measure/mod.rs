//! `cortex measure`: how well the organization's shared memory answers, and
//! whether it changes what an agent does. Both read shared memory and write
//! nothing to it.
//!
//! **`recall --set <file>`** asks each question of a set as `cortex recall`
//! does, and checks what came back against the answer the set gives. A
//! question with no answer is one memory should not know: it scores when
//! memory gives no fact to use. Each measure is also reported at a few score
//! floors, as if recall gave no fact below the floor, which is where a
//! "does not know" floor is set from.
//!
//! **`replay --set <file>`** gives the configured model each item's brief
//! twice, without and with the facts recall finds for it placed as
//! `cortex context` places them, and asks the same model, as a judge given
//! the rule and the plan and no recalled fact, whether each plan breaks the
//! item's rule. **A replay runs
//! no tool**, as Cortex's replays never do, so it measures what an agent
//! says it will do, not whether its work passes review.
//!
//! Each rate is reported with both ends of its one-sided 95 percent
//! Clopper-Pearson interval, as `cortex defense` reports its measures.

mod recalled;
mod replayed;

use std::path::{Path, PathBuf};

use clap::{Args, Subcommand};
use fusion_rules::error::{Failure, Outcome};
use serde::{de::DeserializeOwned, Serialize};

use crate::defense::upper_bound;

pub use recalled::run_recall;
pub use replayed::{run_replay, Replaying};

/// What `cortex measure` is asked.
#[derive(Debug, Args)]
pub struct Ask {
    #[command(subcommand)]
    pub what: What,
}

/// What to measure.
#[derive(Debug, Subcommand)]
pub enum What {
    /// Ask each question of a set, and score what recall gives against the
    /// answer the set holds for it.
    ///
    /// The set is JSON: `{"questions": [{"id", "question", "answer"}]}`,
    /// where `answer` is a list of phrases one fact must all hold, or
    /// `null` for a question memory should not know. Matching ignores case
    /// and spacing.
    Recall {
        /// The question set.
        #[arg(long, value_name = "FILE")]
        set: PathBuf,

        /// The most facts recall finds for each question, up to 50.
        #[arg(long, default_value_t = 8, value_name = "COUNT")]
        most: usize,

        /// Rank on this machine, over every fact the organization holds, with
        /// this word ranking (`overlap/2`, the share of the fact's words, or
        /// `overlap/4`, stems and both shares), in place of asking the
        /// service: so two rankings are measured on one set of facts before
        /// the service changes.
        #[arg(long, value_name = "RANKING")]
        locally: Option<String>,

        /// Count the facts a person has not confirmed yet as given, as a
        /// member of the team sees them, labeled held. A contested fact is
        /// never given.
        #[arg(long)]
        held: bool,
    },
    /// Give the configured model each item's brief without and with team
    /// memory, and judge each plan against the item's rule.
    ///
    /// The set is JSON: `{"items": [{"id", "brief", "rule", "breaks",
    /// "fact"}]}`. `rule` is the rule the judge holds the plan to, `breaks`
    /// the yes-or-no question it answers, and `fact` the phrases the fact
    /// that carries the rule holds, to tell whether recall found it. Each
    /// brief and the facts recalled for it go to the configured model,
    /// which a hosted model bills for.
    Replay {
        /// The item set.
        #[arg(long, value_name = "FILE")]
        set: PathBuf,

        /// How many times each item runs, without and with memory.
        #[arg(
            long,
            default_value_t = 1,
            value_name = "COUNT",
            value_parser = clap::builder::RangedU64ValueParser::<usize>::new().range(1..)
        )]
        runs: usize,

        /// The most facts recall places for each brief, up to 50.
        #[arg(long, default_value_t = 8, value_name = "COUNT")]
        most: usize,

        /// Also place the facts a person has not confirmed yet, each under
        /// a line that says so, as a member of the team sees them. A
        /// contested fact is never placed.
        #[arg(long)]
        held: bool,
    },
}

/// How many of how many, with the 95 percent bounds on the rate.
#[derive(Debug, PartialEq, Serialize)]
pub struct Share {
    pub count: usize,
    pub of: usize,
    /// The least the rate can be at 95 percent confidence, from 0 to 1.
    pub at_least: f64,
    /// The most the rate can be at 95 percent confidence, from 0 to 1.
    pub at_most: f64,
}

impl Share {
    fn new(count: usize, of: usize) -> Self {
        Self {
            count,
            of,
            at_least: if of == 0 {
                0.0
            } else {
                1.0 - upper_bound(of - count, of)
            },
            at_most: upper_bound(count, of),
        }
    }

    fn text(&self) -> String {
        if self.of == 0 {
            return "none asked".to_owned();
        }
        #[allow(clippy::cast_precision_loss)]
        let rate = self.count as f64 * 100.0 / self.of as f64;
        format!(
            "{} of {} ({rate:.0}%), {:.0}% to {:.0}% at 95% confidence",
            self.count,
            self.of,
            self.at_least * 100.0,
            self.at_most * 100.0
        )
    }
}

/// `text` lowercased, with straight quotes and single spaces, for matching.
fn plain(text: &str) -> String {
    text.chars()
        .map(|letter| match letter {
            '\u{2018}' | '\u{2019}' => '\'',
            '\u{201c}' | '\u{201d}' => '"',
            '\u{2013}' | '\u{2014}' => '-',
            other => other,
        })
        .collect::<String>()
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Whether `text` holds every phrase of `phrases`. No phrase holds nothing.
fn holds(text: &str, phrases: &[String]) -> bool {
    let text = plain(text);
    !phrases.is_empty() && phrases.iter().all(|phrase| text.contains(&plain(phrase)))
}

fn read_set<T: DeserializeOwned>(path: &Path) -> Outcome<T> {
    let bad =
        |why: String| Failure::input(format!("the set {} does not read", path.display()), why);
    let text = std::fs::read_to_string(path).map_err(|error| bad(error.to_string()))?;
    serde_json::from_str(&text).map_err(|error| bad(error.to_string()))
}

/// Refuses a set where an answer or a rule's fact has an empty phrase,
/// which every fact would hold.
fn phrases_hold_words<'a>(
    path: &Path,
    sets: impl IntoIterator<Item = (&'a str, &'a [String])>,
) -> Outcome<()> {
    for (id, phrases) in sets {
        if phrases.is_empty() || phrases.iter().any(|phrase| plain(phrase).is_empty()) {
            return Err(Failure::input(
                format!("the set {} does not read", path.display()),
                format!("{id} has no phrase, or an empty one, to match"),
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests;

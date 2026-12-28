//! `cortex trace`: a trace's record as a file, and the check of one.
//!
//! **The check is for someone other than the person whose record it is.** It
//! runs on their computer, over a file they were given, and it proves only
//! what a head they hold themselves covers. [`fusion_cortex_trace::chain`]
//! says how.

use std::{fmt::Write as _, ops::RangeInclusive, path::PathBuf};

use fusion_cortex_core::Id;
use fusion_cortex_trace::chain::{Checked, Record, Witnessed};
use fusion_rules::{
    error::{Failure, Outcome},
    exit::Code,
    style::Paint,
};

use crate::{
    memory::Memory,
    render::{date, line, plural},
};

/// What `cortex trace` is asked.
#[derive(Debug, clap::Args)]
pub struct Ask {
    #[command(subcommand)]
    pub what: What,
}

#[derive(Debug, clap::Subcommand)]
pub enum What {
    /// Print a trace's steps and its chain, for someone else to check.
    ///
    /// Prints JSON Lines: the trace, each link of its chain, and each step
    /// as it is stored. It holds the whole text of every step: what was
    /// read, what each command printed, and what the model answered.
    Export {
        /// The trace's id, as `cortex ask --json` prints it.
        trace: String,
    },
    /// Check a trace's file against heads you hold.
    ///
    /// Says how many steps are unchanged since a head was witnessed, and names
    /// each one that was changed, is not in the file, or has nothing to prove
    /// it. A step whose link is in the file and whose text is not was
    /// forgotten or left out, and the file cannot say which. Exits 0 where
    /// every step in the file is proven and no link is missing, and 1
    /// otherwise.
    Verify {
        /// The file `cortex trace export` printed.
        file: PathBuf,

        /// A JSON list of the heads that were witnessed, each with its `trace`,
        /// `seq`, `head`, and `at`. Take it from whoever kept them, never from the
        /// person who gave you the file. Without it, no step is proven.
        #[arg(long, value_name = "FILE")]
        heads: Option<PathBuf>,
    },
}

/// Prints `trace`'s record from `memory`.
///
/// # Errors
///
/// [`Failure`] where `trace` is no trace's id, the store holds none by it, or
/// the store fails.
pub async fn export(memory: &Memory, trace: &str) -> Outcome<Code> {
    let id = uuid::Uuid::parse_str(trace).map(Id).map_err(|_| {
        Failure::input(
            format!("\"{}\" is not a trace's id", line(trace)),
            "a trace is named by its whole id",
        )
        .hint("`cortex ask --json` prints the trace of its answer")
    })?;
    let record = memory.record(id).await?;
    if record.links.is_empty() && record.steps.is_empty() {
        return Err(Failure::input(
            format!("no trace {id}"),
            "the store holds none by that id",
        ));
    }
    let lines = record.to_lines().map_err(|error| {
        Failure::new(Code::Internal, "cannot write the record", error.to_string())
    })?;
    fusion_rules::say!("{}", lines.trim_end());
    Ok(Code::Ok)
}

fn read(path: &std::path::Path) -> Outcome<String> {
    std::fs::read_to_string(path).map_err(|error| {
        Failure::input(
            format!("cannot read {}", line(&path.display().to_string())),
            error.to_string(),
        )
    })
}

/// Checks the record in `file` against the heads in `heads`.
///
/// # Errors
///
/// [`Failure`] where either file cannot be read, or is not what it should be.
pub fn verify(
    file: &std::path::Path,
    heads: Option<&std::path::Path>,
    json: bool,
    paint: Paint,
) -> Outcome<Code> {
    let refused = |path: &std::path::Path, what: &str, why: &str| {
        Failure::input(
            format!("{} is not {what}", line(&path.display().to_string())),
            line(why),
        )
    };
    let record =
        Record::from_lines(&read(file)?).map_err(|why| refused(file, "a trace's record", &why))?;
    let witnessed: Vec<Witnessed> = match heads {
        None => Vec::new(),
        Some(path) => serde_json::from_str(&read(path)?)
            .map_err(|error| refused(path, "a list of heads", &error.to_string()))?,
    };
    if let (Some(path), Some(other)) = (
        heads,
        witnessed.iter().find(|held| held.trace != record.trace),
    ) {
        return Err(refused(
            path,
            "this trace's heads",
            &format!(
                "it names {}, and the file is of {}",
                other.trace, record.trace
            ),
        ));
    }
    let checked = record.check(&witnessed);
    let proven = whole(&checked);
    crate::emit(&checked, json, |checked| said(&record, checked, paint));
    Ok(if proven { Code::Ok } else { Code::Failed })
}

/// Whether every step in the file is proven.
fn whole(checked: &Checked) -> bool {
    !checked.contradicted()
        && checked.proven > 0
        && checked.unproven.is_empty()
        && checked.unlinked.is_empty()
}

/// How many places `ranges` hold.
fn count(ranges: &[RangeInclusive<u64>]) -> u64 {
    ranges.iter().fold(0, |sum, range| {
        sum.saturating_add(range.end() - range.start() + 1)
    })
}

/// At most this many places are named, and the rest are counted.
const NAMED: usize = 10;

fn places(ranges: impl ExactSizeIterator<Item = RangeInclusive<u64>>) -> String {
    let more = ranges.len().saturating_sub(NAMED);
    let mut named: Vec<String> = ranges
        .take(NAMED)
        .map(|range| {
            if range.start() == range.end() {
                range.start().to_string()
            } else {
                format!("{} to {}", range.start(), range.end())
            }
        })
        .collect();
    if more > 0 {
        named.push(format!("{more} more"));
    }
    named.join(", ")
}

/// The check as a person reads it.
fn said(record: &Record, checked: &Checked, paint: Paint) -> String {
    let mut out = format!("{} {}\n", paint.bold("trace"), record.trace);
    let steps = |count: usize| plural(count, "step", "steps");
    if checked.since.is_empty() {
        out.push_str("No step is proven: no head that was witnessed covers one.\n");
    } else {
        let _ = writeln!(out, "{} unchanged since witnessed:", steps(checked.proven));
        for one in checked.since.iter().take(NAMED) {
            let _ = writeln!(
                out,
                "  step {}: witnessed {}, and by its own word written {}",
                places(std::iter::once(one.steps.clone())),
                date(one.witnessed),
                date(one.written),
            );
        }
        if checked.since.len() > NAMED {
            let _ = writeln!(out, "  and {} more", checked.since.len() - NAMED);
        }
    }
    if checked.late > 0 {
        let _ = writeln!(
            out,
            "{} of those were written before the trace had a chain, and linked later.",
            checked.late
        );
    }
    let single =
        |places: &[u64]| -> Vec<RangeInclusive<u64>> { places.iter().map(|&at| at..=at).collect() };
    for (what, at) in [
        ("Changed", single(&checked.changed)),
        (
            "Does not follow from the step before",
            single(&checked.broken),
        ),
        (
            "Differs from the head that was witnessed",
            single(&checked.refuted),
        ),
        (
            "Not in the file, forgotten or left out",
            checked.absent.clone(),
        ),
        ("Not proven", checked.unproven.clone()),
    ] {
        if !at.is_empty() {
            let _ = writeln!(
                out,
                "{what}: {} (step {}).",
                count(&at),
                places(at.iter().cloned())
            );
        }
    }
    if !checked.unlinked.is_empty() {
        let _ = writeln!(
            out,
            "In the file with no place in the chain, so not proven: {}.",
            steps(checked.unlinked.len())
        );
    }
    out.trim_end().to_owned()
}

//! `cortex trace`: a trace's record as a file, and the check of one.
//!
//! **The check is for someone other than the person whose record it is.** It
//! runs on their computer, over a file they were given, and it proves only
//! what a head they hold themselves covers. [`fusion_cortex_trace::chain`]
//! says how.

use std::{fmt::Write as _, ops::RangeInclusive, path::PathBuf};

use fusion_cortex_core::Id;
use fusion_cortex_engram::shared::Shared;
use fusion_cortex_trace::chain::{Checked, Record, Witnessed};
use fusion_rules::{
    error::{Failure, Outcome},
    exit::Code,
    style::Paint,
};

use crate::{
    memory::Memory,
    render::{date, line, plural},
    sharing::refused,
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
    /// Give a trace's latest head to Cortex for Teams, which holds it.
    ///
    /// Sends the trace's id, how many steps it has, and one hash, and none
    /// of its text. Your organization's owners and admins can then see when
    /// you gave it. An owner or admin turns this on first.
    Witness {
        /// The trace's id.
        trace: String,

        /// Say that the work ended here.
        #[arg(long)]
        closing: bool,
    },
    /// Print the heads Cortex for Teams holds of a trace, for `verify`.
    ///
    /// You read the heads you gave. An owner or admin reads everyone's.
    Heads {
        /// The trace's id.
        trace: String,

        /// Whose heads, by account id, where more than one person gave some.
        #[arg(long, value_name = "ID")]
        account: Option<String>,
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
        /// `seq`, `head`, and `at`, as `cortex trace heads` prints it. Take it
        /// from whoever kept them, never from the person who gave you the file. Without it, no step is proven.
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
    let record = held(memory, trace).await?;
    let lines = record.to_lines().map_err(|error| {
        Failure::new(Code::Internal, "cannot write the record", error.to_string())
    })?;
    fusion_rules::say!("{}", lines.trim_end());
    Ok(Code::Ok)
}

/// The trace `trace` names, by its whole id.
fn named(trace: &str) -> Outcome<Id> {
    uuid::Uuid::parse_str(trace).map(Id).map_err(|_| {
        Failure::input(
            format!("\"{}\" is not a trace's id", line(trace)),
            "a trace is named by its whole id",
        )
        .hint("`cortex ask --json` prints the trace of its answer")
    })
}

/// The record `memory` holds of `trace`.
async fn held(memory: &Memory, trace: &str) -> Outcome<Record> {
    let id = named(trace)?;
    let record = memory.record(id).await?;
    if record.links.is_empty() && record.steps.is_empty() {
        return Err(Failure::input(
            format!("no trace {id}"),
            "the store holds none by that id",
        ));
    }
    Ok(record)
}

/// Gives the latest head of `trace` to the service `shared` reaches.
///
/// # Errors
///
/// [`Failure`] where the store holds no such trace, or one with no link, or
/// the service refuses it.
pub async fn witness(
    memory: &Memory,
    shared: &Shared,
    trace: &str,
    closing: bool,
    json: bool,
) -> Outcome<Code> {
    let record = held(memory, trace).await?;
    let Some(last) = record.links.last() else {
        return Err(Failure::input(
            format!("trace {} has no chain", record.trace),
            "it was written by an earlier release, and gets one at its next step",
        ));
    };
    let head = last.head.to_string();
    let at = shared
        .give_head(record.trace, last.seq, &head, closing)
        .await
        .map_err(|error| refused("cannot give the trace's head", &error))?;
    let given = Witnessed {
        at,
        head: last.head,
        seq: last.seq,
        trace: record.trace,
    };
    crate::emit(&given, json, |given| {
        format!(
            "Cortex for Teams holds this trace's head at step {}, since {}.",
            given.seq,
            date(given.at)
        )
    });
    Ok(Code::Ok)
}

/// Prints the heads the service holds of `trace`, as `verify` reads them.
///
/// # Errors
///
/// [`Failure`] where the service refuses, holds none, or holds several
/// people's and `account` names no one.
pub async fn heads(shared: &Shared, trace: &str, account: Option<&str>) -> Outcome<Code> {
    let trace = named(trace)?;
    let mut held = shared
        .heads(trace)
        .await
        .map_err(|error| refused("cannot read the trace's heads", &error))?;
    if let Some(account) = account {
        held.retain(|head| head.account == account);
    }
    let mut accounts: Vec<String> = held.iter().map(|head| line(&head.account)).collect();
    accounts.sort();
    accounts.dedup();
    if accounts.len() > 1 {
        // Anyone can give a head for any trace's id, so a head is only as
        // good as whose it is.
        return Err(Failure::input(
            format!("{} people gave heads of this trace", accounts.len()),
            "name the one whose trace it is with --account",
        )
        .choices(accounts));
    }
    if held.is_empty() {
        return Err(Failure::input(
            format!("no head of trace {trace}"),
            "Cortex for Teams holds none that you can read",
        ));
    }
    // The list has no place for a name, and a head is only as good as whose
    // it is, so it is said beside the list.
    eprintln!("These heads were given by {}.", accounts.join(", "));
    let heads = held
        .into_iter()
        .map(|head| {
            Ok(Witnessed {
                at: head.at,
                head: head.head.parse()?,
                seq: head.seq,
                trace: head.trace,
            })
        })
        .collect::<Result<Vec<Witnessed>, String>>()
        .map_err(|why| Failure::input("the service's heads did not read", why))?;
    crate::emit(&heads, true, |_| String::new());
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
    // First, since the lines after it read well with the end cut off.
    if !checked.withheld.is_empty() {
        let _ = writeln!(
            out,
            "Missing from the file, though the chain had it: {} (step {}).",
            count(&checked.withheld),
            places(checked.withheld.iter().cloned())
        );
    }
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

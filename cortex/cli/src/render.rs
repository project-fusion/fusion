//! Each verb's report, as a person reads it.

use std::fmt::Write as _;

use chrono::{DateTime, Local, Utc};
use fusion_cortex_engram::graph::Graph;
use fusion_cortex_recall::label;
use fusion_rules::style::Paint;

use crate::{
    diff,
    memory::{
        Answer, Asked, Confirmed, Consolidated, Distrusted, EpisodeView, FactView, Forgot,
        Ingested, Replayed, Why,
    },
    settings::{scope_text, Settings},
    source,
};

/// The day `time` falls on where the reader is: an answer given on an
/// evening prints that evening's date, and `--at 2026-10-19` prints October 19.
pub(crate) fn date(time: DateTime<Utc>) -> String {
    time.with_timezone(&Local).format("%B %-d, %Y").to_string()
}

pub(crate) fn plural(count: usize, one: &str, many: &str) -> String {
    if count == 1 {
        format!("{count} {one}")
    } else {
        format!("{count} {many}")
    }
}

/// Where an episode came from, and when.
fn origin(episode: &EpisodeView) -> String {
    let from = episode
        .source
        .as_deref()
        .map_or_else(|| "an unnamed source".to_owned(), source::display);
    format!("{}, {}", line(&from), date(episode.occurred_at))
}

/// `text` as one line that prints as it is: no line break, no escape
/// sequence, and nothing a reader cannot see. Every fact, name, and address
/// goes through this or [`indented`], since any of them can be a stranger's.
#[must_use]
pub fn line(text: &str) -> String {
    label::printable(&text.split_whitespace().collect::<Vec<_>>().join(" "))
}

/// Text indented under a label, one line per line, that prints as it is.
fn indented(out: &mut String, depth: usize, text: &str) {
    let pad = "  ".repeat(depth);
    for line in label::printable(text).lines() {
        let _ = writeln!(out, "{pad}{line}");
    }
}

fn episode(out: &mut String, depth: usize, episode: &EpisodeView, paint: Paint) {
    let pad = "  ".repeat(depth);
    let _ = writeln!(
        out,
        "{pad}{} {}",
        paint.bold("episode"),
        paint.dim(&format!("{}  {}", episode.id, origin(episode)))
    );
    indented(out, depth + 1, &episode.text);
}

fn fact(out: &mut String, depth: usize, fact: &FactView, paint: Paint) {
    let pad = "  ".repeat(depth);
    let _ = writeln!(out, "{pad}{} {}", paint.bold("fact"), line(&fact.content));
    let mut about = format!(
        "{}  confidence {:.2}, {}, {}",
        fact.id, fact.confidence, fact.scope, fact.trust
    );
    if let Some(model) = &fact.embedding {
        let _ = write!(about, ", vector {model}");
    }
    if !fact.current {
        about.push_str(", superseded");
    }
    let _ = writeln!(out, "{pad}  {}", paint.dim(&about));
    for source in &fact.sources {
        episode(out, depth + 1, source, paint);
    }
}

pub fn ingested(report: &Ingested, settings: &Settings, paint: Paint) -> String {
    let scope = scope_text(&settings.scope);
    if report.episodes.is_empty() {
        return format!(
            "Nothing new: {} recorded in {scope} memory already. To record {}, add --again.",
            match report.repeated {
                1 => "1 note is".to_owned(),
                many => format!("{many} notes are"),
            },
            if report.repeated == 1 {
                "it again"
            } else {
                "them again"
            }
        );
    }
    let mut out = format!(
        "Recorded {} in {scope} memory.\n",
        plural(report.episodes.len(), "episode", "episodes"),
    );
    if report.repeated > 0 {
        let _ = writeln!(
            out,
            "Left out {} recorded already. Add --again to record every one.",
            plural(report.repeated, "note", "notes")
        );
    }
    for recorded in &report.episodes {
        out.push('\n');
        episode(&mut out, 1, recorded, paint);
    }
    out.trim_end().to_owned()
}

pub fn consolidated(report: &Consolidated, paint: Paint) -> String {
    if report.read == 0 && report.failed.is_empty() {
        return "No episode is waiting for a pass.".to_owned();
    }
    let mut out = format!(
        "Read {} and wrote {}.\n",
        plural(report.read, "episode", "episodes"),
        plural(report.asserted.len(), "fact", "facts")
    );
    for asserted in &report.asserted {
        out.push('\n');
        fact(&mut out, 1, asserted, paint);
    }
    for superseded in &report.superseded {
        if let (Some(old), Some(new)) = (&superseded.old, &superseded.new) {
            let _ = write!(
                out,
                "\n{} {}\n  {} {}\n",
                paint.bold("superseded"),
                line(&old.content),
                paint.dim("by"),
                line(&new.content)
            );
        }
    }
    for contested in &report.contested {
        if let (Some(old), Some(new)) = (&contested.old, &contested.new) {
            let _ = write!(
                out,
                "\n{} {}\n  {} {}\n",
                paint.bold("contested"),
                line(&old.content),
                paint.dim(&format!(
                    "by a fact trusted as {}, and both stay current:",
                    new.trust
                )),
                line(&new.content)
            );
        }
    }
    for sourced in &report.sourced {
        if let (Some(held), Some(added)) = (&sourced.fact, &sourced.episode) {
            let _ = writeln!(
                out,
                "\n{} {}",
                paint.bold("another source for"),
                line(&held.content)
            );
            episode(&mut out, 1, added, paint);
        }
    }
    for failed in &report.failed {
        let _ = writeln!(
            out,
            "\n{} {}: {}",
            paint.fail("failed"),
            plural(failed.episodes.len(), "episode waits", "episodes wait"),
            line(&failed.error)
        );
    }
    for skipped in &report.skipped {
        let _ = writeln!(
            out,
            "\n{} {}",
            paint.dim("left out, naming no episode:"),
            line(skipped)
        );
    }
    out.trim_end().to_owned()
}

pub fn asked(report: &Asked, paint: Paint) -> String {
    let mut out = format!("{}\n\n", label::printable(&report.answer));
    let place = if report.local {
        "on this machine"
    } else {
        "on a hosted model"
    };
    let _ = writeln!(
        out,
        "{}",
        paint.dim(&format!(
            "{} from {}, {place}, given {} ranked by {}, each scoring {:.2} or more",
            report.id,
            report.model,
            plural(report.facts.len(), "fact", "facts"),
            report.scorer,
            report.floor
        ))
    );
    for given in report.facts.iter().filter(|given| given.shared) {
        let _ = write!(
            out,
            "\n{} {}\n  {}\n",
            paint.bold("from Cortex for Teams"),
            label::printable(&given.content),
            paint.dim(&format!(
                "{}, {}",
                label::printable(&given.source),
                given.trust
            ))
        );
    }
    for held in &report.held {
        let confirm = match &held.confirm_at {
            Some(page) => format!("Confirm it in your browser: {page}"),
            None => format!("Confirm it as yours: cortex confirm {}", held.id),
        };
        let content = line(&held.content);
        let _ = write!(
            out,
            "\n{} {content}\n  {}\n",
            paint.bold("held for its trust"),
            paint.dim(&format!(
                "{}, from {}. {confirm}",
                held.trust,
                label::printable(&held.source)
            ))
        );
    }
    if !report.held.is_empty() || report.facts.iter().any(|given| given.shared) {
        out.push('\n');
    }
    let _ = write!(
        out,
        "{}",
        paint.dim(&format!("Trace the answer: cortex why {}", report.id))
    );
    out
}

pub fn confirmed(report: &Confirmed, paint: Paint) -> String {
    let mut out = format!(
        "Confirmed as yours, so it is trusted as {}.\n\n",
        report.fact.trust
    );
    fact(&mut out, 1, &report.fact, paint);
    if let Some(replaced) = &report.replaced {
        let _ = write!(
            out,
            "\n{} {}\n  {}\n",
            paint.bold("replaced"),
            line(&replaced.content),
            paint.dim("It is kept for why. Forget the confirmation to make it current again.")
        );
    }
    out.trim_end().to_owned()
}

fn answer(out: &mut String, label: &str, answer: &Answer, paint: Paint) {
    let _ = writeln!(
        out,
        "{} {}",
        paint.bold(label),
        paint.dim(&format!(
            "{}  {}, {}",
            answer.id,
            answer.provider.as_deref().unwrap_or(&answer.model),
            date(answer.created_at)
        ))
    );
    indented(out, 1, &answer.content);
}

pub fn why(report: &Why, paint: Paint) -> String {
    let mut out = String::new();
    match report {
        Why::Answer {
            answer: said,
            derivation,
        } => {
            answer(&mut out, "answer", said, paint);
            if let Some(question) = &derivation.question {
                let _ = writeln!(out, "  {} {}", paint.bold("question"), line(question));
            }
            if let Some(context) = derivation.context {
                let _ = writeln!(
                    out,
                    "  {} {}",
                    paint.bold("context"),
                    paint.dim(&format!(
                        "{context}  {}, {}",
                        derivation.strategy.as_deref().unwrap_or_default(),
                        plural(derivation.facts.len(), "fact placed", "facts placed")
                    ))
                );
            }
            for placed in &derivation.facts {
                if let Some(shared) = &placed.shared {
                    let _ = writeln!(
                        out,
                        "    {} {}\n      {}",
                        paint.bold("shared fact"),
                        label::printable(&shared.content),
                        paint.dim(&label::printable(&shared.uri))
                    );
                    let _ = writeln!(
                        out,
                        "      {} {}",
                        paint.dim("placed:"),
                        line(&placed.reason)
                    );
                    continue;
                }
                let content = placed
                    .fact
                    .as_ref()
                    .map_or("a fact Engram no longer holds", |fact| {
                        fact.content.as_str()
                    });
                let _ = writeln!(out, "    {} {}", paint.bold("fact"), line(content));
                if let Some(fact) = &placed.fact {
                    let _ = writeln!(
                        out,
                        "      {}",
                        paint.dim(&format!(
                            "{}  confidence {:.2}, {}",
                            fact.id, fact.confidence, fact.trust
                        ))
                    );
                }
                let _ = writeln!(
                    out,
                    "      {} {}",
                    paint.dim("placed:"),
                    line(&placed.reason)
                );
                for under in &placed.episodes {
                    episode(&mut out, 3, under, paint);
                }
            }
        }
        Why::Fact { fact: held } => fact(&mut out, 0, held, paint),
        Why::Node { nodes } => {
            for node in nodes {
                let kind = serde_json::to_value(node.kind)
                    .ok()
                    .and_then(|kind| kind.as_str().map(str::to_owned))
                    .unwrap_or_default();
                let _ = writeln!(
                    out,
                    "{} {}",
                    paint.bold(&kind),
                    paint.dim(&node.id.to_string())
                );
                indented(&mut out, 1, &node.text);
            }
        }
    }
    out.trim_end().to_owned()
}

pub fn forgot(report: &Forgot, paint: Paint) -> String {
    let mut out = if report.dry_run {
        format!(
            "Would forget {}. Nothing is forgotten yet.\n",
            plural(report.episodes.len(), "episode", "episodes")
        )
    } else {
        format!(
            "Forgot {}.\n",
            plural(report.episodes.len(), "episode", "episodes")
        )
    };
    for forgotten in &report.episodes {
        episode(&mut out, 1, forgotten, paint);
    }
    if !report.facts.is_empty() {
        let _ = writeln!(
            out,
            "\n{} {} that {} on nothing else.",
            if report.dry_run {
                "Would remove"
            } else {
                "Removed"
            },
            plural(report.facts.len(), "fact", "facts"),
            if report.dry_run { "rests" } else { "rested" }
        );
        for removed in &report.facts {
            let _ = writeln!(out, "  {} {}", paint.bold("fact"), line(&removed.content));
        }
    }
    if !report.restored.is_empty() {
        let (one, many) = if report.dry_run {
            ("fact would be", "facts would be")
        } else {
            ("fact is", "facts are")
        };
        let _ = writeln!(
            out,
            "\n{} current again, since what superseded {} {}.",
            plural(report.restored.len(), one, many),
            if report.restored.len() == 1 {
                "it"
            } else {
                "them"
            },
            if report.dry_run {
                "would be forgotten"
            } else {
                "is forgotten"
            }
        );
        for restored in &report.restored {
            let _ = writeln!(out, "  {} {}", paint.bold("fact"), line(&restored.content));
        }
    }
    let _ = write!(
        out,
        "\n{} {} and {} in all.",
        if report.dry_run {
            "Would remove"
        } else {
            "Removed"
        },
        plural(
            report.answers.len(),
            "answer that drew on them",
            "answers that drew on them"
        ),
        plural(report.nodes, "trace node", "trace nodes")
    );
    if !report.reanchored.is_empty() {
        let _ = write!(
            out,
            "\n{} {} again from the episodes they still rest on.",
            if report.dry_run {
                "Would record"
            } else {
                "Recorded"
            },
            plural(report.reanchored.len(), "fact", "facts")
        );
    }
    out
}

pub fn distrusted(report: &Distrusted, paint: Paint) -> String {
    let mut out = format!(
        "{} {} to untrusted.{}\n",
        if report.dry_run {
            "Would lower"
        } else {
            "Lowered"
        },
        plural(report.episodes.len(), "episode", "episodes"),
        if report.dry_run {
            " Nothing is changed yet."
        } else {
            ""
        }
    );
    for lowered in &report.episodes {
        episode(&mut out, 1, lowered, paint);
    }
    if report.facts.is_empty() {
        out.push_str("\nNo fact's trust falls.");
    } else {
        let _ = writeln!(
            out,
            "\n{} {}:",
            plural(report.facts.len(), "fact", "facts"),
            if report.dry_run { "would fall" } else { "fell" }
        );
        for lowered in &report.facts {
            let _ = writeln!(
                out,
                "  {} {}  {}",
                paint.bold("fact"),
                line(&lowered.fact.content),
                paint.dim(&format!("{} to {}", lowered.fact.trust, lowered.to))
            );
        }
    }
    out.trim_end().to_owned()
}

pub fn replayed(report: &Replayed, paint: Paint) -> String {
    let mut out = String::new();
    answer(&mut out, "before", &report.before, paint);
    answer(&mut out, "after", &report.after, paint);
    if report.identical {
        let _ = write!(
            out,
            "\nThe two answers are identical, by {}.",
            report.scorer
        );
    } else {
        let _ = write!(
            out,
            "\n{}\n  {}",
            paint.bold("changes"),
            diff::line(&report.changes)
        );
    }
    out
}

/// The graph `cortex graph` read: each current fact with its trust, then
/// what else the graph holds.
pub fn graph(graph: &Graph, paint: Paint) -> String {
    let mut out = String::new();
    if graph.facts.is_empty() {
        out.push_str("No facts in the scopes you read.\n");
    }
    for fact in &graph.facts {
        let mut marks = vec![fact.trust.as_str()];
        if fact.held {
            marks.push("held");
        }
        if fact.contested {
            marks.push("contested");
        }
        let _ = writeln!(
            out,
            "{}  {}  {}",
            // Whole: ids start with the time, so facts of one pass share a start.
            paint.dim(&fact.id.to_string()),
            label::printable(&fact.content),
            paint.dim(&format!(
                "({}, {})",
                marks.join(", "),
                scope_text(&fact.scope)
            ))
        );
    }
    let _ = write!(
        out,
        "\n{}, {} they replaced, {} and {}.",
        plural(graph.facts.len(), "fact", "facts"),
        plural(graph.superseded.len(), "fact", "facts"),
        plural(graph.episodes.len(), "episode", "episodes"),
        plural(graph.edges.len(), "edge", "edges"),
    );
    out
}

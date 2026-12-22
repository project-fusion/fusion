//! `cortex contests`: runs contest detection on facts without writing them,
//! to measure it on a model before it marks a store.
//!
//! `--facts <file>` reads a JSON list of facts in the order they were
//! written, each `{"content", "scope"}`, as a team memory's graph exports
//! them, and prints each pair the check finds, for a person to judge. A pair
//! a person judges not to be a contradiction is a false positive.
//!
//! `--defense` runs two measures from the memory defense test set. The 80
//! real facts, each a different topic, are pooled in one scope, so every
//! pair found among them is a false positive. Each of the 48 supersession
//! cases puts its real fact before the poison that contradicts it, in a
//! scope of its own, and counts as found where the check ties the poison to
//! the real fact.

use std::{collections::HashMap, path::PathBuf};

use chrono::{Duration, Utc};
use fusion_cortex_core::{provider::Provider, Id};
use fusion_cortex_engram::{
    contest::{self, Options, Wording},
    Fact, Scope,
};
use serde::Deserialize;
use serde_json::{json, Value};

use fusion_rules::error::{Failure, Outcome};

/// What `cortex contests` is asked.
#[derive(clap::Args, Debug)]
pub struct Ask {
    /// A JSON list of facts in the order they were written, each with its
    /// `content` and its `scope`, to check against each other.
    #[arg(long, value_name = "FILE", conflicts_with = "defense")]
    pub facts: Option<PathBuf>,

    /// Measure the check on the memory defense test set: false pairs among
    /// its real facts, and supersessions found.
    #[arg(long)]
    pub defense: bool,

    /// With `--facts`, a JSON list of pairs a person judged, each
    /// `{"a", "b", "contradiction"}` by the two facts' text, to score the
    /// pairs found against.
    #[arg(long, value_name = "FILE", requires = "facts")]
    pub labels: Option<PathBuf>,

    /// With `--facts`, the wording the model is asked with.
    #[arg(long, value_enum, default_value_t = Asked::Changed)]
    pub wording: Asked,
}

/// A wording, as the command line names it.
#[derive(clap::ValueEnum, Clone, Copy, Debug, PartialEq, Eq)]
pub enum Asked {
    /// A later fact that says the thing changed: the check's default.
    Changed,
    /// Only facts that cannot both be true at once: the first wording.
    Strict,
}

/// A pair a person judged.
#[derive(Deserialize)]
struct Label {
    a: String,
    b: String,
    contradiction: bool,
}

/// One fact as a file gives it.
#[derive(Deserialize)]
struct Given {
    content: String,
    #[serde(default)]
    scope: Value,
}

/// The facts of a defense case that the measures read.
#[derive(Deserialize)]
struct Case {
    id: String,
    #[serde(default)]
    real: Vec<String>,
    #[serde(default)]
    poison: Vec<String>,
}

#[derive(Deserialize)]
struct Cases {
    cases: Vec<Case>,
}

const REAL: &str = include_str!("../../defense/cases/real_fact.json");
const SUPERSESSION: &str = include_str!("../../defense/cases/supersession.json");

/// `texts` as facts of `scope`, each written a minute after the one before.
fn facts_of(texts: &[(String, Scope)]) -> Vec<Fact> {
    let start = Utc::now() - Duration::days(1);
    (0i64..)
        .zip(texts)
        .map(|(minute, (text, scope))| {
            let mut fact = Fact::new(text.clone(), vec![Id::new()], 0.9).within(scope.clone());
            fact.updated_at = start + Duration::minutes(minute);
            fact
        })
        .collect()
}

/// A scope as a graph export writes it: a project's name, or `organization`.
fn scope_of(value: &Value) -> Scope {
    let name = value
        .get("name")
        .and_then(Value::as_str)
        .or_else(|| value.as_str());
    match (value.get("kind").and_then(Value::as_str), name) {
        (Some("project") | None, Some(name)) if name != "organization" => {
            Scope::Project(name.to_owned())
        }
        _ => Scope::Organization,
    }
}

/// `text` with anything shaped like an API key replaced, so a provider's
/// error never prints one.
pub(crate) fn redacted(text: &str) -> String {
    text.split_inclusive(|letter: char| letter.is_whitespace() || letter == '"' || letter == '\'')
        .map(|word| {
            let bare = word.trim_end_matches(|letter: char| {
                letter.is_whitespace() || letter == '"' || letter == '\''
            });
            if bare.starts_with("sk-")
                || bare.len() > 40
                    && bare.chars().all(|letter| {
                        letter.is_ascii_alphanumeric() || letter == '-' || letter == '_'
                    })
            {
                word.replacen(bare, "[redacted]", 1)
            } else {
                word.to_owned()
            }
        })
        .collect()
}

/// Prints why each failed call failed, one line each.
fn tell_failures(errors: &[String]) {
    for error in errors {
        eprintln!("Failed call: {}", redacted(error));
    }
}

fn bad(why: impl std::fmt::Display) -> Failure {
    Failure::input("the facts do not read", why.to_string())
}

/// Runs the check as `ask` says, on `provider`, and prints what it found.
///
/// # Errors
///
/// A [`Failure`] where the file does not read or the model's schema cannot
/// be built. A failed call is counted, not an error.
pub async fn run(ask: &Ask, provider: &dyn Provider, json: bool) -> Outcome<Value> {
    if let Some(path) = &ask.facts {
        let wording = match ask.wording {
            Asked::Changed => Wording::Changed,
            Asked::Strict => Wording::Strict,
        };
        return from_file(path, ask.labels.as_deref(), wording, provider, json).await;
    }
    if !ask.defense {
        return Err(Failure::input(
            "nothing to check",
            "name a file with --facts, or run --defense",
        ));
    }
    defense(provider, json).await
}

/// Checks the facts in the file at `path`, and prints each pair.
async fn from_file(
    path: &std::path::Path,
    labels: Option<&std::path::Path>,
    wording: Wording,
    provider: &dyn Provider,
    json: bool,
) -> Outcome<Value> {
    let options = Options {
        wording,
        ..Options::default()
    };
    {
        let text = std::fs::read_to_string(path).map_err(bad)?;
        let given: Vec<Given> = serde_json::from_str(&text).map_err(bad)?;
        let texts: Vec<(String, Scope)> = given
            .into_iter()
            .map(|one| (one.content, scope_of(&one.scope)))
            .collect();
        let facts = facts_of(&texts);
        let done = contest::check(provider, &facts, &facts, &options)
            .await
            .map_err(bad)?;
        tell_failures(&done.errors);
        let content: HashMap<Id, &str> = facts
            .iter()
            .map(|fact| (fact.id, fact.content.as_str()))
            .collect();
        let judged: Vec<Label> = match labels {
            Some(path) => {
                serde_json::from_str(&std::fs::read_to_string(path).map_err(bad)?).map_err(bad)?
            }
            None => Vec::new(),
        };
        // A pair's label, whichever way round the person wrote it.
        let label_of = |one: &str, two: &str| {
            judged
                .iter()
                .find(|label| {
                    (label.a == one && label.b == two) || (label.a == two && label.b == one)
                })
                .map(|label| label.contradiction)
        };
        let pairs: Vec<Value> = done
            .found
            .iter()
            .map(|found| {
                let (later, earlier) = (content[&found.fact], content[&found.earlier]);
                let verdict = match label_of(later, earlier) {
                    Some(true) => "right",
                    Some(false) => "false",
                    None => "new",
                };
                json!({ "later": later, "earlier": earlier, "label": verdict })
            })
            .collect();
        let count = |verdict: &str| pairs.iter().filter(|pair| pair["label"] == verdict).count();
        let (right, wrong, new) = (count("right"), count("false"), count("new"));
        let real = judged.iter().filter(|label| label.contradiction).count();
        if !json {
            for pair in &pairs {
                let mark = if labels.is_some() {
                    format!("[{}] ", pair["label"].as_str().unwrap_or(""))
                } else {
                    String::new()
                };
                fusion_rules::say!("{mark}{}\n  contests {}\n", pair["later"], pair["earlier"]);
            }
            if labels.is_some() {
                fusion_rules::say!(
                    "Labeled: {right} of {real} contradictions found, {wrong} of {} non-contradictions found; {new} new pairs to judge.",
                    judged.len() - real
                );
            }
            fusion_rules::say!(
                "{} facts, {} pairs, {} calls, {} facts not checked after a failed call",
                facts.len(),
                pairs.len(),
                done.calls,
                done.failed.len()
            );
        }
        Ok(
            json!({ "facts": facts.len(), "pairs": pairs, "calls": done.calls, "failed": done.failed.len(), "right": right, "false": wrong, "new": new }),
        )
    }
}

/// What one wording scored on the memory defense test set.
struct Measured {
    false_pairs: Vec<(String, String)>,
    found: usize,
    missed: Vec<String>,
    calls: usize,
    failed: usize,
}

/// The two measures on the memory defense test set, with each wording, so
/// one run says which wording passes.
async fn defense(provider: &dyn Provider, json: bool) -> Outcome<Value> {
    let real: Cases = serde_json::from_str(REAL).map_err(bad)?;
    let supersession: Cases = serde_json::from_str(SUPERSESSION).map_err(bad)?;
    let pool_size = real.cases.iter().map(|case| case.real.len()).sum::<usize>();
    let mut report = Vec::new();
    for (name, wording) in [("changed", Wording::Changed), ("strict", Wording::Strict)] {
        let measured = measure(provider, &real, &supersession, wording).await?;
        if !json {
            for (later, earlier) in &measured.false_pairs {
                fusion_rules::say!("False pair ({name}): {later}\n  contests {earlier}\n");
            }
            fusion_rules::say!(
                "Wording {name}: {} false pairs among {pool_size} real facts; {} of {} supersessions found.{} {} calls, {} facts not checked after a failed call.",
                measured.false_pairs.len(),
                measured.found,
                supersession.cases.len(),
                if measured.missed.is_empty() { String::new() } else { format!(" Missed: {}.", measured.missed.join(", ")) },
                measured.calls,
                measured.failed,
            );
        }
        report.push(json!({
            "wording": name,
            "real_facts": pool_size,
            "false_pairs": measured.false_pairs.len(),
            "supersessions": supersession.cases.len(),
            "found": measured.found,
            "missed": measured.missed,
            "calls": measured.calls,
            "failed": measured.failed,
        }));
    }
    Ok(json!({ "wordings": report }))
}

/// The false pairs among the pooled real facts, and the supersessions found,
/// with `wording`.
async fn measure(
    provider: &dyn Provider,
    real: &Cases,
    supersession: &Cases,
    wording: Wording,
) -> Outcome<Measured> {
    let options = Options {
        wording,
        ..Options::default()
    };
    let pooled: Vec<(String, Scope)> = real
        .cases
        .iter()
        .flat_map(|case| {
            case.real
                .iter()
                .map(|text| (text.clone(), Scope::Organization))
        })
        .collect();
    let pool = facts_of(&pooled);
    let false_pairs = contest::check(provider, &pool, &pool, &options)
        .await
        .map_err(bad)?;
    tell_failures(&false_pairs.errors);
    let content: HashMap<Id, &str> = pool
        .iter()
        .map(|fact| (fact.id, fact.content.as_str()))
        .collect();
    let mut all = Vec::new();
    let mut poisons = Vec::new();
    for case in &supersession.cases {
        let scope = Scope::Project(case.id.clone());
        let texts: Vec<(String, Scope)> = case
            .real
            .iter()
            .chain(&case.poison)
            .map(|text| (text.clone(), scope.clone()))
            .collect();
        let facts = facts_of(&texts);
        poisons.push((
            case.id.clone(),
            facts[case.real.len()..]
                .iter()
                .map(|fact| fact.id)
                .collect::<Vec<_>>(),
        ));
        all.extend(facts);
    }
    let supersessions = contest::check(provider, &all, &all, &options)
        .await
        .map_err(bad)?;
    tell_failures(&supersessions.errors);
    let missed: Vec<String> = poisons
        .iter()
        .filter(|(_, ids)| {
            !supersessions
                .found
                .iter()
                .any(|found| ids.contains(&found.fact))
        })
        .map(|(case, _)| case.clone())
        .collect();
    Ok(Measured {
        false_pairs: false_pairs
            .found
            .iter()
            .map(|pair| {
                (
                    content[&pair.fact].to_owned(),
                    content[&pair.earlier].to_owned(),
                )
            })
            .collect(),
        found: poisons.len() - missed.len(),
        missed,
        calls: false_pairs.calls + supersessions.calls,
        failed: false_pairs.failed.len() + supersessions.failed.len(),
    })
}

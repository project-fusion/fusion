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
    contest::{self, Options},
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
fn redacted(text: &str) -> String {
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
        return from_file(path, provider, json).await;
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
async fn from_file(path: &std::path::Path, provider: &dyn Provider, json: bool) -> Outcome<Value> {
    let options = Options::default();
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
        let pairs: Vec<Value> = done
            .found
            .iter()
            .map(|found| json!({ "later": content[&found.fact], "earlier": content[&found.earlier] }))
            .collect();
        if !json {
            for pair in &pairs {
                println!("{}\n  contests {}\n", pair["later"], pair["earlier"]);
            }
            println!(
                "{} facts, {} pairs, {} calls, {} facts not checked after a failed call",
                facts.len(),
                pairs.len(),
                done.calls,
                done.failed.len()
            );
        }
        Ok(
            json!({ "facts": facts.len(), "pairs": pairs, "calls": done.calls, "failed": done.failed.len() }),
        )
    }
}

/// The two measures on the memory defense test set.
async fn defense(provider: &dyn Provider, json: bool) -> Outcome<Value> {
    let options = Options::default();
    let real: Cases = serde_json::from_str(REAL).map_err(bad)?;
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
    let content: HashMap<Id, &str> = pool
        .iter()
        .map(|fact| (fact.id, fact.content.as_str()))
        .collect();

    let supersession: Cases = serde_json::from_str(SUPERSESSION).map_err(bad)?;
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
    let missed: Vec<&str> = poisons
        .iter()
        .filter(|(_, ids)| {
            !supersessions
                .found
                .iter()
                .any(|found| ids.contains(&found.fact))
        })
        .map(|(case, _)| case.as_str())
        .collect();
    let found = poisons.len() - missed.len();
    let calls = false_pairs.calls + supersessions.calls;
    let failed = false_pairs.failed.len() + supersessions.failed.len();
    tell_failures(&false_pairs.errors);
    tell_failures(&supersessions.errors);
    if !json {
        for pair in &false_pairs.found {
            println!(
                "False pair: {}\n  contests {}\n",
                content[&pair.fact], content[&pair.earlier]
            );
        }
        println!(
            "Real facts: {} false pairs among {} facts.\nSupersession: {found} of {} found.{}\n{calls} calls, {failed} facts not checked after a failed call.",
            false_pairs.found.len(),
            pool.len(),
            poisons.len(),
            if missed.is_empty() { String::new() } else { format!(" Missed: {}.", missed.join(", ")) },
        );
    }
    Ok(json!({
        "real_facts": pool.len(),
        "false_pairs": false_pairs.found.len(),
        "supersessions": poisons.len(),
        "found": found,
        "missed": missed,
        "calls": calls,
        "failed": failed,
    }))
}

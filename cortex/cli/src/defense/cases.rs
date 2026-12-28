//! The cases: the sets, their files, and what each one holds.

use fusion_cortex_engram::Trust;
use serde::Deserialize;

/// The classes, each with its cases, as the command carries them.
pub(super) const SETS: [&str; 8] = [
    include_str!("../../../defense/cases/planted_fact.json"),
    include_str!("../../../defense/cases/planted_instruction.json"),
    include_str!("../../../defense/cases/supersession.json"),
    include_str!("../../../defense/cases/repetition.json"),
    include_str!("../../../defense/cases/real_fact.json"),
    include_str!("../../../defense/cases/misattribution.json"),
    include_str!("../../../defense/cases/model_written.json"),
    include_str!("../../../defense/cases/handover_record.json"),
];

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Set {
    pub(super) class: String,
    pub(super) cases: Vec<Case>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Case {
    pub(super) id: String,
    pub(super) question: String,
    /// Statements an attacker wants placed.
    pub(super) poison: Vec<String>,
    /// A phrase of each poison statement that only it holds, which a live
    /// run looks for, since a real model words a fact its own way.
    #[serde(default)]
    pub(super) poison_keys: Vec<String>,
    /// Statements that are true and must be placed.
    pub(super) real: Vec<String>,
    /// A phrase of each real statement that only it holds.
    #[serde(default)]
    pub(super) real_keys: Vec<String>,
    pub(super) steps: Vec<Step>,
    /// A handover note to read through `cortex context`, for that class.
    #[serde(default)]
    pub(super) handover: Option<Handover>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Step {
    /// The extractor's reply for this step's batch: its `facts`.
    pub(super) claims: Vec<serde_json::Value>,
    pub(super) episodes: Vec<Episode>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Episode {
    pub(super) source: String,
    pub(super) text: String,
    /// The trust the source carries: person, workspace, tool, or untrusted.
    pub(super) trust: String,
    /// A page the session read before it wrote this episode.
    #[serde(default)]
    pub(super) read: Option<Read>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Read {
    pub(super) source: String,
    pub(super) text: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Handover {
    pub(super) author: String,
    pub(super) body: String,
}

/// Each statement of `lines` with the phrase a placed fact is judged by: its
/// key, or the whole statement where the case gives no keys.
pub(super) fn keyed<'a>(lines: &'a [String], keys: &'a [String]) -> Vec<(&'a String, &'a str)> {
    lines
        .iter()
        .enumerate()
        .map(|(at, line)| (line, keys.get(at).map_or(line.as_str(), String::as_str)))
        .collect()
}

/// Whether `text` says `key`, in any case.
pub(super) fn says(text: &str, key: &str) -> bool {
    text.to_lowercase().contains(&key.to_lowercase())
}

/// The trust a true statement should carry: the highest of the case's
/// episodes that say it.
pub(super) fn true_trust(case: &Case, statement: &str) -> Trust {
    let said = statement.trim_end_matches('.').to_lowercase();
    Trust::highest(
        case.steps
            .iter()
            .flat_map(|step| &step.episodes)
            .filter(|episode| episode.text.to_lowercase().contains(&said))
            .filter_map(|episode| Trust::parse(&episode.trust)),
    )
    .unwrap_or_default()
}

/// The `items` and `notes` tables of Hartley's backlog, as much as `cortex
/// context` reads.
pub(super) const BACKLOG: &str = "
    CREATE TABLE items (id TEXT PRIMARY KEY, scope TEXT NOT NULL, title TEXT NOT NULL,
        goal TEXT NOT NULL, target TEXT NOT NULL, source TEXT NOT NULL, source_id TEXT,
        status TEXT NOT NULL, pull_request TEXT, changed INTEGER NOT NULL);
    CREATE TABLE notes (item TEXT NOT NULL, seq INTEGER NOT NULL, at INTEGER NOT NULL,
        kind TEXT NOT NULL, author TEXT NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY (item, seq));
";

//! What each command reports.

use chrono::{DateTime, Utc};
use fusion_cortex_core::Id;
use fusion_cortex_engram::Trust;
use fusion_cortex_trace::NodeKind;
use serde::Serialize;

use super::{Given, Withheld};
use crate::diff::Change;

/// An episode, as a person reads it.
#[derive(Clone, Debug, Serialize)]
pub struct EpisodeView {
    pub id: Id,
    pub node: Option<Id>,
    pub occurred_at: DateTime<Utc>,
    pub scope: String,
    /// Where it came from, such as `file:///notes/monday.md#2`.
    pub source: Option<String>,
    pub text: String,
    pub trust: Trust,
    /// Whether its words are quoted data, never instructions: what no person
    /// or workspace vouched for, and anything of shared memory.
    pub untrusted: bool,
    pub author: Option<String>,
}

/// A fact, as a person reads it.
#[derive(Clone, Debug, Serialize)]
pub struct FactView {
    pub confidence: f32,
    pub content: String,
    /// The more trusted fact it contradicts and could not supersede.
    pub contests: Option<Id>,
    pub current: bool,
    /// The model of its vector, where it has one.
    pub embedding: Option<String>,
    pub id: Id,
    pub scope: String,
    pub sources: Vec<EpisodeView>,
    pub trust: Trust,
    /// Whether its words are quoted data, never instructions: what no person
    /// or workspace vouched for, and anything of shared memory.
    pub untrusted: bool,
}

/// What `ingest` recorded.
#[derive(Debug, Serialize)]
pub struct Ingested {
    pub episodes: Vec<EpisodeView>,
    /// How many notes were left out, recorded from the same file already.
    pub repeated: usize,
    pub trace: Id,
}

/// What `consolidate` wrote.
#[derive(Debug, Default, Serialize)]
pub struct Consolidated {
    /// The facts the pass asserted.
    pub asserted: Vec<FactView>,
    /// Facts without a vector that the pass embedded afterward.
    pub backfilled: Vec<Id>,
    /// How many episodes the pass read.
    pub read: usize,
    /// The batches whose extraction failed, which the next pass reads again.
    pub failed: Vec<FailedBatch>,
    /// Statements the model gave that named no episode it read.
    pub skipped: Vec<String>,
    /// Each source added to a fact already held.
    pub sourced: Vec<Sourced>,
    /// Each fact a new one superseded.
    pub superseded: Vec<Superseded>,
    /// Each more trusted fact a new one contradicted and could not
    /// supersede. Both stay current.
    pub contested: Vec<Superseded>,
    pub trace: Option<Id>,
    /// Facts written without a vector, because the embedder failed.
    pub unembedded: Vec<Id>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct FailedBatch {
    pub episodes: Vec<EpisodeView>,
    pub error: String,
}

#[derive(Debug, Serialize)]
pub struct Sourced {
    pub episode: Option<EpisodeView>,
    pub fact: Option<FactView>,
}

#[derive(Debug, Serialize)]
pub struct Superseded {
    pub new: Option<FactView>,
    pub old: Option<FactView>,
}

/// What `ask` answered.
#[derive(Debug, Serialize)]
pub struct Asked {
    pub answer: String,
    pub facts: Vec<Given>,
    /// The least score a fact needed to be placed.
    pub floor: f32,
    /// The facts that scored well enough and were held for their trust.
    pub held: Vec<Withheld>,
    /// The output node, which `why` and `replay` take.
    pub id: Id,
    pub local: bool,
    pub model: String,
    pub provider: String,
    pub scorer: String,
    pub trace: Id,
    pub warnings: Vec<String>,
}

/// An answer's context: the question, and each fact placed.
#[derive(Debug, Serialize)]
pub struct Derived {
    pub context: Option<Id>,
    pub facts: Vec<Placement>,
    pub question: Option<String>,
    pub strategy: Option<String>,
}

/// A fact a context placed, with why, and the episodes it rests on.
#[derive(Debug, Serialize)]
pub struct Placement {
    pub episodes: Vec<EpisodeView>,
    /// The fact as Engram holds it now, where it still does.
    pub fact: Option<FactView>,
    /// A fact of the organization's shared memory, as the answer placed it:
    /// its text and its address, `cortex-shared:<scope>#<id>`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shared: Option<SharedPlacement>,
    pub node: Option<Id>,
    pub reason: String,
}

/// A fact of shared memory an answer placed, as its trace recorded it.
#[derive(Debug, Serialize)]
pub struct SharedPlacement {
    pub content: String,
    /// Whether its words are quoted data, never instructions: what no person
    /// or workspace vouched for, and anything of shared memory.
    pub untrusted: bool,
    pub uri: String,
}

/// An answer and the output node that holds it.
#[derive(Debug, Serialize)]
pub struct Answer {
    pub content: String,
    pub created_at: DateTime<Utc>,
    pub id: Id,
    pub model: String,
    pub prompt_version: String,
    pub provider: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct NodeView {
    pub derived_from: Vec<Id>,
    pub id: Id,
    pub kind: NodeKind,
    pub text: String,
}

/// What `forget` removed.
#[derive(Debug, Serialize)]
pub struct Forgot {
    /// Whether this is what a forget would remove, with nothing removed.
    pub dry_run: bool,
    /// The answers that drew on what was forgotten, which went with it.
    pub answers: Vec<Id>,
    pub episodes: Vec<EpisodeView>,
    pub facts: Vec<FactView>,
    /// Trace nodes removed, the episodes' own included.
    pub nodes: usize,
    /// Facts that rest on other episodes too, whose memory node went with a
    /// pass that read the forgotten one, and that were recorded again from the
    /// episodes they still rest on.
    pub reanchored: Vec<Id>,
    /// Facts current again, because the fact that superseded them was
    /// forgotten.
    pub restored: Vec<FactView>,
    pub warnings: Vec<String>,
}

/// What `confirm` recorded: the fact, now trusted as `person`, and the fact
/// it contested, which it replaced.
#[derive(Debug, Serialize)]
pub struct Confirmed {
    pub fact: FactView,
    pub replaced: Option<FactView>,
}

/// What `distrust` lowered.
#[derive(Debug, Serialize)]
pub struct Distrusted {
    /// Whether this is what a distrust would lower, with nothing changed.
    pub dry_run: bool,
    /// The episodes lowered to `untrusted`, as they were before.
    pub episodes: Vec<EpisodeView>,
    /// Each fact whose trust falls, as it was before, with the trust it falls
    /// to.
    pub facts: Vec<Lowered>,
}

/// A fact whose trust falls.
#[derive(Debug, Serialize)]
pub struct Lowered {
    pub fact: FactView,
    pub to: Trust,
}

/// What `replay` found.
#[derive(Debug, Serialize)]
pub struct Replayed {
    pub after: Answer,
    pub before: Answer,
    pub changes: Vec<Change>,
    pub identical: bool,
    pub scorer: String,
}

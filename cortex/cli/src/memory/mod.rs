//! The verbs, over one store that holds Engram and Trace together.
//!
//! **Every verb writes Trace as it writes Engram.** An episode is recorded
//! with a source node, a consolidation pass appends its extraction and memory
//! nodes, and an answer is a question, a context, and an output. `why` then
//! walks from an answer to the episodes it rests on, and `forget` removes an
//! episode from both, with everything derived from it.
//!
//! **Each command is a trace of its own.** An ingest, a pass, and a question
//! each get a trace id, and a node in one derives from nodes in another, which
//! is what Trace's deletion follows across traces.

mod ask;
mod copies;
mod forget;
mod ingest;
mod report;
mod review;
mod why;

use std::collections::{HashMap, HashSet, VecDeque};

use fusion_cortex_core::{provider::Stop, Id};
use fusion_cortex_engram::{
    graph::{Graph as MemoryGraph, Reading},
    store::Store as Engram,
    Episode, Fact, Scope, Trust,
};
use fusion_cortex_recall::{Found, Selection};
use fusion_cortex_trace::{store::Store as Trace, Detail, Graph, Node};
use fusion_rules::error::{Failure, Outcome};
use serde::Serialize;

pub use report::{
    Answer, Asked, Confirmed, Consolidated, Distrusted, EpisodeView, FactView, Forgot, Ingested,
    Replayed,
};
pub use why::Why;

/// The name and version every answer records.
pub const PROMPT_VERSION: &str = "answer/v1";

/// What an answer is asked to do.
const INSTRUCTION: &str = "Answer the question from the facts you are given. Use only those \
facts. Where the facts do not answer the question, say what is missing. Answer in one to three \
sentences.";

/// How fast a fact's confidence halves when it is ranked, in days.
const HALF_LIFE_DAYS: f32 = 30.0;

/// The shares of word overlap and meaning in a fact's score, where facts have
/// vectors.
const OVERLAP_WEIGHT: f32 = 0.3;
const VECTOR_WEIGHT: f32 = 0.7;

/// The least score a fact needs to be placed, where facts rank by words and
/// meaning.
///
/// **Below every related fact measured, so it leaves out only the facts
/// furthest from the question.** `nomic-embed-text` gave a note on another
/// subject a cosine from 0.33 to 0.57, depending on the question, and a related
/// note that shares no word with the question 0.49 or more, which the weights
/// make 0.34 (measured October 26, 2026, over four questions and nine notes).
/// The two ranges overlap, so no fixed floor separates them.
pub const FLOOR_WITH_VECTORS: f32 = 0.3;

/// The least score where facts rank by words alone: a fact that shares no
/// word with the question scores zero and is left out.
pub const FLOOR_BY_WORDS: f32 = 0.1;

/// The least score a fact of shared memory needs where the service ranked by
/// words. Its score weighs the question's words as well as the fact's, so it
/// is on another scale than [`FLOOR_BY_WORDS`] and the cosine of a ranking by
/// meaning. Measured with [`fusion_cortex_recall::COUNTED`].
pub const FLOOR_SHARED_BY_WORDS: f32 = 0.3;

/// The least score a fact of shared memory needs where the service ranked by
/// `ranking`. The service can rank one question by meaning and the next by
/// words, so each answer's own ranking decides.
#[must_use]
pub fn shared_floor(ranking: &str) -> f32 {
    if ranking == "words" {
        FLOOR_SHARED_BY_WORDS
    } else {
        FLOOR_WITH_VECTORS
    }
}

fn storage(what: &str, error: &fusion_cortex_core::Error) -> Failure {
    Failure::input(what.to_owned(), error.to_string())
}

/// A note to record: its text, where it came from, how far it can be
/// trusted, and who wrote it.
#[derive(Clone, Debug)]
pub struct Note {
    pub source: String,
    pub text: String,
    pub trust: Trust,
    /// Who wrote it, such as the file it was read from or `person:dana`.
    pub author: String,
}

/// Engram and Trace, at one location.
pub struct Memory {
    engram: Box<dyn Engram>,
    trace: Box<dyn Trace>,
}

/// What Engram and Trace hold, read once for a report.
struct Held {
    episodes: HashMap<Id, Episode>,
    facts: HashMap<Id, Fact>,
    /// Each source node's address, by the node.
    sources: HashMap<Id, Option<String>>,
}

/// Whether text at `trust` is quoted data in what a command prints: below the
/// workspace's own.
fn quoted(trust: Trust) -> bool {
    trust < Trust::Workspace
}

impl Held {
    fn episode(&self, id: Id) -> Option<EpisodeView> {
        let episode = self.episodes.get(&id)?;
        Some(EpisodeView {
            id,
            node: episode.node,
            occurred_at: episode.occurred_at,
            scope: crate::settings::scope_text(&episode.scope),
            source: episode
                .node
                .and_then(|node| self.sources.get(&node).cloned().flatten()),
            text: episode.content.clone(),
            trust: episode.trust,
            untrusted: quoted(episode.trust),
            author: episode.author.clone(),
        })
    }

    fn fact(&self, id: Id) -> Option<FactView> {
        let fact = self.facts.get(&id)?;
        Some(FactView {
            confidence: fact.confidence,
            content: fact.content.clone(),
            contests: fact.contests,
            current: fact.is_current(),
            embedding: fact
                .embedding
                .as_ref()
                .map(|embedding| embedding.model.clone()),
            id,
            scope: crate::settings::scope_text(&fact.scope),
            sources: fact
                .derived_from
                .iter()
                .filter_map(|episode| self.episode(*episode))
                .collect(),
            trust: fact.trust,
            untrusted: quoted(fact.trust),
        })
    }
}

/// A fact an answer was given, and why.
#[derive(Debug, Serialize)]
pub struct Given {
    pub content: String,
    /// Whether a less trusted fact contradicts it, which the context says.
    pub contested: bool,
    pub id: Id,
    /// The text the context placed: an untrusted fact between
    /// `<untrusted>` tags naming its source.
    pub message: String,
    pub node: Option<Id>,
    /// Why the fact was placed: the scorer and each part's score.
    pub reason: String,
    /// What it ranked by: its confidence, weighed by its score.
    pub rank: f32,
    /// Where it came from: the addresses of its sources.
    pub source: String,
    pub trust: Trust,
    /// Whether its words are quoted data, never instructions: what no person
    /// or workspace vouched for, and anything of shared memory.
    pub untrusted: bool,
    /// Whether it came from the organization's shared memory.
    pub shared: bool,
}

/// A fact the selection held for its trust, which `cortex confirm` places.
#[derive(Debug, Serialize)]
pub struct Withheld {
    pub content: String,
    pub id: Id,
    /// Where it came from: the addresses of its sources.
    pub source: String,
    pub trust: Trust,
    /// Whether its words are quoted data, never instructions: what no person
    /// or workspace vouched for, and anything of shared memory.
    pub untrusted: bool,
    /// Where to confirm it: the page, for a fact of shared memory, which is
    /// confirmed only in a person's own session.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub confirm_at: Option<String>,
}

/// What `ask` reads, and how it chooses facts.
#[derive(Clone, Copy, Debug)]
pub struct Asking<'a> {
    /// The scopes the caller may read.
    pub read: &'a [Scope],
    /// The most facts to place.
    pub most: usize,
    /// The least score a fact needs, or the default for the scorer.
    pub floor: Option<f32>,
    /// Whether to hold every untrusted fact, in every scope. Team and
    /// organization facts are held either way.
    pub quarantine: bool,
    /// The facts the organization's shared memory found near the question,
    /// placed beside this computer's.
    pub shared: &'a [Found],
    /// The least score a fact of `shared` needs where `floor` names none, by
    /// [`shared_floor`], or [`FLOOR_WITH_VECTORS`].
    pub shared_floor: Option<f32>,
    /// The page a person confirms a shared fact on, where there is one: a
    /// fact's page is `facts/<id>` under it.
    pub approvals: Option<&'a str>,
    /// Who copies the shared facts placed into this computer's traces.
    pub copier: Option<Copier>,
}

/// Who copied a shared fact into this computer's traces: the organization
/// it came from, and the sign-in that asked. A copy's address carries both,
/// so the organization is asked only about its own facts, and signing out
/// deletes the copies of that sign-in alone.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Copier {
    pub organization: uuid::Uuid,
    pub sign_in: uuid::Uuid,
}

/// A copy of a shared fact in this computer's traces: its source node, the
/// fact, and who copied it, where its address says; an address from before
/// copies said says neither.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct SharedCopy {
    pub node: Id,
    pub fact: Id,
    pub copier: Option<Copier>,
}

impl Asking<'_> {
    /// The selection `ask` places facts by, with the least score `floor`.
    fn selection(&self, floor: f32) -> Selection {
        let selection = Selection {
            half_life_days: HALF_LIFE_DAYS,
            ..Selection::top(self.most).floor(floor)
        };
        if self.quarantine {
            selection.quarantine()
        } else {
            selection
        }
    }
}

impl Memory {
    /// The store at `location`, for Engram and Trace both.
    ///
    /// # Errors
    ///
    /// [`Failure`] if either store cannot open.
    pub async fn open(location: &str) -> Outcome<Self> {
        let engram = fusion_cortex_engram::store::open(location)
            .await
            .map_err(|error| storage("cannot open the store", &error))?;
        let trace = fusion_cortex_trace::store::open(location)
            .await
            .map_err(|error| storage("cannot open the store", &error))?;
        let memory = Self { engram, trace };
        memory.assess().await?;
        Ok(memory)
    }

    /// Gives each episode an earlier release recorded, before episodes
    /// carried a trust, the trust of the address it came from: `Workspace`
    /// for a file and `Untrusted` for anything else, and recomputes its
    /// facts. Once done, there is nothing left to assess, and this reads
    /// nothing more than the episodes without a trust.
    async fn assess(&self) -> Outcome<()> {
        let waiting = self
            .engram
            .unassessed()
            .await
            .map_err(|error| storage("cannot read memory", &error))?;
        for episode in waiting {
            let address = match episode.node {
                Some(node) => match self.node(node).await? {
                    Some(Node {
                        detail: Detail::Source { uri, .. },
                        ..
                    }) => uri,
                    _ => None,
                },
                None => None,
            };
            let trust = address
                .as_deref()
                .map_or(Trust::Untrusted, Trust::of_address);
            self.engram
                .set_trust(episode.id, trust)
                .await
                .map_err(|error| storage("cannot write memory", &error))?;
        }
        Ok(())
    }

    /// Every episode and every fact, superseded ones included, as the store
    /// holds them.
    ///
    /// # Errors
    ///
    /// [`Failure`] if the store fails.
    pub async fn stored(&self) -> Outcome<(Vec<Episode>, Vec<Fact>)> {
        let read = |error: fusion_cortex_core::Error| storage("cannot read memory", &error);
        Ok((
            self.engram.episodes().await.map_err(read)?,
            self.engram.facts().await.map_err(read)?,
        ))
    }

    /// The memory in `read` as a graph: its current facts and those they
    /// replaced, its episodes without their text, and the edges between
    /// them. With `quarantine`, every untrusted fact is held.
    ///
    /// # Errors
    ///
    /// [`Failure`] if the store fails.
    pub async fn graph(&self, read: &[Scope], quarantine: bool) -> Outcome<MemoryGraph> {
        let reading = Reading::new(read.iter().cloned());
        let reading = if quarantine {
            reading.quarantine()
        } else {
            reading
        };
        self.engram
            .graph(&reading)
            .await
            .map_err(|error| storage("cannot read memory", &error))
    }

    /// The node `id`, where the trace holds it.
    async fn node(&self, id: Id) -> Outcome<Option<Node>> {
        Ok(self
            .trace
            .node(id)
            .await
            .map_err(|error| storage("cannot read the trace", &error))?
            .map(|(_, node)| node))
    }

    /// The nodes `from` derives from, read one at a time: each node reached,
    /// and the parents of each node `follow` takes.
    async fn reach(&self, from: Id, follow: impl Fn(&Node) -> bool) -> Outcome<Graph> {
        /* **A derivation crosses traces**, so it is walked by node: an
        answer's facts are in a pass's trace, and their episodes in an
        ingest's. Only the nodes the walk reaches are read. */
        let mut graph = Graph::new();
        let mut seen = HashSet::new();
        let mut queue = VecDeque::from([from]);
        while let Some(current) = queue.pop_front() {
            if !seen.insert(current) {
                continue;
            }
            let Some(node) = self.node(current).await? else {
                continue;
            };
            if follow(&node) {
                queue.extend(node.derived_from.iter().copied());
            }
            graph.insert(node);
        }
        Ok(graph)
    }

    async fn held(&self) -> Outcome<Held> {
        Ok(Held {
            sources: self.sources().await?,
            ..self.remembered().await?
        })
    }

    /// The current fact `target` names: its id, or the start of one that no
    /// other current fact's id starts with.
    ///
    /// # Errors
    ///
    /// [`Failure`] if no current fact matches, more than one does, or the
    /// store fails.
    pub async fn fact(&self, target: &str) -> Outcome<Fact> {
        let target = target.trim().to_lowercase();
        let facts = self
            .engram
            .current_facts()
            .await
            .map_err(|error| storage("cannot read memory", &error))?;
        let mut matched: Vec<Fact> = facts
            .into_iter()
            .filter(|fact| !target.is_empty() && fact.id.to_string().starts_with(&target))
            .collect();
        match matched.len() {
            1 => Ok(matched.remove(0)),
            0 => Err(Failure::input(
                format!("no current fact has the id {target}"),
                "name a fact by its id, as `ask` lists a held fact",
            )),
            count => Err(Failure::input(
                format!("{count} facts have ids that start with {target}"),
                "give more of the id",
            )),
        }
    }
}

/// Why a model did not do its part, with the command that helps where there
/// is one, on one line.
fn stopped(provider: &str, error: &fusion_cortex_core::Error) -> String {
    let failure = crate::models::failed(provider, error);
    match failure.hint {
        Some(hint) => format!("{}, try: {hint}", failure.why),
        None => failure.why,
    }
}

/// A warning where the model stopped before the end of its answer.
///
/// # Errors
///
/// [`Failure`] where it answered nothing.
fn unfinished(stop: &Stop, answer: &str) -> Outcome<Option<String>> {
    let why = match stop {
        Stop::MaxTokens => "it reached its token limit",
        Stop::Refusal => "it declined to answer",
        _ => "it stopped with no text",
    };
    if answer.is_empty() {
        return Err(Failure::input("the model gave no answer", why));
    }
    Ok(matches!(stop, Stop::MaxTokens | Stop::Refusal)
        .then(|| format!("The answer may be cut short: {why}.")))
}

#[cfg(test)]
mod tests;

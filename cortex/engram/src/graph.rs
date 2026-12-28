//! A store's memory as one reader may see it: facts, the episodes they rest
//! on, and the edges between them.
//!
//! [`Store::graph`](crate::store::Store::graph) reads it, and every backend
//! reads the same graph from the same memory, which the store's conformance
//! suite holds. The fields are those of the `cortex.brain/1` snapshot a team
//! memory view reads, so a server builds the snapshot's `facts` and `why`
//! from a graph without renaming anything.
//!
//! **A reader sees only the scopes it names.** A fact, an episode and an
//! edge outside them are left out, and so is every edge that would reach one:
//! a fact's `contests` and `sources` name only what the graph holds, and a
//! fact another scope contests reads as uncontested. A forgotten episode or
//! fact is gone from the store, so no graph holds it or an edge to it.
//!
//! **A graph never holds an episode's text.** An episode carries the first
//! [`SUMMARY`] characters of its content, as the hosted change log does.
//!
//! ```
//! use fusion_cortex_core::Id;
//! use fusion_cortex_engram::{graph::{Graph, Kind, Reading}, Episode, Fact, Memory, Scope, Trust};
//!
//! let mut memory = Memory::new();
//! let web = Scope::Project("web".into());
//! let said = Episode::new("Deploys go out on Fridays.", Id::new())
//!     .within(web.clone())
//!     .trusted(Trust::Person);
//! let episode = memory.record(said);
//! let fact = Fact::new("Deploys go out on Fridays.", vec![episode], 0.9);
//! let id = fact.id;
//! memory.assert_fact(fact, None);
//!
//! let graph = Graph::of(memory.facts().to_vec(), memory.episodes().to_vec(), &[], &Reading::new([web]));
//! assert_eq!(graph.facts[0].id, id);
//! assert_eq!(graph.facts[0].sources[0].episode, episode);
//! assert_eq!(graph.edges[0].kind, Kind::Derived);
//!
//! let elsewhere = Graph::of(memory.facts().to_vec(), memory.episodes().to_vec(), &[], &Reading::new([Scope::Organization]));
//! assert!(elsewhere.facts.is_empty() && elsewhere.episodes.is_empty() && elsewhere.edges.is_empty());
//! ```

use std::collections::{BTreeMap, HashMap, HashSet};

use chrono::{DateTime, Utc};
use fusion_cortex_core::Id;
use serde::{Deserialize, Serialize};

use crate::{Episode, Fact, Scope, Trust};

/// The most characters of an episode's content a graph carries, the length
/// of a summary in the hosted change log.
pub const SUMMARY: usize = 200;

/// The half-life a graph decays confidence over by default, Recall's.
pub const HALF_LIFE_DAYS: f32 = 30.0;

/// Who reads a graph, and when: the scopes they may read, the time
/// confidence decays to, and the trust a fact needs to be placed rather than
/// held.
#[derive(Clone, Debug, PartialEq)]
pub struct Reading {
    /// The scopes the reader may read. A scope matches only itself.
    pub scopes: Vec<Scope>,
    /// The time each fact's confidence decays to.
    pub at: DateTime<Utc>,
    /// The half-life confidence decays over.
    pub half_life_days: f32,
    /// Whether every untrusted fact is held, in every scope. Without it, an
    /// untrusted fact is held in a team or organization scope, as Recall's
    /// `Selection` holds it.
    pub quarantine: bool,
    /// Whether the reader reads every scope the store holds, whatever
    /// `scopes` names, as a member of a shared store does.
    pub every: bool,
}

impl Reading {
    /// A reading of `scopes` now, at Recall's half-life, holding untrusted
    /// facts in team and organization scopes.
    #[must_use]
    pub fn new(scopes: impl IntoIterator<Item = Scope>) -> Self {
        Self {
            scopes: scopes.into_iter().collect(),
            at: crate::now(),
            half_life_days: HALF_LIFE_DAYS,
            quarantine: false,
            every: false,
        }
    }

    /// A reading of every scope the store holds, now, holding untrusted
    /// facts in team and organization scopes.
    #[must_use]
    pub fn every() -> Self {
        Self {
            every: true,
            ..Self::new([])
        }
    }

    /// The same reading, with confidence decayed to `at`.
    #[must_use]
    pub fn at(self, at: DateTime<Utc>) -> Self {
        Self { at, ..self }
    }

    /// The same reading, decaying confidence over `days`.
    #[must_use]
    pub fn half_life(self, days: f32) -> Self {
        Self {
            half_life_days: days,
            ..self
        }
    }

    /// A reading of `scopes` as hosted team memory reads them: holding every
    /// untrusted fact in every scope, as `GET facts` does.
    #[must_use]
    pub fn hosted(scopes: impl IntoIterator<Item = Scope>) -> Self {
        Self::new(scopes).quarantine()
    }

    /// The same reading, holding every untrusted fact in every scope, as
    /// hosted team memory does.
    #[must_use]
    pub fn quarantine(self) -> Self {
        Self {
            quarantine: true,
            ..self
        }
    }

    /// Whether the reader may read `scope`.
    #[must_use]
    pub fn reads(&self, scope: &Scope) -> bool {
        self.every || self.scopes.contains(scope)
    }

    /// Whether `fact` waits for a person to confirm it before it is placed.
    #[must_use]
    pub fn holds(&self, fact: &Fact) -> bool {
        let shared = matches!(fact.scope, Scope::Team(_) | Scope::Organization);
        fact.trust == Trust::Untrusted && (shared || self.quarantine)
    }

    fn confidence(&self, fact: &Fact) -> f32 {
        #[expect(
            clippy::cast_precision_loss,
            reason = "an age in seconds, far below where a float loses a day"
        )]
        let days = (self.at - fact.updated_at).num_seconds() as f32 / 86_400.0;
        fact.decayed_confidence(days, self.half_life_days)
    }
}

/// What an episode is to a fact.
#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    /// The fact was distilled from it.
    Derived,
    /// It said the fact again after the fact was distilled.
    Reinforced,
}

/// One of a fact's episodes, as a fact in a graph lists it.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Source {
    pub episode: Id,
    /// Who wrote the episode, where it says.
    pub author: Option<String>,
    /// When the episode happened.
    pub at: DateTime<Utc>,
    pub role: Role,
}

/// A fact as a graph holds it: the snapshot's fact.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Node {
    pub id: Id,
    pub content: String,
    pub scope: Scope,
    pub trust: Trust,
    /// From 0 to 1, after decay to the reading's time.
    pub confidence: f32,
    /// Whether it waits for a person to confirm it.
    pub held: bool,
    /// Whether a fact in the graph contests it.
    pub contested: bool,
    /// The more trusted fact it contests, where the graph holds that fact.
    pub contests: Option<Id>,
    /// The fact that replaced it. Set only on a fact in
    /// [`Graph::superseded`].
    pub superseded_by: Option<Id>,
    pub updated_at: DateTime<Utc>,
    /// Its episodes in the graph, those it was distilled from first, each in
    /// the order it happened.
    pub sources: Vec<Source>,
    /// The newest change in a shared store's log that touched it. A store
    /// keeps no log, so a graph leaves it unset for the server to fill.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seq: Option<i64>,
}

/// An episode as a graph holds it, without its text.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Moment {
    pub id: Id,
    pub author: Option<String>,
    /// When it happened.
    pub at: DateTime<Utc>,
    pub scope: Scope,
    pub trust: Trust,
    /// The first [`SUMMARY`] characters of its content.
    pub summary: String,
    /// Whether it waits for a consolidation pass.
    pub pending: bool,
}

/// What an edge says.
#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    /// From a fact to an episode it was distilled from.
    Derived,
    /// From a fact to an episode that said it again.
    Reinforced,
    /// From a fact to the fact it replaced.
    Supersedes,
    /// From a fact to the more trusted fact it contests.
    Contests,
}

/// An edge between two items a graph holds.
#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
pub struct Edge {
    pub from: Id,
    pub to: Id,
    pub kind: Kind,
}

/// One episode in a fact's lineage, with its summary and trust.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Cited {
    pub episode: Id,
    pub author: Option<String>,
    pub at: DateTime<Utc>,
    pub role: Role,
    pub summary: String,
    pub trust: Trust,
}

/// A fact's lineage: the snapshot's `why` entry.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Why {
    pub fact: Node,
    pub sources: Vec<Cited>,
    /// The facts it replaced, the nearest first, as far back as the graph
    /// holds them.
    pub supersedes: Vec<Node>,
    pub superseded_by: Option<Id>,
    /// The facts in the graph that contest it.
    pub contested_by: Vec<Id>,
}

/// Memory as one reader may see it.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Graph {
    /// The current facts, held ones included, by id, which is the order they
    /// were made.
    pub facts: Vec<Node>,
    /// The facts the current ones replaced, as far back as each lineage stays
    /// in the reader's scopes, by id.
    pub superseded: Vec<Node>,
    /// Every episode in the reader's scopes, in the order it happened.
    pub episodes: Vec<Moment>,
    /// Every edge between two items above, sorted.
    pub edges: Vec<Edge>,
    /// The newest change in a shared store's log as the graph was read, for
    /// a view to follow the change stream from. A store keeps no log, so it
    /// is unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seq: Option<i64>,
    /// Each current fact's owner, in a shared store, read in the same
    /// snapshot as the facts: who a reader is told a fact came from, such as
    /// a source. Empty in a store that keeps no owners. Never serialized: a
    /// caller tells a reader what it needs of it, and no owner's principal
    /// leaves in a graph's JSON.
    #[serde(skip)]
    pub owners: HashMap<Id, String>,
}

impl Graph {
    /// The graph of `facts` and `episodes` for `reading`, where `pending`
    /// names the episodes that wait for a consolidation pass. This is what
    /// every store's [`graph`](crate::store::Store::graph) returns.
    #[must_use]
    pub fn of(facts: Vec<Fact>, episodes: Vec<Episode>, pending: &[Id], reading: &Reading) -> Self {
        let pending: HashSet<Id> = pending.iter().copied().collect();
        let mut episodes: Vec<Episode> = episodes
            .into_iter()
            .filter(|episode| reading.reads(&episode.scope))
            .collect();
        episodes.sort_by_key(|episode| (episode.occurred_at, episode.id));
        let read: HashMap<Id, &Episode> = episodes
            .iter()
            .map(|episode| (episode.id, episode))
            .collect();

        let facts: HashMap<Id, Fact> = facts
            .into_iter()
            .filter(|fact| reading.reads(&fact.scope))
            .map(|fact| (fact.id, fact))
            .collect();
        let mut current: Vec<Id> = facts
            .values()
            .filter(|fact| fact.is_current())
            .map(|fact| fact.id)
            .collect();
        current.sort();

        let superseded = replaced(&facts, &current);
        let kept: HashSet<Id> = current.iter().chain(&superseded).copied().collect();
        let newer: HashMap<Id, Id> = facts
            .values()
            .filter_map(|fact| Some((fact.id, fact.superseded_by?)))
            .filter(|(_, newer)| facts.contains_key(newer))
            .collect();
        let node = |id: &Id| node(&facts[id], &read, &kept, &newer, reading);
        let mut nodes: Vec<Node> = current.iter().map(node).collect();
        let mut older: Vec<Node> = superseded.iter().map(node).collect();
        // A held fact marks nothing: until a person confirms it, the fact it
        // contests reads as uncontested, so unreviewed text cannot cast doubt.
        let contested: HashSet<Id> = nodes
            .iter()
            .chain(&older)
            .filter(|node| !node.held)
            .filter_map(|node| node.contests)
            .collect();
        for node in nodes.iter_mut().chain(older.iter_mut()) {
            node.contested = contested.contains(&node.id);
        }
        let edges = edges(nodes.iter().chain(&older));

        Self {
            facts: nodes,
            superseded: older,
            episodes: episodes
                .iter()
                .map(|episode| Moment {
                    id: episode.id,
                    author: episode.author.clone(),
                    at: episode.occurred_at,
                    scope: episode.scope.clone(),
                    trust: episode.trust,
                    summary: summary(&episode.content),
                    pending: pending.contains(&episode.id),
                })
                .collect(),
            edges,
            seq: None,
            owners: HashMap::new(),
        }
    }

    /// Adds each of `pairs`, a fact and a fact it contests past its first,
    /// by the rules `Graph::of` keeps for a fact's first: a replaced fact
    /// contests nothing, so the fact that contests must be current; a held
    /// fact marks nothing and draws no edge until a person confirms it; the
    /// fact it contests must be one the graph holds; and a contest of a
    /// replaced fact is of the fact that stands in its place.
    pub fn add_contests(&mut self, pairs: impl IntoIterator<Item = (Id, Id)>) {
        let current: HashMap<Id, bool> =
            self.facts.iter().map(|node| (node.id, node.held)).collect();
        let held: HashSet<Id> = self
            .facts
            .iter()
            .chain(&self.superseded)
            .map(|node| node.id)
            .collect();
        let newer: HashMap<Id, Id> = self
            .superseded
            .iter()
            .filter_map(|node| Some((node.id, node.superseded_by?)))
            .collect();
        let mut contested = HashSet::new();
        for (from, to) in pairs {
            let to = standing(&newer, to);
            let marks =
                current.get(&from).is_some_and(|held| !held) && held.contains(&to) && from != to;
            if marks {
                self.edges.push(Edge {
                    from,
                    to,
                    kind: Kind::Contests,
                });
                contested.insert(to);
            }
        }
        for node in self.facts.iter_mut().chain(self.superseded.iter_mut()) {
            node.contested |= contested.contains(&node.id);
        }
        self.edges.sort();
        self.edges.dedup();
    }

    /// Keeps the newest `most` current facts, in the order they were made,
    /// and what they reach: the facts they replaced, as far back as the
    /// graph holds, and the episodes they and those rest on or were said
    /// again in. An edge stays where both its ends do, so a contest with a
    /// current fact left out is left out too. Returns how many current facts
    /// the graph held before.
    pub fn newest(&mut self, most: usize) -> usize {
        let total = self.facts.len();
        if total <= most {
            return total;
        }
        self.facts.drain(..total - most);
        let mut kept: HashSet<Id> = self.facts.iter().map(|node| node.id).collect();
        let older: HashSet<Id> = self.superseded.iter().map(|node| node.id).collect();
        loop {
            let before = kept.len();
            for edge in &self.edges {
                if edge.kind == Kind::Supersedes
                    && kept.contains(&edge.from)
                    && older.contains(&edge.to)
                {
                    kept.insert(edge.to);
                }
            }
            if kept.len() == before {
                break;
            }
        }
        self.superseded.retain(|node| kept.contains(&node.id));
        let episodes: HashSet<Id> = self
            .edges
            .iter()
            .filter(|edge| {
                matches!(edge.kind, Kind::Derived | Kind::Reinforced) && kept.contains(&edge.from)
            })
            .map(|edge| edge.to)
            .chain(
                self.facts
                    .iter()
                    .chain(&self.superseded)
                    .flat_map(|node| node.sources.iter().map(|source| source.episode)),
            )
            .collect();
        self.episodes.retain(|moment| episodes.contains(&moment.id));
        self.edges.retain(|edge| {
            kept.contains(&edge.from) && (kept.contains(&edge.to) || episodes.contains(&edge.to))
        });
        self.owners.retain(|fact, _| kept.contains(fact));
        total
    }

    /// Each current fact's lineage, by its id: the snapshot's `why`. A
    /// source or a replaced fact the graph no longer holds, such as one a
    /// caller removed after the read, is left out of it.
    #[must_use]
    pub fn why(&self) -> BTreeMap<Id, Why> {
        let nodes: HashMap<Id, &Node> = self
            .facts
            .iter()
            .chain(&self.superseded)
            .map(|node| (node.id, node))
            .collect();
        let moments: HashMap<Id, &Moment> = self
            .episodes
            .iter()
            .map(|moment| (moment.id, moment))
            .collect();
        let mut replaced: HashMap<Id, Vec<Id>> = HashMap::new();
        let mut contested_by: HashMap<Id, Vec<Id>> = HashMap::new();
        for edge in &self.edges {
            match edge.kind {
                Kind::Supersedes => replaced.entry(edge.from).or_default().push(edge.to),
                Kind::Contests => contested_by.entry(edge.to).or_default().push(edge.from),
                Kind::Derived | Kind::Reinforced => {}
            }
        }
        self.facts
            .iter()
            .map(|fact| {
                let mut supersedes = Vec::new();
                let mut seen = HashSet::from([fact.id]);
                let mut level = vec![fact.id];
                while !level.is_empty() {
                    let mut next = Vec::new();
                    for newer in level {
                        for older in replaced.get(&newer).into_iter().flatten() {
                            if let Some(node) = nodes.get(older) {
                                if seen.insert(*older) {
                                    supersedes.push((*node).clone());
                                    next.push(*older);
                                }
                            }
                        }
                    }
                    level = next;
                }
                let sources = fact
                    .sources
                    .iter()
                    .filter_map(|source| {
                        let moment = moments.get(&source.episode)?;
                        Some(Cited {
                            episode: source.episode,
                            author: source.author.clone(),
                            at: source.at,
                            role: source.role,
                            summary: moment.summary.clone(),
                            trust: moment.trust,
                        })
                    })
                    .collect();
                let why = Why {
                    fact: fact.clone(),
                    sources,
                    supersedes,
                    superseded_by: fact.superseded_by,
                    contested_by: contested_by.get(&fact.id).cloned().unwrap_or_default(),
                };
                (fact.id, why)
            })
            .collect()
    }
}

/// The facts the `current` ones replaced, walking back through each lineage
/// and stopping where it leaves `facts`, by id. A cycle ends the walk, as the
/// store's own walk ends it.
fn replaced(facts: &HashMap<Id, Fact>, current: &[Id]) -> Vec<Id> {
    let mut replaced: HashMap<Id, Vec<Id>> = HashMap::new();
    for fact in facts.values() {
        if let Some(newer) = fact.superseded_by {
            replaced.entry(newer).or_default().push(fact.id);
        }
    }
    let mut superseded: Vec<Id> = Vec::new();
    let mut seen: HashSet<Id> = current.iter().copied().collect();
    let mut waiting: Vec<Id> = current.to_vec();
    while let Some(newer) = waiting.pop() {
        for older in replaced.get(&newer).into_iter().flatten() {
            if seen.insert(*older) {
                superseded.push(*older);
                waiting.push(*older);
            }
        }
    }
    superseded.sort();
    superseded
}

/// The fact the chain of `from` ends in, by what replaced each fact in
/// `newer`: as far as a reader's scopes hold it. A cycle ends the walk.
fn standing(newer: &HashMap<Id, Id>, from: Id) -> Id {
    let mut seen = HashSet::new();
    let mut last = from;
    while let Some(next) = newer.get(&last) {
        if !seen.insert(last) {
            break;
        }
        last = *next;
    }
    last
}

/// `fact` as a graph holds it, with only the episodes in `read` as its
/// sources and only the facts in `kept` as what it contests or what replaced
/// it, where what it contests is the fact that stands by `newer`. Whether it
/// is contested is set once every node is made.
fn node(
    fact: &Fact,
    read: &HashMap<Id, &Episode>,
    kept: &HashSet<Id>,
    newer: &HashMap<Id, Id>,
    reading: &Reading,
) -> Node {
    let mut sources: Vec<Source> = Vec::new();
    for (role, listed) in [
        (Role::Derived, &fact.derived_from),
        (Role::Reinforced, &fact.reinforced_by),
    ] {
        let mut found: Vec<Source> = listed
            .iter()
            .filter_map(|episode| read.get(episode))
            .map(|episode| Source {
                episode: episode.id,
                author: episode.author.clone(),
                at: episode.occurred_at,
                role,
            })
            .collect();
        found.sort_by_key(|source| (source.at, source.episode));
        found.dedup_by_key(|source| source.episode);
        sources.extend(found);
    }
    Node {
        id: fact.id,
        content: fact.content.clone(),
        scope: fact.scope.clone(),
        trust: fact.trust,
        confidence: reading.confidence(fact),
        held: reading.holds(fact),
        contested: false,
        // A replaced fact contests nothing: a store counts only current
        // contesters, and the fact that replaced it does not inherit the
        // contest.
        contests: fact
            .contests
            .map(|other| standing(newer, other))
            .filter(|other| fact.is_current() && kept.contains(other) && *other != fact.id),
        superseded_by: fact.superseded_by.filter(|newer| kept.contains(newer)),
        updated_at: fact.updated_at,
        sources,
        seq: None,
    }
}

/// Every edge `nodes` name, sorted, each once.
fn edges<'a>(nodes: impl IntoIterator<Item = &'a Node>) -> Vec<Edge> {
    let mut edges: Vec<Edge> = Vec::new();
    for node in nodes {
        for source in &node.sources {
            let kind = match source.role {
                Role::Derived => Kind::Derived,
                Role::Reinforced => Kind::Reinforced,
            };
            edges.push(Edge {
                from: node.id,
                to: source.episode,
                kind,
            });
        }
        // A held fact's contest is no edge until a person confirms it, as it
        // marks nothing: the two always agree.
        if let Some(other) = node.contests.filter(|_| !node.held) {
            edges.push(Edge {
                from: node.id,
                to: other,
                kind: Kind::Contests,
            });
        }
        if let Some(newer) = node.superseded_by {
            edges.push(Edge {
                from: newer,
                to: node.id,
                kind: Kind::Supersedes,
            });
        }
    }
    edges.sort();
    edges.dedup();
    edges
}

/// The first [`SUMMARY`] characters of `text`.
fn summary(text: &str) -> String {
    text.chars().take(SUMMARY).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Memory;

    fn said(memory: &mut Memory, text: &str, scope: Scope, trust: Trust) -> Id {
        memory.record(Episode::new(text, Id::new()).within(scope).trusted(trust))
    }

    #[test]
    fn a_contest_from_another_scope_or_a_replaced_fact_is_no_contest() {
        let mut memory = Memory::new();
        let web = Scope::Project("web".into());
        let api = Scope::Project("api".into());
        let file = said(
            &mut memory,
            "deploys on tuesdays",
            web.clone(),
            Trust::Workspace,
        );
        let trusted = Fact::new("deploys on tuesdays", vec![file], 0.9);
        let trusted_id = trusted.id;
        memory.assert_fact(trusted, None);
        let page = said(
            &mut memory,
            "deploys on fridays",
            api.clone(),
            Trust::Untrusted,
        );
        let elsewhere = Fact::new("deploys on fridays", vec![page], 0.9);
        memory.assert_fact(elsewhere, Some(trusted_id));
        let graph = Graph::of(
            memory.facts().to_vec(),
            memory.episodes().to_vec(),
            &[],
            &Reading::new([web.clone()]),
        );
        assert!(
            !graph.facts[0].contested,
            "a contest from another scope stays there"
        );
        assert!(graph.edges.iter().all(|edge| edge.kind != Kind::Contests));

        let page = said(
            &mut memory,
            "deploys on fridays",
            web.clone(),
            Trust::Untrusted,
        );
        let contester = Fact::new("deploys on fridays", vec![page], 0.9);
        let contester_id = contester.id;
        memory.assert_fact(contester, Some(trusted_id));
        let later = said(
            &mut memory,
            "deploys on saturdays",
            web.clone(),
            Trust::Untrusted,
        );
        memory.assert_fact(
            Fact::new("deploys on saturdays", vec![later], 0.9),
            Some(contester_id),
        );
        let graph = Graph::of(
            memory.facts().to_vec(),
            memory.episodes().to_vec(),
            &[],
            &Reading::new([web]),
        );
        let trusted = graph
            .facts
            .iter()
            .find(|node| node.id == trusted_id)
            .unwrap();
        let contests = graph
            .edges
            .iter()
            .filter(|edge| edge.kind == Kind::Contests)
            .count();
        let replaced = graph
            .superseded
            .iter()
            .find(|node| node.id == contester_id)
            .unwrap();
        assert_eq!(replaced.contests, None);
        assert_eq!(
            trusted.contested,
            contests > 0,
            "contested agrees with the edges"
        );
        assert!(
            graph.why()[&trusted_id]
                .contested_by
                .iter()
                .all(|id| *id != contester_id),
            "a replaced fact contests nothing"
        );
    }

    #[test]
    fn a_contest_of_a_replaced_fact_is_of_the_fact_that_stands() {
        let web = Scope::Project("web".into());
        let api = Scope::Project("api".into());
        let mut memory = Memory::new();
        let mut add = |text: &str, scope: &Scope, trust, over| {
            let episode = said(&mut memory, text, scope.clone(), trust);
            memory.assert_fact(Fact::new(text, vec![episode], 0.9), over)
        };
        let first = add("on tuesdays", &web, Trust::Workspace, None);
        let further = add("at noon", &web, Trust::Workspace, None);
        let rival = add("on fridays", &web, Trust::Untrusted, Some(first));
        let second = add("on wednesdays", &web, Trust::Workspace, Some(first));
        let third = add("on thursdays", &web, Trust::Workspace, Some(second));
        let later = add("at one", &web, Trust::Workspace, Some(further));
        let away = add("on mondays", &api, Trust::Workspace, Some(third));

        let read = |reading: &Reading| {
            let mut graph = Graph::of(
                memory.facts().to_vec(),
                memory.episodes().to_vec(),
                &[],
                reading,
            );
            graph.add_contests([(rival, further)]);
            graph
        };
        let contests = |graph: &Graph| -> Vec<Id> {
            let mut to: Vec<Id> = graph
                .edges
                .iter()
                .filter(|edge| edge.kind == Kind::Contests && edge.from == rival)
                .map(|edge| edge.to)
                .collect();
            to.sort();
            to
        };
        let marked = |graph: &Graph| -> Vec<Id> {
            let mut marked: Vec<Id> = graph
                .facts
                .iter()
                .chain(&graph.superseded)
                .filter(|node| node.contested)
                .map(|node| node.id)
                .collect();
            marked.sort();
            marked
        };
        let sorted = |mut ids: Vec<Id>| {
            ids.sort();
            ids
        };

        let whole = read(&Reading::new([web.clone(), api.clone()]));
        assert_eq!(contests(&whole), sorted(vec![away, later]));
        assert_eq!(marked(&whole), sorted(vec![away, later]));
        let named = whole.facts.iter().find(|node| node.id == rival).unwrap();
        assert_eq!(named.contests, Some(away));

        // The chain leaves the reader's scopes past `third`, which goes with it.
        let one = read(&Reading::new([web.clone()]));
        assert_eq!(contests(&one), [later]);
        assert_eq!(marked(&one), [later]);

        let held = read(&Reading::hosted([web, api]));
        assert!(marked(&held).is_empty(), "a held fact marks nothing");
        assert!(contests(&held).is_empty());
    }

    #[test]
    fn a_held_fact_marks_nothing_until_it_is_confirmed() {
        let web = Scope::Project("web".into());
        let mut memory = Memory::new();
        let stated = said(
            &mut memory,
            "deploys on fridays",
            web.clone(),
            Trust::Person,
        );
        let trusted_id =
            memory.assert_fact(Fact::new("deploys on fridays", vec![stated], 0.9), None);
        let quoted = said(
            &mut memory,
            "a PR says sundays",
            web.clone(),
            Trust::Untrusted,
        );
        let rumor_id = memory.assert_fact(
            Fact::new("deploys on sundays", vec![quoted], 0.5),
            Some(trusted_id),
        );
        let graph = Graph::of(
            memory.facts().to_vec(),
            memory.episodes().to_vec(),
            &[],
            &Reading::hosted([web]),
        );
        let node = |id: Id| graph.facts.iter().find(|node| node.id == id).unwrap();
        assert!(
            node(rumor_id).held,
            "hosted memory holds an untrusted fact for a yes"
        );
        assert!(!node(trusted_id).contested, "a held fact marks nothing");
        assert!(
            graph.edges.iter().all(|edge| edge.kind != Kind::Contests),
            "and draws no contest"
        );
    }

    #[test]
    fn a_long_episode_carries_only_its_summary() {
        let mut memory = Memory::new();
        let long = "x".repeat(SUMMARY + 50);
        said(&mut memory, &long, Scope::Organization, Trust::Person);
        let graph = Graph::of(
            memory.facts().to_vec(),
            memory.episodes().to_vec(),
            &[],
            &Reading::new([Scope::Organization]),
        );
        assert_eq!(graph.episodes[0].summary.chars().count(), SUMMARY);
        let text = serde_json::to_string(&graph).unwrap();
        assert!(!text.contains(&long), "the text never leaves in full");
    }

    #[test]
    fn confidence_decays_to_the_readings_time() {
        let mut memory = Memory::new();
        let episode = said(&mut memory, "a", Scope::Organization, Trust::Person);
        let fact = Fact::new("a", vec![episode], 0.8);
        let at = fact.updated_at;
        memory.assert_fact(fact, None);
        let reading = Reading::new([Scope::Organization]).at(at + chrono::Duration::days(30));
        let graph = Graph::of(
            memory.facts().to_vec(),
            memory.episodes().to_vec(),
            &[],
            &reading,
        );
        assert!(
            (graph.facts[0].confidence - 0.4).abs() < 1e-3,
            "{}",
            graph.facts[0].confidence
        );
    }

    #[test]
    fn a_lineage_stops_where_it_leaves_the_readers_scopes() {
        let mut memory = Memory::new();
        let web = Scope::Project("web".into());
        let first = said(
            &mut memory,
            "one",
            Scope::Team("core".into()),
            Trust::Person,
        );
        let second = said(&mut memory, "two", web.clone(), Trust::Person);
        let third = said(&mut memory, "three", web.clone(), Trust::Person);
        let oldest = Fact::new("one", vec![first], 0.9);
        let middle = Fact::new("two", vec![second], 0.9);
        let newest = Fact::new("three", vec![third], 0.9);
        let (oldest_id, middle_id, newest_id) = (oldest.id, middle.id, newest.id);
        memory.assert_fact(oldest, None);
        memory.assert_fact(middle, Some(oldest_id));
        memory.assert_fact(newest, Some(middle_id));

        let graph = Graph::of(
            memory.facts().to_vec(),
            memory.episodes().to_vec(),
            &[],
            &Reading::new([web]),
        );
        assert_eq!(
            graph.facts.iter().map(|node| node.id).collect::<Vec<_>>(),
            [newest_id]
        );
        assert_eq!(
            graph
                .superseded
                .iter()
                .map(|node| node.id)
                .collect::<Vec<_>>(),
            [middle_id]
        );
        assert!(graph
            .edges
            .iter()
            .all(|edge| edge.to != oldest_id && edge.from != oldest_id));
        let why = graph.why();
        assert_eq!(why[&newest_id].supersedes.len(), 1);
        assert_eq!(why[&newest_id].supersedes[0].superseded_by, Some(newest_id));
    }
}

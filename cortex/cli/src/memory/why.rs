//! Where an answer or a fact came from, and the same call made again.

use std::collections::{HashMap, HashSet, VecDeque};

use fusion_cortex_core::{provider::Provider, Id};
use fusion_cortex_engram::Fact;
use fusion_cortex_recall::Part;
use fusion_cortex_trace::{
    chain::Record,
    replay::{Exact, Verdict},
    Detail, Graph, Node, NodeKind, Placed,
};
use fusion_rules::error::{Failure, Outcome};
use serde::Serialize;

use super::{
    ask::{answer, context, derivation, is_answer, source},
    report::{Answer, Derived, FactView, NodeView, Replayed},
    storage, Held, Memory,
};
use crate::diff::{self};

/// What `why` found.
#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Why {
    /// An answer, its context, the facts placed, and their episodes.
    Answer { answer: Answer, derivation: Derived },
    /// A fact and the episodes it rests on.
    Fact { fact: FactView },
    /// Any other node, and every node it derives from, nearest first.
    Node { nodes: Vec<NodeView> },
}

impl Memory {
    /// The nodes `ids` name that the trace holds, in one read.
    pub(super) async fn nodes(
        &self,
        ids: impl IntoIterator<Item = Id>,
    ) -> Outcome<HashMap<Id, Node>> {
        let mut ids: Vec<Id> = ids.into_iter().collect();
        ids.sort();
        ids.dedup();
        if ids.is_empty() {
            return Ok(HashMap::new());
        }
        Ok(self
            .trace
            .nodes(&ids)
            .await
            .map_err(|error| storage("cannot read the trace", &error))?
            .into_iter()
            .map(|(_, node)| (node.id, node))
            .collect())
    }

    /// `trace`'s links and steps as they are stored.
    ///
    /// # Errors
    ///
    /// [`Failure`] if the trace store fails.
    pub async fn record(&self, trace: Id) -> Outcome<Record> {
        self.trace
            .record(trace)
            .await
            .map_err(|error| storage("cannot read the trace", &error))
    }

    pub(super) async fn sources(&self) -> Outcome<HashMap<Id, Option<String>>> {
        Ok(self
            .trace
            .nodes_of(&[NodeKind::Source], None)
            .await
            .map_err(|error| storage("cannot read the trace", &error))?
            .into_iter()
            .filter_map(|(_, node)| match node.detail {
                Detail::Source { uri, .. } => Some((node.id, uri)),
                _ => None,
            })
            .collect())
    }

    /// What Engram holds, with no source addresses.
    pub(super) async fn remembered(&self) -> Outcome<Held> {
        let read = |error: fusion_cortex_core::Error| storage("cannot read memory", &error);
        Ok(Held {
            episodes: self
                .engram
                .episodes()
                .await
                .map_err(read)?
                .into_iter()
                .map(|episode| (episode.id, episode))
                .collect(),
            facts: self
                .engram
                .facts()
                .await
                .map_err(read)?
                .into_iter()
                .map(|fact| (fact.id, fact))
                .collect(),
            sources: HashMap::new(),
        })
    }

    /// The facts `facts` name and the episodes they derive from, each read by
    /// its id, with no source addresses.
    pub(super) async fn cited(&self, facts: impl IntoIterator<Item = Id>) -> Outcome<Held> {
        let mut held = Held {
            episodes: HashMap::new(),
            facts: HashMap::new(),
            sources: HashMap::new(),
        };
        for id in facts {
            if held.facts.contains_key(&id) {
                continue;
            }
            let fact = self
                .engram
                .fact(id)
                .await
                .map_err(|error| storage("cannot read memory", &error))?;
            if let Some(fact) = fact {
                self.cite(&mut held, fact).await?;
            }
        }
        Ok(held)
    }

    /// Adds `fact` to `held`, with each episode it derives from that `held`
    /// does not have.
    async fn cite(&self, held: &mut Held, fact: Fact) -> Outcome<()> {
        for id in &fact.derived_from {
            if held.episodes.contains_key(id) {
                continue;
            }
            let episode = self
                .engram
                .episode(*id)
                .await
                .map_err(|error| storage("cannot read memory", &error))?;
            if let Some(episode) = episode {
                held.episodes.insert(episode.id, episode);
            }
        }
        held.facts.insert(fact.id, fact);
        Ok(())
    }

    async fn find_answer(&self, target: Option<&str>) -> Outcome<Id> {
        let answers = self.answers().await?;
        let target = target.map(str::trim).filter(|target| !target.is_empty());
        let found = match target {
            None | Some("last") => answers.last().map(|node| node.id),
            Some(text) => {
                if let Ok(id) = uuid::Uuid::parse_str(text) {
                    answers
                        .iter()
                        .find(|node| node.id == Id(id))
                        .map(|node| node.id)
                } else {
                    let text = text.to_lowercase();
                    let newest_said = answers.iter().rposition(|node| match &node.detail {
                        Detail::Output { content, .. } => content.to_lowercase().contains(&text),
                        _ => false,
                    });
                    // Only answers newer than the newest one that said the
                    // text can beat it, and their questions are read in two
                    // batches so the reads do not grow with the answers.
                    let unsure: Vec<&Node> = answers[newest_said.map_or(0, |at| at + 1)..]
                        .iter()
                        .collect();
                    let questions = self.questions(&unsure).await?;
                    unsure
                        .iter()
                        .rev()
                        .find(|node| {
                            questions
                                .get(&node.id)
                                .is_some_and(|question| question.to_lowercase().contains(&text))
                        })
                        .map(|node| node.id)
                        .or_else(|| newest_said.map(|at| answers[at].id))
                }
            }
        };
        found.ok_or_else(|| {
            let why = if answers.is_empty() {
                "the store holds no answer yet".to_owned()
            } else {
                "no answer has that id, or holds that text".to_owned()
            };
            Failure::input(
                format!("no answer matches `{}`", target.unwrap_or("last")),
                why,
            )
            .hint("cortex ask <question>")
        })
    }

    /// The derivation of `target`: an answer, a fact, or any node.
    ///
    /// # Errors
    ///
    /// [`Failure`] if a store fails or nothing matches `target`.
    pub async fn why(&self, target: Option<&str>) -> Outcome<Why> {
        if let Some(id) = target.and_then(|text| uuid::Uuid::parse_str(text.trim()).ok()) {
            let id = Id(id);
            let fact = self
                .engram
                .fact(id)
                .await
                .map_err(|error| storage("cannot read memory", &error))?;
            if let Some(fact) = fact {
                let mut held = self.cited([]).await?;
                self.cite(&mut held, fact).await?;
                let nodes: Vec<Id> = held
                    .facts
                    .get(&id)
                    .into_iter()
                    .flat_map(|fact| &fact.derived_from)
                    .filter_map(|episode| held.episodes.get(episode)?.node)
                    .collect();
                for node in nodes {
                    if let Some(node) = self.node(node).await? {
                        held.sources.extend(source(&node));
                    }
                }
                return Ok(Why::Fact {
                    fact: held.fact(id).expect("a fact Engram holds"),
                });
            }
            if self.node(id).await?.is_some_and(|node| !is_answer(&node)) {
                let graph = self.reach(id, |_| true).await?;
                return Ok(Why::Node {
                    nodes: graph.why(id).into_iter().map(view).collect(),
                });
            }
        }
        let id = self.find_answer(target).await?;
        /* **An answer's derivation runs through its context and the memory
        nodes it placed**, to the source nodes of their episodes. An
        extraction is read and not followed, since it read its whole batch. */
        let graph = self
            .reach(id, |node| {
                matches!(
                    node.kind(),
                    NodeKind::Output | NodeKind::Context | NodeKind::Memory
                )
            })
            .await?;
        let node = graph.get(id).expect("an answer the graph holds");
        let mut held = self.cited(cited_facts(&graph, node)).await?;
        held.sources = graph.nodes().filter_map(source).collect();
        Ok(Why::Answer {
            answer: answer(node),
            derivation: derivation(&graph, &held, node),
        })
    }

    /// Re-runs an answer's context on `provider`, holding the context fixed,
    /// and compares the two answers word by word.
    ///
    /// # Errors
    ///
    /// [`Failure`] if a store or the provider fails, or nothing matches
    /// `target`.
    pub async fn replay(&self, target: Option<&str>, provider: &dyn Provider) -> Outcome<Replayed> {
        let id = self.find_answer(target).await?;
        let graph = self.reach(id, |node| node.id == id).await?;
        let node = graph.get(id).expect("an answer the graph holds");
        /* **The answer and its context, and nothing before them.** A replay
        recomputes every output in its plan, and an answer's derivation holds
        the extractions that wrote its facts. Those are held fixed with the
        context, as Trace holds it, and only the answer runs again. */
        let mut asked = Graph::new();
        for parent in &node.derived_from {
            if let Some(context) = graph
                .get(*parent)
                .filter(|parent| parent.kind() == NodeKind::Context)
            {
                asked.insert(context.clone());
            }
        }
        asked.insert(node.clone());
        let replay = asked
            .replay(id, provider, &Exact)
            .await
            .map_err(|error| match error {
                fusion_cortex_trace::replay::Error::Provider(message) => crate::models::failed(
                    provider.id(),
                    &fusion_cortex_core::Error::Provider(message),
                ),
                other => Failure::input("cannot replay the answer", other.to_string()),
            })?;
        let divergence = replay
            .divergences
            .first()
            .ok_or_else(|| Failure::input("cannot replay the answer", "the replay ran nothing"))?;
        let after = replay
            .graph
            .get(replay.target)
            .map(answer)
            .expect("the replayed answer");
        let before = answer(node);
        Ok(Replayed {
            changes: diff::words(&before.content, &after.content),
            identical: divergence.verdict == Verdict::Identical,
            scorer: replay.scorer,
            after,
            before,
        })
    }
}

/// A source node of `content`, from `uri` where it has an address.
pub(super) fn source_node(content: String, uri: Option<String>) -> Node {
    Node::new(Detail::Source { content, uri }, vec![])
}

/// The fact a placed part shows, where its first source is a memory node.
pub(super) fn placed_fact(graph: &Graph, placed: &Placed) -> Option<Id> {
    match &graph.get(placed.sources.first().copied()?)?.detail {
        Detail::Memory { fact_ids } => fact_ids.first().copied(),
        _ => None,
    }
}

/// The facts `answer`'s context placed.
fn cited_facts(graph: &Graph, answer: &Node) -> Vec<Id> {
    let Some(Detail::Context { placed, .. }) = context(graph, answer).map(|node| &node.detail)
    else {
        return vec![];
    };
    placed
        .iter()
        .filter(|placed| placed.part == Part::Facts)
        .filter_map(|placed| placed_fact(graph, placed))
        .collect()
}

/// The source nodes a memory node rests on, through earlier memory nodes and
/// never through an extraction, which read every episode of its batch.
pub(super) fn sources_under(graph: &Graph, memory: Id) -> Vec<Id> {
    let mut seen = HashSet::new();
    let mut queue = VecDeque::from([memory]);
    let mut found = Vec::new();
    while let Some(current) = queue.pop_front() {
        if !seen.insert(current) {
            continue;
        }
        let Some(node) = graph.get(current) else {
            continue;
        };
        match node.kind() {
            NodeKind::Source => found.push(current),
            NodeKind::Memory => queue.extend(node.derived_from.iter().copied()),
            _ => {}
        }
    }
    found
}

fn view(node: &Node) -> NodeView {
    let text = match &node.detail {
        Detail::Source { content, .. } | Detail::Output { content, .. } => content.clone(),
        Detail::Memory { fact_ids } => format!("{} facts", fact_ids.len()),
        Detail::Context { strategy, .. } => strategy.clone(),
        Detail::Extraction { schema, .. } => schema.clone(),
        Detail::Validation(validation) => format!(
            "{} attempt {}: {}",
            validation.schema,
            validation.attempt,
            if validation.passed() {
                "passed"
            } else {
                "failed"
            }
        ),
        other => format!("{:?}", other.kind()),
    };
    NodeView {
        derived_from: node.derived_from.clone(),
        id: node.id,
        kind: node.kind(),
        text,
    }
}

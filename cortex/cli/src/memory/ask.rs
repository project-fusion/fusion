//! Answering a question from the facts it places.

use std::{
    collections::{HashMap, HashSet},
    time::Instant,
};

use chrono::{DateTime, Utc};
use fusion_cortex_core::{
    embed::Embedder,
    provider::{Message, Provider, Request, Role},
    Id,
};
use fusion_cortex_engram::{Fact, Scope, Trust};
use fusion_cortex_recall::{
    alongside, assemble, label, relevant, shared, Found, Item, Origin, Overlap, Part, Scorer,
    Selection, Vector, Weighted, Window, STRATEGY,
};
use fusion_cortex_trace::{Call, Detail, Graph, Node, NodeKind};
use fusion_rules::error::{Failure, Outcome};

use super::{
    copies::{shared_held, shared_message, shared_source, shared_sources, SHARED_URI},
    quoted,
    report::{Answer, Asked, Derived, EpisodeView, Placement, SharedPlacement},
    storage, unfinished,
    why::{placed_fact, source_node, sources_under},
    Asking, Given, Held, Memory, Withheld, FLOOR_BY_WORDS, FLOOR_WITH_VECTORS, INSTRUCTION,
    OVERLAP_WEIGHT, PROMPT_VERSION, VECTOR_WEIGHT,
};

impl Memory {
    /// Every answer, oldest first.
    pub(super) async fn answers(&self) -> Outcome<Vec<Node>> {
        Ok(self
            .trace
            .nodes_of(&[NodeKind::Output], None)
            .await
            .map_err(|error| storage("cannot read the trace", &error))?
            .into_iter()
            .map(|(_, node)| node)
            .filter(is_answer)
            .collect())
    }

    /// The question each of `answers` was asked, where its context records
    /// one, by answer id. Two reads serve every answer: the contexts, then
    /// their sources.
    pub(super) async fn questions(&self, answers: &[&Node]) -> Outcome<HashMap<Id, String>> {
        let contexts: HashMap<Id, Node> = self
            .nodes(
                answers
                    .iter()
                    .flat_map(|answer| answer.derived_from.iter().copied()),
            )
            .await?
            .into_iter()
            .filter(|(_, node)| node.kind() == NodeKind::Context)
            .collect();
        let sources = self
            .nodes(
                contexts
                    .values()
                    .flat_map(|context| context.derived_from.iter().copied()),
            )
            .await?;
        let mut asked = HashMap::new();
        for answer in answers {
            let question = answer
                .derived_from
                .iter()
                .filter_map(|parent| contexts.get(parent))
                .find_map(|context| {
                    context
                        .derived_from
                        .iter()
                        .find_map(|source| match sources.get(source) {
                            Some(Node {
                                detail: Detail::Source { content, uri: None },
                                ..
                            }) => Some(content.clone()),
                            _ => None,
                        })
                });
            if let Some(question) = question {
                asked.insert(answer.id, question);
            }
        }
        Ok(asked)
    }

    /// Answers `question` from the facts in `read` that Recall places, at
    /// most `most` and each scoring `floor` or more, and records the question,
    /// the context, and the answer in a trace. With no floor, it is
    /// [`FLOOR_WITH_VECTORS`] where the facts have vectors from `embedder`,
    /// and [`FLOOR_BY_WORDS`] otherwise.
    ///
    /// # Errors
    ///
    /// [`Failure`] if a store or the provider fails.
    #[expect(
        clippy::too_many_lines,
        reason = "one ask, followed from its context to why"
    )]
    pub async fn ask(
        &self,
        question: &str,
        provider: &dyn Provider,
        embedder: Option<&dyn Embedder>,
        asking: &Asking<'_>,
    ) -> Outcome<Asked> {
        let facts = self
            .engram
            .current_facts()
            .await
            .map_err(|error| storage("cannot read memory", &error))?;
        let mut warnings = Vec::new();
        if facts.is_empty() {
            let waiting = self
                .engram
                .unconsolidated()
                .await
                .map_err(|error| storage("cannot read memory", &error))?
                .len();
            if waiting > 0 {
                let episodes = if waiting == 1 {
                    "1 episode waits"
                } else {
                    "episodes wait"
                };
                let counted = if waiting == 1 {
                    String::new()
                } else {
                    format!("{waiting} ")
                };
                warnings.push(format!(
                    "Your memory has no facts yet: {counted}{episodes} for `cortex consolidate`."
                ));
            }
        }
        let read = asking.read;
        let vector = question_vector(&facts, read, question, embedder, &mut warnings).await;
        let weighted = vector.as_ref().map(|vector| {
            Weighted::new(vec![
                (&Overlap as &dyn Scorer, OVERLAP_WEIGHT),
                (vector as &dyn Scorer, VECTOR_WEIGHT),
            ])
        });
        let scorer: &dyn Scorer = match &weighted {
            Some(weighted) => weighted,
            None => &Overlap,
        };
        let age = ages(Utc::now());
        let floor = asking.floor.unwrap_or(if vector.is_some() {
            FLOOR_WITH_VECTORS
        } else {
            FLOOR_BY_WORDS
        });
        let selection = asking.selection(floor);
        let local = relevant(&facts, read, question, scorer, selection, age);
        let withheld: Vec<&Fact> = relevant(&facts, read, question, scorer, selection.open(), age)
            .into_iter()
            .map(|(fact, _)| fact)
            .filter(|fact| selection.holds(fact))
            .collect();
        let mine: HashSet<Id> = facts.iter().map(|fact| fact.id).collect();
        let (chosen, origins, held) = self
            .choose(local, &withheld, asking, selection, &mine, &age)
            .await?;
        let shared_nodes = shared_sources(&chosen, &mine, asking.copier);
        let mut contested = contested(&facts, asking.shared);
        // A contest of a replaced fact is of the fact that stands in its place.
        for replaced in facts.iter().filter_map(|fact| fact.contests) {
            if !mine.contains(&replaced) {
                contested.extend(self.standing(replaced).await?.map(|fact| fact.id));
            }
        }

        let (items, given) = placed(
            question,
            &chosen,
            scorer,
            &Placing {
                origins: &origins,
                contested: &contested,
                shared: &shared_nodes,
            },
        );
        let context = assemble(&items, Window::unbounded(), None);

        let asked = source_node(question.to_owned(), None);
        let mut parents = vec![asked.id];
        parents.extend(given.iter().filter_map(|fact| fact.node));
        let shown = Node::new(
            Detail::Context {
                dropped: context.dropped,
                format: None,
                messages: context.messages.clone(),
                placed: context.placed,
                strategy: STRATEGY.to_owned(),
                tools: vec![],
            },
            parents,
        );
        let request = Request {
            messages: context.messages,
            ..Request::default()
        };
        let started = Instant::now();
        let response = provider
            .complete(&request)
            .await
            .map_err(|error| crate::models::failed(provider.id(), &error))?;
        let answer = response.joined().trim().to_owned();
        warnings.extend(unfinished(&response.stop, &answer)?);
        let output = output(&response, provider, &answer, started, shown.id);
        let trace = Id::new();
        let id = output.id;
        let mut nodes = vec![asked];
        nodes.extend(shared_nodes.into_values());
        nodes.extend([shown, output]);
        self.append(trace, &nodes).await?;
        if self.taken_back(&nodes).await? {
            return Err(Failure::input(
                "the answer is gone",
                "something it drew on was forgotten while the model answered",
            )
            .hint("ask again, for an answer from what is left"));
        }
        self.trace
            .title(trace, Some(question))
            .await
            .map_err(|error| storage("cannot write the trace", &error))?;
        Ok(Asked {
            answer,
            facts: given,
            floor,
            held,
            id,
            local: provider.is_local(),
            model: response.model,
            provider: provider.id().to_owned(),
            scorer: scorer.id().to_owned(),
            trace,
            warnings,
        })
    }

    /// The facts `ask` places, this computer's `local` and shared memory's
    /// together, best first; where each came from; and the facts held for
    /// their trust, `withheld` here and shared memory's.
    async fn choose<'a>(
        &self,
        local: Vec<(&'a Fact, f32)>,
        withheld: &[&Fact],
        asking: &'a Asking<'_>,
        selection: Selection,
        mine: &HashSet<Id>,
        age: &dyn Fn(&Fact) -> f32,
    ) -> Outcome<(Vec<(&'a Fact, f32)>, HashMap<Id, String>, Vec<Withheld>)> {
        // Shared facts are scored by the service, so they meet the floor of
        // its ranking, whatever this computer's facts are scored by.
        let selection = Selection {
            floor: asking
                .floor
                .or(asking.shared_floor)
                .unwrap_or(FLOOR_WITH_VECTORS),
            ..selection
        };
        let (mut origins, mut held) = self.withheld(&local, withheld).await?;
        // A shared fact with the id of one of this computer's, placed or not,
        // is this computer's.
        let found: Vec<(&Fact, f32)> = shared(asking.shared, selection, age)
            .into_iter()
            .filter(|(fact, _)| !mine.contains(&fact.id))
            .collect();
        let together = alongside(local, found, selection.most);
        let chosen: Vec<(&Fact, f32)> = together
            .iter()
            .map(|(fact, rank, _)| (*fact, *rank))
            .collect();
        for (fact, _, origin) in &together {
            if *origin == Origin::Shared {
                origins.insert(fact.id, shared_source(fact));
            }
        }
        held.extend(
            shared_held(asking, selection)
                .filter(|found| !mine.contains(&found.fact.id))
                .map(|found| Withheld {
                    confirm_at: asking.approvals.map(|page| {
                        format!("{}/facts/{}", page.trim_end_matches('/'), found.fact.id)
                    }),
                    content: found.fact.content.clone(),
                    id: found.fact.id,
                    source: shared_source(&found.fact),
                    trust: found.fact.trust,
                    untrusted: true,
                }),
        );
        Ok((chosen, origins, held))
    }

    /// Where each fact of `chosen` and `withheld` came from, by its id, and
    /// each of `withheld` as `ask` lists it.
    async fn withheld(
        &self,
        chosen: &[(&Fact, f32)],
        withheld: &[&Fact],
    ) -> Outcome<(HashMap<Id, String>, Vec<Withheld>)> {
        let origins = self
            .origins(
                chosen
                    .iter()
                    .map(|(fact, _)| *fact)
                    .chain(withheld.iter().copied()),
            )
            .await?;
        let held = withheld
            .iter()
            .map(|fact| Withheld {
                confirm_at: None,
                content: fact.content.clone(),
                id: fact.id,
                source: origins.get(&fact.id).cloned().unwrap_or_default(),
                trust: fact.trust,
                untrusted: quoted(fact.trust),
            })
            .collect();
        Ok((origins, held))
    }

    /// Where the fact `fact` came from, as a person reads it.
    ///
    /// # Errors
    ///
    /// [`Failure`] if the store fails.
    pub async fn origin(&self, fact: &Fact) -> Outcome<String> {
        Ok(self
            .origins([fact])
            .await?
            .remove(&fact.id)
            .unwrap_or_default())
    }

    /// Where each of `facts` came from: the addresses of the episodes it
    /// rests on, in order and once each, or `memory` where none has one.
    async fn origins(
        &self,
        facts: impl IntoIterator<Item = &Fact>,
    ) -> Outcome<HashMap<Id, String>> {
        let facts: Vec<&Fact> = facts.into_iter().collect();
        let mut episodes = HashMap::new();
        for id in facts.iter().flat_map(|fact| &fact.derived_from) {
            if episodes.contains_key(id) {
                continue;
            }
            let episode = self
                .engram
                .episode(*id)
                .await
                .map_err(|error| storage("cannot read memory", &error))?;
            if let Some(episode) = episode {
                episodes.insert(*id, episode);
            }
        }
        let nodes = self
            .nodes(episodes.values().filter_map(|episode| episode.node))
            .await?;
        let address = |episode: &Id| {
            let node = nodes.get(&episodes.get(episode)?.node?)?;
            match &node.detail {
                Detail::Source { uri, .. } => uri.clone(),
                _ => None,
            }
        };
        Ok(facts
            .iter()
            .map(|fact| {
                let mut addresses: Vec<String> = Vec::new();
                for found in fact.derived_from.iter().filter_map(address) {
                    if !addresses.contains(&found) {
                        addresses.push(found);
                    }
                }
                let origin = if addresses.is_empty() {
                    "memory".to_owned()
                } else {
                    addresses.join(", ")
                };
                (fact.id, origin)
            })
            .collect())
    }
}

/// The question's vector, where the facts in `read` have vectors from
/// `embedder` to compare it with.
async fn question_vector(
    facts: &[Fact],
    read: &[Scope],
    question: &str,
    embedder: Option<&dyn Embedder>,
    warnings: &mut Vec<String>,
) -> Option<Vector> {
    /* **Meaning counts where the facts have vectors from this embedder.**
    A fact embedded by another model scores zero on the vector's share, so
    with none embedded by this one, overlap ranks alone. */
    let comparable = embedder.filter(|embedder| {
        facts.iter().any(|fact| {
            read.contains(&fact.scope)
                && fact
                    .embedding
                    .as_ref()
                    .is_some_and(|embedding| embedding.model == embedder.model())
        })
    });
    match comparable {
        Some(embedder) => match Vector::of(embedder, question).await {
            Ok(vector) => Some(vector),
            Err(error) => {
                warnings.push(format!(
                    "{} did not embed the question, so facts rank by overlap alone: {error}",
                    embedder.model()
                ));
                None
            }
        },
        None => None,
    }
}

/// The facts a less trusted fact of `facts` or `shared` contradicts. A fact
/// of shared memory the service holds for a person's yes marks nothing:
/// unreviewed text casts no doubt on what people stated.
pub(super) fn contested(facts: &[Fact], shared: &[Found]) -> HashSet<Id> {
    facts
        .iter()
        .chain(
            shared
                .iter()
                .filter(|found| !found.held && found.fact.trust >= Trust::Tool)
                .map(|found| &found.fact),
        )
        .filter_map(|fact| fact.contests)
        .collect()
}

/// A fact's age in days at `now`, which its confidence decays by.
fn ages(now: DateTime<Utc>) -> impl Fn(&Fact) -> f32 + Copy {
    move |fact: &Fact| {
        #[expect(
            clippy::cast_precision_loss,
            reason = "an age in seconds, far below where a float loses a day"
        )]
        let days = (now - fact.updated_at).num_seconds() as f32 / 86_400.0;
        days
    }
}

/// What `placed` labels each fact by.
pub(super) struct Placing<'a> {
    /// Each fact's source, by its id.
    origins: &'a HashMap<Id, String>,
    /// The facts a less trusted fact contradicts.
    contested: &'a HashSet<Id>,
    /// The source node of each fact of shared memory, by the fact's id.
    shared: &'a HashMap<Id, Node>,
}

/// The context's parts: the instruction, each fact with why it was placed,
/// and the question last. Each fact is labeled by its trust as
/// [`label::fact`] labels it, a fact of shared memory says so, and what each
/// fact was given comes back beside the parts.
pub(super) fn placed(
    question: &str,
    chosen: &[(&Fact, f32)],
    scorer: &dyn Scorer,
    placing: &Placing<'_>,
) -> (Vec<Item>, Vec<Given>) {
    let Placing {
        origins,
        contested,
        shared,
    } = placing;
    let untrusted = chosen
        .iter()
        .any(|(fact, _)| fact.trust == Trust::Untrusted);
    let instruction = if untrusted {
        format!("{INSTRUCTION} {}", label::NOTE)
    } else {
        INSTRUCTION.to_owned()
    };
    let mut items = vec![Item::new(
        Part::Rules,
        Message::text(Role::System, instruction),
        "the instruction",
    )];
    let mut given = Vec::new();
    for (fact, rank) in chosen {
        let reason = scorer.explain(question, fact);
        let source = origins.get(&fact.id).cloned().unwrap_or_default();
        let is_contested = contested.contains(&fact.id);
        let node = shared.get(&fact.id).map(|node| node.id).or(fact.node);
        let from_shared = shared.contains_key(&fact.id);
        let message = if from_shared {
            shared_message(fact, &source, is_contested)
        } else {
            label::fact(fact, &source, is_contested)
        };
        items.push(
            Item::new(
                Part::Facts,
                Message::text(Role::User, message.clone()),
                reason.clone(),
            )
            .from(node.into_iter().collect()),
        );
        given.push(Given {
            content: fact.content.clone(),
            contested: is_contested,
            id: fact.id,
            message,
            node,
            reason,
            rank: *rank,
            shared: from_shared,
            source,
            trust: fact.trust,
            untrusted: from_shared || quoted(fact.trust),
        });
    }
    items.push(Item::new(
        Part::Task,
        Message::text(Role::User, format!("Question: {question}")),
        "the question",
    ));
    (items, given)
}

/// The output node that records `answer`, from `response`, derived from the
/// context `shown`.
fn output(
    response: &fusion_cortex_core::provider::Response,
    provider: &dyn Provider,
    answer: &str,
    started: Instant,
    shown: Id,
) -> Node {
    Node::new(
        Detail::Output {
            call: Some(Call {
                blocks: response.content.clone(),
                cost: None,
                elapsed_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
                local: provider.is_local(),
                profile: None,
                provider: provider.id().to_owned(),
                stop: response.stop.clone(),
                usage: response.usage,
            }),
            content: answer.to_owned(),
            input_tokens: response.usage.input,
            model: response.model.clone(),
            output_tokens: response.usage.output,
            prompt_version: PROMPT_VERSION.to_owned(),
        },
        vec![shown],
    )
}

/// Whether `node` is an answer `ask` wrote.
pub(super) fn is_answer(node: &Node) -> bool {
    matches!(&node.detail, Detail::Output { prompt_version, .. } if prompt_version == PROMPT_VERSION)
}

/// A source node's address, by the node.
pub(super) fn source(node: &Node) -> Option<(Id, Option<String>)> {
    match &node.detail {
        Detail::Source { uri, .. } => Some((node.id, uri.clone())),
        _ => None,
    }
}

/// The question an answer's context was asked, where it records one.
pub(super) fn question(graph: &Graph, answer: &Node) -> Option<String> {
    let context = context(graph, answer)?;
    context
        .derived_from
        .iter()
        .find_map(|parent| match &graph.get(*parent)?.detail {
            Detail::Source { content, uri: None } => Some(content.clone()),
            _ => None,
        })
}

pub(super) fn context<'a>(graph: &'a Graph, answer: &Node) -> Option<&'a Node> {
    answer
        .derived_from
        .iter()
        .filter_map(|parent| graph.get(*parent))
        .find(|node| node.kind() == NodeKind::Context)
}

pub(super) fn answer(node: &Node) -> Answer {
    let (content, model, prompt_version, provider) = match &node.detail {
        Detail::Output {
            content,
            model,
            prompt_version,
            call,
            ..
        } => (
            content.clone(),
            model.clone(),
            prompt_version.clone(),
            call.as_ref().map(|call| call.provider.clone()),
        ),
        _ => Default::default(),
    };
    Answer {
        content,
        created_at: node.created_at,
        id: node.id,
        model,
        prompt_version,
        provider,
    }
}

/// An answer's context, the facts it placed and why, and the episodes under
/// each fact.
pub(super) fn derivation(graph: &Graph, held: &Held, answer: &Node) -> Derived {
    let Some(context) = context(graph, answer) else {
        return Derived {
            context: None,
            facts: vec![],
            question: None,
            strategy: None,
        };
    };
    let Detail::Context {
        placed, strategy, ..
    } = &context.detail
    else {
        unreachable!("a context node holds a context");
    };
    let episodes: HashMap<Id, Id> = held
        .episodes
        .values()
        .filter_map(|episode| Some((episode.node?, episode.id)))
        .collect();
    let facts = placed
        .iter()
        .filter(|placed| placed.part == Part::Facts)
        .map(|placed| {
            let node = placed.sources.first().copied();
            let fact = placed_fact(graph, placed).and_then(|fact| held.fact(fact));
            let rests_on: Vec<EpisodeView> = node
                .map(|node| sources_under(graph, node))
                .unwrap_or_default()
                .into_iter()
                .filter_map(|source| held.episode(*episodes.get(&source)?))
                .collect();
            let shared = node.and_then(|node| match &graph.get(node)?.detail {
                Detail::Source {
                    content,
                    uri: Some(uri),
                } if uri.starts_with(SHARED_URI) => Some(SharedPlacement {
                    content: content.clone(),
                    untrusted: true,
                    uri: uri.clone(),
                }),
                _ => None,
            });
            Placement {
                episodes: rests_on,
                fact,
                shared,
                node,
                reason: placed.reason.clone(),
            }
        })
        .collect();
    Derived {
        context: Some(context.id),
        facts,
        question: question(graph, answer),
        strategy: Some(strategy.clone()),
    }
}

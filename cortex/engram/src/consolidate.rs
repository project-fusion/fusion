//! Consolidation: the pass that distills episodes into facts with a model.
//!
//! [`consolidate`] reads the episodes no pass has read, a scope and a trust
//! level at a time, and asks a [`Provider`] for the facts they state, through typed extraction. Each
//! fact names the episodes it rests on, and the pass gives it an edge to every
//! one of them, in Engram and in Trace, so `why()` on the fact's node reaches
//! its episodes. It takes any [`Provider`], so a local model runs it.
//!
//! **The model is shown the current facts of the same scope, at the batch's
//! trust or above**, numbered, and says which one a new fact says again and
//! which one it contradicts. Where there are more than [`Options::known`], it
//! is shown the ones that share the most words with each episode. The pass
//! then applies three rules:
//!
//! - **A contradiction supersedes, unless the known fact is more trusted.**
//!   A fact that contradicts a known one is asserted as its successor, and
//!   the known fact is kept for `why()`. Where the known fact is more trusted
//!   than the batch, the new fact contests it and both stay current, in
//!   [`Consolidation::contested`].
//! - **A repeated fact gains a source.** A fact that says a known one again,
//!   by the model's word or because its statement matches once case, spacing,
//!   and a final period are set aside, adds its episodes to the known fact's
//!   sources, and no second fact is made. Two facts in one reply that match
//!   are one fact.
//! - **A fact without an episode is dropped.** A fact naming no episode of the
//!   batch rests on nothing the pass can point to, so it is reported in
//!   [`Consolidation::skipped`] and never stored.
//!
//! Every episode the pass read is marked consolidated, including one that held
//! no fact. A batch whose extraction failed is left unmarked for the next pass,
//! and its trace nodes are returned with the rest.
//!
//! **Each scope is consolidated apart.** Episodes of one scope are batched
//! together and matched only against facts of that scope, so a fact never
//! rests on episodes some of its readers may not read.
//!
//! **Each trust level is consolidated apart, most trusted first.** The model
//! is not trusted, and it says which episodes a fact rests on, so a batch
//! that mixed a web page with a trusted file would let a claim from the page
//! name the file as its source and borrow its trust. One extraction's output
//! is as trusted as the least trusted thing it read, so a batch is one scope
//! and one trust level, and is shown no known fact below its level: a fact
//! takes the highest trust among its sources, and each source counts at the
//! trust of what its extraction read, which is its own.
//!
//! **An embedder, where one is configured, embeds each new fact before it is
//! written.** [`consolidate_with`] embeds a batch's statements in one call. A
//! failed call leaves the batch's facts without a vector, named in
//! [`Consolidation::unembedded`], and [`crate::embed::backfill`] embeds them
//! later. A fact is worth more than its vector, so a failure never drops one.
//!
//! Like extraction, the pass writes no trace: it returns the nodes, parents
//! first, for the caller to append.

use std::{
    collections::{HashMap, HashSet},
    fmt::Write as _,
};

use fusion_cortex_core::{
    embed::{Embedder, Embedding, Purpose},
    provider::{Block, Provider},
    Error, Id, Result,
};
use fusion_cortex_extract::{extract, Extraction, JsonSchema, Prompt, Schema};
use fusion_cortex_trace::{Detail, Node};
use serde::Deserialize;

use crate::{
    store::{Derived, Store},
    Episode, Fact, Scope, Trust,
};

/// The name and version every output of the pass records.
pub const PROMPT_VERSION: &str = "consolidate/v1";

/// The instruction the pass gives the model.
const INSTRUCTION: &str = "You keep a memory of durable facts. Read the numbered \
episodes and list each fact they state that is worth remembering later, such as a \
preference, a decision, how something works, or who owns what. Write each fact as one \
sentence that reads on its own, say how sure the episodes are of it from 0 to 1, and \
give the numbers of the episodes it rests on. The known facts are numbered too. Where a \
fact says what a known fact says, set `restates` to that fact's number. Where a fact \
contradicts a known fact, set `contradicts` to that fact's number. Leave out greetings \
and anything else that is not a fact. Reply with an empty list where the episodes state \
no fact.";

/// What the model replies with: the facts a batch of episodes states.
#[derive(Clone, Debug, Deserialize, JsonSchema, PartialEq)]
pub struct Claims {
    pub facts: Vec<Claim>,
}

/// One fact, as the model states it.
#[derive(Clone, Debug, Deserialize, JsonSchema, PartialEq)]
pub struct Claim {
    /// The fact, as one sentence that reads on its own.
    pub statement: String,
    /// How sure the episodes are of it, from 0 to 1.
    #[schemars(range(min = 0.0, max = 1.0))]
    pub confidence: f64,
    /// The numbers of the episodes it rests on.
    #[schemars(length(min = 1))]
    pub episodes: Vec<u32>,
    /// The number of the known fact it says again, where it says one again.
    #[serde(default)]
    pub restates: Option<u32>,
    /// The number of the known fact it contradicts, where it contradicts one.
    #[serde(default)]
    pub contradicts: Option<u32>,
}

/// How much one call asks of the model.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Options {
    /// The most episodes one extraction reads.
    pub batch: usize,
    /// The most known facts one extraction is shown: past that many, the
    /// nearest to its episodes by their words, and then the most confident.
    pub known: usize,
    /// Whether one extraction reads one author's episodes only, so every
    /// fact it draws rests on one person's word, as a shared store requires.
    /// Off by default: a personal store has one person in it.
    pub by_author: bool,
    /// Episodes read apart from the rest, in batches of their own, and shown
    /// only the known facts at [`Trust::Workspace`] or above: those a policy
    /// may trust unseen, so no other episode's words, and no held fact's or
    /// tool's, can reach a fact that cites only them.
    pub apart: HashSet<Id>,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            batch: 20,
            known: 50,
            by_author: false,
            apart: HashSet::new(),
        }
    }
}

/// Episodes read together: their scope, trust, author where each author is
/// read alone, and whether they are read apart (`Options::apart`).
type Group = (Scope, Trust, Option<String>, bool, Vec<Episode>);

/// A batch whose extraction failed, which the next pass reads again.
#[derive(Debug)]
pub struct Failed {
    pub episodes: Vec<Id>,
    pub error: fusion_cortex_extract::Error,
}

/// Facts a pass asserted without a vector, because the embedder failed.
#[derive(Debug)]
pub struct Unembedded {
    pub error: Error,
    pub facts: Vec<Id>,
}

/// What a pass did.
#[derive(Debug, Default)]
pub struct Consolidation {
    /// The facts it asserted, in order.
    pub asserted: Vec<Id>,
    /// The episodes it marked consolidated.
    pub consolidated: Vec<Id>,
    /// The batches whose extraction failed.
    pub failed: Vec<Failed>,
    /// Every trace node it wrote, each after the nodes it derives from, for the
    /// caller to append. The nodes of a failed extraction are here too.
    ///
    /// **A context here names each known fact by its id, where the model read
    /// its words.** The context derives from the episodes and not from those
    /// facts, so forgetting one would leave its words behind.
    pub nodes: Vec<Node>,
    /// The batch a model had answered when the store failed, whose reply is
    /// lost. Empty where the pass ended.
    pub reading: Vec<Id>,
    /// The claims it dropped because they named no episode of their batch, or
    /// said nothing, or hold a NUL character, which Postgres cannot keep.
    pub skipped: Vec<Claim>,
    /// Each source it added to a fact already held, as the fact and the
    /// episode.
    pub sourced: Vec<(Id, Id)>,
    /// Each fact it superseded, as the old fact and the new one.
    pub superseded: Vec<(Id, Id)>,
    /// Each more trusted fact a new one contradicted and could not supersede,
    /// as the known fact and the new one. Both stay current.
    pub contested: Vec<(Id, Id)>,
    /// The facts it asserted without a vector, by batch, where an embedder
    /// was configured and failed.
    pub unembedded: Vec<Unembedded>,
}

/// The prompt the pass sends.
#[must_use]
pub fn prompt() -> Prompt {
    Prompt {
        text: INSTRUCTION.to_owned(),
        version: PROMPT_VERSION.to_owned(),
    }
}

/// Distills the episodes no pass has read into facts, and marks them read.
///
/// ```
/// # use fusion_cortex_core::{provider::{Block, Response, Scripted, Stop, Usage}, Id};
/// # use fusion_cortex_engram::{consolidate::{consolidate, Options}, store::{InMemory, Store}, Episode};
/// # use fusion_cortex_trace::{Graph, NodeKind};
/// # fn reply(text: &str) -> Response {
/// #     Response { content: vec![Block::text(text)], id: None, model: "scripted/1".into(), stop: Stop::EndTurn, usage: Usage::default() }
/// # }
/// # #[tokio::main]
/// # async fn main() {
/// let store = InMemory::new();
/// let session = Id::new();
/// store.record(&Episode::new("We run the tests with bun now.", session)).await.unwrap();
/// let provider = Scripted::new("scripted/1", vec![Ok(reply(
///     r#"{"facts": [{"statement": "The tests run with bun.", "confidence": 0.9, "episodes": [1]}]}"#,
/// ))]);
///
/// let pass = consolidate(&provider, &store, &Options::default()).await.unwrap();
///
/// let fact = &store.current_facts().await.unwrap()[0];
/// assert_eq!(fact.content, "The tests run with bun.");
/// assert!(store.unconsolidated().await.unwrap().is_empty());
/// // The fact's node reaches the episode it rests on.
/// let mut graph = Graph::new();
/// pass.nodes.into_iter().for_each(|node| { graph.insert(node); });
/// let why: Vec<NodeKind> = graph.why(fact.node.unwrap()).iter().map(|node| node.kind()).collect();
/// assert_eq!(why[..3], [NodeKind::Memory, NodeKind::Extraction, NodeKind::Source]);
/// # }
/// ```
///
/// # Errors
///
/// [`Error::Storage`] if the store fails. A failed extraction is no error: its
/// batch is in [`Consolidation::failed`].
pub async fn consolidate(
    provider: &dyn Provider,
    store: &dyn Store,
    options: &Options,
) -> Result<Consolidation> {
    consolidate_with(provider, None, store, options).await
}

/// Distills the episodes no pass has read into facts, as [`consolidate`]
/// does, and embeds each new fact with `embedder` where one is given.
///
/// ```
/// # use fusion_cortex_core::{embed::Scripted as Embedder, provider::{Block, Response, Scripted, Stop, Usage}, Id};
/// # use fusion_cortex_engram::{consolidate::{consolidate_with, Options}, store::{InMemory, Store}, Episode};
/// # fn reply(text: &str) -> Response {
/// #     Response { content: vec![Block::text(text)], id: None, model: "scripted/1".into(), stop: Stop::EndTurn, usage: Usage::default() }
/// # }
/// # #[tokio::main]
/// # async fn main() {
/// let store = InMemory::new();
/// store.record(&Episode::new("Dana writes the release notes from now on.", Id::new())).await.unwrap();
/// let provider = Scripted::new("scripted/1", vec![Ok(reply(
///     r#"{"facts": [{"statement": "Dana owns the release notes.", "confidence": 0.9, "episodes": [1]}]}"#,
/// ))]);
/// let embedder = Embedder::new("scripted/embed", 2).with("Dana owns the release notes.", vec![0.9, 0.1]);
///
/// consolidate_with(&provider, Some(&embedder), &store, &Options::default()).await.unwrap();
///
/// let fact = &store.current_facts().await.unwrap()[0];
/// assert_eq!(fact.embedding.as_ref().unwrap().model, "scripted/embed");
/// # }
/// ```
///
/// # Errors
///
/// [`Error::Storage`] if the store fails. A failed extraction is no error: its
/// batch is in [`Consolidation::failed`]. A failed embedding is none either:
/// its facts are in [`Consolidation::unembedded`].
pub async fn consolidate_with(
    provider: &dyn Provider,
    embedder: Option<&dyn Embedder>,
    store: &dyn Store,
    options: &Options,
) -> Result<Consolidation> {
    let mut pass = Consolidation::default();
    consolidate_into(provider, embedder, store, options, &mut pass).await?;
    Ok(pass)
}

/// Distills as [`consolidate_with`] does, into `pass`, which holds what was
/// done up to an error: the batches consolidated and failed before it, and in
/// [`Consolidation::reading`] the one whose reply was lost.
///
/// # Errors
///
/// As [`consolidate_with`].
pub async fn consolidate_into(
    provider: &dyn Provider,
    embedder: Option<&dyn Embedder>,
    store: &dyn Store,
    options: &Options,
    pass: &mut Consolidation,
) -> Result<()> {
    let schema =
        Schema::of::<Claims>("facts").map_err(|error| Error::InvalidOutput(error.to_string()))?;
    let prompt = prompt();
    let mut groups: Vec<Group> = Vec::new();
    for episode in store.unconsolidated().await? {
        let author = if options.by_author {
            episode.author.clone()
        } else {
            None
        };
        let apart = options.apart.contains(&episode.id);
        match groups.iter_mut().find(|(scope, trust, by, alone, _)| {
            *scope == episode.scope && *trust == episode.trust && *by == author && *alone == apart
        }) {
            Some((_, _, _, _, episodes)) => episodes.push(episode),
            None => groups.push((
                episode.scope.clone(),
                episode.trust,
                author,
                apart,
                vec![episode],
            )),
        }
    }
    // The most trusted first, so a less trusted batch is shown what a more
    // trusted one asserted, and a contradiction of it contests it.
    groups.sort_by_key(|group| std::cmp::Reverse(group.1));
    for (scope, trust, author, apart, episodes) in groups {
        let quoted = author.as_deref().is_some_and(crate::from_source);
        let shown = if apart {
            trust.max(Trust::Workspace)
        } else {
            trust
        };
        for batch in episodes.chunks(options.batch.max(1)) {
            let about: Vec<&str> = batch.iter().map(|one| one.content.as_str()).collect();
            let known = store.known(&scope, shown, &about, options.known).await?;
            Batch {
                embedder,
                episodes: batch,
                known: &known,
                scope: &scope,
                store,
                trust,
                quoted,
            }
            .run(provider, &prompt, &schema, pass)
            .await?;
            pass.reading.clear();
        }
    }
    Ok(())
}

/// The episodes one extraction reads, and what it matches them against.
struct Batch<'a> {
    embedder: Option<&'a dyn Embedder>,
    episodes: &'a [Episode],
    known: &'a [Fact],
    scope: &'a Scope,
    store: &'a dyn Store,
    /// The trust of every episode in the batch.
    trust: Trust,
    /// Whether the batch is a source's, whose episodes are quoted material:
    /// a fact it asserts contests a fact it contradicts, at any trust, and
    /// never replaces it. Only a person settles that contest.
    quoted: bool,
}

/// What became of one claim.
enum Applied {
    /// A new fact, and whether it was written with a vector.
    Asserted { fact: Id, embedded: bool },
    /// An episode the model read was forgotten: the batch ends here.
    Gone,
    /// Nothing new: a source added, a repeat, or a claim passed over.
    Nothing,
}

/// Each fact a batch touched, by its normalized statement, with its sources
/// and its latest node.
type Held = HashMap<String, (Id, Vec<Id>, Option<Id>)>;

/// A statement as two that say the same thing compare: lowercase, single
/// spaces, and no final period.
fn normalized(statement: &str) -> String {
    statement
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_end_matches('.')
        .to_lowercase()
}

impl Batch<'_> {
    async fn run(
        &self,
        provider: &dyn Provider,
        prompt: &Prompt,
        schema: &Schema,
        pass: &mut Consolidation,
    ) -> Result<()> {
        let before = pass.nodes.len();
        // An episode without a node of its own is shown by a source node that
        // names it, so `why()` reaches it either way.
        let shown: Vec<Id> = self
            .episodes
            .iter()
            .map(|episode| {
                episode.node.unwrap_or_else(|| {
                    let node = Node::new(
                        Detail::Source {
                            content: episode.content.clone(),
                            uri: Some(format!("engram:episode/{}", episode.id)),
                        },
                        vec![],
                    );
                    let id = node.id;
                    pass.nodes.push(node);
                    id
                })
            })
            .collect();
        let ids: Vec<Id> = self.episodes.iter().map(|episode| episode.id).collect();
        let input = self.input();
        let mut extracted = extract::<Claims>(provider, prompt, schema, &input, &shown).await;
        self.name_known(&input, &mut extracted);
        // From here a store that fails loses an answer.
        if !matches!(&extracted, Err(error) if error.is_unanswered()) {
            pass.reading.clone_from(&ids);
        }
        let extraction = match extracted {
            Ok(extraction) => extraction,
            Err(_) if self.forgotten(&ids).await? => {
                pass.nodes.truncate(before);
                return Ok(());
            }
            Err(error) => {
                pass.nodes.extend(error.nodes().iter().cloned());
                pass.failed.push(Failed {
                    episodes: ids,
                    error,
                });
                return Ok(());
            }
        };
        // An episode forgotten while the model read it takes the whole reply
        // with it: the prompt holds its text, so no node of this batch is kept.
        // The other episodes wait for the next pass.
        if self.forgotten(&ids).await? {
            pass.nodes.truncate(before);
            return Ok(());
        }
        pass.nodes.extend(extraction.nodes);

        let mut held: Held = self
            .known
            .iter()
            .map(|fact| {
                (
                    normalized(&fact.content),
                    (fact.id, fact.derived_from.clone(), fact.node),
                )
            })
            .collect();
        let vectors = self.vectors(&extraction.value.facts).await;
        let mut unembedded = Vec::new();
        for claim in extraction.value.facts {
            let applied = self
                .apply(
                    claim,
                    extraction.id,
                    &shown,
                    &mut held,
                    vectors.as_ref().ok(),
                    pass,
                )
                .await?;
            match applied {
                // A fact written before the forget keeps its place, as any
                // fact with another source does. What it was read from goes,
                // as deleting the episode's node from a trace removes it.
                Applied::Gone => {
                    pass.nodes.truncate(before);
                    return Ok(());
                }
                Applied::Asserted {
                    fact,
                    embedded: false,
                } => unembedded.push(fact),
                Applied::Asserted { .. } | Applied::Nothing => {}
            }
        }
        if let (Err(error), false) = (vectors, unembedded.is_empty()) {
            pass.unembedded.push(Unembedded {
                error,
                facts: unembedded,
            });
        }

        if self.forgotten(&ids).await? {
            pass.nodes.truncate(before);
            return Ok(());
        }
        self.store.mark_consolidated(&ids).await?;
        pass.consolidated.extend(ids);
        Ok(())
    }

    /// Whether an episode of `ids` is gone from the store.
    async fn forgotten(&self, ids: &[Id]) -> Result<bool> {
        for id in ids {
            if self.store.episode(*id).await?.is_none() {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// The vector for each claim's statement, by the statement, from one call
    /// to the embedder. Empty where no embedder is configured.
    async fn vectors(&self, claims: &[Claim]) -> Result<HashMap<String, Embedding>> {
        let Some(embedder) = self.embedder else {
            return Ok(HashMap::new());
        };
        let mut statements: Vec<&str> = claims
            .iter()
            .map(|claim| claim.statement.trim())
            .filter(|statement| !statement.is_empty())
            .collect();
        statements.dedup();
        if statements.is_empty() {
            return Ok(HashMap::new());
        }
        let vectors = embedder.embed(&statements, Purpose::Document).await?;
        Ok(statements
            .into_iter()
            .map(str::to_owned)
            .zip(vectors)
            .collect())
    }

    /// Stores one claim: a source added to the fact it says again, or a new
    /// fact, superseding the one it contradicts.
    #[expect(clippy::too_many_lines, reason = "one claim, in its order")]
    async fn apply(
        &self,
        claim: Claim,
        extraction: Id,
        shown: &[Id],
        held: &mut Held,
        vectors: Option<&HashMap<String, Embedding>>,
        pass: &mut Consolidation,
    ) -> Result<Applied> {
        let read: Vec<Id> = self.episodes.iter().map(|episode| episode.id).collect();
        let mut rests_on: Vec<(Id, Id)> = Vec::new();
        for number in &claim.episodes {
            let found = usize::try_from(*number)
                .ok()
                .and_then(|number| number.checked_sub(1))
                .and_then(|index| Some((self.episodes.get(index)?.id, shown[index])));
            if let Some(pair) = found.filter(|pair| !rests_on.contains(pair)) {
                rests_on.push(pair);
            }
        }
        let statement = claim.statement.trim();
        if rests_on.is_empty() || statement.is_empty() || statement.contains('\0') {
            pass.skipped.push(claim);
            return Ok(Applied::Nothing);
        }
        let key = normalized(statement);
        let known = |number: Option<u32>| {
            let index = usize::try_from(number?).ok()?.checked_sub(1)?;
            self.known.get(index)
        };
        let contradicted = known(claim.contradicts);
        let restated = match contradicted {
            Some(_) => None,
            None => known(claim.restates)
                .map(|fact| normalized(&fact.content))
                .or_else(|| held.contains_key(&key).then(|| key.clone())),
        };

        if let Some((fact, sources, node)) = restated.and_then(|key| held.get_mut(&key)) {
            let added: Vec<(Id, Id)> = rests_on
                .into_iter()
                .filter(|(episode, _)| !sources.contains(episode))
                .collect();
            if added.is_empty() {
                return Ok(Applied::Nothing);
            }
            let mut parents = vec![extraction];
            parents.extend(added.iter().map(|(_, shown)| *shown));
            parents.extend(*node);
            let recorded = memory_node(*fact, parents, pass);
            let mut wrote = false;
            for (episode, _) in added {
                match self
                    .store
                    .derive_source(*fact, episode, Some(recorded), &read)
                    .await?
                {
                    Derived::Written => {
                        wrote = true;
                        sources.push(episode);
                        pass.sourced.push((*fact, episode));
                    }
                    Derived::Gone => return Ok(Applied::Gone),
                    // The fact it says again was replaced while the model
                    // read, so what it says is settled already.
                    Derived::Replaced => {
                        if !wrote {
                            pass.nodes.pop();
                        }
                        return Ok(Applied::Nothing);
                    }
                }
            }
            *node = Some(recorded);
            return Ok(Applied::Nothing);
        }

        #[expect(
            clippy::cast_possible_truncation,
            reason = "a confidence from 0 to 1, which an f32 holds"
        )]
        let confidence = claim.confidence as f32;
        let episodes: Vec<Id> = rests_on.iter().map(|(episode, _)| *episode).collect();
        let mut fact = Fact::new(statement, episodes.clone(), confidence)
            .within(self.scope.clone())
            .trusted(self.trust);
        let mut parents = vec![extraction];
        parents.extend(rests_on.iter().map(|(_, shown)| *shown));
        fact.node = Some(memory_node(fact.id, parents, pass));
        fact.embedding = vectors.and_then(|vectors| vectors.get(statement).cloned());
        let supersedes = if self.quoted {
            fact.contests = contradicted.map(|old| old.id);
            None
        } else {
            contradicted.map(|old| old.id)
        };
        // An episode forgotten since the check above leaves no fact behind.
        if self.store.derive_fact(&fact, supersedes, &read).await? != Derived::Written {
            return Ok(Applied::Gone);
        }
        pass.asserted.push(fact.id);
        match contradicted {
            Some(old) if self.quoted || old.trust > self.trust => {
                pass.contested.push((old.id, fact.id));
            }
            Some(old) => pass.superseded.push((old.id, fact.id)),
            None => {}
        }
        held.insert(key, (fact.id, episodes, fact.node));
        Ok(Applied::Asserted {
            fact: fact.id,
            embedded: fact.embedding.is_some(),
        })
    }

    /// Puts each known fact's id where `extracted` recorded the words `input`
    /// showed the model.
    fn name_known(
        &self,
        input: &str,
        extracted: &mut std::result::Result<Extraction<Claims>, fusion_cortex_extract::Error>,
    ) {
        if self.known.is_empty() {
            return;
        }
        let nodes = match extracted {
            Ok(extraction) => &mut extraction.nodes,
            Err(
                fusion_cortex_extract::Error::Provider { nodes, .. }
                | fusion_cortex_extract::Error::Invalid { nodes, .. },
            ) => nodes,
        };
        let named = self.listed(KNOWN_BY_ID, |fact| fact.id.to_string());
        for node in nodes {
            replace_texts(&mut node.detail, |text| {
                (text == input).then(|| named.clone())
            });
        }
    }

    /// The known facts and the episodes, each numbered from one.
    fn input(&self) -> String {
        self.listed(KNOWN, |fact| fact.content.clone())
    }

    /// The input under `heading`, with each known fact as `shown` writes it.
    fn listed(&self, heading: &str, shown: impl Fn(&Fact) -> String) -> String {
        let mut input = heading.to_owned();
        if self.known.is_empty() {
            input.push_str("(none)\n");
        }
        for (number, fact) in self.known.iter().enumerate() {
            let _ = writeln!(input, "{}. {}", number + 1, shown(fact));
        }
        input.push_str(EPISODES);
        for (number, episode) in self.episodes.iter().enumerate() {
            let _ = writeln!(
                input,
                "{}. ({}) {}",
                number + 1,
                episode.occurred_at.format("%B %-d, %Y"),
                episode.content
            );
        }
        input
    }
}

/// The heading over the known facts' words, as the model reads them.
const KNOWN: &str = "Known facts:\n";

/// The heading over the known facts' ids, as a trace keeps them.
const KNOWN_BY_ID: &str = "Known facts, by id:\n";

/// The heading over the episodes, after the known facts.
const EPISODES: &str = "\nEpisodes:\n";

/// Puts what `replaced` gives in place of each text `detail`'s messages hold,
/// where `detail` is an extraction's context, and says whether it put any.
fn replace_texts(detail: &mut Detail, replaced: impl Fn(&str) -> Option<String>) -> bool {
    let Detail::Context {
        messages, strategy, ..
    } = detail
    else {
        return false;
    };
    let mut any = false;
    if strategy == fusion_cortex_extract::STRATEGY {
        for block in messages
            .iter_mut()
            .flat_map(|message| message.content.iter_mut())
        {
            if let Block::Text { text } = block {
                if let Some(other) = replaced(text) {
                    *text = other;
                    any = true;
                }
            }
        }
    }
    any
}

/// `node` without the known facts' words, where a pass of Cortex 0.49 or
/// earlier recorded them in it. Any other node is `None`.
///
/// Those passes kept no ids, so the list becomes one line that says so. A
/// caller writes the node over the one it holds, with Trace's
/// `Store::amend`, since no forget reaches those words.
#[must_use]
pub fn without_known(node: &Node) -> Option<Node> {
    let mut node = node.clone();
    replace_texts(&mut node.detail, |text| {
        let (known, episodes) = text.strip_prefix(KNOWN)?.split_once(EPISODES)?;
        (known != "(none)\n").then(|| format!("{KNOWN_BY_ID}(taken out)\n{EPISODES}{episodes}"))
    })
    .then_some(node)
}

/// Writes the memory node that records `fact`, derived from `parents`.
fn memory_node(fact: Id, parents: Vec<Id>, pass: &mut Consolidation) -> Id {
    let node = Node::new(
        Detail::Memory {
            fact_ids: vec![fact],
        },
        parents,
    );
    let id = node.id;
    pass.nodes.push(node);
    id
}

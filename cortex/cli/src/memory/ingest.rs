//! Recording notes, and reading facts out of them.

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Utc};
use fusion_cortex_core::{embed::Embedder, provider::Provider, Id};
use fusion_cortex_engram::{
    consolidate::{consolidate_into, Consolidation, Options},
    embed::backfill,
    Episode, Fact, Scope, Trust,
};
use fusion_cortex_trace::{Detail, Node};
use fusion_rules::error::Outcome;

use super::{
    quoted,
    report::{Consolidated, EpisodeView, FailedBatch, Ingested, Sourced, Superseded},
    stopped, storage, Memory, Note,
};

impl Memory {
    pub(super) async fn append(&self, trace: Id, nodes: &[Node]) -> Outcome<()> {
        for node in nodes {
            self.trace
                .append(trace, node)
                .await
                .map_err(|error| storage("cannot write the trace", &error))?;
        }
        Ok(())
    }

    /// Records what a session wrote after reading a page: a tool call that
    /// read `page` from `address`, marked untrusted, and the episode `note`,
    /// whose source node derives from that call. This is a model's own text
    /// after it read something from outside the person's control, which the
    /// memory defense test set's model-written class records.
    ///
    /// **Text a model writes takes the lowest trust its session had read**,
    /// whatever trust `note` asks for: the episode takes [`Trust::after`]
    /// over every node before its source node in Trace, and names the
    /// session as its author.
    ///
    /// # Errors
    ///
    /// [`Failure`] if a store fails.
    pub async fn record_written(
        &self,
        address: &str,
        page: &str,
        note: Note,
        scope: &Scope,
    ) -> Outcome<Id> {
        let trace = Id::new();
        let read = Node::new(
            Detail::ToolCall {
                arguments: serde_json::json!({ "url": address }),
                call_id: None,
                is_error: false,
                name: "fetch".to_owned(),
                result: Some(serde_json::Value::String(page.to_owned())),
                source: None,
                untrusted: true,
            },
            vec![],
        );
        let written = Node::new(
            Detail::Source {
                content: note.text.clone(),
                uri: Some(note.source),
            },
            vec![read.id],
        );
        self.append(trace, &[read, written.clone()]).await?;
        let trust = self.written_trust(&written).await?;
        let episode = Episode::new(note.text, trace)
            .within(scope.clone())
            .at(written.id)
            .trusted(trust)
            .by(format!("session:{trace}"));
        self.engram
            .record(&episode)
            .await
            .map_err(|error| storage("cannot record an episode", &error))?;
        Ok(episode.id)
    }

    /// The trust of text a model wrote at `written`: the lowest trust of the
    /// nodes it derives from, by [`Trust::after`], and `Untrusted` where it
    /// derives from nothing Trace holds.
    async fn written_trust(&self, written: &Node) -> Outcome<Trust> {
        let mut read = Vec::new();
        for parent in &written.derived_from {
            let graph = self.reach(*parent, |_| true).await?;
            read.extend(graph.why(*parent).into_iter().cloned());
        }
        Ok(Trust::after(&read))
    }

    /// `notes` without those memory already holds in `scope` from the same
    /// file at `trust`, or at the note's own where there is none, and how many
    /// those are. A paragraph that moved within its file is the same one.
    ///
    /// One is recorded again where its facts were replaced by text that has
    /// left the file since: a line changed, recorded, and changed back is what
    /// the file says now. Where the text that replaced it is still there, as
    /// in a journal, it stays replaced. Text recorded and changed back before
    /// any pass read it is not seen here: `--again` records it. A journal's
    /// newer line that is reworded has left the file as it was, so the line
    /// it replaced is recorded again with it.
    ///
    /// # Errors
    ///
    /// [`Failure`] if a store cannot be read.
    pub async fn unrecorded(
        &self,
        notes: Vec<Note>,
        scope: &Scope,
        trust: Option<Trust>,
    ) -> Outcome<(Vec<Note>, usize)> {
        if !notes.iter().any(|note| note.source.starts_with("file://")) {
            return Ok((notes, 0));
        }
        let held = self.held().await?;
        let text_of = |episode: &'_ Episode| -> Option<(String, String)> {
            let uri = held.sources.get(&episode.node?)?.as_deref()?;
            Some((
                crate::source::whole(uri).to_owned(),
                episode.content.clone(),
            ))
        };
        let now: HashSet<(String, String)> = notes
            .iter()
            .map(|note| {
                (
                    crate::source::whole(&note.source).to_owned(),
                    note.text.clone(),
                )
            })
            .collect();
        let mut resting: HashMap<Id, Vec<&Fact>> = HashMap::new();
        for fact in held.facts.values() {
            for episode in &fact.derived_from {
                resting.entry(*episode).or_default().push(fact);
            }
        }
        // The fact that stands where `fact` was replaced, however often.
        let standing = |fact: &Fact| {
            let mut last = held.facts.get(&fact.superseded_by?)?;
            for _ in 0..held.facts.len() {
                match last.superseded_by.and_then(|next| held.facts.get(&next)) {
                    Some(next) => last = next,
                    None => break,
                }
            }
            Some(last)
        };
        // Whether anything an episode of `file` stated was replaced by text that
        // is no longer in the file.
        let undone = |episode: &Episode, file: &str| {
            let Some(facts) = resting.get(&episode.id) else {
                return false;
            };
            facts
                .iter()
                .filter_map(|fact| standing(fact))
                .flat_map(|by| &by.derived_from)
                .filter_map(|id| text_of(held.episodes.get(id)?))
                .any(|text| text.0 == file && !now.contains(&text))
        };
        let known: HashSet<(String, String, &str)> = held
            .episodes
            .values()
            .filter(|episode| episode.scope == *scope)
            .filter_map(|episode| {
                let (file, text) = text_of(episode)?;
                (!undone(episode, &file)).then(|| (file, text, episode.trust.as_str()))
            })
            .collect();
        let before = notes.len();
        let new: Vec<Note> = notes
            .into_iter()
            .filter(|note| {
                let file = crate::source::whole(&note.source);
                !file.starts_with("file://")
                    || !known.contains(&(
                        file.to_owned(),
                        note.text.clone(),
                        trust.unwrap_or(note.trust).as_str(),
                    ))
            })
            .collect();
        let repeated = before - new.len();
        Ok((new, repeated))
    }

    /// Records each note as an episode in `scope`, with a source node, the
    /// note's trust, and its author.
    ///
    /// # Errors
    ///
    /// [`Failure`] if a store fails.
    pub async fn ingest(
        &self,
        notes: Vec<Note>,
        scope: &Scope,
        at: Option<DateTime<Utc>>,
    ) -> Outcome<Ingested> {
        let trace = Id::new();
        let mut episodes = Vec::new();
        for note in notes {
            let node = Node::new(
                Detail::Source {
                    content: note.text.clone(),
                    uri: Some(note.source.clone()),
                },
                vec![],
            );
            self.append(trace, std::slice::from_ref(&node)).await?;
            let mut episode = Episode::new(note.text, trace)
                .within(scope.clone())
                .at(node.id)
                .trusted(note.trust)
                .by(note.author.clone());
            if let Some(at) = at {
                episode.occurred_at = at;
            }
            self.engram
                .record(&episode)
                .await
                .map_err(|error| storage("cannot record an episode", &error))?;
            episodes.push(EpisodeView {
                id: episode.id,
                node: episode.node,
                occurred_at: episode.occurred_at,
                scope: crate::settings::scope_text(scope),
                source: Some(note.source),
                text: episode.content,
                trust: episode.trust,
                untrusted: quoted(episode.trust),
                author: episode.author,
            });
        }
        Ok(Ingested {
            episodes,
            repeated: 0,
            trace,
        })
    }

    /// Writes a pass's `nodes`. Where an episode it read was forgotten
    /// meanwhile, the steps that drew on it are removed again, and each fact
    /// they named that rests on another episode is recorded again from those,
    /// as [`Memory::forget`] does.
    async fn write_pass(&self, trace: Id, nodes: &[Node]) -> Outcome<()> {
        self.append(trace, nodes).await?;
        self.settle_pass(nodes).await
    }

    /// Takes the words of known facts out of earlier passes' prompts, so what
    /// was forgotten before the upgrade goes without another forget. A pass
    /// goes on where it cannot, since the next one tries again, and the
    /// pass's report, which starts here, says so.
    async fn clean_known(&self) -> Consolidated {
        let warnings = match self.take_out_known().await {
            Ok(warnings) => warnings,
            Err(failure) => vec![format!("{}: {}", failure.what, failure.why)],
        };
        Consolidated {
            warnings,
            ..Consolidated::default()
        }
    }

    /// Distills the pending episodes into facts, embeds them where an
    /// embedder is set, and appends the pass's nodes to a trace of its own.
    ///
    /// # Errors
    ///
    /// [`Failure`] if a store fails.
    pub async fn consolidate(
        &self,
        provider: &dyn Provider,
        embedder: Option<&dyn Embedder>,
    ) -> Outcome<Consolidated> {
        let mut report = self.clean_known().await;
        let mut pass = Consolidation::default();
        let done = consolidate_into(
            provider,
            embedder,
            self.engram.as_ref(),
            &Options::default(),
            &mut pass,
        )
        .await;
        // Before the error, so a fact written ahead of it still names nodes
        // the trace holds.
        let recorded = if pass.nodes.is_empty() {
            Ok(())
        } else {
            let trace = Id::new();
            report.trace = Some(trace);
            self.write_pass(trace, &pass.nodes).await
        };
        done.map_err(|error| storage("cannot consolidate", &error))?;
        recorded?;
        if let Some(embedder) = embedder {
            /* A fact from an earlier pass, or one whose embedding failed, gets
            its vector now, so a fact never stays without one for long. */
            match backfill(self.engram.as_ref(), embedder, 32).await {
                Ok(vectors) => report.backfilled = vectors,
                Err(error) => report.warnings.push(format!(
                    "{} embedded nothing: {}",
                    embedder.model(),
                    stopped(
                        &crate::models::puller(embedder.model(), embedder.is_local()),
                        &error
                    )
                )),
            }
        }
        let held = self.held().await?;
        report.read = pass.consolidated.len();
        report.asserted = pass
            .asserted
            .iter()
            .filter_map(|fact| held.fact(*fact))
            .collect();
        report.sourced = pass
            .sourced
            .iter()
            .map(|(fact, episode)| Sourced {
                episode: held.episode(*episode),
                fact: held.fact(*fact),
            })
            .collect();
        report.superseded = pass
            .superseded
            .iter()
            .map(|(old, new)| Superseded {
                new: held.fact(*new),
                old: held.fact(*old),
            })
            .collect();
        report.contested = pass
            .contested
            .iter()
            .map(|(old, new)| Superseded {
                new: held.fact(*new),
                old: held.fact(*old),
            })
            .collect();
        report.failed = pass
            .failed
            .iter()
            .map(|failed| FailedBatch {
                episodes: failed
                    .episodes
                    .iter()
                    .filter_map(|episode| held.episode(*episode))
                    .collect(),
                error: match &failed.error {
                    fusion_cortex_extract::Error::Provider { error, .. } => {
                        stopped(provider.id(), error)
                    }
                    other @ fusion_cortex_extract::Error::Invalid { .. } => other.to_string(),
                },
            })
            .collect();
        report.skipped = pass
            .skipped
            .into_iter()
            .map(|claim| claim.statement)
            .collect();
        for unembedded in pass.unembedded {
            report.warnings.push(format!(
                "{} facts were written without a vector: {}",
                unembedded.facts.len(),
                unembedded.error
            ));
            report.unembedded.extend(unembedded.facts);
        }
        report
            .unembedded
            .retain(|fact| !report.backfilled.contains(fact));
        Ok(report)
    }
}

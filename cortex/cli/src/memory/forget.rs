//! Forgetting a source, with everything that rests on it.

use std::collections::{HashMap, HashSet, VecDeque};

use fusion_cortex_core::Id;
use fusion_cortex_engram::{consolidate::without_known, Episode};
use fusion_cortex_trace::{Node, NodeKind};
use fusion_rules::error::{Failure, Outcome};

use super::{
    report::{FactView, Forgot},
    storage, Held, Memory,
};

impl Memory {
    /// The episodes `target` names in `held`: the episode with that id, or
    /// every episode from that source, a file or a name, and with `prefix`
    /// every episode whose source address starts with `target`, such as
    /// `https://forum.example.net/` for a whole host. A relative path names
    /// a file under this directory too. Sorted by id.
    pub(super) fn matching<'a>(held: &'a Held, target: &str, prefix: bool) -> Vec<&'a Episode> {
        let target = target.trim();
        let mut found: Vec<&Episode> = Vec::new();
        if !prefix {
            if let Ok(id) = uuid::Uuid::parse_str(target) {
                found.extend(held.episodes.get(&Id(id)));
            }
        }
        if found.is_empty() && !target.is_empty() {
            let named = crate::source::addresses(target);
            let nodes: HashSet<Id> = held
                .sources
                .iter()
                .filter(|(_, uri)| {
                    uri.as_deref().is_some_and(|uri| {
                        named.iter().any(|name| {
                            if prefix {
                                uri.starts_with(name.as_str())
                            } else {
                                crate::source::names(uri, name)
                            }
                        })
                    })
                })
                .map(|(node, _)| *node)
                .collect();
            found.extend(
                held.episodes
                    .values()
                    .filter(|episode| episode.node.is_some_and(|node| nodes.contains(&node))),
            );
        }
        found.sort_by_key(|episode| episode.id);
        found
    }

    /// Forgets the episodes `target` names, as [`Memory::matching`] reads
    /// it, every fact that rests on them alone, and every answer that drew on
    /// them. With `dry_run`, it reports what would go and changes nothing.
    ///
    /// # Errors
    ///
    /// [`Failure`] if nothing matches `target`, or a store fails.
    pub async fn forget(&self, target: &str, prefix: bool, dry_run: bool) -> Outcome<Forgot> {
        let before = self.held().await?;
        let answers: HashSet<Id> = self.answers().await?.iter().map(|node| node.id).collect();
        let doomed = Self::matching(&before, target, prefix);
        if doomed.is_empty() {
            return Err(Failure::input(
                format!("nothing to forget at `{}`", target.trim()),
                if prefix {
                    "no episode came from an address that starts with it"
                } else {
                    "no episode has that id, and no episode came from that source"
                },
            ));
        }
        if dry_run {
            return self.forget_preview(&before, &doomed, &answers).await;
        }

        // First, since a second try finds nothing to forget.
        let warnings = self.take_out_known().await?;
        let mut removed_facts = Vec::new();
        let mut removed_nodes: HashSet<Id> = HashSet::new();
        for episode in &doomed {
            // The trace goes first. An episode still held can be forgotten
            // again by its id, but no command finds a trace node whose
            // episode is gone.
            let unfinished = |error: &fusion_cortex_core::Error| {
                storage("cannot finish forgetting", error).hint(format!(
                    "run it again, or cortex forget {} for the episode it stopped at",
                    episode.id
                ))
            };
            if let Some(node) = episode.node {
                removed_nodes.extend(
                    self.trace
                        .delete_cascade(node)
                        .await
                        .map_err(|error| unfinished(&error))?,
                );
            }
            let removed = self
                .engram
                .forget_episode(episode.id)
                .await
                .map_err(|error| unfinished(&error))?;
            removed_facts.extend(
                removed
                    .into_iter()
                    .filter(|id| before.facts.contains_key(id)),
            );
        }

        let (after, reanchored) = self.settle(&before, &doomed, &mut removed_nodes).await?;

        let mut restored: Vec<FactView> = after
            .facts
            .values()
            .filter(|fact| {
                fact.is_current()
                    && before
                        .facts
                        .get(&fact.id)
                        .is_some_and(|old| !old.is_current())
            })
            .filter_map(|fact| after.fact(fact.id))
            .collect();
        restored.sort_by_key(|fact| fact.id);
        let mut answers: Vec<Id> = removed_nodes.intersection(&answers).copied().collect();
        answers.sort();
        removed_facts.sort();
        Ok(Forgot {
            dry_run: false,
            answers,
            episodes: doomed
                .iter()
                .filter_map(|episode| before.episode(episode.id))
                .collect(),
            facts: removed_facts
                .iter()
                .filter_map(|fact| before.fact(*fact))
                .collect(),
            nodes: removed_nodes.len(),
            reanchored,
            restored,
            warnings,
        })
    }

    /// Takes the words of known facts out of the steps that passes of an
    /// earlier release wrote, which no forget reaches: they are not derived
    /// from those facts. A pass names them by id now.
    ///
    /// A prompt the store does not write over keeps them, and the warning it
    /// returns says so.
    pub(super) async fn take_out_known(&self) -> Outcome<Vec<String>> {
        let mut kept = 0;
        let cannot =
            |error: fusion_cortex_core::Error| storage("cannot clean the recorded prompts", &error);
        for (_, node) in self
            .trace
            .nodes_of(&[NodeKind::Context], None)
            .await
            .map_err(cannot)?
        {
            if let Some(clean) = without_known(&node) {
                if !self.trace.amend(&clean).await.map_err(cannot)?
                    && self.node(node.id).await?.is_some()
                {
                    kept += 1;
                }
            }
        }
        Ok(match kept {
            0 => Vec::new(),
            1 => vec!["1 recorded prompt still holds the words of facts it knew".to_owned()],
            _ => vec![format!(
                "{kept} recorded prompts still hold the words of facts they knew"
            )],
        })
    }

    /// Finishes forgetting `doomed`, once the trace and the memory have let
    /// go of them: what is held after, and the facts recorded again. The
    /// steps it removes join `removed`.
    ///
    /// **A fact that outlives an episode keeps its derivation.** A pass that
    /// read the forgotten episode goes with it in Trace, and so does the
    /// memory node of every fact that pass wrote. A fact that still rests on
    /// another episode is recorded again, from the episodes it rests on, so
    /// `why` still reaches them.
    ///
    /// **Then what the cascade could not reach goes.** An answer or a pass
    /// reads its facts first and writes its steps last, so its steps can land
    /// after the cascade they belong to. This takes the ones written before
    /// it, and [`Memory::missing`] finds the ones written after it.
    async fn settle(
        &self,
        before: &Held,
        doomed: &[&Episode],
        removed: &mut HashSet<Id>,
    ) -> Outcome<(Held, Vec<Id>)> {
        let mut after = self.held().await?;
        let gone = self.gone(before, &after, doomed, removed).await?;
        let mut reanchored = self.reanchor(&after, &gone).await?;
        let late = self.remove(gone).await?;
        if !late.is_empty() {
            after = self.held().await?;
            reanchored.extend(self.reanchor(&after, &late).await?);
            removed.extend(late);
        }
        // A confirmed fact can be recorded twice: its confirmation goes with
        // its old node, after the first time.
        reanchored.sort();
        reanchored.dedup();
        Ok((after, reanchored))
    }

    /// Every node a step can name that must not outlive `doomed`: each one
    /// `removed`, each source's own, and the node of each fact that went or
    /// that rested on `doomed` and whose node is not in the trace.
    ///
    /// That last one is a fact whose node an earlier forget took before it
    /// stopped, or whose pass stopped before it wrote one. A cascade from the
    /// source does not reach the answers that name it.
    pub(super) async fn gone(
        &self,
        before: &Held,
        after: &Held,
        doomed: &[&Episode],
        removed: &HashSet<Id>,
    ) -> Outcome<HashSet<Id>> {
        let episodes: HashSet<Id> = doomed.iter().map(|episode| episode.id).collect();
        let mut gone = removed.clone();
        gone.extend(doomed.iter().filter_map(|episode| episode.node));
        let mut resting = HashSet::new();
        for fact in before.facts.values() {
            let Some(node) = fact.node else { continue };
            if !after.facts.contains_key(&fact.id) {
                gone.insert(node);
            } else if fact.derived_from.iter().any(|id| episodes.contains(id)) {
                resting.insert(node);
            }
        }
        let found = self.nodes(resting.iter().copied()).await?;
        gone.extend(resting.into_iter().filter(|node| !found.contains_key(node)));
        Ok(gone)
    }

    /// Removes every step that derives from `nodes`, and returns them.
    pub(super) async fn remove(&self, nodes: impl IntoIterator<Item = Id>) -> Outcome<HashSet<Id>> {
        let mut removed = HashSet::new();
        for node in nodes {
            removed.extend(
                self.trace
                    .delete_cascade(node)
                    .await
                    .map_err(|error| storage("cannot finish forgetting", &error))?,
            );
        }
        Ok(removed)
    }

    /// The steps `written` draws on that were forgotten before it was written.
    ///
    /// **Call it right after writing steps that draw on what was read
    /// earlier.** A forget that ran in between has already removed what
    /// derived from its source, and does not know of a later step. A parent
    /// that is not in the trace was forgotten where no episode and no fact
    /// names it any longer. One still named is left by a forget that stopped
    /// halfway, and says nothing about this step.
    ///
    /// A step of `written` can be such a parent: each is written alone, so a
    /// cascade can take a context before the answer to it is written.
    async fn missing(&self, written: &[Node]) -> Outcome<HashSet<Id>> {
        let mut gone: HashSet<Id> = written
            .iter()
            .flat_map(|node| node.derived_from.iter().copied())
            .collect();
        let found = self.nodes(gone.iter().copied()).await?;
        gone.retain(|parent| !found.contains_key(parent));
        if gone.is_empty() {
            return Ok(gone);
        }
        let held = self.held().await?;
        for node in held
            .episodes
            .values()
            .filter_map(|episode| episode.node)
            .chain(held.facts.values().filter_map(|fact| fact.node))
        {
            gone.remove(&node);
        }
        Ok(gone)
    }

    /// Whether an answer's steps, just `written`, draw on something forgotten
    /// meanwhile. Those that do are removed again.
    ///
    /// Only what was just written goes. An older step can name the missing
    /// one too, as a pass that restates an old fact does, and it stays.
    pub(super) async fn taken_back(&self, written: &[Node]) -> Outcome<bool> {
        let gone = self.missing(written).await?;
        if gone.is_empty() {
            return Ok(false);
        }
        let mut drawn = HashSet::new();
        loop {
            let more: Vec<Id> = written
                .iter()
                .filter(|node| !drawn.contains(&node.id))
                .filter(|node| {
                    let mut parents = node.derived_from.iter();
                    parents.any(|parent| gone.contains(parent) || drawn.contains(parent))
                })
                .map(|node| node.id)
                .collect();
            if more.is_empty() {
                break;
            }
            drawn.extend(more);
        }
        self.remove(drawn).await?;
        Ok(true)
    }

    /// Settles a pass whose steps were just `written`. Where they draw on
    /// something forgotten meanwhile, everything that draws on it goes, and
    /// each fact whose node went is recorded again.
    ///
    /// **Older steps go too, unlike an answer's.** A fact this pass restated
    /// names its new node from now on, so no later forget would know of the
    /// missing one, nor find an answer that names it.
    pub(super) async fn settle_pass(&self, written: &[Node]) -> Outcome<()> {
        let gone = self.missing(written).await?;
        if gone.is_empty() {
            return Ok(());
        }
        let removed = self.remove(gone).await?;
        self.reanchor(&self.held().await?, &removed).await?;
        Ok(())
    }

    /// What forgetting `doomed` would remove from `before`, with nothing
    /// removed: the facts that rest on them alone, the facts current again,
    /// the trace nodes derived from them, the answers among those, and the
    /// facts that would be recorded again.
    async fn forget_preview(
        &self,
        before: &Held,
        doomed: &[&Episode],
        answers: &HashSet<Id>,
    ) -> Outcome<Forgot> {
        let episodes: HashSet<Id> = doomed.iter().map(|episode| episode.id).collect();
        let removed: HashMap<Id, Option<Id>> = before
            .facts
            .values()
            .filter(|fact| {
                // As the store does: a source it does not hold supports nothing.
                fact.derived_from.iter().any(|id| episodes.contains(id))
                    && !fact
                        .derived_from
                        .iter()
                        .any(|id| before.episodes.contains_key(id) && !episodes.contains(id))
            })
            .map(|fact| (fact.id, fact.superseded_by))
            .collect();
        let mut nodes: HashSet<Id> = doomed.iter().filter_map(|episode| episode.node).collect();
        let mut children: HashMap<Id, Vec<Id>> = HashMap::new();
        let read = |error: fusion_cortex_core::Error| storage("cannot read the trace", &error);
        for summary in self.trace.traces().await.map_err(read)? {
            for node in self.trace.load(summary.id).await.map_err(read)?.nodes() {
                for parent in &node.derived_from {
                    children.entry(*parent).or_default().push(node.id);
                }
            }
        }
        let mut queue: VecDeque<Id> = nodes.iter().copied().collect();
        while let Some(node) = queue.pop_front() {
            for child in children.get(&node).into_iter().flatten() {
                if nodes.insert(*child) {
                    queue.push_back(*child);
                }
            }
        }
        let past = |mut next: Option<Id>| {
            let mut seen = HashSet::new();
            while let Some(id) = next {
                match removed.get(&id) {
                    Some(after) if seen.insert(id) => next = *after,
                    Some(_) => return None,
                    None => return Some(id),
                }
            }
            None
        };
        let mut restored: Vec<FactView> = before
            .facts
            .values()
            .filter(|fact| {
                !removed.contains_key(&fact.id)
                    && !fact.is_current()
                    && past(fact.superseded_by).is_none()
            })
            .filter_map(|fact| before.fact(fact.id))
            .collect();
        restored.sort_by_key(|fact| fact.id);
        let mut reanchored: Vec<Id> = before
            .facts
            .values()
            .filter(|fact| {
                !removed.contains_key(&fact.id)
                    && fact.is_current()
                    && fact.node.is_some_and(|node| nodes.contains(&node))
            })
            .map(|fact| fact.id)
            .collect();
        reanchored.sort();
        let mut facts: Vec<FactView> = removed.keys().filter_map(|id| before.fact(*id)).collect();
        facts.sort_by_key(|fact| fact.id);
        let mut answers: Vec<Id> = nodes.intersection(answers).copied().collect();
        answers.sort();
        Ok(Forgot {
            dry_run: true,
            answers,
            episodes: doomed
                .iter()
                .filter_map(|episode| before.episode(episode.id))
                .collect(),
            facts,
            nodes: nodes.len(),
            reanchored,
            restored,
            warnings: Vec::new(),
        })
    }
}

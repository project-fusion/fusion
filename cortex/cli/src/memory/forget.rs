//! Forgetting a source, with everything that rests on it.

use std::collections::{HashMap, HashSet, VecDeque};

use fusion_cortex_core::Id;
use fusion_cortex_engram::Episode;
use fusion_cortex_trace::Node;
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

        let mut after = self.held().await?;
        /* **A fact that outlives an episode keeps its derivation.** A pass
        that read the forgotten episode goes with it in Trace, and so does the
        memory node of every fact that pass wrote. A fact that still rests on
        another episode is recorded again, from the episodes it rests on, so
        `why` still reaches them. */
        let mut reanchored = self.reanchor(&after, &removed_nodes).await?;
        let late = self.sweep(&before, &doomed, &removed_nodes).await?;
        if !late.is_empty() {
            after = self.held().await?;
            reanchored.extend(self.reanchor(&after, &late).await?);
            removed_nodes.extend(late);
        }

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
        })
    }

    /// Removes the steps written while `doomed` was being forgotten, and
    /// returns them.
    ///
    /// An answer or a pass reads its facts first and writes its steps last,
    /// so its steps can land after the cascade they belong to. This takes the
    /// ones written before it, and [`Memory::forgotten`] the ones written
    /// after it. It asks for the nodes such a step can name: a source's, and
    /// a fact's.
    pub(super) async fn sweep(
        &self,
        before: &Held,
        doomed: &[&Episode],
        removed: &HashSet<Id>,
    ) -> Outcome<HashSet<Id>> {
        let named: HashSet<Id> = before
            .facts
            .values()
            .filter_map(|fact| fact.node)
            .filter(|node| removed.contains(node))
            .chain(doomed.iter().filter_map(|episode| episode.node))
            .collect();
        self.remove(named).await
    }

    /// Removes every step that derives from `nodes`, and returns them.
    async fn remove(&self, nodes: impl IntoIterator<Item = Id>) -> Outcome<HashSet<Id>> {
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

    /// Whether something `written` draws on was forgotten before it was
    /// written, and then the steps this removed again.
    ///
    /// **Call it right after writing steps that draw on what was read
    /// earlier.** A forget that ran in between has already removed what
    /// derived from its source, and does not know of a later step. A parent
    /// that is not in the trace was forgotten where no episode and no fact
    /// names it any longer. One still named is left by a forget that stopped
    /// halfway, and says nothing about this step.
    pub(super) async fn forgotten(&self, written: &[Node]) -> Outcome<Option<HashSet<Id>>> {
        let own: HashSet<Id> = written.iter().map(|node| node.id).collect();
        let parents: HashSet<Id> = written
            .iter()
            .flat_map(|node| node.derived_from.iter().copied())
            .filter(|parent| !own.contains(parent))
            .collect();
        let found = self.nodes(parents.iter().copied()).await?;
        let mut gone = parents;
        gone.retain(|parent| !found.contains_key(parent));
        if gone.is_empty() {
            return Ok(None);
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
        if gone.is_empty() {
            return Ok(None);
        }
        Ok(Some(self.remove(gone).await?))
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
                !fact.derived_from.is_empty()
                    && fact.derived_from.iter().all(|id| episodes.contains(id))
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
        })
    }
}

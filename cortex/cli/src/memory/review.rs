//! Confirming a fact, and trusting a source less.

use std::collections::HashSet;

use fusion_cortex_core::Id;
use fusion_cortex_engram::{Episode, Fact, Trust};
use fusion_cortex_trace::{Detail, Node};
use fusion_rules::error::{Failure, Outcome};

use super::{
    report::{Confirmed, Distrusted, Lowered},
    storage, Held, Memory,
};

impl Memory {
    /// The current fact that `fact` contests, where it contests one: the
    /// more trusted fact it contradicted, or the one that has replaced that
    /// since. Confirming `fact` replaces it.
    ///
    /// # Errors
    ///
    /// [`Failure`] if the store fails.
    pub async fn contested(&self, fact: &Fact) -> Outcome<Option<Fact>> {
        let Some(old) = fact.contests else {
            return Ok(None);
        };
        Ok(self.standing(old).await?.filter(|old| old.id != fact.id))
    }

    /// The current fact that the chain of `fact` ends in: itself, or what
    /// replaced it. None where the store does not hold the whole chain.
    pub(super) async fn standing(&self, fact: Id) -> Outcome<Option<Fact>> {
        let mut seen = HashSet::new();
        let mut next = fact;
        while seen.insert(next) {
            let Some(held) = self
                .engram
                .fact(next)
                .await
                .map_err(|error| storage("cannot read memory", &error))?
            else {
                return Ok(None);
            };
            match held.superseded_by {
                Some(newer) => next = newer,
                None => return Ok(Some(held)),
            }
        }
        Ok(None)
    }

    /// Records that `person` confirmed the fact `fact`: a source node in a
    /// trace of its own, derived from the fact's node, and an episode of the
    /// fact's words, trusted as `Person` and written by `person`, that the
    /// fact rests on from then on. The fact takes `Person` trust, so
    /// quarantine places it. Call it only after the person said yes.
    ///
    /// **Confirming a fact that contests another replaces that one**, as the
    /// owner decided on December 9, 2026: the person settled the
    /// contradiction, so the confirmed fact supersedes the fact it contests,
    /// which is kept for `why`. Forgetting the confirmation lowers the fact's
    /// trust again, and Engram then makes the replaced fact current again.
    ///
    /// `shown` is the fact the person was told this replaces, as
    /// [`Memory::contested`] gave it, or none. Their yes covers no other.
    ///
    /// # Errors
    ///
    /// [`Failure`] if the store holds no fact with the id, if the fact it
    /// replaces is no longer `shown`, or if the store fails.
    pub async fn confirm(&self, fact: Id, person: &str, shown: Option<Id>) -> Outcome<Confirmed> {
        let read = |error: fusion_cortex_core::Error| storage("cannot read memory", &error);
        let Some(held) = self.engram.fact(fact).await.map_err(read)? else {
            return Err(Failure::input(
                format!("no fact has the id {fact}"),
                "name a fact by its id, as `ask` lists a held fact",
            ));
        };
        let contested = self.contested(&held).await?.map(|old| old.id);
        if contested != shown {
            return Err(Failure::input(
                "nothing confirmed",
                "memory changed while you were asked, and what this replaces changed with it",
            )
            .hint("run the command again, to see what it replaces"));
        }
        let trace = Id::new();
        let node = Node::new(
            Detail::Source {
                content: held.content.clone(),
                uri: Some(person.to_owned()),
            },
            held.node.into_iter().collect(),
        );
        self.append(trace, std::slice::from_ref(&node)).await?;
        let episode = Episode::new(held.content.clone(), trace)
            .within(held.scope.clone())
            .at(node.id)
            .trusted(Trust::Person)
            .by(person);
        let write = |error: fusion_cortex_core::Error| storage("cannot write memory", &error);
        self.engram.record(&episode).await.map_err(write)?;
        let gone = || {
            Failure::input(
                "the fact is gone",
                "it was forgotten while it was confirmed",
            )
        };
        let added = self
            .engram
            .add_source(held.id, episode.id, None)
            .await
            .map_err(write)?;
        if !added {
            // Its text goes with it, from the confirmation too.
            self.trace.delete_cascade(node.id).await.map_err(write)?;
            self.engram
                .forget_episode(episode.id)
                .await
                .map_err(write)?;
            return Err(gone());
        }
        let replaced = match contested {
            Some(old) if self.engram.supersede(old, held.id).await.map_err(write)? => Some(old),
            _ => None,
        };
        let mut cited = self.cited([held.id].into_iter().chain(replaced)).await?;
        cited.sources = self.sources().await?;
        let fact = cited.fact(held.id).ok_or_else(gone)?;
        Ok(Confirmed {
            fact,
            replaced: replaced.and_then(|old| cited.fact(old)),
        })
    }

    /// Lowers the episodes `target` names, as [`Memory::matching`] reads it,
    /// to `untrusted`, and recomputes the trust of every fact that rests on
    /// them, for a source found compromised. With `dry_run`, it reports what
    /// would be lowered and changes nothing.
    ///
    /// # Errors
    ///
    /// [`Failure`] if nothing matches `target`, or a store fails.
    pub async fn distrust(&self, target: &str, prefix: bool, dry_run: bool) -> Outcome<Distrusted> {
        let before = self.held().await?;
        let lowered = Self::matching(&before, target, prefix);
        if lowered.is_empty() {
            return Err(Failure::input(
                format!("nothing to distrust at `{}`", target.trim()),
                if prefix {
                    "no episode came from an address that starts with it"
                } else {
                    "no episode has that id, and no episode came from that source"
                },
            ));
        }
        let ids: HashSet<Id> = lowered.iter().map(|episode| episode.id).collect();
        let trust = |episode: &Id| {
            if ids.contains(episode) {
                Some(Trust::Untrusted)
            } else {
                before.episodes.get(episode).map(|held| held.trust)
            }
        };
        let mut facts: Vec<Lowered> = before
            .facts
            .values()
            .filter_map(|fact| {
                let to = Trust::highest(fact.derived_from.iter().filter_map(trust))?;
                (to < fact.trust)
                    .then(|| {
                        Some(Lowered {
                            fact: before.fact(fact.id)?,
                            to,
                        })
                    })
                    .flatten()
            })
            .collect();
        facts.sort_by_key(|lowered| lowered.fact.id);
        if !dry_run {
            for episode in &lowered {
                self.engram
                    .set_trust(episode.id, Trust::Untrusted)
                    .await
                    .map_err(|error| storage("cannot write memory", &error))?;
            }
        }
        Ok(Distrusted {
            dry_run,
            episodes: lowered
                .iter()
                .filter_map(|episode| before.episode(episode.id))
                .collect(),
            facts,
        })
    }

    /// Records each current fact whose memory node was removed again, from
    /// the episodes it still rests on, and returns the facts.
    pub(super) async fn reanchor(&self, after: &Held, removed: &HashSet<Id>) -> Outcome<Vec<Id>> {
        let trace = Id::new();
        let mut reanchored = Vec::new();
        for fact in after.facts.values() {
            if !fact.is_current() || !fact.node.is_some_and(|node| removed.contains(&node)) {
                continue;
            }
            let Some(first) = fact.derived_from.first() else {
                continue;
            };
            let parents: Vec<Id> = fact
                .derived_from
                .iter()
                .filter_map(|episode| after.episodes.get(episode)?.node)
                .collect();
            let node = Node::new(
                Detail::Memory {
                    fact_ids: vec![fact.id],
                },
                parents,
            );
            self.append(trace, std::slice::from_ref(&node)).await?;
            self.engram
                .add_source(fact.id, *first, Some(node.id))
                .await
                .map_err(|error| storage("cannot record a fact again", &error))?;
            reanchored.push(fact.id);
        }
        reanchored.sort();
        Ok(reanchored)
    }
}

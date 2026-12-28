//! Memory in this process alone, for a test or a run that keeps nothing.

use std::sync::Mutex;

use async_trait::async_trait;
use fusion_cortex_core::{embed::Embedding, Error, Id, Result};

use super::{checked, Derived, Store};
use crate::{
    graph::{Graph, Reading},
    Episode, Fact, Memory, Scope, Trust,
};

/// The reference store: a [`Memory`] behind a lock.
#[derive(Debug, Default)]
pub struct InMemory {
    memory: Mutex<Memory>,
}

impl InMemory {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, Memory>> {
        self.memory
            .lock()
            .map_err(|_| Error::Storage("a thread panicked while it held the store".into()))
    }
}

#[async_trait]
impl Store for InMemory {
    async fn record(&self, episode: &Episode) -> Result<()> {
        let mut memory = self.lock()?;
        if memory.episodes().iter().any(|held| held.id == episode.id) {
            return Err(Error::Storage(format!(
                "episode {} is already held",
                episode.id
            )));
        }
        memory.record(episode.clone());
        Ok(())
    }

    async fn assert_fact(&self, fact: &Fact, supersedes: Option<Id>) -> Result<()> {
        checked(fact)?;
        let mut memory = self.lock()?;
        if memory.facts().iter().any(|held| held.id == fact.id) {
            return Err(Error::Storage(format!("fact {} is already held", fact.id)));
        }
        memory.assert_fact(fact.clone(), supersedes);
        Ok(())
    }

    async fn derive_fact(
        &self,
        fact: &Fact,
        supersedes: Option<Id>,
        read: &[Id],
    ) -> Result<Derived> {
        checked(fact)?;
        let mut memory = self.lock()?;
        if !memory.holds_all(read) || !memory.holds_all(&fact.derived_from) {
            return Ok(Derived::Gone);
        }
        if memory.facts().iter().any(|held| held.id == fact.id) {
            return Err(Error::Storage(format!("fact {} is already held", fact.id)));
        }
        memory.assert_fact(fact.clone(), supersedes);
        Ok(Derived::Written)
    }

    async fn set_embedding(&self, fact: Id, embedding: &Embedding) -> Result<bool> {
        embedding.check()?;
        Ok(self.lock()?.set_embedding(fact, embedding.clone()))
    }

    async fn nearest(
        &self,
        query: &Embedding,
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<(Fact, f32)>> {
        Ok(self
            .lock()?
            .nearest(query, scopes, most)
            .into_iter()
            .map(|(fact, similarity)| (fact.clone(), similarity))
            .collect())
    }

    async fn supersede(&self, old: Id, new: Id) -> Result<bool> {
        Ok(self.lock()?.supersede(old, new))
    }

    async fn facts(&self) -> Result<Vec<Fact>> {
        Ok(self.lock()?.facts().to_vec())
    }

    async fn fact(&self, id: Id) -> Result<Option<Fact>> {
        Ok(self
            .lock()?
            .facts()
            .iter()
            .find(|fact| fact.id == id)
            .cloned())
    }

    async fn reinforce(&self, fact: Id, episode: Id) -> Result<bool> {
        Ok(self.lock()?.reinforce(fact, episode))
    }

    async fn current_facts(&self) -> Result<Vec<Fact>> {
        Ok(self.lock()?.current_facts().into_iter().cloned().collect())
    }

    async fn episodes(&self) -> Result<Vec<Episode>> {
        Ok(self.lock()?.episodes().to_vec())
    }

    async fn episode(&self, id: Id) -> Result<Option<Episode>> {
        Ok(self
            .lock()?
            .episodes()
            .iter()
            .find(|episode| episode.id == id)
            .cloned())
    }

    async fn unconsolidated(&self) -> Result<Vec<Episode>> {
        Ok(self.lock()?.unconsolidated().into_iter().cloned().collect())
    }

    async fn forget(&self, trace: Id) -> Result<Vec<Id>> {
        Ok(self.lock()?.forget(trace))
    }

    async fn add_source(&self, fact: Id, episode: Id, node: Option<Id>) -> Result<bool> {
        Ok(self.lock()?.add_source(fact, episode, node))
    }

    async fn derive_source(
        &self,
        fact: Id,
        episode: Id,
        node: Option<Id>,
        read: &[Id],
    ) -> Result<Derived> {
        let mut memory = self.lock()?;
        if !memory.holds_all(read) || !memory.holds_all(&[episode]) {
            return Ok(Derived::Gone);
        }
        let current = memory
            .facts()
            .iter()
            .any(|held| held.id == fact && held.superseded_by.is_none());
        Ok(if current && memory.add_source(fact, episode, node) {
            Derived::Written
        } else {
            Derived::Replaced
        })
    }

    async fn mark_consolidated(&self, episodes: &[Id]) -> Result<()> {
        self.lock()?.mark_consolidated(episodes);
        Ok(())
    }

    async fn forget_episode(&self, episode: Id) -> Result<Vec<Id>> {
        Ok(self.lock()?.forget_episode(episode))
    }

    async fn delete_fact(&self, fact: Id) -> Result<bool> {
        Ok(self.lock()?.delete_fact(fact))
    }

    async fn graph(&self, reading: &Reading) -> Result<Graph> {
        let memory = self.lock()?;
        let pending: Vec<Id> = memory
            .unconsolidated()
            .iter()
            .map(|episode| episode.id)
            .collect();
        Ok(Graph::of(
            memory.facts().to_vec(),
            memory.episodes().to_vec(),
            &pending,
            reading,
        ))
    }

    async fn set_trust(&self, episode: Id, trust: Trust) -> Result<bool> {
        Ok(self.lock()?.set_trust(episode, trust))
    }
}

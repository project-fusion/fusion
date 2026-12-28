//! Where memory is kept: one trait, an in-memory reference, `SQLite`, and
//! Postgres.
//!
//! [`InMemory`] holds a [`Memory`], which is the reference, and every backend
//! passes the same conformance suite. [`open`] picks a backend by its
//! connection string.

mod memory;

use async_trait::async_trait;
use fusion_cortex_core::{embed::Embedding, Error, Id, Result};

use crate::{
    graph::{Graph, Reading},
    Episode, Fact, Scope, Trust,
};

pub use memory::InMemory;

/// What became of a write a model's reply asked for.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Derived {
    /// Written.
    Written,
    /// Not written: an episode the model read has been forgotten since.
    Gone,
    /// Not written: another fact has replaced the one it names, or the store
    /// does not hold it.
    Replaced,
}

/// Keeps episodes and the facts distilled from them.
///
/// ```
/// # use fusion_cortex_core::Id;
/// # use fusion_cortex_engram::{store::{InMemory, Store}, Episode, Fact};
/// # #[tokio::main]
/// # async fn main() {
/// let store = InMemory::new(); // or store::open(location).await?
/// let session = Id::new();
/// let episode = Episode::new("tests run with bun", session);
///
/// store.record(&episode).await.unwrap();
/// store.assert_fact(&Fact::new("tests run with bun", vec![episode.id], 0.8), None).await.unwrap();
/// store.forget(session).await.unwrap();
///
/// assert!(store.current_facts().await.unwrap().is_empty());
/// # }
/// ```
#[async_trait]
pub trait Store: Send + Sync {
    /// Records an episode.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if an episode with this id is already held, or the
    /// backend fails.
    async fn record(&self, episode: &Episode) -> Result<()>;

    /// Adds a fact, superseding the lineage `supersedes` belongs to, as
    /// [`Memory::assert_fact`] does. The fact takes the narrowest scope and the
    /// highest trust of the sources the store holds, and keeps its own where
    /// it holds none. Where the lineage's head is more trusted than the fact,
    /// the fact contests it and both stay current.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if a fact with this id is already held, or the
    /// backend fails, and [`Error::InvalidOutput`] if its embedding fails
    /// [`Embedding::check`].
    async fn assert_fact(&self, fact: &Fact, supersedes: Option<Id>) -> Result<()>;

    /// Adds a fact a model read out of the episodes `read`, as
    /// [`Store::assert_fact`] does, where the store still holds every one of
    /// them and every episode the fact is derived from.
    ///
    /// **An episode forgotten while a model read it is not written back**, in
    /// a fact that rests on it or in one that names only another episode of
    /// the same prompt. The check and the write are one transaction, so a
    /// forget comes before both or after both.
    ///
    /// # Errors
    ///
    /// As [`Store::assert_fact`].
    async fn derive_fact(
        &self,
        fact: &Fact,
        supersedes: Option<Id>,
        read: &[Id],
    ) -> Result<Derived>;

    /// Adds `episode` to the sources of `fact`, which a model read out of the
    /// episodes `read` as saying it again, where the store still holds them.
    ///
    /// Unlike [`Store::add_source`] it never follows the fact's lineage: the
    /// episode said what the model was shown, which a fact that has replaced
    /// it since may not say.
    ///
    /// # Errors
    ///
    /// As [`Store::add_source`].
    async fn derive_source(
        &self,
        fact: Id,
        episode: Id,
        node: Option<Id>,
        read: &[Id],
    ) -> Result<Derived>;

    /// Sets the embedding of the fact `fact`, replacing any it had, as
    /// [`Memory::set_embedding`] does, and returns whether the store held the
    /// fact.
    ///
    /// # Errors
    ///
    /// [`Error::InvalidOutput`] if the embedding fails [`Embedding::check`],
    /// and [`Error::Storage`] if the backend fails.
    async fn set_embedding(&self, fact: Id, embedding: &Embedding) -> Result<bool>;

    /// At most `most` current facts that `model` has not embedded at
    /// `dimensions` values: those with no vector, one from another model, or
    /// one of another length. A superseded fact is not among them, since
    /// nothing recalls it.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn unembedded(
        &self,
        model: &str,
        dimensions: Option<usize>,
        most: usize,
    ) -> Result<Vec<Fact>> {
        let mut facts = self.current_facts().await?;
        facts.retain(|fact| crate::embed::lacks(fact, model, dimensions));
        facts.truncate(most);
        Ok(facts)
    }

    /// The current facts in `scopes` nearest `query`, most similar first and
    /// at most `most`, each with its cosine similarity, as
    /// [`Memory::nearest`] ranks them. Only a fact embedded by the query's
    /// model, at its length, is compared.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn nearest(
        &self,
        query: &Embedding,
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<(Fact, f32)>>;

    /// Marks `old`'s lineage as superseded by the held fact `new`, as
    /// [`Memory::supersede`] does, and returns whether it did. A less trusted
    /// `new` contests `old` instead, and where it contests a current fact
    /// already, that stays the one [`Fact::contests`] names. Superseding what
    /// `new` contested ends that contest.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn supersede(&self, old: Id, new: Id) -> Result<bool>;

    /// Every fact, superseded ones included, in the order they were asserted.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn facts(&self) -> Result<Vec<Fact>>;

    /// The fact with this id, superseded or not, or `None` where none has it.
    /// The default reads every fact and keeps the one that matches; a store
    /// overrides it to read one.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn fact(&self, id: Id) -> Result<Option<Fact>> {
        Ok(self.facts().await?.into_iter().find(|fact| fact.id == id))
    }

    /// Adds `episode` to what reinforced `fact`'s lineage, as
    /// [`Memory::reinforce`] does, and returns whether a fact had the id. An
    /// untrusted episode leaves the fact's age as it was.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn reinforce(&self, fact: Id, episode: Id) -> Result<bool>;

    /// Adds `episode` to the sources of `fact`'s lineage, narrows its scope to
    /// take the episode's in, raises its trust to the episode's where that is
    /// higher, and makes `node`, where given, its node, as
    /// [`Memory::add_source`] does. An untrusted episode leaves the fact's age
    /// as it was. Returns whether a fact had the id.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn add_source(&self, fact: Id, episode: Id, node: Option<Id>) -> Result<bool>;

    /// Marks `episodes` as read by a consolidation pass, as
    /// [`Memory::mark_consolidated`] does.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn mark_consolidated(&self, episodes: &[Id]) -> Result<()>;

    /// Current facts, most confident first, and in the order they were
    /// asserted where two are as confident.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn current_facts(&self) -> Result<Vec<Fact>>;

    /// The current facts in `scope` trusted at least as much as `trust`, at
    /// most `most`: what a pass shows the model of what is known. Where all of
    /// them fit, they come in the order [`Store::current_facts`] gives them.
    /// Where they do not, the ones that share the most words with each text of
    /// `about` come first, and the most confident take the places left. A
    /// store that can answers it without reading the rest whole.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn known(
        &self,
        scope: &Scope,
        trust: Trust,
        about: &[&str],
        most: usize,
    ) -> Result<Vec<Fact>> {
        let mut facts = self.current_facts().await?;
        facts.retain(|fact| fact.scope == *scope && fact.trust >= trust);
        let contents: Vec<&str> = facts.iter().map(|fact| fact.content.as_str()).collect();
        let near = crate::nearby::nearby(&contents, about, most);
        let mut facts: Vec<Option<Fact>> = facts.into_iter().map(Some).collect();
        Ok(near.into_iter().filter_map(|at| facts[at].take()).collect())
    }

    /// Every episode, in the order it was recorded.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn episodes(&self) -> Result<Vec<Episode>>;

    /// The episode with this id, or `None` where none has it. The default
    /// reads every episode and keeps the one that matches; a store overrides
    /// it to read one.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn episode(&self, id: Id) -> Result<Option<Episode>> {
        Ok(self
            .episodes()
            .await?
            .into_iter()
            .find(|episode| episode.id == id))
    }

    /// Episodes no consolidation pass has read and no fact rests on or was
    /// reinforced by, in the order they were recorded.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn unconsolidated(&self) -> Result<Vec<Episode>>;

    /// Forgets a trace's episodes and every fact that rests on them alone, as
    /// [`Memory::forget`] does, and returns the ids removed, episodes first.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn forget(&self, trace: Id) -> Result<Vec<Id>>;

    /// Forgets one episode and every fact that rests on it alone, as
    /// [`Memory::forget_episode`] does, and returns the ids removed, the
    /// episode first.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn forget_episode(&self, episode: Id) -> Result<Vec<Id>>;

    /// Deletes one fact, as [`Memory::delete_fact`] does, and returns whether
    /// the store held it.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn delete_fact(&self, fact: Id) -> Result<bool>;

    /// Sets the trust of `episode`, and recomputes the trust of every fact
    /// that rests on it, as [`Memory::set_trust`] does. Returns whether the
    /// store held the episode.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn set_trust(&self, episode: Id, trust: Trust) -> Result<bool>;

    /// The episodes an earlier release recorded, before episodes carried a
    /// trust, which no one has assessed with [`Store::set_trust`] yet. They
    /// read as `Untrusted` until then. The default holds none, as a store
    /// that has always recorded trust does.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn unassessed(&self) -> Result<Vec<Episode>> {
        Ok(Vec::new())
    }

    /// Memory as `reading` may see it: its current facts and the facts they
    /// replaced, its episodes without their text, and the edges between
    /// them, all in the reading's scopes, as [`Graph::of`] builds it. A
    /// forgotten fact or episode is gone, and so is every edge to it.
    ///
    /// The default reads the facts, then the episodes, then the pending
    /// ones, each on its own, and leaves out a fact none of whose sources it
    /// read, which a forget between two reads leaves behind. A store
    /// overrides it to read all three in one snapshot.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn graph(&self, reading: &Reading) -> Result<Graph> {
        let facts = self.facts().await?;
        let episodes = self.episodes().await?;
        let held: std::collections::HashSet<Id> =
            episodes.iter().map(|episode| episode.id).collect();
        let facts = facts
            .into_iter()
            .filter(|fact| {
                fact.derived_from.is_empty() || fact.derived_from.iter().any(|id| held.contains(id))
            })
            .collect();
        let pending: Vec<Id> = self
            .unconsolidated()
            .await?
            .iter()
            .map(|episode| episode.id)
            .collect();
        Ok(Graph::of(facts, episodes, &pending, reading))
    }
}

// A build with no backend opens nothing, and waits for nothing.
#[cfg_attr(
    not(any(feature = "postgres", feature = "sqlite")),
    allow(clippy::unused_async)
)]
/// Opens the store `location` names: a `SQLite` file for `sqlite:` or a
/// path, a `SQLite` database in memory for `sqlite::memory:`, and Postgres for
/// `postgres://`. [`fusion_cortex_core::storage`] says how a location is read,
/// with the setting for a transaction-mode pooler.
///
/// ```
/// # #[tokio::main]
/// # async fn main() {
/// // A path, `sqlite:memory.db`, or `postgres://…` opens the same way.
/// let store = fusion_cortex_engram::store::open("sqlite::memory:").await.unwrap();
///
/// assert!(store.episodes().await.unwrap().is_empty());
/// # }
/// ```
///
/// # Errors
///
/// [`Error::Storage`] if `location` names no store, this build lacks the
/// feature for its backend, or the backend fails to open.
pub async fn open(location: &str) -> Result<Box<dyn Store>> {
    use fusion_cortex_core::storage::Location;
    match Location::parse(location)? {
        #[cfg(feature = "sqlite")]
        Location::Sqlite(path) => Ok(Box::new(Sqlite::open(path).await?)),
        #[cfg(feature = "sqlite")]
        Location::Memory => Ok(Box::new(Sqlite::in_memory().await?)),
        #[cfg(feature = "postgres")]
        Location::Postgres(postgres) => Ok(Box::new(Postgres::connect(&postgres).await?)),
        #[allow(unreachable_patterns)]
        Location::Postgres(_) => Err(Error::Storage(
            "this build has no Postgres store: turn on the postgres feature".into(),
        )),
        #[allow(unreachable_patterns)]
        _ => Err(Error::Storage(
            "this build has no SQLite store: turn on the sqlite feature".into(),
        )),
    }
}

/// Checks the embedding a fact carries, where it carries one.
fn checked(fact: &Fact) -> Result<()> {
    fact.embedding.as_ref().map_or(Ok(()), Embedding::check)
}

/// The head of the lineage `from` belongs to, walking `links`, or none for an
/// unknown id. Stops on a cycle.
#[cfg(any(feature = "postgres", feature = "sqlite"))]
fn head(links: &std::collections::HashMap<Id, Option<Id>>, from: Id) -> Option<Id> {
    let mut current = from;
    let mut seen = std::collections::HashSet::new();
    links.get(&current)?;
    while let Some(Some(next)) = links.get(&current) {
        if !seen.insert(current) || !links.contains_key(next) {
            break;
        }
        current = *next;
    }
    Some(current)
}

/// The current facts among `held`.
#[cfg(any(feature = "postgres", feature = "sqlite"))]
fn heads(held: &[crate::Link]) -> Vec<Id> {
    held.iter()
        .filter(|link| link.superseded_by.is_none())
        .map(|link| link.id)
        .collect()
}

#[cfg(feature = "postgres")]
mod postgres;
#[cfg(feature = "postgres")]
pub use postgres::{
    open_contests, Adopted, Change, Claim, Indexed, Page, Postgres, ReadTimes, Vectors, FACT_STATE,
};

#[cfg(feature = "sqlite")]
pub use sqlite::Sqlite;

#[cfg(feature = "sqlite")]
mod sqlite;

/// The behavior every store must have, run against each one.
#[cfg(test)]
pub(crate) mod conformance;

#[cfg(test)]
mod tests;

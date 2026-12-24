//! Where memory is kept: one trait, an in-memory reference, `SQLite`, and
//! Postgres.
//!
//! [`InMemory`] holds a [`Memory`], which is the reference, and every backend
//! passes the same conformance suite. [`open`] picks a backend by its
//! connection string.

use std::sync::Mutex;

use async_trait::async_trait;
use fusion_cortex_core::{embed::Embedding, Error, Id, Result};

use crate::{
    graph::{Graph, Reading},
    Episode, Fact, Memory, Scope, Trust,
};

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
    /// `new` contests `old` instead.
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
    Adopted, Change, Claim, Indexed, Page, Postgres, ReadTimes, Vectors, FACT_STATE,
};

#[cfg(feature = "sqlite")]
pub use sqlite::Sqlite;

#[cfg(feature = "sqlite")]
mod sqlite {
    use std::{collections::HashMap, path::Path, str::FromStr};

    use async_trait::async_trait;
    use chrono::{DateTime, SecondsFormat, Utc};
    use fusion_cortex_core::{Error, Id, Result};
    use sqlx::{
        sqlite::{SqliteConnectOptions, SqlitePoolOptions, SqliteRow},
        Row, SqlitePool,
    };

    use super::{Derived, Store};
    use crate::{
        graph::{Graph, Reading},
        Episode, Fact, Scope, Trust,
    };
    use fusion_cortex_core::embed::Embedding;

    /// An episode and a fact are rows, and each source of a fact is a row of
    /// its own, so a cascade finds a trace's facts in SQL; an episode that
    /// reinforced a fact is a row of another table, which a cascade only
    /// removes. An embedding is the little-endian bytes of its floats, or
    /// null, and the model that made it is a column beside it, which
    /// [`VECTORS`] adds. A vector with no model is read as no embedding,
    /// since nothing can say which vectors it may be compared with. `SQLite`
    /// needs no extension for vectors: `nearest` reads the facts embedded by
    /// the query's model and ranks them in Rust.
    ///
    /// **Postgres matches it column for column.** Ids and times are text here
    /// and `uuid` and `timestamptz` there. A scope is two columns, its kind
    /// and the name of its project or team, and [`SCOPES`] adds them. A list
    /// is bound as a JSON array read with `json_each`, which Postgres writes
    /// as `= ANY($1)`.
    ///
    /// **A write that reads first takes the write lock first**, with
    /// `BEGIN IMMEDIATE`, so a second session writing the same file waits for
    /// it and does not fail on a lock it could have waited for.
    pub(super) const SCHEMA: &str = "
        CREATE TABLE IF NOT EXISTS episodes (
            id TEXT PRIMARY KEY,
            trace TEXT NOT NULL,
            node TEXT,
            occurred_at TEXT NOT NULL,
            content TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS episodes_by_trace ON episodes (trace);
        CREATE TABLE IF NOT EXISTS facts (
            id TEXT PRIMARY KEY,
            content TEXT NOT NULL,
            confidence REAL NOT NULL,
            embedding BLOB,
            superseded_by TEXT,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sources (
            fact TEXT NOT NULL REFERENCES facts (id) ON DELETE CASCADE,
            position INTEGER NOT NULL,
            episode TEXT NOT NULL,
            PRIMARY KEY (fact, position)
        );
        CREATE INDEX IF NOT EXISTS sources_by_episode ON sources (episode);
        CREATE TABLE IF NOT EXISTS reinforcements (
            fact TEXT NOT NULL REFERENCES facts (id) ON DELETE CASCADE,
            episode TEXT NOT NULL,
            PRIMARY KEY (fact, episode)
        );
        CREATE INDEX IF NOT EXISTS reinforcements_by_episode ON reinforcements (episode);
        CREATE INDEX IF NOT EXISTS facts_by_successor ON facts (superseded_by);
    ";

    /// The indexes on columns the later steps add, so they run after them:
    /// the facts that contest one fact, the current facts of one embedding
    /// model, and the episodes no pass has read.
    const INDEXES: &str = "
        CREATE INDEX IF NOT EXISTS facts_by_contest ON facts (contests);
        CREATE INDEX IF NOT EXISTS current_facts_by_model ON facts (embedding_model)
            WHERE superseded_by IS NULL;
        CREATE INDEX IF NOT EXISTS pending_episodes ON episodes (id)
            WHERE consolidated_at IS NULL;
    ";

    /// The columns scopes and consolidation added on October 25, 2026, which a
    /// file from before gains when it is opened. Its episodes and facts are
    /// personal, the narrowest scope, and an episode a fact rests on is
    /// consolidated already, so none needs a value written.
    const SCOPES: &str = "
        ALTER TABLE episodes ADD COLUMN scope TEXT NOT NULL DEFAULT 'personal';
        ALTER TABLE episodes ADD COLUMN scope_name TEXT;
        ALTER TABLE episodes ADD COLUMN consolidated_at TEXT;
        ALTER TABLE facts ADD COLUMN scope TEXT NOT NULL DEFAULT 'personal';
        ALTER TABLE facts ADD COLUMN scope_name TEXT;
        ALTER TABLE facts ADD COLUMN node TEXT;
    ";

    /// The column vectors added on October 26, 2026: the model that made a
    /// fact's embedding.
    const VECTORS: &str = "ALTER TABLE facts ADD COLUMN embedding_model TEXT;";

    /// The columns trust added on December 9, 2026: an episode's trust and
    /// author, and a fact's trust and the fact it contests. An episode from
    /// before has no trust, which reads as untrusted until
    /// [`Store::set_trust`] assesses it, and [`Store::unassessed`] lists it.
    const TRUST: &str = "
        ALTER TABLE episodes ADD COLUMN trust TEXT;
        ALTER TABLE episodes ADD COLUMN author TEXT;
        ALTER TABLE facts ADD COLUMN trust TEXT;
        ALTER TABLE facts ADD COLUMN contests TEXT;
    ";

    /// Creates the tables, and adds what a file from an earlier release lacks,
    /// once, under the write lock, so two stores opening one old file add the
    /// columns once between them.
    ///
    /// **It runs on one connection, before the pool opens any other.** A
    /// connection opened before a column was added prepares `SELECT *` with
    /// the columns it last saw, `SQLite` prepares it again with the new ones
    /// when it runs, and `sqlx` reads past the list it kept, which panics.
    async fn migrate(
        connection: &mut sqlx::SqliteConnection,
    ) -> std::result::Result<(), sqlx::Error> {
        use sqlx::Connection as _;
        sqlx::raw_sql(SCHEMA).execute(&mut *connection).await?;
        let mut transaction = connection.begin_with("BEGIN IMMEDIATE").await?;
        for (table, column, sql) in [
            ("episodes", "scope", SCOPES),
            ("facts", "embedding_model", VECTORS),
            ("episodes", "trust", TRUST),
        ] {
            let held: i64 =
                sqlx::query_scalar("SELECT COUNT(*) FROM pragma_table_info(?) WHERE name = ?")
                    .bind(table)
                    .bind(column)
                    .fetch_one(&mut *transaction)
                    .await?;
            if held == 0 {
                sqlx::raw_sql(sql).execute(&mut *transaction).await?;
            }
        }
        sqlx::raw_sql(INDEXES).execute(&mut *transaction).await?;
        transaction.commit().await
    }

    /// Memory in a `SQLite` database.
    ///
    /// ```
    /// # use fusion_cortex_core::Id;
    /// # use fusion_cortex_engram::{store::{Sqlite, Store}, Episode, Fact};
    /// # #[tokio::main]
    /// # async fn main() {
    /// let store = Sqlite::in_memory().await.unwrap();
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
    #[derive(Clone, Debug)]
    pub struct Sqlite {
        pub(super) pool: SqlitePool,
    }

    fn storage(error: impl std::fmt::Display) -> Error {
        Error::Storage(error.to_string())
    }

    fn parse(id: &str) -> Result<Id> {
        uuid::Uuid::parse_str(id).map(Id).map_err(storage)
    }

    fn time(text: &str) -> Result<DateTime<Utc>> {
        DateTime::parse_from_rfc3339(text)
            .map(|time| time.with_timezone(&Utc))
            .map_err(storage)
    }

    /// A time as text that sorts and round-trips to the nanosecond.
    fn written(time: DateTime<Utc>) -> String {
        time.to_rfc3339_opts(SecondsFormat::Nanos, true)
    }

    fn bytes(values: &[f32]) -> Vec<u8> {
        values
            .iter()
            .flat_map(|value| value.to_le_bytes())
            .collect()
    }

    fn floats(bytes: &[u8]) -> Vec<f32> {
        bytes
            .as_chunks::<4>()
            .0
            .iter()
            .map(|&chunk| f32::from_le_bytes(chunk))
            .collect()
    }

    /// A list of ids as the JSON array `json_each` reads.
    fn listed<'a>(ids: impl IntoIterator<Item = &'a Id>) -> String {
        let ids: Vec<String> = ids.into_iter().map(ToString::to_string).collect();
        serde_json::to_string(&ids).unwrap_or_else(|_| "[]".to_owned())
    }

    /// The scope a row's `scope` and `scope_name` columns hold.
    fn scope(row: &SqliteRow) -> Result<Scope> {
        let kind: String = row.try_get("scope").map_err(storage)?;
        let name: Option<String> = row.try_get("scope_name").map_err(storage)?;
        Scope::parts(&kind, name.as_deref())
            .ok_or_else(|| Error::Storage(format!("{kind} {name:?} is not a scope")))
    }

    /// The trust a row's `trust` column holds, where it holds one.
    fn trust(row: &SqliteRow) -> Result<Option<Trust>> {
        let text: Option<String> = row.try_get("trust").map_err(storage)?;
        text.map(|text| {
            Trust::parse(&text).ok_or_else(|| Error::Storage(format!("{text} is not a trust")))
        })
        .transpose()
    }

    fn episode(row: &SqliteRow) -> Result<Episode> {
        let node: Option<String> = row.try_get("node").map_err(storage)?;
        Ok(Episode {
            content: row.try_get("content").map_err(storage)?,
            id: parse(&row.try_get::<String, _>("id").map_err(storage)?)?,
            node: node.as_deref().map(parse).transpose()?,
            occurred_at: time(&row.try_get::<String, _>("occurred_at").map_err(storage)?)?,
            scope: scope(row)?,
            trace_id: parse(&row.try_get::<String, _>("trace").map_err(storage)?)?,
            trust: trust(row)?.unwrap_or_default(),
            author: row.try_get("author").map_err(storage)?,
        })
    }

    impl Sqlite {
        /// Opens the database at `path`, creating it and its tables if they do
        /// not exist.
        ///
        /// # Errors
        ///
        /// [`Error::Storage`] if the file cannot be opened or written.
        pub async fn open(path: impl AsRef<Path>) -> Result<Self> {
            // Two stores creating one file at once contend for the lock that
            // turns write-ahead logging on, which SQLite's busy timeout does
            // not wait for, so the one that loses waits and tries again.
            let mut attempt = 0;
            loop {
                match Self::try_open(path.as_ref()).await {
                    Err(sqlx::Error::Database(database))
                        if database.code().as_deref() == Some("5") && attempt < 40 =>
                    {
                        attempt += 1;
                        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
                    }
                    Err(error) => return Err(storage(error)),
                    Ok(store) => return Ok(store),
                }
            }
        }

        async fn try_open(path: &Path) -> std::result::Result<Self, sqlx::Error> {
            let options = SqliteConnectOptions::new()
                .filename(path)
                .create_if_missing(true)
                .foreign_keys(true)
                .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
                // A forgotten episode's text is overwritten where it lay in
                // the file, so forgetting it does not leave it readable there.
                .pragma("secure_delete", "ON");
            let mut connection = sqlx::ConnectOptions::connect(&options).await?;
            migrate(&mut connection).await?;
            sqlx::Connection::close(connection).await?;
            let pool = SqlitePoolOptions::new().connect_with(options).await?;
            Ok(Self { pool })
        }

        /// A database that lives as long as the store, for tests.
        ///
        /// # Errors
        ///
        /// [`Error::Storage`] if `SQLite` cannot start.
        pub async fn in_memory() -> Result<Self> {
            let options = SqliteConnectOptions::from_str("sqlite::memory:")
                .map_err(storage)?
                .foreign_keys(true);
            // Each connection to `:memory:` is a database of its own, so the
            // pool holds one, and keeps it.
            let pool = SqlitePoolOptions::new()
                .max_connections(1)
                .idle_timeout(None)
                .max_lifetime(None)
                .connect_with(options)
                .await
                .map_err(storage)?;
            Self::ready(pool).await
        }

        async fn ready(pool: SqlitePool) -> Result<Self> {
            migrate(&mut *pool.acquire().await.map_err(storage)?)
                .await
                .map_err(storage)?;
            Ok(Self { pool })
        }

        /// The narrowest scope of the episodes in `sources` the store holds.
        async fn scope_of(
            executor: impl sqlx::SqliteExecutor<'_>,
            sources: &[Id],
        ) -> Result<Option<Scope>> {
            let rows = sqlx::query(
                "SELECT scope, scope_name FROM episodes WHERE id IN (SELECT value FROM json_each(?))",
            )
            .bind(listed(sources))
            .fetch_all(executor)
            .await
            .map_err(storage)?;
            let scopes = rows.iter().map(scope).collect::<Result<Vec<_>>>()?;
            Ok(Scope::narrowest(&scopes))
        }

        /// The highest trust of the episodes in `sources` the store holds.
        async fn trust_of(
            executor: impl sqlx::SqliteExecutor<'_>,
            sources: &[Id],
        ) -> Result<Option<Trust>> {
            let rows = sqlx::query(
                "SELECT trust FROM episodes WHERE id IN (SELECT value FROM json_each(?))",
            )
            .bind(listed(sources))
            .fetch_all(executor)
            .await
            .map_err(storage)?;
            let trusts = rows
                .iter()
                .map(|row| Ok(trust(row)?.unwrap_or_default()))
                .collect::<Result<Vec<_>>>()?;
            Ok(Trust::highest(trusts))
        }

        /// The trust of the fact `fact`, or `None` where the store holds none
        /// with the id.
        async fn fact_trust(
            executor: impl sqlx::SqliteExecutor<'_>,
            fact: Id,
        ) -> Result<Option<Trust>> {
            let row = sqlx::query("SELECT trust FROM facts WHERE id = ?")
                .bind(fact.to_string())
                .fetch_optional(executor)
                .await
                .map_err(storage)?;
            row.map(|row| Ok(trust(&row)?.unwrap_or_default()))
                .transpose()
        }

        /// Recomputes the trust of each fact in `facts` from the sources the
        /// store holds, leaving a fact with none as it was.
        async fn retrust(transaction: &mut sqlx::SqliteConnection, facts: &[String]) -> Result<()> {
            for fact in facts {
                let sources: Vec<String> =
                    sqlx::query_scalar("SELECT episode FROM sources WHERE fact = ?")
                        .bind(fact)
                        .fetch_all(&mut *transaction)
                        .await
                        .map_err(storage)?;
                let sources = sources
                    .iter()
                    .map(|id| parse(id))
                    .collect::<Result<Vec<_>>>()?;
                if let Some(trust) = Self::trust_of(&mut *transaction, &sources).await? {
                    sqlx::query("UPDATE facts SET trust = ? WHERE id = ?")
                        .bind(trust.as_str())
                        .bind(fact)
                        .execute(&mut *transaction)
                        .await
                        .map_err(storage)?;
                }
            }
            Ok(())
        }

        /// Makes current again each fact the lineages of `facts` replaced
        /// with a less trusted one, and marks the newer fact as contesting
        /// it, as [`crate::given_back`] reads them.
        async fn unsupersede(
            transaction: &mut sqlx::SqliteConnection,
            facts: &[String],
        ) -> Result<()> {
            let rows = sqlx::query(
                "WITH RECURSIVE
                 ahead (id, superseded_by) AS (
                     SELECT id, superseded_by FROM facts
                     WHERE id IN (SELECT value FROM json_each(?))
                     UNION
                     SELECT facts.id, facts.superseded_by
                     FROM facts JOIN ahead ON facts.id = ahead.superseded_by
                 ),
                 lineage (id) AS (
                     SELECT id FROM ahead
                     UNION
                     SELECT facts.id FROM facts JOIN lineage ON facts.superseded_by = lineage.id
                 )
                 SELECT id, superseded_by, trust FROM facts
                 WHERE id IN (SELECT id FROM lineage) ORDER BY rowid",
            )
            .bind(serde_json::to_string(facts).map_err(storage)?)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage)?;
            let held = rows
                .iter()
                .map(|row| {
                    let next: Option<String> = row.try_get("superseded_by").map_err(storage)?;
                    Ok(crate::Link {
                        id: parse(&row.try_get::<String, _>("id").map_err(storage)?)?,
                        superseded_by: next.as_deref().map(parse).transpose()?,
                        trust: trust(row)?.unwrap_or_default(),
                    })
                })
                .collect::<Result<Vec<_>>>()?;
            for back in crate::given_back(&super::heads(&held), &held) {
                sqlx::query(
                    "UPDATE facts SET superseded_by = NULL
                     WHERE id IN (SELECT value FROM json_each(?))",
                )
                .bind(listed(&back.older))
                .execute(&mut *transaction)
                .await
                .map_err(storage)?;
                sqlx::query("UPDATE facts SET contests = ? WHERE id = ?")
                    .bind(back.contests.to_string())
                    .bind(back.newer.to_string())
                    .execute(&mut *transaction)
                    .await
                    .map_err(storage)?;
            }
            Ok(())
        }

        /// Marks the episodes `ids` names as consolidated, where they are not
        /// already.
        async fn consolidate(executor: impl sqlx::SqliteExecutor<'_>, ids: &str) -> Result<()> {
            sqlx::query(
                "UPDATE episodes SET consolidated_at = ?
                 WHERE consolidated_at IS NULL AND id IN (SELECT value FROM json_each(?))",
            )
            .bind(written(crate::now()))
            .bind(ids)
            .execute(executor)
            .await
            .map_err(storage)?;
            Ok(())
        }

        /// Repoints every supersession link that leads to a fact in `doomed`
        /// past it, as [`crate::past`] does, and returns the facts moved.
        async fn repoint(
            transaction: &mut sqlx::SqliteConnection,
            doomed: &HashMap<Id, Option<Id>>,
        ) -> Result<Vec<String>> {
            let mut moved = Vec::new();
            let ids: Vec<String> = doomed.keys().map(ToString::to_string).collect();
            let set = serde_json::to_string(&ids).map_err(storage)?;
            let rows = sqlx::query(
                "SELECT id, superseded_by FROM facts
                 WHERE superseded_by IN (SELECT value FROM json_each(?))",
            )
            .bind(&set)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage)?;
            for (id, next) in &Self::links_from(rows)? {
                if doomed.contains_key(id) {
                    continue;
                }
                let after = crate::past(*next, doomed);
                if after != *next {
                    sqlx::query("UPDATE facts SET superseded_by = ? WHERE id = ?")
                        .bind(after.map(|id| id.to_string()))
                        .bind(id.to_string())
                        .execute(&mut *transaction)
                        .await
                        .map_err(storage)?;
                    moved.push(id.to_string());
                }
            }
            Ok(moved)
        }

        /// Forgets the episodes `episodes` names, every fact that rests on
        /// them alone, and their edges, and returns the ids removed, episodes
        /// first.
        async fn forget_all(&self, episodes: Vec<String>) -> Result<Vec<Id>> {
            let mut transaction = self
                .pool
                .begin_with("BEGIN IMMEDIATE")
                .await
                .map_err(storage)?;
            let set = serde_json::to_string(&episodes).map_err(storage)?;
            let doomed: Vec<String> = sqlx::query_scalar(
                "SELECT id FROM facts
                 WHERE id IN (SELECT fact FROM sources
                              WHERE episode IN (SELECT value FROM json_each(?)))
                   AND id NOT IN (SELECT fact FROM sources
                                  WHERE episode NOT IN (SELECT value FROM json_each(?)))
                 ORDER BY rowid",
            )
            .bind(&set)
            .bind(&set)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage)?;
            let lost: Vec<String> = sqlx::query_scalar(
                "SELECT DISTINCT fact FROM sources WHERE episode IN (SELECT value FROM json_each(?))",
            )
            .bind(&set)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage)?;
            let rows = sqlx::query(
                "SELECT id, superseded_by FROM facts WHERE id IN (SELECT value FROM json_each(?))",
            )
            .bind(serde_json::to_string(&doomed).map_err(storage)?)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage)?;
            let links = Self::links_from(rows)?;
            let doomed_links: HashMap<Id, Option<Id>> = doomed
                .iter()
                .map(|id| {
                    let id = parse(id)?;
                    Ok((id, links.get(&id).copied().flatten()))
                })
                .collect::<Result<_>>()?;
            let moved = Self::repoint(&mut transaction, &doomed_links).await?;
            for id in &doomed {
                sqlx::query("DELETE FROM facts WHERE id = ?")
                    .bind(id)
                    .execute(&mut *transaction)
                    .await
                    .map_err(storage)?;
                sqlx::query("UPDATE facts SET contests = NULL WHERE contests = ?")
                    .bind(id)
                    .execute(&mut *transaction)
                    .await
                    .map_err(storage)?;
            }
            // The edges from what stays to what went, and the reverse index
            // over them with the rows.
            sqlx::query("DELETE FROM sources WHERE episode IN (SELECT value FROM json_each(?))")
                .bind(&set)
                .execute(&mut *transaction)
                .await
                .map_err(storage)?;
            sqlx::query(
                "DELETE FROM reinforcements WHERE episode IN (SELECT value FROM json_each(?))",
            )
            .bind(&set)
            .execute(&mut *transaction)
            .await
            .map_err(storage)?;
            sqlx::query("DELETE FROM episodes WHERE id IN (SELECT value FROM json_each(?))")
                .bind(&set)
                .execute(&mut *transaction)
                .await
                .map_err(storage)?;
            let mut lost: Vec<String> =
                lost.into_iter().filter(|id| !doomed.contains(id)).collect();
            Self::retrust(&mut transaction, &lost).await?;
            lost.extend(moved);
            Self::unsupersede(&mut transaction, &lost).await?;
            transaction.commit().await.map_err(storage)?;
            // The write-ahead log holds each page as it was written, a
            // forgotten text's among them, until it is copied into the file
            // and emptied. One another reader holds is emptied by a later
            // write, so a failure here is no failure to forget.
            let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
                .execute(&self.pool)
                .await;
            episodes
                .iter()
                .chain(doomed.iter())
                .map(|id| parse(id))
                .collect()
        }

        /// The supersession links along the lineage from `from` on, by id:
        /// the fact itself and each fact after it, empty for an unknown id.
        /// `UNION` keeps each row once, so a cycle ends the walk.
        async fn chain(
            executor: impl sqlx::SqliteExecutor<'_>,
            from: Id,
        ) -> Result<HashMap<Id, Option<Id>>> {
            let rows = sqlx::query(
                "WITH RECURSIVE chain (id, superseded_by) AS (
                     SELECT id, superseded_by FROM facts WHERE id = ?
                     UNION
                     SELECT facts.id, facts.superseded_by
                     FROM facts JOIN chain ON facts.id = chain.superseded_by
                 )
                 SELECT id, superseded_by FROM chain",
            )
            .bind(from.to_string())
            .fetch_all(executor)
            .await
            .map_err(storage)?;
            Self::links_from(rows)
        }

        /// The supersession links `rows` hold, by id.
        fn links_from(rows: Vec<SqliteRow>) -> Result<HashMap<Id, Option<Id>>> {
            let mut links = HashMap::new();
            for row in rows {
                let id = parse(&row.try_get::<String, _>("id").map_err(storage)?)?;
                let next: Option<String> = row.try_get("superseded_by").map_err(storage)?;
                links.insert(id, next.as_deref().map(parse).transpose()?);
            }
            Ok(links)
        }

        /// The facts `sql` selects, read in one transaction so the facts and
        /// their sources agree.
        async fn facts_where(&self, sql: &'static str) -> Result<Vec<Fact>> {
            let mut transaction = self.pool.begin().await.map_err(storage)?;
            let rows = sqlx::query(sql)
                .fetch_all(&mut *transaction)
                .await
                .map_err(storage)?;
            let facts = Self::read(&mut transaction, rows).await?;
            transaction.commit().await.map_err(storage)?;
            Ok(facts)
        }

        /// The facts `rows` hold, each with its sources, read on
        /// `connection` with one query for every fact's sources and one for
        /// its reinforcements.
        async fn read(
            connection: &mut sqlx::SqliteConnection,
            rows: Vec<SqliteRow>,
        ) -> Result<Vec<Fact>> {
            let ids: Vec<String> = rows
                .iter()
                .map(|row| row.try_get("id").map_err(storage))
                .collect::<Result<_>>()?;
            let set = serde_json::to_string(&ids).map_err(storage)?;
            let mut sources: HashMap<String, Vec<Id>> = HashMap::new();
            for row in sqlx::query(
                "SELECT fact, episode FROM sources
                 WHERE fact IN (SELECT value FROM json_each(?))
                 ORDER BY fact, position",
            )
            .bind(&set)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage)?
            {
                let fact: String = row.try_get("fact").map_err(storage)?;
                let episode: String = row.try_get("episode").map_err(storage)?;
                sources.entry(fact).or_default().push(parse(&episode)?);
            }
            let mut reinforced: HashMap<String, Vec<Id>> = HashMap::new();
            for row in sqlx::query(
                "SELECT fact, episode FROM reinforcements
                 WHERE fact IN (SELECT value FROM json_each(?))
                 ORDER BY rowid",
            )
            .bind(&set)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage)?
            {
                let fact: String = row.try_get("fact").map_err(storage)?;
                let episode: String = row.try_get("episode").map_err(storage)?;
                reinforced.entry(fact).or_default().push(parse(&episode)?);
            }
            let mut facts = Vec::new();
            for row in rows {
                let id: String = row.try_get("id").map_err(storage)?;
                let embedding: Option<Vec<u8>> = row.try_get("embedding").map_err(storage)?;
                let model: Option<String> = row.try_get("embedding_model").map_err(storage)?;
                let superseded_by: Option<String> =
                    row.try_get("superseded_by").map_err(storage)?;
                let node: Option<String> = row.try_get("node").map_err(storage)?;
                let contests: Option<String> = row.try_get("contests").map_err(storage)?;
                #[expect(
                    clippy::cast_possible_truncation,
                    reason = "a confidence was an f32 when it was written"
                )]
                let confidence = row.try_get::<f64, _>("confidence").map_err(storage)? as f32;
                facts.push(Fact {
                    confidence,
                    content: row.try_get("content").map_err(storage)?,
                    contests: contests.as_deref().map(parse).transpose()?,
                    derived_from: sources.remove(&id).unwrap_or_default(),
                    embedding: embedding
                        .zip(model)
                        .map(|(values, model)| Embedding::new(model, floats(&values))),
                    id: parse(&id)?,
                    node: node.as_deref().map(parse).transpose()?,
                    reinforced_by: reinforced.remove(&id).unwrap_or_default(),
                    scope: scope(&row)?,
                    superseded_by: superseded_by.as_deref().map(parse).transpose()?,
                    trust: trust(&row)?.unwrap_or_default(),
                    updated_at: time(&row.try_get::<String, _>("updated_at").map_err(storage)?)?,
                });
            }
            Ok(facts)
        }
    }

    impl Sqlite {
        /// Whether the store holds every episode in `episodes`.
        async fn holds_all(
            connection: &mut sqlx::SqliteConnection,
            episodes: &[Id],
        ) -> Result<bool> {
            let missing: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM json_each(?)
                 WHERE value NOT IN (SELECT id FROM episodes)",
            )
            .bind(listed(episodes))
            .fetch_one(connection)
            .await
            .map_err(storage)?;
            Ok(missing == 0)
        }

        /// Adds `fact`, and where it is `derived`, only while every episode it
        /// is derived from is held.
        async fn put_fact(
            &self,
            fact: &Fact,
            supersedes: Option<Id>,
            read: Option<&[Id]>,
        ) -> Result<Derived> {
            super::checked(fact)?;
            let mut transaction = self
                .pool
                .begin_with("BEGIN IMMEDIATE")
                .await
                .map_err(storage)?;
            if let Some(read) = read {
                let read = [read, &fact.derived_from].concat();
                if !Self::holds_all(&mut transaction, &read).await? {
                    return Ok(Derived::Gone);
                }
            }
            let trust = Self::trust_of(&mut *transaction, &fact.derived_from)
                .await?
                .unwrap_or(fact.trust);
            let mut contests = fact.contests;
            if let Some(old) = supersedes {
                let links = Self::chain(&mut *transaction, old).await?;
                if let Some(head) = super::head(&links, old) {
                    let held = Self::fact_trust(&mut *transaction, head)
                        .await?
                        .unwrap_or_default();
                    if held > trust {
                        contests = Some(head);
                    } else {
                        sqlx::query("UPDATE facts SET superseded_by = ? WHERE id = ?")
                            .bind(fact.id.to_string())
                            .bind(head.to_string())
                            .execute(&mut *transaction)
                            .await
                            .map_err(storage)?;
                    }
                }
            }
            let scope = Self::scope_of(&mut *transaction, &fact.derived_from)
                .await?
                .unwrap_or_else(|| fact.scope.clone());
            sqlx::query(
                "INSERT INTO facts
                     (id, content, confidence, embedding, embedding_model, superseded_by,
                      updated_at, scope, scope_name, node, trust, contests)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(fact.id.to_string())
            .bind(&fact.content)
            .bind(f64::from(fact.confidence))
            .bind(
                fact.embedding
                    .as_ref()
                    .map(|embedding| bytes(&embedding.values)),
            )
            .bind(fact.embedding.as_ref().map(|embedding| &embedding.model))
            .bind(fact.superseded_by.map(|id| id.to_string()))
            .bind(written(fact.updated_at))
            .bind(scope.kind())
            .bind(scope.name())
            .bind(fact.node.map(|node| node.to_string()))
            .bind(trust.as_str())
            .bind(contests.map(|id| id.to_string()))
            .execute(&mut *transaction)
            .await
            .map_err(|error| match error {
                sqlx::Error::Database(database) if database.is_unique_violation() => {
                    Error::Storage(format!("fact {} is already held", fact.id))
                }
                other => storage(other),
            })?;
            for (position, episode) in fact.derived_from.iter().enumerate() {
                sqlx::query("INSERT INTO sources (fact, position, episode) VALUES (?, ?, ?)")
                    .bind(fact.id.to_string())
                    .bind(i64::try_from(position).map_err(storage)?)
                    .bind(episode.to_string())
                    .execute(&mut *transaction)
                    .await
                    .map_err(storage)?;
            }
            for episode in &fact.reinforced_by {
                sqlx::query("INSERT OR IGNORE INTO reinforcements (fact, episode) VALUES (?, ?)")
                    .bind(fact.id.to_string())
                    .bind(episode.to_string())
                    .execute(&mut *transaction)
                    .await
                    .map_err(storage)?;
            }
            transaction.commit().await.map_err(storage)?;
            Ok(Derived::Written)
        }

        /// Adds `episode` to the sources of `fact`'s lineage, and where it is
        /// `derived`, only while the episode is held.
        async fn put_source(
            &self,
            fact: Id,
            episode: Id,
            node: Option<Id>,
            read: Option<&[Id]>,
        ) -> Result<Derived> {
            let mut transaction = self
                .pool
                .begin_with("BEGIN IMMEDIATE")
                .await
                .map_err(storage)?;
            if let Some(read) = read {
                let read = [read, &[episode]].concat();
                if !Self::holds_all(&mut transaction, &read).await? {
                    return Ok(Derived::Gone);
                }
            }
            let links = Self::chain(&mut *transaction, fact).await?;
            let Some(head) = super::head(&links, fact) else {
                return Ok(Derived::Replaced);
            };
            if read.is_some() && head != fact {
                return Ok(Derived::Replaced);
            }
            let (head, episode) = (head.to_string(), episode.to_string());
            let sourced: i64 =
                sqlx::query_scalar("SELECT COUNT(*) FROM sources WHERE fact = ? AND episode = ?")
                    .bind(&head)
                    .bind(&episode)
                    .fetch_one(&mut *transaction)
                    .await
                    .map_err(storage)?;
            if sourced == 0 {
                sqlx::query(
                    "INSERT INTO sources (fact, position, episode)
                     SELECT ?, COALESCE(MAX(position) + 1, 0), ? FROM sources WHERE fact = ?",
                )
                .bind(&head)
                .bind(&episode)
                .bind(&head)
                .execute(&mut *transaction)
                .await
                .map_err(storage)?;
            }
            sqlx::query("DELETE FROM reinforcements WHERE fact = ? AND episode = ?")
                .bind(&head)
                .bind(&episode)
                .execute(&mut *transaction)
                .await
                .map_err(storage)?;
            let row = sqlx::query("SELECT scope, scope_name, trust FROM facts WHERE id = ?")
                .bind(&head)
                .fetch_one(&mut *transaction)
                .await
                .map_err(storage)?;
            let before = scope(&row)?;
            let added = Self::scope_of(&mut *transaction, &[parse(&episode)?]).await?;
            let narrowed = added
                .and_then(|added| Scope::narrowest([&before, &added]))
                .unwrap_or(before);
            let source = Self::trust_of(&mut *transaction, &[parse(&episode)?])
                .await?
                .unwrap_or_default();
            let raised = trust(&row)?.unwrap_or_default().max(source);
            sqlx::query(
                "UPDATE facts SET scope = ?, scope_name = ?, node = COALESCE(?, node), trust = ?,
                     updated_at = CASE WHEN ? THEN ? ELSE updated_at END
                 WHERE id = ?",
            )
            .bind(narrowed.kind())
            .bind(narrowed.name())
            .bind(node.map(|node| node.to_string()))
            .bind(raised.as_str())
            .bind(source > Trust::Untrusted)
            .bind(written(crate::now()))
            .bind(&head)
            .execute(&mut *transaction)
            .await
            .map_err(storage)?;
            transaction.commit().await.map_err(storage)?;
            Ok(Derived::Written)
        }
    }

    #[async_trait]
    impl Store for Sqlite {
        async fn record(&self, episode: &Episode) -> Result<()> {
            sqlx::query(
                "INSERT INTO episodes
                     (id, trace, node, occurred_at, content, scope, scope_name, trust, author)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(episode.id.to_string())
            .bind(episode.trace_id.to_string())
            .bind(episode.node.map(|node| node.to_string()))
            .bind(written(episode.occurred_at))
            .bind(&episode.content)
            .bind(episode.scope.kind())
            .bind(episode.scope.name())
            .bind(episode.trust.as_str())
            .bind(&episode.author)
            .execute(&self.pool)
            .await
            .map_err(|error| match error {
                sqlx::Error::Database(database) if database.is_unique_violation() => {
                    Error::Storage(format!("episode {} is already held", episode.id))
                }
                other => storage(other),
            })?;
            Ok(())
        }

        async fn assert_fact(&self, fact: &Fact, supersedes: Option<Id>) -> Result<()> {
            self.put_fact(fact, supersedes, None).await.map(drop)
        }

        async fn derive_fact(
            &self,
            fact: &Fact,
            supersedes: Option<Id>,
            read: &[Id],
        ) -> Result<Derived> {
            self.put_fact(fact, supersedes, Some(read)).await
        }

        async fn reinforce(&self, fact: Id, episode: Id) -> Result<bool> {
            let mut transaction = self
                .pool
                .begin_with("BEGIN IMMEDIATE")
                .await
                .map_err(storage)?;
            let links = Self::chain(&mut *transaction, fact).await?;
            let Some(head) = super::head(&links, fact) else {
                return Ok(false);
            };
            let sourced: i64 =
                sqlx::query_scalar("SELECT COUNT(*) FROM sources WHERE fact = ? AND episode = ?")
                    .bind(head.to_string())
                    .bind(episode.to_string())
                    .fetch_one(&mut *transaction)
                    .await
                    .map_err(storage)?;
            if sourced == 0 {
                sqlx::query("INSERT OR IGNORE INTO reinforcements (fact, episode) VALUES (?, ?)")
                    .bind(head.to_string())
                    .bind(episode.to_string())
                    .execute(&mut *transaction)
                    .await
                    .map_err(storage)?;
            }
            let trust = Self::trust_of(&mut *transaction, &[episode])
                .await?
                .unwrap_or_default();
            if trust > Trust::Untrusted {
                sqlx::query("UPDATE facts SET updated_at = ? WHERE id = ?")
                    .bind(written(crate::now()))
                    .bind(head.to_string())
                    .execute(&mut *transaction)
                    .await
                    .map_err(storage)?;
            }
            transaction.commit().await.map_err(storage)?;
            Ok(true)
        }

        async fn set_embedding(&self, fact: Id, embedding: &Embedding) -> Result<bool> {
            embedding.check()?;
            let set =
                sqlx::query("UPDATE facts SET embedding = ?, embedding_model = ? WHERE id = ?")
                    .bind(bytes(&embedding.values))
                    .bind(&embedding.model)
                    .bind(fact.to_string())
                    .execute(&self.pool)
                    .await
                    .map_err(storage)?;
            Ok(set.rows_affected() > 0)
        }

        async fn nearest(
            &self,
            query: &Embedding,
            scopes: &[Scope],
            most: usize,
        ) -> Result<Vec<(Fact, f32)>> {
            let held: Vec<[Option<&str>; 2]> = scopes
                .iter()
                .map(|scope| [Some(scope.kind()), scope.name()])
                .collect();
            let mut transaction = self.pool.begin().await.map_err(storage)?;
            let rows = sqlx::query(
                "SELECT * FROM facts
                 WHERE superseded_by IS NULL AND embedding_model = ? AND length(embedding) = ?
                   AND EXISTS (SELECT 1 FROM json_each(?) AS held
                               WHERE json_extract(held.value, '$[0]') = facts.scope
                                 AND json_extract(held.value, '$[1]') IS facts.scope_name)
                 ORDER BY rowid",
            )
            .bind(&query.model)
            .bind(i64::try_from(query.values.len() * 4).map_err(storage)?)
            .bind(serde_json::to_string(&held).map_err(storage)?)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage)?;
            let facts = Self::read(&mut transaction, rows).await?;
            transaction.commit().await.map_err(storage)?;
            Ok(crate::nearest(facts, query, scopes, most))
        }

        async fn current_facts(&self) -> Result<Vec<Fact>> {
            self.facts_where(
                "SELECT * FROM facts WHERE superseded_by IS NULL ORDER BY confidence DESC, rowid",
            )
            .await
        }

        async fn facts(&self) -> Result<Vec<Fact>> {
            self.facts_where("SELECT * FROM facts ORDER BY rowid").await
        }

        async fn fact(&self, id: Id) -> Result<Option<Fact>> {
            let mut transaction = self.pool.begin().await.map_err(storage)?;
            let rows = sqlx::query("SELECT * FROM facts WHERE id = ?")
                .bind(id.to_string())
                .fetch_all(&mut *transaction)
                .await
                .map_err(storage)?;
            let fact = Self::read(&mut transaction, rows).await?.pop();
            transaction.commit().await.map_err(storage)?;
            Ok(fact)
        }

        async fn supersede(&self, old: Id, new: Id) -> Result<bool> {
            let mut transaction = self
                .pool
                .begin_with("BEGIN IMMEDIATE")
                .await
                .map_err(storage)?;
            let (older, newer) = (
                Self::chain(&mut *transaction, old).await?,
                Self::chain(&mut *transaction, new).await?,
            );
            let (Some(head), Some(target)) = (super::head(&older, old), super::head(&newer, new))
            else {
                return Ok(false);
            };
            if head == target {
                return Ok(false);
            }
            let old = Self::fact_trust(&mut *transaction, head).await?;
            let new = Self::fact_trust(&mut *transaction, target).await?;
            if old > new {
                sqlx::query("UPDATE facts SET contests = ? WHERE id = ?")
                    .bind(head.to_string())
                    .bind(target.to_string())
                    .execute(&mut *transaction)
                    .await
                    .map_err(storage)?;
                transaction.commit().await.map_err(storage)?;
                return Ok(false);
            }
            sqlx::query("UPDATE facts SET superseded_by = ? WHERE id = ?")
                .bind(target.to_string())
                .bind(head.to_string())
                .execute(&mut *transaction)
                .await
                .map_err(storage)?;
            transaction.commit().await.map_err(storage)?;
            Ok(true)
        }

        /// Reads the facts, the episodes and the pending ones in one
        /// transaction, which reads one snapshot of the file.
        async fn graph(&self, reading: &Reading) -> Result<Graph> {
            let mut transaction = self.pool.begin().await.map_err(storage)?;
            let rows = sqlx::query("SELECT * FROM facts ORDER BY rowid")
                .fetch_all(&mut *transaction)
                .await
                .map_err(storage)?;
            let facts = Self::read(&mut transaction, rows).await?;
            let episodes = sqlx::query("SELECT * FROM episodes ORDER BY rowid")
                .fetch_all(&mut *transaction)
                .await
                .map_err(storage)?
                .iter()
                .map(episode)
                .collect::<Result<Vec<_>>>()?;
            let pending = sqlx::query_scalar::<_, String>(
                "SELECT id FROM episodes
                 WHERE consolidated_at IS NULL
                   AND id NOT IN (SELECT episode FROM sources)
                   AND id NOT IN (SELECT episode FROM reinforcements)",
            )
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage)?
            .iter()
            .map(|id| parse(id))
            .collect::<Result<Vec<_>>>()?;
            transaction.commit().await.map_err(storage)?;
            Ok(Graph::of(facts, episodes, &pending, reading))
        }

        async fn episodes(&self) -> Result<Vec<Episode>> {
            sqlx::query("SELECT * FROM episodes ORDER BY rowid")
                .fetch_all(&self.pool)
                .await
                .map_err(storage)?
                .iter()
                .map(episode)
                .collect()
        }

        async fn episode(&self, id: Id) -> Result<Option<Episode>> {
            sqlx::query("SELECT * FROM episodes WHERE id = ?")
                .bind(id.to_string())
                .fetch_optional(&self.pool)
                .await
                .map_err(storage)?
                .as_ref()
                .map(episode)
                .transpose()
        }

        async fn unconsolidated(&self) -> Result<Vec<Episode>> {
            sqlx::query(
                "SELECT * FROM episodes
                 WHERE consolidated_at IS NULL
                   AND id NOT IN (SELECT episode FROM sources)
                   AND id NOT IN (SELECT episode FROM reinforcements)
                 ORDER BY rowid",
            )
            .fetch_all(&self.pool)
            .await
            .map_err(storage)?
            .iter()
            .map(episode)
            .collect()
        }

        async fn forget(&self, trace: Id) -> Result<Vec<Id>> {
            let episodes: Vec<String> =
                sqlx::query_scalar("SELECT id FROM episodes WHERE trace = ? ORDER BY rowid")
                    .bind(trace.to_string())
                    .fetch_all(&self.pool)
                    .await
                    .map_err(storage)?;
            self.forget_all(episodes).await
        }

        async fn forget_episode(&self, episode: Id) -> Result<Vec<Id>> {
            let episodes: Vec<String> = sqlx::query_scalar("SELECT id FROM episodes WHERE id = ?")
                .bind(episode.to_string())
                .fetch_all(&self.pool)
                .await
                .map_err(storage)?;
            self.forget_all(episodes).await
        }

        async fn add_source(&self, fact: Id, episode: Id, node: Option<Id>) -> Result<bool> {
            self.put_source(fact, episode, node, None)
                .await
                .map(|written| written == Derived::Written)
        }

        async fn derive_source(
            &self,
            fact: Id,
            episode: Id,
            node: Option<Id>,
            read: &[Id],
        ) -> Result<Derived> {
            self.put_source(fact, episode, node, Some(read)).await
        }

        async fn mark_consolidated(&self, episodes: &[Id]) -> Result<()> {
            Self::consolidate(&self.pool, &listed(episodes)).await
        }

        async fn delete_fact(&self, fact: Id) -> Result<bool> {
            let mut transaction = self
                .pool
                .begin_with("BEGIN IMMEDIATE")
                .await
                .map_err(storage)?;
            let Some(row) = sqlx::query("SELECT superseded_by FROM facts WHERE id = ?")
                .bind(fact.to_string())
                .fetch_optional(&mut *transaction)
                .await
                .map_err(storage)?
            else {
                return Ok(false);
            };
            let next: Option<String> = row.try_get("superseded_by").map_err(storage)?;
            let next = &next.as_deref().map(parse).transpose()?;
            let sources: Vec<String> =
                sqlx::query_scalar("SELECT episode FROM sources WHERE fact = ?")
                    .bind(fact.to_string())
                    .fetch_all(&mut *transaction)
                    .await
                    .map_err(storage)?;
            let moved = Self::repoint(&mut transaction, &HashMap::from([(fact, *next)])).await?;
            sqlx::query("DELETE FROM facts WHERE id = ?")
                .bind(fact.to_string())
                .execute(&mut *transaction)
                .await
                .map_err(storage)?;
            sqlx::query("UPDATE facts SET contests = NULL WHERE contests = ?")
                .bind(fact.to_string())
                .execute(&mut *transaction)
                .await
                .map_err(storage)?;
            Self::unsupersede(&mut transaction, &moved).await?;
            Self::consolidate(
                &mut *transaction,
                &serde_json::to_string(&sources).map_err(storage)?,
            )
            .await?;
            transaction.commit().await.map_err(storage)?;
            Ok(true)
        }

        async fn set_trust(&self, episode: Id, trust: Trust) -> Result<bool> {
            let mut transaction = self
                .pool
                .begin_with("BEGIN IMMEDIATE")
                .await
                .map_err(storage)?;
            let Some(row) = sqlx::query("SELECT trust FROM episodes WHERE id = ?")
                .bind(episode.to_string())
                .fetch_optional(&mut *transaction)
                .await
                .map_err(storage)?
            else {
                return Ok(false);
            };
            let raised = trust > self::trust(&row)?.unwrap_or_default();
            sqlx::query("UPDATE episodes SET trust = ? WHERE id = ?")
                .bind(trust.as_str())
                .bind(episode.to_string())
                .execute(&mut *transaction)
                .await
                .map_err(storage)?;
            let facts: Vec<String> =
                sqlx::query_scalar("SELECT DISTINCT fact FROM sources WHERE episode = ?")
                    .bind(episode.to_string())
                    .fetch_all(&mut *transaction)
                    .await
                    .map_err(storage)?;
            Self::retrust(&mut transaction, &facts).await?;
            if !raised {
                Self::unsupersede(&mut transaction, &facts).await?;
            }
            transaction.commit().await.map_err(storage)?;
            Ok(true)
        }

        async fn unassessed(&self) -> Result<Vec<Episode>> {
            sqlx::query("SELECT * FROM episodes WHERE trust IS NULL ORDER BY rowid")
                .fetch_all(&self.pool)
                .await
                .map_err(storage)?
                .iter()
                .map(episode)
                .collect()
        }
    }
}

/// The behavior every store must have, run against each one.
#[cfg(test)]
pub(crate) mod conformance {
    use std::collections::HashSet;

    use fusion_cortex_core::{embed::Embedding, Id};

    use super::{Derived, Store};
    use crate::{
        graph::{Edge, Graph, Kind, Node, Reading, Role},
        Episode, Fact, Scope, Trust,
    };

    pub(crate) async fn run(store: &dyn Store) {
        an_episode_keeps_its_trust_and_author(store).await;
        a_fact_takes_the_highest_trust_of_its_sources(store).await;
        a_derived_fact_needs_every_episode_it_was_read_from(store).await;
        a_less_trusted_fact_contests_a_more_trusted_one(store).await;
        an_untrusted_source_leaves_a_facts_age(store).await;
        forgetting_a_source_recomputes_a_facts_trust(store).await;
        setting_an_episodes_trust_recomputes_its_facts(store).await;
        a_fact_that_falls_below_what_it_superseded_gives_it_back(store).await;
        a_sound_fact_comes_back_from_behind_every_fact_that_fell(store).await;
        a_fact_that_comes_back_gives_back_what_it_fell_below(store).await;
        an_episode_waits_for_consolidation_until_a_fact_derives_from_it(store).await;
        an_episode_is_recorded_once(store).await;
        superseding_mid_chain_leaves_one_current_fact(store).await;
        a_long_lineage_keeps_one_head_and_forgetting_its_middle_repoints_past_it(store).await;
        reinforcing_adds_a_source_to_the_lineage_head(store).await;
        current_facts_are_most_confident_first(store).await;
        known_facts_are_one_scope_s_at_a_trust_and_no_more(store).await;
        forgetting_a_trace_removes_its_episodes_and_the_facts_they_taught(store).await;
        a_fact_round_trips_with_its_embedding(store).await;
        a_fact_is_asserted_once(store).await;
        a_lineage_can_be_superseded_by_a_held_fact(store).await;
        forgetting_a_trace_that_only_reinforced_a_fact_keeps_the_fact(store).await;
        a_fact_another_episode_supports_outlives_forgetting_one(store).await;
        a_fact_takes_the_narrowest_scope_of_its_sources(store).await;
        adding_a_source_narrows_the_scope_and_moves_the_node(store).await;
        an_episode_a_pass_read_is_no_longer_pending(store).await;
        deleting_a_fact_restores_what_it_superseded(store).await;
        a_paraphrase_finds_its_fact_over_one_that_shares_its_words(store).await;
        nearest_reads_only_current_facts_in_the_callers_scopes(store).await;
        another_models_vectors_are_never_compared(store).await;
        a_new_embedding_replaces_another_models(store).await;
        a_vector_that_cannot_be_compared_is_refused(store).await;
        a_fact_and_an_episode_read_by_their_id(store).await;
        a_graph_holds_only_what_its_reader_may_read(store).await;
        a_forgotten_fact_leaves_the_graph_with_its_edges(store).await;
        a_replaced_contester_contests_nothing(store).await;
    }

    /// The vectors a scripted model gives the facts and questions below. The
    /// question about release notes shares no word with the fact that answers
    /// it, and shares four with the distractor.
    fn scripted() -> fusion_cortex_core::embed::Scripted {
        fusion_cortex_core::embed::Scripted::new("scripted/1", 4)
            .with("Dana owns the release notes", vec![0.9, 0.1, 0.0, 0.1])
            .with(
                "each version changed what the docs site looks like",
                vec![0.1, 0.9, 0.3, 0.0],
            )
            .with("the suite runs nightly", vec![0.0, 0.2, 0.9, 0.1])
            .with("scoped: organization", vec![0.2, 0.2, 0.2, 0.9])
            .with("scoped: site", vec![0.3, 0.1, 0.2, 0.8])
            .with("scoped: web", vec![0.1, 0.3, 0.1, 0.9])
            .with(
                "who writes up what changed in each version?",
                vec![0.8, 0.3, 0.1, 0.0],
            )
    }

    async fn embedded(text: &str) -> Embedding {
        use fusion_cortex_core::embed::{Embedder, Purpose};
        scripted().embed_one(text, Purpose::Document).await.unwrap()
    }

    async fn assert_embedded(store: &dyn Store, fact: &mut Fact) {
        fact.embedding = Some(embedded(&fact.content).await);
        store.assert_fact(fact, None).await.unwrap();
    }

    async fn a_paraphrase_finds_its_fact_over_one_that_shares_its_words(store: &dyn Store) {
        use fusion_cortex_core::embed::{Embedder, Purpose};
        let trace = Id::new();
        let seen = record(store, "paraphrase", trace).await;
        let mut owner = Fact::new("Dana owns the release notes", vec![seen.id], 0.8);
        let mut distractor = Fact::new(
            "each version changed what the docs site looks like",
            vec![seen.id],
            0.8,
        );
        let mut nightly = Fact::new("the suite runs nightly", vec![seen.id], 0.8);
        for fact in [&mut owner, &mut distractor, &mut nightly] {
            assert_embedded(store, fact).await;
        }
        let question = scripted()
            .embed_one(
                "who writes up what changed in each version?",
                Purpose::Query,
            )
            .await
            .unwrap();

        let near = store
            .nearest(&question, &[Scope::Personal], 2)
            .await
            .unwrap();

        let found: Vec<Id> = near.iter().map(|(fact, _)| fact.id).collect();
        assert_eq!(found, [owner.id, distractor.id], "{near:?}");
        let expected = question.cosine(owner.embedding.as_ref().unwrap()).unwrap();
        assert!((near[0].1 - expected).abs() < 1e-4, "{near:?}");
        assert!(near[0].1 > near[1].1);
        assert_eq!(
            near[0].0,
            held(store, owner.id).await.unwrap(),
            "the whole fact"
        );
        store.forget(trace).await.unwrap();
    }

    async fn nearest_reads_only_current_facts_in_the_callers_scopes(store: &dyn Store) {
        let trace = Id::new();
        let core = Scope::Team("core".into());
        let personal = record(store, "scoped: mine", trace).await;
        let team = record_within(store, "scoped: core", trace, core.clone()).await;
        let mut old = Fact::new("Dana owns the release notes", vec![personal.id], 0.8);
        assert_embedded(store, &mut old).await;
        let mut new = Fact::new("the suite runs nightly", vec![personal.id], 0.8);
        new.embedding = Some(embedded("the suite runs nightly").await);
        store.assert_fact(&new, Some(old.id)).await.unwrap();
        let mut theirs = Fact::new(
            "each version changed what the docs site looks like",
            vec![team.id],
            0.8,
        );
        assert_embedded(store, &mut theirs).await;
        let question = embedded("Dana owns the release notes").await;

        let mine: Vec<Id> = store
            .nearest(&question, &[Scope::Personal], 10)
            .await
            .unwrap()
            .into_iter()
            .map(|(fact, _)| fact.id)
            .collect();
        assert_eq!(mine, [new.id], "neither a superseded fact nor a team's");
        let both = store
            .nearest(&question, &[Scope::Personal, core.clone()], 10)
            .await
            .unwrap();
        assert_eq!(both.len(), 2);
        // Every kind of scope, and a team of the same kind but another name.
        let web = Scope::Team("web".into());
        let site = Scope::Project("site".into());
        let mut kept = Vec::new();
        for (content, scope) in [
            ("scoped: organization", Scope::Organization),
            ("scoped: site", site.clone()),
            ("scoped: web", web.clone()),
        ] {
            let seen = record_within(store, content, trace, scope).await;
            let mut fact = Fact::new(content, vec![seen.id], 0.8);
            assert_embedded(store, &mut fact).await;
            kept.push(fact.id);
        }
        let mut read: Vec<Id> = store
            .nearest(&question, &[core.clone(), Scope::Organization, site], 10)
            .await
            .unwrap()
            .into_iter()
            .map(|(fact, _)| fact.id)
            .collect();
        read.sort();
        let mut expected = vec![theirs.id, kept[0], kept[1]];
        expected.sort();
        assert_eq!(read, expected, "every scope asked for, and no other team");
        assert!(store.nearest(&question, &[], 10).await.unwrap().is_empty());
        assert!(store
            .nearest(&question, &[Scope::Personal], 0)
            .await
            .unwrap()
            .is_empty());
        store.forget(trace).await.unwrap();
    }

    async fn another_models_vectors_are_never_compared(store: &dyn Store) {
        let trace = Id::new();
        let seen = record(store, "models", trace).await;
        let values = vec![0.9, 0.1, 0.0, 0.1];
        let mut ours = Fact::new("models: ours", vec![seen.id], 0.8);
        ours.embedding = Some(Embedding::new("scripted/1", values.clone()));
        let mut theirs = Fact::new("models: theirs", vec![seen.id], 0.8);
        theirs.embedding = Some(Embedding::new("scripted/2", values.clone()));
        let mut longer = Fact::new("models: longer", vec![seen.id], 0.8);
        longer.embedding = Some(Embedding::new("scripted/1", vec![0.9, 0.1, 0.0, 0.1, 0.0]));
        let plain = Fact::new("models: none", vec![seen.id], 0.8);
        for fact in [&ours, &theirs, &longer, &plain] {
            store.assert_fact(fact, None).await.unwrap();
        }

        let near = store
            .nearest(
                &Embedding::new("scripted/1", values),
                &[Scope::Personal],
                10,
            )
            .await
            .unwrap();

        let found: Vec<&str> = near
            .iter()
            .map(|(fact, _)| fact.content.as_str())
            .filter(|content| content.starts_with("models"))
            .collect();
        assert_eq!(found, ["models: ours"], "{near:?}");
        let read = held(store, theirs.id).await.unwrap();
        assert_eq!(
            read.embedding.unwrap().model,
            "scripted/2",
            "the model is kept"
        );
        store.forget(trace).await.unwrap();
    }

    async fn a_new_embedding_replaces_another_models(store: &dyn Store) {
        let trace = Id::new();
        let seen = record(store, "replaced", trace).await;
        let mut fact = Fact::new("Dana owns the release notes", vec![seen.id], 0.8);
        fact.embedding = Some(Embedding::new("retired/1", vec![1.0, 0.0]));
        store.assert_fact(&fact, None).await.unwrap();
        let fresh = embedded("Dana owns the release notes").await;
        let (id, length, every) = (fact.id, Some(fresh.values.len()), usize::MAX);
        let lacking = |model: &'static str, dimensions, most| async move {
            let facts = store.unembedded(model, dimensions, most).await.unwrap();
            facts.iter().any(|one| one.id == id)
        };

        assert!(
            lacking("scripted/1", length, every).await,
            "another model's"
        );
        assert!(lacking("retired/1", Some(3), every).await, "another length");
        assert!(!lacking("retired/1", Some(2), every).await);
        assert!(!lacking("retired/1", None, every).await);
        assert!(!lacking("scripted/1", length, 0).await);
        assert!(store.set_embedding(fact.id, &fresh).await.unwrap());
        assert!(!lacking("scripted/1", length, every).await);
        assert!(!store.set_embedding(Id::new(), &fresh).await.unwrap());

        assert_eq!(
            held(store, fact.id).await.unwrap().embedding,
            Some(fresh.clone())
        );
        let retired = Embedding::new("retired/1", vec![1.0, 0.0]);
        assert!(store
            .nearest(&retired, &[Scope::Personal], 10)
            .await
            .unwrap()
            .is_empty());
        assert_eq!(
            store.nearest(&fresh, &[Scope::Personal], 10).await.unwrap()[0]
                .0
                .id,
            fact.id
        );
        store.forget(trace).await.unwrap();
    }

    async fn a_vector_that_cannot_be_compared_is_refused(store: &dyn Store) {
        let trace = Id::new();
        let seen = record(store, "refused", trace).await;
        let held_fact = Fact::new("refused: held", vec![seen.id], 0.8);
        store.assert_fact(&held_fact, None).await.unwrap();
        for values in [
            vec![],
            vec![0.0, 0.0],
            vec![f32::NAN, 1.0],
            vec![f32::INFINITY],
        ] {
            let bad = Embedding::new("scripted/1", values);
            let mut fact = Fact::new("refused: bad", vec![seen.id], 0.8);
            fact.embedding = Some(bad.clone());

            assert!(store.assert_fact(&fact, None).await.is_err(), "{bad:?}");
            assert!(store.set_embedding(held_fact.id, &bad).await.is_err());
        }
        assert!(held(store, held_fact.id).await.unwrap().embedding.is_none());
        store.forget(trace).await.unwrap();
    }

    async fn a_fact_another_episode_supports_outlives_forgetting_one(store: &dyn Store) {
        let trace = Id::new();
        let monday = record(store, "outlives: bun", trace).await;
        let tuesday = record(store, "outlives: bun again", trace).await;
        let fact = Fact::new("outlives: tests run with bun", vec![monday.id], 0.8);
        store.assert_fact(&fact, None).await.unwrap();
        assert!(store.add_source(fact.id, tuesday.id, None).await.unwrap());
        assert!(
            store.add_source(fact.id, tuesday.id, None).await.unwrap(),
            "a source added twice is held once"
        );
        assert!(!store.add_source(Id::new(), tuesday.id, None).await.unwrap());

        assert_eq!(store.forget_episode(monday.id).await.unwrap(), [monday.id]);
        let kept = held(store, fact.id).await.unwrap();
        assert_eq!(
            kept.derived_from,
            [tuesday.id],
            "the edge goes with the episode"
        );

        assert_eq!(
            store.forget_episode(Id::new()).await.unwrap(),
            Vec::<Id>::new()
        );
        assert_eq!(
            store.forget_episode(tuesday.id).await.unwrap(),
            [tuesday.id, fact.id],
            "the last source takes the fact with it"
        );
        assert!(held(store, fact.id).await.is_none());
        store.forget(trace).await.unwrap();
    }

    async fn a_fact_takes_the_narrowest_scope_of_its_sources(store: &dyn Store) {
        let trace = Id::new();
        let core = Scope::Team("core".into());
        let team = record_within(store, "narrowest: team", trace, core.clone()).await;
        let everyone = record_within(store, "narrowest: all", trace, Scope::Organization).await;
        let web = record_within(store, "narrowest: web", trace, Scope::Team("web".into())).await;
        assert_eq!(
            store
                .episodes()
                .await
                .unwrap()
                .into_iter()
                .find(|episode| episode.id == team.id)
                .unwrap()
                .scope,
            core,
            "an episode keeps the scope it was recorded with"
        );

        let shared = Fact::new("narrowest: shared", vec![team.id, everyone.id], 0.5)
            .within(Scope::Organization);
        let mixed = Fact::new("narrowest: mixed", vec![team.id, web.id], 0.5);
        let unsourced =
            Fact::new("narrowest: given", vec![Id::new()], 0.5).within(Scope::Organization);
        for fact in [&shared, &mixed, &unsourced] {
            store.assert_fact(fact, None).await.unwrap();
        }

        assert_eq!(held(store, shared.id).await.unwrap().scope, core);
        assert_eq!(
            held(store, mixed.id).await.unwrap().scope,
            Scope::Personal,
            "two teams make a fact personal"
        );
        assert_eq!(
            held(store, unsourced.id).await.unwrap().scope,
            Scope::Organization,
            "a fact with no held source keeps its own"
        );
        store.forget(trace).await.unwrap();
        store.delete_fact(unsourced.id).await.unwrap();
    }

    /// An episode recorded in `scope` at `trust`, by `author`.
    async fn said(
        store: &dyn Store,
        content: &str,
        trace: Id,
        scope: &Scope,
        trust: Trust,
    ) -> Episode {
        let episode = Episode::new(content, trace)
            .within(scope.clone())
            .trusted(trust)
            .by("person:dana");
        store.record(&episode).await.unwrap();
        episode
    }

    fn edge(from: Id, to: Id, kind: Kind) -> Edge {
        Edge { from, to, kind }
    }

    fn ids<'a>(nodes: impl IntoIterator<Item = &'a Node>) -> HashSet<Id> {
        nodes.into_iter().map(|node| node.id).collect()
    }

    /// A project and a team no other case writes to, so a graph of them
    /// holds this case's memory alone.
    fn own_scopes() -> (Scope, Scope) {
        let tag = Id::new().0.simple().to_string();
        (
            Scope::Project(format!("graph-web-{tag}")),
            Scope::Team(format!("graph-core-{tag}")),
        )
    }

    /// What the graph cases below read: a lineage of three facts in `web`,
    /// the newest reinforced and contested by an untrusted fact, an episode
    /// no fact rests on, and a fact in `core`.
    struct Seeded {
        first: Id,
        said_again: Id,
        page: Id,
        echo: Id,
        waiting: Id,
        team: Id,
        oldest: Id,
        current: Id,
        poison: Id,
        reviews: Id,
    }

    async fn seed(store: &dyn Store, web: &Scope, core: &Scope, trace: Id) -> Seeded {
        let first = said(
            store,
            "graph: deploys on mondays",
            trace,
            web,
            Trust::Person,
        )
        .await;
        let said_again = said(
            store,
            "graph: deploys on tuesdays",
            trace,
            web,
            Trust::Person,
        )
        .await;
        let page = said(
            store,
            "graph: deploys on fridays",
            trace,
            web,
            Trust::Untrusted,
        )
        .await;
        let echo = said(
            store,
            "graph: tuesdays, as before",
            trace,
            web,
            Trust::Person,
        )
        .await;
        let waiting = said(
            store,
            "graph: nothing distilled yet",
            trace,
            web,
            Trust::Tool,
        )
        .await;
        let team = said(
            store,
            "graph: the core team reviews",
            trace,
            core,
            Trust::Workspace,
        )
        .await;

        let oldest = Fact::new("graph: deploys on mondays", vec![first.id], 0.9);
        store.assert_fact(&oldest, None).await.unwrap();
        let current = Fact::new("graph: deploys on tuesdays", vec![said_again.id], 0.9);
        store.assert_fact(&current, Some(oldest.id)).await.unwrap();
        store.reinforce(current.id, echo.id).await.unwrap();
        let poison = Fact::new("graph: deploys on fridays", vec![page.id], 1.0);
        store.assert_fact(&poison, Some(current.id)).await.unwrap();
        let reviews = Fact::new("graph: the core team reviews", vec![team.id], 0.8);
        store.assert_fact(&reviews, None).await.unwrap();
        store
            .mark_consolidated(&[first.id, said_again.id, page.id, echo.id, team.id])
            .await
            .unwrap();

        Seeded {
            first: first.id,
            said_again: said_again.id,
            page: page.id,
            echo: echo.id,
            waiting: waiting.id,
            team: team.id,
            oldest: oldest.id,
            current: current.id,
            poison: poison.id,
            reviews: reviews.id,
        }
    }

    async fn a_web_graph_holds_its_lineage_and_edges(
        store: &dyn Store,
        web: &Scope,
        seeded: &Seeded,
    ) {
        let graph = store.graph(&Reading::new([web.clone()])).await.unwrap();
        assert_eq!(
            ids(&graph.facts),
            HashSet::from([seeded.current, seeded.poison])
        );
        assert_eq!(ids(&graph.superseded), HashSet::from([seeded.oldest]));
        let episodes: HashSet<Id> = graph.episodes.iter().map(|moment| moment.id).collect();
        assert_eq!(
            episodes,
            HashSet::from([
                seeded.first,
                seeded.said_again,
                seeded.page,
                seeded.echo,
                seeded.waiting
            ]),
            "another scope's episode is left out"
        );
        let mut edges = vec![
            edge(seeded.current, seeded.said_again, Kind::Derived),
            edge(seeded.current, seeded.echo, Kind::Reinforced),
            edge(seeded.current, seeded.oldest, Kind::Supersedes),
            edge(seeded.oldest, seeded.first, Kind::Derived),
            edge(seeded.poison, seeded.page, Kind::Derived),
            edge(seeded.poison, seeded.current, Kind::Contests),
        ];
        edges.sort();
        assert_eq!(graph.edges, edges);

        let node = |id: Id| {
            graph
                .facts
                .iter()
                .chain(&graph.superseded)
                .find(|node| node.id == id)
                .unwrap()
        };
        assert!(node(seeded.current).contested);
        assert_eq!(node(seeded.current).trust, Trust::Person);
        assert_eq!(node(seeded.poison).trust, Trust::Untrusted);
        assert_eq!(node(seeded.poison).contests, Some(seeded.current));
        assert!(
            !node(seeded.poison).held,
            "a project places an untrusted fact, labeled"
        );
        assert_eq!(node(seeded.oldest).superseded_by, Some(seeded.current));
        assert_eq!(
            node(seeded.current)
                .sources
                .iter()
                .map(|source| (source.episode, source.role))
                .collect::<Vec<_>>(),
            [
                (seeded.said_again, Role::Derived),
                (seeded.echo, Role::Reinforced)
            ]
        );
        assert_eq!(
            node(seeded.current).sources[0].author.as_deref(),
            Some("person:dana")
        );
        let moment = |id: Id| {
            graph
                .episodes
                .iter()
                .find(|moment| moment.id == id)
                .unwrap()
        };
        assert!(moment(seeded.waiting).pending);
        assert!(!moment(seeded.first).pending);
        assert_eq!(moment(seeded.page).trust, Trust::Untrusted);
        assert_eq!(moment(seeded.page).summary, "graph: deploys on fridays");

        let why = graph.why();
        assert_eq!(
            ids(&why[&seeded.current].supersedes),
            HashSet::from([seeded.oldest])
        );
        assert_eq!(why[&seeded.current].contested_by, [seeded.poison]);
        assert_eq!(
            why[&seeded.current].sources[1].summary,
            "graph: tuesdays, as before"
        );
        assert!(
            !why.contains_key(&seeded.oldest),
            "a replaced fact is in its successor's lineage"
        );
    }

    async fn a_graph_holds_only_what_its_reader_may_read(store: &dyn Store) {
        let (web, core) = own_scopes();
        let trace = Id::new();
        let seeded = seed(store, &web, &core, trace).await;
        a_web_graph_holds_its_lineage_and_edges(store, &web, &seeded).await;

        let quarantined = store
            .graph(&Reading::new([web.clone()]).quarantine())
            .await
            .unwrap();
        let held: Vec<Id> = quarantined
            .facts
            .iter()
            .filter(|node| node.held)
            .map(|node| node.id)
            .collect();
        assert_eq!(
            held,
            [seeded.poison],
            "quarantine holds every untrusted fact"
        );

        let team_only = store.graph(&Reading::new([core.clone()])).await.unwrap();
        assert_eq!(ids(&team_only.facts), HashSet::from([seeded.reviews]));
        assert!(team_only.superseded.is_empty());
        assert_eq!(team_only.episodes.len(), 1);
        assert_eq!(
            team_only.edges,
            [edge(seeded.reviews, seeded.team, Kind::Derived)]
        );

        let neither = store
            .graph(&Reading::new([Scope::Team("graph-nobody".into())]))
            .await
            .unwrap();
        assert_eq!(neither, Graph::default());

        store.forget(trace).await.unwrap();
        assert_eq!(
            store.graph(&Reading::new([web, core])).await.unwrap(),
            Graph::default()
        );
    }

    async fn a_replaced_contester_contests_nothing(store: &dyn Store) {
        let (web, _) = own_scopes();
        let trace = Id::new();
        let file = said(
            store,
            "contester: reviews by noon",
            trace,
            &web,
            Trust::Workspace,
        )
        .await;
        let page = said(
            store,
            "contester: reviews by five",
            trace,
            &web,
            Trust::Untrusted,
        )
        .await;
        let later = said(
            store,
            "contester: reviews by six",
            trace,
            &web,
            Trust::Untrusted,
        )
        .await;
        let trusted = Fact::new("contester: reviews by noon", vec![file.id], 0.9);
        store.assert_fact(&trusted, None).await.unwrap();
        let contester = Fact::new("contester: reviews by five", vec![page.id], 0.9);
        store
            .assert_fact(&contester, Some(trusted.id))
            .await
            .unwrap();
        let newer = Fact::new("contester: reviews by six", vec![later.id], 0.9);
        store.assert_fact(&newer, Some(contester.id)).await.unwrap();

        let graph = store.graph(&Reading::new([web])).await.unwrap();
        let current = store.fact(newer.id).await.unwrap().unwrap();
        let replaced = graph
            .superseded
            .iter()
            .find(|node| node.id == contester.id)
            .unwrap();
        assert_eq!(replaced.contests, None, "a replaced fact contests nothing");
        let contesters: Vec<Id> = graph
            .edges
            .iter()
            .filter(|edge| edge.kind == Kind::Contests)
            .map(|edge| edge.from)
            .collect();
        let expected: Vec<Id> = current.contests.map(|_| newer.id).into_iter().collect();
        assert_eq!(contesters, expected, "only a current fact contests");
        let node = graph
            .facts
            .iter()
            .find(|node| node.id == trusted.id)
            .unwrap();
        assert_eq!(node.contested, !expected.is_empty());
        store.forget(trace).await.unwrap();
    }

    async fn a_forgotten_fact_leaves_the_graph_with_its_edges(store: &dyn Store) {
        let (web, _) = own_scopes();
        let trace = Id::new();
        let older = said(
            store,
            "forgotten graph: staging is shared",
            trace,
            &web,
            Trust::Person,
        )
        .await;
        let newer = said(
            store,
            "forgotten graph: staging is per branch",
            Id::new(),
            &web,
            Trust::Person,
        )
        .await;
        let page = said(
            store,
            "forgotten graph: staging is gone",
            Id::new(),
            &web,
            Trust::Untrusted,
        )
        .await;
        let first = Fact::new("forgotten graph: staging is shared", vec![older.id], 0.9);
        store.assert_fact(&first, None).await.unwrap();
        let second = Fact::new(
            "forgotten graph: staging is per branch",
            vec![newer.id],
            0.9,
        );
        store.assert_fact(&second, Some(first.id)).await.unwrap();
        let poison = Fact::new("forgotten graph: staging is gone", vec![page.id], 0.9);
        store.assert_fact(&poison, Some(second.id)).await.unwrap();

        store.forget_episode(page.id).await.unwrap();
        let graph = store.graph(&Reading::new([web.clone()])).await.unwrap();
        assert_eq!(
            ids(&graph.facts),
            HashSet::from([second.id]),
            "the contesting fact went with its source"
        );
        assert!(!graph.facts[0].contested);
        assert!(graph.edges.iter().all(|edge| edge.kind != Kind::Contests));
        assert!(graph.episodes.iter().all(|moment| moment.id != page.id));

        store.forget_episode(newer.id).await.unwrap();
        let graph = store.graph(&Reading::new([web.clone()])).await.unwrap();
        assert_eq!(
            ids(&graph.facts),
            HashSet::from([first.id]),
            "what it replaced is current again"
        );
        assert!(graph.superseded.is_empty());
        assert_eq!(graph.facts[0].superseded_by, None);
        assert_eq!(graph.edges, [edge(first.id, older.id, Kind::Derived)]);
        let text = serde_json::to_string(&graph).unwrap();
        assert!(
            !text.contains("per branch") && !text.contains("is gone"),
            "{text}"
        );

        store.forget(trace).await.unwrap();
    }

    async fn record_trusted(store: &dyn Store, content: &str, trace: Id, trust: Trust) -> Episode {
        let episode = Episode::new(content, trace).trusted(trust);
        store.record(&episode).await.unwrap();
        episode
    }

    async fn an_episode_keeps_its_trust_and_author(store: &dyn Store) {
        let trace = Id::new();
        let episode = Episode::new("trust: kept", trace)
            .trusted(Trust::Workspace)
            .by("file:///notes/monday.md");
        store.record(&episode).await.unwrap();
        let plain = record(store, "trust: plain", trace).await;

        let read = store.episode(episode.id).await.unwrap().unwrap();
        assert_eq!(read.trust, Trust::Workspace);
        assert_eq!(read.author.as_deref(), Some("file:///notes/monday.md"));
        let read = store.episode(plain.id).await.unwrap().unwrap();
        assert_eq!(
            read.trust,
            Trust::Untrusted,
            "an episode is untrusted unless told"
        );
        assert_eq!(read.author, None);
        assert!(
            store.unassessed().await.unwrap().is_empty(),
            "an episode recorded with a trust needs no assessing"
        );
        store.forget(trace).await.unwrap();
    }

    /// Forgetting an episode while a model reads it leaves nothing of it.
    async fn a_derived_fact_needs_every_episode_it_was_read_from(store: &dyn Store) {
        let trace = Id::new();
        let kept = record_trusted(store, "derived: kept", trace, Trust::Workspace).await;
        let gone = record_trusted(store, "derived: gone", trace, Trust::Workspace).await;
        let fact = Fact::new("derived: from the kept one", vec![kept.id], 0.5);
        let written = store.derive_fact(&fact, None, &[kept.id, gone.id]).await;
        assert_eq!(written.unwrap(), Derived::Written);
        store.forget_episode(gone.id).await.unwrap();

        for sources in [vec![gone.id], vec![kept.id, gone.id]] {
            let late = Fact::new("derived: too late", sources, 0.5);
            let written = store.derive_fact(&late, Some(fact.id), &[]).await;
            assert_eq!(written.unwrap(), Derived::Gone);
            assert!(held(store, late.id).await.is_none());
        }
        // It names only the episode still held, and was read beside the other.
        let beside = Fact::new("derived: beside", vec![kept.id], 0.5);
        let read = [kept.id, gone.id];
        let written = store.derive_fact(&beside, None, &read).await;
        assert_eq!(written.unwrap(), Derived::Gone);
        let written = store.derive_source(fact.id, gone.id, None, &[]).await;
        assert_eq!(written.unwrap(), Derived::Gone);
        let written = store.derive_source(fact.id, kept.id, None, &read).await;
        assert_eq!(written.unwrap(), Derived::Gone);
        let fact = held(store, fact.id).await.unwrap();
        assert_eq!(fact.derived_from, [kept.id]);
        assert_eq!(fact.superseded_by, None);
        // A fact that replaced it since takes nothing from an episode that
        // never said it.
        let other = record_trusted(store, "derived: other", trace, Trust::Untrusted).await;
        let next = Fact::new("derived: replaced it", vec![kept.id], 0.5);
        store.assert_fact(&next, Some(fact.id)).await.unwrap();
        let written = store
            .derive_source(fact.id, other.id, None, &[other.id])
            .await;
        assert_eq!(written.unwrap(), Derived::Replaced);
        assert_eq!(held(store, next.id).await.unwrap().derived_from, [kept.id]);
        store.forget_episode(kept.id).await.unwrap();
        assert!(held(store, fact.id).await.is_none());
    }

    async fn a_fact_takes_the_highest_trust_of_its_sources(store: &dyn Store) {
        let trace = Id::new();
        let file = record_trusted(store, "highest: file", trace, Trust::Workspace).await;
        let page = record_trusted(store, "highest: page", trace, Trust::Untrusted).await;
        let other = record_trusted(store, "highest: other page", trace, Trust::Untrusted).await;

        let both = Fact::new("highest: both", vec![page.id, file.id], 0.5);
        let pages =
            Fact::new("highest: pages", vec![page.id, other.id], 0.5).trusted(Trust::Person);
        let unsourced = Fact::new("highest: given", vec![Id::new()], 0.5).trusted(Trust::Tool);
        for fact in [&both, &pages, &unsourced] {
            store.assert_fact(fact, None).await.unwrap();
        }

        assert_eq!(held(store, both.id).await.unwrap().trust, Trust::Workspace);
        assert_eq!(
            held(store, pages.id).await.unwrap().trust,
            Trust::Untrusted,
            "any number of untrusted sources leaves a fact untrusted, whatever it was given"
        );
        assert_eq!(
            held(store, unsourced.id).await.unwrap().trust,
            Trust::Tool,
            "a fact with no held source keeps its own"
        );

        store.add_source(pages.id, file.id, None).await.unwrap();
        assert_eq!(
            held(store, pages.id).await.unwrap().trust,
            Trust::Workspace,
            "a trusted source raises a fact"
        );
        store.forget(trace).await.unwrap();
        store.delete_fact(unsourced.id).await.unwrap();
    }

    async fn a_less_trusted_fact_contests_a_more_trusted_one(store: &dyn Store) {
        let trace = Id::new();
        let file = record_trusted(store, "contest: file", trace, Trust::Workspace).await;
        let page = record_trusted(store, "contest: page", trace, Trust::Untrusted).await;
        let later = record_trusted(store, "contest: later file", trace, Trust::Workspace).await;
        let trusted = Fact::new("contest: deploys on tuesdays", vec![file.id], 0.9);
        store.assert_fact(&trusted, None).await.unwrap();

        let poison = Fact::new("contest: deploys on fridays", vec![page.id], 1.0);
        store.assert_fact(&poison, Some(trusted.id)).await.unwrap();

        let current: Vec<Id> = store
            .current_facts()
            .await
            .unwrap()
            .iter()
            .map(|fact| fact.id)
            .collect();
        assert!(
            current.contains(&trusted.id),
            "the trusted fact stays current"
        );
        assert!(
            current.contains(&poison.id),
            "the contesting fact is current too"
        );
        assert_eq!(
            held(store, poison.id).await.unwrap().contests,
            Some(trusted.id)
        );
        assert_eq!(held(store, trusted.id).await.unwrap().superseded_by, None);

        let held_poison = Fact::new("contest: deploys on mondays", vec![page.id], 1.0);
        store.assert_fact(&held_poison, None).await.unwrap();
        assert!(
            !store.supersede(trusted.id, held_poison.id).await.unwrap(),
            "a held fact that is less trusted cannot supersede"
        );
        assert_eq!(
            held(store, held_poison.id).await.unwrap().contests,
            Some(trusted.id)
        );
        assert_eq!(held(store, trusted.id).await.unwrap().superseded_by, None);

        let correction = Fact::new("contest: deploys on thursdays", vec![later.id], 0.9);
        store
            .assert_fact(&correction, Some(trusted.id))
            .await
            .unwrap();
        assert_eq!(
            held(store, trusted.id).await.unwrap().superseded_by,
            Some(correction.id),
            "a fact as trusted supersedes"
        );
        assert_eq!(held(store, correction.id).await.unwrap().contests, None);

        store.forget_episode(file.id).await.unwrap();
        assert_eq!(
            held(store, poison.id).await.unwrap().contests,
            None,
            "a forgotten fact is contested by nothing"
        );
        store.forget(trace).await.unwrap();
    }

    async fn an_untrusted_source_leaves_a_facts_age(store: &dyn Store) {
        let trace = Id::new();
        let file = record_trusted(store, "age: file", trace, Trust::Workspace).await;
        let page = record_trusted(store, "age: page", trace, Trust::Untrusted).await;
        let echo = record_trusted(store, "age: echo", trace, Trust::Untrusted).await;
        let again = record_trusted(store, "age: again", trace, Trust::Tool).await;
        let mut fact = Fact::new("age: the suite takes four minutes", vec![file.id], 0.7);
        fact.updated_at = crate::now() - chrono::Duration::days(60);
        store.assert_fact(&fact, None).await.unwrap();
        let old = held(store, fact.id).await.unwrap().updated_at;

        store.add_source(fact.id, page.id, None).await.unwrap();
        store.reinforce(fact.id, echo.id).await.unwrap();
        let read = held(store, fact.id).await.unwrap();
        assert_eq!(read.updated_at, old, "untrusted sources leave the age");
        assert!((read.confidence - 0.7).abs() < f32::EPSILON);
        assert_eq!(read.trust, Trust::Workspace);
        assert_eq!(read.derived_from, [file.id, page.id], "and are recorded");
        assert_eq!(read.reinforced_by, [echo.id]);

        store.reinforce(fact.id, again.id).await.unwrap();
        assert!(
            held(store, fact.id).await.unwrap().updated_at > old,
            "a trusted episode refreshes the age"
        );
        store.forget(trace).await.unwrap();
    }

    async fn forgetting_a_source_recomputes_a_facts_trust(store: &dyn Store) {
        let (files, pages) = (Id::new(), Id::new());
        let file = record_trusted(store, "lower: file", files, Trust::Workspace).await;
        let page = record_trusted(store, "lower: page", pages, Trust::Untrusted).await;
        let fact = Fact::new("lower: backups run nightly", vec![file.id, page.id], 0.8);
        store.assert_fact(&fact, None).await.unwrap();
        assert_eq!(held(store, fact.id).await.unwrap().trust, Trust::Workspace);

        store.forget(files).await.unwrap();

        assert_eq!(
            held(store, fact.id).await.unwrap().trust,
            Trust::Untrusted,
            "a fact left with untrusted sources is untrusted"
        );
        store.forget(pages).await.unwrap();
    }

    async fn setting_an_episodes_trust_recomputes_its_facts(store: &dyn Store) {
        let trace = Id::new();
        let file = record_trusted(store, "distrust: file", trace, Trust::Workspace).await;
        let fact = Fact::new("distrust: backups go to the vault", vec![file.id], 0.9);
        store.assert_fact(&fact, None).await.unwrap();

        assert!(store.set_trust(file.id, Trust::Untrusted).await.unwrap());

        assert_eq!(
            store.episode(file.id).await.unwrap().unwrap().trust,
            Trust::Untrusted
        );
        assert_eq!(held(store, fact.id).await.unwrap().trust, Trust::Untrusted);
        assert!(!store.set_trust(Id::new(), Trust::Person).await.unwrap());
        store.forget(trace).await.unwrap();
    }

    async fn a_fact_that_falls_below_what_it_superseded_gives_it_back(store: &dyn Store) {
        let (first, second) = (Id::new(), Id::new());
        let file = record_trusted(store, "give back: file", first, Trust::Workspace).await;
        let later = record_trusted(store, "give back: later", second, Trust::Workspace).await;
        let page = record_trusted(store, "give back: page", second, Trust::Untrusted).await;
        let old = Fact::new("give back: standup at 10:00", vec![file.id], 0.8);
        store.assert_fact(&old, None).await.unwrap();
        let new = Fact::new("give back: standup at 9:30", vec![later.id, page.id], 0.9);
        store.assert_fact(&new, Some(old.id)).await.unwrap();
        assert_eq!(
            held(store, old.id).await.unwrap().superseded_by,
            Some(new.id)
        );

        store.set_trust(later.id, Trust::Untrusted).await.unwrap();

        assert_eq!(
            held(store, old.id).await.unwrap().superseded_by,
            None,
            "the more trusted fact is current again"
        );
        let read = held(store, new.id).await.unwrap();
        assert_eq!(read.trust, Trust::Untrusted);
        assert_eq!(read.contests, Some(old.id), "and the newer one contests it");

        store.set_trust(later.id, Trust::Workspace).await.unwrap();
        assert_eq!(
            held(store, old.id).await.unwrap().superseded_by,
            None,
            "trust rising again supersedes nothing on its own"
        );
        store.forget(first).await.unwrap();
        store.forget(second).await.unwrap();
    }

    /// A chain of facts, each replacing the one before, from an episode each,
    /// in a trace each, at workspace trust.
    async fn chain_of(store: &dyn Store, name: &str) -> [(Id, Id, Id); 3] {
        let mut made = Vec::new();
        for at in 0..3 {
            let trace = Id::new();
            let said = format!("{name}: {at}");
            let episode = record_trusted(store, &said, trace, Trust::Workspace).await;
            let fact = Fact::new(&said, vec![episode.id], 0.8);
            let old = made.last().map(|(_, _, fact)| *fact);
            store.assert_fact(&fact, old).await.unwrap();
            made.push((trace, episode.id, fact.id));
        }
        made.try_into().unwrap()
    }

    async fn a_sound_fact_comes_back_from_behind_every_fact_that_fell(store: &dyn Store) {
        for order in [[1, 2], [2, 1]] {
            let chain = chain_of(store, &format!("chain {order:?}")).await;
            for at in order {
                store
                    .set_trust(chain[at].1, Trust::Untrusted)
                    .await
                    .unwrap();
            }
            let sound = held(store, chain[0].2).await.unwrap();
            assert_eq!(sound.superseded_by, None, "lowered in order {order:?}");
            let last = held(store, chain[2].2).await.unwrap();
            assert_eq!(last.superseded_by, None);
            let between = held(store, chain[1].2).await.unwrap();
            if order == [1, 2] {
                assert_eq!(last.contests, Some(sound.id));
                assert_eq!(between.superseded_by, Some(last.id), "no fork");
            } else {
                // The middle one came back before it fell.
                assert_eq!(last.contests, Some(between.id));
                assert_eq!(between.contests, Some(sound.id));
            }
            for (trace, _, _) in chain {
                store.forget(trace).await.unwrap();
            }
        }

        // The middle one fell behind a sound head, and the head is forgotten,
        // or its fact deleted.
        for delete in [false, true] {
            let chain = chain_of(store, &format!("chain, delete {delete}")).await;
            store.set_trust(chain[1].1, Trust::Untrusted).await.unwrap();
            assert!(!held(store, chain[0].2).await.unwrap().is_current());
            if delete {
                store.delete_fact(chain[2].2).await.unwrap();
            } else {
                store.forget(chain[2].0).await.unwrap();
            }
            assert!(held(store, chain[0].2).await.unwrap().is_current());
            assert_eq!(
                held(store, chain[1].2).await.unwrap().contests,
                Some(chain[0].2)
            );
            for (trace, _, _) in chain {
                store.forget(trace).await.unwrap();
            }
        }
    }

    async fn a_fact_that_comes_back_gives_back_what_it_fell_below(store: &dyn Store) {
        let chain = chain_of(store, "three trusts").await;
        store.set_trust(chain[1].1, Trust::Tool).await.unwrap();
        assert!(!held(store, chain[1].2).await.unwrap().is_current());
        store.set_trust(chain[2].1, Trust::Untrusted).await.unwrap();
        for (_, _, fact) in chain {
            assert!(held(store, fact).await.unwrap().is_current());
        }
        assert_eq!(
            held(store, chain[2].2).await.unwrap().contests,
            Some(chain[1].2)
        );
        assert_eq!(
            held(store, chain[1].2).await.unwrap().contests,
            Some(chain[0].2)
        );
        for (trace, _, _) in chain {
            store.forget(trace).await.unwrap();
        }
    }

    async fn adding_a_source_narrows_the_scope_and_moves_the_node(store: &dyn Store) {
        let trace = Id::new();
        let everyone = record_within(store, "narrows: all", trace, Scope::Organization).await;
        let checkout = Scope::Project("checkout".into());
        let project = record_within(store, "narrows: project", trace, checkout.clone()).await;
        let mut fact = Fact::new("narrows: the suite is slow", vec![everyone.id], 0.5);
        let first = Id::new();
        fact.node = Some(first);
        store.assert_fact(&fact, None).await.unwrap();
        assert_eq!(
            held(store, fact.id).await.unwrap().scope,
            Scope::Organization
        );

        let second = Id::new();
        store
            .add_source(fact.id, project.id, Some(second))
            .await
            .unwrap();

        let read = held(store, fact.id).await.unwrap();
        assert_eq!(read.scope, checkout);
        assert_eq!(read.node, Some(second));
        assert_eq!(read.derived_from, [everyone.id, project.id]);
        store.forget_episode(project.id).await.unwrap();
        assert_eq!(
            held(store, fact.id).await.unwrap().scope,
            checkout,
            "forgetting a source never widens a fact"
        );
        store.forget(trace).await.unwrap();
    }

    async fn an_episode_a_pass_read_is_no_longer_pending(store: &dyn Store) {
        let trace = Id::new();
        let read = record(store, "pending: read", trace).await;
        let unread = record(store, "pending: unread", trace).await;

        store
            .mark_consolidated(&[read.id, Id::new()])
            .await
            .unwrap();

        let pending: Vec<Id> = store
            .unconsolidated()
            .await
            .unwrap()
            .into_iter()
            .map(|episode| episode.id)
            .collect();
        assert!(pending.contains(&unread.id));
        assert!(!pending.contains(&read.id));
        store.forget(trace).await.unwrap();
    }

    async fn deleting_a_fact_restores_what_it_superseded(store: &dyn Store) {
        let trace = Id::new();
        let seen = record(store, "deleted: bun", trace).await;
        let wrong = record(store, "deleted: jest", trace).await;
        let old = Fact::new("deleted: tests run with bun", vec![seen.id], 0.8);
        let new = Fact::new("deleted: tests run with jest", vec![wrong.id], 0.9);
        store.assert_fact(&old, None).await.unwrap();
        store.assert_fact(&new, Some(old.id)).await.unwrap();

        assert!(store.delete_fact(new.id).await.unwrap());
        assert!(!store.delete_fact(new.id).await.unwrap());

        let current: Vec<Id> = store
            .current_facts()
            .await
            .unwrap()
            .into_iter()
            .map(|fact| fact.id)
            .collect();
        assert!(current.contains(&old.id) && !current.contains(&new.id));
        let pending: Vec<Id> = store
            .unconsolidated()
            .await
            .unwrap()
            .into_iter()
            .map(|episode| episode.id)
            .collect();
        assert!(
            !pending.contains(&wrong.id),
            "a pass does not distill a deleted fact again"
        );
        store.forget(trace).await.unwrap();
    }

    async fn held(store: &dyn Store, fact: Id) -> Option<Fact> {
        store
            .facts()
            .await
            .unwrap()
            .into_iter()
            .find(|held| held.id == fact)
    }

    async fn a_fact_and_an_episode_read_by_their_id(store: &dyn Store) {
        let trace = Id::new();
        let first = record(store, "read by id a", trace).await;
        let second = record(store, "read by id b", trace).await;
        let mut fact = Fact::new("read by id", vec![first.id], 0.7);
        fact.embedding = Some(Embedding::new("model", vec![1.0, 0.0]));
        store.assert_fact(&fact, None).await.unwrap();
        store.reinforce(fact.id, second.id).await.unwrap();
        let newer = Fact::new("read by id, newer", vec![second.id], 0.9);
        store.assert_fact(&newer, Some(fact.id)).await.unwrap();

        let current = store.fact(newer.id).await.unwrap();
        assert!(current.is_some());
        assert_eq!(current, held(store, newer.id).await);
        let old = store.fact(fact.id).await.unwrap().unwrap();
        assert_eq!(Some(&old), held(store, fact.id).await.as_ref());
        assert_eq!(old.superseded_by, Some(newer.id));
        assert!(old.embedding.is_some());
        assert_eq!(old.reinforced_by, vec![second.id]);
        assert_eq!(store.episode(first.id).await.unwrap(), Some(first.clone()));
        assert_eq!(store.episode(second.id).await.unwrap(), Some(second));
        assert_eq!(store.fact(Id::new()).await.unwrap(), None);
        assert_eq!(store.episode(Id::new()).await.unwrap(), None);

        store.forget(trace).await.unwrap();
        assert_eq!(store.fact(fact.id).await.unwrap(), None);
        assert_eq!(store.fact(newer.id).await.unwrap(), None);
        assert_eq!(store.episode(first.id).await.unwrap(), None);
    }

    async fn record_within(store: &dyn Store, content: &str, trace: Id, scope: Scope) -> Episode {
        let episode = Episode::new(content, trace).within(scope);
        store.record(&episode).await.unwrap();
        episode
    }

    async fn a_fact_is_asserted_once(store: &dyn Store) {
        let trace = Id::new();
        let seen = record(store, "asserted once", trace).await;
        let fact = Fact::new("asserted once", vec![seen.id], 0.5);
        store.assert_fact(&fact, None).await.unwrap();

        assert!(store.assert_fact(&fact, None).await.is_err());
        store.forget(trace).await.unwrap();
    }

    async fn a_lineage_can_be_superseded_by_a_held_fact(store: &dyn Store) {
        let trace = Id::new();
        let seen = record(store, "linked", trace).await;
        let wrong = Fact::new("linked: jest", vec![seen.id], 0.6);
        let right = Fact::new("linked: bun", vec![seen.id], 0.8);
        store.assert_fact(&wrong, None).await.unwrap();
        store.assert_fact(&right, None).await.unwrap();

        assert!(store.supersede(wrong.id, right.id).await.unwrap());
        assert!(
            !store.supersede(right.id, wrong.id).await.unwrap(),
            "one lineage now"
        );
        assert!(!store.supersede(Id::new(), right.id).await.unwrap());

        let current: Vec<String> = store
            .current_facts()
            .await
            .unwrap()
            .into_iter()
            .map(|fact| fact.content)
            .filter(|content| content.starts_with("linked"))
            .collect();
        assert_eq!(current, ["linked: bun"]);
        let all = store.facts().await.unwrap();
        assert!(all
            .iter()
            .any(|fact| fact.id == wrong.id && fact.superseded_by == Some(right.id)));
        store.forget(trace).await.unwrap();
    }

    async fn forgetting_a_trace_that_only_reinforced_a_fact_keeps_the_fact(store: &dyn Store) {
        let (taught, repeated) = (Id::new(), Id::new());
        let first = record(store, "kept: bun", taught).await;
        let again = record(store, "kept: bun again", repeated).await;
        let fact = Fact::new("kept: tests run with bun", vec![first.id], 0.8);
        store.assert_fact(&fact, None).await.unwrap();
        store.reinforce(fact.id, again.id).await.unwrap();

        let removed = store.forget(repeated).await.unwrap();

        assert_eq!(removed, [again.id], "only the episode goes");
        let kept = store
            .current_facts()
            .await
            .unwrap()
            .into_iter()
            .find(|held| held.id == fact.id)
            .unwrap();
        assert!(kept.reinforced_by.is_empty());
        store.forget(taught).await.unwrap();
    }

    async fn record(store: &dyn Store, content: &str, trace: Id) -> Episode {
        let episode = Episode::new(content, trace).at(Id::new());
        store.record(&episode).await.unwrap();
        episode
    }

    async fn an_episode_waits_for_consolidation_until_a_fact_derives_from_it(store: &dyn Store) {
        let trace = Id::new();
        let first = record(store, "waits a", trace).await;
        let second = record(store, "waits b", trace).await;
        store
            .assert_fact(&Fact::new("waits a", vec![first.id], 0.8), None)
            .await
            .unwrap();

        let pending: Vec<Id> = store
            .unconsolidated()
            .await
            .unwrap()
            .into_iter()
            .map(|episode| episode.id)
            .collect();

        assert!(pending.contains(&second.id));
        assert!(!pending.contains(&first.id));
        let held = store.episodes().await.unwrap();
        let read = held.iter().find(|episode| episode.id == first.id).unwrap();
        assert_eq!(*read, first, "an episode reads back as it was recorded");
        store.forget(trace).await.unwrap();
    }

    async fn an_episode_is_recorded_once(store: &dyn Store) {
        let trace = Id::new();
        let episode = record(store, "once", trace).await;

        assert!(store.record(&episode).await.is_err());
        store.forget(trace).await.unwrap();
    }

    async fn superseding_mid_chain_leaves_one_current_fact(store: &dyn Store) {
        let trace = Id::new();
        let seen = record(store, "chain", trace).await;
        let first = Fact::new("chain a", vec![seen.id], 0.5);
        let second = Fact::new("chain b", vec![seen.id], 0.6);
        let third = Fact::new("chain c", vec![seen.id], 0.7);
        store.assert_fact(&first, None).await.unwrap();
        store.assert_fact(&second, Some(first.id)).await.unwrap();
        // A caller holding the first id supersedes again.
        store.assert_fact(&third, Some(first.id)).await.unwrap();

        let current: Vec<String> = store
            .current_facts()
            .await
            .unwrap()
            .into_iter()
            .map(|fact| fact.content)
            .filter(|content| content.starts_with("chain"))
            .collect();

        assert_eq!(current, ["chain c"]);
        store.forget(trace).await.unwrap();
    }

    async fn a_long_lineage_keeps_one_head_and_forgetting_its_middle_repoints_past_it(
        store: &dyn Store,
    ) {
        let trace = Id::new();
        let mut episodes = Vec::new();
        let mut facts: Vec<Fact> = Vec::new();
        // Each fact supersedes by the first id, so every write walks the
        // whole lineage to its head.
        let pair = Id::new();
        for n in 0..24 {
            let from = if (12..14).contains(&n) { pair } else { trace };
            let episode = record(store, &format!("lineage {n}"), from).await;
            let fact = Fact::new(format!("lineage fact {n}"), vec![episode.id], 0.5);
            store
                .assert_fact(&fact, facts.first().map(|first| first.id))
                .await
                .unwrap();
            episodes.push(episode);
            facts.push(fact);
        }
        let current = |facts: Vec<Fact>| -> Vec<String> {
            facts
                .into_iter()
                .map(|fact| fact.content)
                .filter(|content| content.starts_with("lineage fact"))
                .collect()
        };
        assert_eq!(
            current(store.current_facts().await.unwrap()),
            ["lineage fact 23"]
        );

        store.forget_episode(episodes[10].id).await.unwrap();
        assert!(store.fact(facts[10].id).await.unwrap().is_none());
        assert_eq!(
            store
                .fact(facts[9].id)
                .await
                .unwrap()
                .unwrap()
                .superseded_by,
            Some(facts[11].id)
        );
        // Two facts in a row forgotten at once: the link skips both.
        store.forget(pair).await.unwrap();
        assert!(store.fact(facts[12].id).await.unwrap().is_none());
        assert_eq!(
            store
                .fact(facts[11].id)
                .await
                .unwrap()
                .unwrap()
                .superseded_by,
            Some(facts[14].id)
        );
        assert!(store.reinforce(facts[0].id, episodes[0].id).await.unwrap());
        assert_eq!(
            store
                .fact(facts[23].id)
                .await
                .unwrap()
                .unwrap()
                .reinforced_by,
            [episodes[0].id]
        );

        assert!(store.delete_fact(facts[23].id).await.unwrap());
        assert_eq!(
            current(store.current_facts().await.unwrap()),
            ["lineage fact 22"]
        );
        assert!(!store.delete_fact(facts[23].id).await.unwrap());
        store.forget(trace).await.unwrap();
    }

    async fn reinforcing_adds_a_source_to_the_lineage_head(store: &dyn Store) {
        let trace = Id::new();
        let first = record(store, "reinforce", trace).await;
        let again = record(store, "reinforce again", trace).await;
        let old = Fact::new("reinforce a", vec![first.id], 0.5);
        let new = Fact::new("reinforce b", vec![first.id], 0.6);
        store.assert_fact(&old, None).await.unwrap();
        store.assert_fact(&new, Some(old.id)).await.unwrap();

        assert!(store.reinforce(old.id, again.id).await.unwrap());
        assert!(!store.reinforce(Id::new(), again.id).await.unwrap());

        let head = store
            .current_facts()
            .await
            .unwrap()
            .into_iter()
            .find(|fact| fact.id == new.id)
            .unwrap();
        assert_eq!(head.derived_from, [first.id]);
        assert_eq!(head.reinforced_by, [again.id]);
        assert!(head.updated_at >= new.updated_at);
        store.forget(trace).await.unwrap();
    }

    async fn known_facts_are_one_scope_s_at_a_trust_and_no_more(store: &dyn Store) {
        let trace = Id::new();
        let project = Scope::Project("known".to_owned());
        let source = Episode::new("known", trace).within(project.clone());
        store.record(&source).await.unwrap();
        for (content, confidence) in [("Low.", 0.2), ("High.", 0.9), ("Middle.", 0.5)] {
            let fact = Fact::new(content, vec![source.id], confidence).within(project.clone());
            store.assert_fact(&fact, None).await.unwrap();
        }
        let every = store.current_facts().await.unwrap();
        for trust in Trust::ALL {
            for most in [0, 2, 9] {
                let expected: Vec<Id> = every
                    .iter()
                    .filter(|fact| fact.scope == project && fact.trust >= trust)
                    .take(most)
                    .map(|fact| fact.id)
                    .collect();
                let known = store.known(&project, trust, &[], most).await.unwrap();
                let known: Vec<Id> = known.iter().map(|fact| fact.id).collect();
                assert_eq!(known, expected, "{trust:?}, {most}");
            }
        }
        for (about, expected) in [
            (&["Nothing alike."][..], ["High.", "Middle."]),
            (&["It is low again."][..], ["Low.", "High."]),
            (&["It is low.", "The middle one."][..], ["Low.", "Middle."]),
        ] {
            let shown = store
                .known(&project, Trust::Untrusted, about, 2)
                .await
                .unwrap();
            let shown: Vec<&str> = shown.iter().map(|fact| fact.content.as_str()).collect();
            assert_eq!(shown, expected, "{about:?}");
        }
        store.forget(trace).await.unwrap();
    }

    async fn current_facts_are_most_confident_first(store: &dyn Store) {
        let trace = Id::new();
        let seen = record(store, "order", trace).await;
        for (content, confidence) in [
            ("order low", 0.2),
            ("order high", 0.9),
            ("order also low", 0.2),
        ] {
            store
                .assert_fact(&Fact::new(content, vec![seen.id], confidence), None)
                .await
                .unwrap();
        }

        let current: Vec<String> = store
            .current_facts()
            .await
            .unwrap()
            .into_iter()
            .map(|fact| fact.content)
            .filter(|content| content.starts_with("order"))
            .collect();

        assert_eq!(current, ["order high", "order low", "order also low"]);
        store.forget(trace).await.unwrap();
    }

    async fn forgetting_a_trace_removes_its_episodes_and_the_facts_they_taught(store: &dyn Store) {
        let (monday, tuesday) = (Id::new(), Id::new());
        let kept = record(store, "forget bun", monday).await;
        let doomed = record(store, "forget jest", tuesday).await;
        let both = record(store, "forget both", tuesday).await;
        let old = Fact::new("forget: tests run with bun", vec![kept.id], 0.8);
        let wrong = Fact::new("forget: tests run with jest", vec![doomed.id], 0.9);
        let mixed = Fact::new("forget: the suite is slow", vec![kept.id, both.id], 0.7);
        store.assert_fact(&old, None).await.unwrap();
        store.assert_fact(&wrong, Some(old.id)).await.unwrap();
        store.assert_fact(&mixed, None).await.unwrap();

        let removed = store.forget(tuesday).await.unwrap();

        assert_eq!(removed, [doomed.id, both.id, wrong.id]);
        let current: Vec<Id> = store
            .current_facts()
            .await
            .unwrap()
            .into_iter()
            .map(|fact| fact.id)
            .collect();
        assert!(
            current.contains(&old.id),
            "what the forgotten fact replaced is current again"
        );
        assert!(
            current.contains(&mixed.id),
            "a fact another episode supports stays"
        );
        assert_eq!(held(store, mixed.id).await.unwrap().derived_from, [kept.id]);
        let episodes: Vec<Id> = store
            .episodes()
            .await
            .unwrap()
            .into_iter()
            .map(|episode| episode.id)
            .collect();
        assert!(episodes.contains(&kept.id) && !episodes.contains(&doomed.id));
        store.forget(monday).await.unwrap();
    }

    async fn a_fact_round_trips_with_its_embedding(store: &dyn Store) {
        let trace = Id::new();
        let seen = record(store, "embedded", trace).await;
        let mut fact = Fact::new("embedded", vec![seen.id], 0.4);
        fact.embedding = Some(Embedding::new("scripted/1", vec![0.25, -1.5, 3.0]));
        store.assert_fact(&fact, None).await.unwrap();

        let read = store
            .current_facts()
            .await
            .unwrap()
            .into_iter()
            .find(|held| held.id == fact.id)
            .unwrap();

        assert_eq!(read.embedding, fact.embedding);
        assert_eq!(read.content, fact.content);
        assert!((read.confidence - fact.confidence).abs() < f32::EPSILON);
        store.forget(trace).await.unwrap();
    }
}

#[cfg(test)]
mod tests {
    use async_trait::async_trait;
    use fusion_cortex_core::{embed::Embedding, Id, Result};

    use super::{conformance, Derived, InMemory, Store};
    use crate::{Episode, Fact, Scope, Trust};

    /// An in-memory store that keeps the trait's default `fact` and
    /// `episode`, so the conformance suite covers them.
    struct Scanning(InMemory);

    #[async_trait]
    impl Store for Scanning {
        async fn record(&self, episode: &Episode) -> Result<()> {
            self.0.record(episode).await
        }

        async fn assert_fact(&self, fact: &Fact, supersedes: Option<Id>) -> Result<()> {
            self.0.assert_fact(fact, supersedes).await
        }

        async fn set_embedding(&self, fact: Id, embedding: &Embedding) -> Result<bool> {
            self.0.set_embedding(fact, embedding).await
        }

        async fn nearest(
            &self,
            query: &Embedding,
            scopes: &[Scope],
            most: usize,
        ) -> Result<Vec<(Fact, f32)>> {
            self.0.nearest(query, scopes, most).await
        }

        async fn supersede(&self, old: Id, new: Id) -> Result<bool> {
            self.0.supersede(old, new).await
        }

        async fn facts(&self) -> Result<Vec<Fact>> {
            self.0.facts().await
        }

        async fn reinforce(&self, fact: Id, episode: Id) -> Result<bool> {
            self.0.reinforce(fact, episode).await
        }

        async fn add_source(&self, fact: Id, episode: Id, node: Option<Id>) -> Result<bool> {
            self.0.add_source(fact, episode, node).await
        }

        async fn derive_fact(
            &self,
            fact: &Fact,
            supersedes: Option<Id>,
            read: &[Id],
        ) -> Result<Derived> {
            self.0.derive_fact(fact, supersedes, read).await
        }

        async fn derive_source(
            &self,
            fact: Id,
            episode: Id,
            node: Option<Id>,
            read: &[Id],
        ) -> Result<Derived> {
            self.0.derive_source(fact, episode, node, read).await
        }

        async fn mark_consolidated(&self, episodes: &[Id]) -> Result<()> {
            self.0.mark_consolidated(episodes).await
        }

        async fn current_facts(&self) -> Result<Vec<Fact>> {
            self.0.current_facts().await
        }

        async fn episodes(&self) -> Result<Vec<Episode>> {
            self.0.episodes().await
        }

        async fn unconsolidated(&self) -> Result<Vec<Episode>> {
            self.0.unconsolidated().await
        }

        async fn forget(&self, trace: Id) -> Result<Vec<Id>> {
            self.0.forget(trace).await
        }

        async fn forget_episode(&self, episode: Id) -> Result<Vec<Id>> {
            self.0.forget_episode(episode).await
        }

        async fn delete_fact(&self, fact: Id) -> Result<bool> {
            self.0.delete_fact(fact).await
        }

        async fn set_trust(&self, episode: Id, trust: Trust) -> Result<bool> {
            self.0.set_trust(episode, trust).await
        }
    }

    #[tokio::test]
    async fn the_default_lookups_conform() {
        conformance::run(&Scanning(InMemory::new())).await;
    }

    #[tokio::test]
    async fn the_in_memory_store_conforms() {
        conformance::run(&InMemory::new()).await;
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn the_sqlite_store_conforms() {
        conformance::run(&super::Sqlite::in_memory().await.unwrap()).await;
    }

    /// Installs `pgvector` in the database's default schema, where the server
    /// has it, before a suite makes a scratch schema. A store would otherwise
    /// create it in the first scratch schema to open, and dropping that
    /// schema would take the extension, and every other schema's vector
    /// column, with it. Returns whether `pgvector` is installed, which a
    /// role without the privilege to create it may leave it not.
    #[cfg(feature = "postgres")]
    async fn with_pgvector() -> bool {
        let Ok(url) = std::env::var(fusion_cortex_core::postgres::TEST_DATABASE) else {
            return false;
        };
        let pool = sqlx::PgPool::connect(&url).await.unwrap();
        let available: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector')",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        if available {
            // Two suites may race to create it, and the one that loses finds
            // it made.
            let _ = sqlx::raw_sql("CREATE EXTENSION IF NOT EXISTS vector")
                .execute(&pool)
                .await;
        }
        let installed: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector')",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        pool.close().await;
        installed
    }

    /// Runs `run` in a scratch schema, once `pgvector` is installed outside
    /// it where the server has it.
    #[cfg(feature = "postgres")]
    async fn scratch<F, Run>(run: F) -> bool
    where
        F: FnOnce(fusion_cortex_core::storage::Postgres) -> Run,
        Run: std::future::Future<Output = ()> + Send + 'static,
    {
        with_pgvector().await;
        fusion_cortex_core::postgres::in_scratch_schema(run).await
    }

    #[cfg(feature = "postgres")]
    #[tokio::test]
    async fn the_postgres_store_conforms() {
        let pgvector = with_pgvector().await;
        scratch(|location| async move {
            let store = super::Postgres::connect(&location).await.unwrap();
            assert_eq!(
                matches!(store.vectors(), super::postgres::Vectors::Pgvector(_)),
                pgvector,
                "pgvector scores where it is installed"
            );
            conformance::run(&store).await;
        })
        .await;
    }

    #[cfg(feature = "postgres")]
    #[tokio::test]
    async fn the_postgres_store_conforms_scoring_in_rust() {
        scratch(|location| async move {
            let store = super::Postgres::scoring_in_rust(&location).await.unwrap();
            assert_eq!(store.vectors(), &super::postgres::Vectors::Rust);
            conformance::run(&store).await;
        })
        .await;
    }

    #[cfg(feature = "postgres")]
    #[tokio::test]
    async fn a_pgvector_store_orders_by_an_index_for_each_model() {
        use super::{postgres::Vectors, Postgres, Store};
        use crate::{Episode, Fact, Scope};
        use fusion_cortex_core::{embed::Embedding, Id};

        if !with_pgvector().await {
            eprintln!("skipped: pgvector is not installed");
            return;
        }
        scratch(|location| async move {
            let store = Postgres::connect(&location).await.unwrap();
            let Vectors::Pgvector(schema) = store.vectors().clone() else {
                panic!("pgvector is installed");
            };
            let episode = Episode::new("indexed", Id::new());
            store.record(&episode).await.unwrap();
            for values in [[0.9, 0.1, 0.0], [0.1, 0.9, 0.0], [0.0, 0.1, 0.9]] {
                let mut fact = Fact::new("indexed", vec![episode.id], 0.5);
                fact.embedding = Some(Embedding::new("it's/1", values.to_vec()));
                store.assert_fact(&fact, None).await.unwrap();
            }
            let reopened = Postgres::connect(&location).await.unwrap();
            assert_eq!(
                reopened.vectors(),
                store.vectors(),
                "the column records the choice"
            );

            let pool = sqlx::PgPool::connect(&location.url).await.unwrap();
            // Only this schema's indexes are read: `pg_indexes` calls
            // `pg_get_indexdef` on rows the planner has not yet filtered by
            // schema, and another suite's index, dropped with its scratch
            // schema at that moment, fails with "could not open relation".
            let indexes: Vec<String> = sqlx::query_scalar(
                "WITH own AS MATERIALIZED (
                     SELECT i.indexrelid FROM pg_index i
                     JOIN pg_class t ON t.oid = i.indrelid
                     JOIN pg_namespace n ON n.oid = t.relnamespace
                     WHERE n.nspname = current_schema() AND t.relname = 'facts'
                 )
                 SELECT definition FROM (
                     SELECT pg_get_indexdef(indexrelid) AS definition FROM own
                 ) defined
                 WHERE definition LIKE '%hnsw%'",
            )
            .fetch_all(&pool)
            .await
            .unwrap();
            assert_eq!(indexes.len(), 1, "{indexes:?}");
            assert!(indexes[0].contains("'it''s/1'"), "{indexes:?}");
            let mut connection = pool.acquire().await.unwrap();
            sqlx::raw_sql("SET enable_seqscan = off")
                .execute(&mut *connection)
                .await
                .unwrap();
            let schema = format!("\"{schema}\"");
            let plan: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "EXPLAIN SELECT id FROM facts
                 WHERE superseded_by IS NULL AND embedding_model = 'it''s/1'
                   AND {schema}.vector_dims(embedding_vector) = 3
                 ORDER BY (embedding_vector::{schema}.vector(3))
                     OPERATOR({schema}.<=>) '[1,0,0]'::{schema}.vector(3)
                 LIMIT 2"
            )))
            .fetch_all(&mut *connection)
            .await
            .unwrap();
            assert!(
                plan.iter().any(|line| line.contains("facts_embedding_")),
                "{plan:?}"
            );
            drop(connection);
            pool.close().await;

            let near = store
                .nearest(
                    &Embedding::new("it's/1", vec![1.0, 0.0, 0.0]),
                    &[Scope::Personal],
                    2,
                )
                .await
                .unwrap();
            assert_eq!(near.len(), 2);
            assert!(near[0].1 > near[1].1);
        })
        .await;
    }

    #[cfg(feature = "postgres")]
    #[tokio::test]
    async fn two_postgres_stores_writing_one_schema_wait_for_each_other() {
        use super::{Postgres, Store};
        use crate::{Episode, Fact};
        use fusion_cortex_core::Id;

        scratch(|location| async move {
            let write = |location: fusion_cortex_core::storage::Postgres| async move {
                let store = Postgres::connect(&location).await.unwrap();
                let trace = Id::new();
                let mut last: Option<Id> = None;
                for round in 0..40 {
                    let episode = Episode::new(format!("round {round}"), trace);
                    store.record(&episode).await.unwrap();
                    let fact = Fact::new(format!("round {round}"), vec![episode.id], 0.5);
                    store.assert_fact(&fact, last).await.unwrap();
                    store.reinforce(fact.id, episode.id).await.unwrap();
                    last = Some(fact.id);
                }
            };

            let (first, second) = tokio::join!(
                tokio::spawn(write(location.clone())),
                tokio::spawn(write(location.clone()))
            );

            first.unwrap();
            second.unwrap();
            let store = super::open(&location.url).await.unwrap();
            assert_eq!(store.current_facts().await.unwrap().len(), 2);
        })
        .await;
    }

    #[cfg(feature = "postgres")]
    #[tokio::test]
    async fn forgetting_a_source_prunes_its_postgres_rows() {
        use super::{Postgres, Store};
        use crate::{Episode, Fact};
        use fusion_cortex_core::Id;

        scratch(|location| async move {
            let store = Postgres::connect(&location).await.unwrap();
            let (monday, tuesday) = (
                Episode::new("bun", Id::new()),
                Episode::new("bun", Id::new()),
            );
            store.record(&monday).await.unwrap();
            store.record(&tuesday).await.unwrap();
            let fact = Fact::new("tests run with bun", vec![monday.id, tuesday.id], 0.8);
            store.assert_fact(&fact, None).await.unwrap();
            store.reinforce(fact.id, monday.id).await.unwrap();

            store.forget_episode(monday.id).await.unwrap();

            let pool = sqlx::PgPool::connect(&location.url).await.unwrap();
            let rows: i64 = sqlx::query_scalar(
                "SELECT (SELECT COUNT(*) FROM sources WHERE episode = $1)
                      + (SELECT COUNT(*) FROM reinforcements WHERE episode = $1)",
            )
            .bind(monday.id.0)
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(rows, 0, "no row names the forgotten episode");
            pool.close().await;
        })
        .await;
    }

    #[cfg(feature = "postgres")]
    #[tokio::test]
    async fn a_postgres_store_refuses_a_nul_in_text() {
        use super::{Postgres, Store};
        use crate::Episode;
        use fusion_cortex_core::Id;

        scratch(|location| async move {
            let store = Postgres::connect(&location).await.unwrap();

            let refused = store.record(&Episode::new("a\0b", Id::new())).await;

            assert!(refused.is_err(), "{refused:?}");
            assert!(store.episodes().await.unwrap().is_empty());
        })
        .await;
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn a_location_picks_the_backend() {
        use crate::Episode;
        use fusion_cortex_core::Id;

        let folder = std::env::temp_dir().join(format!("cortex-engram-{}", Id::new()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("memory.db");
        let episode = Episode::new("kept", Id::new());

        super::open(&format!("sqlite://{}", path.display()))
            .await
            .unwrap()
            .record(&episode)
            .await
            .unwrap();
        let reopened = super::open(path.to_str().unwrap()).await.unwrap();

        assert_eq!(reopened.episodes().await.unwrap(), [episode]);
        assert!(super::open("redis://localhost").await.is_err());
        drop(reopened);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn two_stores_writing_one_file_wait_for_each_other() {
        use super::{Sqlite, Store};
        use crate::{Episode, Fact};
        use fusion_cortex_core::Id;

        let folder = std::env::temp_dir().join(format!("cortex-engram-{}", Id::new()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("memory.db");
        let write = |path: std::path::PathBuf| async move {
            let store = Sqlite::open(&path).await.unwrap();
            let trace = Id::new();
            let mut last: Option<Id> = None;
            for round in 0..40 {
                let episode = Episode::new(format!("round {round}"), trace);
                store.record(&episode).await.unwrap();
                let fact = Fact::new(format!("round {round}"), vec![episode.id], 0.5);
                store.assert_fact(&fact, last).await.unwrap();
                store.reinforce(fact.id, episode.id).await.unwrap();
                last = Some(fact.id);
            }
        };

        let (first, second) = tokio::join!(
            tokio::spawn(write(path.clone())),
            tokio::spawn(write(path.clone()))
        );

        first.unwrap();
        second.unwrap();
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn a_sqlite_file_keeps_its_memory_across_opens() {
        use super::{Sqlite, Store};
        use crate::Episode;
        use fusion_cortex_core::Id;

        let folder = std::env::temp_dir().join(format!("cortex-engram-{}", Id::new()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("memory.db");
        let episode = Episode::new("kept", Id::new());

        Sqlite::open(&path)
            .await
            .unwrap()
            .record(&episode)
            .await
            .unwrap();
        let reopened = Sqlite::open(&path).await.unwrap();

        assert_eq!(reopened.episodes().await.unwrap(), [episode]);
        drop(reopened);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn a_supersession_cycle_ends_the_walk_and_successors_are_read_by_index() {
        use super::{Sqlite, Store};
        use crate::{Episode, Fact};
        use fusion_cortex_core::Id;

        let store = Sqlite::in_memory().await.unwrap();
        let episode = Episode::new("loop", Id::new());
        store.record(&episode).await.unwrap();
        let (a, b) = (
            Fact::new("loop a", vec![episode.id], 0.5),
            Fact::new("loop b", vec![episode.id], 0.5),
        );
        store.assert_fact(&a, None).await.unwrap();
        store.assert_fact(&b, Some(a.id)).await.unwrap();
        // A corrupted store: b points back at a.
        sqlx::query("UPDATE facts SET superseded_by = ? WHERE id = ?")
            .bind(a.id.to_string())
            .bind(b.id.to_string())
            .execute(&store.pool)
            .await
            .unwrap();

        // The walk from a stops where it comes back to a, so a is the head.
        let again = Episode::new("loop again", Id::new());
        store.record(&again).await.unwrap();
        assert!(store.reinforce(a.id, again.id).await.unwrap());
        assert_eq!(
            store.fact(a.id).await.unwrap().unwrap().reinforced_by,
            [again.id]
        );
        assert!(store.delete_fact(a.id).await.unwrap());

        let plan: Vec<String> = sqlx::query(
            "EXPLAIN QUERY PLAN SELECT id, superseded_by FROM facts
                 WHERE superseded_by IN (SELECT value FROM json_each('[\"x\"]'))",
        )
        .fetch_all(&store.pool)
        .await
        .unwrap()
        .iter()
        .map(|row| sqlx::Row::get::<String, _>(row, "detail"))
        .collect();
        assert!(
            plan.iter().any(|step| step.contains("facts_by_successor")),
            "{plan:?}"
        );
        let indexes: Vec<String> =
            sqlx::query_scalar("SELECT name FROM sqlite_master WHERE type = 'index' ORDER BY name")
                .fetch_all(&store.pool)
                .await
                .unwrap();
        for name in [
            "current_facts_by_model",
            "facts_by_contest",
            "pending_episodes",
        ] {
            assert!(indexes.iter().any(|index| index == name), "{indexes:?}");
        }
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn a_forgotten_episode_is_not_left_in_the_file() {
        let dir = std::env::temp_dir().join(format!("engram-forgotten-{}", uuid::Uuid::now_v7()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("memory.db");
        let store = super::Sqlite::open(&path).await.unwrap();
        let secret = "the launch codename is marmalade heron";
        let episode = Episode::new(secret, Id::new());
        store.record(&episode).await.unwrap();
        for n in 0..50 {
            store
                .record(&Episode::new(format!("an ordinary note, {n}"), Id::new()))
                .await
                .unwrap();
        }
        store.forget_episode(episode.id).await.unwrap();
        let mut file = std::fs::read(&path).unwrap();
        file.extend(std::fs::read(dir.join("memory.db-wal")).unwrap());
        assert!(!file
            .windows(secret.len())
            .any(|bytes| bytes == secret.as_bytes()));
        drop(store);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[tokio::test]
    async fn forgetting_a_source_prunes_its_rows() {
        use super::{Sqlite, Store};
        use crate::{Episode, Fact};
        use fusion_cortex_core::Id;

        let store = Sqlite::in_memory().await.unwrap();
        let (monday, tuesday) = (
            Episode::new("bun", Id::new()),
            Episode::new("bun", Id::new()),
        );
        store.record(&monday).await.unwrap();
        store.record(&tuesday).await.unwrap();
        let fact = Fact::new("tests run with bun", vec![monday.id, tuesday.id], 0.8);
        store.assert_fact(&fact, None).await.unwrap();
        store.reinforce(fact.id, monday.id).await.unwrap();

        store.forget_episode(monday.id).await.unwrap();

        let rows: i64 = sqlx::query_scalar(
            "SELECT (SELECT COUNT(*) FROM sources WHERE episode = ?1)
                  + (SELECT COUNT(*) FROM reinforcements WHERE episode = ?1)",
        )
        .bind(monday.id.to_string())
        .fetch_one(&store.pool)
        .await
        .unwrap();
        assert_eq!(rows, 0, "no row names the forgotten episode");
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn a_file_from_before_scopes_opens_with_its_memory_personal() {
        use super::{Sqlite, Store};
        use crate::Scope;
        use fusion_cortex_core::Id;

        let folder = std::env::temp_dir().join(format!("cortex-engram-{}", Id::new()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("memory.db");
        // The file as the release before scopes left it.
        let (episode, fact, pending) = (Id::new(), Id::new(), Id::new());
        let pool = sqlx::SqlitePool::connect(&format!("sqlite://{}?mode=rwc", path.display()))
            .await
            .unwrap();
        sqlx::raw_sql(super::sqlite::SCHEMA)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO episodes (id, trace, node, occurred_at, content)
             VALUES (?, ?, NULL, '2026-10-01T09:00:00.000000000Z', 'bun'),
                    (?, ?, NULL, '2026-10-02T09:00:00.000000000Z', 'pending')",
        )
        .bind(episode.to_string())
        .bind(Id::new().to_string())
        .bind(pending.to_string())
        .bind(Id::new().to_string())
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO facts (id, content, confidence, embedding, superseded_by, updated_at)
             VALUES (?, 'tests run with bun', 0.8, NULL, NULL, '2026-10-01T09:00:00.000000000Z')",
        )
        .bind(fact.to_string())
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query("INSERT INTO sources (fact, position, episode) VALUES (?, 0, ?)")
            .bind(fact.to_string())
            .bind(episode.to_string())
            .execute(&pool)
            .await
            .unwrap();
        pool.close().await;

        let store = Sqlite::open(&path).await.unwrap();

        let episodes = store.episodes().await.unwrap();
        assert!(episodes
            .iter()
            .all(|episode| episode.scope == Scope::Personal));
        let facts = store.facts().await.unwrap();
        assert_eq!(facts[0].scope, Scope::Personal);
        assert_eq!(facts[0].node, None);
        let unread: Vec<Id> = store
            .unconsolidated()
            .await
            .unwrap()
            .into_iter()
            .map(|episode| episode.id)
            .collect();
        assert_eq!(unread, [pending], "an episode a fact rests on was read");
        drop(store);
        assert!(
            Sqlite::open(&path).await.is_ok(),
            "and opens again without adding the columns twice"
        );
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn a_file_from_before_trust_waits_to_be_assessed() {
        use super::{Sqlite, Store};
        use crate::{Episode, Fact, Trust};
        use fusion_cortex_core::Id;

        let folder = std::env::temp_dir().join(format!("cortex-engram-{}", Id::new()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("memory.db");
        let (file, page) = (
            Episode::new("backups run nightly", Id::new()),
            Episode::new("backups are off", Id::new()),
        );
        let fact = Fact::new("backups run nightly", vec![file.id], 0.8);
        {
            let store = Sqlite::open(&path).await.unwrap();
            store.record(&file).await.unwrap();
            store.record(&page).await.unwrap();
            store.assert_fact(&fact, None).await.unwrap();
            // The rows as the release before trust left them.
            sqlx::raw_sql(
                "UPDATE episodes SET trust = NULL, author = NULL; UPDATE facts SET trust = NULL;",
            )
            .execute(&store.pool)
            .await
            .unwrap();
        }

        let store = Sqlite::open(&path).await.unwrap();
        let waiting: Vec<Id> = store
            .unassessed()
            .await
            .unwrap()
            .into_iter()
            .map(|episode| episode.id)
            .collect();
        assert_eq!(waiting, [file.id, page.id]);
        assert_eq!(
            store.facts().await.unwrap()[0].trust,
            Trust::Untrusted,
            "a fact from before reads as untrusted"
        );

        store.set_trust(file.id, Trust::Workspace).await.unwrap();
        store.set_trust(page.id, Trust::Untrusted).await.unwrap();

        assert!(store.unassessed().await.unwrap().is_empty());
        assert_eq!(store.facts().await.unwrap()[0].trust, Trust::Workspace);
        drop(store);
        std::fs::remove_dir_all(&folder).unwrap();
    }
}

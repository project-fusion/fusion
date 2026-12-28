//! Memory in Postgres.
//!
//! **Vectors are scored by `pgvector` where the database has it, and in Rust
//! where it does not.** [`Postgres::connect`] decides when it opens a
//! database. Where the `vector` extension is installed, or the role may
//! create it, the store adds `embedding_vector`, a `vector` column generated
//! from `embedding`, and `nearest` orders by `<=>` under an HNSW index for
//! each model. Elsewhere the store keeps `real[]` alone and ranks in Rust, as
//! `SQLite` does. The column is the record of the choice: a schema that has it
//! scores with `pgvector` from then on, and a schema without it tries again at
//! the next open, so installing the extension later takes effect then.

use std::{
    collections::HashSet,
    sync::{Arc, Mutex},
};

use fusion_cortex_core::{postgres::Database, storage, Error, Result};
use sqlx::PgConnection;

/// The episodes, the facts, and the rows between them, with everything scopes
/// and consolidation added.
///
/// **They match the `SQLite` tables column for column**, with three changes.
/// Ids are `uuid` and times `timestamptz`, which keeps them to the
/// microsecond. A row's place in the order it was written is `seq`, where
/// `SQLite` has its `rowid`. An embedding is a `real[]`, the floats as they
/// were, which `pgvector` casts to a `vector` when vectors arrive.
const MEMORY: &str = "
    CREATE TABLE IF NOT EXISTS episodes (
        seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
        id UUID PRIMARY KEY,
        trace UUID NOT NULL,
        node UUID,
        occurred_at TIMESTAMPTZ NOT NULL,
        content TEXT NOT NULL,
        scope TEXT NOT NULL DEFAULT 'personal',
        scope_name TEXT,
        consolidated_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS episodes_by_trace ON episodes (trace);
    CREATE TABLE IF NOT EXISTS facts (
        seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
        id UUID PRIMARY KEY,
        content TEXT NOT NULL,
        confidence REAL NOT NULL,
        embedding REAL[],
        superseded_by UUID,
        updated_at TIMESTAMPTZ NOT NULL,
        scope TEXT NOT NULL DEFAULT 'personal',
        scope_name TEXT,
        node UUID
    );
    CREATE TABLE IF NOT EXISTS sources (
        fact UUID NOT NULL REFERENCES facts (id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        episode UUID NOT NULL,
        PRIMARY KEY (fact, position)
    );
    CREATE INDEX IF NOT EXISTS sources_by_episode ON sources (episode);
    CREATE TABLE IF NOT EXISTS reinforcements (
        seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
        fact UUID NOT NULL REFERENCES facts (id) ON DELETE CASCADE,
        episode UUID NOT NULL,
        PRIMARY KEY (fact, episode)
    );
    CREATE INDEX IF NOT EXISTS reinforcements_by_episode ON reinforcements (episode);
";

/// The model that made each fact's embedding, added on October 26, 2026. A
/// vector with no model is read as no embedding.
const MODEL: &str = "ALTER TABLE facts ADD COLUMN IF NOT EXISTS embedding_model TEXT;";

/// The columns trust added on December 9, 2026, as `SQLite` adds them: an
/// episode's trust and author, and a fact's trust and the fact it contests.
/// An episode from before has no trust, which reads as untrusted until
/// [`Store::set_trust`] assesses it.
const TRUST: &str = "
    ALTER TABLE episodes ADD COLUMN IF NOT EXISTS trust TEXT;
    ALTER TABLE episodes ADD COLUMN IF NOT EXISTS author TEXT;
    ALTER TABLE facts ADD COLUMN IF NOT EXISTS trust TEXT;
    ALTER TABLE facts ADD COLUMN IF NOT EXISTS contests UUID;
";

/// The index on each fact's successor, added on December 12, 2026, so a
/// write finds the facts that point at one fact without reading every fact.
///
/// **It is no step**, as the `pgvector` column is none: a step raises the
/// schema's version, and a release that knows fewer steps refuses to open a
/// database past them. An index changes no row a release reads, so a store
/// adds it when it opens a database, under the write lock, and an older
/// release sharing the database keeps working.
const SUCCESSORS: &str = "CREATE INDEX IF NOT EXISTS facts_by_successor ON facts (superseded_by)";

/// The indexes on the columns writes and reads filter by, added on December
/// 12, 2026, and on open for the reason [`SUCCESSORS`] is: the facts that
/// contest one fact, the current facts of one embedding model, and the
/// episodes no pass has read.
const INDEXES: &[&str] = &[
    "CREATE INDEX IF NOT EXISTS facts_by_contest ON facts (contests)",
    "CREATE INDEX IF NOT EXISTS current_facts_by_model ON facts (embedding_model)
         WHERE superseded_by IS NULL",
    "CREATE INDEX IF NOT EXISTS pending_episodes ON episodes (id)
         WHERE consolidated_at IS NULL",
    // The words of each current fact, for [`Postgres::by_words`]: a
    // recall by words reads the facts that hold a word, never every fact.
    // Added on December 18, 2026.
    "CREATE INDEX IF NOT EXISTS current_facts_by_words ON facts
         USING GIN (to_tsvector('simple', content)) WHERE superseded_by IS NULL",
];

/// The contests past a fact's first, added on December 17, 2026. A fact's
/// `contests` column holds its first open contest; each further one is a row
/// here, and `Postgres::settle_pairs` promotes a row into the column when
/// the column's contest ends, so the column is set whenever any is open.
const CONTESTS: &str = "
    CREATE TABLE IF NOT EXISTS fact_contests (
        fact UUID NOT NULL REFERENCES facts (id) ON DELETE CASCADE,
        contested UUID NOT NULL REFERENCES facts (id) ON DELETE CASCADE,
        recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (fact, contested)
    );
    CREATE INDEX IF NOT EXISTS fact_contests_by_contested ON fact_contests (contested);
";

/// The schema, a step at a time. A released step is never edited, and a
/// change is a new step at the end.
///
/// The `pgvector` column is no step, because it exists only where the server
/// has the extension: [`Postgres::over`] adds it when it opens a database.
const STEPS: &[&str] = &[MEMORY, MODEL, TRUST, CONTESTS];

/// The columns a fact is read from. `SELECT *` would also read the generated
/// `vector` column, whose type a schema without `pgvector` does not have.
macro_rules! fact_columns {
    () => {
        "seq, id, content, confidence, embedding, embedding_model, superseded_by, updated_at,
         scope, scope_name, node, trust, contests"
    };
}

/// The columns an episode is read from, named so that a process keeps reading
/// while a newer one adds a column: Postgres refuses a prepared `SELECT *`
/// whose columns changed ("cached plan must not change result type").
macro_rules! episode_columns {
    () => {
        "seq, id, trace, content, occurred_at, scope, scope_name, node, trust, author"
    };
}

mod changes;
mod claims;
mod contests;
mod graph;
mod owners;
mod rows;
mod shared;
mod stored;
mod together;
mod vectors;
mod words;
mod write;

pub use changes::{Change, FACT_STATE};
pub use claims::{Adopted, Claim};
pub use contests::open_contests;
pub use graph::{Page, ReadTimes};
use rows::storage_error;
use shared::shared_marked;
use vectors::vectors;
use write::successors;

/// The most dimensions an HNSW index holds for a `vector`. A model with more
/// is scored by an exact scan of its rows.
const INDEXED: usize = 2000;

/// The name the schema's version is recorded under.
const COMPONENT: &str = "engram";

/// The high half of the advisory lock every write holds, as `SQLite`'s
/// `BEGIN IMMEDIATE` takes its write lock, so a lineage is read and changed
/// by one writer at a time. The low half is the oid of the store's schema,
/// so stores in different schemas of one database never wait on each other,
/// and two schemas never share a key.
const WRITE_LOCK: i64 = 0x656e_6772;

/// Takes the write lock of the schema `transaction` writes in, until it ends.
///
/// # Errors
///
/// [`Error::Storage`] where the transaction's `search_path` names no schema
/// that exists, since then there is nothing to lock and nothing to write.
async fn lock(database: &Database, transaction: &mut PgConnection) -> Result<()> {
    let key: Option<i64> = database
        .scalar(
            "SELECT key FROM (
                 SELECT ($1::bigint << 32) | oid::bigint AS key
                 FROM pg_namespace WHERE nspname = current_schema()
             ) AS named, LATERAL (SELECT pg_advisory_xact_lock(key)) AS held",
        )
        .bind(WRITE_LOCK)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(storage_error)?;
    key.map(drop).ok_or_else(|| {
        Error::Storage("the connection's search_path names no schema to write in".to_owned())
    })
}

/// How a Postgres store scores vectors, as it chose when it opened.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Vectors {
    /// With `pgvector`, installed in the schema this names.
    Pgvector(String),
    /// In Rust, over the `real[]` column, where the server lacks `pgvector`
    /// or the role may not create it.
    Rust,
}

/// Memory in a Postgres database.
///
/// [`Postgres::open`] takes a `postgres://` URL, and
/// [`fusion_cortex_core::storage`] says how it reads one, with the setting for
/// a transaction-mode pooler. [`Postgres::vectors`] says how it scores
/// vectors.
#[derive(Clone, Debug)]
pub struct Postgres {
    database: Database,
    /// The HNSW indexes this store has made or found, by name, so each is
    /// created once, shared by its clones.
    indexed: Arc<Mutex<HashSet<String>>>,
    /// Whether `pgvector` filters inside its index scan, which 0.8 added, so
    /// a search confined to some scopes still finds as many facts as asked.
    iterative: bool,
    vectors: Vectors,
    /// Turns to write, shared by the store's clones. A writer takes one
    /// before it takes a connection, so writers queued behind a slow one
    /// wait here, holding nothing, and never take every connection of a pool
    /// other schemas share.
    turns: Arc<tokio::sync::Semaphore>,
    /// Whether the store holds an organization's shared memory: see
    /// [`Postgres::shared`].
    shared: bool,
    /// The consolidation worker this handle writes for, whose live lease
    /// every consolidating write checks: see [`Postgres::fenced`].
    worker: Option<String>,
}

/// How many of one store's writers may hold a connection at once, unless
/// [`Postgres::writers`] sets another number. They write one at a time under
/// the schema's lock, so more would only wait on it, each holding a
/// connection.
pub const WRITERS: usize = 2;

/// A transaction that holds the schema's write lock and one of the store's
/// turns to write, until it commits or is dropped.
struct Writing {
    transaction: sqlx::Transaction<'static, sqlx::Postgres>,
    _turn: tokio::sync::OwnedSemaphorePermit,
}

impl Writing {
    async fn commit(self) -> std::result::Result<(), sqlx::Error> {
        self.transaction.commit().await
    }

    #[cfg(test)]
    async fn rollback(self) -> std::result::Result<(), sqlx::Error> {
        self.transaction.rollback().await
    }
}

impl std::ops::Deref for Writing {
    type Target = PgConnection;

    fn deref(&self) -> &PgConnection {
        &self.transaction
    }
}

impl std::ops::DerefMut for Writing {
    fn deref_mut(&mut self) -> &mut PgConnection {
        &mut self.transaction
    }
}

impl Postgres {
    /// Connects to the database `url` names, creating the tables or bringing
    /// them up to date.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if `url` is not a `postgres://` URL, or the database
    /// refuses the connection or the schema.
    pub async fn open(url: &str) -> Result<Self> {
        match storage::Location::parse(url)? {
            storage::Location::Postgres(location) => Self::connect(&location).await,
            _ => Err(Error::Storage(
                "a Postgres store needs a postgres:// URL".into(),
            )),
        }
    }

    /// Connects to the database `location` names, creating the tables or
    /// bringing them up to date.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database refuses the connection or the
    /// schema.
    pub async fn connect(location: &storage::Postgres) -> Result<Self> {
        Self::over(Database::connect(location).await?).await
    }

    /// A store over `database`, whose tables it creates or brings up to date,
    /// scoring vectors with `pgvector` where it can.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database refuses the schema.
    pub async fn over(database: Database) -> Result<Self> {
        Self::opened(database, true).await
    }

    /// A store that scores vectors in Rust on a server that has `pgvector`,
    /// so one database runs both paths.
    #[cfg(test)]
    pub(crate) async fn scoring_in_rust(location: &storage::Postgres) -> Result<Self> {
        Self::opened(Database::connect(location).await?, false).await
    }

    async fn opened(database: Database, pgvector: bool) -> Result<Self> {
        database.migrate(COMPONENT, STEPS).await?;
        successors(&database).await?;
        let (vectors, iterative) = vectors(&database, pgvector).await?;
        let store = Self {
            database,
            indexed: Arc::new(Mutex::new(HashSet::new())),
            iterative,
            vectors,
            turns: Arc::new(tokio::sync::Semaphore::new(WRITERS)),
            shared: false,
            worker: None,
        };
        // A schema that was opened shared once is shared for every handle,
        // so a deletion job or an admin tool keeps its rules and its log.
        // Only Cortex's own record says so, never a table's name.
        let mut transaction = store.database.begin().await?;
        let marked = shared_marked(&store.database, &mut transaction).await?;
        transaction.commit().await.map_err(storage_error)?;
        if marked {
            store.shared().await
        } else {
            Ok(store)
        }
    }

    fn held(&self, index: &str) -> Result<bool> {
        Ok(self
            .indexed
            .lock()
            .map_err(|_| Error::Storage("a thread panicked while it held the index list".into()))?
            .contains(index))
    }

    /// Records an index once the transaction that made it has committed.
    fn made(&self, index: Option<String>) -> Result<()> {
        if let Some(index) = index {
            self.indexed
                .lock()
                .map_err(|_| {
                    Error::Storage("a thread panicked while it held the index list".into())
                })?
                .insert(index);
        }
        Ok(())
    }

    /// A transaction that holds the write lock, once this store's turn to
    /// write comes. A store held to a schema waits for its turn at most as
    /// long as it waits for a lock, and then fails rather than queue.
    async fn write(&self) -> Result<Writing> {
        let waiting = Arc::clone(&self.turns).acquire_owned();
        let turn = match self.database.lock_wait() {
            Some(wait) => tokio::time::timeout(wait, waiting).await.map_err(|_| {
                Error::Busy(format!(
                    "the store's writers are all busy after {} ms; try again",
                    wait.as_millis()
                ))
            })?,
            None => waiting.await,
        }
        .map_err(storage_error)?;
        let mut transaction = self.database.begin().await?;
        lock(&self.database, &mut transaction).await?;
        Ok(Writing {
            transaction,
            _turn: turn,
        })
    }

    /// The same store, letting at most `most` of its writers hold a
    /// connection at once (at least one). The turns belong to this value and
    /// its later clones, so a service keeps one store for each schema and
    /// clones it, rather than opening one for each request.
    #[must_use]
    pub fn writers(mut self, most: usize) -> Self {
        self.turns = Arc::new(tokio::sync::Semaphore::new(most.max(1)));
        self
    }
}

/// What [`Postgres::index_changes_by_time`] found.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Indexed {
    /// The index was there and valid.
    Already,
    /// It was built now, after dropping one a failed build left invalid
    /// where there was one.
    Built,
    /// Another connection holds the build's lock, and builds it.
    Busy,
}

#[cfg(test)]
mod tests;

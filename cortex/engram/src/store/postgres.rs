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
    collections::{HashMap, HashSet},
    sync::{Arc, Mutex},
};

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use fusion_cortex_core::{embed::Embedding, postgres::Database, storage, Error, Id, Result};
use sqlx::{postgres::PgRow, PgConnection, Row};

use super::{Derived, Store};
use crate::{
    graph::{Graph, Reading},
    Episode, Fact, Scope, Trust,
};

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

/// The schema, a step at a time. A released step is never edited, and a
/// change is a new step at the end.
///
/// The `pgvector` column is no step, because it exists only where the server
/// has the extension: [`Postgres::over`] adds it when it opens a database.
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

const STEPS: &[&str] = &[MEMORY, MODEL, TRUST, CONTESTS];

/// The most facts [`Postgres::by_words`] ranks, and the most any one word
/// gives it, so a word most facts hold costs no more than this many.
pub const MATCHED: i64 = 1_000;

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

/// Several changes to a store that all happen or none do, from
/// [`Postgres::together`]: a host that keeps rows of its own beside the
/// store's, in the same schema, changes both here. It lends the transaction
/// for the host's own statements, and dropped before
/// [`Together::finish`] it leaves everything as it was.
pub struct Together {
    store: Postgres,
    writing: Writing,
}

impl Together {
    /// Records `episodes`, in their order, as [`Store::record`] records one.
    ///
    /// # Errors
    ///
    /// As [`Store::record`]. Nothing written here can be finished after an
    /// error from the database.
    pub async fn record(&mut self, episodes: &[Episode]) -> Result<()> {
        if episodes.is_empty() {
            return Ok(());
        }
        for episode in episodes {
            self.store.recordable(episode)?;
        }
        self.store.record_in(&mut self.writing, episodes).await
    }

    /// Those of `episodes` the store holds, in the order they were recorded.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn holds(&mut self, episodes: &[Id]) -> Result<Vec<Id>> {
        let store = self.store.clone();
        let held: Vec<uuid::Uuid> = store
            .database
            .scalar("SELECT id FROM episodes WHERE id = ANY($1::uuid[]) ORDER BY seq")
            .bind(uuids(episodes))
            .fetch_all(&mut **self)
            .await
            .map_err(storage_error)?;
        Ok(held.into_iter().map(Id).collect())
    }

    /// Forgets each of `episodes`, and every fact that rests on them alone,
    /// as [`Store::forget_episode`] forgets one. Returns the ids removed. An
    /// episode the store does not hold is passed over.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn forget(&mut self, episodes: &[Id]) -> Result<Vec<Id>> {
        let held = uuids(&self.holds(episodes).await?);
        if held.is_empty() {
            return Ok(Vec::new());
        }
        let store = self.store.clone();
        store.forget_in(&mut *self, held).await
    }

    /// As [`Together::forget`], and forgets every fact a source wrote that
    /// no source's text supports after, whatever confirmations it kept, as
    /// [`Postgres::drop_quoted`] does.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn forget_quoted(&mut self, episodes: &[Id]) -> Result<Vec<Id>> {
        let store = self.store.clone();
        let held = uuids(&self.holds(episodes).await?);
        if held.is_empty() {
            return Ok(Vec::new());
        }
        let resting: Vec<uuid::Uuid> = store
            .database
            .scalar("SELECT DISTINCT fact FROM sources WHERE episode = ANY($1::uuid[])")
            .bind(&held)
            .fetch_all(&mut **self)
            .await
            .map_err(storage_error)?;
        let mut gone = store.forget_in(&mut *self, held).await?;
        if store.shared {
            for fact in store.orphans(&mut *self, &resting).await? {
                if store.delete_in(&mut *self, Id(fact)).await? {
                    gone.push(Id(fact));
                }
            }
        }
        Ok(gone)
    }

    /// Sets an episode's trust, as [`Store::set_trust`] does. Returns whether
    /// the store holds the episode.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn set_trust(&mut self, episode: Id, trust: Trust) -> Result<bool> {
        let store = self.store.clone();
        store.set_trust_in(&mut *self, episode, trust).await
    }

    /// Makes every change here at once.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn finish(self) -> Result<()> {
        self.writing.commit().await.map_err(storage_error)
    }
}

impl std::ops::Deref for Together {
    type Target = PgConnection;

    fn deref(&self) -> &PgConnection {
        &self.writing
    }
}

impl std::ops::DerefMut for Together {
    fn deref_mut(&mut self) -> &mut PgConnection {
        &mut self.writing
    }
}

fn storage_error(error: impl std::fmt::Display + 'static) -> Error {
    fusion_cortex_core::postgres::storage_error(error)
}

/// The scope a row's `scope` and `scope_name` columns hold.
fn scope(row: &PgRow) -> Result<Scope> {
    let kind: String = row.try_get("scope").map_err(storage_error)?;
    let name: Option<String> = row.try_get("scope_name").map_err(storage_error)?;
    Scope::parts(&kind, name.as_deref())
        .ok_or_else(|| Error::Storage(format!("{kind} {name:?} is not a scope")))
}

/// The trust a row's `trust` column holds, where it holds one.
fn trust(row: &PgRow) -> Result<Option<Trust>> {
    let text: Option<String> = row.try_get("trust").map_err(storage_error)?;
    text.map(|text| {
        Trust::parse(&text).ok_or_else(|| Error::Storage(format!("{text} is not a trust")))
    })
    .transpose()
}

fn episode(row: &PgRow) -> Result<Episode> {
    let node: Option<uuid::Uuid> = row.try_get("node").map_err(storage_error)?;
    Ok(Episode {
        content: row.try_get("content").map_err(storage_error)?,
        id: Id(row.try_get("id").map_err(storage_error)?),
        node: node.map(Id),
        occurred_at: row.try_get("occurred_at").map_err(storage_error)?,
        scope: scope(row)?,
        trace_id: Id(row.try_get("trace").map_err(storage_error)?),
        trust: trust(row)?.unwrap_or_default(),
        author: row.try_get("author").map_err(storage_error)?,
    })
}

fn uuids(ids: &[Id]) -> Vec<uuid::Uuid> {
    ids.iter().map(|id| id.0).collect()
}

/// `name` as a quoted SQL identifier.
fn identifier(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// `extra` as a statement of a graph's batch, with `shown`, the episodes the
/// graph holds, beside `chain`'s tables: those `readable` reads that a read
/// not `capped` holds, or that the kept facts `reached`.
fn shown(chain: &str, readable: &str, capped: &str, reached: &str, extra: &str) -> String {
    let shown = format!(
        "shown AS (
             SELECT id FROM episodes WHERE {readable} AND (NOT {capped} OR {reached})
         )"
    );
    if chain.is_empty() {
        format!("WITH {shown} {extra}")
    } else {
        format!("{chain}, {shown} {extra}")
    }
}

/// The scopes `reading` reads, as a condition on `table`'s columns, named
/// by the table, since the change log has scope columns of its own.
fn readable_in(reading: &Reading, table: &str) -> Result<String> {
    if reading.every {
        return Ok("TRUE".to_owned());
    }
    if reading.scopes.is_empty() {
        return Ok("FALSE".to_owned());
    }
    let mut each = Vec::new();
    for scope in &reading.scopes {
        let name = match scope.name() {
            Some(name) => literal(name)?,
            None => "NULL".to_owned(),
        };
        each.push(format!(
            "({table}.scope = {} AND {table}.scope_name IS NOT DISTINCT FROM {name})",
            literal(scope.kind())?
        ));
    }
    Ok(format!("({})", each.join(" OR ")))
}

/// `text` as a quoted SQL string. Postgres refuses the NUL character in text,
/// so a model named with one is refused here.
fn literal(text: &str) -> Result<String> {
    if text.contains('\0') {
        return Err(Error::Storage(
            "a model name holds the NUL character, which Postgres refuses".into(),
        ));
    }
    // An escape string, so a backslash reads as itself whatever
    // `standard_conforming_strings` a role or database sets.
    Ok(format!(
        "E'{}'",
        text.replace('\\', "\\\\").replace('\'', "''")
    ))
}

/// The name of the HNSW index for one model at one length: a 64-bit FNV-1a
/// hash of the two, so any model name makes a short identifier.
fn index_name(model: &str, dimensions: usize) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in model.bytes().chain(dimensions.to_le_bytes()) {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("facts_embedding_{hash:016x}")
}

/// Adds [`SUCCESSORS`] and [`INDEXES`] where the schema lacks them, under
/// the write lock. It reads which exist first, so an open that finds them all
/// runs no DDL: `CREATE INDEX` locks its table against writes and needs the
/// role to own it, even when the index exists.
async fn successors(database: &Database) -> Result<()> {
    let wanted: Vec<(&str, &str)> = std::iter::once(SUCCESSORS)
        .chain(INDEXES.iter().copied())
        .map(|sql| (created_index(sql), sql))
        .collect();
    let names: Vec<&str> = wanted.iter().map(|(name, _)| *name).collect();
    let mut transaction = database.begin().await?;
    let held: Vec<String> = database
        .scalar(
            "SELECT indexname::text FROM pg_indexes
             WHERE schemaname = current_schema() AND indexname = ANY($1::text[])",
        )
        .bind(&names)
        .fetch_all(&mut *transaction)
        .await
        .map_err(storage_error)?;
    let missing: Vec<&str> = wanted
        .iter()
        .filter(|(name, _)| !held.iter().any(|held| held == name))
        .map(|(_, sql)| *sql)
        .collect();
    if !missing.is_empty() {
        lock(database, &mut transaction).await?;
        for sql in missing {
            database
                .query(sql)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
    }
    transaction.commit().await.map_err(storage_error)
}

/// The name a `CREATE INDEX IF NOT EXISTS <name> ON ...` statement gives.
fn created_index(sql: &str) -> &str {
    sql.split_whitespace().nth(5).unwrap_or_default()
}

/// Decides how the store at `database` scores vectors, under the write lock:
/// with `pgvector` where the schema has its column already, or where
/// `pgvector` is wanted and the extension is installed or can be created,
/// and in Rust otherwise. Also says whether the extension filters inside its
/// index scan.
///
/// **A store held to one schema never creates the extension.** Its
/// `search_path` names that schema alone, so the extension would land there,
/// and every other schema in the database would then depend on one
/// organization's schema, and lose its vectors when that schema is dropped.
/// It uses the extension where it is installed already, in a schema its role
/// may use, and says so where its role may not.
async fn vectors(database: &Database, pgvector: bool) -> Result<(Vectors, bool)> {
    let mut transaction = database.begin().await?;
    lock(database, &mut transaction).await?;
    let column: bool = database
        .scalar(
            "SELECT EXISTS (
                 SELECT 1 FROM information_schema.columns
                 WHERE table_schema = current_schema()
                   AND table_name = 'facts' AND column_name = 'embedding_vector'
             )",
        )
        .fetch_one(&mut *transaction)
        .await
        .map_err(storage_error)?;
    let mut installed = extension(database, &mut transaction).await?;
    if !column && pgvector && installed.is_none() && database.schema().is_none() {
        let available: bool = database
            .scalar("SELECT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector')")
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if available {
            // A role without the privilege to create it is refused, and the
            // savepoint keeps the refusal from ending the transaction.
            let mut attempt = sqlx::Connection::begin(&mut *transaction)
                .await
                .map_err(storage_error)?;
            match sqlx::raw_sql("CREATE EXTENSION IF NOT EXISTS vector")
                .execute(&mut *attempt)
                .await
            {
                Ok(_) => attempt.commit().await.map_err(storage_error)?,
                Err(_) => attempt.rollback().await.map_err(storage_error)?,
            }
            installed = extension(database, &mut transaction).await?;
        }
    }
    if let (Some((schema, _)), Some(within)) = (&installed, database.schema()) {
        if column || pgvector {
            let usable: bool = database
                .scalar("SELECT has_schema_privilege($1, 'USAGE')")
                .bind(schema)
                .fetch_one(&mut *transaction)
                .await
                .map_err(storage_error)?;
            if !usable {
                return Err(Error::Storage(format!(
                    "pgvector is installed in the schema {schema}, which the role for {within} \
                     may not use: grant it USAGE on {schema}"
                )));
            }
        }
    }
    let chosen = match installed {
        Some((schema, version)) if column || pgvector => {
            if !column {
                let quoted = identifier(&schema);
                sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                    "ALTER TABLE facts ADD COLUMN IF NOT EXISTS embedding_vector {quoted}.vector
                     GENERATED ALWAYS AS (
                         CASE WHEN cardinality(embedding) > 0 THEN embedding::{quoted}.vector END
                     ) STORED"
                )))
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
            }
            (Vectors::Pgvector(schema), iterative(&version))
        }
        _ => (Vectors::Rust, false),
    };
    transaction.commit().await.map_err(storage_error)?;
    Ok(chosen)
}

/// The schema `pgvector` is installed in, and its version, where it is.
async fn extension(
    database: &Database,
    connection: &mut PgConnection,
) -> Result<Option<(String, String)>> {
    let row = database
        .query(
            "SELECT namespace.nspname AS schema, extension.extversion AS version
             FROM pg_extension extension
             JOIN pg_namespace namespace ON namespace.oid = extension.extnamespace
             WHERE extension.extname = 'vector'",
        )
        .fetch_optional(&mut *connection)
        .await
        .map_err(storage_error)?;
    row.map(|row| {
        Ok((
            row.try_get("schema").map_err(storage_error)?,
            row.try_get("version").map_err(storage_error)?,
        ))
    })
    .transpose()
}

/// Whether `pgvector` at `version` filters inside its index scan, which 0.8.0
/// added.
fn iterative(version: &str) -> bool {
    let mut parts = version
        .split('.')
        .map(|part| part.parse::<u32>().unwrap_or(0));
    let major = parts.next().unwrap_or(0);
    let minor = parts.next().unwrap_or(0);
    (major, minor) >= (0, 8)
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

    /// How this store scores vectors.
    #[must_use]
    pub fn vectors(&self) -> &Vectors {
        &self.vectors
    }

    /// Creates the HNSW index for `embedding`'s model and length, where it
    /// is missing, so `nearest` for that model orders by the index. The
    /// index is partial, over that model's rows, and casts the column to the
    /// model's length, which an HNSW index needs.
    async fn index(
        &self,
        connection: &mut PgConnection,
        embedding: &Embedding,
    ) -> Result<Option<String>> {
        let Vectors::Pgvector(schema) = &self.vectors else {
            return Ok(None);
        };
        let dimensions = embedding.values.len();
        if dimensions > INDEXED {
            return Ok(None);
        }
        let name = index_name(&embedding.model, dimensions);
        if self.held(&name)? {
            return Ok(None);
        }
        let schema = identifier(schema);
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "CREATE INDEX IF NOT EXISTS {name} ON facts
             USING hnsw ((embedding_vector::{schema}.vector({dimensions})) {schema}.vector_cosine_ops)
             WHERE embedding_model = {model} AND {schema}.vector_dims(embedding_vector) = {dimensions}",
            model = literal(&embedding.model)?,
        )))
        .execute(&mut *connection)
        .await
        .map_err(storage_error)?;
        Ok(Some(name))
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

    /// The facts embedded by `query`'s model, ordered by `<=>`.
    async fn nearest_by_pgvector(
        &self,
        schema: &str,
        query: &Embedding,
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<(Fact, f32)>> {
        let schema = identifier(schema);
        let dimensions = query.values.len();
        // The model and length are written into the statement, so the
        // planner matches it with the partial index for them.
        let sql = format!(
            concat!(
                "SELECT ",
                fact_columns!(),
                ", (embedding_vector::{schema}.vector({dimensions}))
                     OPERATOR({schema}.<=>) $1::real[]::{schema}.vector({dimensions}) AS distance
                 FROM facts
                 WHERE superseded_by IS NULL
                   AND embedding_model = {model}
                   AND {schema}.vector_dims(embedding_vector) = {dimensions}
                   AND EXISTS (
                       SELECT 1 FROM unnest($2::text[], $3::text[]) AS readable (kind, name)
                       WHERE readable.kind = facts.scope
                         AND readable.name IS NOT DISTINCT FROM facts.scope_name
                   )
                 ORDER BY distance
                 LIMIT $4"
            ),
            dimensions = dimensions,
            model = literal(&query.model)?,
            schema = schema,
        );
        let mut transaction = self.database.snapshot().await?;
        if self.iterative {
            sqlx::raw_sql("SET LOCAL hnsw.iterative_scan = strict_order")
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        let rows = self
            .database
            .query(sqlx::AssertSqlSafe(sql))
            .bind(&query.values)
            .bind(scopes.iter().map(Scope::kind).collect::<Vec<_>>())
            .bind(scopes.iter().map(Scope::name).collect::<Vec<_>>())
            .bind(i64::try_from(most).unwrap_or(i64::MAX))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let distances: Vec<f64> = rows
            .iter()
            .map(|row| row.try_get("distance").map_err(storage_error))
            .collect::<Result<_>>()?;
        let facts = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        #[expect(
            clippy::cast_possible_truncation,
            reason = "a cosine, from -1 to 1, which an f32 holds"
        )]
        let ranked = facts
            .into_iter()
            .zip(distances)
            .map(|(fact, distance)| (fact, (1.0 - distance) as f32))
            .collect();
        Ok(ranked)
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

    /// Each contest past a fact's first: the fact, and the fact it
    /// contests.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn further_contests(&self) -> Result<Vec<(Id, Id)>> {
        let mut transaction = self.database.begin().await?;
        let pairs = self
            .database
            .query("SELECT fact, contested FROM fact_contests ORDER BY recorded_at, fact")
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?
            .iter()
            .map(|row| -> Result<(Id, Id)> {
                Ok((
                    Id(row.try_get("fact").map_err(storage_error)?),
                    Id(row.try_get("contested").map_err(storage_error)?),
                ))
            })
            .collect::<Result<Vec<_>>>()?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(pairs)
    }

    /// [`Postgres::facts_in_contest`], with the owner of each fact that has
    /// one, read in one batch.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn facts_in_contest_owned(&self) -> Result<(Vec<Fact>, HashMap<Id, String>)> {
        // The facts in contest, and the current head of each one's chain: a
        // contest of a replaced fact follows its chain to what stands.
        let chosen = "WITH RECURSIVE named AS (
            SELECT unnest(ARRAY[f.id, f.contests]) AS id FROM facts f
                WHERE f.contests IS NOT NULL AND f.superseded_by IS NULL
            UNION SELECT unnest(ARRAY[fc.fact, fc.contested]) FROM fact_contests fc
                JOIN facts f ON f.id = fc.fact WHERE f.superseded_by IS NULL
        ),
        walk (start, id, next, depth) AS (
            SELECT id, id, superseded_by, 0 FROM facts WHERE id IN (SELECT id FROM named)
            UNION ALL
            SELECT walk.start, f.id, f.superseded_by, walk.depth + 1
                FROM walk JOIN facts f ON f.id = walk.next WHERE walk.depth < 100
        ),
        chosen AS (SELECT id FROM named UNION SELECT id FROM walk WHERE next IS NULL)";
        let [facts, sources, reinforcements] = self.fact_statements(chosen, true);
        let heads = format!("{chosen} SELECT start, id FROM walk WHERE next IS NULL");
        let sets = self
            .answers(&[facts, sources, reinforcements, heads])
            .await?;
        let (mut facts, owners) = self.facts_answered(&sets)?;
        let mut head = HashMap::new();
        for row in &sets[3] {
            let start: uuid::Uuid = row.try_get("start").map_err(storage_error)?;
            let id: uuid::Uuid = row.try_get("id").map_err(storage_error)?;
            head.insert(start, id);
        }
        for fact in &mut facts {
            if let Some(contested) = fact.contests {
                if let Some(&current) = head.get(&contested.0) {
                    if current != fact.id.0 {
                        fact.contests = Some(Id(current));
                    }
                }
            }
        }
        Ok((facts, owners))
    }

    /// Every current fact in an open contest, as the one that contests or
    /// the one contested, read in one snapshot. A contest counts only where
    /// the fact that makes it is current: a replaced fact contests nothing.
    ///
    /// **A contest follows the contested fact's chain** (as the store keeps
    /// it: a third fact's contest of a replaced fact stays): the current
    /// version is read in its place, and the contesting fact's `contests`
    /// column names that version, so a reader pairs the two that stand. A
    /// contest kept as a row is shown when it takes the column.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn facts_in_contest(&self) -> Result<Vec<Fact>> {
        Ok(self.facts_in_contest_owned().await?.0)
    }

    /// The current facts in `scopes` that hold any of `words`, at most
    /// `most`, the facts that hold the most of them, and the rarest, first.
    ///
    /// **The words are matched whole, in any case, through the word index**,
    /// and at most [`MATCHED`] facts are ranked, so the read's cost stays
    /// bounded however large memory grows. **The rarest word's facts are
    /// taken first**, then the next rarest's, each word's newest first: the
    /// newest facts that hold any word would leave out an old answer
    /// wherever a common word is asked with a rare one. Where at most
    /// [`MATCHED`] facts hold a word, every one is ranked. Each word must be
    /// letters and digits alone, as Recall's word ranking splits a question:
    /// anything else is left out, so no word is read as an operator. A caller
    /// ranks what this returns by its own measure.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn by_words(
        &self,
        words: &[String],
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<Fact>> {
        self.matching(words, false, scopes, most).await
    }

    /// The current facts in `scopes` holding a word that starts with one of
    /// `stems`, as [`Postgres::by_words`] finds whole words: so `merg` finds
    /// a fact that says `merged`. A stem of fewer than four letters is
    /// matched whole. A caller ranks what this returns.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn by_stems(
        &self,
        stems: &[String],
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<Fact>> {
        self.matching(stems, true, scopes, most).await
    }

    async fn matching(
        &self,
        words: &[String],
        prefix: bool,
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<Fact>> {
        let words = words
            .iter()
            .filter(|word| !word.is_empty() && word.chars().all(char::is_alphanumeric))
            // A stem shorter than four letters is matched whole: as a
            // prefix it would find almost every word.
            .map(|word| {
                let prefixed = prefix && word.chars().count() >= 4;
                format!(
                    "'{}'{}",
                    word.to_lowercase(),
                    if prefixed { ":*" } else { "" }
                )
            })
            .collect::<Vec<_>>();
        if words.is_empty() || most == 0 || scopes.is_empty() {
            return Ok(Vec::new());
        }
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(concat!(
                "SELECT ",
                fact_columns!(),
                // A word gives at most `MATCHED` facts, so two that reach it
                // look as rare as each other: the one whose facts reach
                // further back is the rarer.
                " FROM facts, to_tsquery('simple', array_to_string($1::text[], ' | ')) AS asked
                 WHERE seq IN (
                     WITH holding AS MATERIALIZED (
                         SELECT word, held.seq
                         FROM (SELECT DISTINCT unnest($1::text[]) AS word) AS words,
                         LATERAL (
                             SELECT seq FROM facts
                             WHERE superseded_by IS NULL
                               AND to_tsvector('simple', content) @@ to_tsquery('simple', word)
                               AND EXISTS (
                                   SELECT 1 FROM unnest($2::text[], $3::text[]) AS readable (kind, name)
                                   WHERE readable.kind = facts.scope
                                     AND readable.name IS NOT DISTINCT FROM facts.scope_name
                               )
                             ORDER BY seq DESC
                             LIMIT $5
                         ) AS held
                     ), rarity AS (
                         SELECT word, row_number() OVER (ORDER BY count(*), min(seq), word) AS place
                         FROM holding GROUP BY word
                     )
                     SELECT seq FROM holding JOIN rarity USING (word)
                     GROUP BY seq
                     ORDER BY min(place), seq DESC
                     LIMIT $5
                 )
                 ORDER BY ts_rank_cd(to_tsvector('simple', content), asked) DESC, seq DESC
                 LIMIT $4"
            ))
            .bind(&words)
            .bind(scopes.iter().map(Scope::kind).collect::<Vec<_>>())
            .bind(scopes.iter().map(Scope::name).collect::<Vec<_>>())
            .bind(i64::try_from(most).unwrap_or(i64::MAX))
            .bind(MATCHED)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let facts = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(facts)
    }

    /// For each of `facts`, the facts on the other side of its open
    /// contests: those it contests and those that contest it, in a column or
    /// a row. A contest counts only where the fact that makes it is current,
    /// as [`Postgres::facts_in_contest`] counts it. A fact in no contest is
    /// not in the map.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn contests_of(&self, facts: &[Id]) -> Result<HashMap<Id, Vec<Id>>> {
        let mut found: HashMap<Id, Vec<Id>> = HashMap::new();
        if facts.is_empty() {
            return Ok(found);
        }
        let ids: Vec<uuid::Uuid> = facts.iter().map(|fact| fact.0).collect();
        let mut transaction = self.database.begin().await?;
        let rows = self
            .database
            .query(
                "SELECT f.id AS fact, f.contests AS contested FROM facts f
                     WHERE f.superseded_by IS NULL AND f.contests IS NOT NULL
                       AND (f.id = ANY($1::uuid[]) OR f.contests = ANY($1::uuid[]))
                 UNION
                 SELECT fc.fact, fc.contested FROM fact_contests fc
                     JOIN facts f ON f.id = fc.fact
                     WHERE f.superseded_by IS NULL
                       AND (fc.fact = ANY($1::uuid[]) OR fc.contested = ANY($1::uuid[]))",
            )
            .bind(&ids)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        for row in rows {
            let fact = Id(row.try_get("fact").map_err(storage_error)?);
            let contested = Id(row.try_get("contested").map_err(storage_error)?);
            for (one, other) in [(fact, contested), (contested, fact)] {
                if facts.contains(&one) {
                    let others = found.entry(one).or_default();
                    if !others.contains(&other) {
                        others.push(other);
                    }
                }
            }
        }
        Ok(found)
    }

    /// The graph `reading` reads with only the newest `most` current
    /// facts, what they replaced, and the episodes those rest on or were
    /// said again in, read from the database alone; and how many current
    /// facts the reading holds in all. A map asks for this, so its read
    /// stays the same size however much memory holds.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn graph_newest(&self, reading: &Reading, most: usize) -> Result<(Graph, usize)> {
        let (graph, total, ..) = self.graph_read(reading, Some(most), None).await?;
        Ok((graph, total))
    }

    /// The graph `reading` reads, of every fact or of the newest `most`
    /// current ones as [`Postgres::graph_newest`] reads them, with how many
    /// current facts it holds in all, and the rows `extra` selects in the
    /// same batch and snapshot. `extra` is a `SELECT` that may name `shown`,
    /// a table of the ids of the episodes the graph holds, so a reader of
    /// its own tables beside the store's adds no round trip. With them
    /// comes how long each step of the read took.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails, `extra` among it.
    pub async fn graph_with(
        &self,
        reading: &Reading,
        most: Option<usize>,
        extra: &str,
    ) -> Result<(Graph, usize, Vec<PgRow>, ReadTimes)> {
        self.graph_read(reading, most, Some(extra)).await
    }

    /// How many facts, replaced ones among them, and episodes a graph of
    /// `reading` would hold, counted only as far as `most` of each, so a read
    /// too large to send is known without reading it.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store cannot be read.
    pub async fn graph_size(&self, reading: &Reading, most: usize) -> Result<usize> {
        let facts = readable_in(reading, "facts")?;
        let episodes = readable_in(reading, "episodes")?;
        let counted = format!(
            "SELECT (SELECT count(*) FROM (SELECT 1 FROM facts WHERE {facts} LIMIT {most}) f)
                  + (SELECT count(*) FROM (SELECT 1 FROM episodes WHERE {episodes} LIMIT {most}) e)
                 AS held"
        );
        let sets = self.answers(&[counted]).await?;
        let held: i64 = sets[0]
            .first()
            .map_or(Ok(0), |row| row.try_get("held").map_err(storage_error))?;
        Ok(usize::try_from(held).unwrap_or(usize::MAX))
    }

    /// The statements of [`Postgres::graph_read`]'s batch, in the order it
    /// reads their answers.
    fn graph_batch(
        &self,
        reading: &Reading,
        most: Option<usize>,
        extra: Option<&str>,
    ) -> Result<Vec<String>> {
        let readable = readable_in(reading, "facts")?;
        let readable_episodes = readable_in(reading, "episodes")?;
        // Where the read is capped, the newest current facts, by id, which
        // is the order they were made, and every fact each replaced, as far
        // back as it goes; and the facts and episodes those reach. A read of
        // every fact, or one with no more than `most`, reads them all.
        let readable_older = readable_in(reading, "older")?;
        let readable_rival = readable_in(reading, "rival")?;
        let (chain, capped, held, reached) = match most {
            // The facts that contest a kept one are read too, so a kept fact
            // is marked contested as it was when every fact was read; the
            // graph drops them after, as it drops every older current fact.
            Some(most) => (
                format!(
                    "WITH RECURSIVE kept AS (
                         SELECT id FROM facts WHERE superseded_by IS NULL AND {readable}
                         ORDER BY id DESC LIMIT {most}
                     ), chain AS (
                         SELECT id FROM kept
                         UNION SELECT older.id FROM facts older
                             JOIN chain ON older.superseded_by = chain.id
                             WHERE {readable_older}
                     ), rivals AS (
                         SELECT rival.id FROM facts rival
                         WHERE {readable_rival} AND (
                             rival.contests IN (SELECT id FROM chain)
                             OR rival.id IN (
                                 SELECT fact FROM fact_contests
                                 WHERE contested IN (SELECT id FROM chain)
                             )
                         )
                     )"
                ),
                format!(
                    "((SELECT count(*) FROM facts WHERE superseded_by IS NULL AND {readable}) > {most})"
                ),
                "(facts.id IN (SELECT id FROM chain) OR facts.id IN (SELECT id FROM rivals))"
                    .to_owned(),
                "id IN (
                     SELECT episode FROM sources WHERE fact IN (SELECT id FROM chain)
                     UNION SELECT episode FROM reinforcements WHERE fact IN (SELECT id FROM chain)
                 )"
                .to_owned(),
            ),
            None => (String::new(), "FALSE".to_owned(), "TRUE".to_owned(), "TRUE".to_owned()),
        };
        let held = format!("(NOT {capped} OR {held})");
        let owner = if self.shared { ", owner" } else { "" };
        let summary = crate::graph::SUMMARY;
        let mut batch = vec![
            format!(
                "{chain} SELECT seq, id, content, confidence, NULL::real[] AS embedding,
                     NULL::text AS embedding_model, superseded_by, updated_at, scope,
                     scope_name, node, trust, contests{owner}
                 FROM facts WHERE {readable} AND {held} ORDER BY seq"
            ),
            format!(
                "{chain} SELECT sources.fact, sources.episode
                 FROM sources JOIN facts ON facts.id = sources.fact
                 WHERE {readable} AND {held} ORDER BY sources.fact, sources.position"
            ),
            format!(
                "{chain} SELECT reinforcements.fact, reinforcements.episode
                 FROM reinforcements JOIN facts ON facts.id = reinforcements.fact
                 WHERE {readable} AND {held} ORDER BY reinforcements.seq"
            ),
            format!(
                "{chain} SELECT id, trace, node, occurred_at, left(content, {summary}) AS content,
                     scope, scope_name, trust, author
                 FROM episodes
                 WHERE {readable_episodes} AND (NOT {capped} OR {reached})
                 ORDER BY seq"
            ),
            // The episodes no pass has read yet, which a capped read leaves
            // out, as it leaves out every episode no kept fact reaches.
            format!(
                "SELECT id FROM episodes
                 WHERE NOT {capped} AND consolidated_at IS NULL AND {readable_episodes}
                   AND NOT EXISTS (SELECT 1 FROM sources WHERE sources.episode = episodes.id)
                   AND NOT EXISTS (
                       SELECT 1 FROM reinforcements WHERE reinforcements.episode = episodes.id
                   )"
            ),
            format!(
                "SELECT count(*) AS total FROM facts WHERE superseded_by IS NULL AND {readable}"
            ),
            "SELECT fact, contested FROM fact_contests".to_owned(),
        ];
        if self.shared {
            batch.push("SELECT COALESCE(max(seq), 0) AS newest FROM changes".to_owned());
            batch.push(format!(
                "{chain} SELECT changes.fact, max(changes.seq) AS seq FROM changes
                 JOIN facts ON facts.id = changes.fact
                 WHERE {readable} AND {held} GROUP BY changes.fact"
            ));
        }
        if let Some(extra) = extra {
            batch.push(shown(&chain, &readable_episodes, &capped, &reached, extra));
        }
        Ok(batch)
    }

    /// The rows each statement of `batch` answers, sent as one batch in one
    /// repeatable-read snapshot.
    async fn answers(&self, batch: &[String]) -> Result<Vec<Vec<PgRow>>> {
        Ok(self.answers_timed(batch).await?.0)
    }

    /// [`Postgres::answers`], with how long the snapshot took to begin, the
    /// batch to answer, and the commit.
    async fn answers_timed(&self, batch: &[String]) -> Result<(Vec<Vec<PgRow>>, ReadTimes)> {
        use futures_util::TryStreamExt as _;

        let mut times = ReadTimes::default();
        let started = std::time::Instant::now();
        let mut transaction = self.database.snapshot().await?;
        times.begin = started.elapsed();
        let asked = std::time::Instant::now();
        let mut ended = asked;
        let mut sets: Vec<Vec<PgRow>> = vec![Vec::new()];
        {
            let mut answers =
                sqlx::raw_sql(sqlx::AssertSqlSafe(batch.join(";\n"))).fetch_many(&mut *transaction);
            while let Some(answer) = answers.try_next().await.map_err(storage_error)? {
                match answer {
                    sqlx::Either::Left(_) => {
                        let now = std::time::Instant::now();
                        times.statements.push(now - ended);
                        ended = now;
                        sets.push(Vec::new());
                    }
                    sqlx::Either::Right(row) => {
                        if let Some(set) = sets.last_mut() {
                            set.push(row);
                        }
                    }
                }
            }
        }
        times.batch = asked.elapsed();
        let committing = std::time::Instant::now();
        transaction.commit().await.map_err(storage_error)?;
        times.commit = committing.elapsed();
        if sets.len() < batch.len() {
            return Err(Error::Storage(
                "the graph's batch answered short".to_owned(),
            ));
        }
        // Each statement's rows end at its result; past the last there are
        // none.
        sets.truncate(batch.len());
        Ok((sets, times))
    }

    /// The graph `reading` reads, of every fact or of the newest `most`
    /// current ones, with how many current facts it holds in all.
    ///
    /// **Every read is sent as one batch**, in one repeatable-read snapshot:
    /// the database is a round trip away, and a batch pays one where a
    /// statement at a time paid eleven. A batch takes no parameters, so the
    /// scopes are written into it with [`literal`], and the count as a
    /// number.
    async fn graph_read(
        &self,
        reading: &Reading,
        most: Option<usize>,
        extra: Option<&str>,
    ) -> Result<(Graph, usize, Vec<PgRow>, ReadTimes)> {
        let batch = self.graph_batch(reading, most, extra)?;
        let (mut sets, mut times) = self.answers_timed(&batch).await?;
        let building = std::time::Instant::now();
        let extra = if extra.is_some() {
            sets.pop().unwrap_or_default()
        } else {
            Vec::new()
        };
        let facts = Self::facts_of(&sets[0], &sets[1], &sets[2])?;
        let episodes = sets[3].iter().map(episode).collect::<Result<Vec<_>>>()?;
        let pending: Vec<Id> = sets[4]
            .iter()
            .map(|row| row.try_get("id").map(Id).map_err(storage_error))
            .collect::<Result<_>>()?;
        let total: i64 = sets[5]
            .first()
            .map_or(Ok(0), |row| row.try_get("total").map_err(storage_error))?;
        let further = sets[6]
            .iter()
            .map(|row| -> Result<(Id, Id)> {
                Ok((
                    Id(row.try_get("fact").map_err(storage_error)?),
                    Id(row.try_get("contested").map_err(storage_error)?),
                ))
            })
            .collect::<Result<Vec<_>>>()?;
        let mut owners = HashMap::new();
        if self.shared {
            for row in &sets[0] {
                let owner: Option<String> = row.try_get("owner").map_err(storage_error)?;
                if let Some(owner) = owner {
                    owners.insert(Id(row.try_get("id").map_err(storage_error)?), owner);
                }
            }
        }
        let (newest, touched) = if self.shared {
            let newest: i64 = sets[7]
                .first()
                .map_or(Ok(0), |row| row.try_get("newest").map_err(storage_error))?;
            let mut touched = HashMap::new();
            for row in &sets[8] {
                touched.insert(
                    Id(row.try_get("fact").map_err(storage_error)?),
                    row.try_get::<i64, _>("seq").map_err(storage_error)?,
                );
            }
            (Some(newest), touched)
        } else {
            (None, HashMap::new())
        };
        let mut graph = Graph::of(facts, episodes, &pending, reading);
        graph.add_contests(further);
        // The rivals read to mark what they contest go, with every fact
        // past the newest `most`, as `Graph::newest` drops them.
        if let Some(most) = most {
            graph.newest(most);
        }
        for node in graph.facts.iter_mut().chain(graph.superseded.iter_mut()) {
            node.seq = touched.get(&node.id).copied();
        }
        graph.seq = newest;
        graph.owners = owners;
        times.build = building.elapsed();
        Ok((
            graph,
            usize::try_from(total).unwrap_or_default(),
            extra,
            times,
        ))
    }

    /// Whether the facts `a` and `b` are in contest, either way, in a
    /// column or a row.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn contested_pair(&self, a: Id, b: Id) -> Result<bool> {
        let mut transaction = self.database.begin().await?;
        let found = self.in_contest(&mut transaction, a.0, b.0).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(found)
    }

    /// Records a contest between the current facts `fact` and `earlier`, as
    /// `contest::check` found them, where both are of one scope and
    /// neither contests the other: the less trusted contests the more
    /// trusted, as consolidation points a contest, and at one trust the
    /// later written contests the earlier. A fact's first contest goes in
    /// its `contests` column and each further one in `fact_contests`. It
    /// replaces neither: a person settles it. Whether it recorded one.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn contest(&self, fact: Id, earlier: Id) -> Result<bool> {
        if fact == earlier {
            return Ok(false);
        }
        let mut transaction = self.write().await?;
        let rows = self
            .database
            .query(
                "SELECT id, seq, trust FROM facts
                     WHERE id = ANY($1::uuid[]) AND superseded_by IS NULL
                     ORDER BY id FOR UPDATE",
            )
            .bind(vec![fact.0, earlier.0])
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if rows.len() != 2 {
            transaction.commit().await.map_err(storage_error)?;
            return Ok(false);
        }
        let standing = |row: &sqlx::postgres::PgRow| -> Result<(Trust, i64, uuid::Uuid)> {
            let trust: Option<String> = row.try_get("trust").map_err(storage_error)?;
            Ok((
                trust.as_deref().and_then(Trust::parse).unwrap_or_default(),
                row.try_get("seq").map_err(storage_error)?,
                row.try_get("id").map_err(storage_error)?,
            ))
        };
        let (a, b) = (standing(&rows[0])?, standing(&rows[1])?);
        // The less trusted contests; at one trust, the later written does.
        let (challenger, held) = if (a.0, std::cmp::Reverse(a.1)) < (b.0, std::cmp::Reverse(b.1)) {
            (a.2, b.2)
        } else {
            (b.2, a.2)
        };
        // A pair already in contest, either way, in a column or a row, stays
        // as it is.
        if self.in_contest(&mut transaction, challenger, held).await?
            || self
                .in_contest_by_heads(&mut transaction, challenger, held)
                .await?
        {
            transaction.commit().await.map_err(storage_error)?;
            return Ok(false);
        }
        // Its first contest goes in its column, which every reader reads;
        // each further one is a row, which the column takes when its own
        // contest ends.
        let contested = self
            .database
            .query(
                "UPDATE facts AS challenger SET contests = $2
                     FROM facts AS held
                     WHERE challenger.id = $1 AND held.id = $2
                       AND challenger.contests IS NULL
                       AND challenger.superseded_by IS NULL AND held.superseded_by IS NULL
                       AND challenger.scope IS NOT DISTINCT FROM held.scope
                       AND challenger.scope_name IS NOT DISTINCT FROM held.scope_name",
            )
            .bind(challenger)
            .bind(held)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?
            .rows_affected()
            == 1
            || self
                .database
                .query(
                    "INSERT INTO fact_contests (fact, contested)
                         SELECT challenger.id, held.id FROM facts AS challenger, facts AS held
                         WHERE challenger.id = $1 AND held.id = $2
                           AND challenger.contests IS NOT NULL
                           AND challenger.superseded_by IS NULL AND held.superseded_by IS NULL
                           AND challenger.scope IS NOT DISTINCT FROM held.scope
                           AND challenger.scope_name IS NOT DISTINCT FROM held.scope_name
                     ON CONFLICT DO NOTHING",
                )
                .bind(challenger)
                .bind(held)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?
                .rows_affected()
                == 1;
        if contested {
            self.log_facts(&mut transaction, "fact.contested", &[challenger])
                .await?;
        }
        transaction.commit().await.map_err(storage_error)?;
        Ok(contested)
    }

    /// What a new fact `fact` at `trust` does to the head of `old`'s
    /// lineage: supersedes it, where it is trusted as much and, in shared
    /// mode, has the same one author, or contests it otherwise. Returns the
    /// fact it contests, or the head it superseded.
    async fn replacing(
        &self,
        connection: &mut PgConnection,
        fact: &Fact,
        scope: &Scope,
        trust: Trust,
        old: Id,
    ) -> Result<(Option<Id>, Option<uuid::Uuid>)> {
        let links = self.chain(connection, old).await?;
        let Some(head) = super::head(&links, old) else {
            return Ok((fact.contests, None));
        };
        self.same_scope(connection, head, scope).await?;
        let standing = self.fact_trust(connection, head).await?.unwrap_or_default();
        let owner = self
            .owner_of_sources(connection, &uuids(&fact.derived_from))
            .await?;
        let allowed = self
            .may_supersede(connection, head, owner.as_deref())
            .await?;
        if standing > trust || !allowed {
            return Ok((Some(head), None));
        }
        self.database
            .query(self.replacement())
            .bind(fact.id.0)
            .bind(head.0)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        Ok((fact.contests, Some(head.0)))
    }

    /// The narrowest scope of the episodes in `sources` the store holds.
    async fn scope_of(
        &self,
        connection: &mut PgConnection,
        sources: &[Id],
    ) -> Result<Option<Scope>> {
        let rows = self
            .database
            .query("SELECT scope, scope_name FROM episodes WHERE id = ANY($1::uuid[])")
            .bind(uuids(sources))
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        let scopes = rows.iter().map(scope).collect::<Result<Vec<_>>>()?;
        Ok(Scope::narrowest(&scopes))
    }

    /// The highest trust of the episodes in `sources` the store holds.
    async fn trust_of(
        &self,
        connection: &mut PgConnection,
        sources: &[Id],
    ) -> Result<Option<Trust>> {
        let rows = self
            .database
            .query("SELECT trust FROM episodes WHERE id = ANY($1::uuid[])")
            .bind(uuids(sources))
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        let trusts = rows
            .iter()
            .map(|row| Ok(trust(row)?.unwrap_or_default()))
            .collect::<Result<Vec<_>>>()?;
        Ok(Trust::highest(trusts))
    }

    /// The trust of the fact `fact`, or `None` where the store holds none
    /// with the id.
    async fn fact_trust(&self, connection: &mut PgConnection, fact: Id) -> Result<Option<Trust>> {
        let row = self
            .database
            .query("SELECT trust FROM facts WHERE id = $1")
            .bind(fact.0)
            .fetch_optional(&mut *connection)
            .await
            .map_err(storage_error)?;
        row.map(|row| Ok(trust(&row)?.unwrap_or_default()))
            .transpose()
    }

    /// Recomputes the trust of each fact in `facts` from the sources the store
    /// holds, leaving a fact with none as it was.
    async fn retrust(&self, connection: &mut PgConnection, facts: &[uuid::Uuid]) -> Result<()> {
        for fact in facts {
            let sources: Vec<uuid::Uuid> = self
                .database
                .scalar("SELECT episode FROM sources WHERE fact = $1")
                .bind(fact)
                .fetch_all(&mut *connection)
                .await
                .map_err(storage_error)?;
            let sources: Vec<Id> = sources.into_iter().map(Id).collect();
            if let Some(trust) = self.trust_of(&mut *connection, &sources).await? {
                // Only a shared store keeps an owner, and a source's fact
                // stays below what people state.
                let owner: Option<String> = if self.shared {
                    self.database
                        .scalar("SELECT owner FROM facts WHERE id = $1")
                        .bind(fact)
                        .fetch_optional(&mut *connection)
                        .await
                        .map_err(storage_error)?
                        .flatten()
                } else {
                    None
                };
                let trust = crate::trust_for(owner.as_deref(), trust);
                self.database
                    .query("UPDATE facts SET trust = $1 WHERE id = $2")
                    .bind(trust.as_str())
                    .bind(fact)
                    .execute(&mut *connection)
                    .await
                    .map_err(storage_error)?;
            }
        }
        Ok(())
    }

    /// Makes current again each fact the lineages of `facts` replaced with a
    /// less trusted one, and marks the newer fact as contesting it, as
    /// [`crate::given_back`] reads them.
    ///
    /// In shared mode a line behind a fact ends where a person settled a
    /// contest, so what they decided stays decided, between two facts of one
    /// owner too: where the fact that stood is no longer trusted, it is held
    /// and the other stays replaced. `settled` says so and the
    /// owners alone cannot: once both accounts are deleted, both facts have
    /// the one name [`crate::DELETED_ACCOUNT`]. Returns the facts made current
    /// again, and the ones that contest them.
    async fn unsupersede(
        &self,
        connection: &mut PgConnection,
        facts: &[uuid::Uuid],
    ) -> Result<(Vec<uuid::Uuid>, Vec<uuid::Uuid>)> {
        if facts.is_empty() {
            return Ok((Vec::new(), Vec::new()));
        }
        let sql = if self.shared {
            "WITH RECURSIVE
             ahead (id, superseded_by) AS (
                 SELECT id, superseded_by FROM facts WHERE id = ANY($1::uuid[])
                 UNION
                 SELECT facts.id, facts.superseded_by
                 FROM facts JOIN ahead ON facts.id = ahead.superseded_by
             ),
             lineage (id, owner) AS (
                 SELECT facts.id, facts.owner FROM facts JOIN ahead ON ahead.id = facts.id
                 WHERE facts.superseded_by IS NULL
                 UNION
                 SELECT facts.id, facts.owner
                 FROM facts JOIN lineage ON facts.superseded_by = lineage.id
                 WHERE NOT facts.settled AND facts.owner IS NOT DISTINCT FROM lineage.owner
             )
             SELECT id, superseded_by, trust FROM facts
             WHERE id IN (SELECT id FROM lineage) ORDER BY seq"
        } else {
            "WITH RECURSIVE
             ahead (id, superseded_by) AS (
                 SELECT id, superseded_by FROM facts WHERE id = ANY($1::uuid[])
                 UNION
                 SELECT facts.id, facts.superseded_by
                 FROM facts JOIN ahead ON facts.id = ahead.superseded_by
             ),
             lineage (id) AS (
                 SELECT id FROM ahead WHERE superseded_by IS NULL
                 UNION
                 SELECT facts.id FROM facts JOIN lineage ON facts.superseded_by = lineage.id
             )
             SELECT id, superseded_by, trust FROM facts
             WHERE id IN (SELECT id FROM lineage) ORDER BY seq"
        };
        let rows = self
            .database
            .query(sql)
            .bind(facts)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        let held = rows
            .iter()
            .map(|row| {
                let next: Option<uuid::Uuid> =
                    row.try_get("superseded_by").map_err(storage_error)?;
                Ok(crate::Link {
                    id: Id(row.try_get("id").map_err(storage_error)?),
                    superseded_by: next.map(Id),
                    trust: trust(row)?.unwrap_or_default(),
                })
            })
            .collect::<Result<Vec<_>>>()?;
        let (mut revived, mut contesting) = (Vec::new(), Vec::new());
        for back in crate::given_back(&super::heads(&held), &held) {
            let older = uuids(&back.older);
            self.database
                .query("UPDATE facts SET superseded_by = NULL WHERE id = ANY($1::uuid[])")
                .bind(&older)
                .execute(&mut *connection)
                .await
                .map_err(storage_error)?;
            self.add_contest(connection, back.newer.0, back.contests.0)
                .await?;
            revived.extend(older);
            contesting.push(back.newer.0);
        }
        Ok((revived, contesting))
    }

    /// Marks the episodes `ids` as consolidated, where they are not already.
    async fn consolidate(&self, connection: &mut PgConnection, ids: &[uuid::Uuid]) -> Result<()> {
        // A shared store's consolidated episodes leave their lease too.
        let sql = if self.shared {
            "UPDATE episodes SET consolidated_at = $1, claimed_by = NULL, claimed_until = NULL
             WHERE consolidated_at IS NULL AND id = ANY($2::uuid[])"
        } else {
            "UPDATE episodes SET consolidated_at = $1
             WHERE consolidated_at IS NULL AND id = ANY($2::uuid[])"
        };
        self.database
            .query(sql)
            .bind(crate::now())
            .bind(ids)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        Ok(())
    }

    /// The supersession links along the lineage from `from` on, by id: the
    /// fact itself and each fact after it, empty for an unknown id. `UNION`
    /// keeps each row once, so a cycle ends the walk.
    async fn chain(
        &self,
        connection: &mut PgConnection,
        from: Id,
    ) -> Result<HashMap<Id, Option<Id>>> {
        let rows = self
            .database
            .query(
                "WITH RECURSIVE chain (id, superseded_by) AS (
                     SELECT id, superseded_by FROM facts WHERE id = $1
                     UNION
                     SELECT facts.id, facts.superseded_by
                     FROM facts JOIN chain ON facts.id = chain.superseded_by
                 )
                 SELECT id, superseded_by FROM chain",
            )
            .bind(from.0)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        links_from(&rows)
    }

    /// The supersession links of the facts `ids` names, or, with `successors`,
    /// of the facts whose successor `ids` names, by id.
    async fn links_of(
        &self,
        connection: &mut PgConnection,
        ids: &[uuid::Uuid],
        successors: bool,
    ) -> Result<HashMap<Id, Option<Id>>> {
        let sql = if successors {
            "SELECT id, superseded_by FROM facts WHERE superseded_by = ANY($1::uuid[])"
        } else {
            "SELECT id, superseded_by FROM facts WHERE id = ANY($1::uuid[])"
        };
        let rows = self
            .database
            .query(sql)
            .bind(ids)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        links_from(&rows)
    }
}

/// The supersession links `rows` hold, by id.
fn links_from(rows: &[PgRow]) -> Result<HashMap<Id, Option<Id>>> {
    let mut links = HashMap::new();
    for row in rows {
        let next: Option<uuid::Uuid> = row.try_get("superseded_by").map_err(storage_error)?;
        links.insert(Id(row.try_get("id").map_err(storage_error)?), next.map(Id));
    }
    Ok(links)
}

impl Postgres {
    /// Repoints every supersession link that leads to a fact in `doomed` past
    /// it, as [`crate::past`] does. In shared mode a link that passes over one
    /// a person settled is settled too, and a fact made current again has no
    /// settled link. Returns the facts made current again, and every fact
    /// moved.
    async fn repoint(
        &self,
        connection: &mut PgConnection,
        doomed: &HashMap<Id, Option<Id>>,
    ) -> Result<(Vec<uuid::Uuid>, Vec<uuid::Uuid>)> {
        let (mut reinstated, mut moved) = (Vec::new(), Vec::new());
        let ids: Vec<uuid::Uuid> = doomed.keys().map(|id| id.0).collect();
        let links = self.links_of(&mut *connection, &ids, true).await?;
        let settled: HashSet<uuid::Uuid> = if self.shared {
            let known: Vec<uuid::Uuid> = links.keys().chain(doomed.keys()).map(|id| id.0).collect();
            self.database
                .scalar("SELECT id FROM facts WHERE settled AND id = ANY($1::uuid[])")
                .bind(known)
                .fetch_all(&mut *connection)
                .await
                .map_err(storage_error)?
                .into_iter()
                .collect()
        } else {
            HashSet::new()
        };
        for (id, next) in &links {
            if doomed.contains_key(id) {
                continue;
            }
            let after = crate::past(*next, doomed);
            if after != *next {
                if after.is_none() {
                    reinstated.push(id.0);
                }
                moved.push(id.0);
                self.database
                    .query("UPDATE facts SET superseded_by = $1 WHERE id = $2")
                    .bind(after.map(|id| id.0))
                    .bind(id.0)
                    .execute(&mut *connection)
                    .await
                    .map_err(storage_error)?;
                if self.shared {
                    // Where the line has an end, it has no cycle to follow.
                    let mut passed = std::iter::successors(Some(*id), |at| {
                        let next = if at == id { *next } else { doomed[at] };
                        next.filter(|next| doomed.contains_key(next))
                    });
                    let stays = after.is_some() && passed.any(|at| settled.contains(&at.0));
                    self.database
                        .query("UPDATE facts SET settled = $1 WHERE id = $2 AND settled <> $1")
                        .bind(stays)
                        .bind(id.0)
                        .execute(&mut *connection)
                        .await
                        .map_err(storage_error)?;
                }
            }
        }
        Ok((reinstated, moved))
    }

    /// The confirmation episodes (person trust, in shared mode) that are
    /// sources of `facts` alone: they hold those facts' text, so they go with
    /// them.
    async fn confirmations_of(
        &self,
        connection: &mut PgConnection,
        facts: &[uuid::Uuid],
    ) -> Result<Vec<uuid::Uuid>> {
        if !self.shared || facts.is_empty() {
            return Ok(Vec::new());
        }
        self.database
            .scalar(
                "SELECT DISTINCT sources.episode FROM sources
                 JOIN episodes ON episodes.id = sources.episode
                 WHERE sources.fact = ANY($1::uuid[]) AND episodes.trust = 'person'
                   AND NOT EXISTS (
                       SELECT 1 FROM sources AS elsewhere
                       WHERE elsewhere.episode = sources.episode
                         AND NOT (elsewhere.fact = ANY($1::uuid[]))
                   )",
            )
            .bind(facts)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)
    }

    /// Refuses an episode a shared store does not keep.
    fn recordable(&self, episode: &Episode) -> Result<()> {
        if !self.shared {
            return Ok(());
        }
        let refused = match (&episode.scope, &episode.author) {
            (Scope::Personal, _) => Some("no personal episode"),
            (Scope::Team(_), _) => Some("no team episode until the platform has teams"),
            (_, None) => Some("no episode without an author"),
            _ if episode.trust == Trust::Person => {
                Some("no person-trust episode but a confirmation's")
            }
            _ => None,
        };
        refused.map_or(Ok(()), |refused| {
            Err(Error::Storage(format!("a shared store keeps {refused}")))
        })
    }

    /// Records `episodes`, in their order, in the write `connection` holds:
    /// one statement for all of them, so a call of many is as few round
    /// trips as a call of one.
    async fn record_in(&self, connection: &mut PgConnection, episodes: &[Episode]) -> Result<()> {
        let ids: Vec<uuid::Uuid> = episodes.iter().map(|one| one.id.0).collect();
        let traces: Vec<uuid::Uuid> = episodes.iter().map(|one| one.trace_id.0).collect();
        let nodes: Vec<Option<uuid::Uuid>> = episodes
            .iter()
            .map(|one| one.node.map(|node| node.0))
            .collect();
        let times: Vec<DateTime<Utc>> = episodes.iter().map(|one| one.occurred_at).collect();
        let contents: Vec<String> = episodes.iter().map(|one| one.content.clone()).collect();
        let kinds: Vec<String> = episodes
            .iter()
            .map(|one| one.scope.kind().to_owned())
            .collect();
        let names: Vec<Option<String>> = episodes
            .iter()
            .map(|one| one.scope.name().map(str::to_owned))
            .collect();
        let trusts: Vec<String> = episodes
            .iter()
            .map(|one| one.trust.as_str().to_owned())
            .collect();
        let authors: Vec<Option<String>> = episodes.iter().map(|one| one.author.clone()).collect();
        self.database
            .query(
                "INSERT INTO episodes
                     (id, trace, node, occurred_at, content, scope, scope_name, trust, author)
                 SELECT id, trace, node, occurred_at, content, scope, scope_name, trust, author
                 FROM unnest($1::uuid[], $2::uuid[], $3::uuid[], $4::timestamptz[], $5::text[],
                             $6::text[], $7::text[], $8::text[], $9::text[])
                     WITH ORDINALITY AS one (id, trace, node, occurred_at, content, scope,
                                             scope_name, trust, author, position)
                 ORDER BY position",
            )
            .bind(&ids)
            .bind(&traces)
            .bind(&nodes)
            .bind(&times)
            .bind(&contents)
            .bind(&kinds)
            .bind(&names)
            .bind(&trusts)
            .bind(&authors)
            .execute(&mut *connection)
            .await
            .map_err(|error| match error {
                sqlx::Error::Database(database) if database.is_unique_violation() => {
                    Error::Storage(match ids.as_slice() {
                        [id] => format!("episode {id} is already held"),
                        _ => "one of the episodes is already held".to_owned(),
                    })
                }
                other => storage_error(other),
            })?;
        self.log_episodes(connection, &ids).await
    }

    /// [`Postgres::forget_in`] for the episodes `sql` selects with `id` bound,
    /// read inside the write, so none recorded meanwhile stays behind.
    async fn forget_where(&self, sql: &'static str, id: Id) -> Result<Vec<Id>> {
        let mut transaction = self.write().await?;
        let episodes = self
            .database
            .scalar(sql)
            .bind(id.0)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let gone = self.forget_in(&mut transaction, episodes).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(gone)
    }

    /// Forgets `episodes`, every fact that rests on them alone, and their
    /// edges, in the write `connection` holds, and returns the ids removed,
    /// episodes first.
    async fn forget_in(
        &self,
        connection: &mut PgConnection,
        episodes: Vec<uuid::Uuid>,
    ) -> Result<Vec<Id>> {
        let mut episodes = episodes;
        // In shared mode a confirmation is support, not origin: it holds the
        // fact's text, so a fact goes when the episodes it was drawn from go,
        // and its confirmations with it.
        let sql = if self.shared {
            "SELECT id FROM facts
             WHERE id IN (SELECT fact FROM sources WHERE episode = ANY($1::uuid[]))
               AND id NOT IN (
                   SELECT sources.fact FROM sources
                   JOIN episodes ON episodes.id = sources.episode
                   WHERE NOT (sources.episode = ANY($1::uuid[])) AND episodes.trust IS DISTINCT FROM 'person'
               )
             ORDER BY seq"
        } else {
            "SELECT id FROM facts
             WHERE id IN (SELECT fact FROM sources WHERE episode = ANY($1::uuid[]))
               AND id NOT IN (SELECT fact FROM sources WHERE NOT (episode = ANY($1::uuid[])))
             ORDER BY seq"
        };
        let doomed: Vec<uuid::Uuid> = self
            .database
            .scalar(sql)
            .bind(&episodes)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        for confirmation in self.confirmations_of(connection, &doomed).await? {
            if !episodes.contains(&confirmation) {
                episodes.push(confirmation);
            }
        }
        let lost: Vec<uuid::Uuid> = self
            .database
            .scalar("SELECT DISTINCT fact FROM sources WHERE episode = ANY($1::uuid[])")
            .bind(&episodes)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        let links = self.links_of(connection, &doomed, false).await?;
        let doomed_links: HashMap<Id, Option<Id>> = doomed
            .iter()
            .map(|id| (Id(*id), links.get(&Id(*id)).copied().flatten()))
            .collect();
        let (reinstated, moved) = self.repoint(connection, &doomed_links).await?;
        // Every contest a doomed fact is in ends with it.
        let ending = self.touching(connection, &doomed).await?;
        let uncontested: Vec<uuid::Uuid> = self
            .settle_pairs(connection, &ending)
            .await?
            .into_iter()
            .filter(|id| !doomed.contains(id))
            .collect();
        // The facts, and the reverse index over them with the rows.
        for sql in [
            "DELETE FROM facts WHERE id = ANY($1::uuid[])",
            "DELETE FROM sources WHERE episode = ANY($1::uuid[])",
            "DELETE FROM reinforcements WHERE episode = ANY($1::uuid[])",
            "DELETE FROM episodes WHERE id = ANY($1::uuid[])",
        ] {
            let ids = if sql.contains("FROM facts") || sql.starts_with("UPDATE facts") {
                &doomed
            } else {
                &episodes
            };
            self.database
                .query(sql)
                .bind(ids)
                .execute(&mut *connection)
                .await
                .map_err(storage_error)?;
        }
        let lost: Vec<uuid::Uuid> = lost.into_iter().filter(|id| !doomed.contains(id)).collect();
        self.retrust(connection, &lost).await?;
        let touched: Vec<uuid::Uuid> = lost.iter().chain(&moved).copied().collect();
        let (revived, contesting) = self.unsupersede(connection, &touched).await?;
        self.log_forgotten(connection, &doomed, &episodes).await?;
        self.log_facts(connection, "fact.retrusted", &lost).await?;
        self.log_side_effects(connection, &reinstated, &revived, &uncontested)
            .await?;
        self.log_contesting(connection, &contesting, &lost).await?;
        Ok(episodes
            .iter()
            .chain(doomed.iter())
            .copied()
            .map(Id)
            .collect())
    }

    /// Deletes `fact` in the write `connection` holds, as
    /// [`Store::delete_fact`] does. Returns whether the store held it.
    async fn delete_in(&self, connection: &mut PgConnection, fact: Id) -> Result<bool> {
        let links = self.links_of(connection, &[fact.0], false).await?;
        let Some(next) = links.get(&fact) else {
            return Ok(false);
        };
        let sources: Vec<uuid::Uuid> = self
            .database
            .scalar("SELECT episode FROM sources WHERE fact = $1")
            .bind(fact.0)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        // Another person's confirmation of the fact holds its text, so it
        // goes with it, as it does when the fact's episodes are forgotten.
        let confirmations = self.confirmations_of(connection, &[fact.0]).await?;
        let (reinstated, moved) = self
            .repoint(connection, &HashMap::from([(fact, *next)]))
            .await?;
        self.database
            .query("DELETE FROM facts WHERE id = $1")
            .bind(fact.0)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        // Every contest the forgotten fact was in ends with it.
        let ending = self.touching(connection, &[fact.0]).await?;
        let uncontested: Vec<uuid::Uuid> = self
            .settle_pairs(connection, &ending)
            .await?
            .into_iter()
            .filter(|id| *id != fact.0)
            .collect();
        for sql in [
            "DELETE FROM sources WHERE episode = ANY($1::uuid[])",
            "DELETE FROM reinforcements WHERE episode = ANY($1::uuid[])",
            "DELETE FROM episodes WHERE id = ANY($1::uuid[])",
        ] {
            if confirmations.is_empty() {
                break;
            }
            self.database
                .query(sql)
                .bind(&confirmations)
                .execute(&mut *connection)
                .await
                .map_err(storage_error)?;
        }
        let (revived, contesting) = self.unsupersede(connection, &moved).await?;
        self.consolidate(connection, &sources).await?;
        self.log_forgotten(connection, &[fact.0], &confirmations)
            .await?;
        self.log_side_effects(connection, &reinstated, &revived, &uncontested)
            .await?;
        self.log_contesting(connection, &contesting, &[]).await?;
        Ok(true)
    }

    /// The facts `rows` hold, each with its sources and reinforcements.
    async fn read(&self, connection: &mut PgConnection, rows: Vec<PgRow>) -> Result<Vec<Fact>> {
        let ids: Vec<uuid::Uuid> = rows
            .iter()
            .map(|row| row.try_get("id").map_err(storage_error))
            .collect::<Result<_>>()?;
        let sources = self
            .database
            .query(
                "SELECT fact, episode FROM sources WHERE fact = ANY($1::uuid[])
                 ORDER BY fact, position",
            )
            .bind(&ids)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        let reinforced = self
            .database
            .query(
                "SELECT fact, episode FROM reinforcements WHERE fact = ANY($1::uuid[])
                 ORDER BY seq",
            )
            .bind(&ids)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        Self::facts_of(&rows, &sources, &reinforced)
    }

    /// The facts `rows` hold, each with the episodes `sources` and
    /// `reinforced` name for it, in their order: rows of `fact` and
    /// `episode`.
    fn facts_of(rows: &[PgRow], sources: &[PgRow], reinforced: &[PgRow]) -> Result<Vec<Fact>> {
        let by_fact = |rows: &[PgRow]| -> Result<HashMap<uuid::Uuid, Vec<Id>>> {
            let mut found: HashMap<uuid::Uuid, Vec<Id>> = HashMap::new();
            for row in rows {
                let fact: uuid::Uuid = row.try_get("fact").map_err(storage_error)?;
                let episode: uuid::Uuid = row.try_get("episode").map_err(storage_error)?;
                found.entry(fact).or_default().push(Id(episode));
            }
            Ok(found)
        };
        let mut sources = by_fact(sources)?;
        let mut reinforced = by_fact(reinforced)?;
        rows.iter()
            .map(|row| {
                let id: uuid::Uuid = row.try_get("id").map_err(storage_error)?;
                let superseded_by: Option<uuid::Uuid> =
                    row.try_get("superseded_by").map_err(storage_error)?;
                let node: Option<uuid::Uuid> = row.try_get("node").map_err(storage_error)?;
                let values: Option<Vec<f32>> = row.try_get("embedding").map_err(storage_error)?;
                let model: Option<String> =
                    row.try_get("embedding_model").map_err(storage_error)?;
                let contests: Option<uuid::Uuid> =
                    row.try_get("contests").map_err(storage_error)?;
                Ok(Fact {
                    confidence: row.try_get("confidence").map_err(storage_error)?,
                    content: row.try_get("content").map_err(storage_error)?,
                    contests: contests.map(Id),
                    derived_from: sources.remove(&id).unwrap_or_default(),
                    embedding: values
                        .zip(model)
                        .map(|(values, model)| Embedding::new(model, values)),
                    id: Id(id),
                    node: node.map(Id),
                    reinforced_by: reinforced.remove(&id).unwrap_or_default(),
                    scope: scope(row)?,
                    superseded_by: superseded_by.map(Id),
                    trust: trust(row)?.unwrap_or_default(),
                    updated_at: row.try_get("updated_at").map_err(storage_error)?,
                })
            })
            .collect()
    }

    /// The facts `sql` selects, read in one transaction.
    async fn facts_where(&self, sql: &'static str) -> Result<Vec<Fact>> {
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(sql)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let facts = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(facts)
    }

    /// Each of `facts` the store holds, in no order, read together.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the read fails.
    pub async fn facts_in(&self, facts: &[Id]) -> Result<HashMap<Id, Fact>> {
        if facts.is_empty() {
            return Ok(HashMap::new());
        }
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(concat!(
                "SELECT ",
                fact_columns!(),
                " FROM facts WHERE id = ANY($1::uuid[])"
            ))
            .bind(uuids(facts))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let found = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(found.into_iter().map(|fact| (fact.id, fact)).collect())
    }

    /// Each of `episodes` the store holds, in no order, read together.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the read fails.
    pub async fn episodes_in(&self, episodes: &[Id]) -> Result<HashMap<Id, Episode>> {
        if episodes.is_empty() {
            return Ok(HashMap::new());
        }
        let mut transaction = self.database.begin().await?;
        let rows = self
            .database
            .query(concat!(
                "SELECT ",
                episode_columns!(),
                " FROM episodes WHERE id = ANY($1::uuid[])"
            ))
            .bind(uuids(episodes))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        rows.iter()
            .map(|row| episode(row).map(|read| (read.id, read)))
            .collect()
    }

    /// The current facts of every scope one of `facts` is in, in the order
    /// they were written and **without their vectors**: what a check for
    /// contests compares them with, by their words alone.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the read fails.
    pub async fn current_beside(&self, facts: &[Id]) -> Result<Vec<Fact>> {
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(
                "SELECT seq, id, content, confidence, NULL::real[] AS embedding,
                     NULL::text AS embedding_model, superseded_by, updated_at,
                     scope, scope_name, node, trust, contests
                 FROM facts
                 WHERE superseded_by IS NULL
                   AND EXISTS (SELECT 1 FROM facts one WHERE one.id = ANY($1::uuid[])
                       AND one.scope = facts.scope
                       AND one.scope_name IS NOT DISTINCT FROM facts.scope_name)
                 ORDER BY seq",
            )
            .bind(uuids(facts))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let found = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(found)
    }

    /// The episodes `sql` selects, read in one transaction.
    async fn episodes_where(&self, sql: &'static str) -> Result<Vec<Episode>> {
        let mut transaction = self.database.begin().await?;
        let rows = self
            .database
            .query(sql)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        rows.iter().map(episode).collect()
    }
}

#[async_trait]
impl Store for Postgres {
    async fn record(&self, episode: &Episode) -> Result<()> {
        self.recordable(episode)?;
        let mut transaction = self.write().await?;
        self.record_in(&mut transaction, std::slice::from_ref(episode))
            .await?;
        transaction.commit().await.map_err(storage_error)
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

    async fn set_embedding(&self, fact: Id, embedding: &Embedding) -> Result<bool> {
        embedding.check()?;
        // The write lock, so two stores never create one index at once.
        let mut transaction = self.write().await?;
        let set = self
            .database
            .query("UPDATE facts SET embedding = $1, embedding_model = $2 WHERE id = $3")
            .bind(&embedding.values)
            .bind(&embedding.model)
            .bind(fact.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let index = self.index(&mut transaction, embedding).await?;
        transaction.commit().await.map_err(storage_error)?;
        self.made(index)?;
        Ok(set.rows_affected() > 0)
    }

    async fn nearest(
        &self,
        query: &Embedding,
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<(Fact, f32)>> {
        if query.check().is_err() || most == 0 || scopes.is_empty() {
            return Ok(Vec::new());
        }
        if let Vectors::Pgvector(schema) = &self.vectors {
            return self.nearest_by_pgvector(schema, query, scopes, most).await;
        }
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(concat!(
                "SELECT ",
                fact_columns!(),
                " FROM facts
                 WHERE superseded_by IS NULL AND embedding_model = $1 AND cardinality(embedding) = $2
                   AND EXISTS (
                       SELECT 1 FROM unnest($3::text[], $4::text[]) AS readable (kind, name)
                       WHERE readable.kind = facts.scope
                         AND readable.name IS NOT DISTINCT FROM facts.scope_name
                   )
                 ORDER BY seq"
            ))
            .bind(&query.model)
            .bind(i32::try_from(query.values.len()).map_err(storage_error)?)
            .bind(scopes.iter().map(Scope::kind).collect::<Vec<_>>())
            .bind(scopes.iter().map(Scope::name).collect::<Vec<_>>())
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let facts = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(crate::nearest(facts, query, scopes, most))
    }

    async fn supersede(&self, old: Id, new: Id) -> Result<bool> {
        let mut transaction = self.write().await?;
        let older = self.chain(&mut transaction, old).await?;
        let newer = self.chain(&mut transaction, new).await?;
        let (Some(head), Some(target)) = (super::head(&older, old), super::head(&newer, new))
        else {
            return Ok(false);
        };
        if head == target {
            return Ok(false);
        }
        if self.shared {
            let row = self
                .database
                .query("SELECT scope, scope_name FROM facts WHERE id = $1")
                .bind(target.0)
                .fetch_one(&mut *transaction)
                .await
                .map_err(storage_error)?;
            self.same_scope(&mut transaction, head, &scope(&row)?)
                .await?;
        }
        let old = self.fact_trust(&mut transaction, head).await?;
        let new = self.fact_trust(&mut transaction, target).await?;
        let owner = if self.shared {
            self.owner_of_fact(&mut transaction, target).await?
        } else {
            None
        };
        let allowed = self
            .may_supersede(&mut transaction, head, owner.as_deref())
            .await?;
        if old > new || !allowed {
            self.add_contest(&mut transaction, target.0, head.0).await?;
            self.log_facts(&mut transaction, "fact.contested", &[target.0])
                .await?;
            transaction.commit().await.map_err(storage_error)?;
            return Ok(false);
        }
        self.database
            .query(self.replacement())
            .bind(target.0)
            .bind(head.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        self.log_facts(&mut transaction, "fact.superseded", &[head.0])
            .await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(true)
    }

    async fn fact(&self, id: Id) -> Result<Option<Fact>> {
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(concat!(
                "SELECT ",
                fact_columns!(),
                " FROM facts WHERE id = $1"
            ))
            .bind(id.0)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let facts = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(facts.into_iter().next())
    }

    async fn facts(&self) -> Result<Vec<Fact>> {
        self.facts_where(concat!(
            "SELECT ",
            fact_columns!(),
            " FROM facts ORDER BY seq"
        ))
        .await
    }

    async fn reinforce(&self, fact: Id, episode: Id) -> Result<bool> {
        let mut transaction = self.write().await?;
        if self.shared {
            self.fence(&mut transaction, &[episode.0]).await?;
        }
        let links = self.chain(&mut transaction, fact).await?;
        let Some(head) = super::head(&links, fact) else {
            return Ok(false);
        };
        let sourced: bool = self
            .database
            .scalar("SELECT EXISTS (SELECT 1 FROM sources WHERE fact = $1 AND episode = $2)")
            .bind(head.0)
            .bind(episode.0)
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if !sourced {
            self.database
                .query(
                    "INSERT INTO reinforcements (fact, episode) VALUES ($1, $2)
                     ON CONFLICT DO NOTHING",
                )
                .bind(head.0)
                .bind(episode.0)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        let trust = self
            .trust_of(&mut transaction, &[episode])
            .await?
            .unwrap_or_default();
        if trust > Trust::Untrusted {
            self.database
                .query("UPDATE facts SET updated_at = $1 WHERE id = $2")
                .bind(crate::now())
                .bind(head.0)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        self.log_facts(&mut transaction, "fact.reinforced", &[head.0])
            .await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(true)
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
        let mut transaction = self.write().await?;
        if self.shared {
            self.fence(&mut transaction, &uuids(episodes)).await?;
        }
        self.consolidate(&mut transaction, &uuids(episodes)).await?;
        transaction.commit().await.map_err(storage_error)
    }

    async fn current_facts(&self) -> Result<Vec<Fact>> {
        self.facts_where(concat!(
            "SELECT ",
            fact_columns!(),
            " FROM facts WHERE superseded_by IS NULL ORDER BY confidence DESC, seq"
        ))
        .await
    }

    /// Oldest first, so a worker that asks for a few at a time after a change
    /// of model reaches them all.
    async fn unembedded(
        &self,
        model: &str,
        dimensions: Option<usize>,
        most: usize,
    ) -> Result<Vec<Fact>> {
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(sqlx::AssertSqlSafe(concat!(
                "SELECT ",
                fact_columns!(),
                " FROM facts
                 WHERE superseded_by IS NULL
                   AND (embedding IS NULL
                        OR embedding_model IS DISTINCT FROM $1
                        OR ($2::bigint IS NOT NULL AND array_length(embedding, 1) <> $2))
                 ORDER BY seq LIMIT $3"
            )))
            .bind(model)
            .bind(dimensions.and_then(|length| i64::try_from(length).ok()))
            .bind(i64::try_from(most).unwrap_or(i64::MAX))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let facts = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(facts)
    }

    /// Reads what each fact says, and then only the chosen ones whole.
    async fn known(
        &self,
        scope: &Scope,
        trust: Trust,
        about: &[&str],
        most: usize,
    ) -> Result<Vec<Fact>> {
        let trusts: Vec<&str> = Trust::ALL
            .into_iter()
            .filter(|one| *one >= trust)
            .map(Trust::as_str)
            .collect();
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(
                "SELECT id, content FROM facts WHERE superseded_by IS NULL AND scope = $1
                     AND scope_name IS NOT DISTINCT FROM $2
                     AND (trust = ANY($3::text[]) OR (trust IS NULL AND $4))
                 ORDER BY confidence DESC, seq",
            )
            .bind(scope.kind())
            .bind(scope.name())
            .bind(&trusts)
            .bind(Trust::default() >= trust)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let near = {
            let contents: Vec<&str> = rows
                .iter()
                .map(|row| row.try_get("content").map_err(storage_error))
                .collect::<Result<_>>()?;
            crate::nearby::nearby(&contents, about, most)
        };
        let near: Vec<uuid::Uuid> = near
            .into_iter()
            .map(|at| rows[at].try_get("id").map_err(storage_error))
            .collect::<Result<_>>()?;
        let rows = self
            .database
            .query(concat!(
                "SELECT ",
                fact_columns!(),
                " FROM facts WHERE id = ANY($1::uuid[]) ORDER BY array_position($1::uuid[], id)"
            ))
            .bind(near)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let facts = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(facts)
    }

    async fn episodes(&self) -> Result<Vec<Episode>> {
        self.episodes_where(concat!(
            "SELECT ",
            episode_columns!(),
            " FROM episodes ORDER BY seq"
        ))
        .await
    }

    async fn episode(&self, id: Id) -> Result<Option<Episode>> {
        let mut transaction = self.database.begin().await?;
        let row = self
            .database
            .query(concat!(
                "SELECT ",
                episode_columns!(),
                " FROM episodes WHERE id = $1"
            ))
            .bind(id.0)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        row.as_ref().map(episode).transpose()
    }

    async fn unconsolidated(&self) -> Result<Vec<Episode>> {
        if self.shared {
            // A shared store's episodes are consolidated one author at a
            // time, under a lease: a fenced worker sees only its own claim.
            let Some(worker) = &self.worker else {
                return Err(Error::Storage(
                    "a shared store's episodes are consolidated through claim and fenced"
                        .to_owned(),
                ));
            };
            let mut transaction = self.database.begin().await?;
            let rows = self
                .database
                .query(concat!(
                    "SELECT ",
                    episode_columns!(),
                    " FROM episodes
                     WHERE consolidated_at IS NULL AND claimed_by = $1
                       AND claimed_until >= clock_timestamp()
                       AND NOT EXISTS (SELECT 1 FROM sources WHERE sources.episode = episodes.id)
                       AND NOT EXISTS (
                           SELECT 1 FROM reinforcements
                           WHERE reinforcements.episode = episodes.id
                       )
                     ORDER BY seq"
                ))
                .bind(worker)
                .fetch_all(&mut *transaction)
                .await
                .map_err(storage_error)?;
            transaction.commit().await.map_err(storage_error)?;
            return rows.iter().map(episode).collect();
        }
        self.episodes_where(concat!(
            "SELECT ",
            episode_columns!(),
            " FROM episodes
             WHERE consolidated_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM sources WHERE sources.episode = episodes.id)
               AND NOT EXISTS (
                   SELECT 1 FROM reinforcements WHERE reinforcements.episode = episodes.id
               )
             ORDER BY seq"
        ))
        .await
    }

    /// Reads the facts, the episodes and the pending ones in one
    /// repeatable-read transaction, which sees one snapshot: Postgres's
    /// default, read committed, takes a new snapshot for each statement, so
    /// a fact read before a forget could appear beside episodes read after
    /// it. A pending episode is one no fact rests on and no pass has marked,
    /// claimed or not, so a shared store's graph needs no worker.
    ///
    /// **Only the reading's scopes leave the database**, every scope for a
    /// reading of `every`, and an episode leaves as its first
    /// [`SUMMARY`](crate::graph::SUMMARY) characters, with no fact's vector. A shared store also gives each fact
    /// the newest change that touched it, and the graph the newest change in
    /// the log, from the same snapshot.
    async fn graph(&self, reading: &Reading) -> Result<Graph> {
        Ok(self.graph_read(reading, None, None).await?.0)
    }

    async fn forget(&self, trace: Id) -> Result<Vec<Id>> {
        self.forget_where(
            "SELECT id FROM episodes WHERE trace = $1 ORDER BY seq",
            trace,
        )
        .await
    }

    async fn forget_episode(&self, episode: Id) -> Result<Vec<Id>> {
        self.forget_where("SELECT id FROM episodes WHERE id = $1", episode)
            .await
    }

    async fn delete_fact(&self, fact: Id) -> Result<bool> {
        let mut transaction = self.write().await?;
        let deleted = self.delete_in(&mut transaction, fact).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(deleted)
    }

    async fn set_trust(&self, episode: Id, trust: Trust) -> Result<bool> {
        let mut transaction = self.write().await?;
        let held = self.set_trust_in(&mut transaction, episode, trust).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(held)
    }

    async fn unassessed(&self) -> Result<Vec<Episode>> {
        self.episodes_where(concat!(
            "SELECT ",
            episode_columns!(),
            " FROM episodes WHERE trust IS NULL ORDER BY seq"
        ))
        .await
    }
}

/// What a store in shared mode adds to its schema: the change log, the lease
/// columns a consolidation worker claims episodes with, each fact's owner, and
/// `settled`, whether a person decided that the fact it is superseded by
/// stands over it. Only a person's decision supersedes another owner's fact,
/// so a store from before `settled` reads it from the owners. Made where
/// missing when [`Postgres::shared`] opens the store, not as a migration step,
/// so a store that is not shared never has them.
const SHARED: &str = "
    CREATE TABLE IF NOT EXISTS changes (
        seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        at TIMESTAMPTZ NOT NULL DEFAULT now(),
        kind TEXT NOT NULL,
        fact UUID,
        episode UUID,
        author TEXT,
        summary TEXT,
        scope TEXT,
        scope_name TEXT,
        trust TEXT,
        state TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS changes_by_fact ON changes (fact);
    CREATE INDEX IF NOT EXISTS changes_by_episode ON changes (episode);
    ALTER TABLE episodes ADD COLUMN IF NOT EXISTS claimed_by TEXT;
    ALTER TABLE episodes ADD COLUMN IF NOT EXISTS claimed_until TIMESTAMPTZ;
    ALTER TABLE episodes ADD COLUMN IF NOT EXISTS reservation TEXT;
    ALTER TABLE facts ADD COLUMN IF NOT EXISTS owner TEXT;
    ALTER TABLE facts ADD COLUMN IF NOT EXISTS settled BOOLEAN NOT NULL DEFAULT false;
    UPDATE facts SET settled = true FROM facts AS newer
        WHERE newer.id = facts.superseded_by AND NOT facts.settled
            AND facts.owner IS DISTINCT FROM newer.owner;
    CREATE TABLE IF NOT EXISTS reservations (
        id TEXT PRIMARY KEY,
        worker TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'open',
        episodes INTEGER NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        decided_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS reservations_by_state ON reservations (state, created_at);
";

/// The key of the session lock one build of [`CHANGES_BY_AT`] holds in a
/// schema, so two instances opening the store never build it at once.
const INDEX_LOCK: i64 = 0x6368_6174;

/// How many builds [`Postgres::end_index_build`] ends before it gives up.
const INDEX_ENDS: usize = 3;

/// How many milliseconds one has to end.
const INDEX_ENDS_WITHIN: i64 = 5_000;

/// The change log's index by time, which `GET activity` reads a span by.
const CHANGES_BY_AT: &str = "changes_by_at";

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

/// The version of what [`SHARED`] makes, as `cortex_migrations` records it:
/// a schema marked with an older one is brought up to it when it opens.
const SHARED_VERSION: i32 = 3;

/// The name Cortex records a shared store under in `cortex_migrations`, the
/// one mark of shared mode it trusts.
const SHARED_COMPONENT: &str = "engram-shared";

/// Whether Cortex recorded the schema `connection` writes in as a shared
/// store.
async fn shared_marked(database: &Database, connection: &mut PgConnection) -> Result<bool> {
    Ok(shared_version(database, connection).await?.is_some())
}

/// The version of the shared store Cortex recorded for the schema
/// `connection` writes in, where it recorded one.
async fn shared_version(database: &Database, connection: &mut PgConnection) -> Result<Option<i32>> {
    database
        .scalar("SELECT version FROM cortex_migrations WHERE component = $1")
        .bind(SHARED_COMPONENT)
        .fetch_optional(&mut *connection)
        .await
        .map_err(storage_error)
}

/// The most characters of a fact's or an episode's text the change log keeps.
const SUMMARY: i32 = 200;

/// A fact's state as the change log writes it: superseded, contesting
/// another, held (untrusted, which a shared scope holds until a person
/// confirms it), or current.
/// It is SQL over `facts`, which readers of a shared store use too.
pub const FACT_STATE: &str = "CASE
    WHEN facts.superseded_by IS NOT NULL THEN 'superseded'
    WHEN facts.contests IS NOT NULL THEN 'contested'
    WHEN facts.trust = 'untrusted' THEN 'held'
    ELSE 'current'
END";

/// A fact's owner: the one author of the episodes it was asserted from,
/// kept when it was asserted, so later sources by others, or forgetting the
/// owner's own, never change it.
const FACT_OWNER: &str = "facts.owner";

/// One row of the change log as a [`Change`].
fn change_of(row: &sqlx::postgres::PgRow) -> Result<Change> {
    let kind: Option<String> = row.try_get("scope").map_err(storage_error)?;
    let name: Option<String> = row.try_get("scope_name").map_err(storage_error)?;
    let fact: Option<uuid::Uuid> = row.try_get("fact").map_err(storage_error)?;
    let episode: Option<uuid::Uuid> = row.try_get("episode").map_err(storage_error)?;
    Ok(Change {
        seq: row.try_get("seq").map_err(storage_error)?,
        at: row.try_get("at").map_err(storage_error)?,
        kind: row.try_get("kind").map_err(storage_error)?,
        fact: fact.map(Id),
        episode: episode.map(Id),
        author: row.try_get("author").map_err(storage_error)?,
        summary: row.try_get("summary").map_err(storage_error)?,
        scope: kind.and_then(|kind| Scope::parts(&kind, name.as_deref())),
        trust: trust(row)?,
        state: row.try_get("state").map_err(storage_error)?,
    })
}

/// One change to a shared store, as its change log holds it: what changed,
/// which fact or episode, and enough to place and color it without reading
/// the fact itself. A forgotten item's rows keep no text.
#[derive(Clone, Debug, PartialEq)]
pub struct Change {
    /// Its place in the log, which is the order changes committed in.
    pub seq: i64,
    pub at: DateTime<Utc>,
    /// One of `episode.recorded`, `fact.asserted`, `fact.superseded`,
    /// `fact.contested`, `fact.reinforced`, `fact.confirmed`,
    /// `fact.retrusted`, `fact.reinstated`, `fact.uncontested`,
    /// `fact.resolved`, `fact.forgotten` or `episode.forgotten`. A reader
    /// draws a kind it does not know as a plain change to the item.
    pub kind: String,
    pub fact: Option<Id>,
    pub episode: Option<Id>,
    /// The episode's author, or the one author of a fact's sources.
    pub author: Option<String>,
    /// The first characters of the text, or `None` once it is forgotten.
    pub summary: Option<String>,
    pub scope: Option<Scope>,
    pub trust: Option<Trust>,
    /// `recorded` for an episode; `current`, `held`, `contested` or
    /// `superseded` for a fact; `forgotten` for either.
    pub state: String,
}

/// How long each step of a batched read took: beginning its snapshot,
/// the batch's answer (one round trip, and the database's work), the
/// commit, and building what was read.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ReadTimes {
    pub begin: std::time::Duration,
    pub batch: std::time::Duration,
    pub commit: std::time::Duration,
    pub build: std::time::Duration,
    /// Each statement of the batch, in order: the time from the one before
    /// it ending (the first, from the batch being sent) to its own result.
    /// The database answers a batch's statements one after another, so this
    /// is each statement's own work, and the round trip is in the first.
    pub statements: Vec<std::time::Duration>,
}

/// A page of a shared store's current facts, and where the change log stood
/// when it was read.
#[derive(Clone, Debug, PartialEq)]
pub struct Page {
    pub facts: Vec<Fact>,
    /// The `seq` to ask for the next page after, where there is one.
    pub next: Option<i64>,
    /// The newest change in the log as the page was read: a view follows
    /// the stream from here.
    pub changes: i64,
    /// The owner of each fact on the page that has one, read with it.
    pub owners: HashMap<Id, String>,
}

/// Episodes a consolidation worker claimed, all by one author in one scope
/// at one trust, and the AI reservation an earlier claim of them left open,
/// which this claim now holds.
#[derive(Clone, Debug, PartialEq)]
pub struct Claim {
    pub episodes: Vec<Episode>,
    pub reservation: Option<String>,
}

/// A reservation a worker adopted from a holder whose lease lapsed with its
/// work done, or whose ledger call failed: settle it, with its episodes.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Adopted {
    pub reservation: String,
    pub episodes: usize,
}

impl Postgres {
    /// The same store, holding an organization's shared memory. In shared
    /// mode the store:
    ///
    /// - refuses a personal episode, and a fact whose sources make it
    ///   personal, so nothing personal is kept;
    /// - takes a fact's trust from its sources alone, and refuses a fact with
    ///   none;
    /// - lets a fact supersede another only where both have the same one
    ///   author of their sources, and makes it contest the other otherwise
    ///   ([`Postgres::resolve`] ends a contest);
    /// - writes each change to a log in the same transaction, under the
    ///   schema's write lock, so the log's order is the order of commits,
    ///   and tells listeners on the schema's own channel ([`Postgres::channel`]) at
    ///   commit;
    /// - lets a consolidation worker claim episodes with a lease
    ///   ([`Postgres::claim`]).
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the log or the lease columns cannot be made.
    pub async fn shared(mut self) -> Result<Self> {
        // Making the log alters `episodes` and `facts`, which waits for every
        // reader to finish and holds back new ones while it waits, so it
        // waits a short while and tries again rather than queue behind a
        // long read.
        let mut tries = 0;
        loop {
            match self.mark_shared().await {
                Err(Error::Busy(_)) if tries < 3 => {
                    tries += 1;
                    tokio::time::sleep(std::time::Duration::from_millis(200 * tries)).await;
                }
                Err(error) => return Err(error),
                Ok(()) => break,
            }
        }
        self.shared = true;
        Ok(self)
    }

    /// The channel listeners on this schema's changes hear from:
    /// `cortex_changes_<schema oid>`, one for each schema, so one schema's
    /// role never hears of another's writes.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the schema cannot be read.
    pub async fn channel(&self) -> Result<String> {
        let mut transaction = self.database.begin().await?;
        let oid: String = self
            .database
            .scalar("SELECT oid::text FROM pg_namespace WHERE nspname = current_schema()")
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(format!("cortex_changes_{oid}"))
    }

    /// The channel a recorded episode alone notifies, at commit:
    /// `cortex_episodes_<schema oid>`, which a consolidation worker listens
    /// on to start a pass as soon as there is something to consolidate.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the schema cannot be read.
    pub async fn episodes_channel(&self) -> Result<String> {
        Ok(self
            .channel()
            .await?
            .replacen("cortex_changes_", "cortex_episodes_", 1))
    }

    /// Makes the change log and the lease columns where Cortex's mark says
    /// they are missing, and sets the mark.
    async fn mark_shared(&self) -> Result<()> {
        let mut transaction = self.database.begin().await?;
        let current = |version: Option<i32>| version.is_some_and(|held| held >= SHARED_VERSION);
        if !current(shared_version(&self.database, &mut transaction).await?) {
            lock(&self.database, &mut transaction).await?;
        }
        // Read again under the lock: another first open may have made it
        // while this one waited.
        let held = shared_version(&self.database, &mut transaction).await?;
        if !current(held) {
            let foreign: bool = held.is_none()
                && self
                    .database
                    .scalar("SELECT to_regclass('changes') IS NOT NULL")
                    .fetch_one(&mut *transaction)
                    .await
                    .map_err(storage_error)?;
            if foreign {
                return Err(Error::Storage(
                    "this schema already has a table named changes that Cortex did not make, \
                     so it cannot hold a shared store"
                        .to_owned(),
                ));
            }
            sqlx::raw_sql("SET LOCAL lock_timeout = 2000")
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
            sqlx::raw_sql(SHARED)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
            self.database
                .query(
                    "INSERT INTO cortex_migrations (component, version) VALUES ($1, $2)
                     ON CONFLICT (component) DO UPDATE SET version = $2, migrated_at = now()",
                )
                .bind(SHARED_COMPONENT)
                .bind(SHARED_VERSION)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        transaction.commit().await.map_err(storage_error)
    }

    /// Builds the change log's index by time where it is missing, **without
    /// locking writes**: `CREATE INDEX CONCURRENTLY`, which cannot run in a
    /// transaction, on a connection of its own that is closed after, so the
    /// role and schema it switches to never reach the pool. A session lock
    /// keyed to the schema lets one build run at a time; an index a failed
    /// build left invalid is dropped, concurrently, and built again; and the
    /// index is read back valid before this says it is built. A shared store
    /// is opened without it, and a caller runs this after, apart from
    /// anything that waits: it can take as long as the log is long.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, a connection cannot
    /// be made, the build fails, or the index is not valid after it. A
    /// failed build leaves an invalid index, which the next call drops.
    pub async fn index_changes_by_time(&self) -> Result<Indexed> {
        use sqlx::Connection as _;
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store keeps a change log".to_owned(),
            ));
        }
        let options = self.database.pool().connect_options();
        let mut connection = sqlx::PgConnection::connect_with(&options)
            .await
            .map_err(storage_error)?;
        let built = self.build_by_time(&mut connection).await;
        // Closed, never pooled, whatever happened: it carries the role and
        // the schema, and the session lock goes with it.
        let _ = connection.close().await;
        built
    }

    /// Ends any build of the change log's index in `schema`, and lets none
    /// start until the transaction `connection` holds ends, for a caller that
    /// drops the schema in it. It must run before the transaction switches
    /// role, since only the login that builds may end its own connections.
    ///
    /// **Postgres goes on building once its client is gone**, and a drop beside
    /// a build fails: "deadlock detected", each waiting for the other, or
    /// "tuple concurrently updated", both changing the index's own row. So the
    /// build's connection is ended by whoever holds the build's lock, which
    /// may be another instance's, and waited for.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails, or a build does not end.
    pub async fn end_index_build(connection: &mut PgConnection, schema: &str) -> Result<()> {
        // A second build may start between one ending and the lock.
        for _ in 0..INDEX_ENDS {
            let locked: Option<bool> = sqlx::query_scalar(
                "SELECT pg_try_advisory_xact_lock(($1::bigint << 32) | oid::bigint)
                   FROM pg_namespace WHERE nspname = $2",
            )
            .bind(INDEX_LOCK)
            .bind(schema)
            .fetch_optional(&mut *connection)
            .await
            .map_err(storage_error)?;
            // No schema is one no build runs in.
            if locked.unwrap_or(true) {
                return Ok(());
            }
            sqlx::query(
                "SELECT pg_terminate_backend(held.pid, $3)
                   FROM pg_locks held
                   JOIN pg_database here ON here.oid = held.database
                   JOIN pg_namespace space ON space.oid = held.objid
                  WHERE held.locktype = 'advisory' AND held.granted
                    AND held.classid = $1::bigint::oid AND held.objsubid = 1
                    AND here.datname = current_database() AND space.nspname = $2",
            )
            .bind(INDEX_LOCK)
            .bind(schema)
            .bind(INDEX_ENDS_WITHIN)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        }
        Err(Error::Storage(
            "a build of the change log's index did not end".to_owned(),
        ))
    }

    async fn build_by_time(&self, connection: &mut PgConnection) -> Result<Indexed> {
        if let (Some(schema), Some(role)) = (self.database.schema(), self.database.role()) {
            // `within` admits only plain lowercase names, so quoting them
            // cannot be escaped.
            sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                "SET ROLE \"{role}\"; SET search_path = \"{schema}\", pg_temp"
            )))
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        }
        let locked: bool = sqlx::query_scalar(
            "SELECT pg_try_advisory_lock(($1::bigint << 32) | oid::bigint)
               FROM pg_namespace WHERE nspname = current_schema()",
        )
        .bind(INDEX_LOCK)
        .fetch_optional(&mut *connection)
        .await
        .map_err(storage_error)?
        .ok_or_else(|| {
            Error::Storage("the connection's search_path names no schema to index".to_owned())
        })?;
        if !locked {
            return Ok(Indexed::Busy);
        }
        let valid = || {
            sqlx::query_scalar::<_, bool>(
                "SELECT i.indisvalid FROM pg_index i
                   JOIN pg_class c ON c.oid = i.indexrelid
                  WHERE c.relname = $1 AND c.relnamespace = current_schema()::regnamespace",
            )
            .bind(CHANGES_BY_AT)
        };
        match valid()
            .fetch_optional(&mut *connection)
            .await
            .map_err(storage_error)?
        {
            Some(true) => return Ok(Indexed::Already),
            Some(false) => {
                sqlx::raw_sql("DROP INDEX CONCURRENTLY IF EXISTS changes_by_at")
                    .execute(&mut *connection)
                    .await
                    .map_err(storage_error)?;
            }
            None => {}
        }
        sqlx::raw_sql("CREATE INDEX CONCURRENTLY IF NOT EXISTS changes_by_at ON changes (at)")
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        match valid().fetch_optional(&mut *connection).await.map_err(storage_error)? {
            Some(true) => Ok(Indexed::Built),
            _ => Err(Error::Storage(
                "the change log's index by time was left invalid, and the next open builds it again"
                    .to_owned(),
            )),
        }
    }

    /// Whether the store is in shared mode.
    #[must_use]
    pub fn is_shared(&self) -> bool {
        self.shared
    }

    /// Writes one row per fact in `facts` to the change log, as each now is.
    async fn log_facts(
        &self,
        connection: &mut PgConnection,
        kind: &str,
        facts: &[uuid::Uuid],
    ) -> Result<()> {
        if !self.shared || facts.is_empty() {
            return Ok(());
        }
        let sql = format!(
            "INSERT INTO changes (kind, fact, author, summary, scope, scope_name, trust, state)
             SELECT $1, facts.id, {FACT_OWNER}, left(facts.content, {SUMMARY}), facts.scope,
                    facts.scope_name, facts.trust, {FACT_STATE}
             FROM facts JOIN unnest($2::uuid[]) WITH ORDINALITY AS listed (id, place)
                  ON listed.id = facts.id
             ORDER BY listed.place"
        );
        self.database
            .query(sqlx::AssertSqlSafe(sql))
            .bind(kind)
            .bind(facts)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        self.notify(connection).await
    }

    /// The contests `challengers` make, in their columns and their rows, as
    /// pairs of the fact that contests and the fact it contests.
    async fn outgoing(
        &self,
        connection: &mut PgConnection,
        challengers: &[uuid::Uuid],
    ) -> Result<Vec<(uuid::Uuid, uuid::Uuid)>> {
        self.pairs(
            connection,
            "SELECT id AS fact, contests AS contested FROM facts
                 WHERE id = ANY($1::uuid[]) AND contests IS NOT NULL
             UNION SELECT fact, contested FROM fact_contests WHERE fact = ANY($1::uuid[])",
            challengers,
        )
        .await
    }

    /// Every contest `facts` take part in, made by them or against them.
    async fn touching(
        &self,
        connection: &mut PgConnection,
        facts: &[uuid::Uuid],
    ) -> Result<Vec<(uuid::Uuid, uuid::Uuid)>> {
        self.pairs(
            connection,
            "SELECT id AS fact, contests AS contested FROM facts
                 WHERE contests IS NOT NULL AND (id = ANY($1::uuid[]) OR contests = ANY($1::uuid[]))
             UNION SELECT fact, contested FROM fact_contests
                 WHERE fact = ANY($1::uuid[]) OR contested = ANY($1::uuid[])",
            facts,
        )
        .await
    }

    async fn pairs(
        &self,
        connection: &mut PgConnection,
        sql: &'static str,
        ids: &[uuid::Uuid],
    ) -> Result<Vec<(uuid::Uuid, uuid::Uuid)>> {
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        self.database
            .query(sql)
            .bind(ids)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?
            .iter()
            .map(|row| -> Result<(uuid::Uuid, uuid::Uuid)> {
                Ok((
                    row.try_get("fact").map_err(storage_error)?,
                    row.try_get("contested").map_err(storage_error)?,
                ))
            })
            .collect()
    }

    /// Ends exactly the contests `pairs` names, each a fact and the fact it
    /// contests, in its column or its row, and then promotes the oldest
    /// remaining row of each fact whose column it emptied, so a fact's
    /// column is set whenever any contest of its is open. Every way a
    /// contest ends goes through here. Returns the facts left contesting
    /// nothing, for the caller to log as `fact.uncontested`.
    async fn settle_pairs(
        &self,
        connection: &mut PgConnection,
        pairs: &[(uuid::Uuid, uuid::Uuid)],
    ) -> Result<Vec<uuid::Uuid>> {
        if pairs.is_empty() {
            return Ok(Vec::new());
        }
        let (fact, contested): (Vec<uuid::Uuid>, Vec<uuid::Uuid>) = pairs.iter().copied().unzip();
        let cleared: Vec<uuid::Uuid> = self
            .database
            .scalar(
                "UPDATE facts SET contests = NULL
                     FROM unnest($1::uuid[], $2::uuid[]) AS ended (fact, contested)
                     WHERE facts.id = ended.fact AND facts.contests = ended.contested
                 RETURNING facts.id",
            )
            .bind(&fact)
            .bind(&contested)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        self.database
            .query(
                "DELETE FROM fact_contests fc
                     USING unnest($1::uuid[], $2::uuid[]) AS ended (fact, contested)
                     WHERE fc.fact = ended.fact AND fc.contested = ended.contested",
            )
            .bind(&fact)
            .bind(&contested)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        let promoted = self.promote(connection, &cleared).await?;
        Ok(cleared
            .into_iter()
            .filter(|id| !promoted.contains(id))
            .collect())
    }

    /// Moves the oldest row of each of `facts` whose column is empty into
    /// the column, whether or not the fact is current, so one revived later
    /// reads as contesting what it does. Returns the facts it promoted a row
    /// for.
    async fn promote(
        &self,
        connection: &mut PgConnection,
        facts: &[uuid::Uuid],
    ) -> Result<Vec<uuid::Uuid>> {
        if facts.is_empty() {
            return Ok(Vec::new());
        }
        let promoted: Vec<uuid::Uuid> = self
            .database
            .scalar(
                "WITH oldest AS (
                     SELECT DISTINCT ON (fc.fact) fc.fact, fc.contested
                         FROM fact_contests fc JOIN facts f ON f.id = fc.fact
                         WHERE fc.fact = ANY($1::uuid[]) AND f.contests IS NULL
                         ORDER BY fc.fact, fc.recorded_at, fc.contested
                 ),
                 moved AS (
                     DELETE FROM fact_contests fc USING oldest
                         WHERE fc.fact = oldest.fact AND fc.contested = oldest.contested
                         RETURNING fc.fact, fc.contested
                 )
                 UPDATE facts SET contests = moved.contested
                     FROM moved WHERE facts.id = moved.fact
                 RETURNING facts.id",
            )
            .bind(facts)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        Ok(promoted)
    }

    /// Records that `fact` contests `held`, for a write that has decided it:
    /// in `fact`'s column where it is empty, else as a row, so a contest
    /// already open is never overwritten, and nothing where the two are in
    /// contest already, either way.
    async fn add_contest(
        &self,
        connection: &mut PgConnection,
        fact: uuid::Uuid,
        held: uuid::Uuid,
    ) -> Result<()> {
        if fact == held || self.in_contest(connection, fact, held).await? {
            return Ok(());
        }
        // A contest of an older version of either is the same contest: what
        // each already contests is compared by the heads of their chains.
        if self.in_contest_by_heads(connection, fact, held).await? {
            return Ok(());
        }
        let set = self
            .database
            .query("UPDATE facts SET contests = $2 WHERE id = $1 AND contests IS NULL")
            .bind(fact)
            .bind(held)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?
            .rows_affected()
            == 1;
        if !set {
            self.database
                .query(
                    "INSERT INTO fact_contests (fact, contested) VALUES ($1, $2)
                     ON CONFLICT DO NOTHING",
                )
                .bind(fact)
                .bind(held)
                .execute(&mut *connection)
                .await
                .map_err(storage_error)?;
        }
        Ok(())
    }

    /// Whether `a` or `b` already contests a fact whose chain leads to the
    /// other's head, in the column or a row: the same contest, made of an
    /// older version.
    async fn in_contest_by_heads(
        &self,
        connection: &mut PgConnection,
        a: uuid::Uuid,
        b: uuid::Uuid,
    ) -> Result<bool> {
        let made = self
            .pairs(
                connection,
                "SELECT id AS fact, contests AS contested FROM facts
                     WHERE contests IS NOT NULL AND id = ANY($1::uuid[])
                 UNION SELECT fact, contested FROM fact_contests WHERE fact = ANY($1::uuid[])",
                &[a, b],
            )
            .await?;
        if made.is_empty() {
            return Ok(false);
        }
        let mut named: Vec<uuid::Uuid> = made.iter().map(|(_, contested)| *contested).collect();
        named.extend([a, b]);
        let walked = self
            .database
            .query(HEADS)
            .bind(&named)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        let mut heads: HashMap<uuid::Uuid, uuid::Uuid> = HashMap::new();
        for row in &walked {
            let start: uuid::Uuid = row.try_get("start").map_err(storage_error)?;
            let head: uuid::Uuid = row.try_get("id").map_err(storage_error)?;
            heads.insert(start, head);
        }
        let head = |id: uuid::Uuid| heads.get(&id).copied().unwrap_or(id);
        Ok(made.iter().any(|&(fact, contested)| {
            let other = if fact == a { b } else { a };
            head(contested) == head(other)
        }))
    }

    /// Whether `a` and `b` are in contest either way, in the column or a row.
    async fn in_contest(
        &self,
        connection: &mut PgConnection,
        a: uuid::Uuid,
        b: uuid::Uuid,
    ) -> Result<bool> {
        self.database
            .scalar(
                "SELECT EXISTS (
                     SELECT 1 FROM facts
                         WHERE (id = $1 AND contests = $2) OR (id = $2 AND contests = $1)
                     UNION ALL
                     SELECT 1 FROM fact_contests
                         WHERE (fact = $1 AND contested = $2) OR (fact = $2 AND contested = $1)
                 )",
            )
            .bind(a)
            .bind(b)
            .fetch_one(&mut *connection)
            .await
            .map_err(storage_error)
    }

    /// Writes the facts a change moved without naming them: `reinstated`
    /// (current again because what superseded them went) and `revived`
    /// (current again because what superseded them lost trust) as
    /// `fact.reinstated`, and `uncontested` (the fact they contested went) as
    /// `fact.uncontested`.
    async fn log_side_effects(
        &self,
        connection: &mut PgConnection,
        reinstated: &[uuid::Uuid],
        revived: &[uuid::Uuid],
        uncontested: &[uuid::Uuid],
    ) -> Result<()> {
        let back: Vec<uuid::Uuid> = reinstated.iter().chain(revived).copied().collect();
        self.log_facts(connection, "fact.reinstated", &back).await?;
        self.log_facts(connection, "fact.uncontested", uncontested)
            .await
    }

    /// Writes a `fact.contested` row for each of `contesting`, a fact that
    /// gave back what it had replaced, but those in `logged`, which the
    /// change already has a row for.
    async fn log_contesting(
        &self,
        connection: &mut PgConnection,
        contesting: &[uuid::Uuid],
        logged: &[uuid::Uuid],
    ) -> Result<()> {
        let unsaid: Vec<uuid::Uuid> = contesting
            .iter()
            .filter(|id| !logged.contains(id))
            .copied()
            .collect();
        self.log_facts(connection, "fact.contested", &unsaid).await
    }

    /// Writes an `episode.recorded` row for each of `episodes` to the change
    /// log, in the order they were written.
    async fn log_episodes(
        &self,
        connection: &mut PgConnection,
        episodes: &[uuid::Uuid],
    ) -> Result<()> {
        if !self.shared || episodes.is_empty() {
            return Ok(());
        }
        self.database
            .query(
                "INSERT INTO changes (kind, episode, author, summary, scope, scope_name, trust, state)
                 SELECT 'episode.recorded', id, author, left(content, $2), scope, scope_name,
                        trust, 'recorded'
                 FROM episodes WHERE id = ANY($1::uuid[]) ORDER BY seq",
            )
            .bind(episodes)
            .bind(SUMMARY)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        // A channel of its own, which only a recorded episode notifies, so
        // a consolidation worker woken by it is not woken by its own facts.
        self.database
            .query(
                "SELECT pg_notify('cortex_episodes_' || oid::text, oid::text)
                 FROM pg_namespace WHERE nspname = current_schema()",
            )
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        self.notify(connection).await
    }

    /// Blanks the text of every earlier row about `facts` and `episodes`,
    /// and writes a row for each that carries only its id.
    async fn log_forgotten(
        &self,
        connection: &mut PgConnection,
        facts: &[uuid::Uuid],
        episodes: &[uuid::Uuid],
    ) -> Result<()> {
        if !self.shared || (facts.is_empty() && episodes.is_empty()) {
            return Ok(());
        }
        for sql in [
            "UPDATE changes SET summary = NULL
             WHERE fact = ANY($1::uuid[]) OR episode = ANY($2::uuid[])",
            "INSERT INTO changes (kind, fact, state)
             SELECT 'fact.forgotten', id, 'forgotten' FROM unnest($1::uuid[]) AS forgotten (id)",
            "INSERT INTO changes (kind, episode, state)
             SELECT 'episode.forgotten', id, 'forgotten'
             FROM unnest($2::uuid[]) AS forgotten (id)",
        ] {
            self.database
                .query(sql)
                .bind(facts)
                .bind(episodes)
                .execute(&mut *connection)
                .await
                .map_err(storage_error)?;
        }
        self.notify(connection).await
    }

    /// Tells listeners on this schema's channel that its log grew, when
    /// the transaction commits.
    async fn notify(&self, connection: &mut PgConnection) -> Result<()> {
        self.database
            .query(
                "SELECT pg_notify('cortex_changes_' || oid::text, oid::text)
                 FROM pg_namespace WHERE nspname = current_schema()",
            )
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        Ok(())
    }

    /// The one author of the episodes `sources`, where they have one.
    async fn owner_of_sources(
        &self,
        connection: &mut PgConnection,
        sources: &[uuid::Uuid],
    ) -> Result<Option<String>> {
        self.database
            .scalar(
                "SELECT CASE WHEN count(*) > 0 AND count(DISTINCT author) = 1
                                  AND count(author) = count(*)
                             THEN min(author) END
                 FROM episodes WHERE id = ANY($1::uuid[])",
            )
            .bind(sources)
            .fetch_one(&mut *connection)
            .await
            .map_err(storage_error)
    }

    /// The one author of the fact `fact`'s sources, where it has one.
    async fn owner_of_fact(
        &self,
        connection: &mut PgConnection,
        fact: Id,
    ) -> Result<Option<String>> {
        let owner: Option<Option<String>> = self
            .database
            .scalar("SELECT owner FROM facts WHERE id = $1")
            .bind(fact.0)
            .fetch_optional(&mut *connection)
            .await
            .map_err(storage_error)?;
        Ok(owner.flatten())
    }

    /// The write that supersedes the fact `$2` with `$1`, where no person
    /// settled it. It says so, since a server from before `settled` that ran
    /// on this store may have made the fact current again and left the mark.
    /// Where that server also made the next replacement, the mark is wrong and
    /// stays: the fact is not given back when its successor's trust falls.
    const fn replacement(&self) -> &'static str {
        if self.shared {
            "UPDATE facts SET superseded_by = $1, settled = false WHERE id = $2"
        } else {
            "UPDATE facts SET superseded_by = $1 WHERE id = $2"
        }
    }

    /// Whether `old` may be superseded by a fact owned by `owner`: in shared
    /// mode, only by the same one author, which a deleted account's name is
    /// not.
    async fn may_supersede(
        &self,
        connection: &mut PgConnection,
        old: Id,
        owner: Option<&str>,
    ) -> Result<bool> {
        if !self.shared {
            return Ok(true);
        }
        let held = self.owner_of_fact(connection, old).await?;
        Ok(owner.is_some_and(|owner| owner != crate::DELETED_ACCOUNT) && held.as_deref() == owner)
    }

    /// The same store, writing for the consolidation worker `worker`. In
    /// shared mode each write that consolidates (asserting a fact, adding a
    /// source or a reinforcement, marking episodes consolidated) checks,
    /// under the write lock, that `worker` still holds a live lease on every
    /// episode it uses, and fails otherwise, so a worker whose lease lapsed
    /// cannot write what the next claimant is writing. `unconsolidated`
    /// returns only its own claim, less what already became a fact, so a
    /// retry after [`Error::Busy`] does not consolidate an episode twice.
    ///
    /// A handle that is not fenced passes every lease check: it is for the
    /// service's own requests (a confirmation, an owner's or admin's
    /// decision), never for a consolidation worker.
    #[must_use]
    pub fn fenced(mut self, worker: impl Into<String>) -> Self {
        self.worker = Some(worker.into());
        self
    }

    /// Fails unless this handle's worker holds a live lease on every episode
    /// in `episodes`. A handle with no worker is not consolidating, and
    /// passes.
    async fn fence(&self, connection: &mut PgConnection, episodes: &[uuid::Uuid]) -> Result<()> {
        let Some(worker) = &self.worker else {
            return Ok(());
        };
        let held: i64 = self
            .database
            .scalar(
                "SELECT count(DISTINCT id) FROM episodes
                 WHERE id = ANY($1::uuid[]) AND claimed_by = $2
                   AND claimed_until >= clock_timestamp()",
            )
            .bind(episodes)
            .bind(worker)
            .fetch_one(&mut *connection)
            .await
            .map_err(storage_error)?;
        let wanted = episodes.iter().collect::<HashSet<_>>().len();
        if usize::try_from(held).unwrap_or(0) == wanted {
            Ok(())
        } else {
            Err(Error::Conflict(format!(
                "{worker}'s lease on these episodes lapsed or was never held"
            )))
        }
    }

    /// In shared mode, checks `fact`'s sources (all held, all under this
    /// handle's lease, all one author's) and returns that author, the owner
    /// the fact keeps. `None` for a store that is not shared.
    async fn owner_to_keep(
        &self,
        connection: &mut PgConnection,
        fact: &Fact,
    ) -> Result<Option<String>> {
        if !self.shared {
            return Ok(None);
        }
        let sources = uuids(&fact.derived_from);
        self.all_held(connection, &sources).await?;
        self.fence(connection, &sources).await?;
        let owner = self.owner_of_sources(connection, &sources).await?;
        if owner.is_none() {
            return Err(Error::Conflict(
                "a shared fact rests on one author's episodes, and these have none or several"
                    .to_owned(),
            ));
        }
        Ok(owner)
    }

    /// In shared mode, fails unless the fact `head` is in `scope`: a fact
    /// neither replaces nor contests one in another scope, since no one
    /// could then resolve the contest.
    async fn same_scope(
        &self,
        connection: &mut PgConnection,
        head: Id,
        wanted: &Scope,
    ) -> Result<()> {
        if !self.shared {
            return Ok(());
        }
        let row = self
            .database
            .query("SELECT scope, scope_name FROM facts WHERE id = $1")
            .bind(head.0)
            .fetch_one(&mut *connection)
            .await
            .map_err(storage_error)?;
        if scope(&row)? == *wanted {
            Ok(())
        } else {
            Err(Error::Conflict(format!(
                "a {wanted} fact neither replaces nor contests one in another scope"
            )))
        }
    }

    /// As [`Store::set_trust`], in the write `connection` holds.
    async fn set_trust_in(
        &self,
        connection: &mut PgConnection,
        episode: Id,
        trust: Trust,
    ) -> Result<bool> {
        let Some(row) = self
            .database
            .query("SELECT trust FROM episodes WHERE id = $1 FOR UPDATE")
            .bind(episode.0)
            .fetch_optional(&mut *connection)
            .await
            .map_err(storage_error)?
        else {
            return Ok(false);
        };
        let raised = trust > self::trust(&row)?.unwrap_or_default();
        self.database
            .query("UPDATE episodes SET trust = $1 WHERE id = $2")
            .bind(trust.as_str())
            .bind(episode.0)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        let facts: Vec<uuid::Uuid> = self
            .database
            .scalar("SELECT DISTINCT fact FROM sources WHERE episode = $1")
            .bind(episode.0)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        self.retrust(&mut *connection, &facts).await?;
        // Trust rising supersedes nothing and brings nothing back.
        let (revived, contesting) = if raised {
            (Vec::new(), Vec::new())
        } else {
            self.unsupersede(&mut *connection, &facts).await?
        };
        self.log_facts(&mut *connection, "fact.retrusted", &facts)
            .await?;
        self.log_side_effects(&mut *connection, &[], &revived, &[])
            .await?;
        self.log_contesting(&mut *connection, &contesting, &facts)
            .await?;
        Ok(true)
    }

    /// Whether the store holds every episode in `episodes`.
    async fn holds_all(&self, connection: &mut PgConnection, episodes: &[Id]) -> Result<bool> {
        let ids: Vec<uuid::Uuid> = episodes.iter().map(|id| id.0).collect();
        let missing: i64 = self
            .database
            .scalar(
                "SELECT count(*) FROM unnest($1::uuid[]) AS named (id)
                 WHERE NOT EXISTS (SELECT 1 FROM episodes WHERE episodes.id = named.id)",
            )
            .bind(ids)
            .fetch_one(connection)
            .await
            .map_err(storage_error)?;
        Ok(missing == 0)
    }

    /// Adds `fact`, and where it is `derived`, only while every episode it is
    /// derived from is held.
    #[allow(clippy::too_many_lines, reason = "one write, in its order")]
    async fn put_fact(
        &self,
        fact: &Fact,
        supersedes: Option<Id>,
        read: Option<&[Id]>,
    ) -> Result<Derived> {
        super::checked(fact)?;
        let mut transaction = self.write().await?;
        if let Some(read) = read {
            let read = [read, &fact.derived_from].concat();
            if !self.holds_all(&mut transaction, &read).await? {
                return Ok(Derived::Gone);
            }
        }
        let owner = self.owner_to_keep(&mut transaction, fact).await?;
        let sourced = self.trust_of(&mut transaction, &fact.derived_from).await?;
        let trust = crate::trust_for(owner.as_deref(), sourced.unwrap_or(fact.trust));
        let scope = self
            .scope_of(&mut transaction, &fact.derived_from)
            .await?
            .unwrap_or_else(|| fact.scope.clone());
        if self.shared && scope == Scope::Personal {
            return Err(Error::Storage(
                "a shared store keeps no personal fact, and these sources make one".to_owned(),
            ));
        }
        let (contests, replaced) = match supersedes {
            Some(old) => {
                self.replacing(&mut transaction, fact, &scope, trust, old)
                    .await?
            }
            None => (fact.contests, None),
        };
        self.database
            .query(
                "INSERT INTO facts
                     (id, content, confidence, embedding, embedding_model, superseded_by,
                      updated_at, scope, scope_name, node, trust, contests)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
            )
            .bind(fact.id.0)
            .bind(&fact.content)
            .bind(fact.confidence)
            .bind(fact.embedding.as_ref().map(|embedding| &embedding.values))
            .bind(fact.embedding.as_ref().map(|embedding| &embedding.model))
            .bind(fact.superseded_by.map(|id| id.0))
            .bind(fact.updated_at)
            .bind(scope.kind())
            .bind(scope.name())
            .bind(fact.node.map(|node| node.0))
            .bind(trust.as_str())
            .bind(contests.map(|id| id.0))
            .execute(&mut *transaction)
            .await
            .map_err(|error| match error {
                sqlx::Error::Database(database) if database.is_unique_violation() => {
                    Error::Storage(format!("fact {} is already held", fact.id))
                }
                other => storage_error(other),
            })?;
        if let Some(owner) = &owner {
            self.database
                .query("UPDATE facts SET owner = $1 WHERE id = $2")
                .bind(owner)
                .bind(fact.id.0)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        self.database
            .query(
                "INSERT INTO sources (fact, position, episode)
                 SELECT $1, (place - 1)::integer, episode
                 FROM unnest($2::uuid[]) WITH ORDINALITY AS listed (episode, place)",
            )
            .bind(fact.id.0)
            .bind(uuids(&fact.derived_from))
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        for episode in &fact.reinforced_by {
            self.database
                .query(
                    "INSERT INTO reinforcements (fact, episode) VALUES ($1, $2)
                     ON CONFLICT DO NOTHING",
                )
                .bind(fact.id.0)
                .bind(episode.0)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        let index = match &fact.embedding {
            Some(embedding) => self.index(&mut transaction, embedding).await?,
            None => None,
        };
        let kind = if contests.is_some() {
            "fact.contested"
        } else {
            "fact.asserted"
        };
        self.log_facts(&mut transaction, kind, &[fact.id.0]).await?;
        if let Some(head) = replaced {
            self.log_facts(&mut transaction, "fact.superseded", &[head])
                .await?;
        }
        transaction.commit().await.map_err(storage_error)?;
        self.made(index)?;
        Ok(Derived::Written)
    }

    /// Adds `episode` to the sources of `fact`'s lineage, and where it is
    /// `derived`, only while the episode is held.
    #[allow(clippy::too_many_lines, reason = "one write, in its order")]
    async fn put_source(
        &self,
        fact: Id,
        episode: Id,
        node: Option<Id>,
        read: Option<&[Id]>,
    ) -> Result<Derived> {
        let mut transaction = self.write().await?;
        if let Some(read) = read {
            let read = [read, &[episode]].concat();
            if !self.holds_all(&mut transaction, &read).await? {
                return Ok(Derived::Gone);
            }
        }
        if self.shared {
            self.all_held(&mut transaction, &[episode.0]).await?;
            self.fence(&mut transaction, &[episode.0]).await?;
        }
        let links = self.chain(&mut transaction, fact).await?;
        let Some(head) = super::head(&links, fact) else {
            return Ok(Derived::Replaced);
        };
        if read.is_some() && head != fact {
            return Ok(Derived::Replaced);
        }
        let sourced: bool = self
            .database
            .scalar("SELECT EXISTS (SELECT 1 FROM sources WHERE fact = $1 AND episode = $2)")
            .bind(head.0)
            .bind(episode.0)
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if !sourced {
            self.database
                .query(
                    "INSERT INTO sources (fact, position, episode)
                     SELECT $1, COALESCE(MAX(position) + 1, 0), $2 FROM sources WHERE fact = $1",
                )
                .bind(head.0)
                .bind(episode.0)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        self.database
            .query("DELETE FROM reinforcements WHERE fact = $1 AND episode = $2")
            .bind(head.0)
            .bind(episode.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let row = self
            .database
            .query("SELECT scope, scope_name, trust FROM facts WHERE id = $1")
            .bind(head.0)
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let before = scope(&row)?;
        let added = self.scope_of(&mut transaction, &[episode]).await?;
        let narrowed = added
            .and_then(|added| Scope::narrowest([&before, &added]))
            .unwrap_or(before);
        if self.shared && narrowed == Scope::Personal {
            return Err(Error::Storage(
                "a shared store keeps no personal fact, and this source would make one".to_owned(),
            ));
        }
        let source = self
            .trust_of(&mut transaction, &[episode])
            .await?
            .unwrap_or_default();
        let owner: Option<String> = if self.shared {
            self.database
                .scalar("SELECT owner FROM facts WHERE id = $1")
                .bind(head.0)
                .fetch_optional(&mut *transaction)
                .await
                .map_err(storage_error)?
                .flatten()
        } else {
            None
        };
        // A source's fact stays below people, whatever comes to support it.
        let raised = crate::trust_for(
            owner.as_deref(),
            trust(&row)?.unwrap_or_default().max(source),
        );
        self.database
            .query(
                "UPDATE facts SET scope = $1, scope_name = $2, node = COALESCE($3, node),
                     trust = $4, updated_at = CASE WHEN $5 THEN $6 ELSE updated_at END
                 WHERE id = $7",
            )
            .bind(narrowed.kind())
            .bind(narrowed.name())
            .bind(node.map(|node| node.0))
            .bind(raised.as_str())
            .bind(source > Trust::Untrusted)
            .bind(crate::now())
            .bind(head.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let kind = if source == Trust::Person {
            "fact.confirmed"
        } else {
            "fact.reinforced"
        };
        self.log_facts(&mut transaction, kind, &[head.0]).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(Derived::Written)
    }

    /// Fails unless the store holds every episode in `episodes`, so a fact
    /// never rests on a source the store cannot weigh or forget.
    async fn all_held(&self, connection: &mut PgConnection, episodes: &[uuid::Uuid]) -> Result<()> {
        let held: i64 = self
            .database
            .scalar("SELECT count(*) FROM episodes WHERE id = ANY($1::uuid[])")
            .bind(episodes)
            .fetch_one(&mut *connection)
            .await
            .map_err(storage_error)?;
        let wanted = episodes.iter().collect::<HashSet<_>>().len();
        if wanted > 0 && usize::try_from(held).unwrap_or(0) == wanted {
            Ok(())
        } else {
            Err(Error::Conflict(
                "a shared store keeps no fact on a source it does not hold".to_owned(),
            ))
        }
    }

    /// The change log after `after`, at most `most` rows, in commit order.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the log cannot be
    /// read.
    pub async fn changes(&self, after: i64, most: usize) -> Result<Vec<Change>> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store keeps a change log".to_owned(),
            ));
        }
        let mut transaction = self.database.begin().await?;
        let rows = self
            .database
            .query("SELECT * FROM changes WHERE seq > $1 ORDER BY seq LIMIT $2")
            .bind(after)
            .bind(i64::try_from(most).unwrap_or(i64::MAX))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        rows.iter().map(change_of).collect()
    }

    /// The later of `at`, this server's clock, and the database's. The
    /// database stamps the change log, so a read that ends at this server's
    /// clock misses the newest change wherever the database's is ahead.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn latest(&self, at: DateTime<Utc>) -> Result<DateTime<Utc>> {
        let mut transaction = self.database.begin().await?;
        let there: DateTime<Utc> = self
            .database
            .scalar("SELECT clock_timestamp()")
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(there.max(at))
    }

    /// The change log from `since` up to `until`, newest first, at most
    /// `most` rows, and only those before `before` where it is given: the
    /// `seq` of the last row of the page before, so a reader pages back
    /// through a busy week without missing or repeating a row. `kinds`, where
    /// it is not empty, keeps only rows of those kinds.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the log cannot be
    /// read.
    pub async fn changes_between(
        &self,
        since: DateTime<Utc>,
        until: DateTime<Utc>,
        before: Option<i64>,
        kinds: &[String],
        most: usize,
    ) -> Result<Vec<Change>> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store keeps a change log".to_owned(),
            ));
        }
        let mut transaction = self.database.begin().await?;
        let rows = self
            .database
            .query(
                "SELECT * FROM changes
                 WHERE at >= $1 AND at < $2 AND seq < $3
                   AND (cardinality($4::text[]) = 0 OR kind = ANY($4::text[]))
                 ORDER BY seq DESC LIMIT $5",
            )
            .bind(since)
            .bind(until)
            .bind(before.unwrap_or(i64::MAX))
            .bind(kinds)
            .bind(i64::try_from(most).unwrap_or(i64::MAX))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        rows.iter().map(change_of).collect()
    }

    /// Claims unconsolidated episodes for `worker` until `lease` has passed:
    /// the oldest episode no live lease holds, and with it either every free
    /// episode holding the same open reservation (a reservation is never
    /// split between claims, so it is settled once), or, where it holds
    /// none, at most `most` others by the same author in the same scope at
    /// the same trust, so a fact drawn from them rests on one person's
    /// episodes. A reservation taken over this way is now `worker`'s, and
    /// the worker whose lease lapsed can no longer settle it.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the claim cannot
    /// be written.
    pub async fn claim(
        &self,
        worker: &str,
        most: usize,
        lease: std::time::Duration,
    ) -> Result<Claim> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store leases episodes".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        let rows = self
            .database
            .query(
                "WITH free AS (
                     SELECT * FROM episodes
                     WHERE consolidated_at IS NULL
                       AND (claimed_until IS NULL OR claimed_until < clock_timestamp())
                       AND NOT EXISTS (SELECT 1 FROM sources WHERE sources.episode = episodes.id)
                       AND NOT EXISTS (
                           SELECT 1 FROM reinforcements
                           WHERE reinforcements.episode = episodes.id
                       )
                 ), first AS (
                     -- People's before any source's, oldest first, so a
                     -- source's backfill never holds up what people share.
                     SELECT author, scope, scope_name, trust, reservation
                     FROM free
                     ORDER BY COALESCE(author LIKE 'source:%', FALSE), seq
                     LIMIT 1
                 ), chosen AS (
                     SELECT free.id FROM free, first
                     WHERE (first.reservation IS NOT NULL
                            AND free.reservation = first.reservation)
                        OR (first.reservation IS NULL AND free.reservation IS NULL
                            AND free.author IS NOT DISTINCT FROM first.author
                            AND free.scope = first.scope
                            AND free.scope_name IS NOT DISTINCT FROM first.scope_name
                            AND free.trust IS NOT DISTINCT FROM first.trust)
                     ORDER BY free.seq
                     LIMIT CASE WHEN (SELECT reservation FROM first) IS NULL THEN $3 END
                 )
                 UPDATE episodes
                 SET claimed_by = $1, claimed_until = clock_timestamp() + make_interval(secs => $2)
                 FROM chosen WHERE episodes.id = chosen.id
                 RETURNING episodes.seq, episodes.id, episodes.trace, episodes.content,
                     episodes.occurred_at, episodes.scope, episodes.scope_name, episodes.node,
                     episodes.trust, episodes.author, episodes.reservation",
            )
            .bind(worker)
            .bind(lease.as_secs_f64())
            .bind(i64::try_from(most).unwrap_or(i64::MAX))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let mut rows = rows;
        rows.sort_by_key(|row| row.try_get::<i64, _>("seq").unwrap_or_default());
        let left: Option<String> = match rows.first() {
            Some(row) => row.try_get("reservation").map_err(storage_error)?,
            None => None,
        };
        let mut reservation = None;
        if let Some(left) = left {
            let taken = self
                .database
                .query(
                    "UPDATE reservations SET worker = $2
                     WHERE id = $1 AND state = 'open'",
                )
                .bind(&left)
                .bind(worker)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
            if taken.rows_affected() == 1 {
                reservation = Some(left);
            } else {
                // A reservation already closed is no one's to reuse.
                self.database
                    .query("UPDATE episodes SET reservation = NULL WHERE reservation = $1")
                    .bind(&left)
                    .execute(&mut *transaction)
                    .await
                    .map_err(storage_error)?;
            }
        }
        transaction.commit().await.map_err(storage_error)?;
        Ok(Claim {
            episodes: rows.iter().map(episode).collect::<Result<_>>()?,
            reservation,
        })
    }

    /// Opens the AI reservation `reservation`, for the `episodes` `worker`
    /// claimed, and stores it with them, so a claim of them after a lapsed
    /// lease takes it over. Writes nothing, and returns false, unless every
    /// episode is still `worker`'s under a live lease.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the write fails.
    pub async fn reserve(&self, worker: &str, episodes: &[Id], reservation: &str) -> Result<bool> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store leases episodes".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        let set = self
            .database
            .query(
                "UPDATE episodes SET reservation = $1
                 WHERE id = ANY($2::uuid[]) AND claimed_by = $3
                   AND claimed_until >= clock_timestamp()",
            )
            .bind(reservation)
            .bind(uuids(episodes))
            .bind(worker)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if usize::try_from(set.rows_affected()).unwrap_or(usize::MAX) != episodes.len() {
            return Ok(false);
        }
        self.database
            .query("INSERT INTO reservations (id, worker, episodes) VALUES ($1, $2, $3)")
            .bind(reservation)
            .bind(worker)
            .bind(i32::try_from(episodes.len()).unwrap_or(i32::MAX))
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(true)
    }

    /// Holds for `lease` from now those of `episodes` that `worker` still
    /// has claimed, so a pass of many model calls keeps its claim. A claim
    /// that lapsed stays lapsed.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the write fails.
    pub async fn renew(
        &self,
        worker: &str,
        episodes: &[Id],
        lease: std::time::Duration,
    ) -> Result<()> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store leases episodes".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        self.database
            .query(
                "UPDATE episodes
                 SET claimed_until = clock_timestamp() + make_interval(secs => $3)
                 WHERE id = ANY($1::uuid[]) AND claimed_by = $2
                   AND claimed_until >= clock_timestamp()",
            )
            .bind(uuids(episodes))
            .bind(worker)
            .bind(lease.as_secs_f64())
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)
    }

    /// Closes the open reservation `reservation`, held by `worker`, as
    /// `settling` (the ledger is about to charge it) or `canceled`, and
    /// takes it off its episodes. Returns whether this call closed it: only
    /// then may the caller tell the ledger, so a reservation is charged or
    /// given back once, whoever else held it.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the write fails.
    pub async fn close(&self, worker: &str, reservation: &str, settling: bool) -> Result<bool> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store keeps reservations".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        let closed = self
            .database
            .query(
                "UPDATE reservations SET state = $3, decided_at = now()
                 WHERE id = $1 AND worker = $2 AND state = 'open'",
            )
            .bind(reservation)
            .bind(worker)
            .bind(if settling { "settling" } else { "canceled" })
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?
            .rows_affected()
            == 1;
        if closed {
            self.database
                .query("UPDATE episodes SET reservation = NULL WHERE reservation = $1")
                .bind(reservation)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        transaction.commit().await.map_err(storage_error)?;
        Ok(closed)
    }

    /// Records that the ledger charged the reservation `reservation`, held
    /// by `worker`.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the write fails.
    pub async fn settled(&self, worker: &str, reservation: &str) -> Result<()> {
        let mut transaction = self.write().await?;
        self.database
            .query(
                "UPDATE reservations SET state = 'settled', decided_at = now()
                 WHERE id = $1 AND worker = $2 AND state = 'settling'",
            )
            .bind(reservation)
            .bind(worker)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)
    }

    /// Reservations no one is working under any more, now `worker`'s to
    /// settle: open ones whose every episode is done (consolidated, or a
    /// fact's source, which this marks consolidated) and none under a live
    /// lease, and ones left `settling` a minute ago, whose ledger call
    /// failed. Each is `settling` and `worker`'s once returned.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the write fails.
    pub async fn adopt(&self, worker: &str) -> Result<Vec<Adopted>> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store keeps reservations".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        // Episodes that became a fact's source or reinforcement under a lease
        // that lapsed before they were marked are done.
        self.database
            .query(
                "UPDATE episodes SET consolidated_at = now(), claimed_by = NULL,
                     claimed_until = NULL
                 WHERE consolidated_at IS NULL
                   AND (claimed_until IS NULL OR claimed_until < clock_timestamp())
                   AND (EXISTS (SELECT 1 FROM sources WHERE sources.episode = episodes.id)
                        OR EXISTS (
                            SELECT 1 FROM reinforcements
                            WHERE reinforcements.episode = episodes.id
                        ))",
            )
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let rows = self
            .database
            .query(
                "UPDATE reservations SET worker = $1, state = 'settling', decided_at = now()
                 WHERE (state = 'settling' AND decided_at < now() - interval '1 minute')
                    OR (state = 'open' AND created_at < now() - interval '1 minute'
                        AND NOT EXISTS (
                            SELECT 1 FROM episodes
                            WHERE episodes.reservation = reservations.id
                              AND (episodes.consolidated_at IS NULL
                                   OR episodes.claimed_until >= clock_timestamp())
                        ))
                 RETURNING id, episodes",
            )
            .bind(worker)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let adopted: Vec<Adopted> = rows
            .iter()
            .map(|row| {
                let episodes: i32 = row.try_get("episodes").map_err(storage_error)?;
                Ok(Adopted {
                    reservation: row.try_get("id").map_err(storage_error)?,
                    episodes: usize::try_from(episodes).unwrap_or_default(),
                })
            })
            .collect::<Result<_>>()?;
        for found in &adopted {
            self.database
                .query("UPDATE episodes SET reservation = NULL WHERE reservation = $1")
                .bind(&found.reservation)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        transaction.commit().await.map_err(storage_error)?;
        Ok(adopted)
    }

    /// How many episodes reservations opened in the last hour cover,
    /// canceled ones aside: every paid model call, whichever worker made
    /// it, for the organization's hourly limit.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn reserved_this_hour(&self) -> Result<usize> {
        let mut transaction = self.database.begin().await?;
        let count: i64 = self
            .database
            .scalar(
                "SELECT COALESCE(sum(episodes), 0)::bigint FROM reservations
                 WHERE created_at > now() - interval '1 hour' AND state <> 'canceled'",
            )
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(usize::try_from(count).unwrap_or_default())
    }

    /// Releases `worker`'s claim on `episodes` without consolidating them,
    /// and takes their reservation off them; closing the reservation is the
    /// caller's, with [`Postgres::close`]. An episode that already became a
    /// fact's source or reinforcement is marked consolidated instead, since
    /// no claim would take it again. No worker claims the rest until
    /// `retry_after` has passed, so an episode a model keeps failing on does
    /// not hold the head of the queue.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the write fails.
    pub async fn release(
        &self,
        worker: &str,
        episodes: &[Id],
        retry_after: std::time::Duration,
    ) -> Result<()> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store leases episodes".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        for sql in [
            "UPDATE episodes SET consolidated_at = now(), claimed_by = NULL,
                 claimed_until = NULL, reservation = NULL
             WHERE id = ANY($1::uuid[]) AND claimed_by = $2
               AND (EXISTS (SELECT 1 FROM sources WHERE sources.episode = episodes.id)
                    OR EXISTS (
                        SELECT 1 FROM reinforcements WHERE reinforcements.episode = episodes.id
                    ))",
            "UPDATE episodes
             SET claimed_by = NULL,
                 claimed_until = clock_timestamp() + make_interval(secs => $3),
                 reservation = NULL
             WHERE id = ANY($1::uuid[]) AND claimed_by = $2",
        ] {
            self.database
                .query(sql)
                .bind(uuids(episodes))
                .bind(worker)
                .bind(retry_after.as_secs_f64())
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        transaction.commit().await.map_err(storage_error)
    }

    /// A person's confirmation of the fact `fact`: an episode of `Person`
    /// trust by `author`, in the fact's scope, holding its text, made one of
    /// its sources in the same transaction, so the fact is as trusted as a
    /// person's word. The episode is marked consolidated, since it is already
    /// a source. The service decides who may confirm and how recently they
    /// signed in; this is the one path that writes a person-trust episode in
    /// shared mode.
    ///
    /// **Someone else confirming one side of a contest ends it**, as an
    /// owner's or admin's [`Postgres::resolve`] would: the confirmed fact
    /// stands, and the fact it contested and every fact contesting it are
    /// superseded by it. A person confirming their own fact only raises its
    /// trust.
    ///
    /// # Errors
    ///
    /// - [`Error::NotFound`] where no fact has the id;
    /// - [`Error::Conflict`] where the fact is no longer current (another
    ///   replaced it, and its text is not what the person saw), or `author`
    ///   already confirmed it;
    /// - [`Error::Storage`] where the store is not shared, or a write fails.
    pub async fn confirm(&self, fact: Id, author: &str) -> Result<Id> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store confirms through this path".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        let row = self
            .database
            .query("SELECT content, scope, scope_name, superseded_by FROM facts WHERE id = $1")
            .bind(fact.0)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(storage_error)?
            .ok_or(Error::NotFound(fact))?;
        let replaced: Option<uuid::Uuid> = row.try_get("superseded_by").map_err(storage_error)?;
        if replaced.is_some() {
            return Err(Error::Conflict(
                "another fact replaced this one, so it is no longer the one to confirm".to_owned(),
            ));
        }
        let already: bool = self
            .database
            .scalar(
                "SELECT EXISTS (
                     SELECT 1 FROM sources JOIN episodes ON episodes.id = sources.episode
                     WHERE sources.fact = $1 AND episodes.author = $2
                       AND episodes.trust = 'person'
                 )",
            )
            .bind(fact.0)
            .bind(author)
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if already {
            return Err(Error::Conflict(format!(
                "{author} already confirmed this fact"
            )));
        }
        let content: String = row.try_get("content").map_err(storage_error)?;
        let within = scope(&row)?;
        let episode = Id::new();
        let now = crate::now();
        self.database
            .query(
                "INSERT INTO episodes
                     (id, trace, occurred_at, content, scope, scope_name, trust, author,
                      consolidated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, 'person', $7, $3)",
            )
            .bind(episode.0)
            .bind(Id::new().0)
            .bind(now)
            .bind(&content)
            .bind(within.kind())
            .bind(within.name())
            .bind(author)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        self.database
            .query(
                "INSERT INTO sources (fact, position, episode)
                 SELECT $1, COALESCE(MAX(position) + 1, 0), $2 FROM sources WHERE fact = $1",
            )
            .bind(fact.0)
            .bind(episode.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let rivals = self.raised(&mut transaction, fact, author, now).await?;
        self.log_episodes(&mut transaction, &[episode.0]).await?;
        self.log_facts(&mut transaction, "fact.superseded", &rivals)
            .await?;
        self.log_facts(&mut transaction, "fact.confirmed", &[fact.0])
            .await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(episode)
    }

    /// Raises `fact`, which `author` just confirmed, and returns the facts
    /// its contests ended. A person confirming their own fact raises its
    /// trust; only someone else's yes, or an owner's or admin's resolve, ends
    /// its contest. A source's fact is quoted material: a yes lifts it to
    /// `workspace` at most and ends no contest, so only a resolve, or the
    /// contested fact's own author, settles one.
    async fn raised(
        &self,
        transaction: &mut PgConnection,
        fact: Id,
        author: &str,
        now: DateTime<Utc>,
    ) -> Result<Vec<uuid::Uuid>> {
        let owner: Option<String> = self
            .database
            .scalar("SELECT owner FROM facts WHERE id = $1")
            .bind(fact.0)
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let trust = crate::trust_for(owner.as_deref(), Trust::Person);
        self.database
            .query("UPDATE facts SET trust = $3, updated_at = $2 WHERE id = $1")
            .bind(fact.0)
            .bind(now)
            .bind(trust.as_str())
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if owner.as_deref() == Some(author) || owner.as_deref().is_some_and(crate::from_source) {
            Ok(Vec::new())
        } else {
            self.end_contests(transaction, fact).await
        }
    }

    /// How many current facts sources wrote are held, untrusted until a
    /// person confirms them: the held facts a source wrote, of those `page`
    /// lists with `held`, as the review shows them, in one read. Nothing in a
    /// store that is not shared.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn held_from_sources(&self) -> Result<i64> {
        if !self.shared {
            return Ok(0);
        }
        let mut transaction = self.database.begin().await?;
        let count: i64 = self
            .database
            .scalar(
                "SELECT COUNT(*) FROM facts
                 WHERE superseded_by IS NULL AND trust = 'untrusted'
                   AND owner LIKE $1",
            )
            .bind(format!("{}%", crate::SOURCE_AUTHOR))
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(count)
    }

    /// The owner of each of `facts` the store holds with one, in a shared
    /// store: who a reader is told a fact came from, such as a source.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn owners(&self, facts: &[Id]) -> Result<std::collections::HashMap<Id, String>> {
        if !self.shared || facts.is_empty() {
            return Ok(std::collections::HashMap::new());
        }
        let mut transaction = self.database.begin().await?;
        let rows = self
            .database
            .query("SELECT id, owner FROM facts WHERE id = ANY($1::uuid[]) AND owner IS NOT NULL")
            .bind(uuids(facts))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        rows.iter()
            .map(|row| {
                Ok((
                    Id(row.try_get("id").map_err(storage_error)?),
                    row.try_get("owner").map_err(storage_error)?,
                ))
            })
            .collect()
    }

    /// The facts that rest on any of `episodes`, as a source of each.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn derived_from(&self, episodes: &[Id]) -> Result<Vec<Id>> {
        if episodes.is_empty() {
            return Ok(Vec::new());
        }
        let mut transaction = self.database.begin().await?;
        let ids: Vec<uuid::Uuid> = self
            .database
            .scalar("SELECT DISTINCT fact FROM sources WHERE episode = ANY($1::uuid[])")
            .bind(uuids(episodes))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(ids.into_iter().map(Id).collect())
    }

    /// Starts a write of several changes that all happen or none do, with the
    /// caller's own statements among them: see [`Together`]. It holds one
    /// connection and the store's write lock until it is finished or dropped.
    ///
    /// # Errors
    ///
    /// [`Error::Busy`] where the store's turn to write did not come in time,
    /// or [`Error::Storage`] if the database fails.
    pub async fn together(&self) -> Result<Together> {
        Ok(Together {
            writing: self.write().await?,
            store: self.clone(),
        })
    }

    /// Those of `facts` a source wrote that no source's text supports any
    /// more, in the read or write `connection` holds.
    async fn orphans(
        &self,
        connection: &mut PgConnection,
        facts: &[uuid::Uuid],
    ) -> Result<Vec<uuid::Uuid>> {
        self.database
            .scalar(
                // Only confirmations, a person's yes at `person` trust, may
                // be left: a person's own words that came to support a fact
                // keep it.
                "SELECT f.id FROM facts f
                 WHERE f.id = ANY($1::uuid[]) AND f.owner LIKE 'source:%' AND NOT EXISTS (
                     SELECT 1 FROM sources s JOIN episodes e ON e.id = s.episode
                     WHERE s.fact = f.id
                       AND (e.author LIKE 'source:%' OR e.trust IS DISTINCT FROM 'person')
                 )
                 ORDER BY f.seq",
            )
            .bind(facts)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)
    }

    /// Deletes each of `facts` that a source wrote and no source's text
    /// supports any more, whatever confirmations it kept: a confirmation
    /// vouches for the text, and with the text gone it vouches for nothing.
    /// Returns the facts deleted.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where a read or a deletion fails.
    pub async fn drop_quoted(&self, facts: &[Id]) -> Result<Vec<Id>> {
        let mut dropped = Vec::new();
        if !self.shared {
            return Ok(dropped);
        }
        for fact in facts {
            let mut transaction = self.database.begin().await?;
            let orphan = !self.orphans(&mut transaction, &[fact.0]).await?.is_empty();
            transaction.commit().await.map_err(storage_error)?;
            if orphan && self.delete_fact(*fact).await? {
                dropped.push(*fact);
            }
        }
        Ok(dropped)
    }

    /// Which of `episodes` the store holds as consolidated.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn consolidated(&self, episodes: &[Id]) -> Result<Vec<Id>> {
        let mut transaction = self.database.begin().await?;
        let ids: Vec<uuid::Uuid> = self
            .database
            .scalar(
                "SELECT id FROM episodes
                 WHERE id = ANY($1::uuid[]) AND consolidated_at IS NOT NULL",
            )
            .bind(uuids(episodes))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(ids.into_iter().map(Id).collect())
    }

    /// Who owns `fact` in a shared store: the author its first sources were
    /// written by, such as a person's account or a source's `source:<name>`.
    /// `None` where the store holds no such fact, or keeps no owner.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn owner(&self, fact: Id) -> Result<Option<String>> {
        if !self.shared {
            return Ok(None);
        }
        let mut transaction = self.database.begin().await?;
        let owner: Option<Option<String>> = self
            .database
            .scalar("SELECT owner FROM facts WHERE id = $1")
            .bind(fact.0)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(owner.flatten())
    }

    /// Ends every contest `fact` is in: the fact it contests and each fact
    /// contesting it are superseded by it, and none of them contests after.
    /// Returns the facts superseded.
    async fn end_contests(
        &self,
        transaction: &mut PgConnection,
        fact: Id,
    ) -> Result<Vec<uuid::Uuid>> {
        // Confirming one side of a contest ends it: the confirmed fact stands,
        // and the one it contested, and every one that contested it, are
        // superseded by it.
        // What it contests, in its column and its rows.
        let contested: Vec<uuid::Uuid> = self
            .database
            .scalar(
                "SELECT contests FROM facts WHERE id = $1 AND contests IS NOT NULL
                 UNION SELECT contested FROM fact_contests WHERE fact = $1",
            )
            .bind(fact.0)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        // And what contests it, in their columns and their rows.
        let mut rivals: Vec<uuid::Uuid> = self
            .database
            .scalar(
                "SELECT id FROM facts WHERE contests = $1 AND superseded_by IS NULL
                 UNION SELECT fc.fact FROM fact_contests fc JOIN facts f ON f.id = fc.fact
                     WHERE fc.contested = $1 AND f.superseded_by IS NULL",
            )
            .bind(fact.0)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        for older in &contested {
            let links = self.chain(&mut *transaction, Id(*older)).await?;
            if let Some(head) = super::head(&links, Id(*older)) {
                if head != fact && !rivals.contains(&head.0) {
                    rivals.push(head.0);
                }
            }
        }
        if !rivals.is_empty() || !contested.is_empty() {
            self.database
                .query(
                    "UPDATE facts SET superseded_by = $1, settled = true
                     WHERE id = ANY($2::uuid[]) AND superseded_by IS NULL",
                )
                .bind(fact.0)
                .bind(&rivals)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
            // The contests that end: the confirmed fact's own, and those its
            // rivals made, which a replaced fact no longer makes. A third
            // fact's contest of a rival stays, and follows the rival's chain
            // to the confirmed fact.
            let challengers: Vec<uuid::Uuid> = std::iter::once(fact.0)
                .chain(rivals.iter().copied())
                .collect();
            let ending = self.outgoing(&mut *transaction, &challengers).await?;
            let uncontested: Vec<uuid::Uuid> = self
                .settle_pairs(&mut *transaction, &ending)
                .await?
                .into_iter()
                .filter(|id| !challengers.contains(id))
                .collect();
            self.log_facts(&mut *transaction, "fact.uncontested", &uncontested)
                .await?;
        }
        Ok(rivals)
    }

    /// A page of the current facts, in the order they were asserted, after
    /// `after` (a fact's `seq`, 0 for the first page): `held` alone, or none
    /// held, and in `scope` where one is named. With the page comes the
    /// newest change in the log, read just before it, so a view that draws
    /// the page and follows the stream from there misses nothing.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the read fails.
    pub async fn page(
        &self,
        after: i64,
        most: usize,
        held: bool,
        scope: Option<&Scope>,
    ) -> Result<Page> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store pages its facts".to_owned(),
            ));
        }
        // A batch takes no parameters: each value is written into it, the
        // numbers as numbers and the scope with `literal`.
        let within = match scope {
            Some(scope) => format!(
                "(scope = {} AND scope_name IS NOT DISTINCT FROM {})",
                literal(scope.kind())?,
                scope.name().map_or(Ok("NULL".to_owned()), literal)?
            ),
            None => "TRUE".to_owned(),
        };
        let limit = i64::try_from(most).unwrap_or(i64::MAX - 1) + 1;
        let page = format!(
            "WITH chosen AS (
                 SELECT id FROM facts
                 WHERE superseded_by IS NULL AND seq > {after}
                   AND (trust = 'untrusted') = {held} AND {within}
                 ORDER BY seq LIMIT {limit}
             )"
        );
        // The log is read before the facts: a change committed between the
        // two is then both in the page and after `changes`, and a view
        // applies it twice, which is harmless, rather than never.
        let mut batch = vec!["SELECT COALESCE(max(seq), 0) AS newest FROM changes".to_owned()];
        batch.extend(self.fact_statements(&page, false));
        let sets = self.answers(&batch).await?;
        let newest: i64 = sets[0]
            .first()
            .map_or(Ok(0), |row| row.try_get("newest").map_err(storage_error))?;
        let (mut facts, mut owners) = self.facts_answered(&sets[1..4])?;
        let more = facts.len() > most;
        facts.truncate(most);
        owners.retain(|id, _| facts.iter().any(|fact| fact.id == *id));
        let next = if more {
            most.checked_sub(1)
                .and_then(|last| sets[1].get(last))
                .map(|row| row.try_get("seq").map_err(storage_error))
                .transpose()?
        } else {
            None
        };
        Ok(Page {
            next,
            facts,
            changes: newest,
            owners,
        })
    }

    /// The three statements that read the facts `chosen` names, a `WITH`
    /// clause naming a table `chosen` of ids, only the current ones where
    /// `current`: the facts, with their owners
    /// where the store is shared; the episodes each rests on; and those that
    /// said each again.
    fn fact_statements(&self, chosen: &str, current: bool) -> [String; 3] {
        let owner = if self.shared { ", owner" } else { "" };
        let current = if current {
            " AND superseded_by IS NULL"
        } else {
            ""
        };
        [
            format!(
                "{chosen} SELECT {}{owner} FROM facts
                 WHERE id IN (SELECT id FROM chosen){current} ORDER BY seq",
                fact_columns!()
            ),
            format!(
                "{chosen} SELECT fact, episode FROM sources
                 WHERE fact IN (SELECT id FROM chosen) ORDER BY fact, position"
            ),
            format!(
                "{chosen} SELECT fact, episode FROM reinforcements
                 WHERE fact IN (SELECT id FROM chosen) ORDER BY seq"
            ),
        ]
    }

    /// The facts the answers to [`Postgres::fact_statements`] hold, and the
    /// owner of each that has one.
    fn facts_answered(&self, sets: &[Vec<PgRow>]) -> Result<(Vec<Fact>, HashMap<Id, String>)> {
        let facts = Self::facts_of(&sets[0], &sets[1], &sets[2])?;
        let mut owners = HashMap::new();
        if self.shared {
            for row in &sets[0] {
                let owner: Option<String> = row.try_get("owner").map_err(storage_error)?;
                if let Some(owner) = owner {
                    owners.insert(Id(row.try_get("id").map_err(storage_error)?), owner);
                }
            }
        }
        Ok((facts, owners))
    }

    /// Which of `facts` this store still holds, current or superseded: a
    /// fact forgotten with its episodes is held no longer. A reader that
    /// copied shared facts asks, to drop its copies of the rest.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn held_facts(&self, facts: &[Id]) -> Result<Vec<Id>> {
        let ids: Vec<uuid::Uuid> = facts.iter().map(|fact| fact.0).collect();
        let mut transaction = self.database.begin().await?;
        let held: Vec<uuid::Uuid> = self
            .database
            .scalar("SELECT id FROM facts WHERE id = ANY($1::uuid[])")
            .bind(&ids)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(held.into_iter().map(Id).collect())
    }

    /// Every current or superseded fact `author` owns: what forgetting a
    /// person forgets along with their episodes, since a fact holds their
    /// words even where others' confirmations still support it.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the read fails.
    pub async fn owned(&self, author: &str) -> Result<Vec<Id>> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store keeps owners".to_owned(),
            ));
        }
        let mut transaction = self.database.begin().await?;
        let ids: Vec<uuid::Uuid> = self
            .database
            .scalar("SELECT id FROM facts WHERE owner = $1 ORDER BY seq")
            .bind(author)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(ids.into_iter().map(Id).collect())
    }

    /// Writes `to` in place of `author` wherever a shared store names them:
    /// as the author of their episodes, the owner of their facts, and in the
    /// change log. What a person whose account was deleted shared stays the
    /// organization's, under a name that is no longer theirs. Returns how
    /// many episodes it relabeled.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the write fails.
    pub async fn relabel(&self, author: &str, to: &str) -> Result<u64> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store keeps authors".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        let episodes = self
            .database
            .query("UPDATE episodes SET author = $2 WHERE author = $1")
            .bind(author)
            .bind(to)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?
            .rows_affected();
        // What a server from before `settled` settled on this store shows only
        // in the two owners, and one of them goes now.
        self.database
            .query(
                "UPDATE facts SET settled = true FROM facts AS newer
                 WHERE newer.id = facts.superseded_by AND NOT facts.settled
                   AND facts.owner IS DISTINCT FROM newer.owner
                   AND $1 IN (facts.owner, newer.owner)",
            )
            .bind(author)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        for sql in [
            "UPDATE facts SET owner = $2 WHERE owner = $1",
            "UPDATE changes SET author = $2 WHERE author = $1",
        ] {
            self.database
                .query(sql)
                .bind(author)
                .bind(to)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        transaction.commit().await.map_err(storage_error)?;
        Ok(episodes)
    }

    /// Every episode `author` wrote, oldest first: what forgetting a person's
    /// shared memory forgets.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn authored(&self, author: &str) -> Result<Vec<Id>> {
        let mut transaction = self.database.begin().await?;
        let ids: Vec<uuid::Uuid> = self
            .database
            .scalar("SELECT id FROM episodes WHERE author = $1 ORDER BY seq")
            .bind(author)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(ids.into_iter().map(Id).collect())
    }

    /// Ends a contest: `standing` stays, and `other`, which contested it or
    /// which it contested (or a later fact in that one's lineage), is
    /// superseded by it, whoever owns either, and neither contests anything
    /// after. An owner or admin of the organization decides; the store does
    /// not check who. Returns false where the store is not shared, either
    /// fact is not current, the two are in different scopes, or they are not
    /// in contest.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the write fails.
    pub async fn resolve(&self, standing: Id, other: Id) -> Result<bool> {
        if !self.shared || standing == other {
            return Ok(false);
        }
        let mut transaction = self.write().await?;
        let rows = self
            .database
            .query(
                "SELECT id, contests, scope, scope_name FROM facts
                 WHERE id = ANY($1::uuid[]) AND superseded_by IS NULL",
            )
            .bind(vec![standing.0, other.0])
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if rows.len() != 2 || scope(&rows[0])? != scope(&rows[1])? {
            return Ok(false);
        }
        // A contest between the two, in a column or a row, either way, where
        // what one contests leads by its successors to the other. `ended`
        // gathers each fact a contest between them names.
        let mut ending: Vec<(uuid::Uuid, uuid::Uuid)> = Vec::new();
        let mut in_contest = false;
        for (id, rival) in [(standing, other), (other, standing)] {
            let contested: Vec<uuid::Uuid> = self
                .database
                .scalar(
                    "SELECT contests FROM facts WHERE id = $1 AND contests IS NOT NULL
                     UNION SELECT contested FROM fact_contests WHERE fact = $1",
                )
                .bind(id.0)
                .fetch_all(&mut *transaction)
                .await
                .map_err(storage_error)?;
            for older in contested {
                let links = self.chain(&mut transaction, Id(older)).await?;
                if super::head(&links, Id(older)) == Some(rival) {
                    in_contest = true;
                    ending.push((id.0, older));
                }
            }
        }
        if !in_contest {
            return Ok(false);
        }
        self.database
            .query("UPDATE facts SET superseded_by = $1, settled = true WHERE id = $2")
            .bind(standing.0)
            .bind(other.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        // The pairs between the two end, and what the replaced one contested;
        // a third fact's contest of either stays.
        ending.extend(self.outgoing(&mut transaction, &[other.0]).await?);
        let uncontested: Vec<uuid::Uuid> = self
            .settle_pairs(&mut transaction, &ending)
            .await?
            .into_iter()
            .filter(|id| *id != other.0)
            .collect();
        self.log_facts(&mut transaction, "fact.uncontested", &uncontested)
            .await?;
        self.log_facts(&mut transaction, "fact.superseded", &[other.0])
            .await?;
        self.log_facts(&mut transaction, "fact.resolved", &[standing.0])
            .await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(true)
    }
}

/// Each fact `$1` names, and the current head of its chain: the fact itself
/// where nothing replaced it, and none where a cycle or a missing link leaves
/// no head within a hundred steps.
const HEADS: &str = "
    WITH RECURSIVE walk (start, id, next, depth) AS (
        SELECT id, id, superseded_by, 0 FROM facts WHERE id = ANY($1::uuid[])
        UNION ALL
        SELECT walk.start, f.id, f.superseded_by, walk.depth + 1
            FROM walk JOIN facts f ON f.id = walk.next
            WHERE walk.depth < 100
    )
    SELECT start, id FROM walk WHERE next IS NULL";

#[cfg(test)]
mod tests {
    //! Organizations kept apart in one database, each in its own schema with
    //! its own role, as a hosted team store keeps them. These make roles, a
    //! login, schemas owned by roles and a database of their own, and switch
    //! to those roles, so they need a superuser login, as CI's is. They skip,
    //! with a message, under any other.

    use std::time::Duration;

    use fusion_cortex_core::postgres::TEST_DATABASE;
    use sqlx::postgres::PgConnectOptions;

    use super::*;

    /// The lock the hosted server takes around grants on a schema
    /// organizations share, taken here too: tests beside its tests change
    /// the same schema's privileges.
    const SHARED_GRANTS: i64 = 0x636f_7274_6578_6163;

    /// One organization's schema and the role that owns it.
    struct Organization {
        schema: String,
        role: String,
    }

    impl Organization {
        fn store_on(&self, admin: &Database) -> Database {
            admin.within(&self.schema, &self.role).unwrap()
        }
    }

    /// Runs `run` with `count` organizations made in the database
    /// [`TEST_DATABASE`] names, and drops them after, whether `run` passed or
    /// panicked. Runs nothing where the variable is not set.
    async fn with_organizations<F, Run>(count: usize, run: F)
    where
        F: FnOnce(Database, Vec<Organization>) -> Run,
        Run: std::future::Future<Output = ()> + Send + 'static,
    {
        let Ok(url) = std::env::var(TEST_DATABASE) else {
            eprintln!("skipped: set {TEST_DATABASE} to a Postgres database");
            return;
        };
        let Ok(storage::Location::Postgres(location)) = storage::Location::parse(&url) else {
            panic!("{TEST_DATABASE} is not a postgres:// URL");
        };
        let admin = Database::connect(&location)
            .await
            .expect("the test database");
        let superuser: bool =
            sqlx::query_scalar("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")
                .fetch_one(admin.pool())
                .await
                .expect("the login's own role");
        if !superuser {
            eprintln!("skipped: {TEST_DATABASE} must log in as a superuser to make roles");
            admin.pool().close().await;
            return;
        }
        let mut made = Vec::new();
        for _ in 0..count {
            let schema = format!("org_{}", Id::new().0.simple());
            let role = format!("{schema}_rw");
            sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                "CREATE ROLE {role} NOLOGIN; CREATE SCHEMA {schema} AUTHORIZATION {role}"
            )))
            .execute(admin.pool())
            .await
            .expect("an organization's schema and role");
            made.push(Organization { schema, role });
        }
        let names: Vec<(String, String)> = made
            .iter()
            .map(|made| (made.schema.clone(), made.role.clone()))
            .collect();
        let outcome = tokio::spawn(run(admin.clone(), made)).await;
        for (schema, role) in names {
            sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                "SELECT pg_advisory_xact_lock({SHARED_GRANTS});
                 DROP SCHEMA {schema} CASCADE; DROP OWNED BY {role}; DROP ROLE {role};
                 DROP ROLE IF EXISTS {schema}_login"
            )))
            .execute(admin.pool())
            .await
            .expect("the organization dropped");
        }
        admin.pool().close().await;
        if let Err(error) = outcome {
            std::panic::resume_unwind(error.into_panic());
        }
    }

    fn ids(episodes: &[Episode]) -> Vec<Id> {
        episodes.iter().map(|episode| episode.id).collect()
    }

    #[tokio::test]
    async fn two_organizations_in_one_database_read_only_their_own() {
        with_organizations(2, |admin, organizations| async move {
            let [acme, globex] = &organizations[..] else {
                unreachable!()
            };
            let first = Postgres::opened(acme.store_on(&admin), false)
                .await
                .unwrap();
            let second = Postgres::opened(globex.store_on(&admin), false)
                .await
                .unwrap();
            let theirs = Episode::new("acme ships on Fridays", Id::new());
            let ours = Episode::new("globex ships on Tuesdays", Id::new());
            first.record(&theirs).await.unwrap();
            second.record(&ours).await.unwrap();

            assert_eq!(ids(&first.episodes().await.unwrap()), vec![theirs.id]);
            assert_eq!(ids(&second.episodes().await.unwrap()), vec![ours.id]);

            let crossed = admin.within(&globex.schema, &acme.role).unwrap();
            let refused = Postgres::opened(crossed, false).await.err();
            assert!(
                matches!(&refused, Some(Error::Storage(why)) if why.contains("may not use it")),
                "one organization's role cannot open another's schema: {refused:?}"
            );
            let absent = admin.within("org_absent", &acme.role).unwrap();
            let refused = Postgres::opened(absent, false).await.err();
            assert!(
                matches!(&refused, Some(Error::Storage(why)) if why.contains("does not exist")),
                "a schema that does not exist holds no store: {refused:?}"
            );
        })
        .await;
    }

    /// The connection options of `location`, logged in as `user`.
    fn as_user(location: &storage::Postgres, user: &str, password: &str) -> PgConnectOptions {
        location
            .url
            .parse::<PgConnectOptions>()
            .expect("the test database's URL")
            .username(user)
            .password(password)
    }

    #[tokio::test]
    async fn changes_made_together_all_happen_or_none_do() {
        with_organizations(1, |admin, organizations| async move {
            let store = Postgres::opened(organizations[0].store_on(&admin), false)
                .await
                .unwrap()
                .shared()
                .await
                .unwrap();
            let said = |text: &str| {
                Episode::new(text, Id::new())
                    .within(Scope::Project("helix".to_owned()))
                    .trusted(Trust::Untrusted)
                    .by("source:feed")
            };
            let all = [said("one"), said("two"), said("three")];
            let mut dropped = store.together().await.unwrap();
            dropped.record(&all).await.unwrap();
            drop(dropped);
            assert!(store.episodes().await.unwrap().is_empty(), "nothing stays");

            let mut written = store.together().await.unwrap();
            written.record(&all).await.unwrap();
            assert_eq!(
                written.holds(&[all[1].id, Id::new()]).await.unwrap(),
                [all[1].id]
            );
            written.finish().await.unwrap();
            let kept: Vec<Id> = store
                .episodes()
                .await
                .unwrap()
                .iter()
                .map(|one| one.id)
                .collect();
            assert_eq!(
                kept,
                all.iter().map(|one| one.id).collect::<Vec<_>>(),
                "in order"
            );
            let logged = store.changes(0, 10).await.unwrap();
            assert_eq!(logged.len(), 3, "each is in the change log");

            // A fact two of them support outlives one, and goes with both,
            // whoever confirmed it.
            let fact = Fact::new("Both say it.", vec![all[0].id, all[1].id], 0.8);
            store.assert_fact(&fact, None).await.unwrap();
            store.confirm(fact.id, "account:alice").await.unwrap();
            let mut first = store.together().await.unwrap();
            first.forget_quoted(&[all[0].id]).await.unwrap();
            first.finish().await.unwrap();
            assert!(store.fact(fact.id).await.unwrap().is_some());
            let mut second = store.together().await.unwrap();
            let gone = second.forget_quoted(&[all[1].id]).await.unwrap();
            assert!(gone.contains(&fact.id), "a yes to the text goes with it");
            second.finish().await.unwrap();
            assert!(store.fact(fact.id).await.unwrap().is_none());

            let personal = Episode::new("mine", Id::new()).by("account:alice");
            let mut refused = store.together().await.unwrap();
            assert!(refused.record(&[said("four"), personal]).await.is_err());
        })
        .await;
    }

    #[tokio::test]
    async fn a_login_without_the_switch_reaches_no_organization() {
        with_organizations(1, |admin, organizations| async move {
            let acme = &organizations[0];
            let theirs = Episode::new("acme ships on Fridays", Id::new());
            Postgres::opened(acme.store_on(&admin), false)
                .await
                .unwrap()
                .record(&theirs)
                .await
                .unwrap();

            // The hosted service's login: no rights of its own, an empty
            // search_path, and each organization's role granted to it only to
            // switch to, as Postgres 16 and later grant it.
            let login = format!("{}_login", acme.schema);
            let password = Id::new().0.simple().to_string();
            sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                "CREATE ROLE {login} LOGIN NOINHERIT PASSWORD '{password}';
                 GRANT {role} TO {login} WITH INHERIT FALSE, SET TRUE;
                 ALTER ROLE {login} SET search_path = ''",
                role = acme.role
            )))
            .execute(admin.pool())
            .await
            .unwrap();
            let Ok(storage::Location::Postgres(location)) =
                storage::Location::parse(&std::env::var(TEST_DATABASE).unwrap())
            else {
                unreachable!()
            };
            let pool = sqlx::postgres::PgPoolOptions::new()
                .max_connections(2)
                .connect_with(as_user(&location, &login, &password))
                .await
                .expect("the service's login");
            let service = Database::new(pool, location.pooled);

            let unswitched = Postgres::opened(service.clone(), false).await.err();
            assert!(
                matches!(&unswitched, Some(Error::Storage(why)) if why.contains("no schema")),
                "without the switch there is nowhere to write: {unswitched:?}"
            );
            let mut transaction = service.begin().await.unwrap();
            let read = sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                "SELECT count(*) FROM {}.episodes",
                acme.schema
            )))
            .execute(&mut *transaction)
            .await
            .err()
            .map(|error| error.to_string());
            assert!(
                read.as_deref()
                    .is_some_and(|why| why.contains("permission denied")),
                "and nothing to read, even by the schema's name: {read:?}"
            );
            drop(transaction);

            let switched =
                Postgres::opened(service.within(&acme.schema, &acme.role).unwrap(), false)
                    .await
                    .expect("the switch, by the right WITH SET TRUE gives");
            assert_eq!(ids(&switched.episodes().await.unwrap()), vec![theirs.id]);
            service.pool().close().await;
        })
        .await;
    }

    #[tokio::test]
    async fn a_store_held_to_a_schema_never_creates_pgvector() {
        with_organizations(0, |admin, _| async move {
            let available: bool = sqlx::query_scalar(
                "SELECT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector')",
            )
            .fetch_one(admin.pool())
            .await
            .unwrap();
            if !available {
                eprintln!("skipped: the server has no pgvector to refuse to create");
                return;
            }
            // A database of its own, where the extension is not installed,
            // and a role that could create it, so only the guard stops it.
            let name = format!("cortex_bare_{}", Id::new().0.simple());
            let role = format!("{name}_rw");
            for sql in [
                format!("CREATE DATABASE {name}"),
                format!("CREATE ROLE {role} NOLOGIN SUPERUSER"),
            ] {
                sqlx::raw_sql(sqlx::AssertSqlSafe(sql))
                    .execute(admin.pool())
                    .await
                    .unwrap();
            }
            let Ok(storage::Location::Postgres(location)) =
                storage::Location::parse(&std::env::var(TEST_DATABASE).unwrap())
            else {
                unreachable!()
            };
            let options = location
                .url
                .parse::<PgConnectOptions>()
                .unwrap()
                .database(&name);
            let pool = sqlx::postgres::PgPoolOptions::new()
                .max_connections(2)
                .connect_with(options)
                .await
                .unwrap();
            let bare = Database::new(pool, location.pooled);
            let outcome = tokio::spawn({
                let bare = bare.clone();
                let role = role.clone();
                async move {
                    sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                        "CREATE SCHEMA org_bare AUTHORIZATION {role}"
                    )))
                    .execute(bare.pool())
                    .await
                    .unwrap();
                    let installed = || async {
                        sqlx::query_scalar::<_, bool>(
                            "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector')",
                        )
                        .fetch_one(bare.pool())
                        .await
                        .unwrap()
                    };
                    assert!(!installed().await, "a new database starts without it");
                    let store = Postgres::opened(bare.within("org_bare", &role).unwrap(), true)
                        .await
                        .unwrap();
                    assert_eq!(store.vectors(), &Vectors::Rust, "it scores in Rust instead");
                    assert!(!installed().await, "and the extension was never created");
                }
            })
            .await;
            bare.pool().close().await;
            for sql in [
                format!("DROP DATABASE {name} WITH (FORCE)"),
                format!("DROP ROLE {role}"),
            ] {
                sqlx::raw_sql(sqlx::AssertSqlSafe(sql))
                    .execute(admin.pool())
                    .await
                    .expect("the bare database dropped");
            }
            if let Err(error) = outcome {
                std::panic::resume_unwind(error.into_panic());
            }
        })
        .await;
    }

    #[tokio::test]
    async fn each_organization_writes_under_its_own_lock() {
        with_organizations(2, |admin, organizations| async move {
            let [acme, globex] = &organizations[..] else {
                unreachable!()
            };
            let first = Postgres::opened(acme.store_on(&admin), false)
                .await
                .unwrap();
            let second = Postgres::opened(globex.store_on(&admin), false)
                .await
                .unwrap();

            // Whether a write in the organization `database` is held to could
            // take its lock now, asked without waiting for it.
            let free = |database: Database| async move {
                let mut transaction = database.begin().await.unwrap();
                let free: bool = database
                    .scalar(
                        "SELECT pg_try_advisory_xact_lock(($1::bigint << 32) | oid::bigint)
                         FROM pg_namespace WHERE nspname = current_schema()",
                    )
                    .bind(WRITE_LOCK)
                    .fetch_one(&mut *transaction)
                    .await
                    .unwrap();
                transaction.rollback().await.unwrap();
                free
            };

            // Opened first, since opening takes the write lock itself.
            let third = Postgres::opened(acme.store_on(&admin), false)
                .await
                .unwrap();
            let held = first.write().await.unwrap();
            assert!(!free(acme.store_on(&admin)).await, "its own lock is held");
            assert!(free(globex.store_on(&admin)).await, "another's is not");
            let elsewhere = Episode::new("written beside a held lock", Id::new());
            tokio::time::timeout(Duration::from_secs(10), second.record(&elsewhere))
                .await
                .expect("another organization does not wait")
                .unwrap();
            // A record in the same organization waits on the held lock: its
            // backend shows an advisory lock it has not been granted.
            let waiting = Episode::new("written after the lock", Id::new());
            let writer = {
                let waiting = waiting.clone();
                tokio::spawn(async move { third.record(&waiting).await })
            };
            let mut blocked = false;
            for _ in 0..100 {
                let mut transaction = admin.pool().begin().await.unwrap();
                blocked = sqlx::query_scalar(
                    "SELECT EXISTS (
                         SELECT 1 FROM pg_locks
                         WHERE locktype = 'advisory' AND NOT granted
                           AND ((classid::bigint << 32) | objid::bigint) = (
                               SELECT ($1::bigint << 32) | oid::bigint
                               FROM pg_namespace WHERE nspname = $2
                           )
                     )",
                )
                .bind(WRITE_LOCK)
                .bind(&acme.schema)
                .fetch_one(&mut *transaction)
                .await
                .unwrap();
                transaction.rollback().await.unwrap();
                if blocked {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            assert!(blocked, "a record waits for its own organization's lock");
            assert!(!writer.is_finished());
            held.rollback().await.unwrap();
            writer.await.unwrap().unwrap();
            assert!(
                free(acme.store_on(&admin)).await,
                "and it ends with the transaction"
            );
            assert_eq!(ids(&first.episodes().await.unwrap()), vec![waiting.id]);
        })
        .await;
    }

    #[tokio::test]
    async fn a_store_held_to_a_schema_uses_pgvector_where_it_is() {
        with_organizations(1, |admin, organizations| async move {
            let acme = &organizations[0];
            let mut transaction = admin.pool().begin().await.unwrap();
            let available: bool = sqlx::query_scalar(
                "SELECT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector')",
            )
            .fetch_one(&mut *transaction)
            .await
            .unwrap();
            transaction.commit().await.unwrap();
            if !available {
                eprintln!("skipped: the server has no pgvector");
                return;
            }
            // Installed where the database keeps it, outside any
            // organization, as the conformance suites install it. Two suites
            // may race to create it, and the one that loses finds it made.
            let _ = sqlx::raw_sql("CREATE EXTENSION IF NOT EXISTS vector")
                .execute(admin.pool())
                .await;
            let mut connection = admin.pool().acquire().await.unwrap();
            let (home, _) = extension(&admin, &mut connection)
                .await
                .unwrap()
                .expect("pgvector installed");
            drop(connection);
            sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                "SELECT pg_advisory_xact_lock({SHARED_GRANTS}); GRANT USAGE ON SCHEMA {} TO {}",
                identifier(&home),
                acme.role
            )))
            .execute(admin.pool())
            .await
            .unwrap();

            let store = Postgres::opened(acme.store_on(&admin), true).await.unwrap();
            assert_eq!(store.vectors(), &Vectors::Pgvector(home.clone()));
            let mut connection = admin.pool().acquire().await.unwrap();
            let (still, _) = extension(&admin, &mut connection).await.unwrap().unwrap();
            assert_eq!(still, home, "the extension stays where it was");
        })
        .await;
    }

    #[tokio::test]
    async fn a_writer_waits_a_bounded_time_and_queues_before_it_takes_a_connection() {
        with_organizations(1, |admin, organizations| async move {
            let acme = &organizations[0];
            let short = Duration::from_millis(200);
            let first = Postgres::opened(acme.store_on(&admin), false)
                .await
                .unwrap();
            let other = Postgres::opened(acme.store_on(&admin).waiting(short), false)
                .await
                .unwrap();

            // Behind another store's held lock, the database stops the wait.
            let held = first.write().await.unwrap();
            let blocked = tokio::time::timeout(
                Duration::from_secs(10),
                other.record(&Episode::new("behind a held lock", Id::new())),
            )
            .await
            .expect("the wait is bounded")
            .err();
            assert!(
                matches!(&blocked, Some(Error::Busy(why)) if why.contains("lock timeout")),
                "the lock wait ends at lock_timeout: {blocked:?}"
            );
            held.rollback().await.unwrap();

            // Behind its own busy writers, a store turns the next one away
            // before it takes a connection.
            let single = Postgres::opened(acme.store_on(&admin).waiting(short), false)
                .await
                .unwrap()
                .writers(1);
            let busy = single.write().await.unwrap();
            let turned = single
                .record(&Episode::new("one writer too many", Id::new()))
                .await
                .err();
            assert!(
                matches!(&turned, Some(Error::Busy(why)) if why.contains("writers are all busy")),
                "the queue is bounded too: {turned:?}"
            );
            busy.rollback().await.unwrap();
            let after = Episode::new("written once the turn is free", Id::new());
            single.record(&after).await.unwrap();
            assert_eq!(ids(&single.episodes().await.unwrap()), vec![after.id]);
        })
        .await;
    }

    /// An episode by `author` in project `project`, at workspace trust.
    fn by(author: &str, project: &str, content: &str) -> Episode {
        Episode::new(content, Id::new())
            .within(Scope::Project(project.to_owned()))
            .trusted(Trust::Workspace)
            .by(author)
    }

    async fn shared(admin: &Database, organization: &Organization) -> Postgres {
        Postgres::opened(organization.store_on(admin), false)
            .await
            .unwrap()
            .shared()
            .await
            .unwrap()
    }

    fn refused(outcome: &Result<()>, because: &str) {
        assert!(
            matches!(
                outcome,
                Err(Error::Storage(why) | Error::Conflict(why)) if why.contains(because)
            ),
            "{because}: {outcome:?}"
        );
    }

    #[tokio::test]
    async fn a_shared_store_keeps_nothing_personal_and_no_fact_without_sources() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let personal = Episode::new("my own note", Id::new()).by("alice");
            refused(&store.record(&personal).await, "no personal episode");

            let web = by("alice", "web", "the web app deploys on Fridays");
            let api = by("alice", "api", "the API deploys on Fridays");
            store.record(&web).await.unwrap();
            store.record(&api).await.unwrap();
            let spanning = Fact::new("everything deploys on Fridays", vec![web.id, api.id], 0.8);
            refused(
                &store.assert_fact(&spanning, None).await,
                "no personal fact",
            );
            let unsourced = Fact::new("nobody said this", vec![], 0.8).trusted(Trust::Person);
            refused(&store.assert_fact(&unsourced, None).await, "does not hold");

            let fact = Fact::new("the web app deploys on Fridays", vec![web.id], 0.8);
            store.assert_fact(&fact, None).await.unwrap();
            refused(
                &store.add_source(fact.id, api.id, None).await.map(drop),
                "no personal fact",
            );
            let unheld = Fact::new("the web app deploys", vec![web.id, Id::new()], 0.8);
            refused(&store.assert_fact(&unheld, None).await, "does not hold");
        })
        .await;
    }

    #[tokio::test]
    async fn only_a_facts_owner_supersedes_it_and_a_contest_ends_when_resolved() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let first = by("alice", "web", "deploys are on Fridays");
            store.record(&first).await.unwrap();
            let original = Fact::new("deploys are on Fridays", vec![first.id], 0.8);
            store.assert_fact(&original, None).await.unwrap();

            let theirs = by("bob", "web", "deploys are on Thursdays");
            store.record(&theirs).await.unwrap();
            let challenge = Fact::new("deploys are on Thursdays", vec![theirs.id], 0.8);
            store
                .assert_fact(&challenge, Some(original.id))
                .await
                .unwrap();
            let held = store.fact(original.id).await.unwrap().unwrap();
            assert_eq!(
                held.superseded_by, None,
                "another person cannot supersede it"
            );
            let contesting = store.fact(challenge.id).await.unwrap().unwrap();
            assert_eq!(contesting.contests, Some(original.id), "they contest it");
            assert!(!store.supersede(original.id, challenge.id).await.unwrap());

            let again = by("alice", "web", "deploys are on Mondays now");
            store.record(&again).await.unwrap();
            let correction = Fact::new("deploys are on Mondays", vec![again.id], 0.8);
            store
                .assert_fact(&correction, Some(original.id))
                .await
                .unwrap();
            let replaced = store.fact(original.id).await.unwrap().unwrap();
            assert_eq!(replaced.superseded_by, Some(correction.id), "its owner can");

            assert!(store.resolve(correction.id, challenge.id).await.unwrap());
            let ended = store.fact(challenge.id).await.unwrap().unwrap();
            assert_eq!(ended.superseded_by, Some(correction.id));
            assert!(!store.resolve(correction.id, challenge.id).await.unwrap());
        })
        .await;
    }

    /// Asserts a fact of the project `web` by `author`, superseding `old`
    /// where they may and contesting it where they may not. Returns the
    /// episode it rests on, and the fact.
    async fn states(store: &Postgres, author: &str, text: &str, old: Option<Id>) -> (Id, Id) {
        let said = by(author, "web", text);
        store.record(&said).await.unwrap();
        let fact = Fact::new(text, vec![said.id], 0.8);
        store.assert_fact(&fact, old).await.unwrap();
        (said.id, fact.id)
    }

    /// The fact `id` is superseded by.
    async fn replaced_by(store: &Postgres, id: Id) -> Option<Id> {
        store.fact(id).await.unwrap().unwrap().superseded_by
    }

    #[tokio::test]
    async fn a_contest_settled_between_two_people_stays_settled_once_both_accounts_are_deleted() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let (_, first) = states(&store, "alice", "deploys are on Fridays", None).await;
            let (said, second) =
                states(&store, "bob", "deploys are on Thursdays", Some(first)).await;
            assert!(store.resolve(second, first).await.unwrap());

            let (_, third) = states(&store, "alice", "the build is nightly", None).await;
            let (heard, fourth) = states(&store, "bob", "the build is hourly", Some(third)).await;
            store.confirm(fourth, "carol").await.unwrap();
            assert_eq!(replaced_by(&store, third).await, Some(fourth));

            // One person's own correction, which nobody decided.
            let (_, before) = states(&store, "bob", "the review takes a day", None).await;
            let (again, after) =
                states(&store, "bob", "the review takes a week", Some(before)).await;
            assert_eq!(replaced_by(&store, before).await, Some(after));

            for account in ["alice", "bob"] {
                store
                    .relabel(account, crate::DELETED_ACCOUNT)
                    .await
                    .unwrap();
            }
            for episode in [said, heard, again] {
                store.set_trust(episode, Trust::Untrusted).await.unwrap();
            }
            assert_eq!(
                replaced_by(&store, first).await,
                Some(second),
                "a resolved contest stays resolved"
            );
            assert_eq!(store.fact(second).await.unwrap().unwrap().contests, None);
            assert_eq!(
                replaced_by(&store, before).await,
                None,
                "a deleted person's own earlier fact still comes back"
            );
            assert_eq!(
                store.fact(after).await.unwrap().unwrap().contests,
                Some(before)
            );
            // Carol's yes still vouches for the fourth, so its trust is taken
            // too before its line is read again.
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "UPDATE {}.facts SET trust = 'untrusted' WHERE id = $1",
                organizations[0].schema
            )))
            .bind(fourth.0)
            .execute(admin.pool())
            .await
            .unwrap();
            let mut transaction = store.write().await.unwrap();
            let (revived, _) = store
                .unsupersede(&mut transaction, &[fourth.0])
                .await
                .unwrap();
            transaction.commit().await.unwrap();
            assert_eq!(revived, Vec::<uuid::Uuid>::new(), "nor is a confirmed one");
        })
        .await;
    }

    #[tokio::test]
    async fn a_settled_contest_passes_over_a_deleted_fact_and_ends_with_the_one_that_stood() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let (_, first) = states(&store, "alice", "deploys are on Fridays", None).await;
            let (_, second) = states(&store, "alice", "deploys are on Mondays", Some(first)).await;
            let (said, third) =
                states(&store, "bob", "deploys are on Thursdays", Some(second)).await;
            assert!(store.resolve(third, second).await.unwrap());
            for account in ["alice", "bob"] {
                store
                    .relabel(account, crate::DELETED_ACCOUNT)
                    .await
                    .unwrap();
            }

            // The fact between goes, and the decision now holds the first.
            assert!(store.delete_fact(second).await.unwrap());
            assert_eq!(replaced_by(&store, first).await, Some(third));
            store.set_trust(said, Trust::Untrusted).await.unwrap();
            assert_eq!(replaced_by(&store, first).await, Some(third));

            // The one that stood goes, and so does the decision.
            assert!(store.delete_fact(third).await.unwrap());
            assert_eq!(replaced_by(&store, first).await, None, "current again");
            let settled: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "SELECT settled FROM {}.facts WHERE id = $1",
                organizations[0].schema
            )))
            .bind(first.0)
            .fetch_one(admin.pool())
            .await
            .unwrap();
            assert!(!settled, "a later correction of it is nobody's decision");
        })
        .await;
    }

    #[tokio::test]
    async fn a_contest_settled_between_two_facts_of_one_owner_stays_settled_as_trust_falls() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            // Alice said one, a page she read said the other, and Bob
            // confirmed the page's. Then his yes is taken back.
            let trusted =
                written(&store, "alice", "deploys are on Fridays", Trust::Workspace).await;
            let rumor = written(&store, "alice", "deploys are on Sundays", Trust::Untrusted).await;
            assert!(store.contest(rumor, trusted).await.unwrap());
            let yes = store.confirm(rumor, "bob").await.unwrap();
            assert_eq!(replaced_by(&store, trusted).await, Some(rumor));
            store.forget_episode(yes).await.unwrap();
            let held = store.fact(rumor).await.unwrap().unwrap();
            assert_eq!((held.trust, held.contests), (Trust::Untrusted, None));
            assert_eq!(
                replaced_by(&store, trusted).await,
                Some(rumor),
                "Bob decided, and only a person undoes it"
            );

            // Two people quoted through one source, whose facts it owns.
            let source = "source:fusion-work";
            let first = written(&store, source, "the build is nightly", Trust::Workspace).await;
            let said = Episode::new("the build is hourly", Id::new())
                .within(Scope::Project("web".to_owned()))
                .trusted(Trust::Workspace)
                .by(source);
            store.record(&said).await.unwrap();
            let second = Fact::new("the build is hourly", vec![said.id], 0.8);
            store.assert_fact(&second, None).await.unwrap();
            assert!(store.contest(second.id, first).await.unwrap());
            assert!(store.resolve(second.id, first).await.unwrap());
            store.set_trust(said.id, Trust::Untrusted).await.unwrap();
            assert_eq!(replaced_by(&store, first).await, Some(second.id));
            assert_eq!(
                store.fact(second.id).await.unwrap().unwrap().trust,
                Trust::Untrusted
            );
        })
        .await;
    }

    #[tokio::test]
    async fn an_earlier_server_that_ran_on_the_store_leaves_no_wrong_mark() {
        with_organizations(1, |admin, organizations| async move {
            let schema = &organizations[0].schema;
            let store = shared(&admin, &organizations[0]).await;
            // It settled a contest, and could not mark it.
            let (_, first) = states(&store, "alice", "deploys are on Fridays", None).await;
            let (said, second) =
                states(&store, "bob", "deploys are on Thursdays", Some(first)).await;
            assert!(store.resolve(second, first).await.unwrap());
            // It made a fact current again, and left the mark.
            let (_, before) = states(&store, "bob", "the review takes a day", None).await;
            sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                "UPDATE {schema}.facts SET settled = superseded_by IS NULL;"
            )))
            .execute(admin.pool())
            .await
            .unwrap();

            let (again, after) =
                states(&store, "bob", "the review takes a week", Some(before)).await;
            assert_eq!(replaced_by(&store, before).await, Some(after));
            for account in ["alice", "bob"] {
                store
                    .relabel(account, crate::DELETED_ACCOUNT)
                    .await
                    .unwrap();
            }
            for episode in [said, again] {
                store.set_trust(episode, Trust::Untrusted).await.unwrap();
            }
            assert_eq!(
                replaced_by(&store, first).await,
                Some(second),
                "it was settled"
            );
            assert_eq!(replaced_by(&store, before).await, None, "nobody settled it");
        })
        .await;
    }

    #[tokio::test]
    async fn a_store_from_before_reads_what_was_settled_from_its_owners() {
        with_organizations(1, |admin, organizations| async move {
            let organization = &organizations[0];
            let store = shared(&admin, organization).await;
            let (_, first) = states(&store, "alice", "deploys are on Fridays", None).await;
            let (said, second) =
                states(&store, "bob", "deploys are on Thursdays", Some(first)).await;
            assert!(store.resolve(second, first).await.unwrap());
            let (_, before) = states(&store, "bob", "the review takes a day", None).await;
            let (again, after) =
                states(&store, "bob", "the review takes a week", Some(before)).await;
            assert_eq!(replaced_by(&store, before).await, Some(after));
            sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                "ALTER TABLE {0}.facts DROP COLUMN settled;
                 UPDATE {0}.cortex_migrations SET version = 2 WHERE component = 'engram-shared';",
                organization.schema
            )))
            .execute(admin.pool())
            .await
            .unwrap();

            let store = shared(&admin, organization).await;
            for account in ["alice", "bob"] {
                store
                    .relabel(account, crate::DELETED_ACCOUNT)
                    .await
                    .unwrap();
            }
            for episode in [said, again] {
                store.set_trust(episode, Trust::Untrusted).await.unwrap();
            }
            assert_eq!(replaced_by(&store, first).await, Some(second));
            assert_eq!(replaced_by(&store, before).await, None);
        })
        .await;
    }

    #[tokio::test]
    async fn a_sources_fact_confirmed_keeps_its_contest_and_stays_below_people() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let said = by("alice", "web", "deploys are on Fridays");
            store.record(&said).await.unwrap();
            let stated = Fact::new("deploys are on Fridays", vec![said.id], 0.8);
            store.assert_fact(&stated, None).await.unwrap();

            let quoted = Episode::new("a merged PR says deploys are on Sundays", Id::new())
                .within(Scope::Project("web".to_owned()))
                .trusted(Trust::Untrusted)
                .by("source:fusion-work");
            store.record(&quoted).await.unwrap();
            let mut rumor = Fact::new("deploys are on Sundays", vec![quoted.id], 0.5);
            rumor.contests = Some(stated.id);
            store.assert_fact(&rumor, None).await.unwrap();
            assert_eq!(
                store.owner(rumor.id).await.unwrap().as_deref(),
                Some("source:fusion-work")
            );
            assert_eq!(store.owner(Id::new()).await.unwrap(), None);

            store.confirm(rumor.id, "bob").await.unwrap();
            let confirmed = store.fact(rumor.id).await.unwrap().unwrap();
            assert_eq!(
                confirmed.trust,
                Trust::Workspace,
                "a person's yes lifts a source's fact to workspace, never to person"
            );
            assert_eq!(
                confirmed.contests,
                Some(stated.id),
                "it still only contests"
            );
            let standing = store.fact(stated.id).await.unwrap().unwrap();
            assert_eq!(
                standing.superseded_by, None,
                "confirming a source's fact does not replace what a person stated"
            );

            assert!(
                store.resolve(rumor.id, stated.id).await.unwrap(),
                "a resolve settles it"
            );
            let settled = store.fact(stated.id).await.unwrap().unwrap();
            assert_eq!(settled.superseded_by, Some(rumor.id));
        })
        .await;
    }

    #[tokio::test]
    async fn a_read_up_to_now_holds_the_newest_change_where_this_clock_is_behind() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            store
                .record(&by("alice", "web", "deploys are on Fridays"))
                .await
                .unwrap();
            let behind = crate::now() - chrono::TimeDelta::minutes(5);
            let since = behind - chrono::TimeDelta::days(1);
            let missed = store.changes_between(since, behind, None, &[], 10).await;
            assert_eq!(missed.unwrap().len(), 0, "by this clock it is yet to come");
            let until = store.latest(behind).await.unwrap();
            let read = store.changes_between(since, until, None, &[], 10).await;
            assert_eq!(read.unwrap().len(), 1);
            let ahead = crate::now() + chrono::TimeDelta::minutes(5);
            assert_eq!(store.latest(ahead).await.unwrap(), ahead, "the later one");
        })
        .await;
    }

    #[tokio::test]
    async fn the_change_log_follows_commits_places_each_item_and_forgets_text() {
        with_organizations(2, |admin, organizations| async move {
            let plain = Postgres::opened(organizations[1].store_on(&admin), false)
                .await
                .unwrap();
            refused(&plain.changes(0, 10).await.map(drop), "only a shared store");
            let store = shared(&admin, &organizations[0]).await;
            let said = by("alice", "web", "deploys are on Fridays");
            store.record(&said).await.unwrap();
            let heard = Episode::new("a page said deploys are on Sundays", Id::new())
                .within(Scope::Organization)
                .trusted(Trust::Untrusted)
                .by("bob");
            store.record(&heard).await.unwrap();
            let fact = Fact::new("deploys are on Fridays", vec![said.id], 0.8);
            store.assert_fact(&fact, None).await.unwrap();
            let rumor = Fact::new("deploys are on Sundays", vec![heard.id], 0.5);
            store.assert_fact(&rumor, None).await.unwrap();

            let log = store.changes(0, 100).await.unwrap();
            let kinds: Vec<&str> = log.iter().map(|change| change.kind.as_str()).collect();
            assert_eq!(
                kinds,
                [
                    "episode.recorded",
                    "episode.recorded",
                    "fact.asserted",
                    "fact.asserted"
                ]
            );
            assert!(log.windows(2).all(|pair| pair[0].seq < pair[1].seq));
            assert_eq!(log[0].episode, Some(said.id));
            assert_eq!(log[0].scope, Some(Scope::Project("web".to_owned())));
            assert_eq!(log[0].trust, Some(Trust::Workspace));
            assert_eq!(log[0].state, "recorded");
            assert_eq!(log[2].fact, Some(fact.id));
            assert_eq!(log[2].author.as_deref(), Some("alice"));
            assert_eq!(log[2].state, "current");
            assert_eq!(
                log[3].state, "held",
                "an untrusted shared fact waits for a yes"
            );
            assert_eq!(
                store.changes(log[1].seq, 1).await.unwrap(),
                vec![log[2].clone()]
            );

            store.forget_episode(said.id).await.unwrap();
            let after = store.changes(0, 100).await.unwrap();
            for change in &after {
                if change.fact == Some(fact.id) || change.episode == Some(said.id) {
                    assert_eq!(change.summary, None, "forgotten text leaves the log");
                }
            }
            let tail: Vec<(&str, &str)> = after[4..]
                .iter()
                .map(|change| (change.kind.as_str(), change.state.as_str()))
                .collect();
            assert_eq!(
                tail,
                [
                    ("fact.forgotten", "forgotten"),
                    ("episode.forgotten", "forgotten")
                ]
            );
            assert!(after[0..4].iter().any(|change| change.summary.is_some()));
        })
        .await;
    }

    /// Makes every lease `worker` holds in `organization` lapse now.
    async fn lapse(admin: &Database, organization: &Organization, worker: Option<&str>) {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE {}.episodes SET claimed_until = clock_timestamp() - interval '1 second'
             WHERE claimed_by IS NOT DISTINCT FROM $1 AND claimed_until IS NOT NULL",
            organization.schema
        )))
        .bind(worker)
        .execute(admin.pool())
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn people_are_claimed_before_a_sources_older_backfill() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let backfill: Vec<Episode> = (0..3)
                .map(|n| {
                    Episode::new(format!("an old PR, number {n}"), Id::new())
                        .within(Scope::Project("web".to_owned()))
                        .trusted(Trust::Untrusted)
                        .by("source:fusion-work")
                })
                .collect();
            for episode in &backfill {
                store.record(episode).await.unwrap();
            }
            let shared = by("alice", "web", "deploys are on Fridays");
            store.record(&shared).await.unwrap();
            let long = Duration::from_secs(600);

            let first = store.claim("w1", 10, long).await.unwrap();
            assert_eq!(
                ids(&first.episodes),
                vec![shared.id],
                "a person's share goes first"
            );
            let next = store.claim("w2", 10, long).await.unwrap();
            assert_eq!(next.episodes.len(), 3, "then the backfill");
        })
        .await;
    }

    #[tokio::test]
    async fn a_worker_claims_one_authors_episodes_and_writes_only_under_its_own_live_lease() {
        with_organizations(1, |admin, organizations| async move {
            let organization = &organizations[0];
            let store = shared(&admin, organization).await;
            let alice = [by("alice", "web", "one"), by("alice", "web", "two")];
            let bob = by("bob", "web", "three");
            store.record(&alice[0]).await.unwrap();
            store.record(&bob).await.unwrap();
            store.record(&alice[1]).await.unwrap();
            let ids = |claim: &Claim| ids(&claim.episodes);
            let long = Duration::from_secs(600);
            refused(
                &store.unconsolidated().await.map(drop),
                "through claim and fenced",
            );

            let first = store.claim("w1", 10, long).await.unwrap();
            assert_eq!(ids(&first), vec![alice[0].id, alice[1].id], "one author's");
            assert!(store.reserve("w1", &ids(&first), "r-1").await.unwrap());
            let second = store.claim("w2", 10, long).await.unwrap();
            assert_eq!(
                ids(&second),
                vec![bob.id],
                "a live lease is not claimed again"
            );
            let nothing = store.claim("w3", 10, long).await.unwrap();
            assert_eq!(ids(&nothing), Vec::<Id>::new(), "nothing is left to claim");

            lapse(&admin, organization, Some("w1")).await;
            let lapsed = store.claim("w4", 10, long).await.unwrap();
            assert_eq!(
                ids(&lapsed),
                ids(&first),
                "a lapsed lease frees its episodes"
            );
            assert_eq!(
                lapsed.reservation.as_deref(),
                Some("r-1"),
                "and its reservation, now w4's"
            );
            assert!(
                !store.close("w1", "r-1", true).await.unwrap(),
                "the lapsed worker can no longer settle it"
            );

            // The worker whose lease lapsed writes nothing; the new one does.
            let fact = Fact::new("one and two", ids(&lapsed), 0.8);
            let late = store.clone().fenced("w1");
            assert_eq!(late.unconsolidated().await.unwrap(), Vec::new());
            refused(&late.assert_fact(&fact, None).await, "lapsed");
            refused(&late.mark_consolidated(&ids(&lapsed)).await, "lapsed");
            assert!(!store.reserve("w1", &ids(&first), "r-2").await.unwrap());
            let current = store.clone().fenced("w4");
            assert_eq!(
                ids(&Claim {
                    episodes: current.unconsolidated().await.unwrap(),
                    reservation: None,
                }),
                ids(&lapsed)
            );
            current.assert_fact(&fact, None).await.unwrap();
            current.mark_consolidated(&ids(&lapsed)).await.unwrap();
            assert!(
                store.close("w4", "r-1", true).await.unwrap(),
                "w4 settles it"
            );
            assert!(!store.close("w4", "r-1", true).await.unwrap(), "once");

            // Releasing hands back the reservation, and holds the episode
            // back a while, so one that keeps failing does not lead the queue.
            assert!(store.reserve("w2", &ids(&second), "r-2").await.unwrap());
            store
                .release("w2", &ids(&second), Duration::from_secs(600))
                .await
                .unwrap();
            let waiting = store.claim("w5", 10, long).await.unwrap();
            assert_eq!(ids(&waiting), Vec::<Id>::new(), "a released episode waits");
            lapse(&admin, organization, None).await;
            let again = store.claim("w6", 10, long).await.unwrap();
            assert_eq!(ids(&again), vec![bob.id], "consolidated episodes are done");
            assert_eq!(again.reservation, None, "released, it holds no reservation");
        })
        .await;
    }

    #[tokio::test]
    async fn an_owner_keeps_a_fact_when_others_restate_it_or_their_own_source_goes() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let said = by("alice", "web", "deploys are on Fridays");
            store.record(&said).await.unwrap();
            let original = Fact::new("deploys are on Fridays", vec![said.id], 0.8);
            store.assert_fact(&original, None).await.unwrap();

            // Bob restates it, as consolidation records a restatement.
            let restated = by("bob", "web", "we deploy on Fridays");
            store.record(&restated).await.unwrap();
            assert!(store
                .add_source(original.id, restated.id, None)
                .await
                .unwrap());

            // Alice still corrects her own fact.
            let again = by("alice", "web", "deploys are on Mondays now");
            store.record(&again).await.unwrap();
            let correction = Fact::new("deploys are on Mondays", vec![again.id], 0.8);
            store
                .assert_fact(&correction, Some(original.id))
                .await
                .unwrap();
            let replaced = store.fact(original.id).await.unwrap().unwrap();
            assert_eq!(
                replaced.superseded_by,
                Some(correction.id),
                "her own correction"
            );

            // Alice forgets her correction's episode: the correction goes, and
            // the original comes back, still hers, so Bob cannot replace it.
            store.forget_episode(again.id).await.unwrap();
            let back = store.fact(original.id).await.unwrap().unwrap();
            assert_eq!(back.superseded_by, None);
            let theirs = by("bob", "web", "deploys are on Thursdays");
            store.record(&theirs).await.unwrap();
            let challenge = Fact::new("deploys are on Thursdays", vec![theirs.id], 0.8);
            store
                .assert_fact(&challenge, Some(original.id))
                .await
                .unwrap();
            assert_eq!(
                store
                    .fact(original.id)
                    .await
                    .unwrap()
                    .unwrap()
                    .superseded_by,
                None,
                "ownership never passes to whoever restated it"
            );
            store.forget_episode(said.id).await.unwrap();
            assert!(!store.supersede(original.id, challenge.id).await.unwrap());

            // The log saw the original come back.
            let log = store.changes(0, 100).await.unwrap();
            assert!(
                log.iter().any(|change| change.kind == "fact.reinstated"
                    && change.fact == Some(original.id)
                    && change.state == "current"),
                "a fact made current again by a forget is in the log"
            );
        })
        .await;
    }

    #[tokio::test]
    async fn a_contest_found_later_is_recorded_once_never_back_and_never_across_scopes() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let said = by("alice", "web", "the addendum is signed");
            store.record(&said).await.unwrap();
            let signed = Fact::new("the addendum is signed", vec![said.id], 0.8);
            store.assert_fact(&signed, None).await.unwrap();
            let again = by("alice", "web", "the addendum is not signed yet");
            store.record(&again).await.unwrap();
            let unsigned = Fact::new("the addendum is not signed yet", vec![again.id], 0.8);
            store.assert_fact(&unsigned, None).await.unwrap();
            let elsewhere = by("carol", "api", "the addendum is signed");
            store.record(&elsewhere).await.unwrap();
            let other = Fact::new("the addendum is signed", vec![elsewhere.id], 0.8);
            store.assert_fact(&other, None).await.unwrap();

            assert!(
                !store.contest(unsigned.id, other.id).await.unwrap(),
                "another scope"
            );
            assert!(store.contest(unsigned.id, signed.id).await.unwrap());
            assert!(
                !store.contest(signed.id, unsigned.id).await.unwrap(),
                "never back"
            );
            assert!(
                !store.contest(unsigned.id, signed.id).await.unwrap(),
                "once"
            );
            let later = store.fact(unsigned.id).await.unwrap().unwrap();
            assert_eq!(later.contests, Some(signed.id));
            assert_eq!(later.superseded_by, None, "a contest replaces neither");
            let earlier = store.fact(signed.id).await.unwrap().unwrap();
            assert_eq!((earlier.contests, earlier.superseded_by), (None, None));
            let log = store.changes(0, 100).await.unwrap();
            assert_eq!(log.last().unwrap().kind, "fact.contested");
        })
        .await;
    }

    /// Three facts of one scope by one author, written in order: x, y, z.
    async fn three(store: &Postgres) -> (Id, Id, Id) {
        let mut ids = Vec::new();
        for text in [
            "the addendum is signed",
            "the addendum is pending",
            "the addendum is void",
        ] {
            let said = by("alice", "web", text);
            store.record(&said).await.unwrap();
            let fact = Fact::new(text, vec![said.id], 0.8);
            store.assert_fact(&fact, None).await.unwrap();
            ids.push(fact.id);
        }
        (ids[0], ids[1], ids[2])
    }

    #[tokio::test]
    async fn by_words_reads_current_facts_in_the_scopes_named_and_no_operator() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let (signed, pending, void) = three(&store).await;
            let elsewhere = by("carol", "api", "the addendum is signed in the api project");
            store.record(&elsewhere).await.unwrap();
            let other = Fact::new(
                "the addendum is signed in the api project",
                vec![elsewhere.id],
                0.8,
            );
            store.assert_fact(&other, None).await.unwrap();
            let web = [Scope::Project("web".to_owned())];
            let words = |list: &[&str]| {
                list.iter()
                    .map(|word| (*word).to_owned())
                    .collect::<Vec<_>>()
            };

            let found: Vec<Id> = store
                .by_words(&words(&["SIGNED", "void"]), &web, 10)
                .await
                .unwrap()
                .iter()
                .map(|fact| fact.id)
                .collect();
            assert_eq!(found.len(), 2, "both words, any case, one scope");
            assert!(found.contains(&signed) && found.contains(&void));
            assert!(!found.contains(&pending) && !found.contains(&other.id));
            assert_eq!(
                store
                    .by_words(&words(&["addendum"]), &web, 1)
                    .await
                    .unwrap()
                    .len(),
                1,
                "at most"
            );
            assert!(
                store
                    .by_words(&words(&["sign"]), &web, 10)
                    .await
                    .unwrap()
                    .is_empty(),
                "a word is matched whole"
            );
            let stemmed: Vec<Id> = store
                .by_stems(&words(&["sign"]), &web, 10)
                .await
                .unwrap()
                .iter()
                .map(|fact| fact.id)
                .collect();
            assert_eq!(stemmed, vec![signed], "a stem finds the words it starts");
            assert!(
                store
                    .by_words(&words(&["signed') | ('void", "!signed", "a&b"]), &web, 10)
                    .await
                    .unwrap()
                    .is_empty(),
                "a word that is not letters and digits is left out"
            );

            let newer = by("alice", "web", "the addendum is void, not signed");
            store.record(&newer).await.unwrap();
            let replacing = Fact::new("the addendum is void, not signed", vec![newer.id], 0.8);
            store.assert_fact(&replacing, Some(void)).await.unwrap();
            let current: Vec<Id> = store
                .by_words(&words(&["void"]), &web, 10)
                .await
                .unwrap()
                .iter()
                .map(|fact| fact.id)
                .collect();
            assert_eq!(
                current,
                vec![replacing.id],
                "a replaced fact is not current"
            );
        })
        .await;
    }

    #[tokio::test]
    async fn an_old_fact_is_found_by_its_rare_word_past_the_most_a_common_word_gives() {
        with_organizations(1, |admin, organizations| async move {
            let store = Postgres::opened(organizations[0].store_on(&admin), false)
                .await
                .unwrap();
            let said = by("alice", "web", "the release waits for kestrel");
            store.record(&said).await.unwrap();
            let old = Fact::new("the release waits for kestrel", vec![said.id], 0.8);
            store.assert_fact(&old, None).await.unwrap();
            // More facts than the search ranks, all newer, that hold the
            // common word, and one word that reaches the limit too.
            let mut transaction = store.database.begin().await.unwrap();
            sqlx::query(
                "INSERT INTO facts (id, content, confidence, updated_at, scope, scope_name, trust)
                 SELECT gen_random_uuid(), 'release ' || n || ' went out' ||
                     CASE WHEN n <= $1 THEN ' to Dublin' ELSE '' END,
                     0.8, now(), 'project', 'web', 'person'
                 FROM generate_series(1, $1 + 500) AS n ORDER BY n",
            )
            .bind(MATCHED)
            .execute(&mut *transaction)
            .await
            .unwrap();
            transaction.commit().await.unwrap();
            let web = [Scope::Project("web".to_owned())];
            let stems = |list: &[&str]| {
                list.iter()
                    .map(|word| (*word).to_owned())
                    .collect::<Vec<_>>()
            };

            let found = store
                .by_stems(&stems(&["releas", "dublin", "kestrel"]), &web, 1_500)
                .await
                .unwrap();
            assert!(
                found.iter().any(|fact| fact.id == old.id),
                "the rare word's fact, though the common words fill the search"
            );
            assert_eq!(found.len(), 1_000, "no more than the search ranks");
            assert_eq!(
                found
                    .iter()
                    .filter(|fact| fact.content.contains("Dublin"))
                    .count(),
                999,
                "then the word whose facts reach further back"
            );
        })
        .await;
    }

    #[tokio::test]
    async fn contests_of_names_both_sides_of_each_open_contest() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let (y, z, x) = three(&store).await;
            assert!(store.contest(x, y).await.unwrap());
            assert!(store.contest(x, z).await.unwrap());

            let found = store.contests_of(&[x, y]).await.unwrap();
            let mut of_x = found[&x].clone();
            of_x.sort_by_key(|id| id.0);
            let mut both = vec![y, z];
            both.sort_by_key(|id| id.0);
            assert_eq!(of_x, both, "a column and a row");
            assert_eq!(found[&y], vec![x], "the contested side too");
            assert!(!found.contains_key(&z), "only the facts asked about");

            assert!(store.resolve(x, y).await.unwrap());
            let after = store.contests_of(&[x, y]).await.unwrap();
            assert_eq!(after[&x], vec![z]);
            assert!(!after.contains_key(&y), "an ended contest is no contest");
        })
        .await;
    }

    #[tokio::test]
    async fn a_fact_contests_many_and_settling_the_first_promotes_the_next() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let (y, z, x) = three(&store).await;
            // x, the latest, contests y in its column and z in a row.
            assert!(store.contest(x, y).await.unwrap());
            assert!(store.contest(x, z).await.unwrap());
            assert!(
                !store.contest(y, x).await.unwrap(),
                "never back, column or row"
            );
            assert!(
                !store.contest(z, x).await.unwrap(),
                "never back, column or row"
            );
            assert!(!store.contest(x, z).await.unwrap(), "once");
            assert_eq!(store.fact(x).await.unwrap().unwrap().contests, Some(y));
            assert_eq!(store.further_contests().await.unwrap(), vec![(x, z)]);
            let graph = store.graph(&Reading::every()).await.unwrap();
            let contested: Vec<Id> = graph
                .facts
                .iter()
                .filter(|node| node.contested)
                .map(|node| node.id)
                .collect();
            assert!(
                contested.contains(&y) && contested.contains(&z),
                "the graph sees both"
            );

            // x stands over y: the column's contest ends, and z's row takes
            // the column in the same write.
            assert!(store.resolve(x, y).await.unwrap());
            assert_eq!(
                store.fact(x).await.unwrap().unwrap().contests,
                Some(z),
                "promoted"
            );
            assert_eq!(store.further_contests().await.unwrap(), Vec::new());
        })
        .await;
    }

    /// A fact of one scope by `author`, at `trust`.
    async fn written(store: &Postgres, author: &str, text: &str, trust: Trust) -> Id {
        let said = Episode::new(text, Id::new())
            .within(Scope::Project("web".to_owned()))
            .trusted(trust)
            .by(author);
        store.record(&said).await.unwrap();
        let fact = Fact::new(text, vec![said.id], 0.8);
        store.assert_fact(&fact, None).await.unwrap();
        fact.id
    }

    #[tokio::test]
    async fn resolving_one_pair_leaves_the_winners_other_contests_and_a_third_partys() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let q = written(&store, "alice", "the review takes a day", Trust::Workspace).await;
            let s_ = written(&store, "alice", "the review takes a week", Trust::Workspace).await;
            let o = written(
                &store,
                "alice",
                "the review takes a month",
                Trust::Workspace,
            )
            .await;
            let w = written(&store, "alice", "the review takes a year", Trust::Workspace).await;
            assert!(store.contest(s_, q).await.unwrap(), "S contests Q");
            assert!(store.contest(o, s_).await.unwrap(), "O contests S");
            assert!(store.contest(w, s_).await.unwrap(), "W contests S");
            // S stands over O: only the pair between them ends.
            assert!(store.resolve(s_, o).await.unwrap());
            assert_eq!(
                store.fact(s_).await.unwrap().unwrap().contests,
                Some(q),
                "S still contests Q"
            );
            assert_eq!(
                store.fact(w).await.unwrap().unwrap().contests,
                Some(s_),
                "W still contests S"
            );
            let lost = store.fact(o).await.unwrap().unwrap();
            assert_eq!((lost.superseded_by, lost.contests), (Some(s_), None));
        })
        .await;
    }

    #[tokio::test]
    async fn confirming_leaves_a_third_partys_contest_of_a_rival_to_follow_its_chain() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let y = written(&store, "alice", "the build runs nightly", Trust::Workspace).await;
            let x = written(&store, "alice", "the build runs hourly", Trust::Workspace).await;
            let w = written(&store, "alice", "the build runs weekly", Trust::Workspace).await;
            assert!(store.contest(x, y).await.unwrap());
            assert!(store.contest(w, y).await.unwrap());
            store.confirm(x, "person:alice").await.unwrap();
            assert_eq!(store.fact(y).await.unwrap().unwrap().superseded_by, Some(x));
            assert_eq!(
                store.fact(w).await.unwrap().unwrap().contests,
                Some(y),
                "W's contest stays, and follows y's chain to x"
            );
        })
        .await;
    }

    #[tokio::test]
    async fn the_contested_read_follows_a_replaced_facts_chain_to_what_stands() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let y = written(&store, "alice", "the build runs nightly", Trust::Workspace).await;
            let x = written(&store, "alice", "the build runs hourly", Trust::Workspace).await;
            let w = written(&store, "alice", "the build runs weekly", Trust::Workspace).await;
            assert!(store.contest(x, y).await.unwrap());
            assert!(store.contest(w, y).await.unwrap());
            store.confirm(x, "person:alice").await.unwrap();
            assert_eq!(store.fact(y).await.unwrap().unwrap().superseded_by, Some(x));
            // The read `GET facts?contested=true` serves.
            let (read, _) = store.facts_in_contest_owned().await.unwrap();
            let ids: Vec<Id> = read.iter().map(|fact| fact.id).collect();
            assert!(ids.contains(&x), "the current version is read: {ids:?}");
            assert!(!ids.contains(&y), "the replaced one is not");
            let weekly = read.iter().find(|fact| fact.id == w).unwrap();
            assert_eq!(weekly.contests, Some(x), "W is paired with what stands");
            assert_eq!(
                store.fact(w).await.unwrap().unwrap().contests,
                Some(y),
                "and the store keeps the contest as made"
            );
            // Contesting the current version again is the same contest.
            assert!(
                !store.contest(w, x).await.unwrap(),
                "compared by chain heads"
            );
        })
        .await;
    }

    #[tokio::test]
    async fn a_replaced_challengers_rows_mark_nothing_and_are_promoted_for_a_revival() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let (y, z, x) = three(&store).await;
            assert!(store.contest(x, y).await.unwrap());
            assert!(store.contest(x, z).await.unwrap());
            let newer = written(&store, "alice", "the addendum is final", Trust::Workspace).await;
            assert!(store.supersede(x, newer).await.unwrap(), "x is replaced");
            let graph = store.graph(&Reading::every()).await.unwrap();
            let node = |id: Id| {
                graph
                    .facts
                    .iter()
                    .chain(&graph.superseded)
                    .find(|node| node.id == id)
                    .cloned()
            };
            assert!(
                node(z).is_none_or(|node| !node.contested),
                "a replaced fact's row marks nothing"
            );
            assert!(
                store
                    .facts_in_contest()
                    .await
                    .unwrap()
                    .iter()
                    .all(|fact| fact.id != z),
                "nor reads as in contest"
            );
            // y forgotten: x's column clears, and its row is promoted though x
            // is replaced, so a revived x reads as contesting z.
            assert!(store.delete_fact(y).await.unwrap());
            assert_eq!(store.fact(x).await.unwrap().unwrap().contests, Some(z));
        })
        .await;
    }

    #[tokio::test]
    async fn a_held_challengers_rows_mark_nothing() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let t = written(
                &store,
                "alice",
                "the office opens at nine",
                Trust::Workspace,
            )
            .await;
            let u = written(
                &store,
                "alice",
                "the office opens on mondays",
                Trust::Workspace,
            )
            .await;
            let h = written(&store, "alice", "the office never opens", Trust::Untrusted).await;
            assert!(store.contest(h, t).await.unwrap());
            assert!(store.contest(h, u).await.unwrap());
            assert_eq!(
                store.further_contests().await.unwrap().len(),
                1,
                "one in a row"
            );
            let graph = store.graph(&Reading::every().quarantine()).await.unwrap();
            let node = |id: Id| {
                graph
                    .facts
                    .iter()
                    .find(|node| node.id == id)
                    .cloned()
                    .unwrap()
            };
            assert!(node(h).held, "the challenger is held");
            assert!(
                !node(t).contested && !node(u).contested,
                "a held fact casts no doubt, column or row"
            );
            assert!(
                graph
                    .edges
                    .iter()
                    .all(|edge| !(edge.from == h && edge.kind == crate::graph::Kind::Contests)),
                "nor draws a contest"
            );
        })
        .await;
    }

    #[tokio::test]
    async fn confirming_a_fact_ends_every_contest_it_takes_part_in() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let (y, z, x) = three(&store).await;
            assert!(store.contest(x, y).await.unwrap());
            assert!(store.contest(x, z).await.unwrap());
            store.confirm(x, "person:alice").await.unwrap();
            let standing = store.fact(x).await.unwrap().unwrap();
            assert_eq!(
                standing.contests, None,
                "the confirmed fact contests nothing after"
            );
            assert_eq!(
                store.further_contests().await.unwrap(),
                Vec::new(),
                "nor in a row"
            );
            for rival in [y, z] {
                assert_eq!(
                    store.fact(rival).await.unwrap().unwrap().superseded_by,
                    Some(x)
                );
            }
        })
        .await;
    }

    #[tokio::test]
    async fn settling_a_rows_contest_leaves_the_column_and_forgetting_promotes() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let (y, z, v) = three(&store).await;
            let said = by("alice", "web", "the addendum is lost");
            store.record(&said).await.unwrap();
            let x = Fact::new("the addendum is lost", vec![said.id], 0.8);
            store.assert_fact(&x, None).await.unwrap();
            let x = x.id;
            // x, the latest, contests y in its column, and z and v in rows.
            assert!(store.contest(x, y).await.unwrap());
            assert!(store.contest(x, z).await.unwrap());
            assert!(store.contest(x, v).await.unwrap());

            // x stands over z, a row's: the column's contest with y stays.
            assert!(store.resolve(x, z).await.unwrap());
            assert_eq!(store.fact(x).await.unwrap().unwrap().contests, Some(y));
            assert_eq!(store.further_contests().await.unwrap(), vec![(x, v)]);

            // y forgotten: its contest ends, and v's row takes the column.
            assert!(store.delete_fact(y).await.unwrap());
            assert_eq!(
                store.fact(x).await.unwrap().unwrap().contests,
                Some(v),
                "promoted"
            );
            assert_eq!(store.further_contests().await.unwrap(), Vec::new());
        })
        .await;
    }

    #[tokio::test]
    async fn a_resolved_contest_leaves_the_winner_uncontested_either_way_round() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let said = by("alice", "web", "deploys are on Fridays");
            store.record(&said).await.unwrap();
            let original = Fact::new("deploys are on Fridays", vec![said.id], 0.8);
            store.assert_fact(&original, None).await.unwrap();
            let theirs = by("bob", "web", "deploys are on Thursdays");
            store.record(&theirs).await.unwrap();
            let challenge = Fact::new("deploys are on Thursdays", vec![theirs.id], 0.8);
            store
                .assert_fact(&challenge, Some(original.id))
                .await
                .unwrap();
            let again = by("alice", "web", "deploys are on Mondays");
            store.record(&again).await.unwrap();
            let correction = Fact::new("deploys are on Mondays", vec![again.id], 0.8);
            store
                .assert_fact(&correction, Some(original.id))
                .await
                .unwrap();

            let other = by("carol", "api", "the API is in Go");
            store.record(&other).await.unwrap();
            let unrelated = Fact::new("the API is in Go", vec![other.id], 0.8);
            store.assert_fact(&unrelated, None).await.unwrap();
            assert!(
                !store.resolve(correction.id, unrelated.id).await.unwrap(),
                "two facts not in contest are not resolved"
            );

            // The challenge contests the original, which the correction
            // superseded: an admin rules for the challenge.
            assert!(store.resolve(challenge.id, correction.id).await.unwrap());
            let won = store.fact(challenge.id).await.unwrap().unwrap();
            assert_eq!(won.contests, None, "the winner contests nothing after");
            assert_eq!(won.superseded_by, None);
            let overruled = store.fact(correction.id).await.unwrap().unwrap();
            assert_eq!(overruled.superseded_by, Some(challenge.id));
            let log = store.changes(0, 100).await.unwrap();
            let last = log.last().unwrap();
            assert_eq!(
                (last.kind.as_str(), last.state.as_str()),
                ("fact.resolved", "current")
            );

            // Any handle on the schema is shared, and keeps the decision.
            let plain = Postgres::opened(
                admin
                    .within(&organizations[0].schema, &organizations[0].role)
                    .unwrap(),
                false,
            )
            .await
            .unwrap();
            assert!(
                plain.is_shared(),
                "a shared schema opens shared for every handle"
            );
        })
        .await;
    }

    #[tokio::test]
    async fn every_handle_on_a_shared_schema_keeps_its_rules_and_its_log() {
        with_organizations(1, |admin, organizations| async move {
            let organization = &organizations[0];
            let store = shared(&admin, organization).await;
            let said = by("alice", "web", "the release is on Friday");
            store.record(&said).await.unwrap();
            let other = Postgres::over(organization.store_on(&admin)).await.unwrap();
            assert!(other.is_shared());
            let personal = Episode::new("mine", Id::new()).by("alice");
            refused(&other.record(&personal).await, "no personal episode");
            other.forget_episode(said.id).await.unwrap();
            let log = store.changes(0, 100).await.unwrap();
            assert!(log.iter().all(|change| change.summary.is_none()), "{log:?}");
            assert_eq!(log.last().unwrap().kind, "episode.forgotten");
        })
        .await;
    }

    #[tokio::test]
    async fn listeners_hear_of_a_change_at_commit_and_never_before_or_after_a_rollback() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let oid: String =
                sqlx::query_scalar("SELECT oid::text FROM pg_namespace WHERE nspname = $1")
                    .bind(&organizations[0].schema)
                    .fetch_one(admin.pool())
                    .await
                    .unwrap();
            let mut listener = sqlx::postgres::PgListener::connect_with(admin.pool())
                .await
                .unwrap();
            let channel = store.channel().await.unwrap();
            assert_eq!(
                channel,
                format!("cortex_changes_{oid}"),
                "one channel per schema"
            );
            listener.listen(&channel).await.unwrap();
            // Whether this schema is heard of within `wait`. Other tests'
            // schemas notify the same channel, so their payloads are passed
            // over.
            let mut heard = async |wait: Duration| {
                let until = tokio::time::Instant::now() + wait;
                while let Ok(note) = tokio::time::timeout_at(until, listener.recv()).await {
                    if note.unwrap().payload() == oid {
                        return true;
                    }
                }
                false
            };

            // Nothing is heard while the transaction is open, or after it
            // rolls back; a commit is heard.
            let open = store.write().await.unwrap();
            let mut open = open;
            store.notify(&mut open).await.unwrap();
            assert!(
                !heard(Duration::from_millis(300)).await,
                "not before commit"
            );
            open.rollback().await.unwrap();
            assert!(
                !heard(Duration::from_millis(300)).await,
                "not after a rollback"
            );
            let said = by("alice", "web", "deploys are on Fridays");
            store.record(&said).await.unwrap();
            assert!(
                heard(Duration::from_secs(10)).await,
                "a commit tells listeners"
            );
            drop(listener);
        })
        .await;
    }

    #[tokio::test]
    async fn only_a_recorded_episode_notifies_the_episodes_channel() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let oid: String =
                sqlx::query_scalar("SELECT oid::text FROM pg_namespace WHERE nspname = $1")
                    .bind(&organizations[0].schema)
                    .fetch_one(admin.pool())
                    .await
                    .unwrap();
            let channel = store.episodes_channel().await.unwrap();
            assert_eq!(channel, format!("cortex_episodes_{oid}"));
            let mut listener = sqlx::postgres::PgListener::connect_with(admin.pool())
                .await
                .unwrap();
            listener.listen(&channel).await.unwrap();
            let mut heard = async |wait: Duration| {
                let until = tokio::time::Instant::now() + wait;
                while let Ok(note) = tokio::time::timeout_at(until, listener.recv()).await {
                    if note.unwrap().payload() == oid {
                        return true;
                    }
                }
                false
            };
            let said = by("alice", "web", "deploys are on Fridays");
            store.record(&said).await.unwrap();
            assert!(
                heard(Duration::from_secs(10)).await,
                "a recorded episode wakes a worker"
            );
            let fact = Fact::new("deploys are on Fridays", vec![said.id], 0.8);
            store.assert_fact(&fact, None).await.unwrap();
            assert!(
                !heard(Duration::from_millis(500)).await,
                "a fact, as a pass writes, does not"
            );
            drop(listener);
        })
        .await;
    }

    #[tokio::test]
    async fn a_table_named_changes_that_cortex_did_not_make_never_makes_a_store_shared() {
        with_organizations(1, |admin, organizations| async move {
            let acme = &organizations[0];
            sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                "CREATE TABLE {schema}.changes (id INTEGER);
                 ALTER TABLE {schema}.changes OWNER TO {role}",
                schema = acme.schema,
                role = acme.role
            )))
            .execute(admin.pool())
            .await
            .unwrap();
            let store = Postgres::opened(acme.store_on(&admin), false)
                .await
                .unwrap();
            assert!(
                !store.is_shared(),
                "an application's own table is not Cortex's mark"
            );
            let personal = Episode::new("mine", Id::new()).by("alice");
            store.record(&personal).await.unwrap();
            refused(
                &store.shared().await.map(drop),
                "a table named changes that Cortex did not make",
            );
        })
        .await;
    }

    #[tokio::test]
    async fn a_fenced_retry_skips_episodes_that_already_became_facts() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let first = by("alice", "web", "deploys are on Fridays");
            let again = by("alice", "web", "we still deploy on Fridays");
            let second = by("alice", "web", "the release train leaves at noon");
            store.record(&first).await.unwrap();
            store.record(&again).await.unwrap();
            store.record(&second).await.unwrap();
            let claim = store
                .claim("w1", 10, Duration::from_secs(600))
                .await
                .unwrap();
            assert_eq!(ids(&claim.episodes), vec![first.id, again.id, second.id]);
            let worker = store.clone().fenced("w1");
            let fact = Fact::new("deploys are on Fridays", vec![first.id], 0.8);
            worker.assert_fact(&fact, None).await.unwrap();
            assert!(worker.reinforce(fact.id, again.id).await.unwrap());

            // The pass stops here (a Busy error, say) and runs again.
            let left = worker.unconsolidated().await.unwrap();
            assert_eq!(
                ids(&left),
                vec![second.id],
                "neither a fact's source nor its reinforcement comes back"
            );
        })
        .await;
    }

    #[tokio::test]
    async fn two_first_opens_of_a_shared_store_at_once_both_succeed() {
        with_organizations(1, |admin, organizations| async move {
            let acme = &organizations[0];
            let one = Postgres::opened(acme.store_on(&admin), false)
                .await
                .unwrap();
            let other = Postgres::opened(acme.store_on(&admin), false)
                .await
                .unwrap();
            assert!(!one.is_shared() && !other.is_shared());
            // Hold the schema's write lock while both start, so both read the
            // mark as missing before either can make the store.
            let holder = Postgres::opened(acme.store_on(&admin), false)
                .await
                .unwrap();
            let held = holder.write().await.unwrap();
            let both = tokio::spawn(async move { tokio::join!(one.shared(), other.shared()) });
            tokio::time::sleep(Duration::from_millis(300)).await;
            assert!(!both.is_finished(), "both wait on the lock");
            held.rollback().await.unwrap();
            let (one, other) = both.await.unwrap();
            assert!(one.unwrap().is_shared());
            assert!(other.unwrap().is_shared());
        })
        .await;
    }

    #[tokio::test]
    async fn the_change_log_is_indexed_by_time_concurrently_once_and_again_after_a_failed_build() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            store.record(&by("alice", "site", "an episode for the log")).await.unwrap();
            assert_eq!(store.index_changes_by_time().await.unwrap(), Indexed::Built);
            assert_eq!(store.index_changes_by_time().await.unwrap(), Indexed::Already);
            let valid = |store: Postgres| async move {
                let mut transaction = store.database.begin().await.unwrap();
                let valid: Option<bool> = sqlx::query_scalar(
                    "SELECT i.indisvalid FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
                      WHERE c.relname = 'changes_by_at' AND c.relnamespace = current_schema()::regnamespace",
                )
                .fetch_optional(&mut *transaction)
                .await
                .unwrap();
                transaction.rollback().await.unwrap();
                valid
            };
            assert_eq!(valid(store.clone()).await, Some(true));

            // A build that failed leaves the index invalid, as Postgres does.
            let mut transaction = admin.pool().begin().await.unwrap();
            sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                "UPDATE pg_index SET indisvalid = false WHERE indexrelid = '\"{}\".changes_by_at'::regclass",
                store.database.schema().unwrap()
            )))
            .execute(&mut *transaction)
            .await
            .unwrap();
            transaction.commit().await.unwrap();
            assert_eq!(valid(store.clone()).await, Some(false));
            assert_eq!(
                store.index_changes_by_time().await.unwrap(),
                Indexed::Built,
                "dropped and built again"
            );
            assert_eq!(valid(store.clone()).await, Some(true));
        })
        .await;
    }

    #[tokio::test]
    async fn a_handle_held_to_a_shared_schema_by_its_search_path_is_shared_too() {
        with_organizations(1, |admin, organizations| async move {
            let acme = &organizations[0];
            let store = shared(&admin, acme).await;
            let said = by("alice", "web", "the release is on Friday");
            store.record(&said).await.unwrap();
            let Ok(storage::Location::Postgres(location)) =
                storage::Location::parse(&std::env::var(TEST_DATABASE).unwrap())
            else {
                unreachable!()
            };
            let pool = sqlx::postgres::PgPoolOptions::new()
                .max_connections(2)
                .connect_with(
                    location
                        .url
                        .parse::<PgConnectOptions>()
                        .unwrap()
                        .options([("search_path", acme.schema.as_str())]),
                )
                .await
                .unwrap();
            let by_path = Postgres::opened(Database::new(pool, location.pooled), false)
                .await
                .unwrap();
            assert!(by_path.is_shared());
            by_path.forget_episode(said.id).await.unwrap();
            let log = store.changes(0, 100).await.unwrap();
            assert!(log.iter().all(|change| change.summary.is_none()), "{log:?}");
        })
        .await;
    }

    #[tokio::test]
    async fn a_shared_store_refuses_a_person_episode_and_a_contest_across_scopes() {
        with_organizations(1, |admin, organizations| async move {
            let store = shared(&admin, &organizations[0]).await;
            let vouched = by("alice", "web", "I vouch for this").trusted(Trust::Person);
            refused(&store.record(&vouched).await, "no person-trust episode");

            let web = by("alice", "web", "the web app deploys on Fridays");
            let api = by("alice", "api", "the API deploys on Mondays");
            store.record(&web).await.unwrap();
            store.record(&api).await.unwrap();
            let first = Fact::new("the web app deploys on Fridays", vec![web.id], 0.8);
            store.assert_fact(&first, None).await.unwrap();
            let other = Fact::new("the API deploys on Mondays", vec![api.id], 0.8);
            refused(
                &store.assert_fact(&other, Some(first.id)).await,
                "neither replaces nor contests one in another scope",
            );
            store.assert_fact(&other, None).await.unwrap();
            let crossed = store.supersede(first.id, other.id).await.map(drop);
            assert!(
                matches!(&crossed, Err(Error::Conflict(_))),
                "nor through supersede: {crossed:?}"
            );
        })
        .await;
    }

    #[tokio::test]
    async fn a_reservation_is_never_split_and_one_left_behind_is_adopted_once() {
        with_organizations(1, |admin, organizations| async move {
            let organization = &organizations[0];
            let store = shared(&admin, organization).await;
            let older = by("alice", "web", "zero");
            let held = [by("alice", "web", "one"), by("alice", "web", "two")];
            for episode in [&older, &held[0], &held[1]] {
                store.record(episode).await.unwrap();
            }
            let long = Duration::from_secs(600);
            // w1 claims the two newer ones, after the older is claimed apart.
            let first = store.claim("w0", 1, long).await.unwrap();
            assert_eq!(ids(&first.episodes), vec![older.id]);
            let claimed = store.claim("w1", 2, long).await.unwrap();
            assert_eq!(ids(&claimed.episodes), ids(&held));
            assert!(store.reserve("w1", &ids(&held), "r-1").await.unwrap());
            store
                .release("w0", &ids(&first.episodes), Duration::ZERO)
                .await
                .unwrap();
            lapse(&admin, organization, Some("w1")).await;

            // A claim of one takes the older alone; the next takes both of
            // r-1's, never one of them.
            let one = store.claim("w2", 1, long).await.unwrap();
            assert_eq!(ids(&one.episodes), vec![older.id]);
            assert_eq!(one.reservation, None);
            let whole = store.claim("w3", 1, long).await.unwrap();
            assert_eq!(
                ids(&whole.episodes),
                ids(&held),
                "a reservation's episodes go whole"
            );
            assert_eq!(whole.reservation.as_deref(), Some("r-1"));

            // w3 makes one a fact's source, then its lease lapses: releasing
            // and adopting mark that one done, and r-1 is adopted once, when
            // nothing of it is left to do.
            let fact = Fact::new("one", vec![held[0].id], 0.8);
            store
                .clone()
                .fenced("w3")
                .assert_fact(&fact, None)
                .await
                .unwrap();
            store
                .release("w3", &[held[1].id], Duration::ZERO)
                .await
                .unwrap();
            lapse(&admin, organization, Some("w3")).await;
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "UPDATE {}.reservations SET created_at = now() - interval '5 minutes'",
                organization.schema
            )))
            .execute(admin.pool())
            .await
            .unwrap();
            let adopted = store.adopt("w4").await.unwrap();
            assert_eq!(
                adopted,
                vec![Adopted {
                    reservation: "r-1".to_owned(),
                    episodes: 2
                }],
                "its work done, r-1 is w4's to settle"
            );
            assert_eq!(store.adopt("w6").await.unwrap(), Vec::new(), "once");
            assert!(!store.close("w3", "r-1", true).await.unwrap());
            let rest = store.claim("w5", 10, long).await.unwrap();
            assert_eq!(ids(&rest.episodes), vec![held[1].id], "the source is done");
            assert_eq!(rest.reservation, None, "the released one holds none");
            assert!(store.reserved_this_hour().await.unwrap() >= 2);
        })
        .await;
    }
}

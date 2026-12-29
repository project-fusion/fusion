mod stored;

use std::{collections::HashMap, path::Path, str::FromStr};

use chrono::{DateTime, SecondsFormat, Utc};
use fusion_cortex_core::{embed::Embedding, Error, Id, Result};
use sqlx::{
    sqlite::{SqliteConnectOptions, SqlitePoolOptions, SqliteRow},
    Row, SqlitePool,
};

use super::Derived;
use crate::{Episode, Fact, Scope, Trust};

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
async fn migrate(connection: &mut sqlx::SqliteConnection) -> std::result::Result<(), sqlx::Error> {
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
        let rows =
            sqlx::query("SELECT trust FROM episodes WHERE id IN (SELECT value FROM json_each(?))")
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
    async fn unsupersede(transaction: &mut sqlx::SqliteConnection, facts: &[String]) -> Result<()> {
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
            Self::open_contest(&mut *transaction, back.newer, back.contests).await?;
        }
        Ok(())
    }

    /// Names `contested` as what `fact` contests, unless it contests another
    /// current fact already. A fact here names one contest, so this one then
    /// goes unnamed, where Postgres keeps both.
    async fn open_contest(
        executor: impl sqlx::SqliteExecutor<'_>,
        fact: Id,
        contested: Id,
    ) -> Result<()> {
        sqlx::query(
            "UPDATE facts SET contests = ?
                 WHERE id = ? AND NOT EXISTS (
                     SELECT 1 FROM facts AS named
                     WHERE named.id = facts.contests AND named.superseded_by IS NULL
                 )",
        )
        .bind(contested.to_string())
        .bind(fact.to_string())
        .execute(executor)
        .await
        .map_err(storage)?;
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
    /// first. A source the store does not hold supports nothing.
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
                                  WHERE episode NOT IN (SELECT value FROM json_each(?))
                                    AND episode IN (SELECT id FROM episodes))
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
        sqlx::query("DELETE FROM reinforcements WHERE episode IN (SELECT value FROM json_each(?))")
            .bind(&set)
            .execute(&mut *transaction)
            .await
            .map_err(storage)?;
        sqlx::query("DELETE FROM episodes WHERE id IN (SELECT value FROM json_each(?))")
            .bind(&set)
            .execute(&mut *transaction)
            .await
            .map_err(storage)?;
        let mut lost: Vec<String> = lost.into_iter().filter(|id| !doomed.contains(id)).collect();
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
            let superseded_by: Option<String> = row.try_get("superseded_by").map_err(storage)?;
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
    async fn holds_all(connection: &mut sqlx::SqliteConnection, episodes: &[Id]) -> Result<bool> {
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

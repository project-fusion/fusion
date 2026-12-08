//! The journal in `SQLite`.

use std::{path::Path, str::FromStr};

use async_trait::async_trait;
use chrono::{DateTime, SecondsFormat, Utc};
use fusion_cortex_core::{Error, Id, Result};
use sqlx::{
    sqlite::{SqliteConnectOptions, SqlitePoolOptions, SqliteRow},
    Row, SqliteConnection, SqlitePool,
};

use super::{plan, Author, Entry, Kind, Origin, Query, Store};
use crate::Scope;

/// One row for each entry, in the order they were written, which `rowid`
/// keeps. A scope is two columns, its kind and the name it carries, as in
/// the memory's tables, and the references are a JSON array. The table may
/// share a file with the memory and the trace.
///
/// **Postgres matches it column for column**, with `uuid` and `timestamptz`
/// for ids and times, and `seq` where `SQLite` has its `rowid`.
const SCHEMA: &str = "
    CREATE TABLE IF NOT EXISTS journal (
        id TEXT PRIMARY KEY,
        item TEXT NOT NULL,
        kind TEXT NOT NULL,
        scope TEXT NOT NULL,
        scope_name TEXT,
        author TEXT NOT NULL,
        origin TEXT NOT NULL,
        model TEXT,
        session TEXT,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        refs TEXT NOT NULL,
        supersedes TEXT,
        superseded_by TEXT,
        trace TEXT,
        node TEXT,
        written_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS journal_by_item ON journal (item);
";

/// A journal in a `SQLite` database.
///
/// ```
/// # use fusion_cortex_engram::journal::{Author, Entry, Kind, Sqlite, Store};
/// # #[tokio::main]
/// # async fn main() {
/// let store = Sqlite::in_memory().await.unwrap();
/// let entry = Entry::new("fusion#524", Kind::Finding, "No test set yet", Author::agent("cortex"));
///
/// store.append(&entry).await.unwrap();
///
/// assert_eq!(store.entry(entry.id).await.unwrap().unwrap().title, "No test set yet");
/// # }
/// ```
#[derive(Clone, Debug)]
pub struct Sqlite {
    pool: SqlitePool,
}

fn storage(error: impl std::fmt::Display) -> Error {
    Error::Storage(error.to_string())
}

fn parse(id: &str) -> Result<Id> {
    uuid::Uuid::parse_str(id).map(Id).map_err(storage)
}

fn optional(row: &SqliteRow, column: &str) -> Result<Option<Id>> {
    let text: Option<String> = row.try_get(column).map_err(storage)?;
    text.as_deref().map(parse).transpose()
}

/// A time as text that sorts and round-trips to the nanosecond.
fn written(time: DateTime<Utc>) -> String {
    time.to_rfc3339_opts(SecondsFormat::Nanos, true)
}

fn entry(row: &SqliteRow) -> Result<Entry> {
    let text = |column: &str| -> Result<String> { row.try_get(column).map_err(storage) };
    let kind = text("kind")?;
    let origin = text("origin")?;
    let scope_kind = text("scope")?;
    let scope_name: Option<String> = row.try_get("scope_name").map_err(storage)?;
    Ok(Entry {
        id: parse(&text("id")?)?,
        item: text("item")?,
        kind: Kind::parse(&kind).ok_or_else(|| storage(format!("{kind} is not a kind")))?,
        scope: Scope::parts(&scope_kind, scope_name.as_deref())
            .ok_or_else(|| storage(format!("{scope_kind} {scope_name:?} is not a scope")))?,
        author: Author {
            name: text("author")?,
            origin: Origin::parse(&origin)
                .ok_or_else(|| storage(format!("{origin} is not an origin")))?,
            model: row.try_get("model").map_err(storage)?,
            session: row.try_get("session").map_err(storage)?,
        },
        title: text("title")?,
        body: text("body")?,
        refs: serde_json::from_str(&text("refs")?).map_err(storage)?,
        supersedes: optional(row, "supersedes")?,
        superseded_by: optional(row, "superseded_by")?,
        trace: optional(row, "trace")?,
        node: optional(row, "node")?,
        written_at: DateTime::parse_from_rfc3339(&text("written_at")?)
            .map(|time| time.with_timezone(&Utc))
            .map_err(storage)?,
    })
}

async fn read(connection: &mut SqliteConnection, id: Id) -> Result<Option<Entry>> {
    sqlx::query("SELECT * FROM journal WHERE id = ?")
        .bind(id.to_string())
        .fetch_optional(connection)
        .await
        .map_err(storage)?
        .as_ref()
        .map(entry)
        .transpose()
}

/// The head of the line `from` belongs to. Stops on a cycle or a link to an
/// entry not held.
async fn head(connection: &mut SqliteConnection, from: Entry) -> Result<Entry> {
    let mut at = from;
    let mut seen = std::collections::HashSet::new();
    while let Some(next) = at.superseded_by {
        if !seen.insert(at.id) {
            break;
        }
        match read(connection, next).await? {
            Some(entry) => at = entry,
            None => break,
        }
    }
    Ok(at)
}

impl Sqlite {
    /// Opens the database at `path`, creating it and the journal's table if
    /// they do not exist.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the file cannot be opened or written.
    pub async fn open(path: impl AsRef<Path>) -> Result<Self> {
        // Two stores creating one file at once contend for the lock that
        // turns write-ahead logging on, which the busy timeout does not wait
        // for, so the one that loses waits and tries again, as the memory's
        // store does.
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
            .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal);
        let mut connection = sqlx::ConnectOptions::connect(&options).await?;
        sqlx::raw_sql(SCHEMA).execute(&mut connection).await?;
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
        let options = SqliteConnectOptions::from_str("sqlite::memory:").map_err(storage)?;
        // Each connection to `:memory:` is a database of its own, so the pool
        // holds one, and keeps it.
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .idle_timeout(None)
            .max_lifetime(None)
            .connect_with(options)
            .await
            .map_err(storage)?;
        sqlx::raw_sql(SCHEMA)
            .execute(&pool)
            .await
            .map_err(storage)?;
        Ok(Self { pool })
    }

    /// Appends `entry` inside `transaction`, which holds the write lock.
    async fn append_in(transaction: &mut SqliteConnection, entry: &Entry) -> Result<Option<Id>> {
        if read(&mut *transaction, entry.id).await?.is_some() {
            return Err(storage(format!("entry {} is already held", entry.id)));
        }
        let target = match entry.supersedes {
            Some(id) => {
                let named = read(&mut *transaction, id)
                    .await?
                    .ok_or(Error::NotFound(id))?;
                Some(head(&mut *transaction, named).await?)
            }
            None if entry.kind == Kind::Handover => sqlx::query(
                "SELECT * FROM journal
                 WHERE item = ? AND kind = 'handover' AND scope = ? AND scope_name IS ?
                   AND superseded_by IS NULL
                 ORDER BY rowid DESC LIMIT 1",
            )
            .bind(&entry.item)
            .bind(entry.scope.kind())
            .bind(entry.scope.name())
            .fetch_optional(&mut *transaction)
            .await
            .map_err(storage)?
            .as_ref()
            .map(self::entry)
            .transpose()?,
            None => None,
        };
        plan(entry, target.as_ref())?;
        let superseded = target.map(|held| held.id);
        sqlx::query(
            "INSERT INTO journal (id, item, kind, scope, scope_name, author, origin, model,
                 session, title, body, refs, supersedes, superseded_by, trace, node, written_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)",
        )
        .bind(entry.id.to_string())
        .bind(&entry.item)
        .bind(entry.kind.as_str())
        .bind(entry.scope.kind())
        .bind(entry.scope.name())
        .bind(&entry.author.name)
        .bind(entry.author.origin.as_str())
        .bind(entry.author.model.as_deref())
        .bind(entry.author.session.as_deref())
        .bind(&entry.title)
        .bind(&entry.body)
        .bind(serde_json::to_string(&entry.refs).map_err(storage)?)
        .bind(superseded.map(|id| id.to_string()))
        .bind(entry.trace.map(|id| id.to_string()))
        .bind(entry.node.map(|id| id.to_string()))
        .bind(written(entry.written_at))
        .execute(&mut *transaction)
        .await
        .map_err(storage)?;
        if let Some(id) = superseded {
            sqlx::query("UPDATE journal SET superseded_by = ? WHERE id = ?")
                .bind(entry.id.to_string())
                .bind(id.to_string())
                .execute(&mut *transaction)
                .await
                .map_err(storage)?;
        }
        Ok(superseded)
    }
}

#[async_trait]
impl Store for Sqlite {
    async fn append(&self, entry: &Entry) -> Result<Option<Id>> {
        use sqlx::Connection as _;
        entry.check()?;
        let mut connection = self.pool.acquire().await.map_err(storage)?;
        // A write that reads first takes the write lock first, so a second
        // session writing the same file waits for it.
        let mut transaction = connection
            .begin_with("BEGIN IMMEDIATE")
            .await
            .map_err(storage)?;
        let superseded = Self::append_in(&mut transaction, entry).await?;
        transaction.commit().await.map_err(storage)?;
        Ok(superseded)
    }

    async fn entry(&self, id: Id) -> Result<Option<Entry>> {
        let mut connection = self.pool.acquire().await.map_err(storage)?;
        read(&mut connection, id).await
    }

    async fn entries(&self, query: &Query) -> Result<Vec<Entry>> {
        let rows = match &query.item {
            Some(item) => {
                sqlx::query("SELECT * FROM journal WHERE item = ? ORDER BY rowid DESC")
                    .bind(item)
                    .fetch_all(&self.pool)
                    .await
            }
            None => {
                sqlx::query("SELECT * FROM journal ORDER BY rowid DESC")
                    .fetch_all(&self.pool)
                    .await
            }
        }
        .map_err(storage)?;
        let entries = rows.iter().map(entry).collect::<Result<Vec<_>>>()?;
        Ok(query.select(entries))
    }

    async fn forget(&self, id: Id) -> Result<bool> {
        use sqlx::Connection as _;
        let mut connection = self.pool.acquire().await.map_err(storage)?;
        let mut transaction = connection
            .begin_with("BEGIN IMMEDIATE")
            .await
            .map_err(storage)?;
        let Some(gone) = read(&mut transaction, id).await? else {
            return Ok(false);
        };
        sqlx::query("UPDATE journal SET superseded_by = ? WHERE superseded_by = ?")
            .bind(gone.superseded_by.map(|id| id.to_string()))
            .bind(id.to_string())
            .execute(&mut *transaction)
            .await
            .map_err(storage)?;
        sqlx::query("UPDATE journal SET supersedes = ? WHERE supersedes = ?")
            .bind(gone.supersedes.map(|id| id.to_string()))
            .bind(id.to_string())
            .execute(&mut *transaction)
            .await
            .map_err(storage)?;
        sqlx::query("DELETE FROM journal WHERE id = ?")
            .bind(id.to_string())
            .execute(&mut *transaction)
            .await
            .map_err(storage)?;
        transaction.commit().await.map_err(storage)?;
        Ok(true)
    }
}

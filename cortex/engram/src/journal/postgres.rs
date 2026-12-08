//! The journal in Postgres.

use async_trait::async_trait;
use fusion_cortex_core::{postgres::Database, storage, Error, Id, Result};
use sqlx::{postgres::PgRow, PgConnection, Row};

use super::{plan, Author, Entry, Kind, Origin, Query, Store};
use crate::Scope;

/// The journal's table, column for column the `SQLite` one, with `uuid` and
/// `timestamptz` for ids and times, and `seq` for the order rows were
/// written in.
const JOURNAL: &str = "
    CREATE TABLE IF NOT EXISTS journal (
        seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
        id UUID PRIMARY KEY,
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
        supersedes UUID,
        superseded_by UUID,
        trace UUID,
        node UUID,
        written_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS journal_by_item ON journal (item);
";

/// The schema, a step at a time. A released step is never edited, and a
/// change is a new step at the end.
const STEPS: &[&str] = &[JOURNAL];

/// The name the schema's version is recorded under.
const COMPONENT: &str = "journal";

/// The advisory lock every append and forget holds, so a line is read and
/// changed by one writer at a time.
const WRITE_LOCK: i64 = 0x006a_6f75_726e_616c;

/// A journal in a Postgres database.
///
/// [`Postgres::connect`] takes the location [`fusion_cortex_core::storage`]
/// reads from a `postgres://` URL, with the setting for a transaction-mode
/// pooler.
#[derive(Clone, Debug)]
pub struct Postgres {
    database: Database,
}

fn storage_error(error: impl std::fmt::Display) -> Error {
    Error::Storage(error.to_string())
}

fn entry(row: &PgRow) -> Result<Entry> {
    let text = |column: &str| -> Result<String> { row.try_get(column).map_err(storage_error) };
    let id = |column: &str| -> Result<Option<Id>> {
        let value: Option<uuid::Uuid> = row.try_get(column).map_err(storage_error)?;
        Ok(value.map(Id))
    };
    let kind = text("kind")?;
    let origin = text("origin")?;
    let scope_kind = text("scope")?;
    let scope_name: Option<String> = row.try_get("scope_name").map_err(storage_error)?;
    Ok(Entry {
        id: Id(row.try_get("id").map_err(storage_error)?),
        item: text("item")?,
        kind: Kind::parse(&kind).ok_or_else(|| storage_error(format!("{kind} is not a kind")))?,
        scope: Scope::parts(&scope_kind, scope_name.as_deref())
            .ok_or_else(|| storage_error(format!("{scope_kind} {scope_name:?} is not a scope")))?,
        author: Author {
            name: text("author")?,
            origin: Origin::parse(&origin)
                .ok_or_else(|| storage_error(format!("{origin} is not an origin")))?,
            model: row.try_get("model").map_err(storage_error)?,
            session: row.try_get("session").map_err(storage_error)?,
        },
        title: text("title")?,
        body: text("body")?,
        refs: serde_json::from_str(&text("refs")?).map_err(storage_error)?,
        supersedes: id("supersedes")?,
        superseded_by: id("superseded_by")?,
        trace: id("trace")?,
        node: id("node")?,
        written_at: row.try_get("written_at").map_err(storage_error)?,
    })
}

impl Postgres {
    /// Connects to the database `location` names, creating the journal's
    /// table or bringing it up to date.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database refuses the connection or the
    /// schema.
    pub async fn connect(location: &storage::Postgres) -> Result<Self> {
        Self::over(Database::connect(location).await?).await
    }

    /// A journal over `database`, whose table it creates or brings up to
    /// date.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database refuses the schema.
    pub async fn over(database: Database) -> Result<Self> {
        database.migrate(COMPONENT, STEPS).await?;
        Ok(Self { database })
    }

    async fn write(&self) -> Result<sqlx::Transaction<'static, sqlx::Postgres>> {
        let mut transaction = self.database.begin().await?;
        self.database
            .query("SELECT pg_advisory_xact_lock($1)")
            .bind(WRITE_LOCK)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        Ok(transaction)
    }

    async fn read(&self, connection: &mut PgConnection, id: Id) -> Result<Option<Entry>> {
        self.database
            .query("SELECT * FROM journal WHERE id = $1")
            .bind(id.0)
            .fetch_optional(connection)
            .await
            .map_err(storage_error)?
            .as_ref()
            .map(entry)
            .transpose()
    }

    /// The head of the line `from` belongs to. Stops on a cycle or a link to
    /// an entry not held.
    async fn head(&self, connection: &mut PgConnection, from: Entry) -> Result<Entry> {
        let mut at = from;
        let mut seen = std::collections::HashSet::new();
        while let Some(next) = at.superseded_by {
            if !seen.insert(at.id) {
                break;
            }
            match self.read(&mut *connection, next).await? {
                Some(entry) => at = entry,
                None => break,
            }
        }
        Ok(at)
    }

    async fn append_in(&self, transaction: &mut PgConnection, entry: &Entry) -> Result<Option<Id>> {
        if self.read(&mut *transaction, entry.id).await?.is_some() {
            return Err(storage_error(format!("entry {} is already held", entry.id)));
        }
        let target = match entry.supersedes {
            Some(id) => {
                let named = self
                    .read(&mut *transaction, id)
                    .await?
                    .ok_or(Error::NotFound(id))?;
                Some(self.head(&mut *transaction, named).await?)
            }
            None if entry.kind == Kind::Handover => self
                .database
                .query(
                    "SELECT * FROM journal
                     WHERE item = $1 AND kind = 'handover' AND scope = $2
                       AND scope_name IS NOT DISTINCT FROM $3 AND superseded_by IS NULL
                     ORDER BY seq DESC LIMIT 1",
                )
                .bind(&entry.item)
                .bind(entry.scope.kind())
                .bind(entry.scope.name())
                .fetch_optional(&mut *transaction)
                .await
                .map_err(storage_error)?
                .as_ref()
                .map(self::entry)
                .transpose()?,
            None => None,
        };
        plan(entry, target.as_ref())?;
        let superseded = target.map(|held| held.id);
        self.database
            .query(
                "INSERT INTO journal (id, item, kind, scope, scope_name, author, origin, model,
                     session, title, body, refs, supersedes, trace, node, written_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)",
            )
            .bind(entry.id.0)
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
            .bind(serde_json::to_string(&entry.refs).map_err(storage_error)?)
            .bind(superseded.map(|id| id.0))
            .bind(entry.trace.map(|id| id.0))
            .bind(entry.node.map(|id| id.0))
            .bind(entry.written_at)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if let Some(id) = superseded {
            self.database
                .query("UPDATE journal SET superseded_by = $1 WHERE id = $2")
                .bind(entry.id.0)
                .bind(id.0)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        Ok(superseded)
    }
}

#[async_trait]
impl Store for Postgres {
    async fn append(&self, entry: &Entry) -> Result<Option<Id>> {
        entry.check()?;
        let mut transaction = self.write().await?;
        let superseded = self.append_in(&mut transaction, entry).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(superseded)
    }

    async fn entry(&self, id: Id) -> Result<Option<Entry>> {
        // Every statement runs in a transaction, which a transaction-mode
        // pooler needs.
        let mut transaction = self.database.begin().await?;
        let found = self.read(&mut transaction, id).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(found)
    }

    async fn entries(&self, query: &Query) -> Result<Vec<Entry>> {
        let mut transaction = self.database.begin().await?;
        let rows = match &query.item {
            Some(item) => {
                self.database
                    .query("SELECT * FROM journal WHERE item = $1 ORDER BY seq DESC")
                    .bind(item)
                    .fetch_all(&mut *transaction)
                    .await
            }
            None => {
                self.database
                    .query("SELECT * FROM journal ORDER BY seq DESC")
                    .fetch_all(&mut *transaction)
                    .await
            }
        }
        .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        let entries = rows.iter().map(entry).collect::<Result<Vec<_>>>()?;
        Ok(query.select(entries))
    }

    async fn forget(&self, id: Id) -> Result<bool> {
        let mut transaction = self.write().await?;
        let Some(gone) = self.read(&mut transaction, id).await? else {
            return Ok(false);
        };
        self.database
            .query("UPDATE journal SET superseded_by = $1 WHERE superseded_by = $2")
            .bind(gone.superseded_by.map(|id| id.0))
            .bind(id.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        self.database
            .query("UPDATE journal SET supersedes = $1 WHERE supersedes = $2")
            .bind(gone.supersedes.map(|id| id.0))
            .bind(id.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        self.database
            .query("DELETE FROM journal WHERE id = $1")
            .bind(id.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(true)
    }
}

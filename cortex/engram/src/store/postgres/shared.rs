//! An organization's shared memory: its tables, its indexes, and its channels.

use fusion_cortex_core::{postgres::Database, Error, Result};
use sqlx::PgConnection;

use super::{lock, rows::storage_error, Indexed, Postgres};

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

/// The version of what [`SHARED`] makes, as `cortex_migrations` records it:
/// a schema marked with an older one is brought up to it when it opens.
const SHARED_VERSION: i32 = 3;

/// The name Cortex records a shared store under in `cortex_migrations`, the
/// one mark of shared mode it trusts.
const SHARED_COMPONENT: &str = "engram-shared";

/// Whether Cortex recorded the schema `connection` writes in as a shared
/// store.
pub(super) async fn shared_marked(
    database: &Database,
    connection: &mut PgConnection,
) -> Result<bool> {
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

    /// Tells listeners on this schema's channel that its log grew, when
    /// the transaction commits.
    pub(super) async fn notify(&self, connection: &mut PgConnection) -> Result<()> {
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
}
